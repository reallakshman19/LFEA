/**
 * A UXML file on the Source tab: geometry drafted in the GLB-PCF 2.5 editor
 * and exported as UXML, converted to CAESAR II InputXML
 * (src/core/geometry/adapters/uxml-to-inputxml.js) and then loaded exactly
 * as an InputXML is. The conversion's report (counts, labelled defaults and
 * notes) is shown in the source summary.
 */
import { convertUxmlToInputXml } from '../core/geometry/adapters/uxml-to-inputxml.js';
import { isUxmlFileName } from '../core/geometry/adapters/uxml-reader.js';

export { isUxmlFileName };

/** Read and convert a File (or anything with name and text()). Throws with the reason. */
export async function readLfeaUxmlSource(file) {
  const text = await file.text();
  const { content, report } = convertUxmlToInputXml(text, { fileName: file.name });
  return Object.freeze({ fileName: file.name, content, report });
}

/** One line for the status message. */
export function lfeaUxmlImportMessage(report) {
  const parts = [
    `${report.elements} element(s)`,
    `${report.bends} bend(s)`,
    report.tees ? `${report.tees} welding tee(s)` : null,
    report.olets ? `${report.olets} olet(s)` : null,
    report.reducers ? `${report.reducers} reducer(s)` : null,
    report.rigids ? `${report.rigids} flange/valve rigid(s)` : null,
    `${report.supports} support(s)`,
    report.hangers ? `${report.hangers} spring hanger(s)` : null,
  ].filter(Boolean);
  return `UXML ${report.sourceFileName} converted to CAESAR InputXML: ${parts.join(', ')}; ${report.labelledDefaults.length} labelled default(s), listed in the summary.`;
}

/** Summary rows: [label, text]. */
export function lfeaUxmlSummaryRows(report) {
  const rows = [
    ['Converted from', `UXML (${report.uxmlSchemaVersion}), GLB-PCF editor drawing; ${report.axes}`],
  ];
  report.labelledDefaults.forEach((line, index) => rows.push([index === 0 ? 'Labelled defaults' : '', line]));
  report.notes.forEach((line, index) => rows.push([index === 0 ? 'Conversion notes' : '', line]));
  return rows;
}
