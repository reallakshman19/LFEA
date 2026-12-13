# Practical analysis policy

Adopted 2026-11-25 at the owner's direction. LFEA inherited AA3's
fail-closed design, where every missing authority, basis or review stopped
the analysis. That made real models unusable. LFEA follows this rule
instead:

> **Stop only when the analysis is physically or numerically impossible.
> Everything else runs on a declared basis and is labelled.**

## What still stops

- Unreadable or invalid input (unparseable XML, missing geometry, unknown
  units that cannot be resolved).
- A model that cannot be solved: mechanism or singular stiffness, or a
  solve that fails its residual, equilibrium or energy gates.
- Pre-flight `BLOCK` findings for physically invalid input. These cannot
  be authorized.
- An ACCDB feature with no run that describes the same piping system: an
  expansion joint (it would be built as solid pipe), an element offset, a
  connected-node support (except a rigid anchor between two nodes at the
  same point, which is joined: see the table), a restraint kind the solver does not model
  (snubber, rotation stop, rod, bilinear "2" support, spring), or a vertical
  axis other than +Y (gravity here acts along -Y). Each has its own finding
  naming the element or node (see "ACCDB models other than BM4_L" below).

## What runs on a labelled basis instead

| Gate (before) | Now | Label shown |
|---|---|---|
| `BRANCH_FACTOR_EDITION_AUTHORITY_UNRESOLVED`: welding tees refused without an explicitly chosen B31/B31J edition. Bends also fell back to straight chords. | Default basis: ASME B31.3 2022 + B31J 2017, with the smooth-90° correction (CAESAR applies it on BM4_L). The sealed authority uses `sourceId: LFEA_DEFAULT_ASSUMED_BASIS`, and the control on the Source tab changes it. | "ASSUMED (default): … Choose below to change." |
| Pre-flight `WARN` required a reviewer name and reason before Run | Sealed automatically through the same governed path. The approver is recorded as `NOT ENGINEER-REVIEWED (LFEA auto-accept)`; the reason lists the warning count. | Status line and basis line: "results are NOT ENGINEER-REVIEWED" |
| Support loads: `GOVERNED_INTERFACE_SET_REQUIRED`, `EXPLICIT_UP_GLOBAL_REQUIRED`, `EXPLICIT_PARALLEL_TOLERANCE_REQUIRED` | Every Run derives one support per restrained node from the constraints the solve actually used (`src/lfea/derived-support-authority.js`). Up is the opposite of solve gravity (+Y), the axes are global X/Y/Z, and the parallel tolerance is 1e-6. It is staged, accepted as `NOT ENGINEER-REVIEWED (LFEA derived supports)` and published through the same governed chain, with `sourceId: LFEA_DERIVED_FROM_MODEL_RESTRAINTS`. If derivation fails, Results are unaffected. | Results, support panel, "Support basis": "DERIVED from the model restraints used by the solve … NOT ENGINEER-REVIEWED." |
| B31 code check: `GOVERNED_CODE_PROFILE_REQUIRED`, `GOVERNED_EDITION_DATASET_REQUIRED` (pasted sealed JSON) | The Code tab takes two numbers, Sc and Sh in MPa, and **Run B31.3 code check** builds everything else (`src/lfea/practical-b31-check.js`). That means one SUSTAINED check per straight-pipe element end in each run weight case, unity stress factors on straight pipe, W = 1, Sc at 70 °F and Sh at the material's design temperature. It is staged, accepted as `NOT ENGINEER-REVIEWED (LFEA user allowables)` and published through the governed chain. Later Runs repeat it with the same values. | Results, B31 panel, "Code check basis": "Allowables entered by user (Sc=…;Sh=…) … NOT ENGINEER-REVIEWED." |
| One-way supports (CAESAR "+Y" etc.) solved as two-way, so a support could pull the pipe (`GENERIC_APPROX_UNILATERAL_LINEARIZED`) | On by default: active-set iteration per load case (`src/lfea/unilateral-active-set.js`, `sourceId: LFEA_UNILATERAL_ACTIVE_SET_ITERATION`, reviewer `NOT ENGINEER-REVIEWED (LFEA unilateral active set)`). Solve; release every rigid one-way support whose reaction opposes its only direction; re-solve; re-engage any whose pipe moves back into it; stop when the set is stable, at most 20 solves per case. The record (per case: status, solve count, lifted-off supports, history) is sealed into the raw execution batch hash. A lifted-off support reports a reaction of exactly zero, so derived supports show it as zero. It never blocks: if a case cycles, hits the cap, or a release cannot be solved (for example a mechanism), the last solved state is published and the status says so. One-way springs stay linear and are counted. | Results, "One-way and gapped support basis": "One-way supports solved by active-set iteration (LFEA_UNILATERAL_ACTIVE_SET_ITERATION): … lifted off (nodes) … NOT ENGINEER-REVIEWED". The support basis lists the lifted-off supports. |
| Gapped supports (CAESAR `GAP` > 0 on a guide or limit stop) treated as closed (`GENERIC_APPROX_GAP_CLOSED`) | On by default, in the same active-set iteration and record. A gap is a contact with a distance g: one side for a one-way gapped support, both sides for a two-way guide or limit. The first solve sees every gap open. An open gap closes when the pipe moves past g, and the solver then holds the pipe at exactly g (a constraint offset, `SOLVER_CONSTRAINT_OFFSET_INVALID` if malformed). A closed gap opens again when its stop pulls. Open gaps report zero. A gap whose length unit cannot be resolved stays closed and is counted. | Same "One-way and gapped support basis" line: "… gaps N closed (node DOF ±g mm) / M open …". |
| B31 check refused anything but exact straight pipe, so reducers and tees went unchecked | Reducer and tee elements, and since 2026-11-28 bend leads and arc chords, are B31 targets too (`src/lfea/practical-b31-fittings.js`, `sourceId: LFEA_PRACTICAL_B31_FITTINGS`, B31.3 2022 + B31J 2017 factors). **Reducer** (a CAESAR reducer record): both ends get the B31J Table 1-1 reducer SIF. The `DIAMETER2` end is checked with that size (the matching-pipe rule), and that is the only case where an end section may differ from the element's OD. CAESAR's `ALPHA`, `R2` and `L2` are used where given. Where they are 0, labelled defaults stand in: cone half-angle from the element geometry, r2 = 0.1·D2, L2 = 0.1·L, body wall = T1. **Welding tee** (CAESAR SIF type 3, three legs): B31J run or branch SIF, where the run is the two most nearly opposite legs. In-plane is local my on every leg: production solves each tee leg with the B31J branch modifier, whose reference vector is the tee-plane normal (since 2026-11-28; see "Tee plane mapping" below). Tee quality is `UNVERIFIED`, so no 1.26 reduction. **Weldolet** (CAESAR SIF type 5) run ends: SIFs back-calculated from CAESAR's BM4_L output (`src/lfea/lfea-weldolet-default.js`, `LFEA_DEFAULT_WELDOLET_CAESAR_BACKCALC`, NOT ENGINEER-REVIEWED: LFEA has no B31J weldolet equations). Expansion uses i = (R/T)^0.43 in and out of plane and axial, and i_t = 1.2 (R/T)^0.46. The sustained index is min(0.75 i, √i), with axial 1. These reproduce CAESAR to 1e-6 (until 2026-11-28 the Table D300 welded-on fitting SIF was used; see "Weldolet run ends" below). Branch ends stay at 1. Other fittings stay at i = 1 and are counted. Never blocks. | Code check status line: "B31J SIFs at N reducer end(s) and M welding-tee end(s) (LFEA_PRACTICAL_B31_FITTINGS); CAESAR-fitted SIFs at W weldolet run end(s), LFEA default (LFEA_DEFAULT_WELDOLET_CAESAR_BACKCALC), no B31J weldolet equations; K fitting end(s) not covered, unity factors". |
| B31 check had no expansion (displacement stress range) category | When the run has an operating case (`IXP-WPT`, else `IXP-WT`) and a sustained case (`IXP-WP`, else `IXP-W`), every sustained end also gets a `DISPLACEMENT_STRESS_RANGE` check on the operating minus sustained actions (CAESAR's EXP = OPE − SUS). Stress is B31.3 (2016+) Eq. (17), SE = √((\|Sa\| + Sb)² + (2St)²) with Sa = ia\|Fa\|/A, on the nominal section (a reducer end at that end's size), with the fitting's displacement SIFs. Allowable is Eq. (1a), f (1.25 Sc + 0.25 Sh), with f = 1 (`NOT ENGINEER-REVIEWED (LFEA default: f = 1, 7000 cycles or fewer)`). The engine rule is `DISPLACEMENT_RANGE_COLD_HOT_CYCLE_REDUCTION_EQ17_AXIAL_TORSION_V1`; profiles on the original rule keep the B31.3-2006 form. | Code check status line: "B31.3 expansion check: N check(s), IXP-WPT minus IXP-WP, allowable f (1.25 Sc + 0.25 Sh), f = 1 (LFEA default)" (the weldolet under-prediction warning was dropped on 2026-11-28, once weldolet SIFs came from CAESAR). |
| InputXML bends with CAESAR station nodes (`NODE1`/`NODE2`) refused an arc (`BEND_INTERNAL_STATION_GEOMETRY_NOT_SUPPORTED`) and ran as straight chords (`GENERIC_APPROX_BEND_STRAIGHT_CHORD`). Every bend in BM4 (11) and BM1 (2) has station nodes. | Resolved from the corner, CAESAR's own convention: FROM→TO runs along the incoming leg to the corner, and the next element leaves along the outgoing leg; the tangent points sit R·tan(θ/2) back on each leg (`src/core/geometry/adapters/inputxml-bend-corner.js`, tangent basis `INPUTXML_CORNER_INTERSECTION_V1`). It is the same arithmetic as ACCDB's `ACCDB_CORNER_INTERSECTION_V1`, and the bend then follows the same retopology. A bend whose corner is not a simple two-span corner, or whose radius does not fit, stays a chord with the diagnostic. | Pre-flight diagnostic `BEND_CORNER_ARC_GEOMETRY_RESOLVED` per bend; the chord limitation disappears from the retained list. |
| Requested cases defaulted to weight only, so no expansion check ran until the user applied a selection on the Model tab | When no selection has been applied, the Source workflow requests weight, the sustained case (`WEIGHT_PRESSURE`) and one operating case (`WEIGHT_PRESSURE_TEMPERATURE`, else `WEIGHT_TEMPERATURE`) that the model has (`src/workspace/lfea-default-case-selection.js`). If that set would block a model the weight-only pass did not, weight only is kept. Applying a selection replaces it. | Source facts: "Requested cases: IXP-W, IXP-WP, IXP-WPT (LFEA default: weight, sustained and operating cases; change on the Model tab)". |
| The Source tab took InputXML only; a CAESAR ACCDB could be analysed only by the scripts | The Source tab imports `.accdb`/`.mdb` too (`src/workspace/lfea-accdb-source.js`). The eleven INPUT_* tables are read in the page (nothing is uploaded), with a SHA-256 over the exact bytes, and pre-flight runs through the same governed chain as InputXML (`linear-piping-accdb-intake.js`), so every default above applies. A file without the CAESAR model tables is refused and the previous source stays. BM4_L through the Source workflow on app defaults (`scripts/lfea-accdb-source-import-check.mjs`): SUS 122/128 ends within 1% of CAESAR CASE 6, all 128 within 5%; EXP straight pipe a median 0.34% from CASE 14, 67/77 within 5% (3.38% low and 63/77 before the thermal default below). | Source facts: "Format: CAESAR II ACCDB (model tables read in the browser)". |
| InputXML was diagnosed in its own length unit (mm or in) but given the 25 mm geometry allowance in metres, i.e. 0.025 mm. So BM4 as CAESAR exported it blocked on its three 1 mm backtracking elements (seven `TOPOLOGY_COLLINEAR_SEGMENT_OVERLAP`), which the ACCDB path accepts in BM4_L | The allowance is passed in the source unit (`lfeaProximityOptionsForSourceUnit`, `src/workspace/lfea-geometry-allowance.js`): 25 mm whatever the file's unit, and no allowance for a unit LFEA does not know. The overlaps are still detected and named, as ADVISORY "accepted within the declared 25 allowance"; anything past 25 mm still blocks (a 30 mm backtrack in BM4 does). The model runs as written, as CAESAR ran it; the bounded sign-flip repair (`InputXML_BM4.repaired.xml`) stays a benchmark variant. BM4 as exported vs Output_BM4: SUS straight pipe 100/111 within 1% of CASE 19; EXP straight pipe at a CAESAR-like strain a median 3.71% (3.55% repaired). | Pre-flight findings: "IX-S89 and IX-S93 classify as collinear overlap, accepted within the declared 25 allowance." |
| An element whose declared delta does not close its loop blocked at any miss over 1e-6 (`TOPOLOGY_ELEMENT_DELTA_CLOSURE_MISMATCH`). Real models miss by 0.0009 to 8.4 mm from rounded deltas | A miss within the same 25 mm allowance, in the source unit, is ADVISORY: "misses by …, accepted within the declared 25 allowance", and the solved node coordinates are used (`topology-graph-diagnostics.js`, `topologyOptions`). A larger miss still blocks. | Pre-flight finding on the element. |
| Two restraints on one node and DOF blocked (`MODEL_RESTRAINT_TARGET_DUPLICATE`): the same guide typed on two adjacent elements, a Y support repeated. Five of seven real models had them | A restraint whose every DOF is held rigidly both ways (no gap, spring or connecting node) by another restraint at the same node is merged into it, listed and not compiled (`inputxml-restraint-duplicate-merge.js`, `LFEA_RESTRAINT_DUPLICATE_MERGED`). That is exact in a linear analysis: a rigid hold in parallel with anything is the rigid hold. Duplicates no rigid hold covers (connecting nodes, two springs) still block. CI: a copied guide on BM4 merges and changes no displacement. | Pre-flight finding per merged restraint, CONDITIONAL. |
| A CAESAR hanger with no spring rate (a request for CAESAR's hanger design) blocked (`MODEL_HANGER_PREDEFINED_DATA_INCOMPLETE`) | Two passes (`src/workspace/lfea-hanger-design.js`): a weight-only solve with each such hanger held rigid (`LFEA_HANGER_RESTRAINED_WEIGHT_PASS`), then each hanger is a constant-effort support of its restrained-weight reaction in every weight-bearing case (`LFEA_HANGER_CONSTANT_EFFORT_DEFAULT`, reviewer `NOT ENGINEER-REVIEWED (LFEA hanger restrained-weight pass)`), the batch it came from sealed with the load. That is CAESAR's design load without its spring selection, so the up-to-25% load variation of a real spring is not modelled. A hanger on a node a rigid restraint already holds carries nothing; a negative reaction gives no load. If the weight pass cannot run, the model stays as it was and the Source tab says why. CI: a hanger in place of BM4's +Y support at 20300 carries that support's reaction (357.008 N) exactly. | Pre-flight finding per hanger; load ledger "constant-effort". |
| A bend whose tangent point lands on a node (the next node at the far tangent, or the bend leaving straight off its FROM node) blocked (`BEND_RETOPOLOGY_TANGENT_OVERRUN`, or a zero-length segment) | A tangent within 1e-4 of the span's length of its end node is on that node (`BEND_TANGENT_AT_NODE_FRACTION`, `bend-retopology-geometry.js`). The node moves onto the exact tangent; at the far end the next element lies wholly in the arc and is consumed, and the corner working point is retired into that node, so anything bound to it moves with it. A consumed element that carries an applied load blocks. CI: BM4's element after the 381 mm bend shortened to 381 mm is consumed and the model runs. | None beyond the bend; the consumed element has no segment. |
| The smooth-90° default (above) was passed to every bend, and the factor calculator refuses it on anything but 90°, so any model with a 45° bend blocked (`BEND_FACTOR_SET_NOT_QUALIFIED`) | The correction applies only to 90° bends, within the calculator's own 1e-6° ("where applicable"); other angles keep their uncorrected factor. CI: BM4 with one bend turned to 45° runs. | Bend factor record. |
| A tee whose run legs were not collinear within 1 + cos θ ≤ 1e-9 (0.003°) blocked (`PIPING_COMPONENT_BRANCH_RUN_NOT_IDENTIFIED`); a real tee was 0.008° off | 1e-6, i.e. 0.08° (`LFEA_PRACTICAL_RUN_COLLINEARITY_V1`, `inputxml-production-branch-modifiers.js`). | Branch factor record. |
| CAESAR specified displacements (InputXML `DISPLACEMENTS`, how a nozzle anchors a line) were not read at all, so a nozzle-anchored model solved as if free | Read (`inputxml-specified-displacement.js`): a DOF with a value in any vector is held in every case (a prescribed slot); vector 1 (D1) moves it in the T1 cases, CAESAR's W+D1+T1+P1 (`LFEA_SPECIFIED_DISPLACEMENT_D1_WITH_T1`); since 2026-12-08 vectors 2 and 3 move it in the T2 and T3 cases, W+D2+T2+P1 and W+D3+T3+P1 (`LFEA_SPECIFIED_DISPLACEMENT_D2_D3_WITH_T2_T3`), and a model with displacements gets its T2 and T3 cases (before, it got none); a vector that leaves a held DOF blank holds it at zero, as in CAESAR; vectors 4–9 are counted, not applied; a DOF unset in every vector is free. Length in the source's raw unit (an ACCDB's in the file's unit, `sourceRawLengthToSiFactor`), rotation in degrees. A record on a node the model does not have is listed and ignored (`LFEA_DISPLACEMENT_NODE_ABSENT_IGNORED`). A DOF both displaced and restrained blocks. **ACCDB since 2026-12-08** (step 1 of `docs/NEXT-5-STEPS-2026-12-08.md`): `INPUT_DISPLMNT` is read, only when it has rows, into the same records (`accdb-source-child-features.js`, one per DISP_NUM of the element's DISP_PTR set); a node a CNODE anchor joins carries its displacement to the joined node; a non-zero D4–D9 is named (`ACCDB_DISPLACEMENT_VECTORS_NOT_RUN`, ADVISORY). CI: BM4's anchor as an all-zero displacement reproduces the anchored solution exactly; D1 DZ = 5 mm moves the node 5 mm in WPT and not in W (`lfea-real-model-defaults-check`). `lfea-accdb-displacement-check`: BM4_L's anchor at 22490 as a zero displacement gives the anchored W, W+P1, WPT, WPT2, WPT3 and HYD exactly; D1 5 mm, D2 7 mm, D3 −3 mm and 0.2° move it by exactly those in WPT, WPT2 and WPT3 and hold it in the rest; the ACCDB record and the same InputXML tag classify alike; an empty table leaves BM4_L's identity unchanged. No model in hand has specified displacements, so none is compared with CAESAR. | Pre-flight finding per record; load ledger "specified displacement". |
| ACCDB spring hangers (`INPUT_HANGERS`) were not read (`ACCDB_HANGER_NOT_MODELED`): the pipe was unsupported at each hanger | Read since 2026-12-08 (step 2 of `docs/NEXT-5-STEPS-2026-12-08.md`). `INPUT_HANGERS` is an optional model table, sealed only with rows. Each row of the set an element's `HGR_PTR` names (`HANGER_PTR`) becomes a HANGER record with CAESAR's own field names (`accdb-source-child-features.js`), the names CAESAR's InputXML `HANGER` tag uses too, so a hanger from either format is classified alike (`inputxml-predefined-hanger.js`). **Neither format holds a spring rate:** CAESAR's `INPUT_HANGERS` columns are `NODE`, `CNODE`, `CONST_EFF_LOAD`, `LOAD_VAR`, `RIGID_SUP`, `AVAIL_SPACE`, `COLD_LOAD`, `HOT_LOAD`, `MAX_TRAVEL`, `MULTI_LC`, the free-anchor fields, `NUM_HGR`, `HGR_TABLE`, `SHORT_RANGE` and the tag; only `OUTPUT_HANGERS` has a `SPRING_RATE`, for the springs CAESAR selected. So every hanger is one CAESAR would size, designed by the two-pass default (row above, `LFEA_HANGER_CONSTANT_EFFORT_DEFAULT`), locked in the hydrotest (`LFEA_HYDROTEST_HANGERS_LOCKED`). A predefined variable spring cannot be read from either export. **Declared values not used:** a hanger's `CONST_EFF_LOAD`, `COLD_LOAD`, `HOT_LOAD` and `CNODE` are not read; from an ACCDB they are named (`ACCDB_HANGER_DECLARED_DATA_NOT_READ`, CONDITIONAL, `ACCDB_UNREAD_FEATURE_OMITTED_V1`), from an InputXML not yet. Whether `CONST_EFF_LOAD` holds a constant-effort load, as its name says, or the hanger stiffness the neutral file's `HGRDAT(1)` keeps in the same position, is not settled; no model in hand declares one. A hanger on a node a coincident CNODE anchor joins hangs from the joined node. A `HGR_PTR` whose set is not in `INPUT_HANGERS` keeps `ACCDB_HANGER_NOT_MODELED`. CI (`lfea-accdb-hanger-check`, HGR-01 to 05, BM4_L): a hanger in place of the Y support at 20300 is designed to that support's W load (356.387 N, to 1e-6), and W is then the supported model's to 1e-9 (every displacement and every other reaction); in the hydrotest it is locked and carries the rigid support's load (1910.2 N); the ACCDB record and CAESAR's InputXML tag classify alike; without hangers the identity is unchanged. BM4's InputXML gives 357.008 N at the same node: the two files differ slightly as models. **Not compared with CAESAR output:** no model in hand has a hanger. | Pre-flight finding per hanger (designed, `LFEA_HANGER_CONSTANT_EFFORT_DEFAULT`); ACCDB with declared values: "1 hanger(s), at node(s) 20300, declare CONST_EFF_LOAD, … These are not used: …" |
| Thermal strain for carbon steel was a generic α = 1.17e-5 /K from 20 °C, which put BM4_L operating and expansion results 3.4% below CAESAR and BM4 (325 °C) 13.5% below | CAESAR's own strain, **back-calculated from CAESAR's output** (`scripts/lfea-caesar-thermal-strain-backcalc.mjs`; default in `src/workspace/lfea-thermal-default.js`, `LFEA_DEFAULT_THERMAL_CAESAR_BACKCALC`). In CAESAR's friction-free EXP case, weight and pressure cancel, so every straight element obeys stretch = εL + NL/(EA) whatever the supports did. ε per element comes from CAESAR's displacements and local axial force; the median per operating temperature is CAESAR's strain there. From 21 °C, A106 Grade B: **82 °C 0.00072931** (BM1, 1 span), **120 °C 0.00121097** (BM4_L: 44 spans, reproduces the independent 54-span record to 6e-8; BM1's 9 spans agree within 0.11%, its ambient being 21.1 °C), **325 °C 0.00406767** (BM4: 34 of 54 spans within 1e-6; the same 10 short elements stray in BM4 and BM4_L). Stored as the mean α from 21 °C (1.1956e-5, 1.2232e-5, 1.3381e-5 /K), read off linearly in temperature between the points and along the end slopes beyond them (`inputxml-thermal-default.js`); it extrapolates to 1.15e-5 at 20 °C. Used for every CAESAR carbon and C-Mn steel, since B31.3 Table C-1 gives them one expansion row (48 CAESAR numbers, `LFEA_CARBON_STEEL_MATERIALS`, names checked against `src/master-data/PCF_MAT_MAP.txt`; A106 B (106) and A334 Gr 6 (360) only until 2026-12-03, when an A516 vessel shell had no thermal load and its model threw). A model with any element still without a coefficient gets no T1 case (weight and sustained still run), and every thermal ledger row says why. Other materials keep the generic project authority, and a model-interval authority, where given, still wins. Outside 82–325 °C it is an extrapolation. The CAESAR material database will replace it. CI (`lfea-caesar-thermal-strain-backcalc-check`) re-runs the back-calculation and holds every point to it. On app defaults: **BM4_L** expansion straight pipe 45/77 within 1%, 67/77 within 5% of CASE 14, median 0.34% (was 3.38% low); operating vs CASE 5 displacement ratio 0.999 (was 0.967), worst node 0.15 mm (was 0.42), 46/47 support loads within 5% (was 43). **BM4** expansion straight pipe 39/98 within 1%, 77/98 within 5% of CASE 21, median 2.0%, CAESAR/LFEA 0.998 (was 4/98 within 5%, 13.5% low); OPE vs CASE 20 displacement ratio 0.9994 (was 0.893), 25/30 supports within 5% (was 18), 29/30 counting lift-offs (was 22), all five gap closures where CAESAR has them (20030 DZ, 20390 DX, 21480 DX and DZ, 21640 DX). **BM1** (probe, not in CI) expansion displacement ratio 0.968 (was 0.937); the rest was CAESAR's friction at nodes 70 and 80. With support friction and Bourdon NONE, as BM1 was run (2026-12-04), it is 1.014, in CI (`lfea-support-friction-check`, FRIC-09; section "Support friction"). | Source facts, "Thermal basis": "N heated element(s) on the LFEA default (…): carbon-steel strain back-calculated from CAESAR output at 82, 120, 325 C, from 21 C, at T1 … C (… extrapolated); NOT ENGINEER-REVIEWED". |
| Reducers ran as one uniform-section element at the large-end size (`GENERIC_APPROX_REDUCER_UNIFORM_SECTION`). The ten-cylinder condensation existed but stayed off, and a pressurized reducer would have been refused (`REDUCER_TAPERED_AXIAL_PRESSURE_BASIS_UNQUALIFIED`) rather than lose its pressure load | On by default since 2026-12-03 (`reducerExactMechanics`). Each reducer is ten midpoint-sampled cylinders condensed onto its two end nodes. Pressure elongation is carried cylinder by cylinder: each cylinder takes its own closed-end strain (1 − 2ν)·P·d²/(E·(D² − d²)), and the condensed element carries N = k_axial · Σ L_i·ε_i (`CLOSED_END_PRESSURE_AXIAL_STRAIN_TEN_CYLINDER_MIDPOINT_V1`, `reducer-condensation-augmentation.js`). NOT ENGINEER-REVIEWED: the conical wall's own pressure traction is not resolved. The basis is whole-model BM4_L parity (below), not a source rule. | Element limitation `UNQUALIFIED_SAMPLING_REDUCER_TEN_CYLINDER_MIDPOINT` on every reducer. |
| ACCDB features the adapter does not read (hangers, specified displacements, uniform and wind loads, nozzle flexibility, flange checks, T2–T9, P2–P9, hydrotest pressure) disappeared without a word: the run looked complete | Each kind raises one named finding listing its elements (`src/core/geometry/adapters/accdb-unread-features.js`, `ACCDB_UNREAD_FEATURE_OMITTED_V1`, `NOT ENGINEER-REVIEWED (feature declared in the CAESAR model, not modelled here)`). CONDITIONAL where it changes the results of the cases that are run (hangers, displacements until read, uniform loads, nozzle flexibility); ADVISORY where it only marks the edge of what is run (wind, flange checks, conditions beyond what is run: T4–T9 and P2–P9 since 2026-12-05, when T2, T3 and the hydrotest became cases, row "ACCDB T2, T3 and the hydrotest"). The run goes ahead without the feature. Uniform loads in g are read since 2026-12-07 (row "CAESAR uniform loads"); a uniform-load set with a vector in force per length keeps the finding. Specified displacements are read since 2026-12-08 (row "CAESAR specified displacements"); a DISP_PTR whose set is not in `INPUT_DISPLMNT` keeps the finding. Hangers are read since 2026-12-08 (row "ACCDB spring hangers"); a HGR_PTR whose set is not in `INPUT_HANGERS` keeps the finding. | Pre-flight finding, e.g. "The model declares 1 spring hanger(s) on element(s) 22. The pipe is left unsupported at each hanger, …" |
| ACCDB unit labels outside a short list (`lb./sq.in.`, `N./sq.mm.`, `kg./sq.cm.`, `kg.`, `kg.m.`, `kg./cu.m.`) stopped the import (`ACCDB_UNIT_TOKEN_UNSUPPORTED`) | CAESAR's own spellings are read (psi, MPa, kgf/cm², kgf, kgf·m, kg/m³, lb/ft³, g/cm³). A label still unknown is converted with the file's own factor from INPUT_UNITS (CLENGTH, CSTRESS, …: file units per inch, lbf, in·lbf, psi, lb/in³), `ACCDB_UNIT_FROM_FILE_CONVERSION_FACTOR_V1`, NOT ENGINEER-REVIEWED, CONDITIONAL (`src/core/geometry/adapters/accdb-unit-system.js`). Where the file gives both, they must agree to 0.1%; if not, nothing in that unit is converted and the model stops (`ACCDB_UNIT_LABEL_FACTOR_DISAGREE`). Temperature stays label-only (its factor has no offset). | Pre-flight finding: "… Converted with the file's own factor CSTRESS: 1 "…" = … SI, good to about five significant figures." |
| A declared spring rate (restraint `STIFFNESS`, hanger `SPRING_RATE`) from an ACCDB had no conversion, so any ACCDB model with one stopped (`INPUTXML_STRUCTURAL_SPRING_RATE_UNRESOLVED`). From an InputXML it was read as the file's force over its length, but CAESAR states rates in its own stiffness unit: BM1, BM4 and BM4_L write lengths in mm and stiffness in N/cm, so a rate came out ten times too stiff. A hanger's `COLD_LOAD` was converted with stiffness × length, the same error inverted. | Since 2026-12-04 (`src/core/linear-piping-analysis-consumer/source-raw-units.js`, formerly `restraint-spring-rate.js`). The rate is converted with the file's stiffness unit, ACCDB `INPUT_UNITS.TRANS` or InputXML `<TRANS_STIFF>`: read from its label and checked against its factor (`CTRANS` / `FACTOR`, file units per lbf/in). If the two disagree, nothing is converted, so a declared rate is refused. An unknown label uses the factor (ACCDB: `ACCDB_UNIT_FROM_FILE_CONVERSION_FACTOR_V1`, as for the other units). An InputXML file with `<UNITS>` but no `<TRANS_STIFF>` (no CAESAR export lacks one) reads the rate as force over length, `LFEA_STIFFNESS_UNIT_FORCE_PER_LENGTH_DEFAULT`, NOT ENGINEER-REVIEWED. `COLD_LOAD` uses the file's force unit. Every raw ACCDB child-feature value is converted from the bundle's `rawToSi` (length, force, stiffness), never from the `m` its coordinates were converted to. | ACCDB with an unknown label: pre-flight finding "… Converted with the file's own factor CTRANS …". InputXML without `<TRANS_STIFF>`: ADVISORY finding `LFEA_STIFFNESS_UNIT_FORCE_PER_LENGTH_DEFAULT`, naming each spring it applies to. |
| An InputXML exported without its reducer records (CAESAR drops them; BM4 has four, BM1 one) solved and checked each reducer as plain pipe at its own size: the cone's stiffness, weight and small-end pressure term were wrong, and a declared InputXML `<REDUCER>` was labelled ten-cylinder but solved as a uniform stick | Since 2026-12-03 (`src/core/geometry/adapters/inputxml-reducers.js`). Where exactly two elements meet at a node and their ODs differ by more than 1%, the element that ends there is a concentric reducer from its own size to the next element's, when it is plain pipe, the next element starts there, it is no longer than twice the larger OD (B16.9 reducers are at most about 1.6 times), and the next element declares a wall. Its small-end wall is the next element's. It is solved as ten cylinders and checked with the B31J reducer factors, cone angle, r2 and L2 from the reducer defaults above. A declared `<REDUCER>` now feeds the same solve (THICKNESS2 0 takes the joining element's declared wall). A size change the rule does not take stays plain pipe on both sides, named in `INPUTXML_SIZE_CHANGE_NOT_INFERRED` (ADVISORY). ACCDB models are not inferred: CAESAR's database keeps its reducer records. | Pre-flight `INPUTXML_REDUCER_INFERRED_FROM_SIZE_CHANGE` (CONDITIONAL), `sourceId: LFEA_REDUCER_INFERRED_FROM_SIZE_CHANGE`, `NOT ENGINEER-REVIEWED (reducer inferred from a size change, no reducer record in the file)`; the B31 note reads "inferred reducer …" |
| An ACCDB anchor with a connected node (CAESAR `CNODE`, used to tie a nozzle to a vessel model or one pipe to another) stopped the model (`ACCDB_RESTRAINT_CONNECTED_NODE_NOT_SUPPORTED`) | Since 2026-12-03 (`src/core/geometry/adapters/accdb-connected-anchors.js`). A rigid anchor (no stiffness) between two element-end nodes within 0.1 mm of each other is a rigid joint, so the two nodes are joined as one, numbered as the anchor's node (where CAESAR reports the anchor), on every element, SIF and restraint row. The anchor row is dropped: its force is internal to the joint, though CAESAR still lists it among restraint loads. The geometry adapter and the model-health source read the same joined tables. A guide or stop with a CNODE, an anchor with a stiffness, or two nodes apart still stop. | Pre-flight `ACCDB_CONNECTED_ANCHOR_JOINED` (CONDITIONAL), `labelledDefault: LFEA_CONNECTED_ANCHOR_AS_RIGID_JOINT`, `NOT ENGINEER-REVIEWED (anchor to a connected node at the same point, joined as one node)`, naming each pair ("70 to 71") |
| An element with a welding tee at each end (two tees back to back on a header) stopped the tee stage (`BRANCH_ELEMENT_MULTIPLE_JUNCTIONS`): the stage builds one set of B31J end springs and rigid offsets per element, in one local frame, and the two tees need not share a plane | Since 2026-12-03 (`src/core/geometry/adapters/tee-at-both-ends.js`, `inputxml-production-branch-modifiers.js`). The first tee in ASCII node order keeps its B31J flexibility on the element; at the other tee the element joins rigidly (slightly stiffer there than CAESAR). That tee's other two legs keep theirs, and both ends are still checked with B31J tee SIFs. The stage records each rigid join, and the import finding names the same elements and ends. | Pre-flight `TEE_FLEXIBILITY_AT_ONE_END_ONLY` (CONDITIONAL), `labelledDefault: LFEA_TEE_FLEXIBILITY_FIRST_END_ONLY`, `NOT ENGINEER-REVIEWED (tee flexibility at one end of an element that has a welding tee at each end)`, naming each element ("1030-1050") |
| Pressure elongation and bend opening were always applied (`pressureAxialThrust`, `pressureBourdon` hard-coded on in the production profile). CAESAR applies them only when the job's Bourdon setting says so, and its installation default is NONE; neither InputXML nor an ACCDB export records the setting | A per-model setting since 2026-12-04 (`src/workspace/lfea-bourdon-setting.js`): NONE (pressure stress only), TRANSLATION (pressure elongation, no bend opening) or TRANSLATION_AND_ROTATION (both). The default, when the user has not chosen, is TRANSLATION_AND_ROTATION, as before (`sourceId: LFEA_BOURDON_SETTING_DEFAULT`, reviewer `NOT ENGINEER-REVIEWED (LFEA Bourdon setting)`), so no existing result moves: BM4_L's execution hashes are unchanged. The Model tab sets it per model (kept by the file's SHA-256) and re-runs the pre-flight. The setting is sealed twice: in each pressure load's authorized effects and in the production capability profile (`productionCapabilityProfileFor`), whose hash the executor, recovery and publication case chains read back, so a run always uses the setting its pre-flight was prepared with. The B31 pressure stress is a code stress and stays on in all three. TRANSLATION is approximate at bends: the bend's MEC-21 pressure free state (`bourdon-expansion-augmentation.js`, the opening and the arc's own elongation together) is off, and only the frame elements' axial elongation remains. CI (`lfea-bourdon-setting-check`): on BM4_L, NONE makes IXP-WP equal IXP-W exactly, and the three settings give three run identities. | Pre-flight finding `LFEA_BOURDON_SETTING_DEFAULT` (ADVISORY, only on a model with pressure, only when defaulted): "Bourdon setting not in the file … CAESAR's own default is NONE. Choose the job's setting on the Model tab." Source facts, "Bourdon": the setting and whether it is the default; the Model-tab control shows the same label. |
| Support friction (CAESAR `FRIC_COEF`) was not applied (`GENERIC_APPROX_FRICTION_IGNORED`): supports slid freely, so BM4's sustained pipe slid where CAESAR CASE 17 holds it | Solved since 2026-12-04, on by default in every weight case (W, W+P, W+P+T; owner decision D1) except the operating combinations with uniform loads, solved without it as CAESAR ran them (owner decision 2026-12-07, row "CAESAR uniform loads"), `sourceId: LFEA_SUPPORT_FRICTION_COULOMB_ITERATION`, reviewer `NOT ENGINEER-REVIEWED (LFEA support friction)` (`src/lfea/support-friction.js`). A rigid translation restraint with μ > 0 slides in the translations its node leaves free, under CAESAR's friction law: F = −k_f·u while k_f\|u\| ≤ μN (stick), F = −μN·u/\|u\| beyond (slip), with k_f CAESAR's default friction stiffness, 1,000,000 lb/in. N is the restraint's own normal force (one-way or a closed gap: only the push). A secant iteration on that law (2026-12-05; it replaced Newton's method, which did not settle on a large model): each solve takes every support as a spring through zero of the law's stiffness at its last movement, min(k_f, μN/\|u\|), which with N fixed never raises the energy; Anderson's acceleration, weighted by those stiffnesses, combines the last four solves; to 1e-6 of the largest capacity, at most 60 solves per case. Friction can hold the pipe back from a gap, so friction starts from the contact state with its gaps open again and re-applies the contact rules once friction is within 10% (`LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE`; 1% until 2026-12-06, when that left T2 on the large export past three gaps, section "Friction on operating cases"), one change at a time. The solver takes each solve's friction as support springs (`src/core/linear-fea-solver/support-inputs.js`, which also takes support forces), refused on a held DOF, reported as one reaction row per node and DOF. It never blocks: at the cap, on a contact cycle or a failed solve the last solved state is published with a status. Sealed in the active-set record (schema `lfea-unilateral-active-set/v3`, block `lfea-support-friction/v1`: enabled, settingSourceId, cap, tolerances, per case its springs and friction summary). A coefficient on an anchor, spring, skewed or connected restraint is not applied and named. The Model tab switches friction off per model (`src/workspace/lfea-support-friction-setting.js`, default `LFEA_SUPPORT_FRICTION_DEFAULT_ON`, explicit `LFEA_EXPLICIT_SUPPORT_FRICTION_SETTING`); a run made with the other setting turns STALE. The hanger design's restrained-weight pass stays frictionless. **Derived support loads (Fa, Fl, Fv) include the friction force** since 2026-12-06 (step 3 of `docs/NEXT-5-STEPS-2026-12-06.md`): the support publication passes each case's friction slots, read from the sealed active-set record, to interface recovery (`supportInputSlots`, `src/core/linear-piping-interface/recovery.js`), which adds the reaction at each slot to the support at that node and names it (`SUPPORT_INPUT_REACTIONS_ADDED_AT_INTERFACE_NODE`); reactions at one node and DOF are summed. So every derived support equals its node reaction: on BM4 CASE 17, 30 of 30, 24 carrying friction, and 20030's load along the pipe is 2101 N against CAESAR's 2086 N (FX). Before, they left the friction out and Results said so. CI: `lfea-friction-support-loads-check` (FLOADS-01 to 04). CI: `lfea-support-friction-check` (closed-form stick and slip, sealing, solver refusals, never blocking, label, setting) and the BM4 CASE 17 / CASE 2 comparison in `lfea-bm4-cii-output-comparison-check`. | Results basis, "Support friction basis": "Support friction at 26 support restraint(s), on by default (LFEA_SUPPORT_FRICTION_DEFAULT_ON), solved per weight case (…): IXP-WP: 7 stick, 17 slip, 9 solve(s), CONVERGED; …" Results, support loads: "Friction at sliding supports (LFEA_SUPPORT_FRICTION_COULOMB_ITERATION) is included in Fa, Fl and Fv, as in the node reactions." Switched off: "Support friction switched off (…): N friction coefficient(s) not applied, those supports slide freely." Source facts and the Model-tab control, "Support friction": the setting and whether it is the default. |
| ACCDB T2, T3 and the hydrotest were read but no case used them (`ACCDB_EXTRA_OPERATING_CONDITIONS_NOT_ANALYSED`): only W, W+P1 and W+P1+T1 ran | Built since 2026-12-05 (step 4 of `docs/NEXT-5-STEPS.md`) as CAESAR builds them, W+T2+P1, W+T3+P1 and WW+HP: IXP-WPT2, IXP-WPT3 (IXP-WT2, IXP-WT3 without pressure) and IXP-HYD (`inputxml-linear-other-temperature-cases.js`, `inputxml-linear-hydrotest-case.js`). Each is built only where every element has the value; otherwise its ledger rows are blocked and say why (`THERMAL_CASE_NOT_BUILT_INCOMPLETE_COVERAGE`, `HYDROTEST_CASE_NOT_BUILT_INCOMPLETE_COVERAGE`). The Model tab offers them under "Other conditions", not selected by default (W, W+P1, W+P1+T1 stay the default). Support friction applies to them, as to every weight case. **Own coefficient (owner decision, 2026-12-05):** each T2/T3 temperature load carries the mean expansion coefficient at its own temperature (`meanExpansionCoefficient`, sealed in the load's hash), so an element strains as CAESAR's would at T2 or T3, not with the coefficient its material was evaluated at (T1). T1 loads do not carry it, and their hashes are unchanged. A T3 below installation is a cold case (negative ΔT). The default coefficient curve (row "Thermal strain") is back-calculated at 82, 120 and 325 °C, so T2/T3 outside that range are extrapolations. **Hydrotest:** water at 1000 kg/m³ (`LFEA_HYDROTEST_WATER_DEFAULT`, reviewer `NOT ENGINEER-REVIEWED (LFEA hydrotest: water at 1000 kg/m3, no insulation)`; neither export stores CAESAR's hydrotest specific gravity). The weight is pipe and water **without insulation**, as CAESAR's WW: rigids drop their insulation share and their fluid for water, reducers weigh themselves with water and no insulation. On BM4_L the supports then carry CAESAR CASE 1's total to 0.004% (96,298 N vs 96,302 N); with the insulation they carried 112,192 N. The hydrotest pressure acts with the model's Bourdon setting, at ambient temperature. **Specified displacements** move by D2 and D3 in the T2 and T3 cases since 2026-12-08, and hold at zero in the hydrotest (row "CAESAR specified displacements"; until then a model with displacements got no T2/T3 case, `OTHER_TEMPERATURE_CASE_NOT_BUILT_SPECIFIED_DISPLACEMENTS`, now retired). **Not added to these cases:** spring-hanger preloads. Constant-effort hanger loads ride with the weight in T2 and T3, as in every weight case. **Hanger locks (2026-12-06, step 3):** CAESAR's hydrotest case holds spring hangers locked, so in IXP-HYD every hanger, designed or predefined, is rigid along its line of action and carries no hanger load (`LFEA_HYDROTEST_HANGERS_LOCKED`, reviewer `NOT ENGINEER-REVIEWED (LFEA hydrotest: spring hangers locked, as in the CAESAR hydrotest case)`; `src/lfea/hydrotest-hanger-lock.js`). The lock is a grounded support spring of CAESAR's rigid stiffness, 1e12 lb/in, added to every solve of the hydrotest case (contact, friction and final) and sealed in the active-set record (block `hydrotestHangerLock`); the case drops its constant-effort load there. A hanger whose node a rigid restraint already holds vertically is not locked (the restraint carries it). No benchmark model has a hanger, so CI builds one: BM4 with a hydrotest pressure and a hanger in place of the +Y support at 20300. The lock carries 432.27 N, what the rigid support there carries in the same case, to 1e-6, and the node does not move; W keeps its constant-effort hanger (`lfea-hydrotest-hanger-lock-check`, HLOCK-01 to 03). A model without hangers is unchanged, its case description included. Bend pressure stiffening, where authorized, uses P1 in every case, the hydrotest included. **B31.3:** the expansion check runs for every operating case present (WPT, WPT2, WPT3 minus WP), and the Code tab names the governing range. **Envelope (2026-12-07, step 5):** with two or more operating cases, a sealed record (`lfea-b31-expansion-envelope/v1`, `src/lfea/native-b31-expansion-envelope.js`) keeps at each code point the range with the highest ratio and the case that gives it, bound to the published application's identity; the Code tab shows it as the card "Expansion envelope" (`LFEA_EXPANSION_ENVELOPE_PER_TEMPERATURE`: ranges between two operating cases, T2 to T3 say, are not formed; NOT ENGINEER-REVIEWED). On BM4_L, T1 governs at 295 of 296 points and T3 at one. The hydrotest gets no code check. CI (`lfea-accdb-other-conditions-check`, OTHER-01 to 06, BM4_L):<ul><li>T2 = T1 gives W+P1+T2 equal to W+P1+T1 to 1e-9;</li><li>the coefficient is sealed;</li><li>the hydrotest against CASE 1 has 85/90 support values and 319/330 displacements inside, with friction on.</li></ul>BM4_L's CASE 1 carries friction (36/90 without it); its CASE 2, W, does not (90/90 without). Large export: section "Node by node". | Case labels "W+P1+T2", "W+P1+T3", "WW+HP"; Results "Operating at T2 (weight + pressure + T2)", "Hydrotest (water-filled weight + hydrotest pressure)"; the hydrotest case's description names `LFEA_HYDROTEST_WATER_DEFAULT`, its reviewer, "without insulation" and "spring-hanger preloads are not added", and where hangers are locked "N spring hanger(s) locked (rigid), as in CAESAR's hydrotest case, with no hanger load (LFEA_HYDROTEST_HANGERS_LOCKED, …)"; ledger rows `IXLOAD:THERMAL-T2:…`, `IXLOAD:THERMAL-T3:…` (with the coefficient) and `IXLOAD:HYDROTEST:…` (limitation `LFEA_HYDROTEST_WATER_DEFAULT`). |
| CAESAR uniform loads (ACCDB `INPUT_UNIFORM`, U1–U3 in g: CAESAR's equivalent-static seismic) were not read: each raised `ACCDB_UNREAD_FEATURE_OMITTED_V1` and no case carried them | Read since 2026-12-07 (step 4 of `docs/NEXT-5-STEPS-2026-12-06.md`; `accdb-to-canonical-geometry.js`, `inputxml-linear-uniform-load-cases.js`). A vector in g (`UTYPE` 1) is a load of that many times the element's own weight per length, the weight its W case carries (pipe, contents and insulation; a rigid's weight), along the vector. It acts on the element that names the set (`ULOAD_PTR`) and on every element after it until another names one: CAESAR carries the pointer forward by element order. A reducer's ten-cylinder condensation replaces the line loads on it with its own weight, so a reducer is condensed under the combined acceleration instead (gravity where the case has it, plus each vector with its sign; `reducerAccelerationG`). **Cases** (none selected by default; Model tab "Other conditions"): Un alone (`IXP-U1` …, role `UNIFORM_LOAD`, class `EQUIVALENT_STATIC`; no friction, which applies to weight cases), and the operating combinations W+P1+T1 ± Uh ± Uv as cases of their own (`IXP-WPT.PU1.PU2` …, role `WEIGHT_PRESSURE_TEMPERATURE_UNIFORM`; on W+T1 without pressure), each solved with its own contact state. **No friction (owner decision, 2026-12-07):** the combinations are solved without support friction even where it is on (`LFEA_UNIFORM_LOAD_CASES_FRICTION_FREE`, reviewer `NOT ENGINEER-REVIEWED (LFEA: uniform-load cases solved without support friction, as CAESAR ran them)`; friction status `UNIFORM_LOAD_FRICTION_FREE`, record block `uniformLoadFrictionFree`). CAESAR ran the large export's CASE 13–20 so: none of its 52 +Y-only supports carries a sideways load in any of them, as in its friction-free CASE 10 and 12. Friction is not relied on under seismic load. **Pairing:** each vertical vector (|y| the largest component) with each other vector, both senses, in CAESAR's order ++, −−, +−, −+; with no vertical vector, each vector alone, both senses (`LFEA_UNIFORM_LOAD_COMBINATIONS_DEFAULT`: the ACCDB stores no load-case list, and this is the pairing the large export's CASE 13–20 use). Signs are CAESAR's: on the large export its CASE 13 (+U1+U2) supports carry −0.16 × 230,293 N in X and 0.893 × 230,293 N in Y, as LFEA's. **Not applied:** a vector in force per length (`UTYPE` ≠ 1) keeps the unread-feature finding; InputXML uniform loads are not read (no benchmark has them). **Twin (step 5, 2026-12-07):** with the combinations comes W+P1+T1 (no friction) (`IXP-WPT.NF`, role `WEIGHT_PRESSURE_TEMPERATURE_NO_FRICTION`; on W+T1 without pressure), the same loads as W+P1+T1 solved without friction (CAESAR's CASE 10), the base the B31 occasional check subtracts (`LFEA_OCCASIONAL_FRICTION_FREE_TWIN`; row "B31 occasional check"). Ticking a seismic case on the Model tab ticks the twin too. CI (`lfea-uniform-load-check`, UNIF-01 to 05):<ul><li>a 3 m cantilever under 1 g sideways carries −wL and −wL²/2 at its anchor, to 1e-9 (w = 1458 N/m);</li><li>a reducer cantilever carries its whole weight sideways through the condensation;</li><li>a combination equals W+P1+T1 plus U alone;</li><li>on BM4_L, 1 g down alone reproduces W at every support;</li><li>a model without uniform loads keeps its identity;</li><li>with friction on, a combination and the twin on BM4_L solve without it and equal the friction-off answers (the twin equals W+P1+T1 friction-off), while W+P1+T1 in the same run keeps it.</li></ul>Large export (section "Uniform g-loads (2026-12-07)"): CASE 13–20 have 271–284 of 288 support values and 1413–1510 of 1515 displacements inside, the same lift-offs, and support totals within 0.3%. | Case labels "U1", "W+P1+T1+U1+U2" …; Results "Uniform load alone (g times element weight)", "Operating with uniform loads (weight + pressure + temperature ± U)"; each description names `LFEA_UNIFORM_G_LOADS_FROM_CAESAR`, `NOT ENGINEER-REVIEWED (LFEA uniform loads: g times element weight, equivalent static)` and, on a combination, `LFEA_UNIFORM_LOAD_COMBINATIONS_DEFAULT`; ledger rows `IXLOAD:UNIFORM:…` (limitation `LFEA_UNIFORM_G_LOAD_EQUIVALENT_STATIC`); a combination's description and the Results friction line say "No friction in … (uniform-load cases and their W+P1+T1 twin, as CAESAR ran them: LFEA_UNIFORM_LOAD_CASES_FRICTION_FREE)"; the twin's label is "W+P1+T1 (no friction)", its Results role "Operating without friction (weight + pressure + temperature), the seismic base". |
| No B31 occasional check: the seismic (uniform-load) cases were solved but never code-checked | Since 2026-12-07 (step 5 of `docs/NEXT-5-STEPS-2026-12-06.md`; `src/lfea/practical-b31-check.js`, `native-b31-occasional-check.js`, `src/core/linear-piping-code-application/action-sources.js`). When a run has the sustained case (W+P1, else W), the twin W+P1+T1 (no friction) and seismic combinations, **Run B31.3 code check** adds one OCCASIONAL check per sustained point per combination. **Stress, CAESAR's default ABS combination:** S = SL + S(increment). SL is the sustained case's SUSTAINED stress at that point, compiled by the code application from the same inputs and cited by its sealed hash (`B31_SUSTAINED_SL:<case>:<hash>`), so it equals that point's SUSTAINED check exactly. The increment is the combination minus the twin (CAESAR's CASE 13 − CASE 10), with the sustained (nominal less corrosion) section and the sustained indices, as B31.3 para. 302.3.6(a) computes occasional stresses as SL is computed; both cases carry P1, so the increment carries no pressure (refused if they differ). Action source `OCCASIONAL_INCREMENT {sustainedCaseId, fromCaseId, toCaseId}`, its three recoveries sealed. **Allowable:** k·Sh, k = 1.33 (owner decision D2, `LFEA_OCCASIONAL_FACTOR_SOURCE`, `NOT ENGINEER-REVIEWED (LFEA default D2: k = 1.33, B31.3 para. 302.3.6(a))`), declared in the code profile for occasional category `LFEA_SEISMIC_UNIFORM_G`. The disclosure `CODE_ENGINE_OCCASIONAL_SUSTAINED_ABS_SUM` carries SL, its source and the increment's stress. **Refused:** a base that is not the twin of that combination, a caller-supplied SL, CASE_RANGE for OCCASIONAL. Without the twin in the run there is no occasional check and the status line says what is missing. CI (`lfea-b31-occasional-check`, OCC-01 to 05): a 3 m cantilever under 1 g sideways gives SL + (wL²/2)/Z at the anchor to 1e-9 and SL alone at the free end, +U and −U alike, allowable 1.33 Sh; the labels; the refusals; BM4_L with U1–U3 gets 8 × 296 occasional checks; the Model tab offers the twin unticked and ticks it with a seismic case. Large export: section "Occasional check (2026-12-07)". | Code tab card "Occasional", case "IXP-WP + \|IXP-WPT.PU1.PU2 − IXP-WPT.NF\|"; status line "B31.3 occasional check: N check(s), occasional SL(IXP-WP) + \|seismic increment\| (each of 8 uniform-load case(s) minus IXP-WPT.NF, without friction) on the sustained section, allowable k Sh, k = 1.33 (NOT ENGINEER-REVIEWED (LFEA default D2 …))"; Results "Code check basis" adds "Occasional: sustained SL + \|seismic case − W+P1+T1 without friction\| … k = 1.33 (LFEA default)." |
| A welding tee with only two pipes at its node (branch not modelled; BM4_L 20700) got no tee factors: its straight end was checked at unity and the bend ending there kept the bend SIF, so expansion there was 36.3% and 17.2% off CAESAR | Since 2026-12-09 (step 3 of `docs/NEXT-5-STEPS-2026-12-08.md`; `src/lfea/lfea-two-leg-tee-default.js`, `practical-b31-fittings.js`). CAESAR's own SIF there: the B31.3-2018 Appendix D welding-tee i_o = 0.9 / h^(2/3), h = 3.1 T / r, in and out of plane (the larger of that tee's two; with no branch there is no tee plane), torsion and axial 1, in expansion only; the sustained index stays 1. A bend whose TO node is that tee carries it at every arc chord end where it is larger than the bend's own SIF, and keeps its own sustained index. CAESAR printed exactly this (to 1e-6) in two runs, BM4_L CASE 14/6 and BM4 InputXML CASE 21/19, at one tee; the large export has no two-leg welding tee | `LFEA_DEFAULT_TWO_LEG_TEE_CAESAR`, "NOT ENGINEER-REVIEWED (LFEA default: CAESAR's expansion SIF at a welding tee with no branch modelled …)"; status line "CAESAR's expansion SIF at N end(s) at or into a welding tee with no branch modelled" |
| An InputXML bend element with a welding tee at its TO node (BM4 20690-20700) was typed by the tee and never got its arc: it ran as a straight chord (`GENERIC_APPROX_BEND_STRAIGHT_CHORD`), the one chord left in BM4 | Since 2026-12-09 (`inputXmlToCanonicalGeometry.js`): its arc is resolved like any bend's, as the ACCDB adapter already did; production already accepted a tee-typed element with an arc (`ARC_BEARING_COMPONENT_TYPES`). BM4 against CAESAR CASE 21: expansion within 1% 129 → 145 of 159 → 165 ends, median 0.27% → 0.15%; the end at 20700 from about 30% low to 0.07% | None: the bend is read as declared |
| A sustained or occasional check at an element's I end added the member's axial force with the wrong sign: a recovered end action is the joint pushing on the element, which at an I end is minus the member force, so a compression counted as a tension (BM1 riser 50-58 I: direct stress 20.19 MPa where CAESAR has 16.58, 14% high) | Fixed 2026-12-09 (step 3 of `docs/NEXT-5-STEPS-2026-12-08.md`; `codePointSectionAction` in `src/core/linear-piping-code-application/action-sources.js`). A code check takes the section's own action at its code point; an I end's signs flip. Only the sustained and occasional axial term changes (moments and torsion enter squared; range checks use \|Fa\| or none). Every BM4 end's axial stress now equals CAESAR's (Fa / A = AXIAL_STRESS − SLP) within 0.06 MPa, every reducer end's within 0.001 MPa. Not a default; a defect fixed |
| Arc chords were code-checked on the chord's own axis, half a chord angle off the arc tangent, so where torsion is large the two sides of a bend station split the same moment differently between torsion and out-of-plane bending (BM4_L EXP 20699 −5.4% / +5.2%) | Since 2026-12-09 (`src/lfea/lfea-arc-tangent-actions.js`, used by `native-b31-case-chain.js`): each chord end is checked on the arc's own axes there, torsion about the tangent and in-plane bending about the bend-plane normal, as CAESAR reports a bend. Element results and reports keep the chord axes. BM4_L expansion bends 27 → 44 of 44 within 1%, worst 5.4% → 0.5%; BM4 InputXML 36 → 49 of 49. A bend with no resolved arc keeps the chord axes |
| The Source tab's B31.3 edition reached the bend flexibility only: every fitting's SIFs and sustained indices stayed on B31.3-2022 + B31J 2017 (`LFEA_PRACTICAL_FITTING_PROFILE`), so with B31.3-2018 chosen, BM1's bends read up to 21% higher than CAESAR's 2018 run | Since 2026-12-11 (step 1 of `docs/NEXT-3-STEPS-2026-12-10.md`; `src/lfea/practical-b31-edition-factors.js`). The code check takes the edition from the sealed bend-factor authority the run already carries (else the tee authority), the one the flexibility uses, so the two cannot disagree. Bends and three-leg welding tees take that edition's expansion SIFs and sustained indices from the factor calculator: B31J's I = i under 2020 and 2022, B31J 2023 with its D/T correction under 2024, and under 2018 Appendix D max(0.75 i, 1) (para 320.2) with Table D300's welding tee. Appendix D's reducer is unity, and no CAESAR 2018 run with a reducer is in hand, so a reducer keeps B31J 2017's factors there (`LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D`, the conservative choice, `NOT ENGINEER-REVIEWED`). Weldolets and two-leg tees do not depend on the edition. A model with no bend and no three-leg tee carries no edition authority; there the edition changes no factor. CI (`scripts/lfea-b31-edition-factors-check.mjs`, `lfea-b31-sustained-caesar-comparison.mjs`): BM1 with B31.3-2018 and no smooth 90° chosen on the Source tab, run as CAESAR ran it, has all 30 ends within 1.033% of CAESAR's sustained stress (29 within 1%) and every bend end within 0.2%, through the app's own check. On the default edition every published stress of BM4_L (3848 checks with U1–U3), BM4 and BM1 is unchanged, bit for bit (measured 2026-12-11). | Status line "Factor basis: B31.3-2018 Appendix D, sustained index max(0.75 i, 1) (para 320.2)." and "Appendix D bend SIFs at …"; the reducer's note and the status line name `LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D`; the Source tab's basis names the sustained rule. |
| No way in for geometry drafted outside CAESAR | Since 2026-12-11: a UXML file (`uxml-topology-v1`, the GLB-PCF 2.5 editor's export) is converted to CAESAR InputXML on the Source tab and imported as one (`src/core/geometry/adapters/uxml-*.js`, `src/workspace/lfea-uxml-source.js`). The editor draws Z up; the InputXML puts Y up (X = x, Y = z, Z = −y). Pipes, elbows (radius = tangent length / tan(θ/2), from either the route tool's corner-to-corner pipes or PCF-style pipes stopping at the elbow), welding tees, olets, reducers and flanges/valves (rigid, weight from DRY-MASS-KG) are read; supports become ANC, +Y (rest), X/Y/Z, GUI and LIM with CAESAR's resolved cosines. What the drawing does not give is labelled: outside diameter and wall from ASME B36.10M by DN or OD and SCHEDULE, STD when none (`LFEA_UXML_PIPE_SIZE_B36_10M`); A106 Grade B properties, modulus used hot and cold (`LFEA_UXML_CARBON_STEEL_A106B`); T1 = 21 °C, P1 = 0, an empty pipe and 200 kg/m³ insulation unless LFEA-T1-C, LFEA-P1-KPA, FLUID-DENSITY-KG-M3 and INSULATION-DENSITY-KG-M3 are set (`LFEA_UXML_PROCESS_DEFAULTS`). A non-carbon-steel material, a spring, gap or stiffness, a one-way support other than a rest, a support off the pipe or on a bend's curve, and a drawing in more than one piece stop at import with the reason. CI (`scripts/lfea-uxml-import-check.mjs`, three fixtures written by the editor's own export code): every drawn point is a node; both elbow styles give the same InputXML; the fixtures run and publish their bends, tee and reducer; a pipe fixed at both ends under its own weight gives wL²/12Z at the anchors (5.9593 MPa, exact). No UXML model has been compared with CAESAR. | The Source tab's summary: "UXML drawing, converted to CAESAR II InputXML", each labelled default and each conversion note; the status line counts the converted elements. |
| A drawing reached LFEA with T1 and P1 only, and with every support but an anchor, rest, two-way stop, guide and line stop refused: no T2, T3 or hydrotest case, no friction, gap, stiffness, one-way sense or spring hanger | Since 2026-12-13 (task 1 of `docs/HANDOVER-REPORT-2026-12-11.md`): the converter writes TEMP_EXP_C2/C3 from `TEMPERATURE-2`/`TEMPERATURE-3` and HYDRO_PRESSURE from `HYDRO-PRESSURE`, so LFEA builds W+T2+P1, W+T3+P1 and WW+HP as it does for a CAESAR model. Because InputXML carries a blank forward, an element without T2 in a drawing where others have one is written at 21 °C (`LFEA_UXML_PROCESS_DEFAULTS`); a P2 or P3 unlike P1 stops (LFEA runs T2 and T3 with P1). Restraint rows: gap (mm) → GAP, stiffness (N/mm) → STIFFNESS, friction (row `friction` or support `FRICTION-COEFFICIENT`) → FRIC_COEF, a one-way row → a signed CAESAR type acting along its direction (`LFEA_UXML_ONE_WAY_ALONG_DIRECTION`; `sense: -1` reverses it), a CUSTOM vector → skewed cosines to 12 decimals, LATERAL/LATERAL_2 with a reference → that direction, SPRING/HANGER → a CAESAR HANGER, designed by LFEA unless a rate and load are given. LFEA's pre-flight then names its approximations (gap closed, one-way linearised) as for any model. | `lfea-uxml-phase2-check` (UXM-08: E·A·α·ΔT end force in T1, T2 and T3 to 1e-6, the hydrotest full of water; UXM-09: BM1 drawn in the editor's layout gives the same stress as BM1's InputXML at all 138 checks, worst 1e-11; UXM-10: each support kind written as CAESAR writes it; UXM-11: a drawn spring designed to the W load of a rigid support there, to 1e-6) |

Every assumed value stays in the sealed records (authority IDs, source IDs,
approver identity), so dossiers, history and exports show exactly what was
assumed. Nothing is hidden.

## Next gates to convert

| Gate | Planned default basis |
|---|---|
| Strict profile refusals (bends as chords, friction) | Keep running under the approximation profile, listing each approximation on the results. |

## Evidence

BM4 (97 nodes), real CAESAR II model:

- **Before:** pre-flight `BLOCK`, "Available cases: None".
- **After the default basis:** runs. Against CAESAR, sustained total vertical
  reaction is within 1.19% and total displacement ratio is 1.001; 21 of 30
  supports are within 5%. Residual 4.3e-13, `QUALIFIED`.

`scripts/lfea-bm4-cii-output-comparison-check.mjs` records these measurements.

One-way supports (active-set iteration, 2026-11-26). Each case converges in
2 solves. LFEA lifts off exactly the supports CAESAR reports at zero: SUS
20090 and 21470; OPE 20090, 20350, 21470 and 21610. Before the iteration,
these supports pulled the pipe down, by up to 151.7 kN in OPE.

| BM4 support loads (UY, 30 supports) | Before | After |
|---|---|---|
| SUS within 5% (where CAESAR is nonzero) | 21 | 21 |
| SUS within 5% or lifted off with CAESAR (both zero) | 21 | **23** |
| OPE within 5% (where CAESAR is nonzero) | 15 | **17** |
| OPE within 5% or lifted off with CAESAR (both zero) | 15 | **21** |
| One-way supports pulling the pipe (SUS / OPE) | 2 / 4 | **0 / 0** |
| Total displacement ratio SUS / OPE | 1.0013 / 0.7978 | 1.0014 / 0.7615 |

The check's thresholds are raised to the "after" column. OPE vertical
movement now matches CAESAR (sum |DY| ratio 0.997). The remaining OPE
shortfall is horizontal, at gapped guides CAESAR leaves open: node 20030
moves −25 mm in Z in CAESAR and 0 here (`GENERIC_APPROX_GAP_CLOSED`).
`scripts/lfea-unilateral-active-set-check.mjs` checks the following:
- end-span lift-off on a small model;
- the sealed record, and that recovery refuses it if tampered;
- the solver's release validation;
- the non-converging and unsolvable paths, which publish the last state
  rather than block;
- that BM4 derived supports report zero Fv at every lifted-off support;
- that the solver holds a closed gap at its offset and refuses invalid
  offsets, and the BM4 gap states below.

Gapped supports (same iteration, 2026-11-26). BM4 has six gapped guides and
limit stops. SUS converges in 2 solves with all six open. OPE converges in 4
solves and closes three, each exactly where CAESAR closes it: 20390 DX −5 mm,
21480 DX +10 mm and 21640 DX −10 mm, the same in both. The OPE comparison is
with CAESAR CASE 20, its friction-free operating case. SUS was compared with
CASE 17, which carries friction. Since 2026-11-27 SUS is compared with
CASE 19: the user-verified case settings
(`benchmarks/LFEA/CAESAR_ACCDB/bm4nl-l19-l20-linear-solve.profile.json`) give
CASE 19 and CASE 20 `FRICTION_MULTIPLIER 0`, so they are the friction-free
pair, and CASE 21 (EXP) = L20 − L19.

InputXML bends as real arcs (2026-11-27), same check:

| BM4 (30 supports) | Bends as chords | Real bend arcs | Real arcs, back-calculated CAESAR strain (2026-11-28) |
|---|---|---|---|
| SUS vs CASE 19 within 5% / or lifted off | 24 / 26 | **28 / 30** | 28 / 30 |
| OPE vs CASE 20 within 5% / or lifted off | 21 / 25 | 18 / 22 | **25 / 29** |
| Total displacement ratio SUS (CASE 19) | 0.6823 | **1.0171** | 1.0171 |
| Total displacement ratio OPE | 0.8960 | 0.8930 | **0.9994** |
| Total vertical reaction vs CAESAR | 1.19% | **0.19%** | 0.19% |
| OPE gaps closed | 3 | 4: 20030 DZ now closes at −25 mm, as in CAESAR | 5: 21480 DZ too, as in CAESAR |

OPE support loads dropped with real arcs because the app's default thermal
strain was about 12% below CAESAR's at BM4's 325 °C (1.17e-5 /K from 20 °C).
Since 2026-11-28 the default is the strain back-calculated from this output
(see the thermal row at the top), and OPE is in the last column.

B31 on the app's own path (`scripts/lfea-b31-inputxml-caesar-comparison.mjs`:
BM4 InputXML, app defaults, default cases):

| BM4 InputXML vs Output_BM4 | Ends | Within 1% | Within 5% | Median |
|---|---|---|---|---|
| SUS straight pipe vs CASE 19 | 111 | 100 | 106 | 0.08% |
| SUS, all compared ends | 126 | 114 | 121 | 0.10% |
| EXP straight pipe vs CASE 21, back-calculated CAESAR strain (since 2026-11-28) | 98 | 39 | 77 | 2.0% (CAESAR/LFEA 0.998) |
| EXP, all compared ends | 113 | 39 | 84 | 2.4% (CAESAR/LFEA 1.000) |
| EXP straight pipe, generic 1.17e-5 /K from 20 °C (before) | 98 | 2 | 4 | 13.5% low (CAESAR/LFEA 1.147) |
| EXP straight pipe, chords (earlier), scaled to a CAESAR-like strain | 98 | 8 | 31 | 11.3% |
| SUS straight pipe, reducers inferred (2026-12-03; 8 ends now reducer ends) | 103 | 99 | 103 | 0.02% |
| EXP straight pipe, reducers inferred (2026-12-03) | 90 | 85 | 88 | 0.22% (CAESAR/LFEA 0.998) |
| EXP, all 159 compared ends, before → now (2026-12-03) | 159 | 60 → 129 | 134 → 151 | 1.85% → 0.27% |

Before 2026-11-27 the BM4 InputXML expansion check was compared with BM4_L's
CASE 14 by mistake. BM4_L runs at 120 °C and BM4 at 325 °C, so that gave
about 3× CAESAR; Output_BM4 is the right reference.

| BM4 (30 supports) | One-way only | One-way + gaps |
|---|---|---|
| SUS within 5% / or lifted off with CAESAR | 21 / 23 | 21 / 23 |
| OPE within 5% / or lifted off with CAESAR | 17 / 21 | **21 / 25** |
| Total displacement ratio OPE | 0.7615 | **0.8960** |
| Total displacement ratio SUS | 1.0014 | 1.2381 |

The check's thresholds are raised to the new OPE values. SUS gets worse,
and the check records that rather than hiding it. With its gaps open (as
in CAESAR) and no friction, the sustained pipe slides sideways where
CAESAR's friction holds it. For example, node 20030 moves −0.58 mm in Z here
and 0.00 in CAESAR, whose support there carries FX −2086 N of friction. The
SUS band moves to 1.20–1.28 until friction is applied. (Since 2026-12-04 SUS
is compared with friction-free CASE 19, and friction is solved: see "Support
friction" below.)

Support loads: BM4 derives and resolves all 30 supports, and BM1 all 10.
`scripts/lfea-derived-support-publication-check.mjs` checks this.

B31 code check: BM4 publishes 116 sustained checks (weight case) and BM1
publishes 36 (W and W+P). `scripts/lfea-practical-b31-check.mjs` checks this.
Why the allowables are typed in: BM1 and BM4 leave every `ALLOWABLESTRESS`
value at CAESAR's "not set" sentinel (-1.0101), and ASME tables are licensed,
so LFEA ships none.

Sustained pressure term (B31.3 form, matching CAESAR II):

- The longitudinal pressure stress is P·di²/(Do²−di²), the end-cap force over
  the metal area. P·Do/4t, the B31.1 form, is no longer used.
- Sustained stresses use the nominal wall less the model's `CORR_ALLOW`,
  explicit or inherited. The section source is
  `LFEA_NOMINAL_LESS_CORROSION_ALLOWANCE`, and the check's section basis
  states the value. Mill tolerance is not deducted, which matches CAESAR.
- Pressure elongation (axial thrust), Bourdon and pressure stiffening are
  applied by the solver (the first two as the model's Bourdon setting says;
  see the labelled-basis table). They are disclosed in the pressure term's source
  (`SOLVER_APPLIED_…`) and no longer stop the check.

Comparison with CAESAR SUS (W+P), checked by
`scripts/lfea-b31-sustained-caesar-comparison.mjs`:

| Model | W+P checks | Pressure term = CAESAR SLP | Within 1% | Within 5% | Worst |
|---|---|---|---|---|---|
| BM1 | 18 | 18 | 10 | 16 | 13.2% (40-45, next to a bend) |
| BM4, two-way supports (before 2026-11-26) | 116 | 112 | 55 | 103 | 29.7% |
| BM4, one-way active set | 116 | 112 | 56 | 102 | 29.7% |
| BM4, one-way + gaps, no friction | 116 | 112 | 57 | 99 | 29.7% |
| BM4, + reducer and tee elements checked | 126 of 128 | 122 | 58 | 107 | 29.7% |
| BM4, + weldolet run ends (Table D300) | 126 of 128 | 122 | 62 | 109 | 29.7% |
| BM4, re-measured 2026-11-28 before the weldolet change (after the real-model fixes) | 126 of 128 | 122 | 70 | 113 | 29.7% |
| BM4, weldolets on the CAESAR-fitted default (21800-21850 I goes 1.10% → 1.22%, BM4 friction) | 126 of 128 | 122 | 69 | 113 | 29.7% |
| **BM4, + reducers inferred from the size change (now, 2026-12-03)** | **128** | **127** | **69** | **118** | **20.2%** |
| BM4_L (ACCDB) vs CASE 6, friction-free, reducers and tees | 128 | 128 | 106 | 128 | 4.7% |
| BM4_L, + weldolet run ends | 128 | 128 | 112 | 128 | 3.6% |
| **BM4_L, + restraint code 3 read as two-way Y (now; weldolet indices exact since 2026-11-28)** | **128** | **128** | **122** | **128** | **2.0%** |

Reducer and tee elements (2026-11-26). The check now covers reducer and tee
elements, not just straight pipe (`LFEA_PRACTICAL_B31_FITTINGS`, see the
labelled-basis table). BM4_L is the reference: it is the same model as a
CAESAR database, and its CASE 6 (SUS) W+P1 has no friction. It also keeps
CAESAR's reducer records, which the BM4 InputXML export drops.

- BM4_L: 96 straight-pipe ends (worst 3.4%) plus 32 reducer and tee ends
  (worst 4.7%), all within 5%. The pressure term matches CAESAR SLP at every
  end, including the reducer small ends.
  - Welding-tee run ends reproduce CAESAR's indices exactly, for example 1.391
    and 1.000 at 20160.
  - Reducer SIFs are within −10% to +12% of CAESAR's, because CAESAR left r2
    and L2 at 0 and LFEA's labelled defaults stand in.
  - The 4.7% rows were weldolet run ends: CAESAR uses SIF 1.527 there, LFEA
    used 1. See the weldolet note below.
- BM4 InputXML: 10 tee-element ends are added (8 within 5%). Element
  20150-20160 has no CAESAR row, because CAESAR splits it at 20161. The worst
  29.7% is reducer 22000-22010 J: with no reducer record, LFEA checks it as
  plain 168.3 mm pipe. BM4_L shows that same end at 0.9%.

Weldolet run ends (2026-11-26). LFEA has no B31J weldolet equations, and no
public copy of them was found. So a labelled default stands in
(`LFEA_WELDOLET_DEFAULT`, "NOT ENGINEER-REVIEWED"): the B31.3 Appendix D
Table D300 branch welded-on fitting SIF, i = 0.9 / h^(2/3) with
h = 3.3 T / r2 of the run pipe, in and out of plane. It is also the sustained
index, as for B31J tee runs, and torsion and axial stay 1. Against CAESAR's
B31J values on BM4_L it is 1.2–2.4% low (1.510 vs 1.527 at 168.3 × 10.97 mm,
1.482 vs 1.518 at 273 × 18.26 mm), where unity was 34–35% low. CAESAR also
gives a torsional SIF of about 1.72 there; LFEA uses 1. All 8 BM4_L weldolet
ends are run ends of weldolets whose branch is not modelled. A weldolet
branch end keeps unity.

- BM4_L: within 1% goes from 106 to 112; worst from 4.7% to 3.6%.
- BM4 InputXML: within 1% from 58 to 62, within 5% from 107 to 109.

Weldolet run ends, back-calculated from CAESAR (2026-11-28). This replaces
the Table D300 default above. `src/lfea/lfea-weldolet-default.js`,
`sourceId: LFEA_DEFAULT_WELDOLET_CAESAR_BACKCALC`, labelled
"NOT ENGINEER-REVIEWED (LFEA default: weldolet run SIFs fitted to CAESAR B31J
output on BM4_L; LFEA has no B31J weldolet equations)".

What CAESAR printed at BM4_L's 4 weldolets (8 run ends, branch not modelled),
B31.3-2022 with B31J:

| Run pipe | R/T | EXP i (in = out = axial) | EXP i_t | SUS I (in = out) | SUS I_t | SUS axial |
|---|---|---|---|---|---|---|
| 273 × 18.26 mm | 6.974 | 2.3052 | 2.9322 | 1.5183 | 1.7124 | 1 |
| 168.3 × 10.97 mm | 7.169 | 2.3326 | 2.9696 | 1.5273 | 1.7232 | 1 |

- The sustained indices are √ of the expansion SIFs to float precision, that
  is min(0.75 i, √i). That is the same rule as B31J branch indices.
- A power law c (R/T)^n through the two sizes lands on round numbers: c = 1.0000,
  n = 0.4300 for bending and c = 1.2000, n = 0.4600 for torsion, within 4e-6.
  LFEA stores i = (R/T)^0.43 and i_t = 1.2 (R/T)^0.46 (R mean radius,
  T nominal wall), both at least 1. These reproduce CAESAR's values to 1e-6.
- Expansion uses i in and out of plane and axial, and i_t in torsion.
  Sustained and occasional use min(0.75 i, √i), axial 1.
- Measured only at R/T 6.97–7.17 and only on unbranched runs. Outside that
  range the end's note says "extrapolated". How CAESAR's run SIF depends on
  branch size is not known from these models.
- `scripts/lfea-weldolet-caesar-backcalc-check.mjs` re-reads CAESAR's SIFs
  from the ACCDB, re-fits them, and requires every LFEA weldolet factor set on
  BM4_L to equal CAESAR's.

Results:
- BM4_L expansion: weldolet ends go from 0 to 8 of 8 within 5% (median 1.9%,
  worst 2.7%; was 37% low). All ends: within 5% 86 → 94, median 1.1% → 0.87%.
- BM4_L sustained: weldolet indices are now exact (Table D300 was 1.2–2.4%
  low). Totals unchanged at 122/128 within 1%.
- BM4 InputXML expansion, all ends: within 5% 84 → 92, median 2.4% → 2.0%.
- BM4 InputXML sustained: within 1% 70 → 69, within 5% 113. 21800-21850 I
  goes from 1.10% to 1.22% high. The factor is CAESAR's; the moment differs
  because of BM4's support friction.

Bends checked (2026-11-28). Until now bend-arc elements stayed outside the
B31 check. Now:

- **Where.** A CAESAR bend element is a straight lead plus arc chords in LFEA.
  Every chord end, including the tangent points, gets the bend SIF. The lead
  is plain pipe, as CAESAR has it. The exception is a lead at most 1% of the
  bend radius long (`LFEA_BEND_LEAD_ON_ARC`): there CAESAR's near point is the
  FROM node, and CAESAR applies the bend SIF there (BM4_L 20230 and 20760,
  leads of 0.2 and 0.4 mm). A tee or weldolet SIF at a node wins. A welding
  tee with only two pipes at the bend's TO node (BM4_L 20700) raises the
  bend's expansion SIF to CAESAR's for that tee wherever that is larger
  (since 2026-12-09, `LFEA_DEFAULT_TWO_LEG_TEE_CAESAR`, top table).
- **Factors.** B31J Table 1-1 bend SIFs, 0.9 / h^(2/3) and 0.75 / h^(2/3),
  with the declared-pressure correction 1 + 3.25 (P/E)(R/T)^(5/2)(r/R)^(2/3).
  Torsion and axial are 1, and the sustained index is the SIF (B31J direct).
  These equal CAESAR's printed SIFs at every BM4_L bend end at a CAESAR node
  (39 ends, expansion and sustained, to 1e-4; since 2026-12-09 the bend into
  the two-leg tee at 20700 too). BM1's and BM4's expansion SIFs equal CAESAR's too.
- **Plane.** In-plane is bending in the bend plane. Arc chords are solved
  inside the bend component, whose reference vector is the bend-plane normal
  (`bend-component.js`, `BEND_PLANE_NORMAL_V1`), so on a chord in-plane is
  local my. The structural model's own chord axes are not the solved ones:
  using them swapped in and out of plane on three BM4_L bends, putting them
  exactly 1.302 / 1.562 = 0.83 of CAESAR. Since 2026-12-09 each chord end
  is checked on the arc's own axes there (tangent, bend-plane normal), not
  the chord's (`lfea-arc-tangent-actions.js`, top table).
- **Checks.** `scripts/lfea-bend-caesar-sif-check.mjs` holds the factors to
  CAESAR's. `scripts/lfea-caesar-end-key.mjs` maps LFEA bend ends to CAESAR's
  rows at CAESAR's own nodes (the bend's FROM, mid stations and TO). Ends
  between synthetic arc nodes have no CAESAR row.

| Bend ends vs CAESAR (2026-11-28) | Ends | Within 1% | Within 5% | Median | Worst |
|---|---|---|---|---|---|
| BM4_L sustained, CASE 6, friction-free | 40 | 39 | 40 | — | 1.1% |
| BM4_L expansion, CASE 14 | 43 | 19 | 39 | 1.2% | 17.2% (into the two-leg tee at 20700) |
| BM4 InputXML sustained, CASE 19 | 42 | 40 | 42 | 0.16% | — |
| BM4 InputXML expansion, CASE 21 | 42 | 21 | 38 | 1.1% | — |
| BM4 InputXML sustained, CASE 17 (CAESAR with friction) | 42 | 12 | 26 | — | 13.1% |
| BM1 sustained, CASE 4 | 12 | 2 | 5 | — | 79.3% (48-49 I) |

| Bend ends vs CAESAR (2026-12-09: two-leg tee SIF, 20690-20700 arc in the InputXML, I-end axial sign, arc's own axes) | Ends | Within 1% | Within 5% | Median | Worst |
|---|---|---|---|---|---|
| BM4_L sustained, CASE 6, friction-free | 40 | 40 | 40 | — | 0.7% |
| BM4_L expansion, CASE 14 | 44 | 44 | 44 | 0.12% | 0.5% |
| BM4 InputXML sustained, CASE 19 | 49 | 48 | 49 | 0.01% | — |
| BM4 InputXML expansion, CASE 21 | 49 | 49 | 49 | 0.13% | — |
| BM4 InputXML sustained, CASE 17 (CAESAR with friction) | 50 | 50 | 50 | — | 0.6% |
| BM1 sustained, CASE 4, as CAESAR ran it, at CAESAR's 2018 index | 12 | 12 | 12 | — | 0.2% |

- **BM1.** BM1's CAESAR output is B31.3-2018: its sustained bend index is
  max(0.75 i, 1) (1.99 / 1.66; its BENDING_STRESS column prints i M / Z),
  where LFEA's practical profile, B31.3-2022 with B31J, uses i (2.66 / 2.21).
  CAESAR's BM1 expansion SIFs are exactly LFEA's. CAESAR's forces also match
  LFEA's without the smooth 90° flexibility correction (moment at 50: CAESAR
  5473 N·m, LFEA 5485 without, 5862 with), which LFEA applies by default
  because CAESAR applies it on BM4_L (B31.3-2022). The moment at 48 about 2.8
  times CAESAR's was friction: CASE 4 carries it, and a friction-free run
  slides. Resolved 2026-12-09 (step 3 of `docs/NEXT-5-STEPS-2026-12-08.md`):
  run as CAESAR ran it (friction, Bourdon NONE, B31.3-2018 flexibility, no
  smooth 90°) and with CAESAR's sustained index put on LFEA's own stress
  terms, all 30 BM1 ends are within 1.03% of CAESAR, 29 within 1%, every
  bend end within 0.2% (`scripts/lfea-b31-sustained-caesar-comparison.mjs`).
  That took two LFEA fixes, the I-end axial sign and the arc's own axes (top
  table). On the app's defaults BM1's bends stay up to 21% high: the index
  and the smooth 90° correction are the edition's, not defects. Since
  2026-12-11 the app applies the chosen edition itself (top table, "The
  Source tab's B31.3 edition"): with B31.3-2018 and no smooth 90° chosen on
  the Source tab, the app's own check gives the same figures, with no index
  put on by hand.
- **Totals.** BM4_L expansion, all ends: 109 → 152 compared, 133 within 5%,
  median 1.1%. Sustained: 128 → 174, all within 5%.

Tee plane mapping (2026-11-28). The same axis issue as the bend chords, at
welding tees.

- **What was wrong.** Production solves every leg of a three-leg welding tee
  with the B31J branch modifier (`teeExactMechanics`). The modifier's reference
  vector is the tee-plane normal (`directional-branch-flexibility.js`), so on
  every leg local y is the normal and in-plane is local my. The B31 check
  chose the plane from the structural model's leg axes instead. On run legs
  those happen to agree. On BM4's two branch legs, though, the structural z
  lies on the normal, so in-plane was read from mz: the out-of-plane moment.
  Checked on the solved BM4_L run legs: local my equals the global end moment
  projected on the tee-plane normal exactly.
- **Fix.** Tee legs always map in-plane to local my
  (`practical-b31-fittings.js`).
- **Pairing.** CAESAR splits both branches at nodes of its own: 20150-20161-20160
  and 20295-20296-21429. Those ends had no CAESAR row, so the comparisons
  never measured them. `scripts/lfea-caesar-end-key.mjs` now pairs an end at a
  CAESAR node with the one CAESAR row that has that node at that end, where the
  row's other node is a node LFEA does not have. When the element's other node
  is a CAESAR node, the row must also continue to it.

| BM4_L tee branch ends vs CAESAR | In-plane from mz (before) | In-plane from my |
|---|---|---|
| 20295-20296 I, expansion CASE 14 | 20.9% low | 4.2% low |
| 20295-20296 I, sustained CASE 6 | 1.6% high | 2.1% high |
| 20161-20160 J, expansion CASE 14 | 0.8% high | 2.5% high |
| 20161-20160 J, sustained CASE 6 | 0.1% high | 0.3% high |

- In- and out-of-plane indices equal CAESAR's at all 6 BM4_L welding-tee ends,
  branches included (`scripts/lfea-b31-sustained-caesar-comparison.mjs`).
- Totals with the newly paired ends:
  - BM4_L expansion: 152 → 156 compared, 137 within 5%, median 1.1%. Welding-tee
    ends are 6 of 6 within 5%, worst 4.2%.
  - BM4_L sustained: 174 → 178 ends, all within 5%, worst 2.1%.
  - BM4 InputXML, sustained CASE 17 (CAESAR with friction): 126 → 128 non-bend
    ends, 115 within 5%.
  - BM4 InputXML, expansion CASE 21: non-bend ends 113 → 116, 94 within 5%. The
    median goes from 2.0% to 2.18% because the added rows sit above it.
  - The 20295 bend's 21429 station (row 20296-21429) also pairs now: 35 bend ends
    are held to CAESAR's factors.

BM4_L Y supports are two-way (2026-11-26). LFEA read ACCDB restraint code 3
as a one-way "+Y". That label came from the BM4 InputXML run, where those
supports really are +Y. BM4_L is different:

- its own `RESTRAINT_TYPES` table names 3 = "Y" and 14 = "+Y";
- its `OUTPUT_RESTRAINTS` prints "Rigid Y" at every one of those supports;
- CAESAR holds 20090 down in CASE 6 (1.66 kN) and in CASE 5 (51.8 kN), which
  a +Y cannot do; and
- L14 (L5 − L6) equals L3 (T1 alone) exactly, so CAESAR solved it as linear.

Read as +Y, LFEA lifted 20090, 21470, 21610 and 20350 off in the operating
case. `accdb-restraint-type-correspondence.js` now maps 3 to two-way Y and
14 to +Y. BM4 InputXML is unaffected (its +Y supports keep the active set).

BM4_L against CAESAR, measured by `scripts/lfea-production-caesar-parity-check.mjs`
(node displacements and rotations, support forces and moments, element end
forces and moments; a value passes within 10% of CAESAR's, measured literally,
so very small CAESAR values fail easily):

| Case | Values within 10%, before | Now | Median error, before | Now |
|---|---|---|---|---|
| L2, W | 93.1% | **96.8%** | 0.63% | **0.37%** |
| L6, W+P1 (SUS) | 84.7% | **95.8%** | 0.82% | **0.35%** |
| L5, W+T1+P1 (OPE) | 70.6% | **93.0%** | 1.62% | **0.57%** |

The thermal increment (L5 − L6) displacement now matches CAESAR: median ratio
1.000, 10th percentile 0.997, over 117 components larger than 2 mm. Most of
the L5 values still failing have small CAESAR values (rotations under
1e-4 rad, moments under 50 N·m). The largest real ones are an axial force of
550 N vs CAESAR's 446 N along 20160–20295 and moments of about 244 vs 304 N·m
near 22130–22190.

Pass marks (2026-11-26). The script now fails CI if BM4_L agrees less with
CAESAR than this (`PASS_MARKS` in the script). They are set at the values
measured above and are only ever raised:

| Case | Values within 10% | Displacements within 10% | Support forces within 10% | Median error at most |
|---|---|---|---|---|
| L2, W | 96.7% | 96.5% | 98.8% | 0.37% |
| L6, W+P1 | 95.8% | 96.5% | 100% | 0.36% |
| L5, W+T1+P1 | 93.0% | 93.8% | 100% | 0.57% |

Ten-cylinder reducers and tee-branch centreline (2026-12-03). Two changes,
friction-free (BM4_L), measured with the scripts named:

1. **Reducers are ten cylinders in production** (see the labelled-basis table).
   This once cost 1.5–2.1 points of parity, so it stayed off. On today's base,
   with pressure carried per cylinder, it is the largest single win:

   | Case | Values within 10%, before | Now | Displacements | Support forces | Median error, before | Now |
   |---|---|---|---|---|---|---|
   | L2, W | 96.8% | **99.79%** | 99.31% | 100% | 0.37% | **0.096%** |
   | L6, W+P1 (SUS) | 95.8% | **99.22%** | 99.66% | 100% | 0.35% | **0.096%** |
   | L5, W+T1+P1 (OPE) | 93.0% | **99.58%** | 98.97% | 100% | 0.57% | **0.082%** |

   What still fails is tiny in absolute terms: micrometres, about 10 N and
   about 0.1 N·m. The pass marks are raised to L2 99.7 / 99.3 / 100 / 0.10,
   L6 99.2 / 99.6 / 100 / 0.10 and L5 99.5 / 98.9 / 100 / 0.09.
2. **A tee branch is checked at the centreline junction.** B31.3
   Fig. 319.4.4B takes branch moments where the run and branch centrelines
   meet. Production solves the branch leg with a rigid offset from there to
   the run surface, and the B31 code point used the moment at the surface end.
   It now uses the junction-node action, rotated onto the leg's local axes
   (`native-b31-case-chain.js`). Ends with no offset are unchanged.

Expansion, BM4_L CASE 14 (`lfea-b31-expansion-caesar-comparison.mjs`):

| Ends (CAESAR ≥ 1 MPa) | Ends | Within 1%, before → now | Within 5%, before → now | Median, before → now | Worst, now |
|---|---|---|---|---|---|
| All | 156 | 74 → **129** | 137 → **146** | 1.1% → **0.14%** | 36.3% (two-leg tee at 20700, unity) |
| Straight pipe | 77 | — → **77** | 67 → **77** | 0.34% → **0.12%** | **0.6%** |
| Welding tees | 6 | — → **6** | 6 → 6 | — → 0.26% | 4.2% → **0.4%** |
| Weldolets | 8 | — → **8** | 8 → 8 | 1.9% → **0.02%** | 2.7% → **0.2%** |
| Bends | 44 | 26 | 40 → **41** | 1.3% → **0.56%** | 17.2% (into the 20700 tee) |
| **Reducers** | 8 | 0 | **4 → 2** | 6.7% → 11.65% | **7.1% → 11.8%** |

**Recorded worsening: reducer ends.** The reducer moments now match CAESAR's:
every reducer end's stress ratio equals its SIF ratio to within 0.43%, and the
comparison asserts this to within 0.5%. What is left is the SIF alone. CAESAR
left `ALPHA`, `R2` and `L2` at 0 on these reducers, and its own default rule
is not published. LFEA's labelled defaults (cone angle from the geometry,
r2 = 0.1·D2, L2 = 0.1·L) give −10.2% at 20280 and +11.7% at 22000/22100. No
simple rule (r2 a multiple of D2 or T2, L2 a multiple of L or √(D2·T2), or the
straight length beside the cone) brings all three CAESAR reducers within 5%;
the best is 7.1%. The old 7.1% worst case came from the uniform-section
element, whose wrong moments partly cancelled the SIF gap. The reducer
tolerance is set to the measured 2 within 5%, worst 11.8%.

