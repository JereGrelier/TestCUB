# TestCUB — Carte TBM temps réel

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Carte web statique des transports en commun TBM (Bordeaux Métropole) : arrêts et positions véhicules en quasi temps réel.

Hébergement compatible GitHub Pages (HTML/CSS/JS, sans build).

> **Avertissement** — Projet open source indépendant. **Non affilié** à TBM, Keolis ou Bordeaux Métropole. Les données affichées proviennent de flux publics ; l’application officielle reste la référence pour l’information voyageur.

## Projet

| Document | Description |
|----------|-------------|
| [LICENSE](LICENSE) | Code source sous licence MIT (© 2026 Jérémy Grelier) |
| [NOTICE](NOTICE) | Attributions tierces (OSM, OpenFreeMap, Bordeaux Métropole, MapLibre, Mecatran, EOX) |
| [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) | Licences tierces (SPDX, conditions satellite EOX, tuiles OSM) |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Contribution et PR |
| [SECURITY.md](SECURITY.md) | Signalement de vulnérabilités |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Code de conduite |
| [.well-known/security.txt](.well-known/security.txt) | Contact sécurité (RFC 9116) |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Évolutions prévues (moyen / long terme) |

## Déploiement web

### GitHub Pages (recommandé)

1. **Settings → Pages** du dépôt GitHub
2. Source : déployer depuis la branche `main`, dossier `/ (root)` (pour prévisualiser une PR, activer Pages temporairement sur la branche de la PR)
3. URL projet : `https://<user>.github.io/TestCUB/` (pages de projet)

Le site utilise des **chemins relatifs** (`css/`, `js/`, `icons/`) — compatibles avec un sous-répertoire `/TestCUB/` sans balise `<base>`. Le fichier `.nojekyll` évite le traitement Jekyll.

**Limites GitHub Pages :** pas d’en-têtes HTTP personnalisés. La CSP et la politique de referrer sont définies via balises `<meta>` dans `index.html`. Pour des en-têtes HTTP (cache, CSP stricte), voir Netlify/Cloudflare Pages et le fichier `_headers` fourni.

### Cache et versions

| Ressource | Stratégie |
|-----------|-----------|
| `index.html` | Court (navigateur + `max-age=300` via `_headers` sur Netlify/Cloudflare) |
| `css/`, `js/`, `vendor/`, `icons/` | `?v=` dans `index.html` — incrémenter à chaque déploiement ; `immutable` via `_headers` |

### Sécurité

