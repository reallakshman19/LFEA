import '../workspace/linear-piping-results-workbench.css';
import './standalone.css';
import './native-results.css';
import './native-history.css';
import './native-comparison.css';
import '../workspace/lfea-diagnostics/lfea-error-check.css';
import '../workspace/lfea-model-review/lfea-model-review.css';
import { bootstrapLfeaStandalone } from './bootstrap.js';

const applicationRoot = document.getElementById('root');
const application = bootstrapLfeaStandalone(applicationRoot);

globalThis.LfeaApplication = application;

if (import.meta.hot) {
  import.meta.hot.dispose(() => application.destroy());
}
