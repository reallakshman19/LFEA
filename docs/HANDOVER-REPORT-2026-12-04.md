# LFEA handover report, 2026-12-04

A detailed record of the work since `docs/HANDOVER.md` was written
(2026-11-30, `main` = `45b14d2`), for whoever picks LFEA up next. Read
`docs/HANDOVER.md` first for setup, the gate, the guards and the
architecture. The next five coding steps are in `docs/NEXT-5-STEPS.md`.

## 1. Where things stand

| Item | State |
|---|---|
| `main` | `b7b2278` (PR #29 merged 2026-12-04 02:29 UTC). CI green. |
| Working branch | `feature/sys-rdg-006-nodewise`, off `main`. Not pushed, no PR yet. |
| On the branch | The ACCDB gap-unit fix, its CI check, the node-by-node comparison script, and these docs (section 6). |
| Version | `0.1.0-alpha.1`, live at https://reallakshman19.github.io/LFEA/ |
| CI list | 278 checks in `scripts/ci-checks.json` (277 on `main`). |
| Open PRs | None. Auto-fix was on for #29; it is merged. |
| Owner decisions open | D1–D6 in `docs/NEXT-PHASES.md`, plus D7 (Bourdon default) in `docs/NEXT-5-STEPS.md`. |

## 2. What was merged since the last handover

| PR | What | Evidence |
|---|---|---|
| #25 | `docs/HANDOVER.md` and `docs/NEXT-PHASES.md` | — |
| #26 | BM4_L friction-free: ten-cylinder reducers on in production; tee branch checked at the centreline | BM4_L parity L2 99.79%, L6 99.22%, L5 99.58% (share within 10%); median error about 0.1% |
| #27 | ACCDB generality: CAESAR's own restraint type table, unread features named on import (`accdb-unread-features.js`), unit fallback from the file's own conversion factors | `lfea-accdb-generality-check.mjs` |
| #28 | InputXML reducers inferred from a size change (P1.3); declared reducers solved as ten cylinders | 7 of 8 BM4 reducer ends within 1% of CASE 19 |
| #29 | A large CAESAR export runs end to end: coincident CNODE anchors joined, carbon-steel thermal default for 48 CAESAR steels, an element with a tee at each end flexible at one | `lfea-cnode-tee-thermal-defaults-check.mjs` (CI) and `lfea-accdb-sys-rdg-006-check.mjs` (local) |

Each of #27–#29 added labelled defaults; all are listed with their
`sourceId` in `docs/PRACTICAL_ANALYSIS_POLICY.md`.

## 3. The large CAESAR export

`benchmarks/LFEA/CAESAR_ACCDB/SYS-RDG-006-2.accdb` is a real CAESAR II 12.00
model: 438 elements, 143 restraints (94 +Y, 33 Z with a 3 mm gap, 11 X with a
3 mm gap, 2 X, 1 Y, 2 anchors), every support with friction μ = 0.3, B31.3,
carbon steel (A106 B and A516-60), 40 bends, 116 flanges, welding tees. It
also carries CAESAR's own output for 16 cases.

**It is client data.** Its title block names the client.
- It is in `.git/info/exclude`, never in git, never in a PR body or any
  external service.
- Checks that use it skip with `SKIPPED_MODEL_NOT_PRESENT` when it is
  absent, and are not in `ci-checks.json`.
- The docs describe it without the client's name. Keep it that way.

**CAESAR's cases in the file:**

| CAESAR case | Meaning | Friction |
|---|---|---|
| CASE 1 (HYD) WW+HP | Hydrotest | on |
| CASE 2 / 4 / 6 (OPE) W+T1/T2/T3+P1 | Operating at T1, T2, T3 | on |
| CASE 8 (SUS) W+P1 | Sustained | on |
| CASE 9 (SUS) WNC | Weight, no contents | on |
| **CASE 10 (OPE) W+T1+P1** | Operating, friction-free | **off** |
| **CASE 12 (SUS) W+P1** | Sustained, friction-free | **off** |
| CASE 13–20 (OPE) W+T1+P1±U1±U2±U3 | Seismic (uniform g-loads: U1 = 0.16 g X, U2 = 0.107 g Y, U3 = 0.16 g Z) | off |

Temperatures: T1 70 °C, T2 85 °C, T3 −2 °C. P1 is 1.5–4.6 MPa; hydrotest
pressure is 2.25–6.9 MPa.

The friction-free pair was identified from the output, since the ACCDB has
no load-case options table. At the 52 supports that are +Y only, CASE 10 and
12 carry zero lateral load. CASE 2 carries 0.34 of the vertical load
sideways, and CASE 8 carries 0.03.

The file has **no stress output** (`OUTPUT_STRESSES` and
`OUTPUT_COMPONENT_STRESSES` are empty), and its allowables are CAESAR's
"not set" value. So stresses cannot be compared from this file.

## 4. Node-by-node comparison (2026-12-04)

`scripts/lfea-accdb-sys-rdg-006-nodewise.mjs` (local only, about 7 minutes)
solves the file through the app's own path and compares, at every node both
report:
- support loads: 96 supported nodes × 3 directions = 288 values;
- displacements: 505 nodes × 3 translations = 1515 values.

It compares LFEA IXP-WP with CASE 12 and IXP-WPT with CASE 10. Node 70 is
left out: its anchor joins 70 to 71 (CNODE), and LFEA joins the two nodes, so
that load is internal. A value counts as inside when it is within 5% of
CAESAR's, or within a floor: 0.5% of the largest support load, or 1% of the
largest translation.

### 4.1 First result: a unit bug

| | SUS (CASE 12) | OPE (CASE 10) |
|---|---|---|
| Support values outside | 14 of 288 | 56 of 288 |
| Worst displacement | node 2130 UZ: LFEA −22.3 mm, CAESAR +1.5 mm | node 2130 UZ: LFEA −132.1 mm, CAESAR −11.2 mm |
| Gapped supports carrying load | none | none (e.g. 8100 UX: LFEA 0, CAESAR −2719 N) |

Every one of the 44 gaps was OPEN in every case. The gap solver showed a gap
of **3000 mm**. The cause:
- An ACCDB source bundle declares `unitSystem.lengthUnit = 'm'`, because the
  adapter converts node coordinates to metres.
- Restraint `GAP` is passed on raw, in the file's own unit ("mm.").
- `unilateral-active-set.js` converted GAP with `lengthUnit`, so 3 mm became
  3 m, and no gap could ever close.
- `practical-b31-fittings.js` had already hit the same trap for reducer sizes
  and worked around it locally.

BM4_L, the only ACCDB model in CI, has no gaps, so nothing in CI saw it. Any
ACCDB model with gapped guides or limit stops was affected.

**Fix (on the branch):** `sourceRawLengthToSiFactor(sourceBundle)` in
`src/core/linear-piping-analysis-consumer/restraint-spring-rate.js` reads
`unitSystem.declared.length` for ACCDB and the one declared unit for
InputXML. The gap solver and the fittings code both use it now. The new CI
check `scripts/lfea-accdb-gap-units-check.mjs` gaps a BM4_L guide by 3 mm in
memory and asserts that the solver receives 0.003 m.

### 4.2 After the fix

| | SUS (CASE 12) | OPE (CASE 10) |
|---|---|---|
| Active set | converged, 14 solves | converged, 9 solves |
| Support values outside | 14 of 288 | 28 of 288 (was 56) |
| Lift-off at +Y supports | LFEA 2030, 4470; CAESAR 4470 | **identical**: 1790, 1850, 2030, 4470 |
| Worst displacement | about 2 mm (lateral, inside a gap) | about 1.5 mm (was 132 mm) |
| Total vertical load | LFEA 229.6 kN, CAESAR 230.3 kN (−0.29%) | same |

### 4.3 What still differs: pressure (Bourdon) effects

The SUS outliers are all at the same few nodes, e.g. anchor 10 UX: LFEA
−144.6 N, CAESAR −16.9 N; 310 UX: 208.7 N vs 11.4 N; 250 UY: 1634 N vs
1376 N. LFEA's **weight-only** case IXP-W gives −17.9 N, 12.9 N and 1371 N
at those nodes. That is CAESAR's W+P1 almost exactly. So the pressure term
adds load in LFEA that it does not add in CAESAR.

LFEA's production profile (`production-capability-profile.js`) always applies
pressure elongation (`pressureAxialThrust`) and bend opening
(`pressureBourdon`). CAESAR's installation default is Bourdon **NONE**. BM4_L
was run with its own file set to TRANSLATION_AND_ROTATION
(`benchmarks/LFEA/CAESAR_ACCDB/bm4l-validation.profile.json`), which is why
LFEA matches it. The ACCDB does not carry the setting (it lives in the job's
configuration), so LFEA cannot read it.

**Probe: the same solve with both effects off.** A temporary local edit set
`pressureAxialThrust` and `pressureBourdon` to false, re-solved, and was
reverted; it is not on the branch.

| | SUS, Bourdon on (app today) | SUS, Bourdon off | OPE, on | OPE, off |
|---|---|---|---|---|
| Support values outside | 14 / 288 | **0 / 288** | 28 / 288 | **12 / 288** |
| Displacements outside | 943 / 1515 | **105 / 1515** | 455 / 1515 | **323 / 1515** |
| Lift-off vs CAESAR | LFEA lifts 2030 too | identical | identical | identical |
| Worst displacement difference | about 2 mm | about 0.3 mm | about 1.5 mm | about 0.8 mm |
| Active-set solves | 14 | 7 | 9 | 11 |

With Bourdon off, every sustained support load is within 5% of CAESAR's, and
every lift-off matches. So the large export was run in CAESAR without
Bourdon, and LFEA needs a per-model setting (step 1 of
`docs/NEXT-5-STEPS.md`).

The remaining OPE differences are at gapped X supports (8100 UX: −2919 N vs
−2719 N; 1810 UX: 2115 N vs 1959 N) and a few +Y supports nearby. Likely
causes, not yet separated: the thermal coefficient (the default is
back-calculated on A106 B, and five elements are A516-60), and CAESAR's
treatment of a closed gap's stiffness. Total vertical load is 0.29% low in
every case, which points to a small weight difference (rigid or flange
weights, insulation), not to supports.

## 5. Open findings and risks

1. **Bourdon setting (section 4.3).** LFEA always applies it. A model run in
   CAESAR without it gets extra pressure loads in every pressure case. This
   is step 1 in `docs/NEXT-5-STEPS.md`, and it needs owner decision D7.
2. **Friction.** Every support in the large export has μ = 0.3. With friction
   (CASE 2), node 310 carries FX 13.6 kN; without it (CASE 10), −1.0 kN.
   LFEA compares only with the friction-free pair until P1.1 lands.
3. **Other raw ACCDB values.** GAP was the live case. A restraint
   `STIFFNESS` from an ACCDB is not converted either: the ACCDB geometry
   summary sets no `inputXmlStiffnessToSiFactor`, so a declared spring rate
   reads as unresolved. ACCDB hangers and displacements are not read yet, but
   will hit the same trap when they are. Step 3 audits all of them.
4. **Not compared yet on the large export:** stresses (no CAESAR stress
   output in the file), hydrotest, T2/T3, and the seismic cases.
5. **Bend 8980-9000** in the large export overruns its tangent by 0.6 mm,
   so it is solved as a chord rather than with exact bend mechanics. Not
   investigated further.
6. **Slow solve.** The large export takes about 3.5 minutes per solve in Node
   (437 s with the gaps closing, because the active set needs 14 solves for
   SUS). In the browser it will freeze the page (P3.5 moves solving to the
   worker).

## 6. The branch, file by file

| File | Change |
|---|---|
| `src/core/linear-piping-analysis-consumer/restraint-spring-rate.js` | New `sourceRawLengthToSiFactor` |
| `src/lfea/unilateral-active-set.js` | Gaps converted with it (line count unchanged) |
| `src/lfea/practical-b31-fittings.js` | Reducer raw sizes use it; the local workaround is gone |
| `scripts/lfea-accdb-gap-units-check.mjs` | New CI check |
| `scripts/ci-checks.json` | The check added |
| `scripts/lfea-accdb-sys-rdg-006-nodewise.mjs` | New local-only comparison with pass marks |
| `docs/HANDOVER.md` | Updated to `b7b2278`: PRs #25–#29, new gotchas, port note, the new scripts |
| `docs/PRACTICAL_ANALYSIS_POLICY.md` | The node-by-node evidence |
| `docs/NEXT-PHASES.md` | A pointer to `docs/NEXT-5-STEPS.md` |
| `docs/HANDOVER-REPORT-2026-12-04.md` | This report |
| `docs/NEXT-5-STEPS.md` | The next five coding steps |

## 7. How to pick up

1. Read `docs/HANDOVER.md`, then this report, then `docs/NEXT-5-STEPS.md`.
2. If you have the large export, put it at
   `benchmarks/LFEA/CAESAR_ACCDB/SYS-RDG-006-2.accdb` and add that path to
   `.git/info/exclude`. Then run:
   - `node scripts/lfea-accdb-sys-rdg-006-check.mjs` (about 4 minutes);
   - `node scripts/lfea-accdb-sys-rdg-006-nodewise.mjs` (about 7 minutes).
   Run both in the background.
3. Start step 1 of `docs/NEXT-5-STEPS.md` once the owner has decided D7.
   Steps 3 and 4 need no decision.

**Environment notes from this session:**
- Port 5199 is often held by another project's Vite server on the owner's
  machine. Run Playwright on a free port (5201 worked), and leave that
  server alone.
- The scratchpad scripts used here (`sysrdg-*.mjs`) are not kept. The
  nodewise script in `scripts/` replaces them.
- `git checkout -- reports/` after the CI checks, as always.
