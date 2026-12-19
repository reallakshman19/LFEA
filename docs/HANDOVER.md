# LFEA handover

For a new agent or engineer who picks this repository up cold. Read this
first, then `docs/PRACTICAL_ANALYSIS_POLICY.md` (what the app assumes and
why) and `docs/NEXT-PHASES.md` (what to build next). Written 2026-11-30, at
`main` = `45b14d2`; updated 2026-12-04, at `main` = `b7b2278`, and 2026-12-06,
at `main` = `e8f2324` (step 4 merged), then after step 1 of the new plan (fast
iterations, PR #35) and the obsolete-check removal (PR #36) merged; and
2026-12-10, at `main` = `0a6d08e` (steps 1–3 of the 2026-12-08 plan merged,
PRs #42–#44).

**Latest session:** `docs/HANDOVER-REPORT-2026-12-11.md` (PR #46, the
chosen B31.3 edition applied to every fitting factor; PR #47, UXML geometry
import from the GLB-PCF 2.5 editor; where LFEA stands against CAESAR; open
findings; and the three suggested next tasks, section 6). The sessions
before: `docs/HANDOVER-REPORT-2026-12-10.md` (with
`docs/NEXT-3-STEPS-2026-12-10.md`, whose steps 2 and 3 carry on as tasks 2
and 3), `docs/HANDOVER-REPORT-2026-12-08.md`, `docs/HANDOVER-REPORT-2026-12-06.md`,
`docs/HANDOVER-REPORT-2026-12-04.md`.

## 1. What LFEA is

LFEA is a linear finite-element pipe-stress analyzer that runs entirely in
the browser. A piping engineer imports a real CAESAR II model (InputXML
export or `.accdb` database), runs the standard load cases, and gets
displacements, support loads and an ASME B31.3 code check. Every
result carries sealed evidence of what it was computed from. Accuracy is
benchmarked against CAESAR II's own output on real models.

- **Live:** https://reallakshman19.github.io/LFEA/ (GitHub Pages, deployed on every push to `main`).
- **Version:** `0.2.0-alpha.1` (`package.json`, shown in the UI via `__APP_VERSION__`). The tag `v0.2.0-alpha.1` goes on the merge of PR #51. Release notes: `docs/RELEASE-NOTES-v0.2.0-alpha.1.md`.
- **Status:** alpha, "for evaluation against CAESAR II, not for design sign-off".
  Every assumed basis is labelled `NOT ENGINEER-REVIEWED`.
- **Origin:** extracted from `reallakshman19/AA3` at `a8650bb` (2026-10-11).
  `EXTRACTION_REPORT.md` explains the mechanical selection, and why some
  inherited checks can never pass here.

## 2. Owner's working rules (binding)

1. **A missing basis becomes a labelled default, never a stop.** Stop only
   when the analysis is physically or numerically impossible
   (`docs/PRACTICAL_ANALYSIS_POLICY.md`). Every default gets a `sourceId`,
   a `NOT ENGINEER-REVIEWED (…)` reviewer string and a visible label where
   it is used.
2. **Never weaken a guard or test to make it pass.** Pass marks
   (`PASS_MARKS` in the CAESAR comparison scripts) are only ever raised. If a
   number gets worse, record that in the policy doc. Don't hide it.
3. **Before any commit**, the full gate in section 4 passes.
4. **Confirm push, PR and merge** with the owner unless they have already
   said so for this change. Never commit secrets. Never skip hooks.
5. **Communication:** lead with the recommendation. Closing messages must
   stand alone, because the owner often reads over Remote Control. When a
   decision is needed, end with the question and its choices.
6. **Attribution:** commits end with
   `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. PR bodies end
   with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## 3. Setup

```powershell
npm install
npm run dev        # http://localhost:5173/LFEA/lfea.html (Vite)
npm run build      # boundary check + production build -> dist-lfea/
npm run preview
```

On the owner's Windows machine the Python-backed checks run with the system
Python (3.14, on PATH as of 2026-12-06). Don't set `PYTHONHOME`: the old
`C:\Users\reall\tools\python` shim is gone, and pointing `PYTHONHOME` at it
makes `stagedjson-to-inputxml-python-check` fail with "No module named
'encodings'".

`.claude/launch.json` is gitignored. It defines `lfea-dev` (port 5188) and
`lfea-preview` (vite preview, port 5189) for the in-app browser.

## 4. The gate (run before every commit)

Commit first, then run the gate. `lfea-standalone-main-sync-check` reads
committed state, so a change that is still uncommitted can pass locally and
fail in CI.

```powershell
node scripts/run-ci-checks.mjs
```
290 checks in `scripts/ci-checks.json` (289 run here; the browser check runs
with Playwright); locally it takes over 10 minutes, so run it in the
background.

```powershell
npx eslint .
```

```powershell
$env:PLAYWRIGHT_BROWSER_CHANNEL='msedge'; $env:PLAYWRIGHT_SERVER_PORT='5199'; node scripts/run-playwright.mjs e2e/lfea-standalone.spec.js
```
3 tests, about 2 minutes (4.5 before 2026-12-06). Includes the BM4_L real-model journey. If the
port is taken (on the owner's machine another project's Vite server often
holds 5199), use any free port, e.g. 5201. Don't stop the other server.

```powershell
git checkout -- reports/
```
The checks rewrite `reports/`. Never commit that churn.

CI (`.github/workflows/ci.yml`) runs lint, `check:ci`, build plus
`lfea-standalone-build-artifact-check`, `check:ci-browser`, and **only**
`e2e/lfea-standalone.spec.js`.

**PR flow:**
1. Work on a feature branch.
2. `gh pr create` against `main`.
3. CI runs two checks: "Checks + build" (about 3 minutes) and "Browser
   journey" (about 2 minutes).
4. Merge with `gh pr merge N --merge`. GitHub auto-merge is disabled on
   this repo.
5. Pull `main` locally.

## 5. Repository map

| Path | What |
|---|---|
| `src/lfea/` | The standalone app: runtime, tabs, governed authorities, history, practical defaults (about 60 files) |
| `src/lfea/main.js` | Entry point. Bootstraps the runtime and exposes `globalThis.LfeaApplication` (the public API, used by the e2e) |
| `src/lfea/standalone-runtime.js` | Wires every authority and view together (**< 300 lines, guarded**) |
| `src/lfea/standalone-runtime-api.js` | The frozen public API (**< 120 lines, guarded**) |
| `src/workspace/` | Inherited LFEA pipeline UI: source workflow, pre-flight, diagnostics, model review, SVG, workbench, ACCDB intake, defaults (`lfea-thermal-default.js`, `lfea-hanger-design.js`, `lfea-default-case-selection.js`, `lfea-geometry-allowance.js`) |
| `src/core/linear-fea-*` | The FEA engine: material, section, frame element, piping components (bend/reducer/tee/valve), model compiler, load case, solver, result recovery, B31 code engine, B31J factor calculator |
| `src/core/geometry`, `piping-topology`, `shared-*`, `support-restraints` | Common geometry, InputXML/ACCDB adapters, topology, shared piping model, canonical JSON and semantic hashing |
| `scripts/` | About 460 check scripts. `scripts/ci-checks.json` lists the 289 that CI runs. |
| `benchmarks/LFEA/` | `BM1/`, `BM4/` (`InputXML_BM4.xml`, `Output_BM4.xml`), `BM4/BM4_L/BM4_L.ACCDB`, `CAESAR_ACCDB/` profiles, `B31J/`, `B31_APPENDIX_D/`, `SPRING_DRAFT/` |
| `e2e/` | Playwright specs. Only `lfea-standalone.spec.js` runs in CI; it **imports** `lfea-standalone-real-model.spec.js`. |
| `docs/` | `ROADMAP.md`, `NEXT-PHASES.md`, `PRACTICAL_ANALYSIS_POLICY.md`, `AUDIT.md`, `DRIFT_REVIEW.md`, `UNWIRED_MODULES.md` |
| `EXTRACTION_REPORT.md` | Inherited checks that cannot pass here, classified (A: AA3 wiring, B: missing files, C: engineering drift) |
| `governance/`, `release-evidence/`, `validation/`, `reports/` | Inherited evidence read by checks. `reports/` is regenerated by checks. |

## 6. Architecture

### 6.1 Tabs (`src/lfea/standalone-layout.js`)

`Source → Review → Model → Analysis → Results → Code checks → Verification → History → Compare`,
with an alpha band above the nav (`src/lfea/alpha-notice.js`).

### 6.2 Data flow (one run)

1. **Source:** `inputxml-source-controller.js` drives
   `src/workspace/linear-piping-inputxml-source-workflow.js`.
   - InputXML is parsed directly.
   - An ACCDB file is read in the page with `mdb-reader`
     (`lfea-accdb-source.js`, then `linear-piping-accdb-intake.js`).
   - The file's bytes are hashed (SHA-256), and the source unit is detected.
2. **Pre-flight:** topology, diagnostics and health checks run and the
   model is compiled. Each finding is `BLOCK`, `WARN` or `ADVISORY`.
   - `WARN` findings are auto-accepted. The approver is recorded as
     `NOT ENGINEER-REVIEWED (LFEA auto-accept)`.
   - The result is a sealed `preFlight` with an `authorization`.
   - Default cases are `IXP-W`, `IXP-WP` and `IXP-WPT` (or `IXP-WT`).
3. **Execution:** `native-execution-authority.js` solves the requested
   cases. The output is a raw execution batch,
   `fea-inputxml-linear-raw-execution-batch/v1`.
   - One-way supports and gaps go through the active-set iteration
     (`unilateral-active-set.js`), capped at 20 solves per case, then
     friction (`support-friction.js`, 60). The iteration's own solves run on
     a trial solver per case (`inputxml-linear-trial-solve.js`), created
     through the governed gateway; the final record is solved by the full
     gateway, and the batch is the same as solving every iteration through it.
   - Hangers that need a design run as a restrained-weight pass first
     (`lfea-hanger-design.js`).
4. **Recovery:** `native-results-authority.js` uses
   `src/core/linear-fea-result-recovery`.
   - It produces element end actions, force fields and component code
     points.
   - The output is `fea-inputxml-linear-recovery-batch/v1`.
5. **Support publication:** `derived-support-authority.js` derives one
   support per restrained node from the constraints the solve used. It is
   then staged, authorized and published through
   `native-support-publication-authority.js`.
6. **B31 code check:** the user types Sc and Sh (MPa). The check is built
   by `practical-b31-check.js` plus `practical-b31-fittings.js` (B31J
   factors for bends, reducers and tees; weldolets use a CAESAR-fitted
   default).
   - Categories are SUSTAINED and DISPLACEMENT_STRESS_RANGE
     (OPE − SUS, Eq. 17).
   - It is staged, authorized and published through
     `native-b31-publication-authority.js`.
7. **History:** `native-run-history.js` archives a run record.
   - `runId = LFEA-RUN-` + `semanticHash(identity)` (`native-run-identity.js`).
   - The SUPPORT_ACTIONS and B31_CODE attachments are sealed in
     `native-run-evidence-ledger.js`.
   - Records are saved to IndexedDB (`run-store.js` and `saved-runs.js`).
     The database is `lfea-runs`, store `runs`, keeping the last 20.
     Restored records are re-verified and shown as STALE.
8. **Verification / Compare:** `native-verification*.js` builds an
   evidence dossier. `native-comparison-*.js` compares two runs.

### 6.3 Governance concepts

- **Sealed records.** Every authority record carries a `semanticHash` over
  canonical JSON (`src/core/shared-piping-model/canonical-json.js`) and is
  deep-frozen. Consumers re-check the hash (`require…` functions) before
  using a record.
- **Stage → authorize → publish.** Support and B31 results go through
  this governed chain. Practical defaults authorize automatically with a
  `NOT ENGINEER-REVIEWED` approver. The chain itself stays; only the human
  step is defaulted.
- **History relations:** CURRENT (this run's evidence), HISTORIC (older run
  on this page) and STALE (its source or pre-flight no longer matches the
  loaded model, or it was restored from the browser).
- **Labelled defaults:** each has a `sourceId` constant (e.g.
  `LFEA_DEFAULT_THERMAL_CAESAR_BACKCALC`, `LFEA_UNILATERAL_ACTIVE_SET_ITERATION`,
  `LFEA_PRACTICAL_B31_FITTINGS`, `LFEA_DERIVED_FROM_MODEL_RESTRAINTS`) that
  is sealed into the records and shown in the UI.

### 6.4 Public API

`globalThis.LfeaApplication` is built in `standalone-runtime-api.js`, e.g.:
- `loadInputXmlSource`, `runNativeAnalysis`
- `getNativeRunHistory`, `whenSavedRunsLoaded`, `clearSavedRuns`
- `compareNativeRuns`, `createNativeEvidenceDossier`, `getApplicationState`

The e2e and scripts drive the app through it.

## 7. Guards and invariants you will hit

| Guard | Rule |
|---|---|
| Line limits | These files must be under 300 lines: `standalone-runtime.js`, `native-run-history.js`, `native-run-evidence-ledger.js`, `native-history-view.js`, and the B31, support and verification modules named in their checks. `standalone-runtime-api.js` must be under 120. Some older modules are over 300 (`practical-b31-fittings.js` 445); don't grow them, split them. New modules: under 300. |
| `lfea-standalone-main-sync-check` | A PR may not change `.github/workflows/*` (unless `--allow-workflow`). To add an e2e spec to CI, `import` it from `e2e/lfea-standalone.spec.js`. |
| `lfea-standalone-persistence-check` | `localStorage` is used only in `src/lfea/persistence.js`, and only for preferences. The **word** must not appear in any other `src/lfea` file, comments included. Engineering evidence goes to IndexedDB through `run-store.js` only. |
| `lfea-standalone-boundary-check` | The app's import closure may not reach LAFEA or the combined AA3 shell. |
| `lfea-standalone-build-artifact-check` | The production bundle contains `allowMockData:!1` (the mock button is dev-only) and the package version. |
| `lfea-alpha-readiness-check` | The alpha band, its limitations list, the report-issue link and the unload guard. Update `LFEA_ALPHA_LIMITATIONS` when a limitation goes away. |
| Pinned hashes and pass marks | Some checks pin execution hashes or CAESAR agreement levels. Re-pin a hash only after reviewing the diff. Pass marks are only raised. |
| Known failures | 38 inherited checks fail and are **not** in `ci-checks.json` (`EXTRACTION_REPORT.md`). 14 that could never pass here, and `scripts/retired/`, were removed on 2026-12-06. When you fix one, add it to `ci-checks.json` and mark it fixed there and in `DRIFT_REVIEW.md` (as PR #24 did for B34-T14). |

## 8. Benchmarks and the CAESAR reference

| Model | Files | CAESAR cases used |
|---|---|---|
| **BM4_L** (ACCDB, 120 °C) | `benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB` | CASE 2 W, **6 SUS** (W+P1, friction-free), **5 OPE**, **14 EXP** (= L5 − L6) |
| **BM4** (InputXML, 325 °C, 97 nodes) | `benchmarks/LFEA/BM4/InputXML_BM4.xml`, `Output_BM4.xml` | **19 SUS**, **20 OPE** (friction-free pair), **21 EXP** = L20 − L19; CASE 17 is SUS **with friction** |
| **BM1** | `benchmarks/LFEA/BM1/` | CASE 4 SUS; output is B31.3-**2018** (bend sustained index 0.75 i) |

Main comparison scripts:
- `lfea-production-caesar-parity-check.mjs` (BM4_L L2/L6/L5)
- `lfea-bm4-cii-output-comparison-check.mjs`
- `lfea-b31-sustained-caesar-comparison.mjs` and
  `lfea-b31-expansion-caesar-comparison.mjs`
- `lfea-bend-caesar-sif-check.mjs`
- `lfea-weldolet-caesar-backcalc-check.mjs`
- `lfea-caesar-thermal-strain-backcalc-check.mjs`
- `lfea-accdb-source-import-check.mjs`
- `lfea-accdb-sys-rdg-006-check.mjs`: **local only, not in CI** (about 6
  minutes since 2026-12-06; it was 24). A large third-party CAESAR export, kept out of git as client
  data; it skips where the file is absent. Run it after changing the ACCDB
  adapter, the tee stage or the thermal default. Its three labelled defaults
  are held in CI on BM4_L by `lfea-cnode-tee-thermal-defaults-check.mjs`.
- `lfea-accdb-sys-rdg-006-nodewise.mjs`: **local only, not in CI** (about 7
  minutes since 2026-12-06; it was 80). The same file, compared with CAESAR node by node: support loads
  and displacements, IXP-WP against CASE 12 and IXP-WPT against CASE 10 (the
  model's friction-free pair). Its pass marks are only raised.
- `lfea-b31-occasional-caesar-comparison.mjs`: **local only, not in CI**
  (about 11 minutes). The same file: the occasional increments' element end
  moments and forces against CASE 13–20 − CASE 10, and the app's own
  occasional check. Its pass marks are only raised.

`lfea-caesar-end-key.mjs` maps LFEA element ends to CAESAR rows.

**Where accuracy stands (app defaults):**
- **BM4_L** (friction-free; since 2026-12-03 reducers are ten cylinders in
  production and tee branches are checked at the centreline):
  - Parity with CAESAR (share of values within 10%): L2 99.79%, L6 99.22%,
    L5 99.58%; median error about 0.1% on each.
  - Sustained: all 178 ends within 5%, 175 within 1%, worst 2.8% (a reducer).
  - Expansion: median 0.12%; 150/156 ends within 5%, 148 within 1%; straight
    pipe 77/77 and bends 44/44 within 1%.
  - What is left: reducer SIFs (CAESAR's default for r2/L2 when 0 is
    unpublished; reducer stress = CAESAR's × LFEA/CAESAR SIF ratio, −10% to
    +12%). The two-leg tee at 20700 takes CAESAR's SIF since 2026-12-09
    (step 3, a labelled default).
- **BM4 InputXML:**
  - Sustained against CASE 19: 99/103 straight-pipe ends within 1% (the 8
    reducer ends are counted apart since 2026-12-03).
  - Expansion against CASE 21: median 0.27%, 151/159 ends within 5%; straight
    pipe median 0.22% (2.0% while the reducers were plain pipe).
  - The largest remaining error is **support friction**. CAESAR CASE 17
    holds the pipe by friction; LFEA lets it slide.
  - BM4 InputXML has no reducer records. Since 2026-12-03 its four reducers
    are inferred from the size change (`inputxml-reducers.js`,
    `LFEA_REDUCER_INFERRED_FROM_SIZE_CHANGE`) and solved as ten cylinders:
    7 of 8 reducer ends within 1% of CASE 19. The eighth, 20220-20230 J, is
    20% low because CAESAR's reducer wall there (12.7 mm) is not in the
    InputXML; LFEA uses the bend after it (15.09 mm).
- **BM1:**
  - Its element 20-30 (273 to 323.9 mm) is an inferred reducer too; CAESAR's
    own hoop stress varies along it.
  - The moment at 48 about 2.8× CAESAR's was friction (CASE 4 carries it).
    Run as CAESAR ran it (friction, Bourdon NONE, and B31.3-2018 with no
    smooth 90° chosen on the Source tab), all 30 ends are within 1.033% of
    CAESAR through the app's own check, 29 within 1%, every bend end within
    0.2% (step 1 of `docs/NEXT-3-STEPS-2026-12-10.md`, 2026-12-11). On the
    app's defaults (B31.3-2022 + B31J 2017, smooth 90°) the bends stay up to
    21% high: the B31J index I = i and the smooth 90° correction are that
    edition's.
  - Its expansion is friction-affected at nodes 70 and 80.

## 9. Done so far (highlights, newest first)

| PR | What |
|---|---|
| #51 | Task 2 of `docs/HANDOVER-REPORT-2026-12-11.md`, the release: `0.2.0-alpha.1` and its notes; `npm audit fix` (15 of 16; xlsx write-only, its replacement chosen); an accessible tablist, labels and an axe check; 41 stale check scripts triaged, 3 into CI (`docs/STALE-GUARDS-2026-12-13.md`); the large export recorded as not re-run (memory). The tag `v0.2.0-alpha.1` goes on the merge commit |
| #49 | Task 1 of `docs/HANDOVER-REPORT-2026-12-11.md`, UXML phase 2: the converter writes T2, T3 and HYDRO_PRESSURE, and reads support friction, gaps (mm), stiffness (N/mm), one-way supports along their direction (`LFEA_UXML_ONE_WAY_ALONG_DIRECTION`, `sense: -1` reverses), skewed supports (cosines to 12 decimals), pipe-frame lateral references and spring hangers (LFEA designs them unless a rate and load are given). A partial T2/T3/HP is written in full (InputXML carries blanks forward); a P2/P3 unlike P1 stops. `lfea-uxml-phase2-check` (UXM-08–11): E·A·α·ΔT in T1–T3 to 1e-6; BM1 drawn in the editor's layout (`benchmarks/LFEA/UXML/bm1-drawing.uxml`) matches BM1's InputXML at all 138 checks (1e-11); a drawn hanger designed to the rigid support's W load |
| #47 | UXML geometry import (owner request, outside the plan): a `.uxml` from the GLB-PCF 2.5 editor is converted to CAESAR InputXML on the Source tab (`src/core/geometry/adapters/uxml-*.js`, `src/workspace/lfea-uxml-source.js`); editor Z up to Y up; pipes, elbows of either style, welding tees, olets, reducers, flanges/valves, and anchors, rests, two-way supports, guides and line stops. Labelled defaults `LFEA_UXML_PIPE_SIZE_B36_10M`, `LFEA_UXML_CARBON_STEEL_A106B`, `LFEA_UXML_PROCESS_DEFAULTS`; non-carbon steel, springs, gaps, off-pipe supports and split drawings stop at import. `lfea-uxml-import-check.mjs` (UXM-01–07; a fixed-fixed pipe gives wL²/12Z exactly); no UXML model compared with CAESAR. Gaps and the fields the editor should export: `docs/UXML-IMPORT-GAP-ANALYSIS.md` |
| #46 | The chosen B31.3 edition applied to every fitting factor (step 1 of the 2026-12-10 plan): the Model tab's edition choice (`bendFactorAuthority`) now sets bend and welding-tee SIFs and the sustained index rule together (`practical-b31-edition-factors.js`); default B31.3-2022 with B31J-2017, unchanged bit for bit on BM1, BM4 and BM4_L. Under Appendix D, reducers keep B31J factors (`LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D`). Every status line names its factor basis. `lfea-b31-edition-factors-check.mjs` (EDN-01–05); the BM1 CAESAR comparison now chooses 2018 the way the app does (30 ends, 29 within 1%, max 1.033%, bends 12 of 12 within 1%) |
| #44 | Residual CAESAR mismatches (step 3 of the 2026-12-08 plan): a welding tee with only two pipes takes CAESAR's expansion SIF, the B31.3-2018 Appendix D welding-tee i_o in and out of plane, and the bend ending there the larger of its own and the tee's (`LFEA_DEFAULT_TWO_LEG_TEE_CAESAR`, matched at BM4_L 20700 in two CAESAR runs); the InputXML bend typed by that tee gets its arc. Two check defects fixed: an I end's axial force had the wrong sign in sustained and occasional checks (`codePointSectionAction`; every BM4 end's axial stress now CAESAR's within 0.06 MPa), and arc chords are checked on the arc's own axes (`lfea-arc-tangent-actions.js`; BM4_L expansion bends 27 → 44 of 44 within 1%). BM1 48–50 was friction: run as CAESAR ran it and at its 2018 sustained index, all 30 ends within 1.03%. The large-export increments stay open (12 GB heap). Two reducer marks dropped with the sign fix (22100-22110 I 0.28% → 1.16%, the reducer-SIF gap uncovered); every other mark raised |
| #43 | ACCDB spring hangers (step 2 of the 2026-12-08 plan): `INPUT_HANGERS` read as an optional table (sealed only with rows), each HGR_PTR row a HANGER record with CAESAR's own field names, renamed through the CNODE join. Neither CAESAR export holds a spring rate (only `OUTPUT_HANGERS` does), so a hanger from either format is designed as CAESAR would size it (two-pass default) and locked in the hydrotest; its own `CONST_EFF_LOAD`, `COLD_LOAD`, `HOT_LOAD` and `CNODE` are named, not used (`ACCDB_HANGER_DECLARED_DATA_NOT_READ`); what `CONST_EFF_LOAD` holds is open for the owner. `lfea-accdb-hanger-check.mjs` (BM4_L, Y support at 20300 as a hanger: designed to its W load 356.387 N, W equal to the supported model to 1e-9, hydrotest lock 1910.2 N; ACCDB and InputXML classify alike); no model in hand has a hanger, so none is compared with CAESAR |
| #42 | ACCDB specified displacements (step 1 of the 2026-12-08 plan): `INPUT_DISPLMNT` read as an optional table (sealed only with rows), each DISP_PTR set an InputXML-shaped DISPLACEMENTS record in the bundle's raw length unit, renamed through the CNODE join; D1 with T1, and now D2 with T2 and D3 with T3 for both formats (`LFEA_SPECIFIED_DISPLACEMENT_D2_D3_WITH_T2_T3`), a blank vector held at zero, D4–D9 named not run (`ACCDB_DISPLACEMENT_VECTORS_NOT_RUN`); `lfea-accdb-displacement-check.mjs` (BM4_L anchor as a zero displacement equals the anchor in every case; exact D1/D2/D3 moves; ACCDB and InputXML classify alike); no model in hand has displacements, so none is compared with CAESAR |
| #40 | Occasional check and expansion envelope (step 5): each seismic combination minus a friction-free W+P1+T1 twin (`IXP-WPT.NF`, CAESAR's CASE 13 − CASE 10), checked as SL + S(increment) against 1.33 Sh (D2, labelled; `OCCASIONAL_INCREMENT` action source, `CODE_ENGINE_OCCASIONAL_SUSTAINED_ABS_SUM`); sealed `lfea-b31-expansion-envelope/v1` over T1–T3; one pressure resolver per case (BM4_L publish 142 s → 20 s); large export moment increments 716–762/868 (CASE 13–16) and 542–578/868 (CASE 17–20) within 5% of CAESAR's, 7840 occasional checks none over (highest 0.749); friction under large lateral loads tried and parked (docs) |
| #39 | Uniform g-loads (step 4): ACCDB `INPUT_UNIFORM` read (g times each element's W weight, carried by element order); U1–U3 and CAESAR's W+P1+T1 ± U combinations as cases, friction-free as CAESAR ran them (D8, `LFEA_UNIFORM_LOAD_CASES_FRICTION_FREE`); reducers condensed under the combined acceleration; large export CASE 13–20 at 271–284/288 support values (`lfea-uniform-load-check`); friction that does not settle under large lateral loads documented as open |
| #38 | Open items (new step 3): Fa, Fl and Fv include the friction force and equal the node reactions (`lfea-friction-support-loads-check.mjs`); spring hangers locked in the hydrotest, as CAESAR does (`LFEA_HYDROTEST_HANGERS_LOCKED`, `lfea-hydrotest-hanger-lock-check.mjs`); the reducer guard and the stage-2 friction hashes brought up to date and into CI, the tee 20295 check kept out as ROADMAP 2.5's test; D2 decided (k = 1.33, labelled; seismic only when defined) |
| #37 | Friction on operating cases (new step 2): contacts rechecked once friction is within 10% (was 1%), so the large export's T2 case settles (237/288, was 204 at the cap); the remaining gap is CAESAR's own friction tolerance (87–115% of μN); `lfea-friction-gap-recheck-check.mjs` |
| #36 | Obsolete checks removed: the 12 BM2/BM3 checks and their 13 helpers, `lfea-piping-phase-findings-check`, `lfea-bm4l-built-asset-check` and `scripts/retired/`, none in CI and none could pass here; restore any from `e8f2324` |
| #35 | Fast iterations (new step 1): sparse Cholesky without its O(n²) probes, and trial solves for the contact and friction iterations; every result bitwise unchanged; the large export's OPE case with friction 86 s (was about 33 minutes); `lfea-fast-iteration-check.mjs` |
| #34 | T2, T3 and hydrotest cases (step 4): W+T2+P1, W+T3+P1, WW+HP, each temperature at its own coefficient, hydrotest water without insulation; `lfea-accdb-other-conditions-check.mjs` (see the 2026-12-06 report) |
| #33 | Support friction (step 2, D1): CAESAR's friction law, secant iteration, on by default in weight cases, Model-tab switch; `lfea-support-friction-check.mjs` |
| #32 | Bourdon setting per model (step 1, D7): default TRANSLATION_AND_ROTATION, Model-tab control; `lfea-bourdon-setting-check.mjs` |
| #31 | ACCDB raw-unit audit (step 3): every raw ACCDB value through `source-raw-units.js`; spring rates in CAESAR's own stiffness unit for both formats (an ACCDB rate was refused, an InputXML one ten times too stiff); `lfea-accdb-raw-units-check.mjs` |
| #30 | ACCDB restraint gaps reached the solver 1000× too large (3 mm read as 3 m); node-by-node comparison of the large CAESAR export (see the 2026-12-04 report) |
| #29 | ACCDB: a CNODE anchor between coincident nodes is joined, carbon-steel thermal default covers 48 CAESAR steels, an element with a tee at each end is flexible at one; a large CAESAR export runs end to end |
| #28 | InputXML reducers inferred from a size change; declared reducers solved as ten cylinders |
| #27 | ACCDB generality: CAESAR's own restraint table, unread features named on import, unit fallback from the file's factors |
| #26 | BM4_L friction-free: ten-cylinder reducers on in production, tee branch checked at the centreline |
| #25 | This handover and `docs/NEXT-PHASES.md` |
| #24 | Roadmap 0.1: recovery refuses a code station at an unknown node again (B34-T14 in CI) |
| #23 | Runs kept across reloads (IndexedDB), restored as STALE, two-click Clear |
| #22 | Alpha readiness: badge, limitations, report-issue link, unload guard, one findings tally, mock data dev-only, version `0.1.0-alpha.1`, BM4_L e2e in CI |
| #21 | Code-check summary cards; Results load-case and report pickers |
| Earlier | Practical policy (labelled defaults), derived support loads, B31 sustained and expansion checks with B31J bends, reducers, tees and weldolets, active-set one-way supports and gaps, ACCDB on the Source tab, InputXML bend arcs, CAESAR back-calculated thermal strain, hanger design pass, specified displacements (InputXML), Model tab SVG |

Roadmap items done: 0.1, 0.4, 0.7, 1.3, 1.5, 1.6, 1.7 (BM4_L only), part of
4.7. Large parts of 2.1, 2.3 and 2.6 are delivered as labelled defaults (see
the policy doc). `docs/ROADMAP.md` keeps the original plan;
`docs/NEXT-PHASES.md` supersedes its ordering.

## 10. Known limitations (what the alpha band says)

- Results are NOT ENGINEER-REVIEWED.
- Support friction acts in the weight cases only (on by default since
  2026-12-04, with a Model-tab switch), on rigid translation supports; a
  coefficient on an anchor, spring or skewed support is named, not applied.
- No wind loads. Seismic runs only as CAESAR's uniform g-loads from an
  ACCDB, equivalent static (U1–U3 and the W+P1+T1 ± U combinations, since
  2026-12-07), without support friction (D8).
- Support friction can fail to settle under a large lateral load in a weight
  case: a support just past μN creeps out about 15% per solve and the case
  stops at the 60-solve cap, shown as `NOT_CONVERGED_SOLVE_CAP` with the last
  solved state (`docs/PRACTICAL_ANALYSIS_POLICY.md`, "Uniform g-loads").
  A fix was tried on 2026-12-07 and parked (owner: settle): no variant beat
  today's iteration on every large-export case; what was tried, the numbers
  and when to revisit are in the same section.
- The occasional check covers the seismic uniform-load cases only (since
  2026-12-07, step 5): SL + |combination − W+P1+T1 without friction| against
  1.33 Sh (D2), CAESAR's default ABS. No wind, no user-defined combinations
  (SRSS, scalar), and the expansion envelope takes the largest per-temperature
  range: ranges between two operating cases are not formed.
- Under B31.3-2018 Appendix D a reducer keeps B31J 2017's factors
  (`LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D`, conservative): Appendix D's
  reducer is unity, and no CAESAR 2018 run with a reducer is in hand. Every
  other fitting follows the edition chosen on the Source tab (since
  2026-12-11).
- No material database: Sc and Sh are typed in.
  - CAESAR-matched thermal strain exists for carbon and C-Mn steels only
    (48 CAESAR numbers, back-calculated on A106 B; since 2026-12-03).
  - Each check set covers one material.
- Not read yet:
  - uniform loads in force per length, wind loads, nozzle flexibility, and
    T4–T9 / P2–P9 (each named on import, see `accdb-unread-features.js`);
    ACCDB specified displacements and hangers are read since 2026-12-08;
  - a predefined spring hanger: neither CAESAR export holds its spring rate,
    so every hanger is designed as CAESAR would size it, and its own
    `CONST_EFF_LOAD`, `COLD_LOAD`, `HOT_LOAD` and `CNODE` are not used (an
    ACCDB names them);
  - InputXML uniform loads (no benchmark has them);
  - an InputXML reducer's own small-end wall, when the file has no reducer
    record (the next element's wall stands in);
  - mitred bends (treated as smooth).
- An ACCDB stops at import, with the reason, on an expansion joint, an
  element offset, a connected-node support (other than a rigid anchor between
  two nodes at the same point, which is joined), a restraint kind the solver does
  not model (snubber, rod, spring, rotation stop, bilinear), or a vertical
  axis other than Y.
- A UXML drawing (GLB-PCF 2.5 editor export, geometry only) is converted to
  InputXML on import (since 2026-12-11). Its sizes come from bore and
  schedule (ASME B36.10M, labelled), its material is carbon steel (another
  material stops at import), and T1, P1 and fluid come only from the
  drawing's own fields, else ambient, 0 and empty (labelled). Since
  2026-12-13 T2, T3 and the hydrotest pressure are read, and so are support
  friction, gaps, stiffness, one-way supports (along their direction unless
  `sense: -1`, labelled), skewed supports and spring hangers (designed by
  LFEA unless a rate and load are given). A flexible anchor, a one-way stop
  in the pipe frame, a P2 or P3 unlike P1, a support on a bend's curve or a
  drawing in two pieces stops at import. BM1 drawn in the editor's layout
  gives LFEA's BM1 stresses at all 138 checks
  (`scripts/lfea-uxml-phase2-check.mjs`); the editor's own drawings are not
  compared with CAESAR.
  What a drawing must carry for a complete analysis, and the gaps:
  `docs/UXML-IMPORT-GAP-ANALYSIS.md`.
- Compared with CAESAR on two real models only: BM1, and BM4 (as InputXML
  and as the ACCDB file BM4_L). A second ACCDB, BM_CII (CAESAR 11.00,
  outside the repo), runs end to end but is not compared with CAESAR.
- The model itself is not saved across reloads (runs are).

## 11. How to add a feature (recipe)

1. Read the policy doc row for the area. Decide the labelled default and
   its `sourceId` and reviewer string first.
2. Put the new logic in a new module under 300 lines. Don't grow
   `standalone-runtime.js`; pass collaborators in instead.
3. Seal anything that affects results into the record that owns it (raw
   batch, recovery batch, or a publication), so its hash changes when the
   basis changes.
4. Show the label where the value is used (status line, basis line or
   finding).
5. Add a `scripts/<name>-check.mjs` that asserts the behaviour, and the
   CAESAR comparison where one exists. Add it to `scripts/ci-checks.json`.
6. Update `docs/PRACTICAL_ANALYSIS_POLICY.md` (row plus evidence),
   `docs/ROADMAP.md` / `docs/NEXT-PHASES.md` status, and
   `LFEA_ALPHA_LIMITATIONS` if a limitation goes away.
7. Extend the e2e if the user journey changes: add to
   `e2e/lfea-standalone-real-model.spec.js`, which is imported by the CI
   spec.
8. Run the gate (section 4), push, open a PR, merge when green.

## 12. Gotchas

- **PowerShell 5.1 writes files badly.** `Set-Content -Encoding UTF8` adds
  a BOM, and it writes CRLF line endings. Write files with the editor tool,
  or with `[IO.File]::WriteAllText` and `UTF8Encoding($false)`, using LF.
- **`2>&1` on native commands** in PS 5.1 turns stderr into errors.
  Don't use it.
- **`Number(null) === 0`.** A null `arcFraction` read as chain position 0
  until PR #24. Guard nulls explicitly.
- **Timing.**
  - BM4_L solved in about 22 s in the browser before 2026-12-06 (not
    re-measured since the faster Cholesky), and a run record is about 2.1 MB.
  - The e2e's real-model test needs the 120 s describe timeout.
- **A reload shows a beforeunload dialog** when there is unsaved work.
  The e2e accepts it.
- **CAESAR conventions that bit before:**
  - ACCDB restraint codes are CAESAR's own RESTRAINT_TYPES table (1 ANC,
    2 X, 3 Y, 4 Z, 8 GUI, 9 LIM, 13–18 ±X/±Y/±Z …), not InputXML's
    numbering: code 3 is two-way Y, 14 is +Y, 4 is Z (InputXML 5).
    `accdb-restraint-type-correspondence.js` reads them by label.
  - Tee and bend in-plane is local `my` on the solved component frame, not
    the structural chord axes.
  - CAESAR EXP = OPE − SUS.
  - BM1's output is B31.3-2018.
- **ACCDB raw values keep the file's units.** An ACCDB source bundle says
  `lengthUnit: 'm'` because node coordinates are converted, but each child
  feature's `rawAttributes` (GAP, a reducer's DIAMETER2, ...) is in the file's
  own unit, recorded as `unitSystem.declared.length` ("mm."). Convert raw
  values with the factors in `source-raw-units.js` (formerly
  `restraint-spring-rate.js`): `sourceRawLengthToSiFactor`,
  `sourceRawForceToSiFactor`, `sourceRawStiffnessToSiFactor`. The ACCDB
  bundle carries them as `unitSystem.rawToSi`. Never use `lengthUnit` or an
  inline factor. Reading GAP against 'm' made every 3 mm gap 3 m until
  2026-12-04. The audit of every reader is in
  `docs/PRACTICAL_ANALYSIS_POLICY.md` ("ACCDB raw-unit audit").
- **CAESAR's stiffness unit is its own.** Spring rates are in `TRANS`
  (ACCDB) or `<TRANS_STIFF>` (InputXML), not force over length: BM1, BM4 and
  BM4_L are mm and N but N/cm for stiffness.
- **CAESAR's friction-free cases.** A model whose supports carry friction
  usually also has a friction-free copy of SUS and OPE (BM4 CASE 19/20, BM4_L
  CASE 6/5, the large export CASE 12/10). Compare LFEA with those until P1.1
  lands. Test: at supports that are +Y only, a friction-free case has zero
  lateral load. By that test the large export's seismic CASE 13–20 are
  friction-free too, so LFEA solves its uniform-load combinations without
  friction (D8, `LFEA_UNIFORM_LOAD_CASES_FRICTION_FREE`). Run the test before
  assuming a CAESAR case's friction setting.
- **The sparse Cholesky must stay bitwise identical.** Execution hashes are
  pinned across the checks, so `sparse-cholesky.js` may skip work but never
  reorder an operation. `lfea-fast-iteration-check` (FAST-01) compares it with
  the original algorithm, kept in the check.
- **The factorization cache key ignores spring values.** `compileSolverExecution`
  keys its cache on the stiffness state and which DOFs are free, not on support
  spring stiffnesses. Never pass one cache across solves whose support springs
  differ (the friction iteration's do). Each solve today makes its own.
- **CAESAR's friction forces are not exactly μN.** Its friction iteration
  stops on a 15% change in normal force, so at sliding supports its lateral
  force is 87–115% of 0.3 × its own vertical load. LFEA's is μN. Don't tune
  the law to match: an operating case with friction can't reach the
  friction-free pair's count (`docs/PRACTICAL_ANALYSIS_POLICY.md`, "Friction on
  operating cases").
- **Friction rechecks contacts at 10%.** `LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE`
  (sealed as `contactTolerance`). At 1% a creeping support kept the residual
  above it, and gaps the pipe had passed stayed open.
- **Per-solve support inputs reach Fa, Fl, Fv only through slots.** Friction
  springs and forces are not model constraints, so interface recovery sees
  their reactions only at the `supportInputSlots` the support publication
  passes (read from the sealed active-set record). A new per-solve input
  (like the hydrotest hanger lock) must be in that record, or derived support
  loads will leave it out.
- **The hydrotest hanger lock is a support spring, not a restraint.** It is
  added per solve of the hydrotest case only (`src/lfea/hydrotest-hanger-lock.js`),
  at CAESAR's rigid 1e12 lb/in, and the case drops the hanger's constant-effort
  load (`HCE-…`). A hanger on a node a rigid restraint already holds in Y is
  not locked: a support spring may not act on a held DOF.
- **A reducer drops every line load on it.** The ten-cylinder condensation
  replaces them with its own weight, always −Y. A new line load on a reducer
  (the uniform g-loads did) has to reach it as an acceleration:
  `reducerAccelerationG` in `inputxml-linear-element-authorities.js` sums
  gravity and each U vector with its sign, and `reducerGravityRequest` takes
  that as its direction and magnitude. `lfea-uniform-load-check` UNIF-02 fails
  without it.
- **An optional ACCDB table changes the model's identity.** The intake seals
  every table it is given, so `INPUT_UNIFORM` is read only when it has rows
  (`LFEA_ACCDB_OPTIONAL_MODEL_TABLES`); BM4_L's is empty and its identity and
  pinned hashes are unchanged. `MODEL_TABLE_NAMES` (11) is pinned by the
  anti-drift check: put a new optional table in `OPTIONAL_MODEL_TABLE_NAMES`.
- **A combination case is built from raw primitives.** A case record's
  `loadCase.primitives` are compiled (they carry `limitations`); reusing them
  in another case fails the primitive schema. `operatingBase` in
  `inputxml-linear-uniform-load-cases.js` takes the raw gravity, pressure and
  thermal lists.
- **Three action sources.** A B31 check reads one case (`SINGLE_CASE`), a
  range (`CASE_RANGE`, the range categories only) or an occasional increment
  (`OCCASIONAL_INCREMENT {sustainedCaseId, fromCaseId, toCaseId}`, OCCASIONAL
  only), all in `src/core/linear-piping-code-application/action-sources.js`.
  Anything that lists a check's cases uses `actionSourceCaseIds`; the
  anti-drift check pins the one subtraction. The application derives an
  occasional check's SL itself: a native occasional check never carries
  `sustainedStress`.
- **One pressure resolver per case.** The application resolves each check's
  pressure through its case's `createPressureStressResolver` (built once in
  `canonicalCases`). Calling `resolvePressureStressContribution` per check
  re-validates the whole physical case each time: checks × primitives. With
  three calls per occasional check that took BM4_L's code check with the
  seismic cases to 142 s (20 s now); on the large export it ran 25 minutes
  without finishing.
- **Comparing iteration speed-ups.** `createLfeaNativeExecutionAuthority({ trialSolves: false })`
  solves every iteration through the governed gateway: slower, same batch.
- **Allowables.** BM1 and BM4 leave `ALLOWABLESTRESS` at CAESAR's
  "not set" value (−1.0101). ASME tables are licensed, so LFEA ships none.
- **TopoFix Oracle hook messages** at session start or compaction concern a
  separate project (`D:\CodeD\oracle`). Don't act on them in LFEA work.
