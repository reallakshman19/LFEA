/**
 * Shared by the UXML checks (lfea-uxml-import-check, lfea-uxml-phase2-check):
 * the fixtures, a hand-made UXML in the editor's own layout, and a run of an
 * InputXML through LFEA's pre-flight, solve and B31.3 check.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { runLfeaPracticalB31Check } from '../src/lfea/practical-b31-check.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight, prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';

export const DIR = new URL('../benchmarks/LFEA/UXML/', import.meta.url);
export const fixture = (name) => readFileSync(new URL(name, DIR), 'utf8');

export function runModel(fileName, content) {
  const probe = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake({ fileName, content }, { requestedCaseIds: ['IXP-W'] }));
  const ids = probe.preparation.physicalPreparation.physicalCases.map((row) => row.caseId).filter((id) => id !== 'IXP-HYD');
  let preFlight = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake({ fileName, content }, { requestedCaseIds: ids }));
  assert.notEqual(preFlight.status, 'BLOCK', `${fileName} pre-flight`);
  if (!preFlight.solveAuthorized) {
    preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, { approverIdentity: 'NOT ENGINEER-REVIEWED (UXML check)', reason: 'UXML import check' });
  }
  const state = createLfeaNativeExecutionAuthority({ supportFriction: true }).run(preFlight, { requestedCaseIds: ids });
  assert.equal(state.currentness, 'CURRENT', `${fileName} solve: ${state.error ?? state.reason ?? ''}`);
  const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, state);
  const b31 = createLfeaNativeB31PublicationAuthority();
  const status = runLfeaPracticalB31Check({
    sourceController: { getPreFlight: () => preFlight },
    executionAuthority: { getState: () => state, run: () => state },
    stageNativeB31Authority: (input) => b31.stage(preFlight, input),
    authorizeNativeB31Authority: (approval) => b31.authorize(preFlight, approval),
    publishNativeB31Application: () => b31.publish(preFlight, state, resultsState),
  }, { scMpa: 137.9, shMpa: 120 });
  return { status, rows: b31.getState().application.results, ids };
}

// A UXML document in the editor's own layout, for hand-made drawings.
const xmlEscape = (s) => String(s).replace(/[&<>"']/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
export function makeUxml(components, { schemaVersion = 'uxml-topology-v1', units = { coordinates: 'MM', bore: 'MM', pressure: 'kPa', temperature: 'C' } } = {}) {
  const anchors = [];
  const items = components.map((c) => {
    const anchorIds = Object.entries(c.points).map(([role, point]) => { const id = `${c.id}:${role}`; anchors.push({ id, componentId: c.id, role, point }); return id; });
    return { id: c.id, type: c.type, bore: c.bore ?? null, rawAttributes: c.attributes ?? {}, derived: {}, anchorIds };
  });
  const section = (tag, list) => `  <${tag}>\n${list.map((x) => `    <Item data="${xmlEscape(JSON.stringify(x))}"/>`).join('\n')}\n  </${tag}>`;
  return `<UXML schemaVersion="${schemaVersion}" profile="UXML-TOPOLOGY-FULL">\n  <Units data="${xmlEscape(JSON.stringify(units))}"/>\n${section('Components', items)}\n${section('Anchors', anchors)}\n</UXML>\n`;
}
export const P = (x, y, z) => ({ x, y, z });
export const pipe = (id, a, b, attributes = {}) => ({ id, type: 'PIPE', bore: 150, attributes: { SCHEDULE: '40', ...attributes }, points: { EP1: a, EP2: b } });
export const support = (id, point, kind, attributes = {}) => ({ id, type: 'SUPPORT', attributes: { 'SUPPORT-KIND': kind, ...attributes }, points: { SUPPORT_POINT: point } });
