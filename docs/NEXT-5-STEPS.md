# LFEA: the next five coding steps

> **2026-12-06:** steps 1–4 are done (statuses below); step 5 moves to
> `docs/NEXT-5-STEPS-2026-12-06.md` as its step 4. That file holds the next
> five steps.

Written 2026-12-04, from `feature/sys-rdg-006-nodewise` (off `main` =
`b7b2278`). These are the next five pieces of coding work, in order, with
their acceptance tests. They come out of the node-by-node comparison of a
large CAESAR export (`docs/HANDOVER-REPORT-2026-12-04.md`, section 4), and
they fit inside Phase 1 and the start of Phase 2 of `docs/NEXT-PHASES.md`,
which still holds the longer plan.

**Why this order:** steps 1 and 2 remove the two biggest differences still
measured against CAESAR, on two real models. Step 3 closes a class of bug
that has already happened once. Steps 4 and 5 use CAESAR output that is
already in hand to add load cases LFEA does not build yet.

Sizes: S ≤ 1 day, M 2–5 days, L 1–3 weeks. **🔒** = needs an owner decision
first.

| # | Step | Size | Decision | Benchmark |
|---|---|---|---|---|
| 1 | Bourdon setting per model | M | 🔒 D7 | Large export CASE 12/10; BM4_L parity unchanged |
| 2 | Support friction (P1.1) | L | 🔒 D1 | BM4 CASE 17; large export CASE 8/2 |
| 3 | ACCDB raw-unit audit | S–M | — | BM4_L variants in memory |
| 4 | ACCDB T2/T3 and hydrotest cases | M | — | Large export CASE 4, 6, 1 |
| 5 | Uniform g-loads and occasional check (P2.1, first part) | L | 🔒 D2 | Large export CASE 13–20 |

---

## Step 1 — Bourdon setting per model — M 🔒(D7)

**Status (2026-12-04): done on `feature/bourdon-setting`, D7 = TRANSLATION_AND_ROTATION.**
The setting is `src/workspace/lfea-bourdon-setting.js`, with its row in the
policy doc's labelled-basis table. The default gives BM4_L the same
execution hashes as before; `scripts/lfea-bourdon-setting-check.mjs` is in CI.
The two large-export scripts now run with NONE, the setting that model was run
with: support values inside 288/288 (SUS) and 276/288 (OPE), displacements
1410 and 1192 of 1515 (were 274, 260, 572 and 1060); pass marks raised.

**Why.** LFEA always applies pressure elongation and bend opening
(`pressureAxialThrust` and `pressureBourdon` in
`src/core/linear-piping-analysis-consumer/production-capability-profile.js`).
CAESAR applies them only when the job sets Bourdon to TRANSLATION or
TRANSLATION_AND_ROTATION; its installation default is NONE. BM4_L was run
with TRANSLATION_AND_ROTATION, and LFEA matches it. The large export was
evidently run with NONE: LFEA's weight-only case matches CAESAR's W+P1 at the
outlier supports, and adding pressure moves anchor 10 from −17.9 N to
−144.6 N axially, where CAESAR has −16.9 N.

A probe (a local edit, reverted) re-solved the large export with both
effects off. Against CAESAR's friction-free cases:

| | SUS today | SUS, Bourdon off | OPE today | OPE, Bourdon off |
|---|---|---|---|---|
| Support values outside tolerance | 14 / 288 | **0 / 288** | 28 / 288 | **12 / 288** |
| Displacements outside tolerance | 943 / 1515 | **105 / 1515** | 455 / 1515 | **323 / 1515** |

This is the single largest improvement available on that model.

**Design.**
- A model-level setting `bourdon: NONE | TRANSLATION | TRANSLATION_AND_ROTATION`,
  resolved once at intake and sealed into the pre-flight (its hash changes
  the run identity).
- Neither InputXML nor ACCDB carries it, so it is a labelled default:
  `sourceId: LFEA_BOURDON_SETTING_DEFAULT`, reviewer
  `NOT ENGINEER-REVIEWED (LFEA Bourdon setting)`, shown on the Model tab and
  the Analysis status line.
- A Model-tab control sets it per model. Changing it re-runs the pre-flight.
- The production profile stops hard-coding the two flags: the executor and
  recovery read them from the sealed setting
  (`inputxml-linear-production-executor.js` and
  `inputxml-linear-production-recovery.js` pass `PRODUCTION_CAPABILITY_PROFILE`
  today). TRANSLATION keeps elongation and drops bend opening.
- The B31 pressure term is unaffected: longitudinal pressure stress is a
  code stress, not a structural load.

