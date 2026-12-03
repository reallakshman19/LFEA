import {
  CANONICAL_RESTRAINT_TYPE_CODES,
  DEFAULT_RESTRAINT_TYPE_CODE_MAP,
  restraintTypeCodeLabel,
} from './inputxml-restraint-type-mutation.js';

export const ACCDB_RESTRAINT_TYPE_CORRESPONDENCE_SCHEMA = 'accdb-restraint-type-correspondence/v2';
export const ACCDB_RESTRAINT_TYPE_CORRESPONDENCE_AUTHORITY =
  'CAESAR_ACCDB_RESTRAINT_TYPES_TABLE_V11_V14';

/**
 * CAESAR's ACCDB restraint numbering is NOT the InputXML restraint numbering.
 *
 * INPUT_RESTRAINTS.RES_TYPEID and InputXML's <RESTRAINT TYPE> are different
 * enumerations of the same physical restraint set, and they disagree in a way
 * that silently swaps real restraint kinds: ACCDB 8 is GUI and ACCDB 9 is LIM,
 * while InputXML's corrected codes are the other way round (8 = LIM, 9 = GUI);
 * ACCDB 2/3/4 are X/Y/Z, InputXML's 2/3/5. Reading ACCDB codes through the
 * InputXML map would turn guides into limit stops and Z supports into
 * something else without a single diagnostic firing.
 *
 * So the ACCDB code is never read as a number. It is read as the label
 * CAESAR's own RESTRAINT_TYPES table gives it, and the label is resolved
 * through the pipeline's canonical label table -- the same table every
 * InputXML text alias goes through.
 *
 * The table below is CAESAR's RESTRAINT_TYPES lookup table, as written into
 * every model database. It was read, row for row, from two exports made
 * years apart and identical across all 62 rows:
 *
 *   - BM4_L.ACCDB, CAESAR II 14.00 (in this repository; the check
 *     scripts/lfea-accdb-generality-check.mjs re-reads it on every run);
 *   - BM_CII.ACCDB, CAESAR II 11.00 (an external benchmark).
 *
 * It is hard-coded rather than read per file because the adapter's input is
 * the fixed eleven-table model contract (accdb-to-canonical-geometry.js),
 * which is also the model's identity.
 *
 * The earlier paired-export evidence still holds and still agrees: BM4_L's
 * 46 restraints pair 1:1 with InputXML_BM4.xml, and CAESAR's own output
 * prints ANC, Y ("Rigid Y"), GUI, LIM and +Y for codes 1, 3, 8, 9 and 14.
 */
const ACCDB_RESTRAINT_TYPE_LABELS = Object.freeze([
  'ANC', 'X', 'Y', 'Z', 'RX', 'RY', 'RZ', 'GUI', 'LIM', 'XSNB', 'YSNB', 'ZSNB',
  '+X', '+Y', '+Z', '-X', '-Y', '-Z', '+RX', '+RY', '+RZ', '-RX', '-RY', '-RZ',
  '+LIM', '-LIM', 'XROD', 'YROD', 'ZROD', '+XROD', '+YROD', '+ZROD', '-XROD', '-YROD', '-ZROD',
  'X2', 'Y2', 'Z2', 'RX2', 'RY2', 'RZ2', '+X2', '+Y2', '+Z2', '-X2', '-Y2', '-Z2',
  '+RX2', '+RY2', '+RZ2', '-RX2', '-RY2', '-RZ2', 'XSPR', 'YSPR', 'ZSPR',
  '+XSNB', '+YSNB', '+ZSNB', '-XSNB', '-YSNB', '-ZSNB',
]);