**Recorded worsening: BM4_L sustained worst case, 2.1% → 3.7%**
(`lfea-b31-sustained-caesar-comparison.mjs`). All 178 ends stay within 5%,
and 129 non-bend ends stay within 1%. The worst is reducer 22100-22110 I,
3.7% high, from the same SIF gap. The tee branch 20295-20296 I goes from
1.8% to 2.4% at the centreline, while its expansion stress goes from 7.9%
low to 0.4%.

With gaps, the check holds BM4 at 57 within 1%, 99 within 5% and a worst case
of 29.7%. Three more rows cross 5%. They are near supports that slide here but
that CAESAR CASE 17 holds by friction, the same cause as the SUS displacement
change above. They are expected to recover once friction is applied.

With one-way supports only, the check held BM4 at 56 within 1%, 102 within 5% and a worst case of 29.7%.
The SUS case lifts off only 2 small supports (20090 and 21470; 20090 was
pulling by about 290 N), so the stresses barely move. One row improves to
within 1%. One row crosses 5%: 20030-20090 J goes from 1.3% to 5.5%, next
to the lifted-off 20090, where CAESAR also holds the gapped guide at 20030
open. The 5% count is therefore one lower than before. This is recorded
here, not hidden.

The remaining differences are in the moments, not the code check:

