/**
 * Dark mode: prefers-color-scheme + manual override in localStorage.
 */
(function initTheme(global) {
  const STORAGE_KEY = 'tbm-theme-preference-v1';

  /** @typedef {'system'|'light'|'dark'} ThemePreference */

  /** @returns {ThemePreference} */
  function loadPreference() {
    const raw = global.TbmStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
    return 'system';
  }

  /** @param {ThemePreference} pref */
  function savePreference(pref) {
    global.TbmStorage.setItem(STORAGE_KEY, pref);
  }

  /** @param {ThemePreference} pref */
  function resolvedTheme(pref) {
    if (pref === 'light' || pref === 'dark') return pref;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  /** @param {ThemePreference} pref */
  function apply(pref) {
    const resolved = resolvedTheme(pref);
    if (pref === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = pref;
    document.documentElement.style.colorScheme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0b1220' : '#1565c0');

    const toggle = document.getElementById('theme-toggle');
    if (toggle) {
      toggle.setAttribute('aria-pressed', resolved === 'dark' ? 'true' : 'false');
      const label = resolved === 'dark' ? t('themeLight') : t('themeDark');
      toggle.textContent = resolved === 'dark' ? '☀' : '☾';
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('title', label);
    }

    global.dispatchEvent(
      new CustomEvent('tbm-theme-change', { detail: { resolved, pref } }),
    );
  }

  function getResolvedTheme() {
    return resolvedTheme(loadPreference());
  }

  function cyclePreference() {
    const order = /** @type {ThemePreference[]} */ (['system', 'light', 'dark']);
    const current = loadPreference();
    const next = order[(order.indexOf(current) + 1) % order.length];
    savePreference(next);
    apply(next);
    return next;
  }

  function start() {
    const pref = loadPreference();
    apply(pref);

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (loadPreference() === 'system') apply('system');
    });

    document.getElementById('theme-toggle')?.addEventListener('click', () => {
      cyclePreference();
    });
  }

  global.TbmTheme = { start, loadPreference, apply, getResolvedTheme };
})(typeof window !== 'undefined' ? window : globalThis);