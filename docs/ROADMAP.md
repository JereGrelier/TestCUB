# Feuille de route TestCUB / TBM Live

Carte statique temps réel pour TBM (Bordeaux Métropole). Ce document décrit les évolutions à moyen et long terme, avec contexte, effort estimé, prérequis et risques.

## Moyen terme

### Retards par véhicule et par arrêt (TripUpdates)

- **Contexte :** le flux `/gtfsfeed/realtime/bordeaux` (~2,8 Mo non compressé) contient les `TripUpdate` nécessaires aux retards.
- **Effort :** moyen (décodage protobuf élargi, UI arrêt/véhicule, filtrage des valeurs aberrantes, ex. −28 000 s).
- **Prérequis :** étendre `js/gtfs-rt-decode.js` ou ajouter un module TripUpdate ; polling 30–60 s ; affichage i18n.
- **Risques :** charge réseau côté client ; nécessité éventuelle d’un petit proxy compressant (hors GitHub Pages pur) si la latence ou le volume posent problème.

### Formes d’itinéraires réelles (shapes GTFS)

- **Contexte :** les polylignes actuelles relient les arrêts ; `shapes.txt` (~20 Mo dans le GTFS statique `/gtfsfeed/static/bordeaux`) donne la géométrie fine.
- **Effort :** moyen à élevé (script de build + simplification Douglas-Peucker + GeoJSON léger versionné).
- **Prérequis :** GitHub Action qui télécharge le zip, extrait, simplifie et commit `data/routes-shapes.geojson` (ou par ligne).
- **Risques :** taille du dépôt ; cohérence à chaque mise à jour GTFS ; temps de CI.

### Couche vélo TBM (GBFS V3)

- **Contexte :** Le Vélo TBM expose `station_status` (ttl ~60 s, CORS ouvert, sans clé).
- **Effort :** faible à moyen (couche Leaflet, panneau stations, rafraîchissement 60 s).
- **Prérequis :** URL GBFS V3 stable Bordeaux ; icônes et i18n.
- **Risques :** changement de schéma GBFS ; densité des stations en zoom faible.

### PWA hors ligne

- **Contexte :** `manifest.webmanifest` existe ; pas encore de service worker.
- **Effort :** moyen (stratégie cache tuiles + JSON statique + assets ; invalidation).
- **Prérequis :** limites de quota `CacheStorage` ; politique de rétention des tuiles OSM (conditions ODbL).
- **Risques :** complexité de maintenance ; données temps réel non offline sans sync.

### Arrêts à proximité (géolocalisation)

- **Contexte :** `Permissions-Policy` actuellement bloque `geolocation` dans `_headers` ; à assouplir si fonction activée.
- **Effort :** faible (tri haversine sur arrêts chargés, bouton « près de moi »).
- **Prérequis :** consentement utilisateur ; message i18n si refus.
- **Risques :** précision GPS faible en centre-ville ; batterie.

### Regroupement d’arrêts (cluster canvas)

- **Contexte :** au-delà du zoom 14, des milliers de points peuvent impacter les perfs.
- **Effort :** moyen (plugin Leaflet canvas ou cluster maison léger).
- **Prérequis :** tests perfs mobile.
- **Risques :** accessibilité des clusters ; cohérence avec favoris et deep links.

## Long terme

### Animation des véhicules le long des shapes

- **Contexte :** interpolation entre positions successives sur la géométrie réelle (cf. [SL Live Map](https://github.com/gunnarr/sl-map-open-source)) ou visualisation 3D ([gtfs-box](https://github.com/nagix/gtfs-box)).
- **Effort :** élevé.
- **Prérequis :** shapes GeoJSON ; boucle d’animation performante.
- **Risques :** dérive si le flux saute des updates ; coût CPU.

### Migration MapLibre GL

- **Contexte :** tuiles vectorielles, WebGL, styles riches.
- **Effort :** très élevé (vendoring MapLibre, refonte CSP `worker-src`, styles, contrôles).
- **Prérequis :** source de tuiles vectorielles compatible licence.
- **Risques :** taille du bundle vendu ; régression accessibilité.

### Fond satellite compatible usage commercial

- **Contexte :** EOX reste CC BY-NC-SA jusqu’à alternative (piste orthophoto IGN à valider juridiquement).
- **Effort :** recherche + intégration variable.
- **Prérequis :** confirmation des conditions IGN / autre fournisseur.
- **Risques :** coût ou restriction d’usage.

### Itinéraires multimodaux (Transitous / MOTIS)

- **Contexte :** calcul d’itinéraire ≠ site 100 % statique.
- **Effort :** élevé côté produit ; dépend d’un serveur ou API tierce.
- **Prérequis :** instance MOTIS/Transitous ou contrat API.
- **Risques :** hors scope GitHub Pages seul.

## Inspirations

| Projet | Intérêt |
|--------|---------|
| [adrienl82/Tbm](https://github.com/adrienl82/Tbm) | Vue ligne avec véhicules positionnés sur les arrêts |
| [itsNathanB/ha-tbm-live](https://github.com/itsNathanB/ha-tbm-live) | Intégration domotique / flux live |
| [gtfs-zone/gtfs-zone-rt-viewer](https://github.com/gtfs-zone/gtfs-zone-rt-viewer) | Modèle CI et visualisation RT |
| [Juan-Martin-Cerezo/subte-monitor](https://github.com/Juan-Martin-Cerezo/subte-monitor) | Alertes et vélos en libre-service |
| [unisic/unimaps](https://github.com/unisic/unimaps) | Deep links carte |
| [MOTIS](https://github.com/opentripplanner/OpenTripPlanner) / [Transitous](https://transitous.org/) | Routage open data |
| [OneBusAway](https://onebusaway.org/) | Mode « panneau arrêt » |

## Déjà livré (référence)

- Liens partageables (hash URL), favoris `localStorage`, alertes GTFS-RT, thème sombre, CI eslint + Playwright + osv-scanner.