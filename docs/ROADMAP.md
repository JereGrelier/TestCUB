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
- **Effort :** faible à moyen (couche carte WebGL, panneau stations, rafraîchissement 60 s).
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
- **Effort :** moyen (cluster GeoJSON / supercluster côté source).
- **Prérequis :** tests perfs mobile.
- **Risques :** accessibilité des clusters ; cohérence avec favoris et deep links.

## Long terme

### Animation des véhicules le long des shapes (vue 2D globale)

- **Contexte :** interpolation 2D sur toute la carte (pas seulement en vue 3D) — cf. [SL Live Map](https://github.com/gunnarr/sl-map-open-source). La variante **3D extrudée** en vue inclinée est livrée (voir [Carte en 3D](#carte-en-3d) niveau 3).
- **Effort :** moyen à élevé pour le 2D animé.
- **Prérequis :** shapes GeoJSON ; boucle d’animation performante.
- **Risques :** dérive si le flux saute des updates ; coût CPU.

### Carte en 3D

- **Contexte :** enrichir la carte (bâtiments extrudés, inclinaison/rotation, relief optionnel, véhicules 3D animés). Ordre recommandé : (1) [formes d’itinéraires réelles](#formes-ditinéraires-réelles-shapes-gtfs) si besoin de géométrie encore plus fine ; (2) bâtiments 3D et pitch ; (3) [véhicules 3D animés](#animation-des-véhicules-le-long-des-shapes) le long des shapes. La base **MapLibre GL** est en place (tuiles OpenFreeMap, couches GeoJSON WebGL).
- **Effort :** variable selon le niveau (estimations ci-dessous) ; l’ensemble 1→4 est **très élevé** (plusieurs mois-homme cumulés, hors maintenance continue).

- ~~**Niveau 1 — Bâtiments 3D et pitch/rotation**~~ **livré** : bascule « Vue 3D » (2D par défaut, pitch ~55°, boussole MapLibre, choix dans le hash `3d=1`), couche `fill-extrusion` sur tuiles OpenFreeMap (`render_height` / `render_min_height`, minzoom **15**), couleurs adaptées clair/sombre (empreintes `building` 2D masquées en 3D sur le style Dark), survie aux `setStyle` (thème + plan/satellite). **Satellite :** pas de bâtiments vectoriels — le toggle 3D conserve l’inclinaison mais masque les extrusions (message UI). Piste ultérieure : hauteurs **IGN BD TOPO** pour le bâti bordelais.

- **Niveau 2 — Relief (terrain)**
  - Tuiles d’élévation libres (DEM) : `hillshade` ou terrain MapLibre.
  - **Effort (estimation) :** faible à moyen — quelques jours à ~1 semaine-homme.
  - **Valeur :** faible sur Bordeaux Métropole (plateau très plat, sauf coteaux rive droite) — **optionnel**.

- ~~**Niveau 3 — Véhicules 3D animés**~~ **livré (MVP)** : en vue 3D uniquement, empreintes **fill-extrusion** (tram / bus / navette fluviale selon `route_type`), couleur de ligne, orientation bearing (ou dérivée du mouvement / tangent shape), interpolation entre snapshots GTFS-RT (`requestAnimationFrame`, pause onglet masqué, respect `prefers-reduced-motion`). Snap le long des shapes quand chargées (`js/route-shapes.js`). Couche 2D inchangée par défaut. Choix technique : pas de three.js/deck.gl (bundle + CSP) — voir README.
- **Niveau 3 bis — Modèles mesh ou animation 2D le long des shapes (vue plan)** : three.js/deck.gl ou interpolation 2D sur toute la carte ; effort encore **élevé**.

- **Prérequis :** shapes + pipeline GTFS-RT alignés ; stratégie de repli 2D (détection WebGL / pitch désactivé).
- **Risques / limites :**
  - Charge GPU et batterie sur mobiles modestes → **carte 2D par défaut** ou **repli** avec détection WebGL.
  - La couche satellite [EOX](#fond-satellite-compatible-usage-commercial) peut se draper au sol mais **ne fournit pas de bâtiments photoréalistes** ; les Google 3D Tiles sont exclus du projet.
  - **CSP** : `worker-src blob:` ou build MapLibre compatible CSP ; **taille du bundle** (MapLibre + éventuellement deck.gl/three.js + modèles).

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
- **MapLibre GL JS** : fond vectoriel OpenFreeMap, véhicules/arrêts/tracés en sources GeoJSON WebGL (`setData`), satellite EOX, **vue 3D** (bâtiments extrudés, pitch, **véhicules 3D animés**), CSP `worker-src blob:`, MapLibre vendu dans `vendor/maplibre-gl/`.