/**
 * Shareable map state in location.hash (history.replaceState).
 */
(function initUrlState(global) {
  const HASH_PREFIX = '#';

  /**
   * @typedef {Object} MapUrlState
   * @property {string[]} filterRoutes
   * @property {string[]} highlightRoutes
   * @property {string|null} stopId
   * @property {number|null} lat
   * @property {number|null} lng
   * @property {number|null} zoom
   * @property {'osm'|'sat'} basemap
   * @property {boolean} vehicles
   * @property {boolean} stops
   * @property {boolean} map3d
   */

  /** @returns {MapUrlState} */
  function emptyState() {
    return {
      filterRoutes: [],
      highlightRoutes: [],
      stopId: null,
      lat: null,
      lng: null,
      zoom: null,
      basemap: 'osm',
      vehicles: true,
      stops: true,
      map3d: false,
    };
  }

  /**
   * @param {string[]} ids
   * @returns {string}
   */
  function joinIds(ids) {
    return ids
      .filter(Boolean)
      .map((id) => encodeURIComponent(id))
      .join(',');
  }

  /**
   * @param {string} raw
   * @returns {string[]}
   */
  function splitIds(raw) {
    if (!raw) return [];
    return raw
      .split(',')
      .map((s) => decodeURIComponent(s.trim()))
      .filter(Boolean);
  }

  /**
   * @param {MapUrlState} state
   * @returns {string}
   */
  function serialize(state) {
    const params = new URLSearchParams();
    if (state.filterRoutes.length) params.set('f', joinIds(state.filterRoutes));
    if (state.highlightRoutes.length) params.set('hl', joinIds(state.highlightRoutes));
    if (state.stopId) params.set('s', state.stopId);
    if (Number.isFinite(state.lat) && Number.isFinite(state.lng)) {
      params.set('c', `${state.lat.toFixed(5)},${state.lng.toFixed(5)}`);
    }
    if (Number.isFinite(state.zoom)) params.set('z', String(state.zoom));
    if (state.basemap === 'sat') params.set('b', 'sat');
    if (!state.vehicles) params.set('v', '0');
    if (!state.stops) params.set('st', '0');
    if (state.map3d) params.set('3d', '1');
    const qs = params.toString();
    return qs ? `${HASH_PREFIX}${qs}` : '';
  }

  /**
   * @returns {MapUrlState}
   */
  function parse() {
    const raw = location.hash.startsWith(HASH_PREFIX) ? location.hash.slice(1) : '';
    const state = emptyState();
    if (!raw) return state;

    const params = new URLSearchParams(raw);
    state.filterRoutes = splitIds(params.get('f') || '');
    state.highlightRoutes = splitIds(params.get('hl') || '');
    state.stopId = params.get('s') || null;

    const center = params.get('c');
    if (center) {
      const [latStr, lngStr] = center.split(',');
      const lat = Number.parseFloat(latStr);
      const lng = Number.parseFloat(lngStr);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        state.lat = lat;
        state.lng = lng;
      }
    }

    const zoom = Number.parseInt(params.get('z') || '', 10);
    if (Number.isFinite(zoom)) state.zoom = zoom;

    state.basemap = params.get('b') === 'sat' ? 'sat' : 'osm';
    if (params.has('v')) state.vehicles = params.get('v') !== '0';
    if (params.has('st')) state.stops = params.get('st') !== '0';
    state.map3d = params.get('3d') === '1';
    return state;
  }

  /**
   * @param {MapUrlState} state
   */
  function replace(state) {
    const next = serialize(state);
    const url = `${location.pathname}${location.search}${next}`;
    history.replaceState(null, '', url);
  }

  /**
   * @returns {Promise<string>}
   */
  async function copyShareLink(state) {
    const hash = serialize(state);
    const url = `${location.origin}${location.pathname}${location.search}${hash}`;
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return url;
    }
    const input = document.createElement('textarea');
    input.value = url;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);
    input.select();
    document.execCommand('copy');
    input.remove();
    return url;
  }

  global.TbmUrlState = { emptyState, parse, serialize, replace, copyShareLink };
})(typeof window !== 'undefined' ? window : globalThis);