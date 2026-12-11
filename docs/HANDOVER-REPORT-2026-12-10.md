# LFEA handover report, 2026-12-10

This report covers what changed since `docs/HANDOVER-REPORT-2026-12-08.md`,
for whoever picks up LFEA next. Read `docs/HANDOVER.md` first. It covers
setup, the gate, the guards and the architecture.

Steps 1–3 of `docs/NEXT-5-STEPS-2026-12-08.md` are merged (PRs #42–#44).
`docs/NEXT-3-STEPS-2026-12-10.md` takes over from it. That plan adds one
new step at the front and carries the old steps 4 and 5.

## 1. Where things stand

| Item | State |
|---|---|
| `main` | `0a6d08e` (PR #44, merged 2026-12-09). Both CI checks passed on it: "Checks + build" and "Browser journey". |
| Live site | https://reallakshman19.github.io/LFEA/ runs `0a6d08e`. Its first Pages deploy failed. `actions/deploy-pages` found no `github-pages` artifact about 20 s after the upload step had made one, and the log suggests a GitHub-side fault. A re-run on 2026-12-10 passed. |
| Open branches | None with live work. The three merged step branches are still on origin. Two stale branches from 2026-11-26 remain: `feature/unilateral-active-set`, whose iteration is in `main` as `LFEA_UNILATERAL_ACTIVE_SET_ITERATION`, and `handover/2026-11-26`, from PR #1, which was closed without merging. Delete them only with the owner's yes. |
| Version | `0.1.0-alpha.1`, with no tag. The live site deploys from `main` on every push. |
| CI list | 292 entries in `scripts/ci-checks.json`. `run-ci-checks.mjs` runs 291 of them in 4 parallel jobs, and Playwright runs the browser journey. A full local gate takes over 10 minutes. |
| Local-only CAESAR checks | Three scripts run on the large export, which is client data and never in git. They have not been re-run since 2026-12-08: they need a 12 GB heap, and this machine had about 3 GB free during step 3. See section 3.3. |
| Owner decisions open | D9 (the v0.2.0-alpha release), needed by step 2 of the new plan. D4 (material data source), needed by step 3. D10 (what an ACCDB hanger's `CONST_EFF_LOAD` holds) is new; no step needs it yet. D3, D5 and D6 are unchanged. |

## 2. What was merged

| PR | Date | Step | What | Evidence |
|---|---|---|---|---|
| #42 | 12-08 | 1 | **ACCDB specified displacements.** `INPUT_DISPLMNT` is an optional table, sealed only when it has rows. Each `DISP_PTR` set becomes an InputXML-shaped DISPLACEMENTS record in the file's raw length unit, renamed through the CNODE join. D1 runs with T1, and now D2 with T2 and D3 with T3, for both formats (`LFEA_SPECIFIED_DISPLACEMENT_D2_D3_WITH_T2_T3`). D4–D9 are named, not run. | `lfea-accdb-displacement-check` (CI, about 65 s) |
| #43 | 12-08 | 2 | **ACCDB spring hangers.** `INPUT_HANGERS` is an optional table, and each `HGR_PTR` row becomes a HANGER record with CAESAR's own field names. Neither CAESAR export holds a spring rate; only `OUTPUT_HANGERS` does. So a hanger from either format is designed as CAESAR would size it, by the two-pass default, and is locked in the hydrotest. Its own `CONST_EFF_LOAD`, `COLD_LOAD`, `HOT_LOAD` and `CNODE` are named, not used. | `lfea-accdb-hanger-check` (HGR-01 to 05, BM4_L) |
| #44 | 12-09 | 3 | **Residual mismatches against CAESAR**, traced. BM4_L 20700 is fixed: a two-leg welding tee now takes CAESAR's rule (`LFEA_DEFAULT_TWO_LEG_TEE_CAESAR`). Two check defects are fixed: the axial sign at an I end (`codePointSectionAction`), and arc chords are now checked on the arc's own axes (`lfea-arc-tangent-actions.js`). BM1 48–50 turned out to be friction. The large-export increments are recorded as open. | `lfea-b31-sustained-caesar-comparison`, `lfea-b31-expansion-caesar-comparison`, `lfea-b31-inputxml-caesar-comparison`, `lfea-inputxml-reducer-inference-check` |

Each step's results and evidence are in the status note under that step in
`docs/NEXT-5-STEPS-2026-12-08.md`, and in `docs/PRACTICAL_ANALYSIS_POLICY.md`.

### 2.1 The two check defects, in more detail

They affect every code check LFEA has published, so a reader comparing old
runs with new ones should know them.

1. **The axial sign at an I end.** A recovered end action is the force the
   joint puts on the element. The section action at an I end is therefore
   the negative of that end action. At a J end it is the end action itself.
   - Before the fix, sustained and occasional checks at an I end added the
     member force with the wrong sign, so a compression counted as a
     tension.
   - Example: at BM1 50-58 I, the direct stress was 20.19 MPa where CAESAR
     has 16.58.
   - The fix is one function, `codePointSectionAction` in
     `src/core/linear-piping-code-application/action-sources.js`. The single,
     range and occasional paths all go through it.
   - Every BM4 end's axial stress now equals CAESAR's AXIAL_STRESS within
     0.06 MPa, and every reducer end's within 0.001 MPa.
2. **Arc-chord axes.** CAESAR reports a bend on the arc's own axes: torsion
   about the tangent, and in-plane bending about the bend-plane normal.
   - LFEA used the chord's axis, which is half a chord angle off.
   - `lfeaArcTangentFrames` now builds each chord end's frame from the bend
     meta (`bendArcCentre`, `bendTangentStart`, `bendTangentEnd`).
   - `lfeaArcTangentLocalActions` projects the end action onto that frame.
   - This also cleared the ±5% split at the BM4_L mid station 20699.

Old saved runs show the old numbers until they are re-run. Their History
entry is STALE after a reload anyway.

## 3. Against CAESAR, today

A value is "within x%" of CAESAR's at the same element end.

### 3.1 BM4 and BM4_L (in CI)

| Comparison | Before step 3 | Now |
|---|---|---|
| BM4_L expansion, all ends within 1% | 131 / 156 | 148 / 156 (150 within 5%, median 0.12%) |
| BM4_L expansion, bend ends within 1% | 27 / 44 (worst 5.4%) | 44 / 44 (worst 0.5%) |
| BM4_L sustained within 1% | 168 / 178 (worst 3.7%) | 175 / 178 (worst 2.8%) |
| BM4 InputXML expansion, bend ends within 1% | 36 / 49 | 49 / 49 |
| BM4 InputXML sustained against CASE 17 (with friction), straight and fitting ends within 1% | 104 / 128 | 125 / 128 |
| BM4 InputXML reducer ends within 1% | 7 / 8 | 6 / 8 (see below) |
| BM4 axial stress, every end | not compared | CAESAR's within 0.06 MPa |

Two pass marks went down, both because of the sign fix:
- The reducer end 22100-22110 I moved from 0.28% to 1.16% low. Its axial
  term is now CAESAR's (−0.176 MPa where it had +0.176). That uncovers its
  bending part, which is 4.7% under CAESAR's. This is the known reducer-SIF
  gap (section 5, item 3).
- So the InputXML comparison now counts 6 of 8 reducer ends within 1%, not
  7, and the reducer check lists two ends outside 1%.

A stronger assertion replaces what was lost: every reducer end's axial term
must be CAESAR's within 0.001 MPa.

### 3.2 BM1 (in CI)

- **Run as CAESAR ran it:** friction on, Bourdon NONE, B31.3-2018
  flexibility, no smooth-90° correction, and CAESAR's 2018 sustained index,
  max(0.75 i, 1). On that basis all 30 ends are within 1.03%, 29 within 1%,
  and every bend end is within 0.2%.
- **On the app's defaults** (B31.3-2022 + B31J, I = i, smooth-90° on), BM1's
  bend ends read up to 21% higher than CAESAR's. That is conservative, and
  it comes from the edition.
- **The edition gap.** Choosing B31.3-2018 in the app today changes only the
  bend flexibility, not the index. Step 1 of the new plan makes the choice
  apply in full.

### 3.3 The large export (local, not re-run since 2026-12-08)

The figures below are from `docs/HANDOVER-REPORT-2026-12-08.md`, section 3.
Step 3 changed only code checks and the InputXML bend geometry, not the
ACCDB solve. So the support values and moment increments should be
unchanged. Only a re-run will confirm that.

| CAESAR case | What | Support values inside (of 288) |
|---|---|---|
| CASE 1 | Hydrotest | 286 |
| CASE 2, 4, 6 | T1, T2, T3 with friction | 247, 237, 249 |
| CASE 10, 12 | Friction-free W+P1+T1 and W+P1 | 276, 288 |
| CASE 13–20 | Seismic combinations, friction-free | 271–284 |
| CASE 13–20 − CASE 10 | Occasional moment increments (of 868 ends) | 716–762 (CASE 13–16), 542–578 (CASE 17–20) |

**Stale until re-run:** the app's own occasional check, 7840 checks with the
highest ratio 0.749, at a bend within 4410–4430. That figure predates both
step 3 fixes, and both touch exactly that kind of check. The re-run is the
first task of step 2.

## 4. Lessons from this period

1. **Match the run's basis before chasing a number.** BM1's 2.8× moment
   looked like a geometry or restraint problem. It was friction, which
   CAESAR's CASE 4 carries. Before comparing a case, read off CAESAR's
   settings from its output:
   - friction;
   - Bourdon;
   - the code edition (BM1's output prints "B31.3 -2018" on its code-stress
     rows);
   - the smooth-90° correction.

   Any difference that remains after that is LFEA's.
2. **Compare stress components, not only totals.** The I-end sign error
   hid inside a 5% tolerance, because the axial stress is
   small next to bending at most ends. Parsing CAESAR's AXIAL_STRESS and
   asserting it at every end (to 0.06 MPa) found it in one run.
   - Take AXIAL_STRESS from CAESAR's CODE_STRESS block. The SLP block's
     AXIAL_STRESS column is not the same quantity.
3. **Compare in CAESAR's frame.** CAESAR reports bends on the arc's tangent
   axes. Half a chord angle of frame error produced the ±5% split at 20699,
   which had looked like noise.
4. **A fix may lower a mark. Say so and replace it.** The sign fix made the
   reducer marks go down by uncovering the reducer-SIF gap. The marks were
   lowered in the open, with the cause recorded, and a stronger assertion
   was added. A pass mark that only goes up still has to be true.
5. **Large runs need a quiet machine.** The large export needs a 12 GB heap.
   On this machine, other projects' processes left about 3 GB free for the
   whole of step 3. Plan those runs for the start of a session, one at a
   time, after checking free memory.
6. **Check the deploy, not only CI.** PR 44's merge passed CI, but its Pages
   deploy failed on a GitHub artifact lookup. The live site showed step 2
   until the re-run. After a merge, look at both workflows.

## 5. Open findings and risks

1. **The edition choice is half-applied** (step 1 of the new plan).
   **Closed 2026-12-11** by step 1: every fitting factor now follows it.
   - `practical-b31-fittings.js` always uses `B31_3_2022_B31J_2017`
     (`LFEA_PRACTICAL_FITTING_PROFILE`).
   - The Source tab's edition control changes only the bend flexibility,
     even though the factor calculator already has a `B31_3_2018_APPENDIX_D`
     profile with the 2018 sustained rule.
   - Neither CAESAR export states the edition year. BM1's InputXML gives
     `PIPING_CODE="3.000000"` (B31.3) and nothing more; the year appears
     only in CAESAR's output. So the user's choice is the only source.
2. **The large-export occasional increments are untraced, and the 0.749
   ratio is stale** (step 2). Step 3 of the old plan says where to look:
   - compare the twin `IXP-WPT.NF` with CASE 10 at the 868 ends;
   - then compare the seismic case with CASE 13;
   - then look at the gapped stops 8100, 1810 and 4250.
3. **The reducer-SIF gap.** CAESAR leaves r2 and L2 at 0 and does not
   publish its defaults, so LFEA's labelled defaults stand in.
   - BM4's reducer SIFs are −10% to +12% of CAESAR's.
   - At 22100-22110 I, the bending part is 4.7% under CAESAR's.
   - It needs a CAESAR run with r2 and L2 set, so that the two programs can
     be compared on stated inputs.
4. **Two-leg fabricated tees** (CAESAR types 1 and 2) stay at unity. The
   large export has three. CAESAR's rule for them is not known; the
   two-leg default covers welding tees only.
5. **D10, `CONST_EFF_LOAD`.** Its name says constant-effort load. The
   neutral file's `HGRDAT(1)` in that position suggests a stiffness. It is
   named on import and not used. No model in hand has a predefined hanger
   with CAESAR output.
6. **Friction under a large lateral load does not settle** (parked,
   unchanged). It is published as `NOT_CONVERGED_SOLVE_CAP`, never as a
   quiet answer. The revisit triggers are in
   `docs/PRACTICAL_ANALYSIS_POLICY.md`, "Uniform g-loads".
7. **Operating cases with friction** are 13–39 support values short of
   their bars on the large export. Most of that is CAESAR's own friction
   tolerance (87–115% of μN), which LFEA does not copy. Unchanged.
8. **Materials.** Sc and Sh are typed in, and each check set covers one
   material. CAESAR-matched thermal strain covers carbon and C-Mn steels
   only. This is step 3 of the new plan, and it needs D4.
9. **What a real model can carry that LFEA does not read yet:**
   - uniform loads in force per length;
   - wind;
   - nozzle flexibility;
   - T4–T9 and P2–P9;
   - D4–D9;
   - a predefined hanger's spring rate, which neither export holds;
   - mitred bends, which are treated as smooth.

   Each one is named on import.
10. **Speed in the browser.**
    - The large export with every case takes about 11 minutes.
    - BM4_L takes about 20 s to publish its code check with the seismic
      cases.
    - The page is frozen while either runs, because the worker (P3.5) is not
      done.
11. **Labelled defaults that stand:**
    - T3 below 82 °C is an extrapolation;
    - the occasional allowable is k = 1.33 (D2);
    - the seismic pairing is a default;
    - the weldolet SIFs are fitted to CAESAR at R/T 6.97–7.17 only.

    Each is `NOT ENGINEER-REVIEWED`.
12. **CI warnings.** Every run warns that `actions/checkout@v4`,
    `setup-node@v4`, `configure-pages@v5`, `upload-artifact@v4` and
    `deploy-pages@v4` target Node.js 20 and are forced onto Node.js 24. This
    is harmless today, but it should be cleaned up in step 2's hygiene.

Fixed in this change: `docs/HANDOVER.md` section 10 still said "Support
friction is not applied". Friction has been on by default in the weight
cases since 2026-12-04. That section now also names the edition gap.

## 6. How to pick up

1. Read `docs/HANDOVER.md`, this report, then `docs/NEXT-3-STEPS-2026-12-10.md`.
2. **Ask the owner for D9 and D4 now.** Step 2 needs D9 and step 3 needs
   D4. Asking early keeps the steps moving.
3. **Start step 1 (the edition applied in full).** It needs no decision.
4. **The large export.** If you have it, put it at
   `benchmarks/LFEA/CAESAR_ACCDB/` under the filename the scripts name, and
   list it in `.git/info/exclude`. It is client data: never commit it,
   upload it, or name its owner.
   - Check free memory first; it needs about 12 GB.
   - Run each script alone, detached, with `node --max-old-space-size=12288`.
   - On Windows, `Start-Process` with redirected output survives the shell.
     Logs go in `D:\CodeE\_cache\lfea-logs\`.
   - Pass marks only go up.

   | Script | Time | Compares |
   |---|---|---|
   | `lfea-accdb-sys-rdg-006-check.mjs` | about 6 min | Import, health and the defaults |
   | `lfea-accdb-sys-rdg-006-nodewise.mjs` | 7 min on 2026-12-06; longer since the seismic pairs | Support loads and displacements, every case pair |
   | `lfea-b31-occasional-caesar-comparison.mjs` | about 11 min | Occasional increments, and the app's own occasional check |

**Environment notes:**
- Port 5199 is often held by another project's Vite server. Leave it alone.
  Run Playwright with `PLAYWRIGHT_SERVER_PORT=5201` and
  `PLAYWRIGHT_BROWSER_CHANNEL=msedge`.
- Run `git checkout -- reports/` after the CI checks or Playwright.
- The repository needs LF line endings. A few older scripts are CRLF, for
  example `scripts/lfea-b4.2-pressure-stress-derivation-check.mjs`. Edit
  them without converting.
- Module limits:
  - `linear-piping-analysis-consumer` files stay under 300 lines;
  - code-application files stay under 500;
  - `src/lfea/practical-b31-fittings.js` is at 528 lines, so step 1's new
    code goes in a new module.
- After a merge, check both workflows: "LFEA CI" and "Deploy to GitHub
  Pages".
