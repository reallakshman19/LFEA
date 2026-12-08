/**
 * What a CAESAR II model declares that this tool does not read, said out loud.
 *
 * The ACCDB adapter turns pipe, bends, rigids, reducers, tees, restraints and
 * weight, T1 and P1 into a model. A CAESAR model can carry more than that, and before
 * this module the rest vanished without a word: a hanger, a specified
 * displacement or a uniform load simply was not there, and the run looked
 * complete. Every such feature now raises one finding per kind, naming the
 * elements it sits on, so the gap is visible on the Source tab and in the
 * pre-flight count.
 *
 * Most are disclosed omissions ('warn'): the run goes ahead without them,
 * labelled ACCDB_UNREAD_FEATURE_OMITTED_V1 and NOT ENGINEER-REVIEWED, and the
 * message says what that does to the results. Those that change the results
 * of the cases that are run (hangers, displacements, uniform loads, nozzle
 * flexibility) are CONDITIONAL: accepted like any other simplification before
 * the run. Those that only mark the edge of what is run (wind, flange checks,
 * conditions beyond what is run: T4-T9, P2-P9) are ADVISORY.
 * Two stop the model instead ('error'), because no run without them describes
 * the same piping system:
 *
 *   - an expansion joint, which the adapter would build as a length of solid
 *     pipe, orders of magnitude stiffer than the bellows;
 *   - a vertical axis other than +Y, since gravity here always acts along -Y.
 *
 * Only tables already in the eleven-table model contract are read: the
 * pointer columns and the T/P fields of INPUT_BASIC_ELEMENT_DATA, and the
 * feature counts and vertical axis of INPUT_CONTROL. The optional tables
 * (INPUT_UNIFORM, INPUT_DISPLMNT, INPUT_HANGERS) are consulted only to drop a
 * finding for what the run does apply, and to name what a read hanger declares
 * that is not used.
 */
export const ACCDB_UNREAD_FEATURE_LABELLED_DEFAULT = 'ACCDB_UNREAD_FEATURE_OMITTED_V1';
const NOT_REVIEWED = 'NOT ENGINEER-REVIEWED (feature declared in the CAESAR model, not modelled here)';

const SENTINEL = -1.01010000705719;
const SENTINEL_TOLERANCE = 0.001;

const POINTER_FEATURES = Object.freeze([
  Object.freeze({
    pointer: 'HGR_PTR', count: 'NOHGRS', severity: 'warn', disposition: 'CONDITIONAL', code: 'ACCDB_HANGER_NOT_MODELED', noun: 'spring hanger',
    effect: 'The pipe is left unsupported at each hanger, so weight and operating results near them read as if the hanger were removed.',
  }),
  Object.freeze({
    pointer: 'EXPJ_PTR', count: 'NUMEXPJNT', severity: 'error', code: 'ACCDB_EXPANSION_JOINT_NOT_SUPPORTED', noun: 'expansion joint',
    effect: 'It would be built as solid pipe, far stiffer than the bellows, which changes every thermal result. The model stops here.',
  }),
  Object.freeze({
    pointer: 'DISP_PTR', count: 'NUMDISP', severity: 'warn', disposition: 'CONDITIONAL', code: 'ACCDB_DISPLACEMENT_NOT_APPLIED', noun: 'specified displacement',
    effect: 'Neither the movement nor the hold it implies is applied: those nodes are free in the directions CAESAR fixed or moved.',
  }),
  Object.freeze({
    pointer: 'ULOAD_PTR', count: 'NUMUNFLOAD', severity: 'warn', disposition: 'CONDITIONAL', code: 'ACCDB_UNIFORM_LOAD_NOT_APPLIED', noun: 'uniform load',
    effect: 'Only pipe, insulation and contents weight act on these elements; the extra distributed load is not applied.',
  }),
  Object.freeze({
    pointer: 'WLOAD_PTR', count: 'NUMWIND', severity: 'warn', disposition: 'ADVISORY', code: 'ACCDB_WIND_LOAD_NOT_APPLIED', noun: 'wind load',
    effect: 'No wind case is run here.',
  }),
  Object.freeze({
    pointer: 'NOZ_PTR', count: 'NUMNOZ', severity: 'warn', disposition: 'CONDITIONAL', code: 'ACCDB_NOZZLE_FLEXIBILITY_NOT_MODELED', noun: 'nozzle flexibility',
    effect: 'The nozzle connection is as stiff as whatever restraint the node carries, so nozzle loads read high and movements low.',
  }),
  Object.freeze({
    pointer: 'FLANGE_PTR', count: 'NUMFLANGE', severity: 'warn', disposition: 'ADVISORY', code: 'ACCDB_FLANGE_CHECK_NOT_PERFORMED', noun: 'flange check',
    effect: 'The flanges are modelled as the pipe or rigid they sit on; no flange leakage or stress check is made.',
  }),
]);

/**
 * Operating conditions the run never loads. Cases use weight, T1, T2 and T3
 * each with P1 (inputxml-linear-other-temperature-cases.js, as CAESAR's
 * W+T2+P1 and W+T3+P1), and the hydrotest pressure in WW+HP
 * (inputxml-linear-hydrotest-case.js). T4-T9 and P2-P9 are not read.
 */
