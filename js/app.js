/**
 * @typedef {Object} TbmConfig
 * @property {string} feedKey
 * @property {string} apiKey
 * @property {number} vehicleRefreshMs
 * @property {[number, number]} mapCenter
 * @property {number} mapZoom
 * @property {number} minStopZoom
 * @property {number} departureLookAheadSec
 */

/** @type {TbmConfig} */
const CONFIG = {
  feedKey: 'bordeaux',
  apiKey: 'opendata-bordeaux-metropole-flux-gtfs-rt',
  vehicleRefreshMs: 12_000,
  mapCenter: [44.8378, -0.5792],
  mapZoom: 12,
  minStopZoom: 14,
  departureLookAheadSec: 7200,
  ...window.TBM_CONFIG,
};

const API_BASE = 'https://bdx.mecatran.com/utw/ws';
const HEX_COLOR = /^[0-9A-Fa-f]{6}$/;
const DEFAULT_ROUTE_COLOR = '#1565c0';
const DEFAULT_ROUTE_TEXT_COLOR = '#ffffff';
const VEHICLE_FETCH_TIMEOUT_MS = 15_000;
const STATIC_FETCH_TIMEOUT_MS = 30_000;
const DEPARTURE_FETCH_TIMEOUT_MS = 10_000;

applyI18nDom();

const statusEl = document.getElementById('status');
const stopsToggle = document.getElementById('stops-toggle');
const vehiclesToggle = document.getElementById('vehicles-toggle');
const map3dToggle = document.getElementById('map3d-toggle');
const map3dSatelliteHintEl = document.getElementById('map3d-satellite-hint');
const routeSearchEl = document.getElementById('route-search');
const routeListEl = document.getElementById('route-list');
const routeResetEl = document.getElementById('route-reset');
const highlightClearEl = document.getElementById('highlight-clear');
const favoritesPanelEl = document.getElementById('favorites-panel');
const shareLinkEl = document.getElementById('share-link');

/** @type {ReturnType<typeof TbmFavorites.load>} */
let favoritesData = TbmFavorites.load();
let basemapId = 'osm';
let map3dEnabled = false;
let urlSyncPaused = false;

const MAP_3D_PITCH_DEG = 55;
const TBM_BUILDINGS_3D_LAYER = 'tbm-buildings-3d';
const TBM_VEHICLES_3D_LAYER = 'tbm-vehicles-3d';
const BUILDINGS_MIN_ZOOM = 15;
const reducedMotionMq =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

const EMPTY_GEOJSON = { type: 'FeatureCollection', features: [] };
const VECTOR_STYLE_LIGHT_URL = 'https://tiles.openfreemap.org/styles/liberty';
const VECTOR_STYLE_DARK_URL = 'https://tiles.openfreemap.org/styles/dark';
const GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const TBM_DATA_ATTRIBUTION =
  'Données TBM — Bordeaux Métropole (Licence Ouverte)';
const SATELLITE_STYLE = {
  version: 8,
  glyphs: GLYPHS_URL,
  sources: {
    eox: {
      type: 'raster',
      tiles: [
        'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
      ],
      tileSize: 256,
      maxzoom: 14,
      attribution:
        'EOxCloudless <a href="https://cloudless.eox.at">cloudless.eox.at</a> by <a href="https://eox.at">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2020) — <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a>',
    },
  },
  layers: [{ id: 'eox-raster', type: 'raster', source: 'eox' }],
};

/** @type {boolean} */
let mapOverlaysReady = false;
/** @type {string|null} */
let loadedVectorStyleUrl = null;
/** @type {ReturnType<typeof setTimeout>|null} */
let refreshTimer = null;
let refreshInFlight = false;
let refreshGeneration = 0;
/** @type {string|null} */
let routesError = null;
/** @type {string|null} */
let stopsError = null;
/** @type {{ kind: string, message: string }} */
let vehiclesStatus = { kind: 'loading', message: t('loadingVehicles') };
/** @type {Map<string, object>} */
const routesById = new Map();
/** @type {Map<string, object>} */
const stopsById = new Map();
/** @type {Map<string, object[]>} */
const patternsByRouteId = new Map();
/** @type {Set<string>} */
const selectedRouteIds = new Set();
/** @type {Set<string>} */
const highlightedRouteIds = new Set();
/** @type {Set<string>} */
const activeRouteIds = new Set();
/** @type {object[]} */
let stopsData = [];
/** @type {object[]} */
let lastVehiclePositions = [];
/** @type {Date|null} */
let lastVehicleFetchAt = null;
let stopsZoomHint = '';
let patternsLoadPromise = null;
let polylineRenderGeneration = 0;
/** @type {string|null} */
let pendingPopupStopId = null;
/** @type {string|null} */
let pendingPopupVehicleId = null;
/** @type {string|null} */
let urlStopId = null;

function planThemeForMap() {
  const dataTheme = document.documentElement.dataset.theme;
  if (dataTheme === 'dark' || dataTheme === 'light') return dataTheme;
  return TbmTheme.getResolvedTheme();
}

function planVectorStyleUrl() {
  return planThemeForMap() === 'dark' ? VECTOR_STYLE_DARK_URL : VECTOR_STYLE_LIGHT_URL;
}

/** @param {'osm'|'sat'} id */
function basemapStyleFor(id) {
  return id === 'sat' ? SATELLITE_STYLE : planVectorStyleUrl();
}

function openFreeMapBackgroundIsDark() {
  try {
    const bg = map
      .getStyle()
      ?.layers?.find((layer) => layer.id === 'background')?.paint?.['background-color'];
    const compact = typeof bg === 'string' ? bg.replace(/\s/g, '') : '';
    return compact === 'rgb(12,12,12)' || compact === '#0c0c0c' || compact === '#0c0c0cff';
  } catch {
    return false;
  }
}

function planStyleMatchesTheme() {
  return basemapId === 'osm' && loadedVectorStyleUrl === planVectorStyleUrl();
}

function syncPlanStyleToTheme() {
  if (basemapId !== 'osm') return;
  const targetUrl = planVectorStyleUrl();
  if (loadedVectorStyleUrl === targetUrl) {
    if (!mapOverlaysReady && map.isStyleLoaded()) ensureMapOverlays();
    return;
  }
  mapOverlaysReady = false;
  loadedVectorStyleUrl = null;
  map.setStyle(targetUrl);
  // MapLibre may omit style.load when re-applying the same style URL as the initial map.
  map.once('idle', onMapStyleLoad);
}

