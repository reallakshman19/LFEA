# LFEA handover report, 2026-12-11

This report covers what changed since `docs/HANDOVER-REPORT-2026-12-10.md`,
for whoever picks up LFEA next. Read `docs/HANDOVER.md` first. It covers
setup, the gate, the guards and the architecture.

Step 1 of `docs/NEXT-3-STEPS-2026-12-10.md` is merged (PR #46). The owner
also asked for a new feature outside that plan: geometry import from the
GLB-PCF 2.5 editor as UXML (PR #47). Section 6 sets out the three tasks
suggested next. They replace the remaining steps of the 2026-12-10 plan,
whose steps 2 and 3 carry over as tasks 2 and 3.

## 1. Where things stand

| Item | State |
|---|---|
| `main` | `038a444` (PR #47, merged 2026-12-11). Both PR checks passed. The CI and Pages runs on `main` itself were in progress when this report was written. |
| Live site | https://reallakshman19.github.io/LFEA/ deploys from `main` on every push. Its last finished deploy (`e217097`, step 1) passed. |
| Version | `0.1.0-alpha.1`, still untagged. The release is task 2 and needs D9. |
| CI list | 293 entries in `scripts/ci-checks.json`. This period added two: `lfea-b31-edition-factors-check` and `lfea-uxml-import-check`. The full local gate passed on both PR heads, with ESLint at 0 errors (107 warnings, unchanged) and Playwright 3 of 3. |
| Branches on origin | 48. 46 are merged. The two stale unmerged ones from 2026-11-26 are unchanged: `feature/unilateral-active-set` and `handover/2026-11-26`. Delete branches only with the owner's yes (task 2 lists this). |
| Local-only CAESAR checks | The three large-export scripts have still not been re-run since 2026-12-08; they need a 12 GB heap. Step 1 left the default path unchanged bit for bit (section 3), so their figures should not move. Task 2 re-runs them first. |
| Owner decisions open | D9 (release), needed by task 2. D4 (material data), needed by task 3. D10 (an ACCDB hanger's `CONST_EFF_LOAD`), with no task yet. D3, D5 and D6 are unchanged. Task 1 needs no decision. |
| External repo | The GLB-PCF editor is cloned read-only at `D:/CodeE/_cache/ext/GLB-PCF-2.5-Editor`, at commit `c9b0020`. The UXML fixtures were written by that commit's export code. |

## 2. What was merged

| PR | Date | What | Evidence |
|---|---|---|---|
| #45 | 12-10 | Handover 2026-12-10 and the next three steps. | — |
| #46 | 12-11 | **Step 1: the chosen B31.3 edition sets every fitting factor**, not only bend flexibility (`src/lfea/practical-b31-edition-factors.js`). The code check takes the edition from the sealed bend-factor authority the run already carries, so the two cannot disagree. Under 2018 Appendix D, bends and three-leg welding tees take max(0.75 i, 1). A reducer keeps B31J 2017's factors (`LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D`), because Appendix D's reducer is unity and no 2018 CAESAR run with a reducer is in hand. Every status line names its factor basis. | `lfea-b31-edition-factors-check` (EDN-01 to 05). `lfea-b31-sustained-caesar-comparison` now chooses 2018 the way the app does. |
| #47 | 12-11 | **UXML geometry import** (owner request). A `.uxml` from the GLB-PCF 2.5 editor is converted to CAESAR InputXML on the Source tab and imported as one (`src/core/geometry/adapters/uxml-*.js`, `src/workspace/lfea-uxml-source.js`). Labelled defaults: `LFEA_UXML_PIPE_SIZE_B36_10M`, `LFEA_UXML_CARBON_STEEL_A106B`, `LFEA_UXML_PROCESS_DEFAULTS`. `docs/UXML-IMPORT-GAP-ANALYSIS.md` lists what a drawing must carry for a complete analysis. | `lfea-uxml-import-check` (UXM-01 to 07), on three fixtures written by the editor. |

### 2.1 The UXML import, in more detail

- **Path.** UXML → CAESAR InputXML text → LFEA's existing InputXML intake. Pre-flight, bend arcs, reducers, tee factors, the restraint classifier, the solve and the B31.3 check are all the code a CAESAR export goes through. No analysis code changed.
- **Axes.** The editor draws Z up; the InputXML puts Y up: X = x, Y = z, Z = −y.
- **Elbows.** The editor writes them two ways. The route tool runs pipes corner to corner, with the elbow laid over them. PCF-style models stop each pipe at the elbow's end points. Both become a CAESAR bend at the corner, with radius = tangent length / tan(θ/2), and give identical InputXML (UXM-02).
- **Supports.** These become ANC, +Y (rest), X/Y/Z, GUI and LIM, each with CAESAR's resolved cosines. LFEA reads a typed restraint's direction from its cosines only (see section 4). A guide on a vertical pipe becomes two-way X and Z.
- **What stops at import, with the reason:**
  - a material that is not carbon steel;
  - a spring, a gap or a finite stiffness;
  - a one-way support other than a rest;
  - a support off the pipe, or on a bend's curve;
  - a drawing in more than one piece;
  - a field value that cannot be read.

## 3. Against CAESAR, today

| Model | Path | Result |
|---|---|---|
| BM1, B31.3-2018 as CAESAR ran it | Source tab: 2018 Appendix D, no smooth-90° correction, Bourdon off | 30 ends; 29 within 1% of CAESAR's sustained stress, the worst 1.033%. Every bend end within 0.2%. Before step 1, bends read up to 21% high on the app's own path. |
| BM4_L (ACCDB) and BM4 (InputXML), default edition | unchanged | Every published stress is identical bit for bit, before and after step 1: 3848 checks on BM4_L with U1–U3, plus BM4 and BM1. The 2026-12-10 figures stand (that report, section 3.1). |
| The large export | local only | Not re-run (12 GB). 2026-12-10's section 3.3 still holds. |
| UXML drawings | — | No UXML model has been run in CAESAR. The only analytic check is a pipe fixed at both ends under its own weight: the anchor stress equals wL²/12Z (5.9593 MPa) to the printed digits. |

## 4. Lessons from this period

- **InputXML restraint direction comes from the cosines, not the type.** The classifier (`inputxml-feature-inventory-restraints.js`) reads XCOSINE/YCOSINE/ZCOSINE for every type but the anchor. CAESAR writes them resolved: a guide horizontal and square to the pipe, a limit stop along it, `+Y` as (0, 1, 0). Any generated InputXML must do the same, or the pre-flight blocks with `MODEL_RESTRAINT_DIRECTION_INVALID`.
- **Text restraint labels avoid the numeric correction.** `TYPE="+Y"` or `"GUI"` resolves straight to the canonical code. Numeric codes go through the seven-row CAESAR export correction table.
- **An element anchored at both ends has nothing to solve.** The pre-flight blocks with `SOLVER_FREE_PARTITION_EMPTY`, so a test beam needs interior nodes.
- **Published stresses are in Pa.** `codeResult.calculatedStress` is in Pa, not MPa.
- **A value that fails to parse must not read as missing.** `Number("10 BARG")` is NaN. A converter that skips NaN fields silently puts its labelled default where the drawing gave a value. A field that is present but cannot be read now stops the import with its name.
- **Keep new source files out of the tree while the local gate runs.** Some checks scan `src/`. Work in the scratchpad until the gate ends.
- **A pass mark kept with too few digits looks like a regression.** The BM1 mark "1.03%" was 1.033 rounded. It is now kept at 3 dp. Raising the printed precision is not lowering a mark.

## 5. Open findings and risks

1. **No UXML model is compared with CAESAR.** Task 1's acceptance proposes BM1 rebuilt as a drawing, checked against BM1's own InputXML run.
2. **A rest runs as two-way**, as it does for every model (`MODEL_RESTRAINT_UNILATERAL_UNSUPPORTED`, a named approximation). A drawn line with rests that lift off would show it.
3. **The UXML schema can drift.** The converter reads `uxml-topology-v1`, and the fixtures are pinned to editor commit `c9b0020`. If the editor changes its export, re-generate the fixtures (`benchmarks/LFEA/UXML/README.md`) and re-run the check.
4. **Process data in UXML is thin.** The editor has no first-class temperature, pressure, hydrotest or corrosion field (gap analysis, "Process conditions"). Until it has, a drawn line gets only the weight case unless the user adds the fields by hand.
5. **The large export has not been re-run** since 2026-12-08. That is the first item of task 2.
6. Carried from 2026-12-10, unchanged:
   - the reducer-SIF gap, which waits for a CAESAR run with r2 and L2 set;
   - the large-export moment increments;
   - D10;
   - the parked friction method;
   - ESLint's 107 warnings.

## 6. The three suggested next tasks

Each task is its own branch and PR, following `docs/HANDOVER.md` section 11. Task 1 needs no owner decision and can start now. Tasks 2 and 3 carry steps 2 and 3 of `docs/NEXT-3-STEPS-2026-12-10.md`, whose full "Do" lists still apply.

### Task 1: UXML phase 2, every load case and the full support set from a drawing (S–M, no decision needed)

**Why.**
- A drawn line runs only the cases its fields allow. LFEA already runs T2, T3 and the hydrotest, and handles support friction, gaps, finite stiffness, one-way supports and spring hangers (designing the hangers itself).
- The converter writes none of these, and refuses the supports.
- `docs/UXML-IMPORT-GAP-ANALYSIS.md` items 1 and 2 cover this.

**Do.**
1. **Process data in the converter:**
   - read `TEMPERATURE-2`, `TEMPERATURE-3` and `HYDRO-PRESSURE` (with the same unit-word handling) and write TEMP_EXP_C2/C3 and HYDRO_PRESSURE;
   - add the matching labelled defaults when they are absent.
2. **Supports:**
   - `friction` (μ) on a restraint row → FRIC_COEF;
   - `gap` in mm → GAP;
   - `stiffness` in N/mm → STIFFNESS;
   - a signed direction (`+X`, `-Z` …) on a one-way row → that CAESAR type;
   - kind HANGER/SPRING → a CAESAR hanger record, for LFEA's hanger design;
   - a CUSTOM vector → skewed cosines.

   LFEA's own pre-flight then names each approximation (a gap as closed, a one-way support as two-way), as it does for CAESAR models.
3. **Hand the editor side over.** Turn the gap analysis's field list into an issue or spec in the editor repository: first-class T1–T3, P1, hydro and corrosion on the line spec; resolved `odMm`/`wallThicknessMm` always exported; units on `gap` and `stiffness`; signed one-way rows; `friction`; `Units.verticalAxis`. Create the issue only with the owner's yes.

**Acceptance.**
- **CI, round trip:** BM1 rebuilt as a UXML drawing gives the same sustained and expansion stresses as BM1's own InputXML run, within 0.5%. Build the drawing with a small script, and keep the script and the drawing in `benchmarks/LFEA/UXML`.
- **CI:** a heated pipe anchored at both ends gives an axial force of E·A·α·ΔT at LFEA's own α.
- **CI:** a drawn hanger is designed to the weight it carries when rigid, as `lfea-accdb-hanger-check` does for an ACCDB.
- **CI:** with `HYDRO-PRESSURE` set, the hydrotest case exists.
- The existing UXM checks and every pass mark are unchanged.

### Task 2: the large-export re-run, hygiene and the v0.2.0-alpha release (S–M, 🔒 D9)

This is step 2 of `docs/NEXT-3-STEPS-2026-12-10.md`, unchanged, plus:
- the release notes now also name step 1 (BM1 on the app's own 2018 path) and the UXML import;
- the branch clean-up now covers the 46 merged branches on origin as well as the two stale ones. It needs the owner's yes.

**Order.**
1. Large export first, alone and detached, with a 12 GB heap.
2. `npm audit`.
3. The Node 24 workflow actions.
4. Accessibility, with an axe check.
5. Stale guards.
6. Branches.
7. Bump to `0.2.0-alpha.1`, tag and write the notes.

**Acceptance.** As written there: figures recorded, no high-severity audit finding left unnamed, no Node 20 warning, axe clean, the gate passes, and the tag, `package.json` and the live site agree.

### Task 3: allowables and thermal basis per material (L, 🔒 D4)

This is step 3 of `docs/NEXT-3-STEPS-2026-12-10.md`, unchanged. It also lifts the UXML import's carbon-steel-only rule: once a library material carries its α, the converter can pass a `MATERIAL-NUMBER` or library key instead of stopping. Add that to the task's acceptance:

- **CI:** a two-material UXML drawing runs each material against its own allowables.

**The recommended D4** is unchanged: ACCDB values where set, then a user library, then typed values. Ship no ASME tables.

## 7. Owner decisions

| # | Decision | Needed by | Recommendation |
|---|---|---|---|
| D9 | Release Phase 1 as v0.2.0-alpha | Task 2 | Yes, now: step 1 and the UXML import are merged. Version `0.2.0-alpha.1`, tag `v0.2.0-alpha.1`. |
| D4 | Material data source (ASME tables are licensed) | Task 3 | ACCDB values where set, then a user library, then typed values. Ship no tables. |
| D10 | What an ACCDB hanger's `CONST_EFF_LOAD` holds | No task | Leave it named and unused until a model with a predefined hanger and its CAESAR output is in hand. |
| — | May the editor-side spec be filed as an issue in the GLB-PCF editor repository? | Task 1, item 3 | Yes. It turns the gap analysis into work the editor can schedule. |

## 8. How to pick up

1. `git checkout main && git pull`. Read `docs/HANDOVER.md`, then this report.
2. For task 1:
   - read `docs/UXML-IMPORT-GAP-ANALYSIS.md` and `src/core/geometry/adapters/uxml-to-inputxml.js`;
   - run `node scripts/lfea-uxml-import-check.mjs` (about 20 s);
   - to see a drawing in the app, start `lfea-dev` (`.claude/launch.json`, port 5188), open `/LFEA/lfea.html` and import `benchmarks/LFEA/UXML/editor-route-L.uxml` on the Source tab.
3. Re-generate the UXML fixtures only from the editor repository's own export code. `benchmarks/LFEA/UXML/README.md` says which, and what each fixture holds.
4. The gate: commit, then `node scripts/run-ci-checks.mjs`, `npx eslint .` (0 errors) and Playwright (`PLAYWRIGHT_BROWSER_CHANNEL=msedge`, `PLAYWRIGHT_SERVER_PORT=5201`). Afterwards run `git checkout -- reports/`. Port 5199 belongs to another project; leave it alone.
