# LFEA handover report, 2026-12-08

What changed since `docs/HANDOVER-REPORT-2026-12-06.md`, for whoever picks
LFEA up next. Read `docs/HANDOVER.md` first. It covers setup, the gate, the
guards and the architecture.

All five steps of `docs/NEXT-5-STEPS-2026-12-06.md` are merged. The next
five are in `docs/NEXT-5-STEPS-2026-12-08.md`.

## 1. Where things stand

| Item | State |
|---|---|
| `main` | `f7a7a0b` (PR #40, merged 2026-12-08). CI green on it (6 min). GitHub Pages deployed it. |
| Open branches | None with work. Every branch from this period is merged. |
| Version | `0.1.0-alpha.1`. No release tag yet. The live site, https://reallakshman19.github.io/LFEA/, deploys from `main` on every push, so it already runs step 5. |
| CI list | 290 checks in `scripts/ci-checks.json`. `run-ci-checks.mjs` runs 289 of them, in 4 parallel jobs; Playwright runs the browser check. A full local gate takes over 10 minutes. |
| Local-only CAESAR checks | Three scripts run on the large export, which is client data and never in git. See section 5. |
| Owner decisions open | D4 (material data source), needed by step 5 of the new plan. D9 (the v0.2.0-alpha release), needed by step 4. D3 (a benchmark with wind), D5 and D6 are unchanged. |

## 2. What was merged

| PR | Date | Step | What | Evidence |
|---|---|---|---|---|
| #34 | 12-06 | old step 4 | ACCDB T2, T3 and hydrotest cases. Each temperature carries its own coefficient, sealed. The hydrotest leaves out the insulation, as CAESAR's WW does. | `lfea-accdb-other-conditions-check` |
| #35 | 12-06 | 1 | Fast iterations. The sparse Cholesky skips work that added nothing, and contact and friction iterate on trial solves. Every result is bitwise unchanged. The large export's OPE case with friction takes 86 s (was 33 min); the nodewise script takes 7 min (was 80). | `lfea-fast-iteration-check` |
| #36 | 12-06 | — | Removed 12 obsolete BM2/BM3 checks and their helpers, none of which could pass here. Any of them can be restored from `e8f2324`. | — |
| #37 | 12-06 | 2 | Friction on operating cases. Contacts are rechecked once friction is within 10% (was 1%). The large export's T2 case now settles: 237 of 288 support values (was 204, at the cap). | `lfea-friction-gap-recheck-check` |
| #38 | 12-07 | 3 | Fa, Fl and Fv now include the friction force and equal the node reactions. Spring hangers are locked in the hydrotest. Three checks that failed outside CI were settled: two are fixed and in CI, and the tee check is kept as ROADMAP 2.5's test. D2 decided. | `lfea-friction-support-loads-check`, `lfea-hydrotest-hanger-lock-check` |
| #39 | 12-07 | 4 | Uniform g-loads. `INPUT_UNIFORM` is read. U1–U3 and CAESAR's eight W+P1+T1 ± U combinations are built as cases and solved without friction (D8). Large export CASE 13–20: 271–284 of 288 support values. | `lfea-uniform-load-check` |
| #40 | 12-08 | 5 | The B31.3 occasional check, SL + S(increment) against 1.33 Sh, and a sealed expansion envelope over T1–T3. One pressure resolver per case. The friction fix was tried and parked (docs). | `lfea-b31-occasional-check`; `lfea-b31-occasional-caesar-comparison` (local) |

Each step's results and evidence are in `docs/NEXT-5-STEPS-2026-12-06.md`
(the status note under each step) and `docs/PRACTICAL_ANALYSIS_POLICY.md`.
The relevant sections of the policy doc are "Fast iterations", "Friction on
operating cases", "Uniform g-loads" and "Occasional check".

## 3. Against CAESAR on the large export, today

These are local runs with Bourdon NONE. A value is "inside" when it is within
5% of CAESAR's, or within 1% of the case's largest value of its kind.

| CAESAR case | What | Support values inside (of 288) | Note |
|---|---|---|---|
| CASE 1 | Hydrotest | 286 | |
| CASE 2, 4, 6 | T1, T2, T3 with friction | 247, 237, 249 | Short of the 260–276 bars. The rest of the gap comes from CAESAR's friction tolerance: its sliding friction forces are 87–115% of μN. |
| CASE 10, 12 | Friction-free W+P1+T1 and W+P1 | 276, 288 | |
| CASE 13–20 | Seismic combinations, friction-free | 271–284 | Every case lifts off where CAESAR's does. Support totals agree to 0.3%. |
| CASE 13–20 − CASE 10 | Occasional increment | 716–762 (CASE 13–16) and 542–578 (CASE 17–20) of 868 moment ends | Medians within 3.5%. Increments agree less often than totals; the paragraph below says why. |

The app's own occasional check on the large export runs 7840 checks. None
is over; the highest is 0.749, at a bend within 4410–4430.

An increment is the difference of two solved cases. Where the two programs
differ in support state, the whole difference shows in the increment. In a
total, the weight, pressure and temperature loads dilute it.

## 4. Lessons from this period

1. **Profile before optimising.** Step 1's slowness was not where the plan
   guessed. Two thirds of a solve went to the sparse Cholesky's back
   substitution, not to the iteration. Step 5's slowdown was in input
   validation. Each fix was a few lines once measured.
2. **Validate once per case, not once per check.**
   `resolvePressureStressContribution` re-validated its whole load case on
   every call. Three calls per occasional check made the code check scale as
   checks × primitives:
   - BM4_L went from 20 s to 142 s;
   - the large export ran 25 minutes without finishing.

   `createPressureStressResolver(loadCase)` accepts the case once and indexes
   its PRESSURE primitives by element. `docs/HANDOVER.md` lists it as a
   gotcha. Look for the same pattern before adding any per-check lookup.
3. **Settle, don't tune.** A day spent on friction under large lateral loads
   found six variants, and none beat today's iteration on every case. The
   owner chose to settle. The policy doc records:
   - what was tried, with solve counts;
   - why each variant fell short;
   - what a next attempt should change (the method, not its tuning);
   - when to revisit.
4. **Compare where the stress comes from.** The large export stores no code
   stresses, so the occasional check was compared through its element end
   moments. That is a fair test of the increment, independent of each
   program's sign convention.
5. **Large-model runs compete for memory.** A comparison died silently (exit
   127) during a Windows low-memory event caused by another project's 12.8 GB
   node process. Run large-export scripts one at a time, with
   `--max-old-space-size=12288`. Check free memory first.

## 5. Open findings and risks

1. **Two untraced differences in the occasional increment** (local):
   - in CASE 13–16, LFEA's moment increments run 2–3% below CAESAR's at the
     median;
   - in CASE 17–20, the largest differences are on small moments at 350–2148
     and 8040–8060, 22–45% off.

   Step 3 of the new plan starts by finding which case carries each: the
   friction-free twin against CASE 10, or the seismic case against CASE 13.
2. **Friction under a large lateral load does not settle** (parked). A weight
   case with friction and a large sideways load stops at the 60-solve cap.
   It is published as `NOT_CONVERGED_SOLVE_CAP`, never as a quiet answer. The
   seismic cases avoid it because D8 keeps them friction-free.
   - **Revisit when:** wind runs with friction, friction is applied to
     occasional loads, or a real model reports the cap on an operating case.
   - **A next attempt should change the method,** for example a convex
     problem with |F| ≤ μN per support, or Newton's method with a line search.
3. **Operating cases with friction** stay 13–39 support values short of
   their bars on the large export. Most of the rest is CAESAR's own 15%
   friction tolerance, which LFEA does not copy.
4. **What a real model can carry that LFEA does not read:**
   - ACCDB specified displacements and hangers (steps 1 and 2 of the new
     plan);
   - force-per-length uniform loads, wind, nozzle flexibility, T4–T9 and
     P2–P9;
   - mitred bends, which are treated as smooth.

   Each is named on import.
5. **Materials.** Sc and Sh are typed in, and each check set covers one
   material. Thermal strain is CAESAR-matched for carbon and C-Mn steels
   only, so a model in another material gets no T1 case. This is step 5 of
   the new plan, and it needs D4.
6. **Speed in the browser.**
   - The large export with every case selected takes about 11 minutes: 8 to
     solve and 3 for the code check.
   - BM4_L takes about 20 s to publish its code check with the seismic cases.
   - The page is frozen while either runs. The worker (P3.5) is not done.
7. **T3 below 82 °C is an extrapolation.** The default coefficient curve is
   back-calculated at 82, 120 and 325 °C. This is unchanged from the last
   report.
8. **The occasional allowable, k = 1.33,** is an LFEA default (D2), labelled
   `NOT ENGINEER-REVIEWED`. So is the seismic pairing,
   `LFEA_UNIFORM_LOAD_COMBINATIONS_DEFAULT`; the ACCDB stores no load-case
   list.

## 6. How to pick up

1. Read `docs/HANDOVER.md`, this report, then `docs/NEXT-5-STEPS-2026-12-08.md`.
2. **Ask the owner for D4 early.** Step 5 (materials) needs it, and the
   answer shapes what step 2 reads from the ACCDB.
3. **Start step 1 (ACCDB specified displacements).** It needs no decision.
4. **The large export.** If you have it, put it at
   `benchmarks/LFEA/CAESAR_ACCDB/` under the filename the scripts name, and
   list it in `.git/info/exclude`. It is client data: never commit it,
   upload it, or name its owner. Run each script alone, detached, with
   `node --max-old-space-size=12288`:

   | Script | Time | Compares |
   |---|---|---|
   | `lfea-accdb-sys-rdg-006-check.mjs` | about 6 min | Import, health and the defaults |
   | `lfea-accdb-sys-rdg-006-nodewise.mjs` | about 7 min on 2026-12-06; longer since step 4 added the seismic pairs | Support loads and displacements, every case pair |
   | `lfea-b31-occasional-caesar-comparison.mjs` | about 11 min | Occasional increments; the app's own occasional check |

   On Windows, `Start-Process` with redirected output survives the shell.
   Logs go in `D:\CodeE\_cache\lfea-logs\`. Pass marks only go up.

**Environment notes:**
- Port 5199 is often held by another project's Vite server. Leave it alone.
  Run Playwright with `PLAYWRIGHT_SERVER_PORT=5201` and
  `PLAYWRIGHT_BROWSER_CHANNEL=msedge`.
- Run `git checkout -- reports/` after the CI checks or Playwright.
- The repository needs LF line endings.
- Module limits:
  - `linear-piping-analysis-consumer` files stay under 300 lines;
  - code-application files stay under 500;
  - `b31-application.js` is at 367.