function reconcilePlanStyleWithTheme() {
  if (basemapId !== 'osm' || !map.isStyleLoaded()) return;
  if (planStyleMatchesTheme()) {
    if (!mapOverlaysReady) ensureMapOverlays();
    return;
  }
  syncPlanStyleToTheme();
}

function markVectorStyleLoaded() {
  if (basemapId === 'osm') loadedVectorStyleUrl = planVectorStyleUrl();
  else loadedVectorStyleUrl = null;
}

class BasemapToggleControl {
  onAdd() {
    this._container = document.createElement('div');
    this._container.className = 'maplibregl-ctrl maplibregl-ctrl-group tbm-basemap-ctrl';

    this._planBtn = document.createElement('button');
    this._planBtn.type = 'button';
    this._planBtn.textContent = 'Plan';
    this._planBtn.title = 'Plan';
    this._planBtn.setAttribute('aria-label', 'Plan');

    this._satBtn = document.createElement('button');
    this._satBtn.type = 'button';
    this._satBtn.textContent = 'Sat';
    this._satBtn.title = 'Satellite';
    this._satBtn.setAttribute('aria-label', 'Satellite');

    for (const btn of [this._planBtn, this._satBtn]) {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        applyBasemap(btn === this._satBtn ? 'sat' : 'osm');
        scheduleUrlSync();
      });
    }

    this._container.append(this._planBtn, this._satBtn);
    this._syncButtons();
    return this._container;
  }

  onRemove() {
    this._container.remove();
  }

  _syncButtons() {
    const sat = basemapId === 'sat';
    this._planBtn.classList.toggle('is-active', !sat);
    this._satBtn.classList.toggle('is-active', sat);
    this._planBtn.setAttribute('aria-pressed', sat ? 'false' : 'true');
    this._satBtn.setAttribute('aria-pressed', sat ? 'true' : 'false');
  }
}

TbmTheme.start();

maplibregl.setWorkerUrl('vendor/maplibre-gl/maplibre-gl-csp-worker.js?v=1');

const initialCenter = [CONFIG.mapCenter[1], CONFIG.mapCenter[0]];

const map = new maplibregl.Map({
  container: 'map',
  style: planVectorStyleUrl(),
  center: initialCenter,
  zoom: CONFIG.mapZoom,
  pitch: 0,
  maxPitch: 60,
  attributionControl: false,
  maxZoom: 19,
});

function vehicles3dLayerActive() {
  return map3dEnabled && vehiclesToggle.checked;
}

function vehicleLngLatInMapView(lng, lat) {
  const bounds = map.getBounds();
  const pad = 0.0025;
  return (
    lng >= bounds.getWest() - pad &&
    lng <= bounds.getEast() + pad &&
    lat >= bounds.getSouth() - pad &&
    lat <= bounds.getNorth() + pad
  );
}

const vehicle3dController = TbmVehicles3d.createController({
  setSourceGeoJson: (data) => setSourceGeoJson('tbm-vehicles-3d', data),
  isActive: () => vehicles3dLayerActive() && mapOverlaysReady,
  isReducedMotion: () => reducedMotionMq?.matches === true,
  getAnimDurationMs: () => CONFIG.vehicleRefreshMs,
  isLngLatInView: (lng, lat) => vehicleLngLatInMapView(lng, lat),
});

function stackVehicles3dLayer() {
  if (!map.getLayer(TBM_VEHICLES_3D_LAYER)) return;
  const beforeId = map.getLayer('tbm-vehicles-heading')
    ? 'tbm-vehicles-heading'
    : map.getLayer('tbm-stops-circle')
      ? 'tbm-stops-circle'
      : undefined;
  try {
    map.moveLayer(TBM_VEHICLES_3D_LAYER, beforeId);
  } catch {
    /* style rebuilding */
  }
}

let vehicles3dInteractionsBound = false;

function ensureVehicles3dLayer() {
  if (!map.getSource('tbm-vehicles-3d')) {
    map.addSource('tbm-vehicles-3d', { type: 'geojson', data: EMPTY_GEOJSON });
  }
  if (!map.getLayer(TBM_VEHICLES_3D_LAYER)) {
    map.addLayer({
      id: TBM_VEHICLES_3D_LAYER,
      type: 'fill-extrusion',
      source: 'tbm-vehicles-3d',
      minzoom: 13,
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': ['coalesce', ['get', 'color'], DEFAULT_ROUTE_COLOR],
        'fill-extrusion-height': ['coalesce', ['get', 'height'], 3.4],
        'fill-extrusion-base': ['coalesce', ['get', 'base'], 0.9],
        // MapLibre 4.7 fill-extrusion-opacity rejects data expressions; dim via feature color.
        'fill-extrusion-opacity': 0.96,
      },
    });
    stackVehicles3dLayer();
  }
  if (!vehicles3dInteractionsBound) {
    vehicles3dInteractionsBound = true;
    map.on('mouseenter', TBM_VEHICLES_3D_LAYER, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', TBM_VEHICLES_3D_LAYER, () => {
      map.getCanvas().style.cursor = '';
    });
    map.on('click', TBM_VEHICLES_3D_LAYER, (event) => {
      event.originalEvent?.stopPropagation();
      const feature = event.features?.[0];
      if (!feature) return;
      const props = feature.properties || {};
      const routeId = props.routeId || '';
      onMarkerActivate(routeId ? [routeId] : [], event.originalEvent, null, props.vehicleId || null);
    });
  }
}

function syncVehicleLayerVisibility() {
  const show3d = vehicles3dLayerActive();
  for (const layerId of ['tbm-vehicles-heading', 'tbm-vehicles-label']) {
    if (map.getLayer(layerId)) {
      map.setLayoutProperty(layerId, 'visibility', show3d ? 'none' : 'visible');
    }
  }
  if (map.getLayer(TBM_VEHICLES_3D_LAYER)) {
    map.setLayoutProperty(TBM_VEHICLES_3D_LAYER, 'visibility', show3d ? 'visible' : 'none');
  }
  if (!show3d) vehicle3dController.clear();
  else renderVehicles(lastVehiclePositions);
}

const mapPopup = new maplibregl.Popup({
  closeButton: true,
  maxWidth: '300px',
  className: 'tbm-map-popup',
});

map.addControl(
  new maplibregl.AttributionControl({
    compact: true,
    customAttribution: TBM_DATA_ATTRIBUTION,
  }),
  'bottom-left',
);
map.addControl(
  new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }),
  'bottom-right',
);
/** @type {BasemapToggleControl|null} */
let basemapControl = null;
basemapControl = new BasemapToggleControl();
map.addControl(basemapControl, 'bottom-right');

