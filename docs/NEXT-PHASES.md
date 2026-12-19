# LFEA: the next three coding phases

> **2026-12-04:** the next five coding steps, in order, are in
> `docs/NEXT-5-STEPS.md`. They come before the rest of this plan: a
> per-model Bourdon setting, then support friction (P1.1).
> **2026-12-05:** both are done; P1.1's status is below. Step 3 (ACCDB raw
> units) and step 4 (ACCDB T2, T3 and hydrotest cases) are done too.
> **2026-12-06:** the next five steps are in `docs/NEXT-5-STEPS-2026-12-06.md`:
> faster friction iterations, friction on operating cases, open items, then
> uniform g-loads and the occasional check (P2.1, P2.2).
> **2026-12-08:** all five are done (PRs #35–#40). The next five are in
> `docs/NEXT-5-STEPS-2026-12-08.md`: ACCDB displacements and hangers (P1.2),
> the residual mismatches (P1.4), hygiene and the v0.2.0-alpha release
> (P1.5), then materials (P2.3). New decision D9 (the release) is listed there.
> **2026-12-10:** steps 1–3 are done (PRs #42–#44). The next three are in
> `docs/NEXT-3-STEPS-2026-12-10.md`: the chosen B31.3 edition applied to
> every factor, then the large-export re-run, hygiene and the v0.2.0-alpha
> release (P1.5, D9), then materials (P2.3, D4). New decision D10 (an ACCDB
> hanger's `CONST_EFF_LOAD`) is listed there.
> **2026-12-11:** step 1 is done: the chosen B31.3 edition now sets every
> fitting factor, so BM1 matches CAESAR's 2018 run on the app's own path.
> **2026-12-11 (owner request, outside the plan):** UXML geometry import.
> A drawing from the GLB-PCF 2.5 editor is converted to InputXML on the
> Source tab (`src/core/geometry/adapters/uxml-*.js`); see the policy row
> "No way in for geometry drafted outside CAESAR".
> **2026-12-11 handover:** the next three tasks are in section 6 of
> `docs/HANDOVER-REPORT-2026-12-11.md`: UXML phase 2 (every load case and
> the full support set from a drawing; no decision needed), then the
> release (D9), then materials (D4).
> **2026-12-13:** D9 approved by the owner (release `v0.2.0-alpha.1`). Task 1
> (UXML phase 2) is done: a drawing now carries T2, T3, the hydrotest and the
> full support set, and BM1 drawn in the editor's layout matches BM1's own
> InputXML at every check (`lfea-uxml-phase2-check`).
> **Phase 1's release is `v0.2.0-alpha.1`** (task 2, prepared 2026-12-13,
> PR #51; `docs/RELEASE-NOTES-v0.2.0-alpha.1.md`). The tag goes on that
> PR's merge commit. P1.5 is done; see its status
> below. The large-export re-run was not possible (memory) and stays first
> for the next session that has 12 GB free. Next: materials (P2.3, D4).

Written 2026-11-30, at `main` = `45b14d2` (v0.1.0-alpha.1). This plan
supersedes the ordering in `docs/ROADMAP.md`; that file stays as the
original inventory. Start with `docs/HANDOVER.md`, which covers setup, the
gate, the guards and the architecture.

**Goal, unchanged:** a piping engineer imports a real CAESAR II model, runs
the standard load cases, and gets trustworthy support loads and B31.3 code
stresses, with evidence, in one app.

**Why this order:**
1. Accuracy against CAESAR is what alpha testers judge first. The largest
   gap left is support friction.
2. Code-check completeness comes next: occasional loads, combinations and
   materials.
3. Engineer-facing deliverables and speed come last. They are worth most
   once the numbers can be trusted.

Each phase ends in a release tag: `v0.2.0-alpha`, `v0.3.0-alpha`, `v0.4.0-beta`.

Sizes: S ≤ 1 day, M 2–5 days, L 1–3 weeks. **🔒** = needs an owner
decision before work starts (listed at the end).

---

## Phase 1 — Close the CAESAR accuracy gap (≈ 3 weeks, → v0.2.0-alpha)

**Done when:**
- BM4 InputXML sustained matches CAESAR **CASE 17, which carries
  friction**, about as well as it matches the friction-free CASE 19 today.
- The SUS displacement band is back near 1.0 (it is 1.20–1.28 now).
- No limitation in the alpha band is left that a reader of the model file
  could fix.

### P1.1 Support friction — L 🔒(D1)

**Status (2026-12-05): done** (`docs/NEXT-5-STEPS.md` step 2 has the results).
D1 = on in every weight case, with a Model-tab switch. The iteration is a
secant iteration on CAESAR's friction law, with its default friction
stiffness and Anderson's acceleration, at most 60 solves per case, not the
rigid stick-then-slip design below. The acceptance below is met; step 2's
added large-export acceptance is met in SUS and 13 support values short in OPE
(247 of 288, asked 260). Derived support loads include the friction force since 2026-12-06, and
`lfea-m047-stage2-friction` is re-pinned (metadata only) and in CI (step 3 of `docs/NEXT-5-STEPS-2026-12-06.md`).

- **Before (to 2026-12-04).** `GENERIC_APPROX_FRICTION_IGNORED`: supports slide freely, and
  the count is recorded in `unilateral-active-set.js`. This is BM4's
  largest sustained error. For example, node 20030 moves −0.58 mm in Z
  here, while CAESAR holds it with FX −2086 N of friction. BM1's
  expansion differs at nodes 70 and 80 for the same reason.
- **What failed before.** A stick spring with CAESAR's default
  1,000,000 lb/in stiffness, plus slip by return mapping, did not converge
  on BM4.
- **Design: a force-based Coulomb iteration.** It is nested after the
  normal-contact active set and uses the solver's existing constraint API.
  1. Converge the one-way and gap active set as today. Normal loads N
     come from that state.
  2. Start every in-contact support with μ > 0 (CAESAR `FRIC_COEF`) in
     **STICK**: its tangential DOFs are held, as an added rigid restraint
     in the support's sliding plane.
  3. Solve. For each STICK support, the tangential reaction is T. If
     |T| > μN, switch it to **SLIP**: release the tangential hold and
     apply a nodal force μN opposite the trial slide direction (along T,
     in the sliding plane).
  4. Re-solve. A SLIP support whose slide reverses against its applied
     force goes back to STICK. Recompute N after each pass (it moves
     when friction moves the pipe). This is a fixed point on N, with
     under-relaxation of 0.5 if it oscillates.
  5. Stop when the state set and N agree within 1e-6 relative. Stop at a
     cap of 30 solves per case; at the cap, publish the last state with a
     status, never a block (the policy rule).
- **Sealing.** The record goes into the raw execution batch hash next to
  the active-set record (schema `lfea-support-friction/v1`). Per case it
  holds: status, solve count, STICK/SLIP per support, μ, N, T.
- **Labels.** `sourceId: LFEA_SUPPORT_FRICTION_COULOMB_ITERATION`,
  reviewer `NOT ENGINEER-REVIEWED (LFEA support friction)`. The status
  line reads: "friction applied at K supports: S stick, L slip; …".
- **Which cases (🔒 D1).** Recommended default: friction in every
  weight-bearing case (W, WP, WPT/WT). EXP stays OPE − SUS, as CAESAR does
  when friction is on. The Model tab gets a toggle that sets the friction
  multiplier to 0, to reproduce CAESAR's friction-free pairs (BM4 CASE
  19/20, BM4_L CASE 6/5).
- **Files.**
  - Split `src/lfea/unilateral-active-set.js` (357 lines) first:
    candidates, iteration and label into separate modules.
  - New `src/lfea/support-friction.js` (under 300 lines).
  - Read μ where the restraint adapters already detect it. The
    `GENERIC_APPROX_FRICTION_IGNORED` source is in the InputXML/ACCDB
    restraint path; `src/workspace/lfea-pipeline-layout-grid.js` also
    names it.
  - Derived supports (`derived-support-authority.js`) must report the
    friction force as part of the support action.
- **Checks.**
  - New `scripts/lfea-support-friction-check.mjs`:
    - a single span on a sliding support, a closed-form stick/slip
      threshold check;
    - the record is sealed, and tampering with it is refused;
    - the cap path publishes the last state.
  - Extend `lfea-bm4-cii-output-comparison-check.mjs` with a CASE 17
    comparison and its own pass marks.
  - Review `lfea-m047-stage2-friction` (a known failure: its L5 execution
    hash changed) and the pinned `m047-friction-migration-baseline.json`.
    Bring it into CI if it can be re-pinned honestly. **Done 2026-12-06:** the
    change is the absolute force-equilibrium floor; rows identical; re-pinned, in CI.
- **Acceptance:**
  - BM4 SUS vs CASE 17: within-5% counts at least the CASE 19 levels in
    the policy doc. Node 20030 Z displacement is within 0.05 mm of CAESAR.
  - BM4_L with the multiplier at 0 is unchanged; the existing parity pass
    marks still hold.
  - BM1 expansion displacement ratio is above 0.99 (0.968 now).
- **Risk.** Friction makes the result depend on load order. CAESAR solves
  each case from zero, and LFEA must too (no carry-over between cases).

### P1.2 ACCDB specified displacements — M

**Status (2026-12-08): displacements done** (step 1 of
`docs/NEXT-5-STEPS-2026-12-08.md`): `INPUT_DISPLMNT` read as an optional
table, D1–D3 paired with T1–T3 for both formats, the acceptance below met in
`lfea-accdb-displacement-check`. **Hangers done 2026-12-08** (step 2):
`INPUT_HANGERS` read as an optional table into CAESAR-named HANGER records,
designed as CAESAR would size them (neither export holds a spring rate);
`lfea-accdb-hanger-check`.

- InputXML `DISPLACEMENTS` are read (`inputxml-specified-displacement.js`);
  ACCDB displacements are not. Since 2026-12-03 they are at least named:
  `ACCDB_DISPLACEMENT_NOT_APPLIED` (CONDITIONAL) lists the elements, from
  `DISP_PTR` / `NUMDISP` (`accdb-unread-features.js`). Reading them needs
  `INPUT_DISPLMNT` in the model tables, which changes the ACCDB model identity
  and the eleven-table contract its anti-drift check pins. The same applies
  to ACCDB hangers (`INPUT_HANGERS`), the next ACCDB gap after this one.
- Read the ACCDB displacement table in the ACCDB intake, mapped to the
  same prescribed-slot records. D1 moves with T1; vectors 2–9 are counted.
  Keep the same `sourceId` family.
- **Acceptance:** a new check builds a BM4_L variant with an anchor
  expressed as a zero displacement and reproduces the anchored solution
  exactly. A 5 mm D1 moves the node in OPE and not in W, as in the
  InputXML check.
- Remove "specified displacements" from the ACCDB line of
  `LFEA_ALPHA_LIMITATIONS`, and the finding for a model whose displacements
  are all read.

### P1.3 InputXML reducers inferred from a size change — M

**Done 2026-12-03** (`src/core/geometry/adapters/inputxml-reducers.js`,
`scripts/lfea-inputxml-reducer-inference-check.mjs`). The rule finds exactly
CAESAR's four BM4 reducers (and BM1's 20-30). 7 of the 8 BM4 reducer ends are
within 1% of CASE 19. The eighth, 20220-20230 J, stays 20% low: CAESAR's
reducer wall there (12.7 mm) is not in the InputXML. Other ends move a little
because the reducers are now solved as ten cylinders: against CASE 19 the
non-bend ends within 5% go 123 → 127 of 128. Evidence in
`docs/PRACTICAL_ANALYSIS_POLICY.md`, "InputXML reducers inferred from a size
change". The plan as written:

- BM4's InputXML export drops CAESAR's reducer records. Its 4 reducer
  ends are checked as plain pipe; the worst is 22000-22010 J at 29.7%,
  where the BM4_L database version is 0.9%.
- **Default.** An element whose OD differs from its neighbour's at a
  shared node, with no reducer record, is a concentric reducer from the
  incoming size to the outgoing size. It gets B31J Table 1-1 factors and
  the labelled r2 and L2 defaults already used for ACCDB reducers.
  `sourceId: LFEA_REDUCER_INFERRED_FROM_SIZE_CHANGE`.
- **Investigate first:** for each of the 4 BM4 cases, which element
  CAESAR treats as the reducer. Compare BM4_L's reducer records with the
  InputXML elements.
- **Acceptance:** those 4 BM4 InputXML ends land within 5% of CAESAR, and
  no other end moves.

### P1.4 Two residual mismatches — S each (investigation first)

**Done 2026-12-09** (step 3 of `docs/NEXT-5-STEPS-2026-12-08.md`):
- 20700 takes CAESAR's two-leg welding-tee SIF, a labelled default.
- BM1 48–50: the moment was friction. On CAESAR's basis, two LFEA defects
  were left and are now fixed: the I-end axial sign, and checking arc chords
  on the arc's own axes. BM1 now lands within 1.03% of CAESAR at CAESAR's
  2018 index. Since 2026-12-11 the app applies that index itself when
  B31.3-2018 is chosen (step 1 of `docs/NEXT-3-STEPS-2026-12-10.md`).

- **BM4_L 20700.** A bend runs into a two-leg tee. CAESAR uses 1.5737 both
  ways; LFEA keeps the bend SIF, and expansion there is 17.2% / 36.3% off.
  Find CAESAR's rule for a two-leg tee and adopt it as a labelled default.
- **BM1, nodes 48–50.** The moment next to the bend is about 2.8× CAESAR's.
  Compare the bend retopology and the restraint at 50 against CAESAR's
  element list. The fix may be in geometry, not code.

### P1.5 Hygiene carried from Phase 0 — S each

- **0.3:** update stale guards (the `b3.6` import path, the model-health
  source set, step guidance). Each fixed check joins `ci-checks.json`.
- **0.5:** `npm audit fix` for fast-xml-parser, and choose the xlsx
  replacement (exceljs, or the SheetJS CDN build) before P3.4 needs it.
- **0.6:** the tab bar becomes a real `tablist` with `aria-selected`;
  label the 6 unlabelled inputs. Add an axe check.

**Status 2026-12-13: done.**
- 0.3: 41 scripts outside CI triaged; three join CI, the rest are retired
  with their reasons, and four are left open
  (`docs/STALE-GUARDS-2026-12-13.md`).
- 0.5: `npm audit fix` cleared 15 of 16 findings. The xlsx replacement is
  the SheetJS CDN build: the same API, with both advisories fixed.
  It goes in with P3.4. Until then, LFEA only writes workbooks, and both
  advisories are in reading.
- 0.6: the tablist, the labels, and an axe-core check in the browser
  journey (`e2e/lfea-standalone.spec.js`).
- The CI actions' move to Node 24 is ready on branch `ci/node24-actions`.
  It waits because `lfea-standalone-main-sync-check` refuses workflow
  changes in a PR unless they are authorised.

---

## Phase 2 — Complete the B31.3 code check (≈ 3–4 weeks, → v0.3.0-alpha)

**Done when:**
- A model with wind or seismic loads gets occasional checks.
- Every material in a model is checked against its own allowables.
- Load-case combinations and envelopes are shown, each with CAESAR
  evidence where a benchmark exists.

### P2.1 Occasional loads — L 🔒(D2, D3)

**Status (2026-12-07): uniform g-loads from an ACCDB done** (step 4 of
`docs/NEXT-5-STEPS-2026-12-06.md`): U1… in g read, Un-alone and W+P1+T1 ± U
cases built and solved without friction (D8), and compared with the large
export's CASE 13–20, which also answers D3's benchmark gap. **The OCC check
done 2026-12-07** (step 5): SL + |W+P1+T1 ± U − W+P1+T1 without friction|
against 1.33 Sh (D2), CAESAR's default ABS; the increment's element end
moments compared with the large export's CASE 13–20 − CASE 10. Left: wind,
InputXML uniform loads and force-per-length vectors.

- **What exists.** The engine already has an `OCCASIONAL` category
  (`src/core/linear-fea-b31-code-engine/categories.js`). It requires a
  declared occasional factor (`CODE_ENGINE_OCCASIONAL_FACTOR_NOT_DECLARED`).
  The load-case contract has `EQUIVALENT_STATIC_CLASSES = ['WIND', 'SEISMIC']`.
- **What is missing.** No adapter reads CAESAR's uniform loads (g-factors)
  or wind data, and no case set builds an OCC case.
- **Plan:**
  1. Read CAESAR uniform loads (U1…, in g) and wind (shape factor plus
     pressure, or a pressure-vs-elevation profile) from InputXML and ACCDB
     into equivalent-static load primitives.
  2. Build OCC cases as CAESAR does: a load case per direction (U1, WIN1…),
     then OCC = SUS + |occasional| as a scalar combination (P2.2).
  3. Check each OCC case against B31.3 302.3.6: SL + SO ≤ k·Sh, with
     labelled default k = 1.33 (`NOT ENGINEER-REVIEWED`).
- **Benchmark gap (🔒 D3).** No benchmark here has occasional output.
  Ask the owner for a CAESAR run of BM4_L with U1 = 0.1 g in X and Z (or
  any model with wind), as ACCDB plus an output report. Until then,
  acceptance is closed-form: a cantilever under a g-load checked against
  hand calculation.
- Remove "No occasional loads" from the alpha band. (Done 2026-12-07: it now says seismic only, no wind.)

### P2.2 Load-case combinations and envelopes — M

**Status (2026-12-07): the combinations the code check needs are done**
(step 5 of `docs/NEXT-5-STEPS-2026-12-06.md`): algebraic (EXP = OPE − SUS,
and the occasional increment OCC − twin, as action sources), ABS (SL + the
increment, in the code engine) and a sealed expansion envelope (max over
T1–T3 per code point). Left: user-defined combinations (SRSS, scalar), min /
max envelopes on Results and per support, and ranges between two operating
cases.

- Reuse `src/core/linear-piping-multicase-application` (roadmap 2.4).
- **Combination methods:** CAESAR's ALGEBRAIC (displacement and force
  vectors summed; used for EXP = OPE − SUS) and SCALAR, SRSS and ABS
  (used for OCC).
