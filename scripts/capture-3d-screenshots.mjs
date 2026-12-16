/**
 * PR screenshots: vue 3D + vehicles-many fixture (mocked APIs).
 * Usage: node scripts/capture-3d-screenshots.mjs [outDir]
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const outDir = process.argv[2] || '/opt/cursor/artifacts';
const fixtures = path.join(root, 'tests/fixtures');

const vehiclesMany = JSON.stringify(
  JSON.parse(readFileSync(path.join(fixtures, 'vehicles-many.json'), 'utf8')),
);
const routesManyJson = readFileSync(path.join(fixtures, 'routes-many.json'));
const stopsJson = readFileSync(path.join(fixtures, 'stops.json'), 'utf8');
const shapesIndexJson = readFileSync(path.join(fixtures, 'shapes/index.json'));

const server = spawn('python3', ['-m', 'http.server', '8893', '--bind', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 350));

const browser = await chromium.launch();

async function prepPage(theme) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme: theme === 'dark' ? 'dark' : 'light',
  });
  if (theme === 'dark') {
    await context.addInitScript(() => {
      localStorage.setItem('tbm-theme-preference-v1', 'dark');
    });
  } else {
    await context.addInitScript(() => localStorage.removeItem('tbm-theme-preference-v1'));
  }
  const page = await context.newPage();
  await page.route('**/gtfs/**', async (route) => {
    const url = route.request().url();
    if (url.includes('stops')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: stopsJson });
    }
  if (url.includes('includePatterns')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: routesManyJson });
  });
  await page.route('**/realtime/vehicles/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: vehiclesMany }),
  );
  await page.route('**/gtfsfeed/alerts/**', (route) =>
    route.fulfill({ status: 200, body: Buffer.alloc(0) }),
  );
  await page.route('**/data/shapes/index.json', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: shapesIndexJson }),
  );
  await page.route('**/data/shapes/*.geojson', async (route) => {
    const name = route.request().url().split('/').pop();
    const body = readFileSync(path.join(fixtures, 'shapes', name));
    return route.fulfill({ status: 200, contentType: 'application/geo+json', body });
  });
  return { page, context };
}

async function snap(theme, filename) {
  const { page, context } = await prepPage(theme);
  await page.goto('http://127.0.0.1:8893/#hl=tram-a&c=44.84220,-0.57980&z=16.5');
  await page.locator('#alerts-dismiss').click({ timeout: 3000 }).catch(() => {});
  await page.locator('#stops-toggle').setChecked(false);
  await page.waitForFunction(
    () => globalThis.__TBM_TEST__?.map?.().isStyleLoaded?.(),
    { timeout: 60_000 },
  );
  if (theme === 'dark') {
    await page.waitForFunction(
      () => globalThis.__TBM_TEST__.isDarkPlanStyle() === true,
      { timeout: 45_000 },
    );
  } else {
    await page.waitForFunction(
      () => globalThis.__TBM_TEST__.isDarkPlanStyle() === false,
      { timeout: 45_000 },
    );
  }
  await page.evaluate(() => globalThis.__TBM_TEST__.setMap3dEnabled(true));
  await page.waitForFunction(
    () => globalThis.__TBM_TEST__.map().getPitch() > 40,
    { timeout: 10_000 },
  );
  await page.waitForFunction(
    () => {
      const status = document.getElementById('status')?.textContent || '';
      return /\d+ véhicules/.test(status) && !/0 véhicules/.test(status);
    },
    { timeout: 25_000 },
  );
  await page.waitForFunction(
    () => globalThis.__TBM_TEST__.map().loaded(),
    { timeout: 30_000 },
  );
  await page.waitForFunction(
    () => {
      const map = globalThis.__TBM_TEST__.map();
      const layer = globalThis.__TBM_TEST__.vehicles3dLayerId();
      const center = map.project(map.getCenter());
      const box = [
        [center.x - 220, center.y - 220],
        [center.x + 220, center.y + 220],
      ];
      return map.queryRenderedFeatures(box, { layers: [layer] }).length >= 1;
    },
    { timeout: 60_000 },
  );
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(outDir, filename) });
  await context.close();
}

await snap('light', 'vehicles-3d-light.png');
await snap('dark', 'vehicles-3d-dark.png');

await browser.close();
server.kill('SIGTERM');
console.log('wrote', path.join(outDir, 'vehicles-3d-light.png'), 'and dark');