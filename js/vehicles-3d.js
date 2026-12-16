/**
 * Animated 3D vehicle footprints (MapLibre fill-extrusion) for vue 3D.
 */
(function initVehicles3d(global) {
  const DEG = Math.PI / 180;
  const M_PER_DEG_LAT = 110_540;
  const FERRY_ROUTE_TYPE = 4;
  const TRAM_ROUTE_TYPE = 0;

  const BODY = {
    tram: { halfLen: 15, halfW: 1.15, height: 3.6 },
    bus: { halfLen: 6.2, halfW: 1.2, height: 3.1 },
    boat: { halfLen: 11, halfW: 3.2, height: 3.4 },
  };

  /** @type {Map<string, number[][][]>} */
  const shapeLinesCache = new Map();
  /** @type {Map<string, Promise<void>>} */
  const shapeLoadPromises = new Map();

  function mPerDegLng(lat) {
    return 111_320 * Math.cos(lat * DEG);
  }

  /** @param {number} lat @param {number} lng @param {number} eastM @param {number} northM */
  function offsetLngLat(lat, lng, eastM, northM) {
    return [lng + eastM / mPerDegLng(lat), lat + northM / M_PER_DEG_LAT];
  }

  /**
   * @param {number} bearing deg, 0=north
   * @param {number} lateral body meters, right +
   * @param {number} forward body meters, front +
   */
  function bodyToWorld(lat, lng, bearing, lateral, forward) {
    const sin = Math.sin(bearing * DEG);
    const cos = Math.cos(bearing * DEG);
    const eastM = forward * sin + lateral * cos;
    const northM = forward * cos - lateral * sin;
    return offsetLngLat(lat, lng, eastM, northM);
  }

  /** @param {string} kind */
  function footprintRing(lat, lng, bearing, kind) {
    const body = BODY[kind] || BODY.bus;
    const corners = [
      [-body.halfW, -body.halfLen],
      [body.halfW, -body.halfLen],
      [body.halfW, body.halfLen],
      [-body.halfW, body.halfLen],
    ];
    const ring = corners.map(([l, f]) => bodyToWorld(lat, lng, bearing, l, f));
    ring.push(ring[0]);
    return ring;
  }

  /**
   * @param {number} lat
   * @param {number} lng
   * @param {number[][]} latLngLine
   */
  function closestOnLatLngLine(lat, lng, latLngLine) {
    let best = { dist2: Infinity, lat, lng, segIdx: 0, t: 0, along: 0 };
    let alongAcc = 0;
    for (let i = 0; i < latLngLine.length - 1; i += 1) {
      const [aLat, aLng] = latLngLine[i];
      const [bLat, bLng] = latLngLine[i + 1];
      const mLng = mPerDegLng((aLat + bLat) * 0.5);
      const ax = aLng * mLng;
      const ay = aLat * M_PER_DEG_LAT;
      const bx = bLng * mLng;
      const by = bLat * M_PER_DEG_LAT;
      const px = lng * mLng;
      const py = lat * M_PER_DEG_LAT;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = ax + t * dx;
      const cy = ay + t * dy;
      const dist2 = (px - cx) ** 2 + (py - cy) ** 2;
      const segLen = Math.sqrt(len2);
      const along = alongAcc + t * segLen;
      if (dist2 < best.dist2) {
        best = {
          dist2,
          lat: cy / M_PER_DEG_LAT,
          lng: cx / mLng,
          segIdx: i,
          t,
          along,
        };
      }
      alongAcc += segLen;
    }
    return best;
  }

  /** @param {number[][]} latLngLine */
  function polylineLengthM(latLngLine) {
    let len = 0;
    for (let i = 0; i < latLngLine.length - 1; i += 1) {
      const [aLat, aLng] = latLngLine[i];
      const [bLat, bLng] = latLngLine[i + 1];
      const mLng = mPerDegLng((aLat + bLat) * 0.5);
      const dx = (bLng - aLng) * mLng;
      const dy = (bLat - aLat) * M_PER_DEG_LAT;
      len += Math.hypot(dx, dy);
    }
    return len;
  }

  /** @param {number[][]} latLngLine @param {number} alongM */
  function pointAlongLine(latLngLine, alongM) {
    let acc = 0;
    for (let i = 0; i < latLngLine.length - 1; i += 1) {
      const [aLat, aLng] = latLngLine[i];
      const [bLat, bLng] = latLngLine[i + 1];
      const mLng = mPerDegLng((aLat + bLat) * 0.5);
      const seg = Math.hypot((bLng - aLng) * mLng, (bLat - aLat) * M_PER_DEG_LAT);
      if (acc + seg >= alongM || i === latLngLine.length - 2) {
        const t = seg > 0 ? Math.min(1, (alongM - acc) / seg) : 0;
        return [aLat + (bLat - aLat) * t, aLng + (bLng - aLng) * t];
      }
      acc += seg;
    }
    const last = latLngLine[latLngLine.length - 1];
    return [last[0], last[1]];
  }

  /** @param {number[][]} latLngLine @param {number} alongM */
  function bearingAlongLine(latLngLine, alongM) {
    let acc = 0;
    for (let i = 0; i < latLngLine.length - 1; i += 1) {
      const [aLat, aLng] = latLngLine[i];
      const [bLat, bLng] = latLngLine[i + 1];
      const mLng = mPerDegLng((aLat + bLat) * 0.5);
      const seg = Math.hypot((bLng - aLng) * mLng, (bLat - aLat) * M_PER_DEG_LAT);
      if (acc + seg >= alongM || i === latLngLine.length - 2) {
        const dx = (bLng - aLng) * mLng;
        const dy = (bLat - aLat) * M_PER_DEG_LAT;
        return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
      }
      acc += seg;
    }
    return 0;
  }

  /**
   * @param {string} routeId
   * @param {number} fromLat @param {number} fromLng
   * @param {number} toLat @param {number} toLng
   * @param {number} alpha 0..1
   */
  function interpolateOnShape(routeId, fromLat, fromLng, toLat, toLng, alpha) {
    const lines = shapeLinesCache.get(routeId);
    if (!lines?.length) return null;
    let bestLine = null;
    let bestScore = Infinity;
    for (const line of lines) {
      const cFrom = closestOnLatLngLine(fromLat, fromLng, line);
      const cTo = closestOnLatLngLine(toLat, toLng, line);
      const score = cFrom.dist2 + cTo.dist2;
      if (score < bestScore) {
        bestScore = score;
        bestLine = line;
      }
    }
    if (!bestLine || bestScore > 2500) return null;
    const fromSnap = closestOnLatLngLine(fromLat, fromLng, bestLine);
    const toSnap = closestOnLatLngLine(toLat, toLng, bestLine);
    const lineLen = polylineLengthM(bestLine);
    let a0 = fromSnap.along;
    let a1 = toSnap.along;
    if (a1 < a0) [a0, a1] = [a1, a0];
    const span = Math.min(a1 - a0, lineLen * 0.35);
    if (span < 2) return null;
    const along = a0 + span * alpha;
    const [lat, lng] = pointAlongLine(bestLine, along);
    const bearing = bearingAlongLine(bestLine, along);
    return { lat, lng, bearing };
  }

  function lerpBearing(a, b, t) {
    let diff = ((b - a + 540) % 360) - 180;
    return (a + diff * t + 360) % 360;
  }

  function bearingFromDelta(lat0, lng0, lat1, lng1) {
    const mLng = mPerDegLng((lat0 + lat1) * 0.5);
    const dx = (lng1 - lng0) * mLng;
    const dy = (lat1 - lat0) * M_PER_DEG_LAT;
    if (Math.hypot(dx, dy) < 0.5) return null;
    return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  }

  /**
   * @param {object} options
   */
  function createController(options) {
    const { setSourceGeoJson, isActive, isReducedMotion, getAnimDurationMs } = options;

    /** @type {Map<string, object>} */
    const states = new Map();
    let rafId = null;

    function ensureShapeLoaded(routeId) {
      if (shapeLinesCache.has(routeId) || shapeLoadPromises.has(routeId)) return;
      if (!global.TbmRouteShapes?.loadRouteLatLngs) return;
      shapeLoadPromises.set(
        routeId,
        global.TbmRouteShapes.loadRouteLatLngs(routeId).then((lines) => {
          shapeLinesCache.set(routeId, lines || []);
        }),
      );
    }

    function stopLoop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function publishGeoJson(now) {
      if (!isActive()) {
        setSourceGeoJson({ type: 'FeatureCollection', features: [] });
        return;
      }

      /** @type {object[]} */
      const features = [];
      for (const state of states.values()) {
        if (!state.visible) continue;
        const meta = state.meta;
        let lat = state.displayLat;
        let lng = state.displayLng;
        let bearing = state.displayBearing;

        if (!isReducedMotion() && state.animating) {
          const duration = Math.max(500, state.durationMs || getAnimDurationMs());
          const alpha = Math.min(1, (now - state.startTime) / duration);
          const shapePt = interpolateOnShape(
            state.routeId,
            state.fromLat,
            state.fromLng,
            state.toLat,
            state.toLng,
            alpha,
          );
          if (shapePt) {
            lat = shapePt.lat;
            lng = shapePt.lng;
            bearing = shapePt.bearing;
          } else {
            lat = state.fromLat + (state.toLat - state.fromLat) * alpha;
            lng = state.fromLng + (state.toLng - state.fromLng) * alpha;
            const moveBrg =
              bearingFromDelta(state.fromLat, state.fromLng, state.toLat, state.toLng) ??
              state.toBearing;
            bearing = lerpBearing(state.fromBearing, moveBrg ?? state.toBearing, alpha);
          }
          state.displayLat = lat;
          state.displayLng = lng;
          state.displayBearing = bearing;
          if (alpha >= 1) state.animating = false;
        }

        const kind = meta.kind;
        features.push({
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [footprintRing(lat, lng, bearing, kind)],
          },
          properties: {
            routeId: meta.routeId,
            vehicleId: meta.vehicleId,
            color: meta.color,
            height: (BODY[kind] || BODY.bus).height,
            dim: meta.dim ? 1 : 0,
            stopId: meta.stopId || '',
            stopStatus: meta.stopStatus || '',
          },
        });
      }

      setSourceGeoJson({ type: 'FeatureCollection', features });
    }

    function frame(now) {
      if (!isActive() || document.hidden) {
        stopLoop();
        return;
      }
      if (isReducedMotion()) {
        stopLoop();
        return;
      }
      publishGeoJson(now);
      rafId = requestAnimationFrame(frame);
    }

    function ensureLoop() {
      if (rafId !== null || isReducedMotion() || !isActive() || document.hidden) return;
      rafId = requestAnimationFrame(frame);
    }

    /**
     * @param {object[]} items from render pipeline
     */
    function syncVehicles(items) {
      const now = performance.now();
      const seen = new Set();

      for (const item of items) {
        const { vehicle, meta } = item;
        const id = String(vehicle.vehicleId || '');
        if (!id) continue;
        seen.add(id);
        ensureShapeLoaded(meta.routeId);

        const lat = vehicle.latitude;
        const lng = vehicle.longitude;
        let bearing = Number.isFinite(vehicle.bearing) ? vehicle.bearing : null;

        let state = states.get(id);
        if (!state) {
          state = {
            routeId: meta.routeId,
            meta,
            visible: true,
            displayLat: lat,
            displayLng: lng,
            displayBearing: bearing ?? 0,
            fromLat: lat,
            fromLng: lng,
            toLat: lat,
            toLng: lng,
            fromBearing: bearing ?? 0,
            toBearing: bearing ?? 0,
            startTime: now,
            durationMs: getAnimDurationMs(),
            animating: false,
          };
          states.set(id, state);
          continue;
        }

        state.meta = meta;
        state.routeId = meta.routeId;
        state.visible = true;

        const moved =
          Math.abs(lat - state.toLat) > 1e-7 || Math.abs(lng - state.toLng) > 1e-7;
        if (!moved) {
          if (bearing !== null) {
            state.displayBearing = bearing;
            state.toBearing = bearing;
          }
          continue;
        }

        const derived = bearingFromDelta(state.displayLat, state.displayLng, lat, lng);
        const toBearing = bearing ?? derived ?? state.displayBearing;

        if (isReducedMotion()) {
          state.displayLat = lat;
          state.displayLng = lng;
          state.displayBearing = toBearing;
          state.animating = false;
        } else {
          state.fromLat = state.displayLat;
          state.fromLng = state.displayLng;
          state.fromBearing = state.displayBearing;
          state.toLat = lat;
          state.toLng = lng;
          state.toBearing = toBearing;
          state.startTime = now;
          state.durationMs = getAnimDurationMs();
          state.animating = true;
        }
      }

      for (const id of states.keys()) {
        if (!seen.has(id)) states.delete(id);
      }

      publishGeoJson(now);
      ensureLoop();
    }

    function clear() {
      states.clear();
      stopLoop();
      setSourceGeoJson({ type: 'FeatureCollection', features: [] });
    }

    function onVisibilityChange() {
      if (document.hidden) stopLoop();
      else ensureLoop();
    }

    document.addEventListener('visibilitychange', onVisibilityChange);

    return {
      syncVehicles,
      clear,
      stopLoop,
      footprintRing,
      interpolateOnShape,
      /** @param {object} route @param {object} vehicle */
      resolveKind(route, vehicle) {
        if (typeof vehicle.vehicleId === 'string' && vehicle.vehicleId.startsWith('ineo-tram:')) {
          return 'tram';
        }
        if (route?.type === TRAM_ROUTE_TYPE) return 'tram';
        if (route?.type === FERRY_ROUTE_TYPE) return 'boat';
        return 'bus';
      },
    };
  }

  global.TbmVehicles3d = { createController, footprintRing, BODY };
})(typeof window !== 'undefined' ? window : globalThis);