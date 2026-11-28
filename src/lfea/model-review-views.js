import { mountLfeaModelReviewPanel } from '../workspace/lfea-model-review/lfea-model-review-panel.js';
import { mountLfeaCommonErrorCheckPanel } from '../workspace/lfea-diagnostics/lfea-error-check-panel.js';

/**
 * The two read-only model pictures the standalone app shows from AA3's
 * pipeline: the grouped Engineering Error Check on the Review tab and the
 * piping geometry SVG (with element, restraint and load tables) on the Model
 * tab. Both project the current pre-flight and never change it; the
 * standalone source controller still owns authorization. The Error Check's
 * Continue button moves on to the Model tab, where load cases are chosen.
 */
export function mountLfeaStandaloneModelReviewViews(layout, getPreFlight) {
  if (typeof getPreFlight !== 'function') throw new TypeError('Model review views require getPreFlight.');
  const errorCheck = mountLfeaCommonErrorCheckPanel(layout.errorCheckRoot, {
    getPreFlight, onContinue: () => layout.activate('model'),
  });
  const modelReview = mountLfeaModelReviewPanel(layout.modelReviewRoot, { getPreFlight });
  return Object.freeze({
    refresh() {
      errorCheck.refresh();
      modelReview.refresh();
    },
    destroy() {
      errorCheck.destroy();
      modelReview.destroy();
    },
  });
}
