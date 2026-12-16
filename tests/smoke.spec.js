import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const alertsPb = readFileSync(path.join(__dirname, 'fixtures/alerts.pb'));
const routesJson = readFileSync(path.join(__dirname, 'fixtures/routes.json'));
const stopsJson = readFileSync(path.join(__dirname, 'fixtures/stops.json'));
const vehiclesJson = readFileSync(path.join(__dirname, 'fixtures/vehicles.json'));
const shapesIndexJson = readFileSync(path.join(__dirname, 'fixtures/shapes/index.json'));

async function mockShapeData(page) {
  await page.route('**/data/shapes/index.json', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: shapesIndexJson }),
  );
  await page.route('**/data/shapes/*.geojson', async (route) => {
    const name = route.request().url().split('/').pop();
    try {
      const body = readFileSync(path.join(__dirname, 'fixtures/shapes', name));
      return route.fulfill({ status: 200, contentType: 'application/geo+json', body });
    } catch {
      return route.fulfill({ status: 404, body: 'not found' });
    }
  });
}

async function mockApis(page, { shapes = true } = {}) {
  if (shapes) {
    await mockShapeData(page);
  } else {
    await page.route('**/data/shapes/**', (route) =>
      route.fulfill({ status: 404, body: 'not found' }),
    );
  }
  await page.route('**/gtfs/routes/**', (route) => {
    if (route.request().url().includes('includePatterns')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: routesJson });
  });
  await page.route('**/gtfs/stops/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: stopsJson }),
  );
  await page.route('**/realtime/vehicles/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: vehiclesJson }),
  );
  await page.route('**/realtime/stop/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ departures: [] }),
    }),
  );
  await page.route('**/gtfsfeed/alerts/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/octet-stream', body: alertsPb }),
  );
}

async function gotoApp(page, hash = '') {
  await mockApis(page);
  await page.goto(`/${hash}`);
  await page.locator('#alerts-dismiss').click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator('.route-item')).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(
    () => typeof globalThis.__TBM_TEST__?.map === 'function' && globalThis.__TBM_TEST__.map().isStyleLoaded(),
    { timeout: 20_000 },
  );
}

test('carte et couches de base', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await gotoApp(page);
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('.maplibregl-map')).toBeVisible();
  await expect(page.locator('#status')).not.toHaveText(/Erreur/i, { timeout: 15_000 });
  expect(errors.filter((m) => /Content Security Policy/i.test(m))).toHaveLength(0);
});

test('état hash round-trip', async ({ page }) => {
  await gotoApp(page, '#f=line-7&c=44.84000,-0.58000&z=15&v=1&st=1');
  await expect(page.locator('.route-item input:checked')).toHaveCount(1);
  const hash = await page.evaluate(() => location.hash);
  expect(hash).toContain('f=line-7');
  expect(hash).toMatch(/c=44\.84/);
  await page.locator('#vehicles-toggle').setChecked(false);
  await page.waitForFunction(() => /v=0/.test(location.hash));
});

test('favoris persistés', async ({ page }) => {
  await gotoApp(page);
  const favBtn = page.locator('.route-item .btn-fav').first();
  await favBtn.click();
  await expect(favBtn).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await mockApis(page);
  await page.locator('#alerts-dismiss').click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator('.route-item .btn-fav[aria-pressed="true"]')).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('#favorites-panel .favorites-jump')).toHaveCount(1);
});

async function countHighlightRouteVertices(page) {
  return page.evaluate(() => {
    const map = globalThis.__TBM_TEST__.map();
    const source = map.getSource('tbm-routes');
    if (!source) return 0;
    const payload = source._data || source.serialize?.()?.data;
    let max = 0;
    for (const feature of payload?.features || []) {
      const coords = feature.geometry?.coordinates;
      if (Array.isArray(coords)) max = Math.max(max, coords.length);
    }
    return max;
  });
}

