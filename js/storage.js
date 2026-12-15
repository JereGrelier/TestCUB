/**
 * Safe localStorage access (private mode / blocked storage).
 */
(function initStorage(global) {
  /** @type {boolean|null} */
  let available = null;

  function probe() {
    if (available !== null) return available;
    try {
      const key = '__tbm_storage_probe__';
      localStorage.setItem(key, '1');
      localStorage.removeItem(key);
      available = true;
    } catch {
      available = false;
    }
    return available;
  }

  /**
   * @param {string} key
   * @param {string|null} value
   */
  function setItem(key, value) {
    if (!probe()) return false;
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * @param {string} key
   * @returns {string|null}
   */
  function getItem(key) {
    if (!probe()) return null;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  global.TbmStorage = { isAvailable: probe, getItem, setItem };
})(typeof window !== 'undefined' ? window : globalThis);