- Clé API **publique** open data uniquement (`config.example.js`) — pas de secret personnel dans git
- CSP meta : `script-src 'self'` ; `style-src 'self' 'unsafe-inline'` ; `worker-src` / `child-src` `blob:` (workers MapLibre) ; API Mecatran + tuiles [OpenFreeMap](https://openfreemap.org) en `connect-src` ; raster satellite EOX + tuiles OpenFreeMap en `img-src` — MapLibre GL JS vendu dans `vendor/maplibre-gl/`
- `_headers` : CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (hôtes compatibles Netlify/Cloudflare)

### PWA légère

`manifest.webmanifest` + `icons/icon.svg` permettent l’ajout à l’écran d’accueil. Pas de service worker (volontairement, pour éviter la complexité du cache offline).

## Lancer en local

```bash
# Python 3
python3 -m http.server 8080

# ou Node.js
npx --yes serve .
```

Ouvrir http://localhost:8080

## Configuration (optionnelle)

La clé API publique open data est fournie dans `js/config.example.js`. Pour la personnaliser :

```bash
cp js/config.example.js js/config.js
```

Puis remplacez dans `index.html` la ligne `config.example.js` par `config.js`. Le fichier `js/config.js` est ignoré par git.

## APIs utilisées

| Donnée | Source | Fraîcheur |
|--------|--------|-----------|
| Positions véhicules | [Mecatran GTFS-RT VehiclePositions](https://bdx.mecatran.com/utw/ws/realtime/vehicles/bordeaux?apiKey=opendata-bordeaux-metropole-flux-gtfs-rt) | Quasi temps réel (~quelques secondes) |
| Prochains passages | [Mecatran realtime/stop](https://bdx.mecatran.com/utw/ws/realtime/stop/bordeaux/{stopId}) (GTFS stop id = MonitoringRef) | Temps réel / horaire théorique |
| Tracés de lignes (surlignage) | Fichiers GeoJSON `data/shapes/` (géométrie GTFS `shapes.txt` simplifiée) ; repli sur [patterns Mecatran](https://bdx.mecatran.com/utw/ws/gtfs/routes/bordeaux?includePatterns=true) si absent | Statique (MAJ hebdo) |
| Arrêts | [Mecatran GTFS stops](https://bdx.mecatran.com/utw/ws/gtfs/stops/bordeaux) | Statique (offre GTFS) |
| Alertes trafic | [Mecatran GTFS-RT alerts](https://bdx.mecatran.com/utw/ws/gtfsfeed/alerts/bordeaux?apiKey=opendata-bordeaux-metropole-flux-gtfs-rt) | ~60 s |
| Fond de carte plan | [OpenFreeMap](https://openfreemap.org) (tuiles vectorielles, données OSM) | — |
| Fond satellite (option) | [EOxCloudless Sentinel-2 2020](https://cloudless.eox.at) ([CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), usage non commercial) | 2020 |

**Ne pas utiliser** le jeu DataHub `sv_vehic_p` pour le suivi live : il accuse un retard d’environ 2 heures.

Clé API publique (open data, pas un secret personnel) : `opendata-bordeaux-metropole-flux-gtfs-rt`

Documentation Mecatran : [Urbiplan web-services](https://pub.mecatran.com/docs/urbiplan_dev_guide_en.html)

Dataset Bordeaux Métropole : [Offres de services bus tramway GTFS / GTFS-RT](https://opendata.bordeaux-metropole.fr/explore/dataset/offres-de-services-bus-tramway-gtfs/)

Les arrêts peuvent aussi être obtenus via l’ODS `sv_arret_p` ; cette carte utilise l’API GTFS Mecatran pour des identifiants cohérents avec le flux temps réel.

## Interface

- **Arrêts** : masqués en dessous du zoom 14 (configurable via `minStopZoom`) pour éviter la surcharge visuelle.
- **Couches** : véhicules et arrêts activables indépendamment ; le filtre par ligne s’applique en plus.
- **Filtre par ligne** : liste searchable multi-sélection ; filtre véhicules et arrêts associés.
- **Surlignage** : clic sur un arrêt ou véhicule surligne la/les ligne(s) associée(s), trace la géométrie GTFS simplifiée (`data/shapes/`) ou, à défaut, une polyligne arrêt-à-arrêt ; effacer via le fond de carte ou le bouton dédié.
- **Prochains passages** : chargés à l’ouverture du popup d’arrêt (API Mecatran `realtime/stop`).
- **Véhicules** : symboles WebGL (pastilles + libellé de ligne, bus / tram) ; statuts traduits en français (`js/i18n.js`).
- **Fonds de carte** : OpenFreeMap (Liberty / Dark selon le thème) par défaut ; satellite EOxCloudless 2020 (EOX, CC BY-NC-SA 4.0, non commercial) en option via Plan / Sat en bas à droite.
- **Vue 3D** : case « Vue 3D (bâtiments) » — inclinaison ~55°, bâtiments OSM extrudés depuis les tuiles OpenFreeMap (minzoom **15**, `render_height`), boussole / reset nord en bas à droite, pitch tactile (deux doigts) et rotation (clic droit). **2D par défaut.** Le style Dark masque les empreintes 2D `building` en vue 3D pour laisser les extrusions visibles. En mode satellite, les extrusions sont désactivées (imagerie seule, inclinaison possible) ; bâtiments 3D uniquement sur le fond plan.
- **Contrôles carte** : zoom, boussole et bascule plan/satellite en bas à droite (hors du panneau latéral).
- **Lien partageable** : état de la carte dans le hash URL (`f`, `hl`, `s`, `c`, `z`, `b`, `v`, `st`, `3d`) + bouton « copier le lien ».
- **Favoris** : étoile sur lignes et arrêts, panneau de raccourcis (`localStorage`, clé versionnée).
- **Alertes trafic** : flux GTFS-RT `/gtfsfeed/alerts/bordeaux` (~60 s), bandeau accessible ; lignes concernées quand présentes dans le flux.
- **Thème sombre** : `prefers-color-scheme` + bascule manuelle persistée ; fond carte **OpenFreeMap Dark** (style vectoriel dédié, pas de filtre CSS sur la carte).

## Qualité (développeurs)

Le site **ne nécessite pas npm** pour tourner. Pour la CI locale :

```bash
npm ci
npm run lint
npm test
```

GitHub Actions (PR et `main`) : ESLint, tests unitaires + Playwright (API mockées), [OSV-Scanner](https://google.github.io/osv-scanner/) sur `package-lock.json`.

### Pipeline tracés GTFS (`data/shapes/`)

Les géométries de ligne servies au **surlignage** sont pré-calculées à partir du zip GTFS statique Mecatran (`/gtfsfeed/static/bordeaux`, même clé API publique que le site). Script de build (dev uniquement) :

```bash
npm run build:shapes
```

- Lit `routes.txt`, `trips.txt` et `shapes.txt` (sans `stop_times.txt`).
- Conserve la forme dominante par `route_id` et sens (`direction_id`) ; variantes significatives si ≥ 25 % des voyages.
- Simplification Douglas–Peucker (~8 m par défaut), coordonnées arrondies à 5 décimales.
- Écrit `data/shapes/index.json`, `meta.json` et un GeoJSON par ligne.

Workflow hebdomadaire [`.github/workflows/update-shapes.yml`](.github/workflows/update-shapes.yml) : régénère et ouvre (ou met à jour) une PR vers `main` si les fichiers changent.

## Vue 3D et véhicules animés

- Bascule **Vue 3D** (`#3d=1`) : pitch ~55°, bâtiments extrudés OpenFreeMap (plan uniquement, zoom 15+), boussole MapLibre.
- En vue 3D, les véhicules passent en **empreintes extrudées** (tram / bus / boat) orientées et **animées** entre chaque snapshot GTFS-RT ; la couche symbole 2D reste utilisée en vue plate.
- Implémentation : `js/vehicles-3d.js` + source GeoJSON `tbm-vehicles-3d` (`fill-extrusion`), sans bibliothèque 3D supplémentaire (pas de three.js/deck.gl : taille du bundle, CSP stricte, ~400 véhicules avec `setData` à chaque frame d’animation).
- Mesure perf locale : `node scripts/perf-map.mjs` (Chromium headless / SwiftShader — voir commentaire du script).

## Limites

- Rafraîchissement véhicules : ~12 s (configurable via `vehicleRefreshMs`).
- Pas de TripUpdates (retards détaillés) pour l’instant — voir [docs/ROADMAP.md](docs/ROADMAP.md).
- Alertes : texte issu du flux GTFS-RT ; champs optionnels (`url`, `cause`) souvent absents ; `route_id` dans le flux peut être le numéro court de ligne plutôt que l’identifiant GTFS interne.
- Les positions dépendent de la qualité du GPS embarqué et du délai du diffuseur.
- Tracés de ligne : géométrie GTFS `shapes.txt` pour les lignes présentes dans `data/shapes/` (~128/202 au jeu actuel) ; les autres lignes et les erreurs de chargement repassent sur les patterns (séquences d’arrêts).
- Satellite EOX : imagerie Copernicus 2020, zoom ~14 max ; licence CC BY-NC-SA 4.0 (usage non commercial via WMTS gratuit) — voir [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

## Licence et attribution

| Composant | Licence |
|-----------|---------|
| **Code source** (ce dépôt) | [MIT](LICENSE) — © 2026 Jérémy Grelier |
| **MapLibre GL JS** 4.7.1 | [BSD 3-Clause](https://opensource.org/licenses/BSD-3-Clause) |
| **OpenFreeMap** (fond plan vectoriel) | [MIT](https://github.com/hyperknot/openfreemap/blob/main/LICENSE.md) — données © [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL) |
| **Imagerie satellite** (option) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) — EOxCloudless / EOX IT Services GmbH |
| **Données TBM** | [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence) |

L’imagerie satellite **n’est pas** sous licence MIT. Détails, texte d’attribution obligatoire et conditions de redistribution : [NOTICE](NOTICE), [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

## Stack

- [MapLibre GL JS](https://maplibre.org/) 4.7.1 (vendu dans `vendor/maplibre-gl/`) + tuiles vectorielles [OpenFreeMap](https://openfreemap.org)
- JavaScript vanilla, sans dépendance de build