- **BM4:** support friction, which CAESAR models and LFEA does not yet
  (`GENERIC_APPROX_FRICTION_IGNORED`).
- **BM1:** the moments next to the bend at 48–50 differ.
- **BM4 InputXML, 4 reducers** (273→219, 273→168, 168→88.9 and 88.9→168):
  CAESAR's InputXML export carries no reducer record for them. Since
  2026-12-03 they are inferred from the size change; see "InputXML reducers
  inferred from a size change" below.

Expansion check vs CAESAR (2026-11-26), checked by
`scripts/lfea-b31-expansion-caesar-comparison.mjs`: BM4_L CASE 14 (EXP),
L14 = L5 − L6, at 128 W+P ends, 109 of them with CAESAR at 1 MPa or more.

- What CAESAR's numbers show. The code stress is √((\|Sa\| + Sb)² + (2St)²).
  CAESAR includes Sa even though its axial-stress column reads 0. At
  20290–20295 J: √((0.09 + 58.67)² + (2 × 12.91)²) = 64.18 MPa, CAESAR 64.18.
  The allowable is 206.8 MPa everywhere, Eq. (1a), not the liberal Eq. (1b).
  The engine's original range formula leaves out Sa and the 2 on St, so the
  practical profile opts into the Eq. (17) rule.