/**
 * The restraint kinds the production solve compiles: an anchor, the three
 * two-way translations, guide and limit stop (exactly, on any axis-aligned
 * direction), and the six one-way translations (as a disclosed linearised
 * approximation). This is the set the restraint classifier accepts
 * (inputxml-feature-inventory-restraints.js: anchor code 0,
 * EXACT_BIDIRECTIONAL_CODES and GENERIC_LINEARIZED_UNILATERAL_CODES), and the
 * generality check holds the two together.
 *
 * Every other label in the table is a real, known CAESAR restraint -- a
 * snubber, a rotation stop, a rod, a bilinear "2" support, a spring -- that
 * this tool does not model. Those resolve to their label for the message,
 * but never to a type code: a support modelled as some other kind changes
 * the load path and every reaction downstream of it.
 */
const COMPILED_LABELS = Object.freeze(new Set([
  'ANC', 'X', 'Y', 'Z', 'GUI', 'LIM', '+X', '+Y', '+Z', '-X', '-Y', '-Z',
]));

const CORRESPONDENCE = Object.freeze(Object.fromEntries(
  ACCDB_RESTRAINT_TYPE_LABELS
    .map((label, index) => [String(index + 1), label])
    .filter(([, label]) => COMPILED_LABELS.has(label))
    .map(([code, label]) => [code, Object.freeze({
      label,
      correctedTypeCode: String(CANONICAL_RESTRAINT_TYPE_CODES[label]),
    })]),
));

export const ACCDB_RESTRAINT_TYPE_CORRESPONDENCE_PROFILE = Object.freeze({
  schema: ACCDB_RESTRAINT_TYPE_CORRESPONDENCE_SCHEMA,
  authority: ACCDB_RESTRAINT_TYPE_CORRESPONDENCE_AUTHORITY,
  evidence: Object.freeze([
    'BM4_L.ACCDB (CAESAR II 14.00) RESTRAINT_TYPES: 62 rows, 1 ANC ... 62 -ZSNB.',
    'BM_CII.ACCDB (CAESAR II 11.00) RESTRAINT_TYPES: the same 62 rows, identical.',
    'BM4_L.ACCDB INPUT_RESTRAINTS (46 rows) paired 1:1 with InputXML_BM4.xml <RESTRAINT> on (node, cosines); CAESAR prints ANC, Rigid Y, GUI, LIM, +Y for codes 1, 3, 8, 9, 14.',
  ]),
  labels: ACCDB_RESTRAINT_TYPE_LABELS,
  rows: CORRESPONDENCE,
});

/** CAESAR's own label for an ACCDB RES_TYPEID, or null outside its table. */
export function accdbRestraintTypeSourceLabel(resTypeId) {
  const code = integerCode(resTypeId);
  if (code === null || code < 1 || code > ACCDB_RESTRAINT_TYPE_LABELS.length) return null;
  return ACCDB_RESTRAINT_TYPE_LABELS[code - 1];
}

/**
 * Resolve one ACCDB RES_TYPEID to the corrected restraint type code the rest
 * of the pipeline already speaks, or null when it is outside CAESAR's table
 * or is a restraint kind the solve does not compile. The caller tells those
 * two apart with accdbRestraintTypeSourceLabel, and fails closed on both.
 */
export function accdbRestraintTypeCorrespondence(resTypeId) {
  const code = integerCode(resTypeId);
  if (code === null) return null;
  const key = String(code);
  const row = CORRESPONDENCE[key];
  if (!row) return null;
  const conditioningClass = DEFAULT_RESTRAINT_TYPE_CODE_MAP[row.correctedTypeCode] ?? null;
  return Object.freeze({
    sourceTypeCode: key,
    typeCode: row.correctedTypeCode,
    typeLabel: row.label,
    // Cross-check: the corrected code must resolve, through the pipeline's own
    // canonical label table, back to the label CAESAR's table gives. If those
    // two ever disagree the row is wrong, and saying so beats modelling the
    // wrong restraint.
    canonicalLabel: restraintTypeCodeLabel(row.correctedTypeCode),
    conditioningClass,
  });
}

export const ACCDB_RESTRAINT_TYPE_CODES_WITH_EVIDENCE = Object.freeze(Object.keys(CORRESPONDENCE));

function integerCode(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.round(number);
}
