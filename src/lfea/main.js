import '../workspace/linear-piping-results-workbench.css';
import './standalone.css';
import './native-results.css';
import './native-history.css';
import './native-comparison.css';
import '../workspace/lfea-diagnostics/lfea-error-check.css';
import '../workspace/lfea-model-review/lfea-model-review.css';
import { installLfeaUnloadGuard, mountLfeaAlphaNotice } from './alpha-notice.js';
import { bootstrapLfeaStandalone } from './bootstrap.js';
import { createLfeaBrowserRunStore } from './run-store.js';

const applicationRoot = document.getElementById('root');
// The [SIMULATED] mock-mesh button is for development only. Runs are kept
// in this browser (IndexedDB) and come back after a reload.
const application = bootstrapLfeaStandalone(applicationRoot, {
  workbench: { allowMockData: import.meta.env.DEV },
  runStore: browserRunStore(),
});
mountLfeaAlphaNotice(applicationRoot, application.getIdentity());
const removeUnloadGuard = installLfeaUnloadGuard(window, application);

globalThis.LfeaApplication = application;

function browserRunStore() {
  try {
    return createLfeaBrowserRunStore(window.indexedDB);
  } catch {
    return null;
  }
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    removeUnloadGuard();
    application.destroy();
  });
}