const EXTRA_CONDITION_FIELDS = Object.freeze([
  ...[4, 5, 6, 7, 8, 9].map((n) => `TEMP_EXP_C${n}`),
  ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `PRESSURE${n}`),
]);

/** Append one diagnostic per unread feature kind to `diagnostics`. */
export function diagnoseAccdbUnreadFeatures(tables, diagnostics) {
  const elementRows = tables?.INPUT_BASIC_ELEMENT_DATA?.rows ?? [];
  const control = tables?.INPUT_CONTROL?.rows?.[0] ?? null;
  for (const feature of POINTER_FEATURES) {
    // Uniform loads in g are read (uniform-load cases, inputxml-linear-uniform-load-cases.js);
    // only those the run cannot apply stay on this list.
    if (feature.pointer === 'ULOAD_PTR' && uniformLoadsAllRead(tables, elementRows)) continue;
    // Specified displacements are read when every set is in INPUT_DISPLMNT
    // (accdb-source-child-features.js): D1-D3 move with T1-T3.
    if (feature.pointer === 'DISP_PTR' && displacementsAllRead(tables, elementRows)) continue;
    // Hangers are read when every set is in INPUT_HANGERS (accdb-source-child-features.js).
    if (feature.pointer === 'HGR_PTR' && setsAllRead(tables?.INPUT_HANGERS, 'HANGER_PTR', elementRows, 'HGR_PTR')) continue;
    const elementIds = elementRows
      .filter((row) => positive(row[feature.pointer]))
      .map((row) => String(row.ELEMENTID));
    const declaredCount = control ? numberOrNull(control[feature.count]) : null;
    if (elementIds.length === 0 && !(declaredCount > 0)) continue;
    const count = Math.max(elementIds.length, declaredCount ?? 0);
    push(diagnostics, feature.severity, feature.disposition, feature.code,
      `The model declares ${count} ${feature.noun}(s)${elementIds.length > 0 ? ` on element(s) ${listed(elementIds)}` : ''}. ${feature.effect}`,
      { sourceElementIds: elementIds, declaredCount, controlField: feature.count, pointerField: feature.pointer });
  }
  diagnoseUnrunDisplacementVectors(tables, elementRows, diagnostics);
  diagnoseHangerDataNotRead(tables, elementRows, diagnostics);
  diagnoseExtraConditions(elementRows, diagnostics);
  diagnoseVerticalAxis(control, diagnostics);
  return diagnostics;
}

/**
 * True where every uniform-load set an element points to is in INPUT_UNIFORM
 * and every vector it defines is in g (UTYPE 1), the kind the run applies.
 * A missing table, a missing set or a vector in force per length keeps the
 * not-applied finding.
 */
function uniformLoadsAllRead(tables, elementRows) {
  const pointers = [...new Set(elementRows.filter((row) => positive(row.ULOAD_PTR)).map((row) => Number(row.ULOAD_PTR)))];
  if (pointers.length === 0) return false;
  const rows = tables?.INPUT_UNIFORM?.rows ?? [];
  return pointers.every((pointer) => {
    const set = rows.filter((row) => Number(row.UNIF_PTR) === pointer);
    const defined = set.filter((row) => ['UX', 'UY', 'UZ'].some((name) => nonzero(row[name])));
    return set.length > 0 && defined.every((row) => Number(row.UTYPE) === 1);
  });
}

/** True where every displacement set an element points to is in INPUT_DISPLMNT. */
function displacementsAllRead(tables, elementRows) {
  return setsAllRead(tables?.INPUT_DISPLMNT, 'DISP_PTR', elementRows, 'DISP_PTR');
}

/** True where every set an element's `elementPointer` names has a row in `table` (by `tablePointer`). */
function setsAllRead(table, tablePointer, elementRows, elementPointer) {
  const pointers = [...new Set(elementRows.filter((row) => positive(row[elementPointer])).map((row) => Number(row[elementPointer])))];
  if (pointers.length === 0) return false;
  const rows = table?.rows ?? [];
  return pointers.every((pointer) => rows.some((row) => Number(row[tablePointer]) === pointer));
}

/**
 * A read hanger is designed by the two-pass default (lfea-hanger-design.js),
 * as CAESAR would size it, and acts on its own node towards ground. What a
 * hanger record declares beyond that -- a constant-effort load, a cold or hot
 * load, a connected node -- is not used, and is named here.
 */