- The allowable equals CAESAR's at all 128 ends.

| Ends (CAESAR ≥ 1 MPa) | Ends | Within 1% | Within 5% | Median | Worst |
|---|---|---|---|---|---|
| All | 109 | 55 | 94 | 0.87% | 36.3% (two-leg tee at 20700, unity) |
| Straight pipe | 77 | 45 | 67 | 0.34% | 16.7% (1.4 vs 1.7 MPa) |
| Welding tees | 4 | 2 | 4 | 2.2% | 4.0% |
| Tee elements | 12 | 6 | 11 | 1.5% | 36.3% (two-leg tee at 20700, unity) |
| Reducers | 8 | 0 | 4 | 6.7% | 7.1% (labelled r2, L2 defaults) |
| **Weldolets (CAESAR-fitted default, 2026-11-28)** | 8 | 2 | **8** | **1.9%** | **2.7%** |
| Weldolets, Table D300 (before) | 8 | 0 | 0 | 36.7% low | 39.5% low |

- **Weldolets now use CAESAR's own SIFs** (see "Weldolet run ends" above).
  With the Table D300 value, about 1.5, expansion was 37% low there, because
  CAESAR's run SIF for expansion is 2.31–2.33 (torsion 2.93–2.97). The
  sustained check had matched only because CAESAR's sustained index is
  min(0.75 i, √i) = √2.33 = 1.53, close to Table D300's 1.51.