map.on('load', () => {
  markVectorStyleLoaded();
  reconcilePlanStyleWithTheme();
  ensureMapOverlays();
});
function onMapStyleLoad() {
  markVectorStyleLoaded();
  vehicles3dInteractionsBound = false;
  const rebuild = () => {
    if (!map.isStyleLoaded()) {
      map.once('idle', rebuild);
      return;
    }
    ensureMapOverlays();
    if (!map.getSource('tbm-vehicles') || !map.getLayer(TBM_VEHICLES_3D_LAYER)) {
      map.once('idle', rebuild);
      return;
    }
    reconcilePlanStyleWithTheme();
  };
  rebuild();
}

map.on('style.load', onMapStyleLoad);
map.on('moveend', () => {
  scheduleUrlSync();
  if (vehicles3dLayerActive()) vehicle3dController.invalidateView();
});
map.on('zoomend', () => {
  renderStops();
  scheduleUrlSync();
  if (vehicles3dLayerActive()) vehicle3dController.invalidateView();
});
map.on('click', (event) => {
  const hits = map.queryRenderedFeatures(event.point, {
    layers: ['tbm-vehicles-label', 'tbm-stops-circle'],
  });
  if (!hits.length) clearHighlight();
});

mapPopup.on('close', () => {
  if (urlStopId) {
    urlStopId = null;
    scheduleUrlSync();
  }
});

globalThis.addEventListener('tbm-theme-change', () => {
  syncPlanStyleToTheme();
  updateBuildingExtrusionPaint();
});

function buildingExtrusionColor() {
  return planThemeForMap() === 'dark' ? '#8e9db3' : '#d9d3cb';
}

function buildingExtrusionOpacity() {
  return planThemeForMap() === 'dark' ? 0.94 : 0.82;
}

function syncFlatBuildingFootprints() {
  if (!map.getLayer('building')) return;
  const hideFlat = map3dEnabled && basemapId === 'osm';
  map.setLayoutProperty('building', 'visibility', hideFlat ? 'none' : 'visible');
}

function suppressNativeBuilding3d() {
  if (map.getLayer('building-3d')) {
    map.setLayoutProperty('building-3d', 'visibility', 'none');
  }
}

function insertBeforeIdForBuildings3d() {
  const layers = map.getStyle()?.layers || [];
  const buildingIdx = layers.findIndex((layer) => layer.id === 'building');
  if (buildingIdx >= 0) {
    for (let i = buildingIdx + 1; i < layers.length; i += 1) {
      const candidate = layers[i];
      if (!candidate.id.startsWith('tbm-')) return candidate.id;
    }
  }
  if (map.getLayer('tbm-routes-line')) return 'tbm-routes-line';
  for (const layer of layers) {
    if (layer.type === 'symbol' && !layer.id.startsWith('tbm-')) return layer.id;
  }
  return undefined;
}

function map3dBuildingsVisible() {
  return map3dEnabled && basemapId === 'osm' && map.getLayer(TBM_BUILDINGS_3D_LAYER);
}

function updateBuildingExtrusionPaint() {
  if (!map.getLayer(TBM_BUILDINGS_3D_LAYER)) return;
  map.setPaintProperty(TBM_BUILDINGS_3D_LAYER, 'fill-extrusion-color', buildingExtrusionColor());
  map.setPaintProperty(TBM_BUILDINGS_3D_LAYER, 'fill-extrusion-opacity', buildingExtrusionOpacity());
}

function syncMap3dSatelliteHint() {
  if (!map3dSatelliteHintEl) return;
  const show = map3dEnabled && basemapId === 'sat';
  map3dSatelliteHintEl.hidden = !show;
}

function syncTransitSymbolPitch() {
  const elevated = map3dBuildingsVisible();
  const pitchAlign = elevated ? 'viewport' : 'map';
  for (const layerId of ['tbm-vehicles-heading', 'tbm-vehicles-label']) {
    if (map.getLayer(layerId)) {
      map.setLayoutProperty(layerId, 'text-pitch-alignment', pitchAlign);
    }
  }
  if (map.getLayer('tbm-stops-circle')) {
    map.setPaintProperty('tbm-stops-circle', 'circle-pitch-alignment', pitchAlign);
  }
  if (map.getLayer('tbm-routes-line')) {
    map.setPaintProperty('tbm-routes-line', 'line-opacity', elevated ? 0.95 : 0.85);
  }
}

function ensure3dBuildingsLayer() {
  if (basemapId !== 'osm' || !map.getSource('openmaptiles')) return;

  suppressNativeBuilding3d();

  const visible = map3dEnabled ? 'visible' : 'none';
  if (!map.getLayer(TBM_BUILDINGS_3D_LAYER)) {
    map.addLayer(
      {
        id: TBM_BUILDINGS_3D_LAYER,
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: BUILDINGS_MIN_ZOOM,
        filter: ['all', ['!', ['has', 'hide_3d']], ['>', ['coalesce', ['get', 'render_height'], 0], 0]],
        layout: { visibility: visible },
        paint: {
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 0],
          'fill-extrusion-color': buildingExtrusionColor(),
          'fill-extrusion-opacity': buildingExtrusionOpacity(),
        },
      },
      insertBeforeIdForBuildings3d(),
    );
  } else {
    map.setLayoutProperty(TBM_BUILDINGS_3D_LAYER, 'visibility', visible);
    updateBuildingExtrusionPaint();
  }
  syncFlatBuildingFootprints();
}

function applyMap3dView({ animate = true } = {}) {
  if (map3dToggle) map3dToggle.checked = map3dEnabled;
  syncVehicleLayerVisibility();

  const targetPitch = map3dEnabled && basemapId === 'osm' ? MAP_3D_PITCH_DEG : 0;
  if (animate) {
    map.easeTo({ pitch: targetPitch, duration: 500 });
  } else {
    map.setPitch(targetPitch);
  }

  if (map.getLayer(TBM_BUILDINGS_3D_LAYER)) {
    map.setLayoutProperty(
      TBM_BUILDINGS_3D_LAYER,
      'visibility',
      map3dEnabled && basemapId === 'osm' ? 'visible' : 'none',
    );
  }

  syncFlatBuildingFootprints();
  syncMap3dSatelliteHint();
  syncTransitSymbolPitch();
  scheduleUrlSync();
}

function setMap3dEnabled(next, options = {}) {
  map3dEnabled = Boolean(next);
  applyMap3dView(options);
}

