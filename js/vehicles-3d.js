/**
 * Animated 3D vehicle footprints (MapLibre fill-extrusion) for vue 3D.
 */
(function initVehicles3d(global) {
  const DEG = Math.PI / 180;
  const M_PER_DEG_LAT = 110_540;
  const FERRY_ROUTE_TYPE = 4;
  const TRAM_ROUTE_TYPE = 0;

  const BODY = {
    tram: { halfLen: 15, halfW: 1.35, height: 4.2, base: 1.0 },
    bus: { halfLen: 6.2, halfW: 1.35, height: 3.4, base: 0.9 },
    boat: { halfLen: 11, halfW: 3.2, height: 3.6, base: 0.5 },
  };

  const MAX_ANIM_FPS = 30;
  const MIN_FRAME_MS = 1000 / MAX_ANIM_FPS;

  /** @param {string} hex @param {boolean} dim */
  function extrusionColor(hex, dim) {
    if (!dim) return hex || '#546e7a';
    if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return '#b0b8c4';
    const r = Number.parseInt(hex.slice(1, 3), 16);
    const g = Number.parseInt(hex.slice(3, 5), 16);
    const b = Number.parseInt(hex.slice(5, 7), 16);
    const mix = (c) => Math.round(c * 0.38 + 255 * 0.62);
    const toHex = (n) => n.toString(16).padStart(2, '0');
    return `#${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`;
  }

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
    const {
      setSourceGeoJson,
      isActive,
      isReducedMotion,
      getAnimDurationMs,
      isLngLatInView = () => true,
    } = options;

    /** @type {Map<string, object>} */
    const states = new Map();
    let rafId = null;
    let lastFrameAt = 0;
    let geoDirty = true;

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

    function hasAnimatingStates() {
      for (const state of states.values()) {
        if (state.animating) return true;
      }
      return false;
    }

  /**
   * @returns {{ features: object[], setDataMs: number }}
   */
    function buildFeatures(now) {
      const t0 = performance.now();
      /** @type {object[]} */
      const features = [];
      for (const state of states.values()) {
        if (!state.visible) continue;
        const meta = state.meta;
        let lat = state.displayLat;
        let lng = state.displayLng;
        let bearing = state.displayBearing;
        let movedThisFrame = false;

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
          if (
            Math.abs(lat - state.displayLat) > 1e-9 ||
            Math.abs(lng - state.displayLng) > 1e-9 ||
            Math.abs(bearing - state.displayBearing) > 0.05
          ) {
            movedThisFrame = true;
          }
          state.displayLat = lat;
          state.displayLng = lng;
          state.displayBearing = bearing;
          if (alpha >= 1) state.animating = false;
          if (movedThisFrame) geoDirty = true;
        }

        if (!isLngLatInView(lng, lat)) continue;

        const kind = meta.kind;
        const body = BODY[kind] || BODY.bus;
        features.push({
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [footprintRing(lat, lng, bearing, kind)],
          },
          properties: {
            routeId: meta.routeId,
            vehicleId: meta.vehicleId,
            color: extrusionColor(meta.color, meta.dim),
            height: body.height,
            base: body.base,
            dim: meta.dim ? 1 : 0,
            stopId: meta.stopId || '',
            stopStatus: meta.stopStatus || '',
          },
        });
      }
      return { features, setDataMs: performance.now() - t0 };
    }

    function publishGeoJson(now) {
      if (!isActive()) {
        setSourceGeoJson({ type: 'FeatureCollection', features: [] });
        return { setDataMs: 0, uploaded: true };
      }

      if (!geoDirty && !hasAnimatingStates()) {
        return { setDataMs: 0, uploaded: false };
      }

      const { features, setDataMs } = buildFeatures(now);
      const t1 = performance.now();
      setSourceGeoJson({ type: 'FeatureCollection', features });
      const uploadMs = performance.now() - t1;
      geoDirty = false;
      return { setDataMs: setDataMs + uploadMs, uploaded: true };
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
      if (now - lastFrameAt < MIN_FRAME_MS) {
        rafId = requestAnimationFrame(frame);
        return;
      }
      lastFrameAt = now;
      publishGeoJson(now);
      if (!geoDirty && !hasAnimatingStates()) {
        stopLoop();
        return;
      }
      rafId = requestAnimationFrame(frame);
    }

    function ensureLoop() {
      if (rafId !== null || isReducedMotion() || !isActive() || document.hidden) return;
      if (!geoDirty && !hasAnimatingStates()) return;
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
          geoDirty = true;
          continue;
        }

        state.meta = meta;
        state.routeId = meta.routeId;
        state.visible = true;

        const moved =
          Math.abs(lat - state.toLat) > 1e-7 || Math.abs(lng - state.toLng) > 1e-7;
        if (!moved) {
          if (bearing !== null && Math.abs(bearing - state.toBearing) > 0.1) {
            state.displayBearing = bearing;
            state.toBearing = bearing;
            geoDirty = true;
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
        geoDirty = true;
      }

      for (const id of states.keys()) {
        if (!seen.has(id)) {
          states.delete(id);
          geoDirty = true;
        }
      }

      publishGeoJson(now);
      ensureLoop();
    }

    function clear() {
      states.clear();
      stopLoop();
      geoDirty = true;
      setSourceGeoJson({ type: 'FeatureCollection', features: [] });
    }

    /** Perf probe: separate JS build+upload from full rAF interval */
    function perfTick(now) {
      return publishGeoJson(now ?? performance.now());
    }

    function invalidateView() {
      geoDirty = true;
      ensureLoop();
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
      perfTick,
      invalidateView,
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