test('tracé GTFS shape au surlignage', async ({ page }) => {
  const shapeLoaded = page.waitForResponse(
    (res) => res.url().includes('line-7.geojson') && res.ok(),
  );
  await gotoApp(page, '#hl=line-7');
  await shapeLoaded;
  await page.waitForFunction(
  () => {
      const map = globalThis.__TBM_TEST__.map();
      const source = map.getSource('tbm-routes');
      const payload = source?._data || source?.serialize?.()?.data;
      return (payload?.features?.length || 0) > 0;
    },
    { timeout: 10_000 },
  );
  const vertices = await countHighlightRouteVertices(page);
  expect(vertices).toBeGreaterThanOrEqual(4);
});

test('repli polyligne arrêts sans shape', async ({ page }) => {
  await mockApis(page, { shapes: false });
  await page.route('**/gtfs/routes/**', (route) => {
    const url = route.request().url();
    if (url.includes('includePatterns')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: 'line-7',
            patterns: [
              {
                directionId: 0,
                stops: [{ stopId: 'stop-test-1' }, { stopId: 'stop-test-2' }],
              },
            ],
          },
        ]),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: routesJson });
  });
  await page.route('**/gtfs/stops/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: 'stop-test-1',
          name: 'A',
          latitude: 44.84,
          longitude: -0.58,
          routeIds: ['line-7'],
        },
        {
          id: 'stop-test-2',
          name: 'B',
          latitude: 44.85,
          longitude: -0.57,
          routeIds: ['line-7'],
        },
      ]),
    }),
  );
  await page.goto('/#hl=line-7');
  await page.locator('#alerts-dismiss').click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator('.route-item')).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(
    () => globalThis.__TBM_TEST__?.map?.().isStyleLoaded?.(),
    { timeout: 20_000 },
  );
  await page.waitForTimeout(800);
  const vertices = await countHighlightRouteVertices(page);
  expect(vertices).toBeLessThanOrEqual(3);
});

async function waitForPlanStyleDark(page, wantDark) {
  await page.waitForFunction(
    (dark) => {
      const map = globalThis.__TBM_TEST__?.map?.();
      if (!map?.isStyleLoaded?.()) return false;
      return globalThis.__TBM_TEST__.isDarkPlanStyle() === dark;
    },
    wantDark,
    { timeout: 45_000 },
  );
}

test('fond OpenFreeMap sombre au chargement', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('tbm-theme-preference-v1', 'dark');
  });
  await gotoApp(page);
  await waitForPlanStyleDark(page, true);
  expect(await page.evaluate(() => globalThis.__TBM_TEST__.planVectorStyleUrl())).toContain('/styles/dark');
  await page.waitForFunction(
    () => !!globalThis.__TBM_TEST__?.map?.().getSource?.('tbm-vehicles'),
    { timeout: 15_000 },
  );
});

test('véhicules 3D et popup', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await gotoApp(page, '#c=44.84100,-0.58100&z=16');
  await page.evaluate(() => globalThis.__TBM_TEST__.setMap3dEnabled(true));
  await page.waitForFunction(
    () => globalThis.__TBM_TEST__.map().getPitch() > 40,
    { timeout: 10_000 },
  );
  await page.waitForFunction(
    () => {
      const map = globalThis.__TBM_TEST__.map();
      const serialized = map.getSource('tbm-vehicles-3d')?.serialize?.()?.data;
      const layer = globalThis.__TBM_TEST__.vehicles3dLayerId();
      const labelsHidden =
        map.getLayoutProperty('tbm-vehicles-label', 'visibility') === 'none';
      const layerOk = !!map.getLayer(layer);
      return layerOk && labelsHidden && (serialized?.features?.length || 0) > 0;
    },
    { timeout: 20_000 },
  );
  await page.evaluate(() => globalThis.__TBM_TEST__.activateVehicle('line-7', 'bus-1'));
  await expect(page.locator('.tbm-map-popup')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.tbm-map-popup')).toContainText('bus-1');
  expect(errors.filter((m) => /Content Security Policy/i.test(m))).toHaveLength(0);
});