- **Envelopes:** max, min and absolute max per node, support and code end,
  keeping the governing case's identity. Recovery already folds envelopes
  (`foldRecoveryEnvelope`).
- Show them on Results and Code checks: governing case per end, and a
  per-support max/min table.
- **Acceptance:** for BM4_L, the CAESAR EXP derived by combination
  equals the current OPE − SUS path to 1e-9.

### P2.3 Material library, allowables and multi-material checks — L 🔒(D4)

- **Today:** Sc and Sh are typed in, one check set covers one material, and
  CAESAR-matched thermal strain exists for carbon and C-Mn steels only
  (back-calculated on A106 B; any other material gets no T1 case).
- **Recommended source order:**
  1. Allowables stored in the CAESAR ACCDB, where set (not the −1.0101
     "not set" value).
  2. A user material library: JSON (material, temperature → Sc, Sh, α,
     E). It is imported once, sealed with a SHA-256 and kept in IndexedDB
     next to the runs.
  3. Typed values as today.
  LFEA ships no ASME tables (they are licensed; D4 decides this).
- **One check set per material**, each with its own Sc, Sh and thermal
  basis. The status line lists the materials and their sources.
- **Acceptance:** a two-material variant of BM4_L checks both materials
  with their own allowables. The CAESAR comparison scripts are unchanged
  for single-material models.

