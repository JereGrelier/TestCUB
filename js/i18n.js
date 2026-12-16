/* exported t, tField, applyI18nDom, TBM_STRINGS, TBM_I18N */
/** French-primary UI strings + GTFS field labels. */
const TBM_STRINGS = {
  mapAria: 'Carte interactive des transports TBM',
  toolbarAria: 'Contrôles de la carte',
  eyebrow: 'Bordeaux Métropole',
  appTitle: 'TBM Live',
  appSubtitle: 'Véhicules en direct et arrêts du réseau',
  linesTitle: 'Lignes',
  highlightClear: 'Effacer surbrillance',
  routeReset: 'Toutes les lignes',
  routeSearchPlaceholder: 'Rechercher une ligne…',
  routeSearchAria: 'Rechercher une ligne',
  routeListAria: 'Sélection des lignes',
  layersAria: 'Couches de la carte',
  vehiclesToggle: 'Afficher les véhicules',
  stopsToggle: 'Afficher les arrêts',
  stopsZoomHint: '(zoom 14+)',
  statusLoading: 'Chargement…',
  shareLink: 'Copier le lien',
  shareLinkDone: 'Lien copié',
  shareLinkAria: 'Copier le lien vers cet affichage de la carte',
  favoritesTitle: 'Favoris',
  favoritesAria: 'Arrêts et lignes favorites',
  favoritesEmpty: 'Aucun favori — étoilez une ligne ou un arrêt.',
  favoritesStops: 'Arrêts',
  favoritesRoutes: 'Lignes',
  favoriteAdd: 'Ajouter aux favoris',
  favoriteRemove: 'Retirer des favoris',
  favoriteRouteAria: 'Basculer le favori pour la ligne',
  favoriteStopAria: 'Basculer le favori pour l’arrêt',
  themeDark: 'Mode sombre',
  themeLight: 'Mode clair',
  themeToggleAria: 'Changer le thème d’affichage',
  alertsTitle: 'Infos trafic',
  alertsDismiss: 'Masquer le bandeau',
  alertsDismissAria: 'Masquer le bandeau d’informations trafic',
  alertsDismissOne: 'Masquer',
  alertsDismissOneAria: 'Masquer cette alerte :',
  alertsAffectedLines: 'Lignes concernées :',
  alertsFallbackTitle: 'Alerte trafic',
  alertsLiveCount: (n) => `${n} alerte(s) trafic active(s)`,
  loadingVehicles: 'Chargement des véhicules…',
  loadingData: 'Chargement des données…',
  refreshingVehicles: 'Actualisation des véhicules…',
  vehiclesHidden: (time) => `Véhicules masqués — ${time}`,
  vehicleCount: (n, time) => `${n} véhicules — ${time}`,
  routesError: (msg) => `Erreur lignes : ${msg}`,
  stopsError: (msg) => `Erreur arrêts : ${msg}`,
  vehiclesError: (msg) => `Erreur véhicules : ${msg}`,
  stopsZoomStatus: (z) => `Arrêts masqués (zoomez au niveau ${z}+)`,
  filterSummary: (labels) => ` · lignes ${labels}`,
  highlightSummary: (labels) => ` · surligné : ${labels}`,
  stopUnknown: 'inconnu',
  stopAria: (name) => `Arrêt ${name}`,
  vehicleAria: (line, id) => `Véhicule ligne ${line}, ${id}`,
  lineLabel: (short, long) => (long ? `Ligne ${short} — ${long}` : `Ligne ${short}`),
  vehicleId: 'Véhicule :',
  stopIdLabel: 'ID :',
  stopCode: 'Code :',
  stopLines: 'Lignes :',
  departuresLoading: 'Prochains passages…',
  departuresTitle: 'Prochains passages',
  departuresNone: 'Aucun passage prévu dans les prochaines heures',
  departuresUnavailable: (msg) => `Horaires indisponibles (${msg})`,
  departureRow: (label, headsign, time, realtime) =>
    `Ligne ${label}${headsign} : ${time}${realtime}`,
  departureScheduled: ' (horaire)',
  stopStatusUnknown: 'inconnu',
  map3dToggle: 'Vue 3D (bâtiments)',
  map3dSatelliteHint: 'Bâtiments 3D : fond plan uniquement (le satellite reste en 2D drapé)',
  map3dAria: 'Activer ou désactiver la vue 3D avec bâtiments extrudés',
};

/** @type {Record<string, string|((...args: unknown[]) => string)>} */
const TBM_STRINGS_EN = {
  map3dToggle: '3D map (buildings)',
  map3dSatelliteHint: '3D buildings: plan basemap only (satellite stays flat imagery)',
  map3dAria: 'Toggle 3D view with extruded buildings',
};

const TBM_I18N = {
  stopStatus: {
    STOPPED_AT: 'À l\'arrêt',
    IN_TRANSIT_TO: 'En route vers l\'arrêt',
    INCOMING_AT: 'Approche de l\'arrêt',
  },
  pickup: {
    0: 'Régulier',
    1: 'Interdit',
    2: 'Sur réservation',
    3: 'Demander au conducteur',
  },
  dropoff: {
    0: 'Régulier',
    1: 'Interdit',
    2: 'Sur réservation',
    3: 'Demander au conducteur',
  },
  alertCause: {
    1: 'Cause inconnue',
    2: 'Autre',
    3: 'Travaux',
    4: 'Grève',
    5: 'Manifestation',
    6: 'Accident',
    7: 'Conditions météo',
    8: 'Maintenance',
    9: 'Problème technique',
    10: 'Police',
    11: 'Urgence médicale',
  },
  alertEffect: {
    1: 'Aucun effet',
    2: 'Arrêt sans service',
    3: 'Retard',
    4: 'Déviation',
    5: 'Service supplémentaire',
    6: 'Horaire modifié',
    7: 'Autre effet',
    8: 'Arrêt déplacé',
    9: 'Information voyageur',
  },
};

/**
 * @param {string} key
 * @param {...unknown} args
 */
function uiLang() {
  const raw = document.documentElement.lang || navigator.language || 'fr';
  return String(raw).toLowerCase().startsWith('en') ? 'en' : 'fr';
}

function t(key, ...args) {
  let val = TBM_STRINGS[key];
  if (uiLang() === 'en' && key in TBM_STRINGS_EN) {
    val = TBM_STRINGS_EN[key];
  }
  if (typeof val === 'function') return val(...args);
  if (typeof val === 'string') return val;
  return String(key);
}

/**
 * @param {string} category
 * @param {string|number} key
 * @param {string} [fallback]
 */
function tField(category, key, fallback = '') {
  const table = TBM_I18N[category];
  if (table && key in table) return table[key];
  return fallback || String(key);
}

function applyI18nDom() {
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const key = el.getAttribute('data-i18n');
    if (!key) continue;
    const attr = el.getAttribute('data-i18n-attr');
    const value = t(key);
    if (attr) el.setAttribute(attr, value);
    else el.textContent = value;
  }
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.setAttribute('placeholder', t(key));
  }
}