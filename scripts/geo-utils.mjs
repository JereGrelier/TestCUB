/**
 * Geo helpers for GTFS shape simplification (build + unit tests).
 * Coordinates: [latitude, longitude] unless noted.
 */

const DEG_TO_RAD = Math.PI / 180;
const M_PER_DEG_LAT = 110_540;

function mPerDegLng(refLat) {
  return 111_320 * Math.cos(refLat * DEG_TO_RAD);
}

/** @param {number} lat @param {number} lng @param {number} refLat */
export function latLngToMeters(lat, lng, refLat) {
  return [lng * mPerDegLng(refLat), lat * M_PER_DEG_LAT];
}

/** @param {number} lat @param {number} decimals */
export function roundCoord(lat, decimals = 5) {
  const f = 10 ** decimals;
  return Math.round(lat * f) / f;
}

/** @param {[number, number][]} points [lat, lng] */
export function roundLatLngs(points, decimals = 5) {
  return points.map(([lat, lng]) => [roundCoord(lat, decimals), roundCoord(lng, decimals)]);
}

function perpendicularDistanceMeters(p, a, b) {
  const [px, py] = p;
  const [ax, ay] = a;
  const [bx, by] = b;
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
  const cl = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = ax + cl * dx;
  const cy = ay + cl * dy;
  return Math.hypot(px - cx, py - cy);
}

/**
 * Douglas–Peucker on meter-projected coordinates.
 * @param {[number, number][]} points
 * @param {number} toleranceM
 */
export function douglasPeuckerMeters(points, toleranceM) {
  if (points.length <= 2) return points.slice();

  const refLat = points[0][0];
  const xy = points.map(([lat, lng]) => latLngToMeters(lat, lng, refLat));

  const simplify = (start, end, out) => {
    if (end <= start + 1) return;
    let maxDist = 0;
    let maxIdx = start;
    const a = xy[start];
    const b = xy[end];
    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDistanceMeters(xy[i], a, b);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > toleranceM) {
      simplify(start, maxIdx, out);
      out.push(maxIdx);
      simplify(maxIdx, end, out);
    }
  };

  const indices = [0];
  simplify(0, xy.length - 1, indices);
  indices.push(xy.length - 1);
  indices.sort((a, b) => a - b);
  const unique = [...new Set(indices)];
  return unique.map((i) => points[i]);
}

/** Parse a single CSV line (handles quoted fields). */
export function parseCsvLine(line) {
  const out = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '"') {
      i++;
      let cell = '';
      while (i < line.length) {
        if (line[i] === '"' && line[i + 1] === '"') {
          cell += '"';
          i += 2;
        } else if (line[i] === '"') {
          i++;
          break;
        } else {
          cell += line[i++];
        }
      }
      out.push(cell);
      if (line[i] === ',') i++;
    } else {
      const next = line.indexOf(',', i);
      if (next === -1) {
        out.push(line.slice(i));
        break;
      }
      out.push(line.slice(i, next));
      i = next + 1;
    }
  }
  return out;
}