**D7 (owner).** The default when the file does not say. Recommendation:
**TRANSLATION_AND_ROTATION**, as today, so every existing benchmark and pass
mark stays put. The control and the label make the other choice one click
away, and the finding tells the user that CAESAR's own default is NONE. The
alternative (NONE, CAESAR's install default) matches more CAESAR jobs out of
the box but moves BM4_L and BM4 off their current parity until each benchmark
records its setting.

**Files.**
- New `src/workspace/lfea-bourdon-setting.js` (under 300 lines): the
  setting, its label and its finding.
- `production-capability-profile.js`: a function that returns the profile for
  a given setting, instead of one frozen constant.
- The pre-flight preparation and the executor/recovery call sites.
- `docs/PRACTICAL_ANALYSIS_POLICY.md`: a labelled-basis row.

**Acceptance.**
- New `scripts/lfea-bourdon-setting-check.mjs` (CI): BM4_L with each of the
  three settings. TRANSLATION_AND_ROTATION reproduces today's execution hash
  exactly. NONE removes every pressure load: IXP-WP equals IXP-W in
  displacement and reaction to 1e-9. The run identity differs between
  settings.
- BM4_L parity marks and every CAESAR comparison in CI unchanged.
- Locally, `lfea-accdb-sys-rdg-006-nodewise.mjs` with NONE: raise its pass
  marks to the new counts.

## Step 2 — Support friction (P1.1) — L 🔒(D1)

**Status (2026-12-05): done on `feature/support-friction`, D1 = on in every
weight case, with a Model-tab switch.** One change to the design below: the
rigid stick-then-slip iteration became a secant iteration on CAESAR's own
friction law, with its default friction stiffness (1,000,000 lb/in), so a
sticking support moves a little, as in CAESAR (`src/lfea/support-friction.js`).
Every support is a spring through zero of the law's stiffness at its last
movement, with Anderson's acceleration over the last four solves, at most 60
solves per case. A first version used Newton's method; it did not settle on
the large export's OPE case (policy, section "Support friction", "Method").
Friction starts from the gaps open and re-checks contact once it has settled.
Acceptance:
- BM4 SUS against CASE 17: 28/30 supports within 5%, 30/30 counting lift-off,
  the CASE 19 level; node 20030 holds with FX −2101 N (CAESAR −2086) and moves −0.0004 mm in Z
  (CAESAR −0.0004; was −0.58).
- BM4_L with friction off: parity marks unchanged.
- BM1 EXP ratio 1.014 (Bourdon NONE, as BM1 was run; was 0.968).
- Large export against CASE 8/2 (Bourdon NONE): SUS 286/288 support values and
  1478/1515 displacements inside, OPE 247/288 and 1375/1515; lift-off
  identical to CAESAR in both. OPE settles in 53 solves (Newton's method:
  231/1047, unsettled).
- **Short of the acceptance below:** OPE is 13 support values under the
  2026-12-04 friction-free count (260); SUS meets it (274). The differences
  sit at friction loads beside lateral gaps and one run (4449–4570) 2.9 mm off
  in Z (policy, "Support friction"). Open.
- Not done here: derived support loads (Fa, Fl, Fv) left out the friction force,
  which is in the node reactions (labelled on Results), and `lfea-m047-stage2-friction`
  failed on its pinned L5 hash. Both done on 2026-12-06 (step 3 of
  `docs/NEXT-5-STEPS-2026-12-06.md`): Fa, Fl and Fv include friction, and the
  hashes are re-pinned (metadata only), the check in CI.

The design in `docs/NEXT-PHASES.md` P1.1 stands: a force-based Coulomb
iteration nested after the normal-contact active set, sealed as
`lfea-support-friction/v1`, `sourceId: LFEA_SUPPORT_FRICTION_COULOMB_ITERATION`.
What this session adds:

- **A second benchmark.** The large export has μ = 0.3 on all 143 supports and
  both CAESAR pairs: with friction (CASE 8 SUS, CASE 2 OPE) and without
  (CASE 12, CASE 10). The friction effect is large: node 310 carries
  FX 13.6 kN in CASE 2 and −1.0 kN in CASE 10. Add a friction comparison
  to `lfea-accdb-sys-rdg-006-nodewise.mjs` (IXP-WP against CASE 8, IXP-WPT
  against CASE 2) with its own pass marks.
- **Gaps come first.** Friction acts only at supports in contact, so it
  depends on the gap and lift-off states. Those now match CAESAR in OPE on the
  large export (four lifted supports, identical), which is the base friction
  needs.
- **Split first.** `src/lfea/unilateral-active-set.js` is 375 lines. Split
  candidates, iteration and labels into separate modules before adding
  friction, as P1.1 says.

**Acceptance:** as P1.1, plus: on the large export, the friction cases come
within the friction-free counts of section 4.2 of the 2026-12-04 report.

## Step 3 — ACCDB raw-unit audit — S–M

**Status (2026-12-04): done on `feature/accdb-raw-units`.** The audit table
and four open findings are in `docs/PRACTICAL_ANALYSIS_POLICY.md` ("ACCDB
raw-unit audit"). One correction to the design below: CAESAR's `TRANS` is its
own unit, not force over length (BM4_L is mm and N, but N/cm for stiffness),
and the same was wrong for InputXML `<TRANS_STIFF>`, so both are fixed.

**Why.** The gap bug (3 mm read as 3 m) came from one trap: an ACCDB bundle
declares `lengthUnit: 'm'` while its raw child attributes stay in the file's
unit. `sourceRawLengthToSiFactor` now handles lengths. Other raw values have
the same exposure.

**Do.**
1. List every reader of a child feature's `rawAttributes` (grep for
   `rawAttributes?.` and `rawAttributes.` under `src/lfea` and
   `src/core/linear-piping-analysis-consumer`). For each, record the
   dimension and how it is converted.
2. **Restraint STIFFNESS.** The ACCDB geometry summary sets no
   `inputXmlStiffnessToSiFactor`, so a declared spring rate from an ACCDB
   reads as unresolved. Set the factor from the ACCDB units (TRANS "N./mm."
   → N/m), using the same rule as `springRateToSiFactor`.
3. **Rigid weights** (`RIGID[...]` features): confirm the force unit is
   converted with the ACCDB force factor, not assumed N.
4. Anything without a rule gets one through `restraint-spring-rate.js`
   (renamed to `source-raw-units.js` if it grows), never an inline factor.

**Acceptance.** New `scripts/lfea-accdb-raw-units-check.mjs` (CI) builds two
in-memory BM4_L variants:
- the same model restated in inches and pounds (coordinates, sizes, gaps,
  stiffness, rigid weights all converted, INPUT_UNITS changed to match). It
  must solve to the same displacements and reactions as BM4_L to 1e-6
  relative;
- one support with a declared stiffness (e.g. 175 N/mm). It must reach the
  solver as 175,000 N/m.

## Step 4 — ACCDB T2/T3 and hydrotest cases — M

**Status (2026-12-05): done on `feature/accdb-t2-t3-hydrotest`; the hydrotest
meets the large-export acceptance, T2 and T3 do not (open).** Owner decision:
each T2/T3 temperature load carries the mean expansion coefficient at its own
temperature (`meanExpansionCoefficient`, sealed); T1 loads are unchanged.
Corrections to the design below:
- The hydrotest weight leaves out the insulation, as CAESAR's WW. Inferred
  from BM4_L's CASE 1: its supports carry 96,302 N, LFEA 96,298 N without
  insulation and 112,192 N with it. Neither export stores a hydrotest fluid,
  so the water is a labelled default, 1000 kg/m³ (`LFEA_HYDROTEST_WATER_DEFAULT`).
- With specified displacements in the model no T2/T3 case is built (CAESAR
  pairs D2/D3 with them, which are not read). Spring-hanger preloads are not
  added to the new cases.

Acceptance:
- CI (`lfea-accdb-other-conditions-check`): BM4_L with T2 = T1 gives IXP-WPT2
  equal to IXP-WPT to 1e-9. Also on BM4_L, the hydrotest against CASE 1:
  85/90 support values and 319/330 displacements inside. CASE 1 carries
  friction (36/90 without it); BM4_L's CASE 2 (W) does not (90/90 without).
- Large export (local; Bourdon NONE, friction on, as CAESAR ran these cases),
  against the bar of the CASE 10 counts, 276 support values and 1192
  displacements:

  | LFEA vs CAESAR | Support values inside | Displacements inside | Friction |
  |---|---|---|---|
  | IXP-HYD vs CASE 1 (HYD) | **286 / 288** | **1478 / 1515** | settled in 3 solves |
  | IXP-WPT3 vs CASE 6 (OPE, T3 −2 °C) | 249 / 288 | 1147 / 1515 | settled in 48 |
  | IXP-WPT2 vs CASE 4 (OPE, T2 85 °C) | 204 / 288 | 1030 / 1515 | stopped at the 60-solve cap |
  | IXP-WPT vs CASE 2 (step 2, for comparison) | 247 / 288 | 1375 / 1515 | settled in 53 |

- **Short of the acceptance:** T3 is 27 support values under the bar, about
  where T1 with friction sits (step 2's open gap). T2 is 72 under, and its
  friction never settles: the largest miss is the gapped X support at 8100,
  where CAESAR carries 9.2 kN and LFEA 1.1 kN. Friction-free, T2 and T3 match
  far worse (110 and 114 support values), so the gap is in the friction
  solution, not shown to be in the temperature input. T3's coefficient at
  −2 °C is an extrapolation of the default curve (back-calculated at 82, 120
  and 325 °C). Open. Pass marks are the measured counts.
- Existing pairs unchanged (IXP-WP 288, IXP-WPT 276, with friction 286 and 247).

**Why.** CAESAR models usually carry more than one operating temperature,
and a hydrotest. LFEA builds W, WP and WPT (T1) only. The ACCDB import names
T2–T9 and hydrotest as unread (`accdb-unread-features.js`). The large export
has CAESAR output for T2 (CASE 4), T3 (CASE 6) and hydrotest (CASE 1),
so this can be benchmarked straight away. Its values: T1 70 °C, T2 85 °C,
**T3 −2 °C** (a cold case, below ambient: the thermal default must handle a
negative temperature change), P1 1.5–4.6 MPa, hydrotest 2.25–6.9 MPa.

**Do.**
- Read `TEMP_EXP_C2`, `TEMP_EXP_C3` (already in the field specs as
  `operatingTemperature2`) and `HYDRO_PRESSURE`, with the hydro fluid density.
- Build IXP-WPT2, IXP-WPT3 (W + T2/T3 + P1) and IXP-HYD (water-filled weight +
  hydrotest pressure), each only where every element has the value. A partial
  set leaves the case out with a finding, as T1 does today
  (`withoutUnbuiltThermalCase`).
- The case picker offers them; the default selection stays W, WP and WPT.
- EXP for T2/T3 (OPE − SUS), so the B31 expansion check can cover the worst
  temperature. Report which case governs.

**Acceptance.**
- Local: the nodewise script compares IXP-WPT2/WPT3 with CASE 4/6 and IXP-HYD
  with CASE 1. Their within-tolerance counts are at least the CASE 10 counts.
  Note: CASE 4/6/1 carry friction, so compare after step 2, or record the
  friction-free gap honestly.
- CI: a BM4_L variant with T2 = T1 gives IXP-WPT2 equal to IXP-WPT to 1e-9.

## Step 5 — Uniform g-loads and the occasional check (P2.1, first part) — L 🔒(D2)

**Why.** The large export defines three uniform g-loads in `INPUT_UNIFORM`
(`UTYPE` 1 = g): U1 = 0.16 g in X, U2 = 0.107 g in Y, U3 = 0.16 g in Z. It
has CAESAR output for eight seismic combinations, CASE 13–20.
That is the CAESAR occasional benchmark that `docs/NEXT-PHASES.md` D3 asked
for, though it is local only because the file is client data.

**Do (first part of P2.1):**
1. Read ACCDB `INPUT_UNIFORM` (vectors 1–3, in g when `UTYPE` = 1, the
   CAESAR sentinel meaning "not set") into equivalent-static load primitives
   on every element's mass, including contents and insulation.
2. Build the U1, U2 and U3 primary cases, and the OPE combinations CAESAR
   builds (W+T1+P1 ± U1 ± U2, ± U2 ± U3), solved as their own cases. One-way
   supports need their own active set per case, which the solver already does.
3. Compare with CASE 13–20 in the nodewise script.
4. The B31 occasional check (SL + SO ≤ k·Sh, D2) follows once the cases
   match. It needs the scalar combinations of P2.2.

**Acceptance.** Local: CASE 13–20 support loads within the CASE 10 counts.
CI: a cantilever under 1 g sideways matches the closed-form tip moment and
reaction exactly.

---

## Owner decisions for these steps

| # | Decision | Needed by | Recommendation |
|---|---|---|---|
| D7 | Bourdon default when the file does not say | Step 1 | TRANSLATION_AND_ROTATION (as today), with a Model-tab control and a finding that says CAESAR's own default is NONE |
| D1 | Which cases carry friction by default | Step 2 | All weight-bearing cases, with a Model-tab toggle (as in `docs/NEXT-PHASES.md`) |
| D2 | Occasional allowable factor k, and whether seismic applies by default | Step 5 | k = 1.33 (labelled); seismic only when the model defines it |

## How to run each step

Each step is its own branch and PR, following the recipe in
`docs/HANDOVER.md` section 11:
1. A labelled default, decided first.
2. New modules under 300 lines.
3. Anything that changes results is sealed.
4. A label wherever the value is used.
5. A CI check, plus the CAESAR comparison where one exists.
6. Policy-doc row and evidence.
7. The full gate, then the PR.

Rerun the two local scripts for the large export after steps 1–5. Pass marks
only go up.