### P2.4 Remaining fittings — M

- **Mitred bends:** use the B31J mitre SIF where CAESAR marks a bend as
  mitred (MITER points > 1). Today mitred bends are treated as smooth.
- **Sweepolet and fabricated tee:** B31J equations where the factor
  calculator can implement them. Otherwise keep i = 1, counted as today.
- Each fitting gets a labelled `sourceId` and a CAESAR SIF check where
  benchmark data exists.

---

## Phase 3 — Engineer-facing deliverables and speed (≈ 3–4 weeks, → v0.4.0-beta)

**Done when:**
- An engineer can see the deflected shape and read results in engineering
  units.
- They can export a one-click calculation package.
- They can analyse BM4_L without the page freezing.

### P3.1 Deflected-shape view — L

- The Model tab already draws the piping SVG (`model-review-views.js`).
  The scene builder in `src/workspace/lfea-svg/` is inherited but not
  wired in (`docs/UNWIRED_MODULES.md`).
- Add a Results sub-view:
  - the undeformed model in grey and the deformed model coloured by
    displacement magnitude;
  - a load-case picker (reuse the Results picker) and a scale (auto, with
    a typed override, shown as "× N");
  - support markers coloured by state (active, lifted off, gap closed,
    stick, slip);
  - node labels on hover.