function ensureMapOverlays() {
  if (!map.isStyleLoaded()) return;
  ensure3dBuildingsLayer();
  const needsDataLayers = !map.getSource('tbm-routes');
  if (needsDataLayers) {
    map.addSource('tbm-routes', { type: 'geojson', data: EMPTY_GEOJSON });
    map.addSource('tbm-stops', { type: 'geojson', data: EMPTY_GEOJSON });
    map.addSource('tbm-vehicles', { type: 'geojson', data: EMPTY_GEOJSON });
    map.addLayer({
      id: 'tbm-routes-line',
      type: 'line',
      source: 'tbm-routes',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': ['coalesce', ['get', 'color'], DEFAULT_ROUTE_COLOR],
        'line-width': 5,
        'line-opacity': 0.85,
      },
    });

    map.addLayer({
      id: 'tbm-stops-circle',
      type: 'circle',
      source: 'tbm-stops',
      minzoom: CONFIG.minStopZoom,
      paint: {
        'circle-radius': ['case', ['==', ['get', 'highlight'], 1], 7, 5],
        'circle-color': '#1565c0',
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
        'circle-opacity': ['case', ['==', ['get', 'dim'], 1], 0.22, 1],
        'circle-pitch-alignment': 'map',
      },
    });

    map.addLayer({
      id: 'tbm-vehicles-heading',
      type: 'symbol',
      source: 'tbm-vehicles',
      layout: {
        'text-field': '▲',
        'text-size': 10,
        'text-rotate': ['coalesce', ['get', 'bearing'], 0],
        'text-rotation-alignment': 'map',
        'text-pitch-alignment': 'map',
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-offset': [0, 1.15],
      },
      paint: {
        'text-color': [
          'case',
          ['==', ['get', 'kind'], 'tram'],
          '#c62828',
          '#263238',
        ],
        'text-opacity': ['case', ['==', ['get', 'dim'], 1], 0.22, 1],
      },
    });

    map.addLayer({
      id: 'tbm-vehicles-label',
      type: 'symbol',
      source: 'tbm-vehicles',
      layout: {
        'text-field': ['coalesce', ['get', 'label'], ''],
        'text-size': 11,
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-pitch-alignment': 'map',
      },
      paint: {
        'text-color': ['coalesce', ['get', 'textColor'], '#ffffff'],
        'text-halo-color': ['coalesce', ['get', 'color'], DEFAULT_ROUTE_COLOR],
        'text-halo-width': 3,
        'text-opacity': ['case', ['==', ['get', 'dim'], 1], 0.22, 1],
      },
    });

    for (const layerId of ['tbm-vehicles-label', 'tbm-stops-circle']) {
      map.on('mouseenter', layerId, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layerId, () => {
        map.getCanvas().style.cursor = '';
      });
    }

    map.on('click', 'tbm-vehicles-label', (event) => {
      event.originalEvent?.stopPropagation();
      const feature = event.features?.[0];
      if (!feature) return;
      const props = feature.properties || {};
      const routeId = props.routeId || '';
      onMarkerActivate(routeId ? [routeId] : [], event.originalEvent, null, props.vehicleId || null);
    });

    map.on('click', 'tbm-stops-circle', (event) => {
      event.originalEvent?.stopPropagation();
      const feature = event.features?.[0];
      if (!feature) return;
      const stopId = feature.properties?.id;
      if (!stopId) return;
      const stop = stopsById.get(stopId);
      if (!stop) return;
      urlStopId = stopId;
      onMarkerActivate(stop.routeIds || [], event.originalEvent, stopId);
    });
  }

  ensureVehicles3dLayer();
  mapOverlaysReady = true;
  basemapControl?._syncButtons();
  stackVehicles3dLayer();
  applyMap3dView({ animate: false });
  syncTransitSymbolPitch();
  syncVehicleLayerVisibility();

  renderRoutePolylines();
  renderStops();
  renderVehicles(lastVehiclePositions);
}

/** @param {object} stop @param {number[]} lngLat */
function openStopPopup(stop, lngLat) {
  const popupParts = stopPopupShell(stop);
  mapPopup.setDOMContent(popupParts.el);
  mapPopup.setLngLat(lngLat).addTo(map);
  urlStopId = stop.id;
  scheduleUrlSync();
  loadStopDepartures(stop.id, popupParts.deps);
}

function apiUrl(path) {
  const url = new URL(`${API_BASE}${path}`);
  url.searchParams.set('apiKey', CONFIG.apiKey);
  return url.toString();
}

function alertsFeedUrl() {
  return apiUrl(`/gtfsfeed/alerts/${CONFIG.feedKey}`);
}

function routeLabel(routeId) {
  const route = routesById.get(routeId);
  return route?.shortName || routeId;
}

function sanitizeHexColor(color, fallback) {
  return typeof color === 'string' && HEX_COLOR.test(color) ? `#${color}` : fallback;
}

function routeColor(routeId) {
  const route = routesById.get(routeId);
  return sanitizeHexColor(route?.color, DEFAULT_ROUTE_COLOR);
}

function routeTextColor(routeId) {
  const route = routesById.get(routeId);
  return sanitizeHexColor(route?.textColor, DEFAULT_ROUTE_TEXT_COLOR);
}

function collectUrlState() {
  const center = map.getCenter();
  return {
    filterRoutes: [...selectedRouteIds],
    highlightRoutes: [...highlightedRouteIds],
    stopId: urlStopId,
    lat: center.lat,
    lng: center.lng,
    zoom: map.getZoom(),
    basemap: basemapId === 'sat' ? 'sat' : 'osm',
    vehicles: vehiclesToggle.checked,
    stops: stopsToggle.checked,
    map3d: map3dEnabled,
  };
}

let urlSyncTimer = null;
function scheduleUrlSync() {
  if (urlSyncPaused) return;
  if (urlSyncTimer) clearTimeout(urlSyncTimer);
  urlSyncTimer = setTimeout(() => {
    TbmUrlState.replace(collectUrlState());
  }, 200);
}

function applyBasemap(id) {
  const next = id === 'sat' ? 'sat' : 'osm';
  if (next === basemapId) {
    if (next === 'osm') syncPlanStyleToTheme();
    else basemapControl?._syncButtons();
    return;
  }
  basemapId = next;
  mapOverlaysReady = false;
  loadedVectorStyleUrl = null;
  map.setStyle(basemapStyleFor(basemapId));
  map.once('idle', onMapStyleLoad);
  basemapControl?._syncButtons();
  syncMap3dSatelliteHint();
}

