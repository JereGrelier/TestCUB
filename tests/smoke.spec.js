import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const alertsPb = readFileSync(path.join(__dirname, 'fixtures/alerts.pb'));
const routesJson = readFileSync(path.join(__dirname, 'fixtures/routes.json'));
const stopsJson = readFileSync(path.join(__dirname, 'fixtures/stops.json'));
const vehiclesJson = readFileSync(path.join(__dirname, 'fixtures/vehicles.json'));

async function mockApis(page) {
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
}

test('carte et couches de base', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await gotoApp(page);
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('.leaflet-container')).toBeVisible();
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

test('bandeau alertes', async ({ page }) => {
  await mockApis(page);
  await page.goto('/');
  const banner = page.locator('#alerts-banner');
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#alerts-list .alerts-item').first()).toBeVisible();
});