- Data comes from the CURRENT recovery batch only. It is never smoothed
  (section 9.1 of the recovery contract).
- **Acceptance:** the real-model e2e asserts the deformed path exists for
  BM4_L OPE, and that the scale label and the lifted-off markers match the
  run record.

### P3.2 Units and formatting — M

- Defaults: mm, N, N·m, MPa, °C, rounded to 4 significant figures, with
  raw values available on demand.
- A unit switcher (SI / US customary), saved as a preference through
  `persistence.js`, which is preferences-only.
- **Acceptance:** no raw float strings in the default views (an e2e
  assertion), and CSV export keeps full precision.

### P3.3 Results usability — M

- Filter and sort by node, element and case.
- Highlight the governing values (the highest code ratio and the largest
  support load per direction).
- Jump from a code-check row to the element on the model view.

### P3.4 Calculation package export — M 🔒(D5)

- One click produces a report with:
  - source identity (file name and SHA-256);
  - every assumed basis with its `sourceId` and label;
  - the limitations;
  - the cases, displacements, support loads and code check (governing
    first);
  - the run ID and dossier hash.
- **Format (D5):** print-ready HTML/PDF through print CSS (no new
  dependency), plus XLSX tables through the library chosen in P1.5.
- **Acceptance:** BM4_L's package opens and lists the same counts as the
  Code checks summary cards. Its hash is sealed into the evidence ledger
  as a new attachment.