function applyUrlState(state) {
  urlSyncPaused = true;
  selectedRouteIds.clear();
  for (const id of state.filterRoutes) selectedRouteIds.add(id);

  vehiclesToggle.checked = state.vehicles;
  stopsToggle.checked = state.stops;
  map3dEnabled = state.map3d;

  applyBasemap(state.basemap);

  if (Number.isFinite(state.lat) && Number.isFinite(state.lng) && Number.isFinite(state.zoom)) {
    map.jumpTo({ center: [state.lng, state.lat], zoom: state.zoom });
  }
  applyMap3dView({ animate: false });

  highlightedRouteIds.clear();
  for (const id of state.highlightRoutes) highlightedRouteIds.add(id);
  highlightClearEl.hidden = highlightedRouteIds.size === 0;

  if (state.stopId) {
    urlStopId = state.stopId;
    pendingPopupStopId = state.stopId;
  }

  renderRouteList();
  updateRouteListHighlightState();
  renderRoutePolylines();
  renderStops();
  renderVehicles(lastVehiclePositions);
  renderStatus();
  urlSyncPaused = false;
  scheduleUrlSync();
}

function matchesRouteFilter(routeId) {
  return selectedRouteIds.size === 0 || selectedRouteIds.has(routeId);
}

function stopMatchesFilter(stop) {
  if (selectedRouteIds.size === 0) return true;
  const ids = stop.routeIds || [];
  return ids.some((id) => selectedRouteIds.has(id));
}

function isHighlighted(routeId) {
  return highlightedRouteIds.size > 0 && highlightedRouteIds.has(routeId);
}

function isDimmed(routeId) {
  return highlightedRouteIds.size > 0 && !highlightedRouteIds.has(routeId);
}

function stopServesHighlight(routeIds) {
  return routeIds.some((id) => isHighlighted(id));
}

function selectedRoutesSummary() {
  if (selectedRouteIds.size === 0) return '';
  const labels = [...selectedRouteIds].map(routeLabel).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  return t('filterSummary', labels.join(', '));
}

function highlightSummary() {
  if (highlightedRouteIds.size === 0) return '';
  const labels = [...highlightedRouteIds].map(routeLabel).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  return t('highlightSummary', labels.join(', '));
}

function renderStatus() {
  const parts = [];
  let kind = 'ok';

  if (routesError) {
    parts.push(t('routesError', routesError));
    kind = 'error';
  }

  if (stopsError) {
    parts.push(t('stopsError', stopsError));
    kind = 'error';
  }

  if (stopsZoomHint) {
    parts.push(stopsZoomHint);
    if (kind === 'ok') kind = 'loading';
  }

  parts.push(vehiclesStatus.message + selectedRoutesSummary() + highlightSummary());

  if (vehiclesStatus.kind === 'error') {
    kind = 'error';
  } else if (vehiclesStatus.kind === 'loading' && kind !== 'error') {
    kind = 'loading';
  }

  statusEl.className = kind;
  statusEl.textContent = parts.join(' · ');
}

function formatTime(date) {
  return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDepartureTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function appendLine(parent, text) {
  const line = document.createElement('div');
  line.textContent = text;
  parent.appendChild(line);
}

function createFavoriteButton(kind, id, label) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn-fav';
  const isFav = TbmFavorites.isFavorite(favoritesData, kind, id);
  btn.textContent = isFav ? '★' : '☆';
  btn.setAttribute(
    'aria-label',
    `${isFav ? t('favoriteRemove') : t('favoriteAdd')} ${label}`,
  );
  btn.setAttribute('aria-pressed', isFav ? 'true' : 'false');
  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    const nowFav = TbmFavorites.toggle(favoritesData, kind, id);
    btn.textContent = nowFav ? '★' : '☆';
    btn.setAttribute('aria-pressed', nowFav ? 'true' : 'false');
    btn.setAttribute(
      'aria-label',
      `${nowFav ? t('favoriteRemove') : t('favoriteAdd')} ${label}`,
    );
    renderFavorites();
    if (kind === 'routes') renderRouteList();
  });
  return btn;
}

