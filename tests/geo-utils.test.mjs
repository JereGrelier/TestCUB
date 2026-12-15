import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  douglasPeuckerMeters,
  parseCsvLine,
  roundCoord,
} from '../scripts/geo-utils.mjs';

describe('parseCsvLine', () => {
  it('parses quoted commas', () => {
    assert.deepEqual(parseCsvLine('a,"b,c",d'), ['a', 'b,c', 'd']);
  });
});

describe('douglasPeuckerMeters', () => {
  it('collapses nearly colinear middle points', () => {
    const line = [
      [44.84, -0.58],
      [44.84001, -0.57999],
      [44.84002, -0.57998],
      [44.85, -0.57],
    ];
    const out = douglasPeuckerMeters(line, 8);
    assert.equal(out.length, 2);
    assert.deepEqual(out[0], line[0]);
    assert.deepEqual(out[out.length - 1], line[line.length - 1]);
  });

  it('keeps a pronounced bend', () => {
    const bend = [
      [44.84, -0.58],
      [44.845, -0.575],
      [44.84, -0.57],
    ];
    const out = douglasPeuckerMeters(bend, 8);
    assert.ok(out.length >= 3);
  });
});

describe('roundCoord', () => {
  it('rounds to five decimals', () => {
    assert.equal(roundCoord(44.123456789, 5), 44.12346);
  });
});