- This comparison prepares BM4_L as the parity harness does: CAESAR's
  reconstructed thermal strain (0.00121097 for 21 → 120 °C) and B31J bends
  with the smooth-90° correction. **The app's own defaults now give the same
  figures**: since 2026-11-28 the thermal default gives that same CAESAR
  strain at 120 °C (see the table at the top). Before that, with α 1.17e-5 from 20 °C,
  straight-pipe expansion stress was a median 3.4% below CAESAR and 63 of 77
  ends were within 5%; before smooth-90° was the default, 7.5% and 24 of 77.
  The L2/L6/L5 parity figures above also use the CAESAR-matched preparation.

Known B31 limits, all stated in the status line:

- Each check set covers one material, the one with the most elements.
- The app's default thermal strain is back-calculated from CAESAR output at
  82, 120 and 325 °C and exact there; between those points it is interpolated
  and outside them extrapolated, and materials other than A106 B and
  A334 Gr 6 keep the generic 1.17e-5 /K (see above).
- A welding tee with no branch modelled takes CAESAR's SIF, seen at
  one tee (BM4_L 20700, in two CAESAR runs); how CAESAR treats other two-leg
  fittings (fabricated tees, CAESAR types 1 and 2; the large export has three)
  is not known, and they stay at unity.
- Mitred bends are not distinguished from smooth ones.
- Weldolet run ends use the CAESAR-fitted default, i = (R/T)^0.43 and
  i_t = 1.2 (R/T)^0.46. It is measured only at R/T 6.97–7.17 on unbranched
  runs; how CAESAR's run SIF depends on branch size is unknown. Weldolet
  branch ends keep i = 1.
