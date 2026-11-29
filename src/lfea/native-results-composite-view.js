import { nativeB31ResultsPanel } from './native-b31-results-view.js';
import { mountLfeaNativeResultsView } from './native-results-view.js';

/** Compose read-only downstream B31 publication into the existing Results surface. */
export function mountLfeaNativeResultsCompositeView(root, options = {}) {
  const onExportResultsCsv = typeof options.onExportResultsCsv === 'function' ? options.onExportResultsCsv : null;
  const base = mountLfeaNativeResultsView(root);
  let current = null;
  function update(
    executionState,
    resultsState,
    publicationReadiness = null,
    supportPublicationState = null,
    b31PublicationState = null,
    preFlight = null,
  ) {
    base.update(
      executionState,
      resultsState,
      publicationReadiness,
      supportPublicationState,
      preFlight,
    );
    current = {
      executionState,
      resultsState,
      publicationReadiness,
      supportPublicationState,
      b31PublicationState,
    };
    const section = root.firstElementChild;
    if (section && resultsState?.currentness === 'CURRENT' && resultsState.results) {
      // Export sits with the report it exports, above the folded evidence.
      const report = section.querySelector('[data-role="lfea-results-report"]');
      const bar = exportBar(root.ownerDocument, onExportResultsCsv);
      if (report) report.after(bar); else section.append(bar);
    }
    if (section && b31PublicationState) {
      section.append(b31Evidence(root.ownerDocument, b31PublicationState));
    }
    return current;
  }
  return Object.freeze({
    update,
    getState: () => current,
    destroy() {
      current = null;
      base.destroy();
    },
  });
}

/** The full code-result evidence, folded: the Code checks tab carries the summary. */
function b31Evidence(doc, state) {
  const details = doc.createElement('details');
  details.className = 'lfea-results-evidence';
  details.dataset.role = 'lfea-results-b31-evidence';
  const title = doc.createElement('summary');
  const count = state.publicationCurrentness === 'CURRENT' ? state.application?.results?.length ?? 0 : 0;
  title.textContent = count
    ? `B31 code application evidence: ${count} code results (summary on the Code checks tab)`
    : 'B31 code application evidence';
  details.append(title, nativeB31ResultsPanel(doc, state));
  return details;
}

function exportBar(doc, onExportResultsCsv) {
  const wrapper = doc.createElement('div');
  wrapper.className = 'lfea-analysis-actions';
  const button = doc.createElement('button');
  button.type = 'button';
  button.dataset.role = 'lfea-export-results-csv';
  button.textContent = 'Export results (CSV)';
  button.disabled = typeof onExportResultsCsv !== 'function';
  button.addEventListener('click', () => onExportResultsCsv?.());
  wrapper.append(button);
  return wrapper;
}
