/**
 * Rough map perf probe for PR comparisons (Playwright + Performance API).
 * Usage: node scripts/perf-map.mjs
 *
 * pan2dMsAvg / pan3dMsAvg: wall-clock ms per panBy (SwiftShader headless — not device FPS).
 * anim3dRafMsAvg: full rAF interval (JS + GPU/raster in browser).
 * anim3dSetDataMsAvg: JS only (build GeoJSON + source.setData) via perfTick().
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const fixtures = path.join(root, 'tests/fixtures');

const vehiclesMany = JSON.parse(readFileSync(path.join(fixtures, 'vehicles-many.json'), 'utf8'));
const routesManyJson = readFileSync(path.join(fixtures, 'routes-many.json'), 'utf8');
const stopsJson = readFileSync(path.join(fixtures, 'stops.json'), 'utf8');

function startServer(port) {
  return new Promise((resolve, reject) => {
    const proc = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], {
      cwd: root,
      stdio: 'ignore',
    });
    proc.on('error', reject);
    setTimeout(() => resolve(proc), 400);
  });
}

async function runProbe() {
  const port = 8765;
  const server = await startServer(port);
  const browser = await chromium.launch();
  const page = await browser.newPage();

  await page.route('**/gtfs/**', async (route) => {
    const url = route.request().url();
    if (url.includes('stops')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: stopsJson });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: routesManyJson });
  });
  await page.route('**/realtime/vehicles/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(vehiclesMany),
    }),
  );
  await page.route('**/gtfsfeed/alerts/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.alloc(0) }),
  );

  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(
    () => globalThis.__TBM_TEST__?.map?.().isStyleLoaded?.(),
    { timeout: 60_000 },
  );

  const metrics = await page.evaluate(async (seedPositions) => {
    const map = globalThis.__TBM_TEST__.map();
    const routesById = new Map([
      ['tram-a', { type: 0, color: '009739' }],
      ['tram-b', { type: 0, color: 'e30613' }],
      ['tram-c', { type: 0, color: '0072bc' }],
      ['line-7', { type: 3, color: '1565c0' }],
    ]);

    /** @type {object[]} */
    const vehiclePositions = [];
    const targetCount = 400;
    for (let i = 0; i < targetCount; i += 1) {
      const s = seedPositions[i % seedPositions.length];
      vehiclePositions.push({
        ...s,
        vehicleId: `${s.vehicleId}-${i}`,
        latitude: s.latitude + (i % 7) * 0.00002,
        longitude: s.longitude + (i % 5) * 0.000015,
        bearing: (s.bearing + i * 11) % 360,
      });
    }

    const setDataTimes2d = [];
    const features2d = vehiclePositions.map((v) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [v.longitude, v.latitude] },
      properties: {
        routeId: v.routeId,
        vehicleId: v.vehicleId,
        label: v.routeId.replace('tram-', '').replace('line-', ''),
        color: `#${routesById.get(v.routeId)?.color || '1565c0'}`,
        bearing: v.bearing,
        kind: v.routeId.startsWith('tram') ? 'tram' : 'bus',
        dim: 0,
      },
    }));
    for (let r = 0; r < 8; r += 1) {
      const t0 = performance.now();
      map.getSource('tbm-vehicles').setData({ type: 'FeatureCollection', features: features2d });
      map.triggerRepaint();
      setDataTimes2d.push(performance.now() - t0);
    }

    async function panBench(pitch) {
      map.setPitch(pitch);
      map.triggerRepaint();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      let total = 0;
      const samples = 12;
      for (let i = 0; i < samples; i += 1) {
        const t0 = performance.now();
        map.panBy([28, -18], { duration: 0 });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        total += performance.now() - t0;
      }
      return total / samples;
    }

    await globalThis.__TBM_TEST__.setMap3dEnabled(false);
    map.jumpTo({ center: [-0.5795, 44.842], zoom: 15, pitch: 0 });
    const pan2dMsAvg = await panBench(0);

    await globalThis.__TBM_TEST__.setMap3dEnabled(true);
    await new Promise((r) => setTimeout(r, 700));
    const pan3dMsAvg = await panBench(map.getPitch());

    const ctrl = globalThis.__TBM_TEST__.vehicle3dController();
    const colorFor = (routeId) => `#${routesById.get(routeId)?.color || '1565c0'}`;
    const animItems = vehiclePositions.map((v) => ({
      vehicle: v,
      meta: {
        routeId: v.routeId,
        vehicleId: v.vehicleId,
        color: colorFor(v.routeId),
        kind: v.routeId.startsWith('tram') ? 'tram' : 'bus',
        dim: false,
        stopId: '',
        stopStatus: '',
      },
    }));
    ctrl.syncVehicles(animItems);
    const movedItems = animItems.map((it) => ({
      ...it,
      vehicle: {
        ...it.vehicle,
        latitude: it.vehicle.latitude + 0.00012,
        longitude: it.vehicle.longitude + 0.00008,
      },
    }));
    ctrl.syncVehicles(movedItems);

    const setDataSamples = [];
    const rafSamples = [];
    await new Promise((resolve) => {
      let last = performance.now();
      let n = 0;
      const loop = (now) => {
        rafSamples.push(now - last);
        last = now;
        const result = ctrl.perfTick(now);
        if (result.uploaded && result.setDataMs > 0) setDataSamples.push(result.setDataMs);
        n += 1;
        if (n >= 45) resolve();
        else requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });

    const forcedSetDataSamples = [];
    for (let i = 0; i < 20; i += 1) {
      ctrl.invalidateView();
      const result = ctrl.perfTick(performance.now() + i * 33);
      if (result.setDataMs > 0) forcedSetDataSamples.push(result.setDataMs);
    }

    return {
      vehicleCount: targetCount,
      seedVehicleCount: seedPositions.length,
      setData2dMsAvg: setDataTimes2d.reduce((a, b) => a + b, 0) / setDataTimes2d.length,
      pan2dMsAvg,
      pan3dMsAvg,
      pan3dPitch: map.getPitch(),
      anim3dRafMsAvg: rafSamples.reduce((a, b) => a + b, 0) / rafSamples.length,
      anim3dRafMsMax: Math.max(...rafSamples),
      anim3dSetDataMsAvg:
        setDataSamples.length
          ? setDataSamples.reduce((a, b) => a + b, 0) / setDataSamples.length
          : null,
      anim3dSetDataMsMax: setDataSamples.length ? Math.max(...setDataSamples) : null,
      anim3dSetDataForcedMsAvg:
        forcedSetDataSamples.reduce((a, b) => a + b, 0) / Math.max(1, forcedSetDataSamples.length),
      anim3dSetDataForcedMsMax: Math.max(...forcedSetDataSamples),
    };
  }, vehiclesMany.vehiclePositions);

  const maplibreBytes =
    readFileSync(path.join(root, 'vendor/maplibre-gl/maplibre-gl.js')).length +
    readFileSync(path.join(root, 'vendor/maplibre-gl/maplibre-gl-csp-worker.js')).length;

  await browser.close();
  server.kill('SIGTERM');

  return { ...metrics, maplibreBundleBytes: maplibreBytes };
}

const result = await runProbe();
console.log(JSON.stringify(result, null, 2));