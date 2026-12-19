# Check scripts outside CI: triage, 2026-12-13

Task 2 of `docs/HANDOVER-REPORT-2026-12-11.md` (step 2, item 5 of
`docs/NEXT-3-STEPS-2026-12-10.md`): list the check scripts in `scripts/` that
are not in `scripts/ci-checks.json`, then fix each one and add it to CI, or
retire it with a reason.

**Method.** I ran 41 scripts whose names say check, guard, comparison or
anti-drift, each alone for up to 240 s, at `main` + the release branch. Three
were left out on purpose: the large-export scripts
`lfea-accdb-sys-rdg-006-check`, `lfea-accdb-sys-rdg-006-nodewise` and
`lfea-b31-occasional-caesar-comparison`. They read client data that is never
in git, so they stay local-only (`docs/HANDOVER.md`).

Every failing script below dates from the extraction from AA3
(2026-11-25) and has never been in this repository's CI.

## Added to CI (3)

| Script | What was wrong | Fix |
|---|---|---|
| `lfea-b3.14-appendix-s-example3-check` | ASME B31.3 Appendix S Example 3 (the code's own worked example). Its model builder (`lfea-b3.14-appendix-s-example3-model-solve.mjs`) predated the frame-element contract's `pressure` key, so it stopped with `FRAME_ELEMENT_INPUT_INVALID` | Pass `pressure: null`, as LFEA's own solver does. It now passes with its original tolerances |
| `lfea-inputxml-model-health-source-check` | Its last guard expected one consumer file to import the raw InputXML bundle module. `accdb-source-binding.js`, the ACCDB source gateway, also does, but only for the bundle's schema constant | The guard names both gateways. Any other consumer file importing the bundle still fails it |
| `lfea-production-caesar-parity-evidence-check.test` | Nothing: a unit test of an evidence tool, passing and under 1 s | Added |

## Not checks (6): no change

| Script | Why |
|---|---|
| `lfea-bm1-cii-output-comparison`, `lfea-bm4-cii-output-comparison` | Report generators. Their `-check` scripts are in CI |
| `lfea-b3.14-appendix-s-example3-check-helpers` | A helper module of the Appendix S check |
| `lfea-piping-phase6i-anti-drift-catalog` | A data module that its check imports |
| `run-ci-checks`, `run-lfea-standalone-check` | Runners |

## Evidence tools that need input files (14): retired as checks

These need arguments (`--accdb`, `--tables`, a receipt or report JSON) that
no fixture supplies. They are research and evidence tools from the M047 and
E75 BM4_L investigations, not standalone checks. Their findings live in the
policy document and the authorities they wrote under
`benchmarks/LFEA/CAESAR_ACCDB/`.

`lfea-bm4l-bend-retopology-source-check`, `lfea-bm4l-bend-tangent-source-check`,
`lfea-bm4l-e75-matrix-evidence-check`, `lfea-bm4l-e75-pressure-boundary-check`,
`lfea-bm4l-e75-pressure-research-evidence-check`,
`lfea-bm4l-e75-section-load-evidence-check`,
`lfea-bm4l-e75-w-neighborhood-qualification-check`,
`lfea-bm4l-e75-w-system-reference-check`,
`lfea-bm4l-e75-weight-bending-evidence-check`,
`lfea-bm4l-rx-source-topology-check`, `lfea-m047-bm4l-residual-invariant-check`,
`lfea-m047-bm4l-zero-suppression-crosscheck`,
`lfea-production-caesar-parity-evidence-check`,
`lfea-s4-reducer-parity-evidence-file-check`.

## Freeze guards from the AA3 program (16): retired, each with its reason

Each one pins a source pattern, a file list, a package identity, a commit or
a workflow file from the AA3 program, and fails because this repository's
code no longer has it, or never had it. What each log shows:

| Script | Fails with |
|---|---|
| `check-enrichment-ui-phase0-antidrift` | `E_QF_REQUIRED_FILE_MISSING: scripts/enrichment-ui-phase0-indexes.mjs`, a file never extracted |
| `lfea-b3.1-source-guard` | "section geometry must not be read here": the guarded module now reads it |
| `lfea-b3.6-sparse-assembly-check` | it pins an import of `sparseMultiply` from `lafea-linear-solve/sparse-matrix.js` that the module no longer has |
| `lfea-piping-a0-baseline-check` | it needs AA3 commit `a59b5d2`, which is not in this repository's history |
| `lfea-piping-component-promotion-anti-drift-check` | it pins the source text `pressureCorrectionApplied !== false`, no longer present |
| `lfea-piping-phase6e-anti-drift-check`, `lfea-piping-phase6i-governance-recording-anti-drift-check`, `lfea-piping-phase6i-independent-closure-anti-drift-check` | `ENOENT` on AA3 workflow files (`.github/workflows/lfea-piping-*.yml`) this repository does not have |
| `lfea-piping-phase6g-anti-drift-check`, `lfea-piping-wp3-runtime-bundle-assembler-check` | `LFEA_WP3_RUNTIME_BUNDLE_PACKAGE_ID_MISMATCH`: the package identity differs from the one they pin |
| `lfea-piping-phase6h-anti-drift-check` | it pins the source text `project-authority-bound-package`, no longer present |
| `lfea-piping-phase6i-anti-drift-check` | `AD-17 enforcement file is missing: scripts/linear-piping-presentation-anti-drift-check.mjs`, never extracted |
| `lfea-piping-release-readiness-check`, `linear-piping-project-qualification-anti-drift-check` | `RELEASE_LEDGER_MUTATION` on `governance-recording.js`: they treat any edit of it as a release-ledger change, which AA3's release process guarded. The first one's nine simulated qualification checks pass before that |
| `lfea-standalone-native-execution-check` | it pins a `requireAxisCustody` call the native execution path no longer makes |
| `lfea-ui-numerical-custody-check` | it freezes `linear-piping-inputxml-prefea.js` as it was during AA3's UI-only program; every pre-flight change since then trips it |

## Open: these need a look before they are fixed or retired (4)

These fail on a value or a behaviour, not a missing file or a pinned text.
The change is probably deliberate, but that is not yet shown:

| Script | Fails with |
|---|---|
| `lfea-m047-tee-rigid-thermal-check` | tee 20295's in-plane flexibility factor: LFEA now gives 1.3214, and the check pins 1.323 (0.1%). Tee 20160 still matches |
| `lfea-m047-bm4l-t1-interval-authority-check` | `rotation zero gate unchanged` fails: a pinned gate in the M047 T1 authority has changed |
| `lfea-pipeline-step-guidance-check` | the INPUT step's status is `CURRENT`, and the check expects `COMPLETE` |
| `lfea-pipeline-analysis-check` | it runs analysis without authorising the pre-flight, which the analysis controller now requires ("Authorize the current pre-flight at Error check before analyzing") |

**What "retired" means here.** The scripts stay in `scripts/` for their
history and are listed here as not run. Deleting them is a follow-up that
needs the owner's yes.
