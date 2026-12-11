/**
 * Reads a UXML topology file, as the GLB-PCF 2.5 editor exports it
 * (formats/uxml in that repository: `<UXML schemaVersion="uxml-topology-v1">`
 * with one `<Item data="JSON"/>` per component, anchor, port and so on).
 *
 * Only what geometry import needs is kept: each component's type, sizes and
 * attributes, and its anchor points by role (EP1, EP2, CP, BP, SUPPORT_POINT).
 * Everything else in the file (ports, segments, ray evidence, the loss
 * contract) is derived by the editor from the same components and is not
 * read.
 *
 * Coordinates are converted to millimetres here. A file whose coordinate unit
 * is not one this reader knows stops with the reason: guessing a length unit
 * would scale every result.
 */

export const UXML_TOPOLOGY_SCHEMA_PREFIX = 'uxml-topology-';

const COORDINATE_UNIT_TO_MM = Object.freeze({ MM: 1, CM: 10, M: 1000, IN: 25.4, INCH: 25.4, FT: 304.8 });

export class UxmlImportError extends Error {
  constructor(code, message, data = {}) {
    super(message);
    this.name = 'UxmlImportError';
    this.code = code;
    this.data = data;
  }
}

export function isUxmlFileName(fileName) {
  return /\.uxml$/iu.test(String(fileName ?? '').trim());
}

/** True when the text looks like a UXML document (used for files not named .uxml). */
export function looksLikeUxml(text) {
  return /^\s*(<\?xml[^>]*\?>\s*)?<UXML[\s>]/u.test(String(text ?? ''));
}

function unescapeXml(value) {
  return String(value)
    .replace(/&#x([0-9a-f]+);/giu, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, dec) => String.fromCodePoint(Number(dec)))
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

function rootAttributes(text) {
  const root = /<UXML\b([^>]*)>/u.exec(text);
  if (!root) throw new UxmlImportError('UXML_ROOT_MISSING', 'This file has no <UXML> root element.');
  const attributes = {};
  for (const match of root[1].matchAll(/([A-Za-z_][\w:.-]*)="([^"]*)"/gu)) attributes[match[1]] = unescapeXml(match[2]);
  return attributes;
}

function jsonAttribute(text, tag) {
  const match = new RegExp(`<${tag}\\b[^>]*\\bdata="([^"]*)"`, 'u').exec(text);
  if (!match) return null;
  try {
    return JSON.parse(unescapeXml(match[1]));
  } catch {
    throw new UxmlImportError('UXML_SECTION_INVALID', `The UXML <${tag}> data is not valid JSON.`);
  }
}

function sectionItems(text, tag) {
  const section = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'u').exec(text);
  if (!section) return [];
  return [...section[1].matchAll(/<Item\b[^>]*\bdata="([^"]*)"\s*\/>/gu)].map((match, index) => {
    try {
      return JSON.parse(unescapeXml(match[1]));
    } catch {
      throw new UxmlImportError('UXML_ITEM_INVALID', `UXML ${tag} item ${index + 1} is not valid JSON.`);
    }
  });
}

function finiteOrNull(value) {
  const number = Number(value);
  return value === null || value === undefined || value === '' || !Number.isFinite(number) ? null : number;
}

function scaledPoint(point, factor) {
  if (!point || typeof point !== 'object') return null;
  const [x, y, z] = ['x', 'y', 'z'].map((axis) => finiteOrNull(point[axis]));
  if (x === null || y === null || z === null) return null;
  return Object.freeze({ x: x * factor, y: y * factor, z: z * factor });
}

/**
 * Parse UXML text into { schemaVersion, profile, units, components }.
 * Each component: { id, type, name, bore, branchBore, outletBore,
 * attributes, geometry, points: { EP1, EP2, CP, BP, SUPPORT_POINT, POS } }.
 */
export function readUxmlDocument(text) {
  const source = String(text ?? '');
  const root = rootAttributes(source);
  const schemaVersion = root.schemaVersion ?? '';
  if (!schemaVersion.startsWith(UXML_TOPOLOGY_SCHEMA_PREFIX)) {
    throw new UxmlImportError(
      'UXML_SCHEMA_UNSUPPORTED',
      `UXML schemaVersion "${schemaVersion || '(none)'}" is not a topology UXML (${UXML_TOPOLOGY_SCHEMA_PREFIX}v1) this import reads.`,
    );
  }
  const units = jsonAttribute(source, 'Units') ?? {};
  const coordinateUnit = String(units.coordinates ?? 'MM').trim().toUpperCase();
  const factor = COORDINATE_UNIT_TO_MM[coordinateUnit];
  if (!factor) {
    throw new UxmlImportError('UXML_COORDINATE_UNIT_UNSUPPORTED', `UXML coordinate unit "${units.coordinates}" is not one of ${Object.keys(COORDINATE_UNIT_TO_MM).join(', ')}.`);
  }
  const boreUnit = String(units.bore ?? 'MM').trim().toUpperCase();
  const boreFactor = COORDINATE_UNIT_TO_MM[boreUnit];
  if (!boreFactor) throw new UxmlImportError('UXML_BORE_UNIT_UNSUPPORTED', `UXML bore unit "${units.bore}" is not supported.`);

  const anchors = new Map(sectionItems(source, 'Anchors').map((anchor) => [anchor.id, anchor]));
  const rawComponents = sectionItems(source, 'Components');
  if (rawComponents.length === 0) throw new UxmlImportError('UXML_NO_COMPONENTS', 'This UXML has no components.');

  const components = rawComponents.map((item) => {
    const points = {};
    for (const anchorId of item.anchorIds ?? []) {
      const anchor = anchors.get(anchorId);
      const point = scaledPoint(anchor?.point, factor);
      if (anchor && point && !points[anchor.role]) points[anchor.role] = point;
    }
    const derived = item.derived ?? {};
    const bore = (value) => (finiteOrNull(value) === null ? null : finiteOrNull(value) * boreFactor);
    return Object.freeze({
      id: String(item.id ?? ''),
      type: String(item.type ?? item.normalized?.type ?? '').trim().toUpperCase(),
      name: item.name ?? null,
      pipelineRef: item.pipelineRef ?? null,
      bore: bore(item.bore ?? derived.bore),
      branchBore: bore(item.branchBore ?? derived.branchBore),
      outletBore: bore(derived.outletBore ?? item.outletBore),
      attributes: Object.freeze({ ...(item.rawAttributes ?? {}) }),
      geometry: Object.freeze({ ...(derived.engineeringGeometry ?? {}) }),
      points: Object.freeze(points),
    });
  });
  return Object.freeze({
    schemaVersion,
    profile: root.profile ?? null,
    units: Object.freeze({ ...units, coordinateUnit, coordinateFactorToMm: factor }),
    components: Object.freeze(components),
  });
}