### P3.5 Performance — M each

- **4.2:** run solve and recovery in the existing worker
  (`lfea-worker.js` / `lfea-worker-client.js`), with a progress indicator
  and a working Cancel. BM4_L takes about 22 s on the main thread today.
- **4.1:** code-split per tab. Bring the first load from 1.35 MB to under
  400 kB.
- **4.3:** load Pyodide (14 MB) lazily, only for StagedJSON conversion.
- **Acceptance:** the e2e measures that the UI stays responsive (a click
  is handled within 200 ms) during a BM4_L run.

### P3.6 Keep the model with its runs — M 🔒(D6)

- Today a restored run is STALE until the model is re-imported.
- Store the imported source bytes (SHA-256 checked) with the saved runs.
  "Re-open" in History then restores the model and its pre-flight.
- Re-running gives the same run ID and the run becomes CURRENT, which is
  the same identity rule as now.
- Size-capped (BM4_L.ACCDB is a few MB), with Clear removing the sources
  too.

---

## Owner decisions needed

| # | Decision | Needed by | Recommendation |
|---|---|---|---|
| D1 | Which cases carry friction by default | P1.1 | All weight-bearing cases, with a Model-tab toggle to switch friction off (as CAESAR's friction-free cases do) |
| D2 | Occasional allowable factor k, and whether seismic applies by default | P2.1 | k = 1.33 (labelled); seismic only when the model defines it |
| D3 | A CAESAR benchmark with occasional loads | P2.1 acceptance | BM4_L plus U1 = 0.1 g in X and Z, exported as ACCDB with output |
| D4 | Material data source (ASME tables are licensed) | P2.3 | ACCDB values, then a user library, then typed values; ship no tables |
| D5 | Report format | P3.4 | Print-ready HTML/PDF plus XLSX |
| D6 | Store model files in the browser | P3.6 | Yes, size-capped, cleared with runs |
| Older | Pressure-elongation placement (0.2), tee 20295 drift (2.5), WP3–WP9 governance checks (4.5) | Not blocking | Unchanged from `ROADMAP.md` |

## How to run a phase

1. One PR per item: a feature branch, the gate from `HANDOVER.md` §4, a
   PR, and a merge when green.
2. Every item follows the recipe in `HANDOVER.md` §11:
   - a labelled default with its `sourceId`;
   - a sealed record;
   - a check in `ci-checks.json`;
   - the policy doc updated;
   - the alpha band updated.
3. When a phase ends:
   - bump `package.json` (and `package-lock.json`);
   - tag the release;
   - update `ROADMAP.md`'s status block and this file.
4. A CAESAR comparison that gets worse is recorded in
   `PRACTICAL_ANALYSIS_POLICY.md`, with the cause, never hidden. Pass
   marks only rise.
