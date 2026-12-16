/**
 * Rough map perf probe for PR comparisons (Playwright + Performance API).
 * Usage: node scripts/perf-map.mjs
 *
 * pan2dMsAvg / pan3dMsAvg: wall-clock ms per panBy([28,-18]) in headless Chromium
 * (SwiftShader software WebGL), averaged over 12 pans after two rAF ticks — not
 * device FPS; real GPUs are usually faster, software GL exaggerates fill-extrusion cost.
 * anim3dFrameMsAvg / anim3dFrameMsMax: ms between rAF callbacks while 400 extruded
 * vehicles interpolate (vue 3D on), measured in the same headless environment.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const fixtures = path.join(root, 'tests/fixtures');

const vehiclesJson = readFileSync(path.join(fixtures, 'vehicles.json'), 'utf8');
const routesJson = readFileSync(path.join(fixtures, 'routes.json'), 'utf8');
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
    return route.fulfill({ status: 200, contentType: 'application/json', body: routesJson });
  });
  await page.route('**/realtime/vehicles/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: vehiclesJson }),
  );
  await page.route('**/gtfsfeed/alerts/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.alloc(0) }),
  );

  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(
    () => globalThis.__TBM_TEST__?.map?.().isStyleLoaded?.(),
    { timeout: 60_000 },
  );

  const metrics = await page.evaluate(async () => {
    const map = globalThis.__TBM_TEST__.map();
    const vehicleCount = 400;
    const features = [];
    for (let i = 0; i < vehicleCount; i += 1) {
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-0.58 + (i % 40) * 0.0008, 44.84 + Math.floor(i / 40) * 0.0006] },
        properties: {
          routeId: 'line-7',
          vehicleId: `v-${i}`,
          label: '7',
          color: '#1565c0',
          textColor: '#ffffff',
          bearing: (i * 17) % 360,
          kind: 'bus',
          dim: 0,
        },
      });
    }

    const setDataTimes = [];
    for (let r = 0; r < 8; r += 1) {
      for (const f of features) {
        f.properties.bearing = (f.properties.bearing + 13) % 360;
      }
      const t0 = performance.now();
      map.getSource('tbm-vehicles').setData({ type: 'FeatureCollection', features });
      map.triggerRepaint();
      setDataTimes.push(performance.now() - t0);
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
    map.jumpTo({ center: [-0.58, 44.84], zoom: 15, pitch: 0 });
    const pan2dMsAvg = await panBench(0);

    await globalThis.__TBM_TEST__.setMap3dEnabled(true);
    await new Promise((r) => setTimeout(r, 700));
    const pan3dMsAvg = await panBench(map.getPitch());

    const animItems = features.map((f) => ({
      vehicle: {
        vehicleId: f.properties.vehicleId,
        routeId: f.properties.routeId,
        latitude: f.geometry.coordinates[1],
        longitude: f.geometry.coordinates[0],
        bearing: f.properties.bearing,
      },
      meta: {
        routeId: f.properties.routeId,
        vehicleId: f.properties.vehicleId,
        color: f.properties.color,
        kind: f.properties.kind,
        dim: false,
        stopId: '',
        stopStatus: '',
      },
    }));
    globalThis.__TBM_TEST__.vehicle3dController().syncVehicles(animItems);

    const frameSamples = [];
    await new Promise((resolve) => {
      let last = performance.now();
      let count = 0;
      const sample = (now) => {
        frameSamples.push(now - last);
        last = now;
        count += 1;
        if (count >= 45) resolve();
        else requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });

    return {
      vehicleCount,
      setDataMsAvg: setDataTimes.reduce((a, b) => a + b, 0) / setDataTimes.length,
      setDataMsMax: Math.max(...setDataTimes),
      pan2dMsAvg,
      pan3dMsAvg,
      pan3dPitch: map.getPitch(),
      anim3dFrameMsAvg: frameSamples.reduce((a, b) => a + b, 0) / frameSamples.length,
      anim3dFrameMsMax: Math.max(...frameSamples),
    };
  });

  const maplibreBytes =
    readFileSync(path.join(root, 'vendor/maplibre-gl/maplibre-gl.js')).length +
    readFileSync(path.join(root, 'vendor/maplibre-gl/maplibre-gl-csp-worker.js')).length;

  await browser.close();
  server.kill('SIGTERM');

  return { ...metrics, maplibreBundleBytes: maplibreBytes };
}

const result = await runProbe();
console.log(JSON.stringify(result, null, 2));