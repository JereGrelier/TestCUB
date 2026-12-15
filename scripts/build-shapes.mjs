#!/usr/bin/env node
/**
 * Download GTFS static zip, derive simplified route shapes, write data/shapes/.
 * Dev-only: npm run build:shapes
 */
import { createWriteStream, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { douglasPeuckerMeters, parseCsvLine, roundLatLngs } from './geo-utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'data', 'shapes');
const ZIP_PATH = path.join(ROOT, '.cache', 'bordeaux.gtfs.zip');

const API_KEY = process.env.TBM_GTFS_API_KEY || 'opendata-bordeaux-metropole-flux-gtfs-rt';
const FEED_KEY = process.env.TBM_FEED_KEY || 'bordeaux';
const GTFS_URL = `https://bdx.mecatran.com/utw/ws/gtfsfeed/static/${FEED_KEY}?apiKey=${API_KEY}`;

/** @type {number} simplification tolerance in metres */
const SIMPLIFY_TOLERANCE_M = Number(process.env.SHAPE_TOLERANCE_M) || 8;

const VARIANT_MIN_SHARE = 0.25;

async function downloadZip() {
  mkdirSync(path.dirname(ZIP_PATH), { recursive: true });
  const res = await fetch(GTFS_URL);
  if (!res.ok) throw new Error(`GTFS download failed: HTTP ${res.status}`);
  await pipeline(res.body, createWriteStream(ZIP_PATH));
}

function unzipLineStream(fileName) {
  const child = spawn('unzip', ['-p', ZIP_PATH, fileName], { stdio: ['ignore', 'pipe', 'inherit'] });
  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
  return { rl, done: new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`unzip exit ${code}`))));
  }) };
}

async function readFeedInfo() {
  const { rl, done } = unzipLineStream('feed_info.txt');
  let header = null;
  let row = null;
  for await (const line of rl) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    if (!header) {
      header = cols;
      continue;
    }
    row = Object.fromEntries(header.map((h, i) => [h, cols[i] ?? '']));
    break;
  }
  await done;
  return row;
}

/** @returns {Map<string, { shortName: string, color: string, longName: string }>} */
async function readRoutes() {
  const routes = new Map();
  const { rl, done } = unzipLineStream('routes.txt');
  let header = null;
  for await (const line of rl) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    if (!header) {
      header = cols;
      continue;
    }
    const row = Object.fromEntries(header.map((h, i) => [h, cols[i] ?? '']));
    routes.set(row.route_id, {
      shortName: row.route_short_name || row.route_id,
      color: row.route_color || '',
      longName: row.route_long_name || '',
    });
  }
  await done;
  return routes;
}

/**
 * Count trips per route_id, direction_id, shape_id.
 * @returns {Map<string, Map<number, Map<string, number>>>}
 */
async function countTripShapes() {
  const counts = new Map();
  const { rl, done } = unzipLineStream('trips.txt');
  let header = null;
  let idxRoute = 0;
  let idxDir = 0;
  let idxShape = 0;
  for await (const line of rl) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    if (!header) {
      header = cols;
      idxRoute = header.indexOf('route_id');
      idxDir = header.indexOf('direction_id');
      idxShape = header.indexOf('shape_id');
      continue;
    }
    const routeId = cols[idxRoute];
    const directionId = Number(cols[idxDir] || 0);
    const shapeId = cols[idxShape];
    if (!routeId || !shapeId) continue;
    let byDir = counts.get(routeId);
    if (!byDir) {
      byDir = new Map();
      counts.set(routeId, byDir);
    }
    let byShape = byDir.get(directionId);
    if (!byShape) {
      byShape = new Map();
      byDir.set(directionId, byShape);
    }
    byShape.set(shapeId, (byShape.get(shapeId) || 0) + 1);
  }
  await done;
  return counts;
}

/** @param {Map<string, number>} shapeCounts */
function pickShapes(shapeCounts) {
  const sorted = [...shapeCounts.entries()].sort((a, b) => b[1] - a[1]);
  if (sorted.length === 0) return [];
  const primary = sorted[0];
  const picked = [primary[0]];
  const threshold = primary[1] * VARIANT_MIN_SHARE;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i][1] >= threshold) picked.push(sorted[i][0]);
    else break;
  }
  return picked;
}

/**
 * @param {Set<string>} neededShapeIds
 * @returns {Promise<Map<string, [number, number][]>>}
 */
