/**
 * Pipe outside diameter and wall for a UXML component.
 *
 * The editor stores a component's size as `bore` (mm). Depending on where
 * the model came from, that is a nominal size (DN, as the editor's own route
 * tool writes it) or an outside diameter (as many PCF exports write it). An
 * explicit outside diameter or wall from the editor's physical fields always
 * wins; otherwise the size is looked up here and the basis is labelled.
 *
 * The table is ASME B36.10M carbon-steel pipe, NPS 1/2 to 24: outside
 * diameter and the wall of the common schedules, in mm. It is a labelled
 * default, LFEA_UXML_PIPE_SIZE_B36_10M, used only where the UXML gives no
 * outside diameter or wall of its own.
 */

export const UXML_PIPE_SIZE_LABELLED_DEFAULT = 'LFEA_UXML_PIPE_SIZE_B36_10M';
export const UXML_DEFAULT_SCHEDULE = 'STD';

// [DN, NPS, OD, { schedule: wall }]
const ROWS = [
  [15, '1/2', 21.3, { 10: 2.11, 40: 2.77, 80: 3.73 }],
  [20, '3/4', 26.7, { 10: 2.11, 40: 2.87, 80: 3.91 }],
  [25, '1', 33.4, { 10: 2.77, 40: 3.38, 80: 4.55 }],
  [32, '1-1/4', 42.2, { 10: 2.77, 40: 3.56, 80: 4.85 }],
  [40, '1-1/2', 48.3, { 10: 2.77, 40: 3.68, 80: 5.08 }],
  [50, '2', 60.3, { 10: 2.77, 40: 3.91, 80: 5.54 }],
  [65, '2-1/2', 73.0, { 10: 3.05, 40: 5.16, 80: 7.01 }],
  [80, '3', 88.9, { 10: 3.05, 40: 5.49, 80: 7.62 }],
  [100, '4', 114.3, { 10: 3.05, 40: 6.02, 80: 8.56 }],
  [125, '5', 141.3, { 10: 3.40, 40: 6.55, 80: 9.53 }],
  [150, '6', 168.3, { 10: 3.40, 40: 7.11, 80: 10.97 }],
  [200, '8', 219.1, { 10: 3.76, 20: 6.35, 40: 8.18, 80: 12.70 }],
  [250, '10', 273.0, { 10: 4.19, 20: 6.35, 40: 9.27, 80: 15.09, STD: 9.27, XS: 12.70 }],
  [300, '12', 323.8, { 10: 4.57, 20: 6.35, 40: 10.31, 80: 17.48, STD: 9.53, XS: 12.70 }],
  [350, '14', 355.6, { 10: 6.35, 20: 7.92, 40: 11.13, 80: 19.05, STD: 9.53, XS: 12.70 }],
  [400, '16', 406.4, { 10: 6.35, 20: 7.92, 40: 12.70, 80: 21.44, STD: 9.53, XS: 12.70 }],
  [450, '18', 457.0, { 10: 6.35, 20: 7.92, 40: 14.27, 80: 23.83, STD: 9.53, XS: 12.70 }],
  [500, '20', 508.0, { 10: 6.35, 20: 9.53, 40: 15.09, 80: 26.19, STD: 9.53, XS: 12.70 }],
  [600, '24', 610.0, { 10: 6.35, 20: 9.53, 40: 17.48, 80: 30.96, STD: 9.53, XS: 12.70 }],
].map(([dn, nps, od, walls]) => Object.freeze({
  dn, nps, od, walls: Object.freeze({ STD: walls[40], XS: walls[80], ...walls }),
}));

/** The OD tolerance for reading a bore as an outside diameter (mm). */
const OD_MATCH_MM = 1.0;

function positive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** 'SCH 40', 'S-40', '40', 'STD', 'XS', '40S' -> '40' / 'STD' / 'XS'; null if unreadable. */
export function normalizeSchedule(value) {
  const text = String(value ?? '').trim().toUpperCase().replace(/^(SCHEDULE|SCH\.?|S-)\s*/u, '').replace(/S$/u, '');
  if (!text) return null;
  if (['STD', 'STANDARD'].includes(text)) return 'STD';
  if (['XS', 'XH', 'EXTRA STRONG'].includes(text)) return 'XS';
  return /^\d+$/u.test(text) ? String(Number(text)) : null;
}

function rowForBore(bore) {
  const byDn = ROWS.find((row) => row.dn === bore);
  if (byDn) return { row: byDn, basis: `bore ${bore} read as DN ${byDn.dn} (NPS ${byDn.nps})` };
  const byOd = ROWS.find((row) => Math.abs(row.od - bore) <= OD_MATCH_MM);
  if (byOd) return { row: byOd, basis: `bore ${bore} read as the outside diameter of NPS ${byOd.nps}` };
  return null;
}

/**
 * Resolve { od, wall, basis[] } for one end of a component.
 * explicit: { odMm, wallThicknessMm } from the editor's physical fields.
 * bore: the UXML bore for that end. schedule: the SCHEDULE attribute.
 * Throws a plain Error with the reason when no wall can be found.
 */
export function resolveUxmlPipeSize({ explicitOd = null, explicitWall = null, bore = null, schedule = null, what }) {
  const basis = [];
  let od = positive(explicitOd);
  let row = null;
  if (od !== null) {
    basis.push(`outside diameter ${od} mm from the UXML`);
    row = ROWS.find((candidate) => Math.abs(candidate.od - od) <= OD_MATCH_MM) ?? null;
  } else {
    const size = positive(bore);
    if (size === null) throw new Error(`${what} has no bore or outside diameter.`);
    const match = rowForBore(size);
    if (match) {
      row = match.row;
      od = row.od;
      basis.push(`${match.basis}, outside diameter ${od} mm (${UXML_PIPE_SIZE_LABELLED_DEFAULT})`);
    } else {
      od = size;
      basis.push(`bore ${size} mm is not a standard size and is read as the outside diameter`);
    }
  }
  let wall = positive(explicitWall);
  if (wall !== null) {
    basis.push(`wall ${wall} mm from the UXML`);
  } else {
    if (!row) throw new Error(`${what}: outside diameter ${od} mm is not an NPS 1/2-24 size and the UXML gives no wall thickness.`);
    const named = normalizeSchedule(schedule);
    const scheduleId = named && row.walls[named] !== undefined ? named : UXML_DEFAULT_SCHEDULE;
    wall = row.walls[scheduleId];
    basis.push(named === scheduleId
      ? `wall ${wall} mm for schedule ${scheduleId} (${UXML_PIPE_SIZE_LABELLED_DEFAULT})`
      : `${schedule ? `schedule "${schedule}" not in the table; ` : 'no schedule; '}wall ${wall} mm for STD (${UXML_PIPE_SIZE_LABELLED_DEFAULT})`);
  }
  if (!(wall < od / 2)) throw new Error(`${what}: wall ${wall} mm is not less than half the outside diameter ${od} mm.`);
  return Object.freeze({ od, wall, basis: Object.freeze(basis) });
}
