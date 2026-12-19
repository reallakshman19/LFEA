import { isCaesarUnsetSentinel } from '../core/geometry/adapters/caesar-unset-sentinel.js';
import { parseAccdbModelHealthSource } from '../core/linear-piping-analysis-consumer/accdb-source-binding.js';
import { parseLfeaAccdbThermalProfile } from './lfea-thermal-default.js';

/** Apply only explicit, source-bound missing input records. Never read result tables. */
export function readLfeaAccdbJobProfile(json, source) {
  const raw = JSON.parse(json);
  if (raw?.schema === 'lfea-accdb-thermal-profile/v1') {
    const thermalBasis = parseLfeaAccdbThermalProfile(json, source.sha256);
    return Object.freeze({ source, thermalBasis, label: thermalBasis.sourceId });
  }
  if (raw?.schema !== 'lfea-accdb-job-profile/v1' || !/^[a-f0-9]{64}$/u.test(source.sha256 ?? '')
    || raw.sourceSha256 !== source.sha256 || typeof raw.evidence !== 'string' || !raw.evidence.trim()) {
    throw new TypeError('Job profile must identify the open ACCDB by SHA-256 and state the input evidence.');
  }
  if (raw.includeRigidTeeLoad !== undefined && typeof raw.includeRigidTeeLoad !== 'boolean') {
    throw new TypeError('includeRigidTeeLoad must be an explicit true or false.');
  }
  const includeRigidTeeLoad = raw.includeRigidTeeLoad === true;
  const tables = { ...source.tables };
  const elements = tables.INPUT_BASIC_ELEMENT_DATA.rows;
  const entries = (name) => {
    const rows = raw[name];
    if (rows === undefined) return [];
    if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== 'object')) {
      throw new TypeError(name + ' must be an array of input records.');
    }
    return rows;
  };
  const replace = (table, rows) => {
    tables[table] = { ...tables[table], rows };
  };
  const requireOne = (rows, matches, label) => {
    const indexes = rows.flatMap((row, index) => matches(row) ? [index] : []);
    if (indexes.length !== 1) throw new TypeError(label + ' must match exactly one source record.');
    return indexes[0];
  };
  const positive = (value) => Number.isFinite(value) && value > 0;
  const missing = (value) => value == null || value === '' || value === 0 || isCaesarUnsetSentinel(value);
  const reducers = entries('reducers');
  if (reducers.length) {
    const rows = [...tables.INPUT_REDUCERS.rows];
    for (const { from, to, outletDiameter, outletWall, angle } of reducers) {
      const index = requireOne(elements, (r) => r.FROM_NODE === from && r.TO_NODE === to, 'Reducer span ' + from + '→' + to);
      const pointer = elements[index].REDUCER_PTR;
      if (!positive(pointer) || elements.filter((r) => r.REDUCER_PTR === pointer).length !== 1) {
        throw new TypeError('Reducer must have one independent source pointer.');
      }
      const j = requireOne(rows, (r) => r.RED_PTR === pointer, 'Reducer pointer ' + pointer);
      const old = rows[j];
      if (![old.DIAMETER2, old.THICKNESS2, old.ALPHA].every(missing)
        || ![outletDiameter, outletWall, angle].every(positive)
        || outletWall * 2 >= outletDiameter || angle >= 90) {
        throw new TypeError('Reducer companion cannot replace populated fields or inject invalid geometry.');
      }
      rows[j] = { ...old, DIAMETER2: outletDiameter, THICKNESS2: outletWall, ALPHA: angle };
    }
    replace('INPUT_REDUCERS', rows);
  }
  const hangers = entries('selectedHangers');
  if (hangers.length) {
    const rows = [...(tables.INPUT_HANGERS?.rows ?? [])];
    for (const { node, coldLoad, springRate, count } of hangers) {
      const j = requireOne(rows, (r) => r.NODE === node, 'Hanger node ' + node);
      const old = rows[j];
      if (!positive(coldLoad) || !positive(springRate) || !Number.isInteger(count) || count < 1
        || !missing(old.COLD_LOAD) || !missing(old.SPRING_RATE)) {
        throw new TypeError('Selected hanger requires a previously unresolved input, positive rate and load, and an explicit count.');
      }
      rows[j] = { ...old, COLD_LOAD: coldLoad, SPRING_RATE: springRate, NUM_HANGERS: count };
    }
    replace('INPUT_HANGERS', rows);
  }
  const zeros = entries('prescribedZeroD1');
  if (zeros.length) {
    const rows = [...(tables.INPUT_DISPLMNT?.rows ?? [])];
    for (const { node, pointer } of zeros) {
      if (!Number.isInteger(pointer) || pointer <= 0 || !Number.isInteger(node) || node <= 0) {
        throw new TypeError('Explicit zero D1 requires an exact source node and pointer.');
      }
      requireOne(elements, (r) => r.DISP_PTR === pointer && (r.FROM_NODE === node || r.TO_NODE === node),
        'Displacement pointer ' + pointer + ' at ' + node);
      const set = rows.filter((row) => row.DISP_PTR === pointer);
      const numbers = new Set(set.filter((row) => row.NODE_NUM === node).map((row) => row.DISP_NUM));
      const number = numbers.size === 0 && set.length === 0 ? 1 : [...numbers][0];
      if (numbers.size > 1 || !Number.isInteger(number) || number <= 0
        || set.some((row) => row.DISP_NUM === number && (row.NODE_NUM !== node || row.VECTOR_NUM === 1))) {
        throw new TypeError('The zero D1 companion cannot replace a populated vector or an ambiguous displacement set.');
      }
      rows.push({ DISP_PTR: pointer, DISP_NUM: number, NODE_NUM: node, VECTOR_NUM: 1, DX: 0, DY: 0, DZ: 0, RX: 0, RY: 0, RZ: 0 });
    }
    replace('INPUT_DISPLMNT', rows);
  }
  const thermalBasis = raw.thermal === undefined ? null : parseLfeaAccdbThermalProfile(JSON.stringify({
    ...raw.thermal, schema: 'lfea-accdb-thermal-profile/v1', sourceSha256: raw.sourceSha256,
  }), source.sha256);
  if (!thermalBasis && !reducers.length && !hangers.length && !zeros.length && !includeRigidTeeLoad) throw new TypeError('Job profile has no inputs.');
  const effective = reducers.length || hangers.length || zeros.length || includeRigidTeeLoad ? Object.freeze({
    ...source,
    tables: Object.freeze(tables),
    sourceBundle: parseAccdbModelHealthSource(tables, {
      source: 'accdb-' + source.fileName, fileName: source.fileName, includeRigidTeeLoad,
    }),
  }) : source;
  return Object.freeze({ source: effective, thermalBasis,
    label: raw.evidence.trim() + ' · ' + reducers.length + ' reducer(s), ' + hangers.length + ' selected hanger(s), '
      + zeros.length + ' explicit zero D1 set(s)' + (includeRigidTeeLoad ? ' · Include uniform loads on rigid tee offsets' : ''),
  });
}