test('bascule vue 3D pitch et couches', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await gotoApp(page, '#c=44.83780,-0.57920&z=15');
  await expect(page.locator('#map3d-toggle')).toBeVisible();
  await page.locator('#map3d-toggle').check();
  await page.waitForFunction(
    () => Math.abs(globalThis.__TBM_TEST__.map().getPitch() - 55) < 2,
    { timeout: 5000 },
  );
  await page.waitForFunction(() => {
    const map = globalThis.__TBM_TEST__.map();
    const id = globalThis.__TBM_TEST__.buildingsLayerId();
    return map.getLayoutProperty(id, 'visibility') === 'visible';
  });
  await page.waitForFunction(() => /(^|[?&#])3d=1/.test(location.hash));
  await page.locator('#map3d-toggle').uncheck();
  await page.waitForFunction(() => globalThis.__TBM_TEST__.map().getPitch() < 1, { timeout: 5000 });
  await page.waitForFunction(() => {
    const map = globalThis.__TBM_TEST__.map();
    const id = globalThis.__TBM_TEST__.buildingsLayerId();
    return map.getLayoutProperty(id, 'visibility') === 'none';
  });
  expect(errors.filter((m) => /Content Security Policy/i.test(m))).toHaveLength(0);
});

test('vue 3D survit au changement de thème plan', async ({ page }) => {
  await gotoApp(page, '#3d=1&c=44.83780,-0.57920&z=15');
  await page.waitForFunction(
    () => globalThis.__TBM_TEST__.map3dEnabled() && globalThis.__TBM_TEST__.map().getPitch() > 40,
    { timeout: 8000 },
  );
  await page.evaluate(() => TbmTheme.apply('dark'));
  await waitForPlanStyleDark(page, true);
  await page.waitForFunction(() => globalThis.__TBM_TEST__.mapOverlaysReady(), { timeout: 20_000 });
  await page.waitForFunction(() => {
    const map = globalThis.__TBM_TEST__.map();
    const id = globalThis.__TBM_TEST__.buildingsLayerId();
    return map.getLayer(id) && map.getLayoutProperty(id, 'visibility') === 'visible';
  });
  await page.waitForFunction(
    () => {
      const map = globalThis.__TBM_TEST__.map();
      const id = globalThis.__TBM_TEST__.buildingsLayerId();
      const center = map.project(map.getCenter());
      const box = [
        [center.x - 160, center.y - 160],
        [center.x + 160, center.y + 160],
      ];
      return map.queryRenderedFeatures(box, { layers: [id] }).length > 0;
    },
    { timeout: 25_000 },
  );
  await page.evaluate(() => TbmTheme.apply('light'));
  await waitForPlanStyleDark(page, false);
  await page.waitForFunction(() => globalThis.__TBM_TEST__.mapOverlaysReady(), { timeout: 20_000 });
  await page.waitForFunction(() => {
    const map = globalThis.__TBM_TEST__.map();
    const id = globalThis.__TBM_TEST__.buildingsLayerId();
    return (
      map.getLayoutProperty(id, 'visibility') === 'visible' &&
      map.queryRenderedFeatures(
        [
          [map.project(map.getCenter()).x - 120, map.project(map.getCenter()).y - 120],
          [map.project(map.getCenter()).x + 120, map.project(map.getCenter()).y + 120],
        ],
        { layers: [id] },
      ).length > 0
    );
  });
});

test('bascule thème plan clair / sombre', async ({ page }) => {
  await gotoApp(page);
  await waitForPlanStyleDark(page, false);
  await page.evaluate(() => TbmTheme.apply('dark'));
  await waitForPlanStyleDark(page, true);
  await page.evaluate(() => TbmTheme.apply('light'));
  await waitForPlanStyleDark(page, false);
});

test('bandeau alertes', async ({ page }) => {
  await mockApis(page);
  await page.goto('/');
  const banner = page.locator('#alerts-banner');
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#alerts-list .alerts-item').first()).toBeVisible();
});