- Sweepolets, fabricated tees and other fittings the B31J factor calculator
  does not implement keep i = 1. The status line counts them.
- BM4 runs only its weight case unless W+P is requested.

Derived supports mirror the constraints the final active-set solve used. A
CAESAR "+Y" (one-way) support that lifts off reports zero, for example BM4
node 20090. Before 2026-11-26 it was reported as two-way with about 290 N of
uplift. To turn the iteration off, for example for comparison scripts, use
`createLfeaNativeExecutionAuthority({ unilateralActiveSet: false })`.

## Support friction (2026-12-04)

Solved by `LFEA_SUPPORT_FRICTION_COULOMB_ITERATION` (labelled-basis table),
on by default in the weight cases. Measured with the scripts named.

**Closed form** (`scripts/lfea-support-friction-check.mjs`): a 4" line
anchored at 10 with a "+Y" support of μ 0.3 at 20, 6 m out (N 532.12 N).
At 120 °C the support slides and carries exactly μN, 159.636 N, which the
anchor takes back. At a 0.03 °C rise it sticks: the support moves
δ·(EA/L)/(EA/L + k_f), 0.581 µm, and carries k_f times that, 101.78 N, to
1e-6.

**BM4 against CAESAR's cases with friction**
(`scripts/lfea-bm4-cii-output-comparison-check.mjs`; the friction-free pair,
CASE 19/20 with friction off, is unchanged at 30/30 and 29/30):

| BM4 (30 supports, 26 with μ 0.3) | SUS, CASE 17 | OPE, CASE 2 |
|---|---|---|
| Vertical within 5% / or lifted off with CAESAR | 28 / **30** | 24 / **29** |
| Horizontal reactions within max(5%, 50 N), CAESAR > 100 N | 34 / 40 | 41 / 46 |
| Total displacement ratio | 0.9896 | 0.9967 |
| Friction solves (stick / slip) | 20 (7 / 17) | 38 (1 / 20) |
| Node 20030 | FX −2101 N (CAESAR −2086) | gap open, DZ −22.63 mm (CAESAR −22.76) |

Friction makes the answer depend on the path. In CASE 2 a gap the
friction-free pipe reaches (20030, closed at −25 mm in CASE 20) is not reached
with friction, and both states hold up: closed with the stop pushing, or
open. LFEA starts the friction iteration from the gaps open and closes only
those the pipe still moves past, which is the state CAESAR reports; started
from the friction-free contact state, it kept 20030 closed (27/30). The three
gaps CAESAR closes in CASE 2 close here at its values.

**The large export against CAESAR's cases with friction**
(`scripts/lfea-accdb-sys-rdg-006-nodewise.mjs`, local only; Bourdon NONE, as
the model was run; inside as in "Node by node" below):

| Large export (μ 0.3 at every support) | SUS, CASE 8 | OPE, CASE 2 |
|---|---|---|
| Support values inside | **286 / 288** | **247 / 288** |
| Displacements inside | **1478 / 1515** | **1375 / 1515** |
| Lift-off at +Y supports | identical to CAESAR (2030, 4470) | identical to CAESAR (4 supports) |
| Friction solves (stick / slip) | 3 (93 / 0) | 36 (10 / 81); 53 before the 10% recheck |
| Friction-free pair (CASE 12 / 10, friction off) | 288 / 1410 | 276 / 1192 |

Step 2 asked for the friction cases to reach the friction-free counts of the
2026-12-04 report (274 and 260 support values, before the Bourdon setting).
SUS does. OPE is 13 short. Its differences are friction
loads at supports with lateral gaps (1930 UX: LFEA −503 N, CAESAR −171 N;
4250 UZ: 461 N against 244 N) and one run, 4449 to 4570, that sits 2.9 mm
off CAESAR in Z (4530: LFEA 0.0 mm, CAESAR −2.9 mm), with vertical loads
5–10% off at its supports. Newton's method gave 231 / 1047. Explained
2026-12-06: CAESAR's friction forces are 87–115% of μN, not μN (section
"Friction on operating cases").

**Code stresses** (`scripts/lfea-b31-sustained-caesar-comparison.mjs`):

| Sustained, against CAESAR with friction | Before (no friction) | With friction |
|---|---|---|
| BM4 InputXML, CASE 17, straight ends within 1% / 5% / worst | 69 / 118 / 20.2% | **104 / 122 / 19.5%** |
| BM4 InputXML, CASE 17, bends within 5% / worst | 27 / 13.2% | **44 / 1.8%** |
| BM1, CASE 4, straight ends within 1% / 5% / worst | 13 / 17 / 10.5% | **16 / 18 / 1.2%** (Bourdon NONE) |
| BM1, CASE 4, bends within 5% / worst | 5 / 79.5% | 4 / 29.6% (Bourdon NONE) |

BM1 was run in CAESAR without pressure elongation: with LFEA's default
Bourdon the pipe slides over 70 and 80 in Z and friction puts about 4,670 N
there, where CAESAR has 122 N. With Bourdon NONE support 70 sticks at
FX 1815 / FZ −145 N (CAESAR 1704 / 122 N). The BM1 run without friction keeps
its marks as first measured; the friction run has its own.

BM1's displacements, Bourdon NONE with friction, against CAESAR
(`scripts/lfea-support-friction-check.mjs`, FRIC-09, each a total-displacement
ratio held to a band): OPE CASE 3 **1.014**, SUS CASE 4 **1.004**, EXP CASE 5
**1.014**. `docs/NEXT-PHASES.md` P1.1 asked for EXP above 0.99; it was 0.968
with LFEA's default Bourdon and no friction.

Comparisons against CAESAR cases without friction (BM4 CASE 19/20/21, BM4_L
L2/L5/L6/L14, the large export's CASE 12/10) run with friction switched off,
as a user would on the Model tab. BM4_L's L1, L7 and L13 carry friction and
are not compared yet.

**Method.** Until 2026-12-05 the iteration was Newton's method: a sliding
support applied a constant μN along its slide, with an exact line search on
the energy. On the large export's OPE case (CASE 2, 91 supports with
friction, 90 sliding) it never settled: where the pipe is laterally flexible
a constant force sent a support tens of millimetres one way and then the
other, the line search cut every step to a few per cent, and in 30 solves the
residual stayed near half the largest capacity, so the gaps were never
rechecked (231 of 288 support values inside, where friction off gives 276).
The secant iteration takes every support as a spring through zero; with N
fixed no solve raises the energy, so nothing swings. It converges only
linearly, so Anderson's acceleration combines the last four solves, weighted
by each support's spring stiffness: unweighted, supports sliding tens of
millimetres decided the fit and one settling at a fraction of a millimetre
(BM4 node 20390 in CASE 2) never settled. On BM4 and BM1 the results are
those Newton's method gave, to the counts above; the large export's CASE 2
settles in 53 solves.

**Cost.** Each friction solve is a full governed solve (about 1.3 s on BM4 on
an idle machine): BM4's SUS and OPE cases take 20 and 38 (Newton's method
took 9 and 20); CASE 2 needs four gap changes, each followed by a few solves
for friction to settle again. On the large export SUS takes 3 (every support
sticks) and OPE 53, with five gap changes, about 33 minutes on its own.
Since 2026-12-06 these solves are trial solves and the same case takes about
1.5 minutes ("Fast iterations" below).

## Fast iterations (2026-12-06)

Step 1 of `docs/NEXT-5-STEPS-2026-12-06.md`. Nothing here changes a result:
every published number, record and hash is what it was, and
`scripts/lfea-fast-iteration-check.mjs` (CI) holds that with exact equalities.

**Where the time went.** One governed solve of the large export's OPE case
(3,978 DOF) took 23.5 s in Node:

| Share | What |
|---|---|
| 66% | Back substitution in the sparse Cholesky: for each column it probed every row below it, O(n²) per solve, and the condition estimate solves up to 50 times per factorization |
| 14% | Recompiling every element authority, although none changes between iteration solves |
| 10% | Hashing (sealing each solve's raw batch) |
| 5% | The factorization itself, which visited every column of every row |
| 5% | Re-checking the preparation and authorization |

**What changed.**
1. **Sparse Cholesky** (`src/core/shared-linear-solve/sparse-cholesky.js`). It
   computes every entry exactly as before (same operations, same order), and
   skips only work that added nothing: the factorization visits a row's
   columns in its elimination-tree pattern, and the back substitution walks
   each column's own entries. Factors, solutions and refusals are bitwise
   unchanged (FAST-01 compares it with the original algorithm, kept in the
   check). This speeds up every solve, the published ones and the pre-flight
   included.
2. **Trial solves** (`inputxml-linear-trial-solve.js`). The contact and
   friction iterations solve one case many times, changing only supports. Each
   case now gets one trial solver, created through the same governed gateway
   (`solveInputXmlLinearAnalysis`) with the production executor's own custody
   checks and element compilation, done once. Each iteration solve then runs
   only the executor's per-case solve, with the record's solver inputs
   normalized exactly as the executor normalizes them, so it gives the
   governed execution hash for hash (FAST-02), and the iteration takes the
   same path. Trial executions are never published: the final record is
   solved by the full governed solve as before, so a run with trial solves
   gives the same batch hash, batch id and active-set record as one without
   (FAST-03). `trialSolves: false` on the execution authority turns them off.

**Measured** (Node, one machine):

| Run | Before | After | Same result |
|---|---|---|---|
| One governed solve, BM4 (978 DOF) | 2.5 s | 1.7 s | same execution hash |
| One governed solve, large export (3,978 DOF) | 23.5 s | 5.8 s | same execution hash (`e16e6913…`) |
| Large export load and pre-flight | 179 s | 110 s | — |
| BM4 SUS + OPE with friction (5 contact + 57 friction solves) | 105 s* | 14 s | same batch hash (`3fbc5ccc…`) |
| BM4_L SUS + OPE with friction (60 friction solves) | 71 s* | 11 s | same batch hash (`0bd741e9…`) |
| Large export OPE with friction (11 contact + 53 friction solves) | about 33 min (308 s*) | 86 s | same batch hash (`60a47fac…`) |
| `lfea-accdb-sys-rdg-006-nodewise.mjs` (seven pairs) | about 80 min | 6.5 min | every count equals its pass mark |
| `lfea-accdb-sys-rdg-006-check.mjs` | about 24 min | 5.7 min | same numbers (vertical load −0.29%) |

\* With the new Cholesky, every solve governed (`trialSolves: false`).

## Friction on operating cases (2026-12-06)

Step 2 of `docs/NEXT-5-STEPS-2026-12-06.md`. The large export's operating
cases with friction against CAESAR's (`scripts/lfea-accdb-sys-rdg-006-nodewise.mjs`,
local only; Bourdon NONE; inside as in "Node by node"):

