import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(__dirname, '../js/vehicles-3d.js'), 'utf8');

function loadModule() {
  const context = { globalThis: {}, window: {}, document: { addEventListener() {} } };
  context.window = context.globalThis;
  vm.runInNewContext(src, context);
  return context.globalThis.TbmVehicles3d;
}

test('footprint ring is closed and finite', () => {
  const mod = loadModule();
  const ring = mod.footprintRing(44.8378, -0.5792, 45, 'tram');
  assert.equal(ring.length, 5);
  assert.deepEqual(ring[0], ring[4]);
  for (const [lng, lat] of ring) {
    assert.ok(Number.isFinite(lng));
    assert.ok(Number.isFinite(lat));
  }
});