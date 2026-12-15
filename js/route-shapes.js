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
   * @returns {number[][][]} Leaflet latlngs per feature
   */
  function collectionToLatLngs(collection) {
    const out = [];
    if (!collection?.features?.length) return out;
    for (const feature of collection.features) {
      const coords = feature.geometry?.coordinates;
      if (feature.geometry?.type !== 'LineString' || !Array.isArray(coords) || coords.length < 2) {
        continue;
      }
      out.push(coords.map(([lng, lat]) => [lat, lng]));
    }
    return out;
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

  global.TbmRouteShapes = { ensureIndex, loadRouteLatLngs };
})(typeof window !== 'undefined' ? window : globalThis);