| Large export, friction on | Before | Now | Bar |
|---|---|---|---|
| IXP-WPT vs CASE 2 (T1 70 °C) | 247 / 1375, 53 solves | 247 / 1375, 36 solves | 260 |
| IXP-WPT2 vs CASE 4 (T2 85 °C) | 204 / 1030, stopped at the 60-solve cap | **237 / 1349, settles in 43** | 276 |
| IXP-WPT3 vs CASE 6 (T3 −2 °C) | 249 / 1147, 48 solves | 249 / 1147, 48 solves | 276 |
| IXP-WP vs CASE 8, IXP-HYD vs CASE 1 | 286 / 1478, 3 solves | unchanged | — |

Each cell: support values inside of 288 / displacements inside of 1515.

**What stopped T2.** The iteration rechecked contacts only once the friction
residual was within 1% of the largest capacity. T2 reached 1% once, at solve
19, and closed one gap (1810 X). Then support 7720 (capacity 1258 N) crept
0.014 mm a solve, Anderson's acceleration overshot it and started again, and
the residual cycled near 13% for the remaining 41 solves. Contacts were never
rechecked, so the pipe ended past three 3 mm gaps CAESAR closes (2050 at
−4.8 mm, 2990 at +4.25 mm, 4250 at −7.36 mm), and the gapped X support at 8100
carried 1.1 kN where CAESAR has 9.2 kN. A 200-solve cap did not help (207
support values).

**The fix.** Contacts are now rechecked once the residual is within 10%
(`LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE`, sealed in the record as
`contactTolerance`; the record stays `lfea-support-friction/v1`). T2 then
closes eight gaps and settles in 43 solves, and 8100 holds the pipe at its
3 mm gap with 9.0 kN (CAESAR 9.2 kN). The law, the convergence tolerance
(1e-6) and the cap are unchanged, so a settled case is held to the same
answer. The 1% was there because a gap checked on a far-off solve can flip
from one stop to the other; at 10% no case here or in CI cycles. Variants
tried on the same model:

| Variant | T2 | T2 solves | T1, T3 |
|---|---|---|---|
| Recheck at 1% (before) | 204 / 1030 | 60, cap | 247, 249 |
| 1%, cap 200 | 207 / 1033 | 200, cap | — |
| 1%, acceleration restarted after 5 stalled solves | 237 / 1349 | 60, cap | 247, 249 |
| 1%, restarted after 8 | 229 / 1343 | 60, cap | — |
| Recheck at 5% | 237 / 1349 | 54 | — |
| **Recheck at 10%** | **237 / 1349** | **43** | **247 (36 solves), 249** |
| 10%, acceleration restarted after 5 | 237 / 1349 | 40 | — |
| 10%, friction started from the friction-free contact state | 239 / 1368 | 54 | 253; T3 stops at the cap |

10% alone gives the answer every settling variant gives, with the fewest
changes. Starting from the friction-free contact state raised T1 to 253,
but T3 then did not settle, and on BM4 the same start keeps 20030 closed
(27/30 against 29/30, section "Support friction"); the start stays the
contact state with its gaps open. On BM4 and BM1 every count is unchanged;
BM4's CASE 2 settles in 27 solves (was 38). CI:
`scripts/lfea-friction-gap-recheck-check.mjs` (a stand-in structure that
stops at the cap past its gap when rechecked only at 1%, and settles held at
the gap at 10%; BM1 seals the tolerance).

**What is left: CAESAR's friction is not exactly μN.** At its +Y-only
supports, CAESAR's lateral force over 0.3 × its own vertical load is:

| CAESAR case | Sliding (ratio > 0.8) | Ratio, min / median / max | More than 5% off μN |
|---|---|---|---|
| CASE 2 (T1) | 48 | 0.879 / 0.986 / 1.132 | 18 |
| CASE 4 (T2) | 47 | 0.884 / 1.002 / 1.147 | 20 |
| CASE 6 (T3) | 50 | 0.873 / 0.985 / 1.145 | 27 |
| CASE 8 (SUS) | 0 (all stick) | — | — |

The N that would give μN matches no other case's vertical load either. That
is what a friction iteration stopped on the change in normal force does:
CAESAR's configuration defaults stop it when the normal forces change by less
than 15% between iterations (friction normal-force variation 0.15). LFEA
carries μN at every sliding support to 1e-6 of the largest capacity. So
wherever CAESAR's force is off μN by more than 5%, that support's lateral
values miss whatever LFEA does (two values at each of 18, 20 and 27 supports,
less those under the small-load floor), and the loads they push follow. SUS
matches (286/288) because nothing slides. The CASE 2 run 2050–2110 (and
4490–4550) sits 2.8 mm off CAESAR in Z for this reason: CAESAR's 2070 carries
110% of μN and its 2110 92%, and the difference pushes the run −Z.

| Bar not reached | Short by | Cause |
|---|---|---|
| CASE 2 ≥ 260 | 13 | CAESAR's friction forces 88–113% of μN, 18 sliding supports more than 5% off; the runs and vertical loads they move |
| CASE 4 ≥ 276 | 39 | The same: 88–115% of μN, 20 supports more than 5% off |
| CASE 6 ≥ 276 | 27 | The same: 87–115% of μN, 27 supports more than 5% off |

Matching these would mean copying CAESAR's iteration path (its starting
state, its order and its 15% stop), not its law. Not done: the law is
CAESAR's, LFEA's answer is the converged one, and the friction-free pairs
(276 and 288) show the rest of the model agrees.

## Uniform g-loads (2026-12-07)

Step 4 of `docs/NEXT-5-STEPS-2026-12-06.md`. The large export defines three
uniform loads in g (U1 0.16 g in X, U2 0.107 g in Y, U3 0.16 g in Z) and
CAESAR's output for eight operating combinations, CASE 13–20. LFEA builds
them from `INPUT_UNIFORM` (row "CAESAR uniform loads") and
`scripts/lfea-accdb-sys-rdg-006-nodewise.mjs --only IXP-WPT.` compares them
(local only; Bourdon NONE; friction on, the default, which LFEA does not
apply to these cases; inside as in "Node by node"):

| CAESAR | LFEA | Support values inside (of 288) | Displacements inside (of 1515) |
|---|---|---|---|
| CASE 13 W+T1+P1+U1+U2 | IXP-WPT.PU1.PU2 | **279** | 1510 |
| CASE 14 W+T1+P1−U1−U2 | IXP-WPT.MU1.MU2 | **284** | 1482 |
| CASE 15 W+T1+P1+U1−U2 | IXP-WPT.PU1.MU2 | **279** | 1509 |
| CASE 16 W+T1+P1−U1+U2 | IXP-WPT.MU1.PU2 | **283** | 1482 |
| CASE 17 W+T1+P1+U2+U3 | IXP-WPT.PU2.PU3 | 271 | 1498 |
| CASE 18 W+T1+P1−U2−U3 | IXP-WPT.MU2.MU3 | 274 | 1414 |
| CASE 19 W+T1+P1+U2−U3 | IXP-WPT.PU2.MU3 | 273 | 1413 |
| CASE 20 W+T1+P1−U2+U3 | IXP-WPT.MU2.PU3 | **276** | 1497 |

