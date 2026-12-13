const NAV_ITEMS = Object.freeze([
  { id: 'source', label: 'Source', state: 'available' },
  { id: 'review', label: 'Review', state: 'available' },
  { id: 'model', label: 'Model', state: 'available' },
  { id: 'analysis', label: 'Analysis', state: 'available' },
  { id: 'results', label: 'Results', state: 'available' },
  { id: 'code', label: 'Code checks', state: 'available' },
  { id: 'verification', label: 'Verification', state: 'available' },
  { id: 'history', label: 'History', state: 'available' },
  { id: 'compare', label: 'Compare', state: 'available' },
]);

export function renderLfeaStandaloneLayout(rootElement, identity = {}, options = {}) {
  if (!rootElement?.ownerDocument) {
    throw new TypeError('Standalone LFEA requires a DOM root element.');
  }

  const documentRef = rootElement.ownerDocument;
  const onViewActivated = typeof options.onViewActivated === 'function'
    ? options.onViewActivated
    : null;
  rootElement.replaceChildren();
  rootElement.dataset.application = 'LFEA';
  rootElement.dataset.mode = 'standalone';

  const shell = documentRef.createElement('div');
  shell.className = 'lfea-standalone-shell';
  shell.dataset.role = 'lfea-standalone-shell';

  const header = documentRef.createElement('header');
  header.className = 'lfea-standalone-header';
  const brand = documentRef.createElement('div');
  brand.className = 'lfea-standalone-brand';
  const brandName = documentRef.createElement('strong');
  brandName.textContent = 'LFEA';
  const brandDescription = documentRef.createElement('span');
  brandDescription.textContent = 'Linear finite element analysis';
  brand.append(brandName, brandDescription);

  const identityNode = documentRef.createElement('div');
  identityNode.className = 'lfea-standalone-identity';
  identityNode.dataset.role = 'lfea-build-identity';
  identityNode.textContent = formatIdentity(identity);
  header.append(brand, identityNode);

  const nav = documentRef.createElement('nav');
  nav.className = 'lfea-standalone-nav';
  nav.setAttribute('aria-label', 'LFEA workflow');
  nav.setAttribute('role', 'tablist');

  const viewRoots = new Map();
  const navNodes = new Map();
  const main = documentRef.createElement('main');
  main.className = 'lfea-standalone-main';

  const statusRoot = documentRef.createElement('div');
  statusRoot.className = 'lfea-standalone-status';
  statusRoot.dataset.role = 'lfea-standalone-status';
  statusRoot.setAttribute('role', 'status');
  statusRoot.textContent = 'Import a governed InputXML source to begin.';
  main.append(statusRoot);

  for (const item of NAV_ITEMS) {
    const node = item.state === 'available'
      ? documentRef.createElement('button')
      : documentRef.createElement('span');
    if (node.tagName === 'BUTTON') node.type = 'button';
    node.className = `lfea-standalone-nav-item is-${item.state}`;
    node.dataset.viewId = item.id;
    node.dataset.state = item.state;
    node.textContent = item.label;
    node.id = `lfea-tab-${item.id}`;
    node.setAttribute('role', 'tab');
    node.setAttribute('aria-controls', `lfea-view-${item.id}`);
    node.setAttribute('aria-selected', 'false');
    node.setAttribute('tabindex', '-1');
    nav.append(node);
    navNodes.set(item.id, node);

    const view = documentRef.createElement('section');
    view.className = 'lfea-standalone-view';
    view.dataset.viewId = item.id;
    view.dataset.state = item.state;
    view.id = `lfea-view-${item.id}`;
    view.setAttribute('role', 'tabpanel');
    view.setAttribute('aria-labelledby', node.id);
    view.hidden = true;
    main.append(view);
    viewRoots.set(item.id, view);
  }

  // Review and Model each lead with a picture of the model: the grouped
  // Error Check (what stops the run, what needs sign-off, what is noted)
  // and the piping geometry SVG. Their own roots keep them out of the
  // journey views, which replace their children on every refresh.
  const reviewSectionRoot = viewRoots.get('review');
  const errorCheckRoot = documentRef.createElement('div');
  errorCheckRoot.dataset.role = 'lfea-error-check-root';
  const reviewJourneyRoot = documentRef.createElement('div');
  reviewJourneyRoot.dataset.role = 'lfea-review-journey-root';
  reviewSectionRoot.append(errorCheckRoot, reviewJourneyRoot);

  const modelSectionRoot = viewRoots.get('model');
  const modelReviewRoot = documentRef.createElement('div');
  modelReviewRoot.dataset.role = 'lfea-model-review-root';
  const modelJourneyRoot = documentRef.createElement('div');
  modelJourneyRoot.dataset.role = 'lfea-model-journey-root';
  const loadCaseRoot = documentRef.createElement('div');
  loadCaseRoot.dataset.role = 'lfea-load-case-root';
  modelSectionRoot.append(modelReviewRoot, loadCaseRoot, modelJourneyRoot);

  const verificationRoot = viewRoots.get('verification');
  const nativeVerificationRoot = documentRef.createElement('div');
  nativeVerificationRoot.className = 'lfea-native-verification-root';
  nativeVerificationRoot.dataset.role = 'lfea-native-verification-root';
  const verificationIntro = documentRef.createElement('p');
  verificationIntro.className = 'lfea-standalone-verification-intro';
  verificationIntro.textContent = 'Independent element-FEA verification workbench below. It does not represent native InputXML piping execution custody.';
  const workbenchRoot = documentRef.createElement('div');
  workbenchRoot.className = 'lfea-standalone-workbench';
  workbenchRoot.dataset.role = 'lfea-consumer-root';
  workbenchRoot.setAttribute('aria-label', 'LFEA verification workbench');
  verificationRoot.append(nativeVerificationRoot, verificationIntro, workbenchRoot);

  let activeViewId = null;
  function activate(viewId) {
    const item = NAV_ITEMS.find((entry) => entry.id === viewId);
    if (!item || item.state !== 'available') {
      const error = new TypeError(`Standalone LFEA view is not available: ${viewId}`);
      error.code = 'LFEA_STANDALONE_VIEW_UNAVAILABLE';
      throw error;
    }
    activeViewId = viewId;
    for (const [id, view] of viewRoots) view.hidden = id !== viewId;
    for (const [id, node] of navNodes) {
      const active = id === viewId;
      node.classList?.toggle('is-active', active);
      node.setAttribute('aria-selected', active ? 'true' : 'false');
      node.setAttribute('tabindex', active ? '0' : '-1');
    }
    onViewActivated?.(activeViewId);
    return activeViewId;
  }

  const available = NAV_ITEMS.filter((entry) => entry.state === 'available');
  for (const item of available) {
    navNodes.get(item.id).addEventListener('click', () => activate(item.id));
  }
  // The tab pattern: arrow keys, Home and End move between tabs and select.
  nav.addEventListener?.('keydown', (event) => {
    const index = available.findIndex((item) => item.id === activeViewId);
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: available.length - 1 }[event.key];
    if (next === undefined || index < 0) return;
    event.preventDefault?.();
    const target = available[(next + available.length) % available.length];
    activate(target.id);
    navNodes.get(target.id).focus?.();
  });

  shell.append(header, nav, main);
  rootElement.append(shell);
  activate(validInitialView(options.initialViewId) ? options.initialViewId : 'source');

  return Object.freeze({
    statusRoot,
    sourceRoot: viewRoots.get('source'),
    reviewRoot: reviewJourneyRoot,
    errorCheckRoot,
    modelRoot: modelJourneyRoot,
    modelReviewRoot,
    loadCaseRoot,
    analysisRoot: viewRoots.get('analysis'),
    resultsRoot: viewRoots.get('results'),
    codeRoot: viewRoots.get('code'),
    verificationRoot,
    nativeVerificationRoot,
    historyRoot: viewRoots.get('history'),
    comparisonRoot: viewRoots.get('compare'),
    workbenchRoot,
    activate,
    getActiveView: () => activeViewId,
  });
}

export function clearLfeaStandaloneLayout(rootElement) {
  rootElement?.replaceChildren();
  if (rootElement?.dataset) {
    delete rootElement.dataset.application;
    delete rootElement.dataset.mode;
  }
}

function validInitialView(viewId) {
  return NAV_ITEMS.some((entry) => entry.id === viewId && entry.state === 'available');
}

function formatIdentity(identity) {
  const version = text(identity.applicationVersion) ?? 'dev';
  const sha = text(identity.buildSha);
  return sha ? `v${version} · ${sha.slice(0, 12)}` : `v${version} · standalone`;
}

function text(value) {
  const result = String(value ?? '').trim();
  return result || null;
}
