import '../workspace/linear-piping-results-workbench.css';
import './standalone.css';
import './native-results.css';
import './native-history.css';
import './native-comparison.css';
import '../workspace/lfea-diagnostics/lfea-error-check.css';
import '../workspace/lfea-model-review/lfea-model-review.css';
import { installLfeaUnloadGuard, mountLfeaAlphaNotice } from './alpha-notice.js';
import { bootstrapLfeaStandalone } from './bootstrap.js';

const applicationRoot = document.getElementById('root');
// The [SIMULATED] mock-mesh button is for development only.
const application = bootstrapLfeaStandalone(applicationRoot, {
  workbench: { allowMockData: import.meta.env.DEV },
});
mountLfeaAlphaNotice(applicationRoot, application.getIdentity());
const removeUnloadGuard = installLfeaUnloadGuard(window, application);

globalThis.LfeaApplication = application;

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    removeUnloadGuard();
    application.destroy();
  });
}