function renderFavorites() {
  if (!favoritesPanelEl) return;
  favoritesPanelEl.replaceChildren();

  const hasAny = favoritesData.stops.length > 0 || favoritesData.routes.length > 0;
  if (!hasAny) {
    const empty = document.createElement('p');
    empty.className = 'favorites-empty';
    empty.textContent = t('favoritesEmpty');
    favoritesPanelEl.appendChild(empty);
    return;
  }

  if (favoritesData.routes.length) {
    const h = document.createElement('h3');
    h.className = 'favorites-subtitle';
    h.textContent = t('favoritesRoutes');
    favoritesPanelEl.appendChild(h);
    const list = document.createElement('div');
    list.className = 'favorites-list';
    for (const routeId of favoritesData.routes) {
      const route = routesById.get(routeId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'favorites-jump';
      btn.textContent = route ? routeLabel(routeId) : routeId;
      btn.addEventListener('click', () => {
        selectedRouteIds.clear();
        selectedRouteIds.add(routeId);
        setHighlight([routeId]);
        renderRouteList();
        scheduleUrlSync();
      });
      list.appendChild(btn);
    }
    favoritesPanelEl.appendChild(list);
  }

  if (favoritesData.stops.length) {
    const h = document.createElement('h3');
    h.className = 'favorites-subtitle';
    h.textContent = t('favoritesStops');
    favoritesPanelEl.appendChild(h);
    const list = document.createElement('div');
    list.className = 'favorites-list';
    for (const stopId of favoritesData.stops) {
      const stop = stopsById.get(stopId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'favorites-jump';
      btn.textContent = stop?.name || stopId;
      btn.addEventListener('click', () => {
        if (!stop) return;
        map.jumpTo({
          center: [stop.longitude, stop.latitude],
          zoom: Math.max(map.getZoom(), CONFIG.minStopZoom),
        });
        urlStopId = stopId;
        pendingPopupStopId = stopId;
        setHighlight(stop.routeIds || []);
        renderStops();
        scheduleUrlSync();
      });
      list.appendChild(btn);
    }
    favoritesPanelEl.appendChild(list);
  }
}

function vehiclePopup(v) {
  const el = document.createElement('div');
  const title = document.createElement('strong');
  const route = routesById.get(v.routeId);
  title.textContent = route?.longName
    ? t('lineLabel', routeLabel(v.routeId), route.longName)
    : t('lineLabel', routeLabel(v.routeId), '');
  el.appendChild(title);
  appendLine(el, `${t('vehicleId')} ${v.vehicleId ?? ''}`);
  if (v.stopId) appendLine(el, `Arrêt : ${v.stopId}`);
  if (v.stopStatus) appendLine(el, `Statut : ${tField('stopStatus', v.stopStatus, v.stopStatus)}`);
  return el;
}

function stopPopupShell(stop) {
  const el = document.createElement('div');
  const head = document.createElement('div');
  head.className = 'popup-head';
  const title = document.createElement('strong');
  title.textContent = stop.name || stop.id || '';
  head.appendChild(title);
  head.appendChild(createFavoriteButton('stops', stop.id, stop.name || stop.id));
  el.appendChild(head);
  appendLine(el, `${t('stopIdLabel')} ${stop.id ?? ''}`);
  if (stop.code) appendLine(el, `${t('stopCode')} ${stop.code}`);
  const lines = (stop.routeIds || []).map(routeLabel).join(', ');
  if (lines) appendLine(el, `${t('stopLines')} ${lines}`);

  const deps = document.createElement('div');
  deps.className = 'stop-departures loading';
  deps.textContent = t('departuresLoading');
  el.appendChild(deps);
  return { el, deps };
}

function renderDepartures(container, data, errorMessage) {
  container.classList.remove('loading');
  container.replaceChildren();

  if (errorMessage) {
    container.textContent = errorMessage;
    return;
  }

  const departures = (data?.departures || []).filter((dep) => !dep.cancelled);
  if (!departures.length) {
    container.textContent = t('departuresNone');
    return;
  }

  const heading = document.createElement('div');
  heading.className = 'departures-title';
  heading.textContent = t('departuresTitle');
  container.appendChild(heading);

  for (const dep of departures.slice(0, 8)) {
    const line = document.createElement('div');
    line.className = 'departure-row';
    const label = routeLabel(dep.routeId);
    const time = formatDepartureTime(dep.departureTime || dep.arrivalTime);
    const realtime = dep.realtime ? '' : t('departureScheduled');
    const headsign = dep.headsign ? ` → ${dep.headsign}` : '';
    line.textContent = t('departureRow', label, headsign, time, realtime);
    container.appendChild(line);
  }
}

async function loadStopDepartures(stopId, container) {
  container.classList.add('loading');
  container.textContent = t('departuresLoading');
  try {
    const url = apiUrl(
      `/realtime/stop/${CONFIG.feedKey}/${encodeURIComponent(stopId)}?lookAheadSec=${CONFIG.departureLookAheadSec}`,
    );
    const data = await fetchJson(url, { signal: AbortSignal.timeout(DEPARTURE_FETCH_TIMEOUT_MS) });
    renderDepartures(container, data, null);
  } catch (error) {
    renderDepartures(container, null, t('departuresUnavailable', formatFetchError(error)));
  }
}

function formatFetchError(error) {
  if (error.name === 'TimeoutError') return 'délai dépassé';
  return error.message;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

async function ensureRoutePatterns() {
  if (patternsByRouteId.size > 0) return;
  if (patternsLoadPromise) return patternsLoadPromise;

  patternsLoadPromise = (async () => {
    const routes = await fetchJson(
      apiUrl(`/gtfs/routes/${CONFIG.feedKey}?includePatterns=true`),
      { signal: AbortSignal.timeout(STATIC_FETCH_TIMEOUT_MS) },
    );
    for (const route of routes) {
      if (route.patterns?.length) patternsByRouteId.set(route.id, route.patterns);
    }
  })();

  try {
    await patternsLoadPromise;
  } catch {
    patternsLoadPromise = null;
  }
}

function longestPatternsPerDirection(patterns) {
  const byDirection = new Map();
  for (const pattern of patterns) {
    const direction = pattern.directionId ?? 0;
    const stopCount = pattern.stops?.length || pattern.stopIds?.length || 0;
    const existing = byDirection.get(direction);
    const existingCount = existing?.stops?.length || existing?.stopIds?.length || 0;
    if (!existing || stopCount > existingCount) byDirection.set(direction, pattern);
  }
  return [...byDirection.values()];
}

function patternLatLngs(pattern) {
  const stopRefs = pattern.stops || (pattern.stopIds || []).map((stopId) => ({ stopId }));
  const latlngs = [];
  for (const ref of stopRefs) {
    const stop = stopsById.get(ref.stopId);
    if (stop && Number.isFinite(stop.latitude) && Number.isFinite(stop.longitude)) {
      latlngs.push([stop.latitude, stop.longitude]);
    }
  }
  return latlngs;
}

function patternFallbackLatLngs(routeId) {
  const patterns = patternsByRouteId.get(routeId);
  if (!patterns?.length) return [];
  const lines = [];
  for (const pattern of longestPatternsPerDirection(patterns)) {
    const latlngs = patternLatLngs(pattern);
    if (latlngs.length >= 2) lines.push(latlngs);
  }
  return lines;
}

function setSourceGeoJson(sourceId, data) {
  const source = map.getSource(sourceId);
  if (source) source.setData(data);
}

async function renderRoutePolylines() {
  const generation = ++polylineRenderGeneration;
  if (!mapOverlaysReady) return;

  if (highlightedRouteIds.size === 0) {
    setSourceGeoJson('tbm-routes', EMPTY_GEOJSON);
    return;
  }

  await ensureRoutePatterns();
  if (generation !== polylineRenderGeneration) return;

  /** @type {object[]} */
  const features = [];

  for (const routeId of highlightedRouteIds) {
    const color = routeColor(routeId);
    const shapeCollection = await TbmRouteShapes.loadRouteGeoJSON(routeId);
    if (generation !== polylineRenderGeneration) return;
    if (shapeCollection?.features?.length) {
      for (const feature of shapeCollection.features) {
        features.push({
          ...feature,
          properties: { ...feature.properties, color },
        });
      }
      continue;
    }
    for (const latlngs of patternFallbackLatLngs(routeId)) {
      if (latlngs.length < 2) continue;
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: latlngs.map(([lat, lng]) => [lng, lat]),
        },
        properties: { color },
      });
    }
  }

  setSourceGeoJson('tbm-routes', { type: 'FeatureCollection', features });
}

function setHighlight(routeIds) {
  highlightedRouteIds.clear();
  for (const routeId of routeIds) {
    if (routeId) highlightedRouteIds.add(routeId);
  }
  highlightClearEl.hidden = highlightedRouteIds.size === 0;
  updateRouteListHighlightState();
  renderRoutePolylines();
  renderStops();
  renderVehicles(lastVehiclePositions);
  renderStatus();
  TbmAlerts.onHighlightChange();
  scheduleUrlSync();
}

