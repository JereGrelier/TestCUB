/**
 * Lazy-loaded static GTFS shape geometries (data/shapes/).
 */
(function initRouteShapes(global) {
  const BASE = 'data/shapes/';
  /** @type {{ version: number, routes: Record<string, string> } | null} */
  let index = null;
  /** @type {Promise<typeof index> | null} */
  let indexPromise = null;
  /** @type {Map<string, number[][][]>} */
  const cache = new Map();

  async function ensureIndex() {
    if (index) return index;
    if (!indexPromise) {
      indexPromise = fetch(`${BASE}index.json`, { signal: AbortSignal.timeout(15_000) })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          index = data;
          return index;
        })
        .catch(() => {
          index = { version: 1, routes: {} };
          return index;
        });
    }
    return indexPromise;
  }

  /**
   * @param {object} collection GeoJSON FeatureCollection
   * @returns {object} valid LineString features only
   */
  function lineFeaturesFromCollection(collection) {
    const features = [];
    if (!collection?.features?.length) return features;
    for (const feature of collection.features) {
      const coords = feature.geometry?.coordinates;
      if (feature.geometry?.type !== 'LineString' || !Array.isArray(coords) || coords.length < 2) {
        continue;
      }
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: feature.properties || {},
      });
    }
    return features;
  }

  /**
   * @param {object} collection GeoJSON FeatureCollection
   * @returns {number[][][]} [lat, lng] per line (legacy helpers)
   */
  function collectionToLatLngs(collection) {
    return lineFeaturesFromCollection(collection).map((f) =>
      f.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    );
  }

  /**
   * @param {string} routeId Mecatran / GTFS route_id
   * @returns {Promise<number[][][]|null>} latlng lines per direction/variant, or null
   */
  async function loadRouteLatLngs(routeId) {
    if (cache.has(routeId)) {
      const cached = cache.get(routeId);
      return cached.length ? cached : null;
    }
    const idx = await ensureIndex();
    const file = idx.routes?.[routeId];
    if (!file) {
      cache.set(routeId, []);
      return null;
    }
    try {
      const res = await fetch(`${BASE}${file}`, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const geojson = await res.json();
      const latlngs = collectionToLatLngs(geojson);
      cache.set(routeId, latlngs);
      return latlngs.length ? latlngs : null;
    } catch {
      cache.set(routeId, []);
      return null;
    }
  }

  /**
   * @param {string} routeId
   * @returns {Promise<{ type: 'FeatureCollection', features: object[] }|null>}
   */
  async function loadRouteGeoJSON(routeId) {
    const latlngLines = await loadRouteLatLngs(routeId);
    if (!latlngLines?.length) return null;
    return {
      type: 'FeatureCollection',
      features: latlngLines.map((latlngs) => ({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: latlngs.map(([lat, lng]) => [lng, lat]),
        },
        properties: {},
      })),
    };
  }

  global.TbmRouteShapes = { ensureIndex, loadRouteLatLngs, loadRouteGeoJSON };
})(typeof window !== 'undefined' ? window : globalThis);