const HANGER_FIELDS_NOT_READ = Object.freeze(['CONST_EFF_LOAD', 'COLD_LOAD', 'HOT_LOAD', 'CNODE']);
function diagnoseHangerDataNotRead(tables, elementRows, diagnostics) {
  if (!setsAllRead(tables?.INPUT_HANGERS, 'HANGER_PTR', elementRows, 'HGR_PTR')) return;
  const pointers = new Set(elementRows.filter((row) => positive(row.HGR_PTR)).map((row) => Number(row.HGR_PTR)));
  const hangers = (tables.INPUT_HANGERS.rows ?? [])
    .filter((row) => pointers.has(Number(row.HANGER_PTR)))
    .map((row) => ({ nodeId: String(numberOrNull(row.NODE)), fields: HANGER_FIELDS_NOT_READ.filter((name) => positive(row[name])) }))
    .filter((row) => row.fields.length > 0);
  if (hangers.length === 0) return;
  const fields = HANGER_FIELDS_NOT_READ.filter((name) => hangers.some((row) => row.fields.includes(name)));
  push(diagnostics, 'warn', 'CONDITIONAL', 'ACCDB_HANGER_DECLARED_DATA_NOT_READ',
    `${hangers.length} hanger(s), at node(s) ${listed(hangers.map((row) => row.nodeId))}, declare ${fields.join(', ')}. These are not used: each hanger is designed here from a restrained-weight pass, as CAESAR would size it, and acts on its own node towards ground.`,
    { hangers, fields });
}

/**
 * D4-D9 pair with T4-T9, which no case runs: a non-zero value there is named
 * (the DOF is still held at zero, as in every case without its own vector).
 */
function diagnoseUnrunDisplacementVectors(tables, elementRows, diagnostics) {
  if (!displacementsAllRead(tables, elementRows)) return;
  const rows = (tables.INPUT_DISPLMNT.rows ?? []).filter((row) => Number(row.VECTOR_NUM) > 3
    && ['DX', 'DY', 'DZ', 'RX', 'RY', 'RZ'].some((name) => nonzero(row[name])));
  if (rows.length === 0) return;
  const vectors = [...new Set(rows.map((row) => Number(row.VECTOR_NUM)))].sort((a, b) => a - b);
  const nodes = [...new Set(rows.map((row) => String(numberOrNull(row.NODE_NUM))))];
  push(diagnostics, 'warn', 'ADVISORY', 'ACCDB_DISPLACEMENT_VECTORS_NOT_RUN',
    `The model gives displacement vector(s) ${vectors.map((n) => `D${n}`).join(', ')} at node(s) ${listed(nodes)}. They pair with T4-T9, which no case here runs; D1-D3 are applied with T1-T3.`,
    { vectors, nodeIds: nodes });
}

function diagnoseExtraConditions(elementRows, diagnostics) {
  const fields = [];
  for (const field of EXTRA_CONDITION_FIELDS) {
    const rows = elementRows.filter((row) => nonzero(row[field]));
    if (rows.length === 0) continue;
    fields.push({
      field,
      elementCount: rows.length,
      values: [...new Set(rows.map((row) => Number(row[field])))].sort((a, b) => a - b).slice(0, 6),
    });
  }
  if (fields.length === 0) return;
  const names = fields.map((entry) => `${shortName(entry.field)} (${entry.values.join(', ')})`);
  push(diagnostics, 'warn', 'ADVISORY', 'ACCDB_EXTRA_OPERATING_CONDITIONS_NOT_ANALYSED',
    `The model declares ${names.join('; ')}, in the file's own units. This tool runs weight, T1, T2 and T3 each with P1, and the hydrotest, so no case uses these conditions.`,
    { fields });
}

function diagnoseVerticalAxis(control, diagnostics) {
  if (!control) return;
  const axis = ['VERT_I', 'VERT_J', 'VERT_K'].map((name) => numberOrNull(control[name]));
  if (axis.every((value) => value === null)) return;
  const [i, j, k] = axis.map((value) => value ?? 0);
  if (i === 0 && j === 1 && k === 0) return;
  push(diagnostics, 'error', null, 'ACCDB_VERTICAL_AXIS_NOT_SUPPORTED',
    `The model's vertical axis is (${i}, ${j}, ${k}); this tool applies gravity along -Y only, so it would load the pipe sideways. The model stops here. Re-export with Y vertical.`,
    { verticalAxis: { i, j, k } });
}

function push(diagnostics, severity, disposition, code, message, data) {
  diagnostics.push({
    severity,
    // Stated, because pre-flight reads an adapter 'warn' with no disposition
    // as PASS -- which would put these back out of sight.
    ...(disposition ? { disposition } : {}),
    code,
    message,
    data: {
      ...data,
      ...(severity === 'warn' ? { labelledDefault: ACCDB_UNREAD_FEATURE_LABELLED_DEFAULT, review: NOT_REVIEWED } : {}),
    },
  });
}

function shortName(field) {
  if (field.startsWith('TEMP_EXP_C')) return `T${field.slice('TEMP_EXP_C'.length)}`;
  return `P${field.slice('PRESSURE'.length)}`;
}

function listed(ids) {
  return ids.length <= 8 ? ids.join(', ') : `${ids.slice(0, 8).join(', ')} and ${ids.length - 8} more`;
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number - SENTINEL) < SENTINEL_TOLERANCE) return null;
  return number;
}

function positive(value) {
  const number = numberOrNull(value);
  return number !== null && number > 0;
}

function nonzero(value) {
  const number = numberOrNull(value);
  return number !== null && number !== 0;
}
