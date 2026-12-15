/**
 * Favorites (stops & lines) persisted in localStorage.
 */
(function initFavorites(global) {
  const STORAGE_KEY = 'tbm-live-favorites-v1';

  /**
   * @typedef {{ stops: string[], routes: string[] }} FavoritesData
   */

  /** @returns {FavoritesData} */
  function empty() {
    return { stops: [], routes: [] };
  }

  /** @returns {FavoritesData} */
  function load() {
    const raw = global.TbmStorage.getItem(STORAGE_KEY);
    if (!raw) return empty();
    try {
      const parsed = JSON.parse(raw);
      const stops = Array.isArray(parsed.stops) ? parsed.stops.filter((x) => typeof x === 'string') : [];
      const routes = Array.isArray(parsed.routes) ? parsed.routes.filter((x) => typeof x === 'string') : [];
      return { stops, routes };
    } catch {
      return empty();
    }
  }

  /** @param {FavoritesData} data */
  function save(data) {
    global.TbmStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  /**
   * @param {FavoritesData} data
   * @param {'stops'|'routes'} kind
   * @param {string} id
   */
  function toggle(data, kind, id) {
    const list = data[kind];
    const idx = list.indexOf(id);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(id);
    save(data);
    return idx < 0;
  }

  /**
   * @param {FavoritesData} data
   * @param {'stops'|'routes'} kind
   * @param {string} id
   */
  function isFavorite(data, kind, id) {
    return data[kind].includes(id);
  }

  global.TbmFavorites = { STORAGE_KEY, empty, load, save, toggle, isFavorite };
})(typeof window !== 'undefined' ? window : globalThis);