Five of eight reach the bar (CASE 10's 276). In every case the supports
lift off where CAESAR's do (three or four +Y supports), and the support totals
agree to 0.3% (node 70's joining anchor left out): vertical 205,045 N against
205,651 N with +U2 (0.893 of the weight) and 254,183 N against 254,934 N with
−U2; sideways ±36,738 N against ±36,847 N, which is 0.16 × 230,293 N, along
U1 or U3 with its sign. So the uniform loads, their signs and their
distribution match CAESAR. CASE 17–19 are short by 2–5 values, at the gapped
stops 8100 (X), 1810 and 4250, where LFEA is 7–14% off CAESAR.

**CAESAR ran them friction-free.** At its 52 +Y-only supports, CAESAR's
CASE 13–20 carry no sideways load at all, as its friction-free CASE 10 and 12;
CASE 1, 2, 4, 6 and 8 carry friction at 48–52 of them. With LFEA's friction
on in these cases, they matched at only 64–112 of 288 (CASE 18: CAESAR's X
stop at 310 carries 815 N, LFEA 15,095 N, close to CASE 2's friction-held
value). So LFEA solves them without friction (owner decision 2026-12-07),
labelled, and the comparison runs with the app's default setting.

**Open: friction under large lateral loads does not settle.** With friction
on, six of the eight stopped at the 60-solve cap (CASE 18 and 19 settled).
Traced on CASE 13: supports 2090 and 4530 are asked for about 1118 N of
friction against a capacity μN of 974 N, so they must slip; CAESAR's pipe
moves 3 mm there and closes both 3 mm gaps, and 4390 slides 43.5 mm. The
secant iteration grows a slipping support's slide by only demand/μN (about
1.15) per solve from micrometres, and Anderson's acceleration, fitted to that
growth, extrapolates back toward zero, the map's unstable fixed point. From
solve 68 the residual repeats a 7-solve cycle near 2.3% of the largest
capacity; 200 solves do not help. The uniform-load cases no longer reach the
iteration, but any weight case with friction and a large lateral load would.
Fixing it changes the friction iteration that every pinned friction hash
depends on, so it is its own step.

**Tried and parked (2026-12-07, owner: settle).** A day's attempt found no
change that beats the iteration above on every case, so `main` keeps it
unchanged. It settles every validated case (large export CASE 1, 2, 4, 6
and 8; BM1; BM4), and a case that does not settle is published as
`NOT_CONVERGED_SOLVE_CAP`, never as a quiet answer. What was tried, with
friction on (BM4_L given CASE 13–20's U1–U3 for the seismic rows):

- **Iterating on the springs' stiffness k instead of the movement.** For a
  support standing alone (free movement a, compliance b) the next stiffness
  μN/|s| = μN/|a| + (bμN/|a|)k is a straight line in k, so it settles in
  three solves (closed form s = a − bμN at 1.02, 1.15 and 2 μN), against
  dozens on the movement. BM4_L W+P1+T1: 41 solves → 17; its seismic cases
  36–49 → 13–18; reactions equal to 5.5e-7 of the largest. But on the large
  export, neighbouring supports often need opposite corrections (CASE 6:
  4510 at 0.83 μN wants a stiffer spring, 4530 at 1.08 μN a softer one),
  and one Anderson mix over 90 supports undoes one of them each step:
  CASE 2 36 → 58 solves, CASE 6 48 → the cap, all-sticking CASE 1 and 8
  3 → 9.
- **Starting frictionless, or from a frictionless and an all-sticking
  solve** (each support's straight line through the two extremes): the
  all-sticking cases settle in 2–4 solves, the operating cases do not.
- **A trust region** (each spring within 4× of its plain step) and **a gentler
  restart rule** (on the fitted misses, not the largest residual): CASE 2, 4
  and 6 all stopped at the cap.
- **Each support extrapolating on its own** (a per-support secant): the
  supports are too strongly coupled; every BM4_L seismic case hit the cap.
- **A direction guard** (a support whose accelerated step goes against its
  plain step takes the plain step), the best variant: CASE 2 42, CASE 4 35,
  CASE 6 72 (with the cap at 100), and five of the eight seismic cases
  settle (45–96 solves) against two within 60 today; CASE 14–16 not in 100.
- **On the movement, never letting the acceleration pull a growing support
  back toward zero:** BM4_L seismic 33–39 solves (36–49 today); not enough.

Wherever a variant and today's iteration both settle, the support loads and
displacements match CAESAR at the same counts, so the answer is the same
and only the path differs. A next attempt should change the method rather
than tune it: for example, solve the support friction forces directly as a
problem constrained to |F| ≤ μN per support (with N fixed, a convex one), or
Newton's method on the stiffnesses with a line search on the energy.
Revisit when wind loads are run with friction, when friction is to apply to
occasional loads (an owner decision; D8 keeps it off), or when a real model
reports `NOT_CONVERGED_SOLVE_CAP` on an operating case.

## Occasional check (2026-12-07)

Step 5 of `docs/NEXT-5-STEPS-2026-12-06.md` (row "B31 occasional check").
The large export stores no code stresses (`OUTPUT_STRESSES` is empty), so
`scripts/lfea-b31-occasional-caesar-comparison.mjs` (local only; Bourdon
NONE; friction on, the default, which LFEA does not apply to these cases)
compares the occasional increment where its stress comes from. At the 434
elements whose two end nodes are CAESAR's own, it takes the size of the
moment increment and of the force increment at both ends (868 ends; global
axes; a size does not depend on either program's sign convention): LFEA's
seismic case minus the twin `IXP-WPT.NF`, CAESAR's CASE 13–20 minus CASE 10.
Inside: within 5% of CAESAR's, or within 1% of the case's largest CAESAR
value of that kind.

| CAESAR | LFEA | Moment increments inside (of 868) | Force increments inside | Median moment ratio | Largest moment difference |
|---|---|---|---|---|---|
| CASE 13 − CASE 10 | IXP-WPT.PU1.PU2 | 716 | 709 | 0.978 | 4230–4250 J: 3619 vs 3981 N·m |
| CASE 14 − CASE 10 | IXP-WPT.MU1.MU2 | 744 | 688 | 0.966 | 4270–4290 I: 4062 vs 4418 N·m |
| CASE 15 − CASE 10 | IXP-WPT.PU1.MU2 | 715 | 709 | 0.977 | 4230–4250 J: 3568 vs 3932 N·m |
| CASE 16 − CASE 10 | IXP-WPT.MU1.PU2 | 762 | 693 | 0.966 | 4270–4290 I: 4081 vs 4437 N·m |
| CASE 17 − CASE 10 | IXP-WPT.PU2.PU3 | 578 | 478 | 1.005 | 350–2148 I: 1241 vs 1586 N·m |
| CASE 18 − CASE 10 | IXP-WPT.MU2.MU3 | 548 | 502 | 0.996 | 8040–8060 J: 305 vs 550 N·m |
| CASE 19 − CASE 10 | IXP-WPT.PU2.MU3 | 542 | 507 | 0.997 | 8040–8060 J: 297 vs 540 N·m |
| CASE 20 − CASE 10 | IXP-WPT.MU2.PU3 | 572 | 496 | 1.002 | 350–2148 I: 1240 vs 1585 N·m |

The increments agree in size at the middle (median within 3.5%). In CASE
13–16 the largest moment increments, beside the gapped stop 4250 (4230–4290),
are within 10% of CAESAR's; in CASE 17–20 the largest differences are
smaller moments, at 350–2148 and 8040–8060 (22–45% off; not traced). The
increments agree less often than the totals do (82–88% of the moment ends in
CASE 13–16, 62–67% in CASE 17–20, against 94–99% of the support values in
section "Uniform g-loads"): an increment is the difference of two solved
cases, so where the programs differ in support state (step 4 found the
gapped stops 8100, 1810 and 4250 7–14% off) the difference stays whole in
it, where in the totals the weight, pressure and temperature loads dilute
it. In CASE 13–16, LFEA's moment increments run 2–3% below CAESAR's at the
median; not traced. The script's `PASS_MARKS` hold these counts; they only
go up.

Step 3 of `docs/NEXT-5-STEPS-2026-12-08.md` (2026-12-09) did not trace the
two increment gaps: the run needs a 12 GB heap, and this machine had about
3 GB free all session. They stay open with the plan's next steps:
1. Compare the twin `IXP-WPT.NF` with CASE 10 at the 868 ends.
2. Then compare the seismic case with CASE 13 directly.
3. Then look at the gapped stops 8100, 1810 and 4250.

The step's two fixes, the I-end axial sign and the arc's own axes, leave
these increment counts alone: they compare global moment and force sizes.
They do change the code check, both SL at I ends and bends, so the
governing ratio of 0.749 below predates them and needs a re-run.

**The app's own check on the large export** (the same run, `Run B31.3 code
check` with Sc = Sh = 137.9 MPa): 7840 occasional checks (8 × 980
sustained points), none over. The governing one is a bend within 4410–4430
at 0.749, 137.4 of 183.4 MPa (1.33 × 137.9), in IXP-WP +
|IXP-WPT.MU1.MU2 − IXP-WPT.NF| (CASE 14). The run takes 11 minutes, 8 of
them the solves and 3 the code check (25 minutes without finishing before
each case got one pressure resolver; `docs/HANDOVER.md`, gotchas).

**Not re-run for v0.2.0-alpha.1 (2026-12-13).** Task 2 of
`docs/HANDOVER-REPORT-2026-12-11.md` starts with this re-run. It needs a
12 GB heap with nothing else running, and the machine had 2.7 GB of 15.9 GB
free, held by programs outside this work. As the task allows, the release
goes ahead with the figures above marked stale: the increments and support
values from 2026-12-08, and the 0.749 occasional ratio from before the
I-end sign fix, the arc-axes fix and the edition change (PRs #44 and #46).
No pass mark changes. The re-run stays first on the list for the next
session with the memory free.

## ACCDB models other than BM4_L (2026-12-03)

Until now the ACCDB adapter read BM4_L-shaped models only. Other models
stopped on a restraint code or unit label it did not know, or ran with a
hanger, a displacement or a uniform load silently missing. Three changes:

- **Restraint types are read through CAESAR's own `RESTRAINT_TYPES` table**,
  by label, never by number (`accdb-restraint-type-correspondence.js`). The
  table (62 rows, 1 ANC … 62 −ZSNB) is identical in BM4_L (CAESAR 14.00) and
  BM_CII (CAESAR 11.00). It is hard-coded because the model identity is the
  eleven-table contract; `scripts/lfea-accdb-generality-check.mjs` re-reads
  it from BM4_L on every run. Compiled: ANC, X, Y, Z, GUI, LIM and ±X/±Y/±Z,
  exactly the set the restraint classifier accepts (the check ties the two).
  ACCDB 4 is Z, InputXML 5; ACCDB 8/9 are GUI/LIM, InputXML 9/8. Any other
  CAESAR kind stops with `ACCDB_RESTRAINT_TYPE_NOT_SUPPORTED` naming its
  label; a code outside the table stops with `ACCDB_RESTRAINT_TYPE_UNMAPPED`.
- **Unread features are named** (table above). Applied forces
  (`ACCDB_FORCES_MOMENTS_PRESENT_NOT_COMPILED`) keep their existing note,
  which points to the Load case step.
- **Units**: CAESAR's spellings, then the file's own conversion factor (table
  above).

Evidence:

- **BM4_L is unchanged.** A SHA-256 over every case's displacements and
  reactions and every B31 stress is the same on main and on this change
  (`f43811e9…`, 592 B31 checks). Its one new finding is ADVISORY: BM4_L
  declares T2 = 85 °C, T3 = 5 °C and a hydrotest pressure, and no case here
  runs them.
- **BM4_L restated in kgf/cm²** (labels `kg.`, `kg.m.`, `kg./sq.cm.` with
  matching factors, every value converted) gives bit-identical results.
- **BM_CII** (CAESAR 11.00, 40 elements; ANC, X, Z, +Y, +Z, GUI, LIM and one
  hanger; an external benchmark, not in this repository) stopped on X, Z and
  +Z before. It now runs W, W+P and W+P+T as exported, with 236 B31 checks,
  its hanger CONDITIONAL and its hydrotest pressure ADVISORY. **It is not
  compared with CAESAR output.**
- In-memory edits of BM4_L (`scripts/lfea-accdb-generality-check.mjs`): X, Z,
  +X and −Y read; XSNB, RX, YSPR and code 99 stop; each unread feature raises
  its finding with the element named and the stated disposition; Z vertical
  and an expansion joint stop; an unknown stress label with a factor reads
  within 1e-5 of the label value; a label that contradicts its factor stops.

Not done yet: hangers (the InputXML export of the same model carries them,
and hangers CAESAR would size are designed there), specified displacements,
uniform and wind loads, expansion joints, element offsets, connected-node
supports other than coincident anchors, Z-vertical models, and cases beyond
T1/P1.

## A large CAESAR export (2026-12-03)

A third-party CAESAR II model, `SYS-RDG-006-2.accdb` (438 elements, 143
restraints, 88 SIF records, 181 rigids, 40 bends, 6 reducers), is client data:
it is kept out of git and checked locally by
`scripts/lfea-accdb-sys-rdg-006-check.mjs`, which skips where the file is
absent. It stopped three ways, and each is now a labelled default (table
above): an anchor tying node 70 to node 71 at the same point (CNODE); A516-60
plate (CAESAR 381) on five elements, which had no thermal coefficient and made
the pre-flight throw; and two elements, 1030-1050 and 7740-7760, with a
welding tee at each end.

Evidence (app defaults, Sc = Sh = 137.9 MPa, not the model's allowables):

- Pre-flight WARN, nothing blocked; default cases W, W+P1 and W+P1+T1 all
  solve (about 80 s to load and 2.5 to 4 minutes to solve in Node).
- B31: 1960 sustained and 980 expansion checks publish.
- Vertical support load 229.6 kN against CAESAR's CASE 8 (SUS, W+P1)
  230.3 kN without the joining anchor at 70: −0.3%.
- The tee stage's rigid joins are exactly the two elements the finding names.
- **Not compared yet:** displacements, support loads node by node and code
  stresses. CAESAR's seismic cases (U1–U3), T2/T3, hydrotest and friction are
  not run here. One bend (8980-9000) overruns its tangent by 0.6 mm and is
  solved as a chord.

CI holds the three defaults on BM4_L edited in memory, and the tee stage on a
two-tee model built in the check (`scripts/lfea-cnode-tee-thermal-defaults-check.mjs`).

### Node by node (2026-12-04)

`scripts/lfea-accdb-sys-rdg-006-nodewise.mjs` (local only) compares support
loads (288 values) and displacements (1515 values) at every node both
report. Every support carries friction (μ 0.3), and CAESAR gives both pairs:
friction-free, IXP-WP against CASE 12 (SUS) and IXP-WPT against CASE 10 (OPE)
with LFEA's support friction switched off (below), and with friction, against
CASE 8 and CASE 2 with it on (since 2026-12-05; section "Support friction"). Inside means within 5% of CAESAR, or within 0.5% of the
largest support load / 1% of the largest translation.

**The other conditions (2026-12-05, step 4).** The same script compares
IXP-HYD with CASE 1 (HYD), IXP-WPT2 with CASE 4 (W+T2+P1) and IXP-WPT3 with
CASE 6 (W+T3+P1), all with friction, as CAESAR ran them. Hydrotest: 286/288
support values and 1478/1515 displacements inside, vertical total within 0.3%.
T3: 249/288 and 1147/1515. T2: 237/288 and 1349/1515, settling in 43 solves
since 2026-12-06 (it was 204/288 and 1030/1515, stopped at the 60-solve cap
with the gapped X support at 8100 carrying 1.1 kN where CAESAR has 9.2 kN;
now 9.0 kN). Friction-free, T2 and T3 match far worse (110 and 114 support
values), so CAESAR's CASE 4 and 6 carry friction. What remains is CAESAR's
own friction tolerance (section "Friction on operating cases").

**A bug it found.** ACCDB restraint gaps reached the gap solver 1000× too
large: GAP is in the file's unit ("mm.") while the ACCDB bundle declares
metres, so a 3 mm gap became 3 m and no gap ever closed. Lateral drift was
22 mm (SUS) and 132 mm (OPE) where CAESAR moves 1.5 mm and 11 mm. Fixed by
`sourceRawLengthToSiFactor` (`restraint-spring-rate.js`, now `source-raw-units.js`); CI:
`scripts/lfea-accdb-gap-units-check.mjs`.

| After the gap fix | SUS (CASE 12) | OPE (CASE 10) |
|---|---|---|
| Support values inside | 274 / 288 (was 274) | 260 / 288 (was 232) |
| Displacements inside | 572 / 1515 | 1060 / 1515 |
| Lift-off at +Y supports | LFEA also lifts 2030 | identical to CAESAR (4 supports) |

**What was left was the Bourdon effect.** LFEA always applied pressure
elongation and bend opening; this model was run in CAESAR without them
(CAESAR's installation default). Since the per-model Bourdon setting
(2026-12-04, labelled-basis table), the scripts choose NONE, as the app's
Model tab does, and the pass marks are:

| Bourdon NONE | SUS (CASE 12) | OPE (CASE 10) |
|---|---|---|
| Support values inside | **288 / 288** (was 274) | **276 / 288** (was 260) |
| Displacements inside | **1410 / 1515** (was 572) | **1192 / 1515** (was 1060) |
| Lift-off at +Y supports | 1 | identical to CAESAR (4 supports) |

## ACCDB raw-unit audit (2026-12-04)

Step 3 of `docs/NEXT-5-STEPS.md`. An ACCDB bundle says `lengthUnit: 'm'`
because its coordinates are converted, while its child features' raw
attributes stay in the file's units. The gap bug (3 mm read as 3 m) came from
that. Every reader of a raw child-feature value, and how it converts:

| Reader | Raw value | Dimension | Conversion | State |
|---|---|---|---|---|
| `unilateral-active-set.js` | restraint `GAP` | length | `sourceRawLengthToSiFactor` | fixed 2026-12-04 (the gap bug) |
| `practical-b31-fittings.js` (`reducerRecord`) | reducer `DIAMETER2`, `THICKNESS2`, `R2`, `L2` | length | `sourceRawLengthToSiFactor` | correct (see open finding 2) |
| `practical-b31-fittings.js` | reducer `ALPHA`; SIF `TYPE`, `NODE` | degrees; ids | none needed | correct |
| `inputxml-feature-inventory-restraints.js` (`classifyRestraint`) | `TYPE`, `NODE`, cosines, `CNODE`; `GAP` and `FRIC_COEF` as flags only | ids, dimensionless | none needed | correct |
| same | `STIFFNESS` | stiffness | was: ACCDB none (refused), InputXML force over length (10× too stiff in N/cm files); now `sourceRawStiffnessToSiFactor` | **fixed** |
| `inputxml-predefined-hanger.js` | `SPRING_RATE`, `COLD_LOAD` | stiffness, force | was: the stiffness factor, and stiffness × length for force; now `sourceRawStiffnessToSiFactor`, `sourceRawForceToSiFactor` | **fixed** (InputXML; ACCDB hangers read since 2026-12-08, with no spring-rate column, row "ACCDB spring hangers") |
| `inputxml-specified-displacement.js` | `DX`–`DZ`, `RX`–`RZ` | length, degrees | an ACCDB's `sourceRawLengthToSiFactor`; InputXML's declared length unit | correct for both (ACCDB read since 2026-12-08; open finding 3) |
| `inputxml-feature-inventory.js`, `topology-graph-diagnostics.js` | SIF `TYPE`, slot tests, attribute names | ids | none needed | correct |
| `accdb-source-binding.js` | element `DELTA_X`–`DELTA_Z` | length | `rawToSi.length` (the same factor as before) | correct |
| `accdb-to-canonical-geometry.js` | `RIGID_WGT`; `FX`–`MZ` | force; force and moment | the adapter's `units.force` and `units.moment`. The RIGID child feature's raw `WEIGHT` is not read. | correct, confirmed by the inch-pound case below |
| `accdb-field-overrides.js` | an override's `rawValue` | file units | written into the raw row before the adapter converts it | correct |

CI: `scripts/lfea-accdb-raw-units-check.mjs`.
- A 175 N/mm rate (`TRANS` "N./mm.") on a BM4_L support compiles at
  175,000 N/m. Under BM4_L's own `TRANS` "N./cm.", the same 175 compiles at
  17,500 N/m.
- BM4_L with a 3 mm gap and that spring added, restated in inches, lbf,
  in·lbf, psi, lb/in³ and °F (over 1,000 values, `INPUT_UNITS` changed to
  match), solves IXP-WPT to the millimetre model's displacements and
  reactions within 2.5e-9 of the largest value of each kind. The check allows
  1e-6.
- Nothing changes on BM4_L, BM4, BM1 or the large export, because none
  declares a spring rate. The large export's gaps still read 0.001 m per mm.

**Open findings** (no model in hand is affected):
1. An anchor with a declared `STIFFNESS` applies the translational rate
   (N/m) to its three rotations too. CAESAR uses its rotational stiffness
   unit there (`ROT_STIFF`, N·m/deg). This affects both formats and was there
   before.
2. CAESAR labels `DIAMETER` and `THICKNESS` separately from `LENGTH`. Both
   adapters convert sizes with `LENGTH`. Every model in hand has all three in
   mm, but a file with lengths in ft and sizes in inches would be mis-sized.
3. **Displacements done 2026-12-08** (step 1 of `docs/NEXT-5-STEPS-2026-12-08.md`,
   with `sourceRawLengthToSiFactor`; `lfea-accdb-displacement-check` DISP-02
   moves a node 5 mm, not 5 m). ACCDB specified displacements (`INPUT_DISPLMNT`) and hangers were not read
   then (they were named on import). When they are, displacements must use
   `sourceRawLengthToSiFactor`, not `geometry.unit` ('m'), and hangers must
   use the two new factors. **Hangers read 2026-12-08** (step 2): CAESAR's
   `INPUT_HANGERS` holds no spring rate, so the stiffness factor has nothing
   to convert there; a declared cold load would use the force factor, but a
   hanger without a rate is designed and its loads are named, not used.
4. The benchmark harness `fea-benchmarks/caesar-accdb-linear-solve.js`
   assumes N and mm for `RIGID_WGT` and `INSUL_THICK`. It is not on the app's
   path, and it runs on BM4_L only, which is in N and mm.

## InputXML reducers inferred from a size change (2026-12-03)

CAESAR's InputXML export can drop the reducer record and keep only the size
change. The rule in the labelled-basis table finds exactly CAESAR's reducers
on both benchmarks, and nothing else:

- **BM4:** 20220-20230, 20280-20290, 22000-22010 and 22100-22110. These are
  the four elements BM4_L.ACCDB, the same model as a CAESAR database, carries
  `INPUT_REDUCERS` records for, with CAESAR's outlet ODs. The outlet walls
  match too, except at 20220-20230: CAESAR's record says 12.7 mm (8" Sch 80),
  the bend after it 15.09 mm, and the InputXML carries only the bend's.
- **BM1:** 20-30 (273 to 323.9 mm, 205 mm long). CAESAR's own hoop stress
  rises 16% along it, so CAESAR solved it with a varying section too.

BM4 sustained (W+P1), the 8 reducer ends (`scripts/lfea-inputxml-reducer-inference-check.mjs`):

| | Against CASE 19 (friction-free) | Against CASE 17 (friction) |
|---|---|---|
| Before (plain pipe) | −19.7% to +17.6%; pressure term wrong at 4 ends | −20.1% to +29.7% |
| Now | **7 of 8 within 1%** (worst 0.6%); 20220-20230 J −19.8% | 4 within 5%; 20220-20230 J −20.2%, three ends 8–10% off from friction |

20220-20230 J is the reducer wall: CAESAR's pressure term there is 45.76 MPa
for 12.7 mm, LFEA's 36.6 MPa for 15.09 mm. No rule recovers a wall the file
does not carry; loading the ACCDB uses CAESAR's record.

The cone angle comes from the element (15.3° on the 168↔88.9 reducers), as
the reducer defaults say. Those ends now match CAESAR's BM4 output within
0.6%; BM4_L uses CAESAR's stated ALPHA of 24.45° there and is 11.7% high.

Whole model, sustained:

| Comparison | Pressure term = CAESAR | Within 1% | Within 5% | Worst |
|---|---|---|---|---|
| BM4 vs CASE 19, 128 non-bend ends, before → now | 124 → **127** | 115 → **121** | 123 → **127** | 19.7% → 19.8% (20220-20230 J both times) |
| BM4 vs CASE 19, 44 bend ends | 44 | 41 | 44 | 1.7% (unchanged) |
| BM4 vs CASE 17, 128 non-bend ends | 124 → **127** | 69 | 115 → **118** | 29.7% → **20.2%** |
| BM1 vs CASE 4, 18 non-bend ends | 18 | 12 → **13** | 16 → **17** | 10.5% |

Two recorded worsenings, both away from the reducers: the BM4 bend worst
against CASE 17 goes 13.1% → 13.2% (against the friction-free CASE 19 the
bends are unchanged, so this is friction), and BM1's 48-49 I goes 79.3% →
79.5% (its moment is already about 2.8 times CAESAR's; NEXT-PHASES P1.4). The
BM4 total vertical reaction moves from 0.187% to 0.055% of CAESAR's
(`lfea-bm4-cii-output-comparison-check.mjs`): a cone weighs less than a
large-end pipe. BM4_L (ACCDB) is unchanged.

Expansion moved most (`lfea-b31-inputxml-caesar-comparison.mjs`, BM4 against
CASE 21). As plain pipe the four reducers were too stiff, and that stiffness
was most of the 2% residual left after the thermal strain was back-calculated:

| BM4 vs CASE 21, before → now | Ends | Within 1% | Within 5% | Median |
|---|---|---|---|---|
| Straight pipe (the same 90 ends) | 90 | 38 → **85** | 76 → **88** | 1.93% → **0.22%** |
| Bends | 43 | 21 → **28** | 39 → **40** | 1.07% → **0.30%** |
| Reducer ends | 8 | 1 → 1 | 1 → **5** | 0.5–256% off → 0.6–12.6% |
| All compared ends | 159 | 60 → **129** | 134 → **151** | 1.85% → **0.27%** |

The reducer ends all read low against CASE 21: 22000-22010 and 22100-22110
about 4.4%, 20280-20290 9.7%, 20220-20230 J 12.6% (its wall). Their sustained
ends match within 0.6%, but that need not test the reducer SIF (sustained uses
`0.75i`, floored at 1), so the gap is either the B31J reducer `i` or the
thermal moment at those ends; not separated yet. BM4_L shows the same sign
and size on its reducer SIFs (CAESAR's unpublished default for r2/L2 = 0). A few
straight ends moved the other way, all small stresses: 21740-21780 J 0.9% →
1.3% (8 MPa), 21720-21730 I 6.4% → 7.4% (1.9 MPa).

The comparison's non-bend expansion assertion had been swallowed into a
comment since 2026-11-28; it is restored, at the new marks.

Also fixed on the way: the B31 check's "does an element at this end have
this size" test, and the reducer's joining-wall fallback, read an InputXML
element's declared size in the file's unit (mm) against sections in metres.
Neither fired before, because no InputXML reducer reached the check; the
88.9→168 reducer, which ends at a flange, was the first.
