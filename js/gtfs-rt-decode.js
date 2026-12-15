/**
 * Minimal GTFS-RT protobuf decoder (FeedMessage → Alert entities).
 * Covers fields used by Mecatran alerts: Entity, Alert, TranslatedString,
 * EntitySelector, TimeRange. No code generation — keeps the site bundler-free.
 */
(function initGtfsRtDecode(global) {
  /**
   * @param {Uint8Array} bytes
   * @param {number} offset
   * @returns {{ value: number, offset: number }}
   */
  function readVarint(bytes, offset) {
    let value = 0;
    let shift = 0;
    while (offset < bytes.length) {
      const b = bytes[offset++];
      value |= (b & 0x7f) << shift;
      if (b < 0x80) return { value, offset };
      shift += 7;
      if (shift > 35) throw new Error('varint trop long');
    }
    throw new Error('varint tronqué');
  }

  /**
   * @param {Uint8Array} bytes
   * @param {number} offset
   * @returns {{ value: number, offset: number }}
   */
  function readFixed32(bytes, offset) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4);
    return { value: view.getUint32(0, true), offset: offset + 4 };
  }

  /**
   * @param {Uint8Array} bytes
   * @param {number} offset
   * @returns {{ chunk: Uint8Array, offset: number }}
   */
  function readLengthDelimited(bytes, offset) {
    const { value: len, offset: afterLen } = readVarint(bytes, offset);
    const end = afterLen + len;
    if (end > bytes.length) throw new Error('chunk hors limites');
    return { chunk: bytes.subarray(afterLen, end), offset: end };
  }

  /**
   * @param {Uint8Array} chunk
   * @param {(field: number, wire: number, value: unknown) => void} onField
   */
  function walkMessage(chunk, onField) {
    let offset = 0;
    while (offset < chunk.length) {
      const { value: key, offset: afterKey } = readVarint(chunk, offset);
      offset = afterKey;
      const fieldNumber = key >>> 3;
      const wireType = key & 7;
      if (fieldNumber === 0) break;

      if (wireType === 0) {
        const { value, offset: next } = readVarint(chunk, offset);
        offset = next;
        onField(fieldNumber, wireType, value);
      } else if (wireType === 1) {
        offset += 8;
      } else if (wireType === 2) {
        const { chunk: sub, offset: next } = readLengthDelimited(chunk, offset);
        offset = next;
        onField(fieldNumber, wireType, sub);
      } else if (wireType === 5) {
        const { value, offset: next } = readFixed32(chunk, offset);
        offset = next;
        onField(fieldNumber, wireType, value);
      } else {
        break;
      }
    }
  }

  /**
   * @param {Uint8Array} chunk
   * @returns {string}
   */
  function decodeUtf8(chunk) {
    return new TextDecoder('utf-8', { fatal: false }).decode(chunk);
  }

  /**
   * @param {Uint8Array} chunk
   * @returns {string}
   */
  function decodeTranslatedString(chunk) {
    let text = '';
    walkMessage(chunk, (field, wire, value) => {
      if (field === 1 && wire === 2) {
        walkMessage(/** @type {Uint8Array} */ (value), (f2, w2, v2) => {
          if (f2 === 1 && w2 === 2) text = decodeUtf8(/** @type {Uint8Array} */ (v2));
        });
      }
    });
    return text;
  }

  /**
   * @param {Uint8Array} chunk
   * @returns {{ start?: number, end?: number }}
   */
  function decodeTimeRange(chunk) {
    /** @type {{ start?: number, end?: number }} */
    const range = {};
    walkMessage(chunk, (field, wire, value) => {
      if (wire !== 0) return;
      if (field === 1) range.start = /** @type {number} */ (value);
      if (field === 2) range.end = /** @type {number} */ (value);
    });
    return range;
  }

  /**
   * @param {Uint8Array} chunk
   * @returns {{ routeId?: string, stopId?: string }}
   */
  function decodeEntitySelector(chunk) {
    /** @type {{ routeId?: string, stopId?: string }} */
    const sel = {};
    walkMessage(chunk, (field, wire, value) => {
      if (wire !== 2) return;
      const s = decodeUtf8(/** @type {Uint8Array} */ (value));
      if (field === 2) sel.routeId = s;
      if (field === 5) sel.stopId = s;
    });
    return sel;
  }

  /**
   * @param {Uint8Array} chunk
   * @returns {import('./alerts.js').GtfsRtAlert|null}
   */
  function decodeAlert(chunk) {
    /** @type {import('./alerts.js').GtfsRtAlert} */
    const alert = {
      activePeriods: [],
      informedEntities: [],
    };

    walkMessage(chunk, (field, wire, value) => {
      if (field === 1 && wire === 2) {
        alert.activePeriods.push(decodeTimeRange(/** @type {Uint8Array} */ (value)));
      } else if (field === 5 && wire === 2) {
        alert.informedEntities.push(decodeEntitySelector(/** @type {Uint8Array} */ (value)));
      } else if (field === 6 && wire === 0) {
        alert.cause = /** @type {number} */ (value);
      } else if (field === 7 && wire === 0) {
        alert.effect = /** @type {number} */ (value);
      } else if (field === 10 && wire === 2) {
        alert.headerText = decodeTranslatedString(/** @type {Uint8Array} */ (value));
      } else if (field === 11 && wire === 2) {
        alert.descriptionText = decodeTranslatedString(/** @type {Uint8Array} */ (value));
      }
    });

    if (!alert.headerText && !alert.descriptionText) return null;
    return alert;
  }

  /**
   * @param {ArrayBuffer|Uint8Array} buffer
   * @returns {import('./alerts.js').GtfsRtAlert[]}
   */
  function decodeGtfsRtAlerts(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    /** @type {import('./alerts.js').GtfsRtAlert[]} */
    const alerts = [];

    walkMessage(bytes, (field, wire, value) => {
      if (field !== 2 || wire !== 2) return;
      const entityChunk = /** @type {Uint8Array} */ (value);
      let entityId = '';
      let alertChunk = null;

      walkMessage(entityChunk, (ef, ew, ev) => {
        if (ef === 1 && ew === 2) entityId = decodeUtf8(/** @type {Uint8Array} */ (ev));
        if (ef === 5 && ew === 2) alertChunk = /** @type {Uint8Array} */ (ev);
      });

      if (!alertChunk) return;
      const alert = decodeAlert(alertChunk);
      if (!alert) return;
      alert.id = entityId;
      alerts.push(alert);
    });

    return alerts;
  }

  global.GtfsRtDecode = { decodeGtfsRtAlerts };
})(typeof window !== 'undefined' ? window : globalThis);