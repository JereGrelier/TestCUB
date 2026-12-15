/**
 * GTFS-RT service alerts banner.
 */
(function initAlerts(global) {
  const REFRESH_MS = 60_000;
  const FETCH_TIMEOUT_MS = 20_000;

  /**
   * @typedef {Object} GtfsRtAlert
   * @property {string} [id]
   * @property {{ start?: number, end?: number }[]} activePeriods
   * @property {{ routeId?: string, stopId?: string }[]} informedEntities
   * @property {number} [cause]
   * @property {number} [effect]
   * @property {string} [headerText]
   * @property {string} [descriptionText]
   */

  /** @type {HTMLElement|null} */
  let bannerEl = null;
  /** @type {HTMLElement|null} */
  let listEl = null;
  /** @type {HTMLElement|null} */
  let liveRegionEl = null;
  /** @type {GtfsRtAlert[]} */
  let currentAlerts = [];
  /** @type {Set<string>} */
  const dismissedIds = new Set();
  /** @type {ReturnType<typeof setTimeout>|null} */
  let timer = null;
  /** @type {() => string} */
  let buildFeedUrl = () => '';
  /** @type {(routeId: string) => string} */
  let routeLabelFn = (id) => id;
  /** @type {() => Set<string>} */
  let getHighlightedRouteIds = () => new Set();
  /** @type {() => Map<string, { shortName?: string, id: string }>} */
  let getRoutesById = () => new Map();

  function ensureDom() {
    if (bannerEl) return;
    bannerEl = document.getElementById('alerts-banner');
    listEl = document.getElementById('alerts-list');
    liveRegionEl = document.getElementById('alerts-live');
    const dismiss = document.getElementById('alerts-dismiss');
    dismiss?.addEventListener('click', () => {
      if (!bannerEl) return;
      bannerEl.hidden = true;
      bannerEl.setAttribute('aria-hidden', 'true');
    });
  }

  /**
   * @param {GtfsRtAlert} alert
   * @param {number} nowSec
   */
  function isActive(alert, nowSec) {
    if (!alert.activePeriods?.length) return true;
    return alert.activePeriods.some((p) => {
      const start = p.start ?? 0;
      const end = p.end;
      return start <= nowSec && (end === undefined || nowSec < end);
    });
  }

  /**
   * @param {GtfsRtAlert} alert
   * @returns {string[]}
   */
  function affectedRouteLabels(alert) {
    const routes = getRoutesById();
    const labels = new Set();
    for (const ent of alert.informedEntities || []) {
      if (!ent.routeId) continue;
      labels.add(ent.routeId);
      for (const route of routes.values()) {
        if (route.id === ent.routeId || route.shortName === ent.routeId) {
          labels.add(routeLabelFn(route.id));
        }
      }
    }
    return [...labels].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  }

  /**
   * @param {GtfsRtAlert} alert
   * @returns {boolean}
   */
  function matchesHighlight(alert) {
    const highlighted = getHighlightedRouteIds();
    if (!highlighted.size) return false;
    const routes = getRoutesById();
    for (const ent of alert.informedEntities || []) {
      if (!ent.routeId) continue;
      for (const routeId of highlighted) {
        const route = routes.get(routeId);
        if (routeId === ent.routeId || route?.shortName === ent.routeId) return true;
      }
    }
    return false;
  }

  function render() {
    ensureDom();
    if (!bannerEl || !listEl) return;

    const visible = currentAlerts.filter((a) => a.id && !dismissedIds.has(a.id));
    listEl.replaceChildren();

    if (!visible.length) {
      bannerEl.hidden = true;
      bannerEl.setAttribute('aria-hidden', 'true');
      if (liveRegionEl) liveRegionEl.textContent = '';
      return;
    }

    bannerEl.hidden = false;
    bannerEl.setAttribute('aria-hidden', 'false');

    for (const alert of visible.slice(0, 6)) {
      const item = document.createElement('li');
      item.className = 'alerts-item';
      if (matchesHighlight(alert)) item.classList.add('alerts-item--highlight');

      const title = document.createElement('p');
      title.className = 'alerts-item-title';
      title.textContent = alert.headerText || t('alertsFallbackTitle');

      const body = document.createElement('p');
      body.className = 'alerts-item-body';
      body.textContent = alert.descriptionText || '';

      const meta = document.createElement('p');
      meta.className = 'alerts-item-meta';
      const lines = affectedRouteLabels(alert);
      if (lines.length) {
        meta.textContent = `${t('alertsAffectedLines')} ${lines.join(', ')}`;
      } else if (alert.effect !== undefined) {
        meta.textContent = tField('alertEffect', alert.effect, '');
      }

      item.append(title);
      if (body.textContent) item.append(body);
      if (meta.textContent) item.append(meta);

      if (alert.id) {
        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'btn-text alerts-item-dismiss';
        dismissBtn.textContent = t('alertsDismissOne');
        dismissBtn.setAttribute('aria-label', t('alertsDismissOneAria', alert.headerText || alert.id));
        dismissBtn.addEventListener('click', () => {
          dismissedIds.add(/** @type {string} */ (alert.id));
          render();
        });
        item.append(dismissBtn);
      }

      listEl.appendChild(item);
    }

    if (liveRegionEl) {
      liveRegionEl.textContent = t('alertsLiveCount', visible.length);
    }
  }

  async function refresh() {
    ensureDom();
    try {
      const url = buildFeedUrl();
      const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!response.ok) return;
      const buffer = await response.arrayBuffer();
      const decoded = global.GtfsRtDecode.decodeGtfsRtAlerts(buffer);
      const nowSec = Math.floor(Date.now() / 1000);
      currentAlerts = decoded.filter((a) => isActive(a, nowSec));
      render();
    } catch {
      /* fail silently */
    }
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    if (document.hidden) return;
    timer = setTimeout(() => {
      refresh().finally(schedule);
    }, REFRESH_MS);
  }

  /**
   * @param {object} options
   * @param {() => string} options.buildFeedUrl
   * @param {(routeId: string) => string} options.routeLabel
   * @param {() => Set<string>} options.getHighlightedRouteIds
   * @param {() => Map<string, object>} options.getRoutesById
   */
  function start(options) {
    buildFeedUrl = options.buildFeedUrl;
    routeLabelFn = options.routeLabel;
    getHighlightedRouteIds = options.getHighlightedRouteIds;
    getRoutesById = options.getRoutesById;
    ensureDom();
    refresh().finally(schedule);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (timer) clearTimeout(timer);
        timer = null;
      } else {
        refresh().finally(schedule);
      }
    });
  }

  function onHighlightChange() {
    render();
  }

  global.TbmAlerts = { start, onHighlightChange };
})(typeof window !== 'undefined' ? window : globalThis);