function clearHighlight() {
  if (highlightedRouteIds.size === 0) return;
  setHighlight([]);
}

function onMarkerActivate(routeIds, event, stopId = null, vehicleId = null) {
  event?.stopPropagation?.();
  pendingPopupStopId = stopId;
  pendingPopupVehicleId = vehicleId;
  setHighlight(routeIds);
  pendingPopupStopId = stopId;
  pendingPopupVehicleId = vehicleId;
}

async function loadRoutes(options = {}) {
  const routes = await fetchJson(apiUrl(`/gtfs/routes/${CONFIG.feedKey}`), options);
  routesById.clear();
  for (const route of routes) {
    routesById.set(route.id, route);
  }
  renderRouteList();
  renderFavorites();
}

async function loadStops(options = {}) {
  const url = apiUrl(`/gtfs/stops/${CONFIG.feedKey}?includeStations=false&includeRoutes=true`);
  stopsData = await fetchJson(url, options);
  stopsById.clear();
  for (const stop of stopsData) {
    stopsById.set(stop.id, stop);
  }
  renderStops();
  renderFavorites();
  if (highlightedRouteIds.size > 0) renderRoutePolylines();
}

function renderStops() {
  stopsZoomHint = '';
  if (!mapOverlaysReady) return;

  if (!stopsToggle.checked || map.getZoom() < CONFIG.minStopZoom) {
    if (map.getZoom() < CONFIG.minStopZoom && stopsToggle.checked) {
      stopsZoomHint = t('stopsZoomStatus', CONFIG.minStopZoom);
    }
    setSourceGeoJson('tbm-stops', EMPTY_GEOJSON);
    renderStatus();
    scheduleUrlSync();
    return;
  }

  /** @type {object[]} */
  const features = [];
  /** @type {object|null} */
  let popupStop = null;
  /** @type {number[]|null} */
  let popupCoords = null;

  for (const stop of stopsData) {
    if (!Number.isFinite(stop.latitude) || !Number.isFinite(stop.longitude)) continue;
    if (!stopMatchesFilter(stop)) continue;

    const routeIds = stop.routeIds || [];
    const dimmed = highlightedRouteIds.size > 0 && !routeIds.some((id) => highlightedRouteIds.has(id));

    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [stop.longitude, stop.latitude] },
      properties: {
        id: stop.id,
        dim: dimmed ? 1 : 0,
        highlight: stopServesHighlight(routeIds) ? 1 : 0,
      },
    });

    if (pendingPopupStopId === stop.id) {
      popupStop = stop;
      popupCoords = [stop.longitude, stop.latitude];
    }
  }

  setSourceGeoJson('tbm-stops', { type: 'FeatureCollection', features });

  if (popupStop && popupCoords) {
    openStopPopup(popupStop, popupCoords);
    pendingPopupStopId = null;
  }

  renderStatus();
  scheduleUrlSync();
}

function renderVehicles(positions) {
  const list = Array.isArray(positions) ? positions : lastVehiclePositions;
  if (!mapOverlaysReady) return;

  if (!vehiclesToggle.checked) {
    setSourceGeoJson('tbm-vehicles', EMPTY_GEOJSON);
    vehicle3dController.clear();
    const timeLabel = lastVehicleFetchAt ? formatTime(lastVehicleFetchAt) : '—';
    vehiclesStatus = { kind: 'ok', message: t('vehiclesHidden', timeLabel) };
    renderStatus();
    scheduleUrlSync();
    return;
  }

  const show3d = vehicles3dLayerActive();
  /** @type {object[]} */
  const features = [];
  /** @type {object[]} */
  const animItems = [];
  let rendered = 0;
  /** @type {object|null} */
  let popupVehicle = null;

  for (const vehicle of list) {
    if (!Number.isFinite(vehicle.latitude) || !Number.isFinite(vehicle.longitude)) continue;
    if (!matchesRouteFilter(vehicle.routeId)) continue;

    const dimmed = isDimmed(vehicle.routeId);
    const routeId = vehicle.routeId || '';
    const bearing = Number.isFinite(vehicle.bearing) ? vehicle.bearing : 0;
    const route = routesById.get(routeId);
    const kind = vehicle3dController.resolveKind(route, vehicle);

    const meta = {
      routeId,
      vehicleId: vehicle.vehicleId ?? '',
      label: routeLabel(routeId),
      color: routeColor(routeId),
      textColor: routeTextColor(routeId),
      kind,
      dim: dimmed,
      stopId: vehicle.stopId ?? '',
      stopStatus: vehicle.stopStatus ?? '',
    };

    animItems.push({ vehicle, meta });

    if (!show3d) {
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [vehicle.longitude, vehicle.latitude],
        },
        properties: {
          ...meta,
          bearing,
          kind,
          dim: dimmed ? 1 : 0,
          latitude: vehicle.latitude,
          longitude: vehicle.longitude,
        },
      });
    }

    if (pendingPopupVehicleId && vehicle.vehicleId === pendingPopupVehicleId) {
      popupVehicle = vehicle;
    }
    rendered += 1;
  }

  if (show3d) {
    setSourceGeoJson('tbm-vehicles', EMPTY_GEOJSON);
    vehicle3dController.syncVehicles(animItems);
  } else {
    vehicle3dController.clear();
    setSourceGeoJson('tbm-vehicles', { type: 'FeatureCollection', features });
  }

  if (popupVehicle) {
    mapPopup.setDOMContent(vehiclePopup(popupVehicle));
    mapPopup.setLngLat([popupVehicle.longitude, popupVehicle.latitude]).addTo(map);
    pendingPopupVehicleId = null;
  }

  const timeLabel = lastVehicleFetchAt ? formatTime(lastVehicleFetchAt) : '—';
  vehiclesStatus = { kind: 'ok', message: t('vehicleCount', rendered, timeLabel) };
  renderStatus();
  scheduleUrlSync();
}