async function loadShapes(neededShapeIds) {
  /** @type {Map<string, { lat: number, lng: number, seq: number }[]>} */
  const raw = new Map();
  const { rl, done } = unzipLineStream('shapes.txt');
  let header = null;
  let idxId = 0;
  let idxLat = 0;
  let idxLon = 0;
  let idxSeq = 0;
  for await (const line of rl) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    if (!header) {
      header = cols;
      idxId = header.indexOf('shape_id');
      idxLat = header.indexOf('shape_pt_lat');
      idxLon = header.indexOf('shape_pt_lon');
      idxSeq = header.indexOf('shape_pt_sequence');
      continue;
    }
    const shapeId = cols[idxId];
    if (!neededShapeIds.has(shapeId)) continue;
    const lat = Number(cols[idxLat]);
    const lng = Number(cols[idxLon]);
    const seq = Number(cols[idxSeq]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    let list = raw.get(shapeId);
    if (!list) {
      list = [];
      raw.set(shapeId, list);
    }
    list.push({ lat, lng, seq });
  }
  await done;

  const out = new Map();
  for (const [shapeId, list] of raw) {
    list.sort((a, b) => a.seq - b.seq);
    out.set(
      shapeId,
      list.map((p) => [p.lat, p.lng]),
    );
  }
  return out;
}

function lineStringFeature(latlngs, props) {
  const simplified = roundLatLngs(douglasPeuckerMeters(latlngs, SIMPLIFY_TOLERANCE_M));
  return {
    type: 'Feature',
    properties: props,
    geometry: {
      type: 'LineString',
      coordinates: simplified.map(([lat, lng]) => [lng, lat]),
    },
  };
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}

async function main() {
  console.log('Downloading GTFS static zip…');
  await downloadZip();

  const feedInfo = await readFeedInfo();
  const routesMeta = await readRoutes();
  const tripCounts = await countTripShapes();

  /** @type {Map<string, { directionId: number, shapeId: string }[]>} */
  const routeShapePlan = new Map();
  const neededShapes = new Set();

  for (const [routeId, byDir] of tripCounts) {
    const plan = [];
    for (const [directionId, shapeCounts] of byDir) {
      for (const shapeId of pickShapes(shapeCounts)) {
        plan.push({ directionId, shapeId });
        neededShapes.add(shapeId);
      }
    }
    if (plan.length) routeShapePlan.set(routeId, plan);
  }

  console.log(`Loading ${neededShapes.size} distinct shapes from shapes.txt…`);
  const shapePoints = await loadShapes(neededShapes);

  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });

  /** @type {Record<string, string>} */
  const indexRoutes = {};
  let totalBytes = 0;

  for (const [routeId, plan] of routeShapePlan) {
    const meta = routesMeta.get(routeId) || {
      shortName: routeId,
      color: '',
      longName: '',
    };
    const features = [];
    for (const { directionId, shapeId } of plan) {
      const pts = shapePoints.get(shapeId);
      if (!pts || pts.length < 2) continue;
      features.push(
        lineStringFeature(pts, {
          directionId,
          shapeId,
          routeId,
        }),
      );
    }
    if (features.length === 0) continue;

    const collection = {
      type: 'FeatureCollection',
      properties: {
        routeId,
        shortName: meta.shortName,
        color: meta.color,
        longName: meta.longName,
      },
      features,
    };
    const fileName = `${routeId}.geojson`;
    const filePath = path.join(OUT_DIR, fileName);
    const body = JSON.stringify(collection);
    writeFileSync(filePath, body);
    totalBytes += Buffer.byteLength(body);
    indexRoutes[routeId] = fileName;
  }

  const generatedAt = new Date().toISOString();
  const meta = {
    generatedAt,
    simplifyToleranceM: SIMPLIFY_TOLERANCE_M,
    feedStartDate: feedInfo?.feed_start_date ?? null,
    feedEndDate: feedInfo?.feed_end_date ?? null,
    feedVersion: feedInfo?.feed_version ?? null,
    gtfsSource: GTFS_URL.replace(API_KEY, '<apiKey>'),
    routeIdMapping: 'mecatran_api_route_id matches GTFS route_id (verified 1:1, 202 routes)',
    routeCount: Object.keys(indexRoutes).length,
  };

  const indexBody = JSON.stringify({ version: 1, meta, routes: indexRoutes }, null, 0);
  writeFileSync(path.join(OUT_DIR, 'index.json'), indexBody);
  totalBytes += Buffer.byteLength(indexBody);

  writeFileSync(path.join(OUT_DIR, 'meta.json'), JSON.stringify(meta, null, 2));
  totalBytes += Buffer.byteLength(readFileSync(path.join(OUT_DIR, 'meta.json')));

  console.log(`Wrote ${Object.keys(indexRoutes).length} route shape files to data/shapes/`);
  console.log(`Total GeoJSON size: ${formatBytes(totalBytes)} (tolerance ${SIMPLIFY_TOLERANCE_M} m)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});