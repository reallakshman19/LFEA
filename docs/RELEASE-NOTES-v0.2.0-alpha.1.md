# LFEA v0.2.0-alpha.1: release notes

Prepared 2026-12-13 and released by PR #51 (owner decision D9): the tag
`v0.2.0-alpha.1` goes on that PR's merge commit. This closes Phase 1 of
`docs/NEXT-PHASES.md`, "Close the CAESAR accuracy gap". It is the first
release to get a tag; `0.1.0-alpha.1` was never tagged.

LFEA is an alpha. Every assumed value is labelled `NOT ENGINEER-REVIEWED`,
and the alpha band on every tab lists the known limits. Do not use its
results for design without an engineer's review.

## What Phase 1 delivered

**Matching CAESAR II:**
- **Support friction** on rigid supports, by CAESAR's friction law, on by
  default (D1, PR #33). It also applies in the operating cases and the support
  loads (PRs #37, #38), with faster contact iterations (PR #35).
- **Bourdon setting** per model, default translation and rotation (D7,
  PR #32).
- **Reducers** that CAESAR's InputXML export drops are inferred from the
  size change, solved as ten cylinders, and given B31J reducer factors.
- **ACCDB T2, T3 and hydrotest cases** (PR #34), and **specified
  displacements** D1–D3 running with T1–T3 (PR #42).
- **ACCDB spring hangers** are designed as CAESAR would size them, and locked
  in the hydrotest (PR #43).
- **ACCDB raw units:** gaps in metres, spring rates in CAESAR's own stiffness
  unit (PRs #30, #31).
- **Residual mismatches** traced (PR #44):
  - a two-leg welding tee follows CAESAR's rule;
  - the I-end axial sign is fixed;
  - arc chords are checked on the arc's own axes.
- **The chosen B31.3 edition** sets every fitting factor, not only bend
  flexibility (PR #46).

**Brought forward from Phase 2:**
- **Uniform g-loads** U1–U3 and CAESAR's seismic combinations (PR #39).
- **The B31.3 occasional check** and the expansion envelope (PR #40).

**New ways in:**
- **UXML drawings** from the GLB-PCF 2.5 editor (PRs #47, #49). A drawing
  carries T1–T3, P1, the hydrotest pressure, fluid, insulation, flanges and
  valves by mass, and the full support set: friction, gaps, stiffness,
  one-way and skewed supports, and spring hangers.
  `docs/UXML-IMPORT-GAP-ANALYSIS.md` lists what a drawing must carry.

**Hygiene (this release):**
- 15 of 16 `npm audit` findings fixed. The one left, `xlsx`, has no fixed
  release on npm. LFEA only writes workbooks, and both advisories are in
  reading. Its replacement is chosen in `docs/NEXT-PHASES.md` P1.5.
- The tab bar is an accessible tablist. Unlabelled controls are named. An
  axe-core check (WCAG 2 A/AA, no serious or critical violation) runs on
  every tab in the browser journey.
- The 41 check scripts outside CI were triaged. Three joined CI, including
  ASME B31.3 Appendix S Example 3 (`docs/STALE-GUARDS-2026-12-13.md`).

## Against CAESAR

A value is "within x%" of CAESAR's at the same element end.

| Model | Result |
|---|---|
| BM1, B31.3-2018 as CAESAR ran it | 29 of 30 sustained ends within 1%, the worst 1.033%; every bend end within 0.2% |
| BM1 drawn as a UXML | the same stress as BM1's own InputXML at all 138 checks |
| BM4_L expansion | 148 of 156 ends within 1%; every bend end within 0.5% |
| BM4_L sustained | 175 of 178 within 1%, the worst 2.8% |
| BM4 InputXML expansion, bend ends | 49 of 49 within 1% |
| BM4 InputXML sustained against CASE 17 (with friction) | 125 of 128 straight and fitting ends within 1% |
| BM4 axial stress | every end within 0.06 MPa |

**Not re-run for this release:** the large export, a client model kept out
of git. It needs a 12 GB heap, and that much memory was not free. Its
2026-12-08 figures stand and are marked stale in
`docs/PRACTICAL_ANALYSIS_POLICY.md`.

## What stays open

- **Reducer SIFs:** CAESAR does not publish its r2 and L2 defaults. BM4's
  reducer SIFs are −10% to +12% of CAESAR's.
- **Two-leg fabricated tees** stay at unity; CAESAR's rule for them is not
  known.
- **Materials:** Sc and Sh are typed in, one check set covers one material,
  and thermal strain covers carbon and C-Mn steels only. This is decision
  D4, the next task.
- **Not modelled:**
  - wind;
  - nozzle flexibility;
  - expansion joints;
  - mitred-bend factors;
  - uniform loads in force per length (those in g run);
  - T4–T9, P2–P9 and D4–D9.

  Each is named on import.
- **Speed:** the page freezes while a large model runs. The worker is
  Phase 3.
- **CI actions:** moving them to Node 24 is ready (branch
  `ci/node24-actions`). It is held because the repository's
  `lfea-standalone-main-sync-check` blocks workflow changes in a PR unless
  they are authorised.

The full list is in `docs/HANDOVER-REPORT-2026-12-11.md`, section 5.