function renderRouteList() {
  routeListEl.replaceChildren();
  const query = routeSearchEl.value.trim().toLowerCase();

  const routes = [...routesById.values()].sort((a, b) =>
    (a.shortName || a.id).localeCompare(b.shortName || b.id, 'fr', { numeric: true }),
  );

  for (const route of routes) {
    const haystack = `${route.shortName || ''} ${route.longName || ''} ${route.id}`.toLowerCase();
    if (query && !haystack.includes(query)) continue;

    const item = document.createElement('label');
    item.className = 'route-item';
    if (activeRouteIds.has(route.id)) item.classList.add('route-item--active');
    if (highlightedRouteIds.has(route.id)) item.classList.add('route-item--highlighted');

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = route.id;
    checkbox.checked = selectedRouteIds.has(route.id);

    const swatch = document.createElement('span');
    swatch.className = 'route-swatch';
    swatch.style.backgroundColor = routeColor(route.id);

    const name = document.createElement('span');
    name.className = 'route-name';
    name.textContent = route.longName ? `${route.shortName} — ${route.longName}` : route.shortName || route.id;

    const fav = createFavoriteButton('routes', route.id, route.shortName || route.id);

    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selectedRouteIds.add(route.id);
      else selectedRouteIds.delete(route.id);
      renderStops();
      renderVehicles(lastVehiclePositions);
      scheduleUrlSync();
    });

    item.append(checkbox, swatch, name, fav);
    routeListEl.appendChild(item);
  }
}

function activeRouteSetsEqual(next) {
  if (next.size !== activeRouteIds.size) return false;
  for (const routeId of next) {
    if (!activeRouteIds.has(routeId)) return false;
  }
  return true;
}

function updateRouteListActiveState() {
  for (const item of routeListEl.querySelectorAll('.route-item')) {
    const checkbox = item.querySelector('input[type="checkbox"]');
    if (!checkbox) continue;
    item.classList.toggle('route-item--active', activeRouteIds.has(checkbox.value));
  }
}

function updateRouteListHighlightState() {
  for (const item of routeListEl.querySelectorAll('.route-item')) {
    const checkbox = item.querySelector('input[type="checkbox"]');
    if (!checkbox) continue;
    item.classList.toggle('route-item--highlighted', highlightedRouteIds.has(checkbox.value));
  }
}

function updateActiveRoutes(positions) {
  const nextActiveRouteIds = new Set();
  for (const vehicle of positions) {
    if (vehicle.routeId) nextActiveRouteIds.add(vehicle.routeId);
  }
  if (activeRouteSetsEqual(nextActiveRouteIds)) return;

  activeRouteIds.clear();
  for (const routeId of nextActiveRouteIds) {
    activeRouteIds.add(routeId);
  }
  updateRouteListActiveState();
}

async function refreshVehicles() {
  if (refreshInFlight || document.hidden) return;

  refreshInFlight = true;
  const generation = ++refreshGeneration;
  vehiclesStatus = { kind: 'loading', message: t('refreshingVehicles') };
  renderStatus();

  try {
    const data = await fetchJson(apiUrl(`/realtime/vehicles/${CONFIG.feedKey}`), {
      signal: AbortSignal.timeout(VEHICLE_FETCH_TIMEOUT_MS),
    });
    if (generation !== refreshGeneration) return;

    lastVehicleFetchAt = new Date();
    lastVehiclePositions = data.vehiclePositions || [];
    updateActiveRoutes(lastVehiclePositions);
    renderVehicles(lastVehiclePositions);
  } catch (error) {
    if (generation === refreshGeneration) {
      vehiclesStatus = { kind: 'error', message: t('vehiclesError', formatFetchError(error)) };
    }
  } finally {
    refreshInFlight = false;
    if (generation === refreshGeneration) {
      renderStatus();
      scheduleVehicleRefresh();
    }
  }
}

function scheduleVehicleRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  if (document.hidden) return;
  refreshTimer = setTimeout(refreshVehicles, CONFIG.vehicleRefreshMs);
}

function startVehicleRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshVehicles();
}

routeSearchEl.addEventListener('input', renderRouteList);

routeResetEl.addEventListener('click', () => {
  selectedRouteIds.clear();
  routeSearchEl.value = '';
  renderRouteList();
  renderStops();
  renderVehicles(lastVehiclePositions);
  scheduleUrlSync();
});

highlightClearEl.addEventListener('click', clearHighlight);

stopsToggle.addEventListener('change', renderStops);
vehiclesToggle.addEventListener('change', () => renderVehicles(lastVehiclePositions));
map3dToggle?.addEventListener('change', () => {
  setMap3dEnabled(map3dToggle.checked);
});

shareLinkEl?.addEventListener('click', async () => {
  try {
    await TbmUrlState.copyShareLink(collectUrlState());
    const prev = shareLinkEl.textContent;
    shareLinkEl.textContent = '✓';
    shareLinkEl.setAttribute('aria-label', t('shareLinkDone'));
    setTimeout(() => {
      shareLinkEl.textContent = prev;
      shareLinkEl.setAttribute('aria-label', t('shareLinkAria'));
    }, 1500);
  } catch {
    /* clipboard blocked */
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = null;
  } else {
    scheduleVehicleRefresh();
    if (!refreshInFlight) refreshVehicles();
  }
});

async function init() {
  vehiclesStatus = { kind: 'loading', message: t('loadingData') };
  renderStatus();
  startVehicleRefresh();

  const staticFetchOptions = { signal: AbortSignal.timeout(STATIC_FETCH_TIMEOUT_MS) };
  const [routesResult, stopsResult] = await Promise.allSettled([
    loadRoutes(staticFetchOptions),
    loadStops(staticFetchOptions),
  ]);

  routesError = routesResult.status === 'fulfilled' ? null : formatFetchError(routesResult.reason);
  stopsError = stopsResult.status === 'fulfilled' ? null : formatFetchError(stopsResult.reason);

  const initialUrlState = TbmUrlState.parse();
  const hasHash = location.hash.length > 1;
  if (hasHash) {
    applyUrlState(initialUrlState);
  } else {
    renderFavorites();
  }

  TbmAlerts.start({
    buildFeedUrl: alertsFeedUrl,
    routeLabel,
    getHighlightedRouteIds: () => highlightedRouteIds,
    getRoutesById: () => routesById,
  });

  renderStatus();
}

/** @type {any} */
globalThis.__TBM_TEST__ = {
  map: () => map,
  planVectorStyleUrl: () => planVectorStyleUrl(),
  planThemeForMap: () => planThemeForMap(),
  isDarkPlanStyle: () => openFreeMapBackgroundIsDark(),
  mapOverlaysReady: () => mapOverlaysReady,
  map3dEnabled: () => map3dEnabled,
  setMap3dEnabled: (on) => setMap3dEnabled(on),
  buildingsLayerId: () => TBM_BUILDINGS_3D_LAYER,
  vehicles3dLayerId: () => TBM_VEHICLES_3D_LAYER,
  vehicle3dController: () => vehicle3dController,
  activateVehicle: (routeId, vehicleId) => {
    onMarkerActivate([routeId], { stopPropagation() {} }, null, vehicleId);
  },
  rebuildMapOverlays: () => ensureMapOverlays(),
};

init();