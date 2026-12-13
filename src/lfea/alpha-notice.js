/**
 * Alpha release notice and reload guard for the standalone app.
 *
 * The notice sits between the header and the tab bar on every tab, so a
 * tester sees that this is an alpha, what it does not model yet, and where
 * to report a problem before reading any number. The guard warns before a
 * reload or close would drop the imported model and its runs, which live in
 * this page only.
 */
import { LFEA_SAVED_RUN_LIMIT } from './run-store.js';

export const LFEA_ISSUES_URL = 'https://github.com/reallakshman19/LFEA/issues/new';

export const LFEA_ALPHA_LIMITATIONS = Object.freeze([
  'Results are NOT ENGINEER-REVIEWED. Every assumed basis is labelled where it is used.',
  'Support friction (a friction coefficient on a support) acts in the weight cases only, on rigid translation supports; a coefficient on an anchor, spring or skewed support is not applied (named in the Results basis). The Model tab can switch friction off.',
  'Occasional loads: seismic only, as CAESAR’s uniform g-loads from an ACCDB (equivalent static, solved without friction); no wind. The occasional check is SL + |seismic case − W+P1+T1 without friction| against 1.33 Sh, an LFEA default.',
  'No material database: allowables are typed in as Sc and Sh. CAESAR-matched thermal strain exists for carbon and C-Mn steels only (back-calculated on A106 B), and each check uses one material.',
  'Not read yet: uniform loads in force per length (those in g are read), wind loads, nozzle flexibility and conditions beyond T1–T3 with P1 and the hydrotest (each is named on import); mitred bends (treated as smooth). Spring hangers, from either format, are sized here as CAESAR would size them: each carries the weight it holds when rigid, at that load in every case but the hydrotest, which locks it (a hanger’s own constant-effort, cold or hot load or connected node is not used; an ACCDB names it on import). Specified displacements move by D1, D2 and D3 with T1, T2 and T3, and hold at zero in every other case (D4–D9 are named, not run). The T2, T3 and hydrotest cases leave out spring-hanger preloads; the hydrotest fills the pipe with water at 1000 kg/m³ and leaves out the insulation, as CAESAR’s WW. An InputXML with no reducer records gets a reducer wherever a short element ends at a size change (named on import; its small-end wall is the next pipe’s).',
  'An ACCDB with an expansion joint, an element offset, a connected-node support (other than an anchor to a node at the same point, which joins the two), a snubber, rod, spring or rotation stop, or a vertical axis other than Y stops at import with the reason.',
  'A UXML drawing from the GLB-PCF editor (geometry only) is converted to InputXML on import: sizes come from its bore and schedule (ASME B36.10M, labelled), material is carbon steel (another material stops at import), and temperature, pressure and fluid come only from the drawing\'s own fields (else ambient, 0 and empty, labelled). T2, T3, the hydrotest pressure, support friction, gaps, stiffness, one-way supports and spring hangers are read; a flexible anchor or a one-way stop along the pipe stops at import.',
  'Compared with CAESAR II on two real models so far (BM1, BM4 / BM4_L).',
  `Runs are saved in this browser (the last ${LFEA_SAVED_RUN_LIMIT}) and come back in History after a reload, as STALE until the model is re-imported and re-run. The imported model itself is not saved. Saved runs stay on this computer only; History has a Clear button.`,
]);

export function mountLfeaAlphaNotice(rootElement, identity = {}) {
  const shell = rootElement?.querySelector?.('[data-role="lfea-standalone-shell"]');
  if (!shell) return null;
  const doc = rootElement.ownerDocument;
  const notice = doc.createElement('div');
  notice.className = 'lfea-alpha-notice';
  notice.dataset.role = 'lfea-alpha-notice';
  const badge = doc.createElement('strong');
  badge.className = 'lfea-alpha-notice__badge';
  badge.textContent = 'ALPHA';
  const lead = doc.createElement('span');
  const version = String(identity.applicationVersion ?? '').trim();
  lead.textContent = `${version ? `v${version}: ` : ''}for evaluation against CAESAR II, not for design sign-off.`;
  const details = doc.createElement('details');
  details.dataset.role = 'lfea-alpha-limitations';
  const summary = doc.createElement('summary');
  summary.textContent = 'Known limitations';
  const list = doc.createElement('ul');
  for (const line of LFEA_ALPHA_LIMITATIONS) {
    const item = doc.createElement('li');
    item.textContent = line;
    list.append(item);
  }
  details.append(summary, list);
  const link = doc.createElement('a');
  link.dataset.role = 'lfea-alpha-report-issue';
  link.href = LFEA_ISSUES_URL;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Report an issue';
  notice.append(badge, lead, details, link);
  const nav = shell.querySelector('nav');
  shell.insertBefore(notice, nav ?? null);
  return notice;
}

/**
 * True when leaving the page would lose work: an imported model (the source
 * is never saved, so it must be re-imported) or a run not saved in this
 * browser.
 */
export function lfeaHasUnsavedWork(application) {
  try {
    const entries = application.getNativeRunHistory()?.entries ?? [];
    return entries.some((entry) => !entry.saved) || Boolean(application.getInputXmlPreFlight());
  } catch {
    return false;
  }
}

export function installLfeaUnloadGuard(windowRef, application) {
  if (!windowRef?.addEventListener) return () => {};
  const onBeforeUnload = (event) => {
    if (!lfeaHasUnsavedWork(application)) return;
    event.preventDefault();
    event.returnValue = '';
  };
  windowRef.addEventListener('beforeunload', onBeforeUnload);
  return () => windowRef.removeEventListener('beforeunload', onBeforeUnload);
}
