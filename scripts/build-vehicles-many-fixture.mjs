/**
 * Dev: regenerate tests/fixtures/vehicles-many.json (screenshots + perf).
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @param {[number, number][]} coords [lng, lat] */
function sampleLine(coords) {
  const out = [];
  for (let i = 0; i < coords.length - 1; i += 1) {
    const [lng0, lat0] = coords[i];
    const [lng1, lat1] = coords[i + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot((lng1 - lng0) * 85000, (lat1 - lat0) * 111000) / 80));
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      const lng = lng0 + (lng1 - lng0) * t;
      const lat = lat0 + (lat1 - lat0) * t;
      const bearing =
        ((Math.atan2((lng1 - lng0) * 85000, (lat1 - lat0) * 111000) * 180) / Math.PI + 360) % 360;
      out.push({ lng, lat, bearing });
    }
  }
  const last = coords[coords.length - 1];
  out.push({ lng: last[0], lat: last[1], bearing: out.at(-1)?.bearing ?? 0 });
  return out;
}

const tramA = sampleLine([
  [-0.5748, 44.8434],
  [-0.5768, 44.8428],
  [-0.5789, 44.8422],
  [-0.5812, 44.8416],
  [-0.5834, 44.841],
]);

const tramB = sampleLine([
  [-0.582, 44.8442],
  [-0.5805, 44.8435],
  [-0.579, 44.8428],
  [-0.5775, 44.8421],
  [-0.576, 44.8414],
]);

const tramC = sampleLine([
  [-0.5755, 44.8408],
  [-0.5772, 44.8414],
  [-0.579, 44.842],
  [-0.5808, 44.8426],
  [-0.5825, 44.8432],
]);

const bus7 = sampleLine([
  [-0.585, 44.8395],
  [-0.583, 44.8402],
  [-0.581, 44.8409],
  [-0.579, 44.8416],
  [-0.577, 44.8423],
]);

/** @type {object[]} */
const vehiclePositions = [];
let n = 0;
function pushAlong(routeId, prefix, points) {
  for (const p of points) {
    vehiclePositions.push({
      vehicleId: `${prefix}-${n++}`,
      routeId,
      latitude: p.lat,
      longitude: p.lng,
      bearing: Math.round(p.bearing),
    });
  }
}

pushAlong('tram-a', 'ineo-tram', tramA.slice(0, 14));
pushAlong('tram-b', 'ineo-tram', tramB.slice(0, 12));
pushAlong('tram-c', 'ineo-tram', tramC.slice(0, 12));
pushAlong('line-7', 'bus', bus7.slice(0, 10));

const root = path.join(__dirname, '..');
writeFileSync(
  path.join(root, 'tests/fixtures/vehicles-many.json'),
  `${JSON.stringify({ vehiclePositions }, null, 2)}\n`,
);
console.log('wrote', vehiclePositions.length, 'vehicles');