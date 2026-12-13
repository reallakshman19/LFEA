# UXML import: what a drawing must carry for a complete analysis

Written 2026-12-11, with the UXML import (`src/core/geometry/adapters/uxml-*.js`).
It compares three things:

- **LFEA**: what LFEA can analyse from a CAESAR InputXML;
- **UXML today**: what the GLB-PCF 2.5 editor's UXML export carries (editor commit `c9b0020`);
- **Converter**: what the converter reads from it.

The aim is a list of properties the editor should export, so that a drawn line gets the same analysis as a CAESAR model.

> **2026-12-13, task 1 (UXML phase 2):** the converter side of items 1 and 2
> of "Suggested order" is done. The converter now writes T2, T3 and the
> hydrotest pressure, and reads support friction, gaps, stiffness, one-way
> supports with a sense, spring hangers (designed by LFEA unless a rate and
> load are given), skewed supports and pipe-frame lateral references. BM1
> drawn in the editor's layout (`benchmarks/LFEA/UXML/bm1-drawing.uxml`) gives
> the same stress as BM1's own InputXML at all 138 B31.3 checks
> (`lfea-uxml-phase2-check`, UXM-08 to 11). The rows below say "done" where
> this closed them. What remains is the editor's side, and the loads.

## In short

- **Geometry and supports are covered.** Points, pipe sizes, elbows, tees, olets, reducers, flanges and valves, anchors, rests, guides and line stops all arrive, and the analysis is right for them (checked against a closed form).
- **Process data is the main gap.** The editor has no first-class temperature, pressure, hydrotest pressure or corrosion field. Without them, a converted line runs at ambient temperature and zero pressure, which leaves only the weight case. Four fields would unlock the operating, sustained and expansion checks: temperature, pressure, fluid density and insulation.
- **Support detail is the second gap.** LFEA can already take support friction, spring hangers (it sizes them) and specified displacements. It also takes gaps, finite stiffness and one-way supports, each run as a named approximation: a gap as closed, a one-way support as two-way. **Done on the converter side (2026-12-13):** the editor's restraint form gives gap in mm, stiffness in N/mm and load in N, and the converter now writes them; friction and a one-way sense are read from extra row fields until the editor has its own.
- **Some limits are LFEA's, not the UXML's.** Non-carbon-steel thermal growth, wind, nozzle flexibility, expansion joints and mitred bends are not modelled. No UXML field changes that (see the last section).

## Tier 1: required for a meaningful analysis

Each of these, when missing, is replaced by a labelled default or stops the import. To get a full W / W+P / W+P+T / expansion check, every pipe and fitting should carry them.

| Property | Where it goes in the UXML | Unit | Read today? | If missing |
|---|---|---|---|---|
| End points EP1, EP2 (CP for elbows, CP + BP for tees and olets) | anchors | mm (Units.coordinates) | yes | import stops |
| Outside diameter | `derived.engineeringGeometry.odMm` | mm | yes | looked up from bore + SCHEDULE in ASME B36.10M (`LFEA_UXML_PIPE_SIZE_B36_10M`); stops if the size is not standard |
| Wall thickness | `wallThicknessMm` | mm | yes | from SCHEDULE; STD if none (labelled) |
| Branch OD and wall (tee, olet) | `branchOdMm`, `branchWallThicknessMm` | mm | yes | from branchBore, as above |
| Reducer small end OD and wall | `reducerSmallOdMm`, `reducerSmallWallThicknessMm` | mm | yes | from outletBore, as above |
| Material | `MATERIAL` | text | yes (carbon steel only) | A106 B properties (labelled); a non-carbon steel stops |
| Operating temperature T1 | `TEMPERATURE-1` or `LFEA-T1-C` | °C (or a unit word) | yes | 21 °C, so no thermal case (labelled) |
| Pressure P1 | `PRESSURE-1` or `LFEA-P1-KPA` | kPa (or a unit word) | yes | 0, so no pressure case (labelled) |
| Fluid density | `FLUID-DENSITY-KG-M3` (+ `FLUID-FILL-FRACTION`) | kg/m³ | yes | empty pipe (labelled) |
| Insulation | `INSULATION-THICKNESS`, `INSULATION-DENSITY-KG-M3` | mm, kg/m³ | yes | none; 200 kg/m³ if only the thickness is given (labelled) |
| Flange and valve weight | `DRY-MASS-KG` | kg | yes | weightless rigid (named in the conversion notes) |
| Supports | `ENGINEERING-RESTRAINTS` rows, else `SUPPORT-KIND` | — | ANCHOR, REST, two-way and one-way X/Y/Z, CUSTOM vectors, GUIDE (with a reference), LATERAL_2, LINESTOP, SPRING/HANGER; gap, stiffness, friction | a flexible anchor, a one-way stop in the pipe frame, a spring with a rate but no load stop |

**Where the editor stands.**

- **Sizes.** It exports `odMm` and `wallThicknessMm` only when the user typed them. Otherwise only `bore` (DN for routes, often OD for PCF imports) and `SCHEDULE` travel.
- **Material, insulation and fluid.** These are real editor fields.
- **Temperature and pressure.** There is no field: the info panel only *displays* `TEMPERATURE-1` / `PRESSURE-1` when a PCF import brought them in. A drawn route can carry them only as user-added custom fields.

## Gap analysis

What each column means:

- **LFEA**: what LFEA can analyse from an InputXML.
- **UXML today**: what the editor exports.
- **Converter**: what the converter does with it.
- **Close the gap**: who does what. (E) is the editor, (C) is the converter in this repo.

### Process conditions

| Item | LFEA | UXML today | Converter | Close the gap |
|---|---|---|---|---|
| T1 | yes | custom field only | reads `TEMPERATURE-1` / `LFEA-T1-C` and the other aliases | (E) a first-class `TEMPERATURE-1` field in the line spec |
| T2, T3 (cases W+T2, W+T3 and their ranges) | yes | none | **done:** reads `TEMPERATURE-2`, `TEMPERATURE-3` (or `LFEA-T2-C`, `T2` …) and writes TEMP_EXP_C2/C3; an element without one, in a drawing where others have one, gets 21 °C (InputXML carries a blank forward). P2/P3 unlike P1 stop: LFEA runs T2 and T3 with P1 | (E) `TEMPERATURE-2`, `TEMPERATURE-3` |
| P1 | yes | custom field only | reads `PRESSURE-1` / `LFEA-P1-KPA` | (E) a first-class `PRESSURE-1` |
| Hydrotest pressure (hydrotest case) | yes | none | **done:** reads `HYDRO-PRESSURE` (or `HYDROTEST-PRESSURE`, `TEST-PRESSURE`, `LFEA-HYDRO-KPA`) and writes HYDRO_PRESSURE | (E) `HYDRO-PRESSURE` |
| Corrosion allowance | yes | none | reads `LFEA-CORROSION-MM` / `CORROSION-ALLOWANCE` | (E) `CORROSION-ALLOWANCE` in mm |
| Values written with a unit ("10 BARG", "248 F") | — | PCF attributes often are | **fixed in this PR**: converted; an unreadable value stops the import (it was read as missing) | — |

### Material

| Item | LFEA | UXML today | Converter | Close the gap |
|---|---|---|---|---|
| Carbon-steel properties | yes, back-calculated on A106 B | `MATERIAL` text | text matched to carbon steel | (E) optionally `MATERIAL-NUMBER` (CAESAR number) to remove the text match |
| Stainless, alloy, non-ferrous | **no** (thermal data is carbon steel only; D4 open) | text | stops | LFEA work (D4), not a UXML field |
| Allowables Sc, Sh | typed on the Code checks tab | none | — | (E) later `ALLOWABLE-SC-MPA`, `ALLOWABLE-SH-MPA` per material, if D4 chooses user values |
| Hot modulus | the InputXML value | none | cold modulus used hot (labelled) | after D4 |

### Fittings

| Item | LFEA | UXML today | Converter | Close the gap |
|---|---|---|---|---|
| Elbow radius | yes | geometry (the tangent) | radius = tangent / tan(θ/2) | none needed. The route tool's `centerToEnd` is not exported, but the geometry is exact |
| Mitred bends | treated as smooth | none | smooth | (E) `MITRE-CUTS` would let LFEA name it; LFEA does not model mitres |
| Bend fitting thickness | not read (bend factors use the pipe wall) | none | not written | LFEA work first; then (E) `FITTING-THICKNESS-MM` |
| Tee type | welding tee and weldolet factors; other types get unity factors and are counted | type only (`TEE`, `OLET` …) | every TEE is a welding tee; every olet a weldolet | (E) `TEE-TYPE` (WELDING, REINFORCED, UNREINFORCED, SWEEPOLET …) and `PAD-THICKNESS-MM`; (C) map to the CAESAR SIF type |
| Reducer | yes | small-end size | DIAMETER2, THICKNESS2 | (E) optional `REDUCER-ANGLE-DEG` for the cone half-angle (LFEA derives it from the length otherwise) |
| Flange and valve | rigid with weight | `DRY-MASS-KG` | rigid weight = mass × g | (E) default `DRY-MASS-KG` from the catalogue when the user draws one |

### Supports

| Item | LFEA | UXML today | Converter | Close the gap |
|---|---|---|---|---|
| Anchor, rest (+Y), two-way X/Y/Z, guide, line stop | yes; a rest, being one-way, runs as two-way (named approximation `MODEL_RESTRAINT_UNILATERAL_UNSUPPORTED`) | restraint rows | yes, with CAESAR's resolved cosines | — |
| Support friction | yes, on rigid translation supports (on by default) | none | **done:** a row's `friction` (μ), or the support's `FRICTION-COEFFICIENT`, on every non-anchor row → FRIC_COEF | (E) `friction` (μ) on a restraint row |
| Gap | run as closed (named approximation `GENERIC_APPROX_GAP_CLOSED`) | `gap` on the row, in mm (the restraint form says so) | **done:** → GAP in mm | — |
| Finite stiffness | yes (named approximation) | `stiffness` on the row, in N/mm | **done:** → STIFFNESS (N/cm in the InputXML) | — |
| One-way support other than a rest (hold-down, one-way X/Z) | run as two-way (named approximation) | `unilateral: true` with no sign | **done:** acts along the row's direction, as a rest holds up (`LFEA_UXML_ONE_WAY_ALONG_DIRECTION`, labelled); `sense: -1` on the row reverses it. One-way in the pipe frame stops | (E) a signed direction (`sense`) on one-way rows |
| Spring hanger | yes: LFEA sizes it as CAESAR would | kind `HANGER` / `SPRING` | **done:** a CAESAR HANGER record; with no rate LFEA designs it, with `stiffness` (N/mm) and `load` (N) it is a predefined spring | (E) optional rate and cold load |
| Skewed support | yes for a two-way support with a stiffness | `CUSTOM` + vector | **done:** the vector as cosines (to 12 decimals: LFEA reads a skew as a unit vector to 1e-9). A rigid skew, or one at exactly 45° between two axes, is named by LFEA's pre-flight | — |
| Guide with a reference direction | CAESAR's guide | `reference` on the row | **done:** LATERAL and LATERAL_2 follow the reference; a horizontal lateral is CAESAR's GUI | — |
| Support on a bend's curve | bend angle nodes are read (BM1 has them) | a point on the arc | stops | (C) place it by angle (BEND NODE1/ANGLE1) |
| Support to steel or another pipe (CNODE) | an anchor at the same point only | none | — | out of scope for now |

### Loads

| Item | LFEA | UXML today | Converter | Close the gap |
|---|---|---|---|---|
| Specified displacements D1–D3 (nozzle movements) | yes, with T1–T3 | none | — | (E) a DISPLACEMENT support kind with dx, dy, dz (mm) per condition; (C) write DISPLACEMENTS |
| Applied forces and moments | CAESAR force records are inventoried; not yet proven on the InputXML path | none (`load` on a restraint row is a support load, not an applied one) | — | confirm in LFEA first; then (E) a FORCE attachment with fx..mz (N, N·m) |
| Seismic as uniform g | yes from an ACCDB; the InputXML path is not proven | none | — | confirm in LFEA first; then (E) a model-level `SEISMIC-G` (x, y, z) in the Header |
| Wind | **no** | — | — | LFEA limit |

### Model

| Item | LFEA | UXML today | Converter | Close the gap |
|---|---|---|---|---|
| Vertical axis | Y | Z assumed (route tool) | Z → Y | (E) `Units.verticalAxis` = `Z`, so the converter need not assume it |
| Node numbers | CAESAR-style | none | 10, 20 … from an anchor | (E) optional `NODE-NUMBER` on anchors, so results map back to tags |
| A drawing in several pieces | one connected model per run | several routes | stops | (E) export one line, or join routes |

## Fields the editor can use today (no editor change)

The editor lets the user add any engineering field, and the export carries it in `rawAttributes`. These work now:

| Field | Meaning | Example |
|---|---|---|
| `TEMPERATURE-1` or `LFEA-T1-C` | T1 | `120` or `"248 F"` |
| `TEMPERATURE-2`, `TEMPERATURE-3` | T2, T3 | `150` |
| `HYDRO-PRESSURE` | hydrotest pressure | `"1.5 MPA"` |
| `FRICTION-COEFFICIENT` (on a support) | μ on each of its restraints | `0.3` |
| `PRESSURE-1` or `LFEA-P1-KPA` | P1 | `1000` or `"10 BARG"` |
| `LFEA-CORROSION-MM` or `CORROSION-ALLOWANCE` | corrosion allowance, mm | `1.5` |
| `FLUID-DENSITY-KG-M3`, `FLUID-FILL-FRACTION` | contents | `1000`, `1` |
| `INSULATION-THICKNESS`, `INSULATION-DENSITY-KG-M3` | insulation | `50`, `130` |
| `MATERIAL-DENSITY-KG-M3` | pipe density | `7833` |
| `DRY-MASS-KG` (flange, valve) | rigid weight | `40` |
| `odMm`, `wallThicknessMm` (physical fields) | exact section | `168.3`, `7.11` |

Set them on the route's spec, and every pipe, elbow and fitting of that route inherits them.

## Suggested order

1. **Editor**:
   - first-class `TEMPERATURE-1..3`, `PRESSURE-1`, `HYDRO-PRESSURE` and `CORROSION-ALLOWANCE` on the line spec;
   - always export the resolved `odMm` and `wallThicknessMm`;
   - declare `Units.verticalAxis`.

   The converter writes T2, T3 and hydro (2026-12-13), so this alone gives every case LFEA runs.
2. **Supports**:
   - editor: a signed direction on one-way rows, and `friction`;
   - converter: done (2026-12-13).
3. **Fittings**: `TEE-TYPE`, `PAD-THICKNESS-MM`, `FITTING-THICKNESS-MM`.
4. **Loads**: displacements D1–D3, forces, seismic g.
5. **Optional**: `NODE-NUMBER`, `MATERIAL-NUMBER`.

## Not closable through UXML

These are LFEA limits, listed in `docs/HANDOVER.md` §10:

- thermal growth for materials other than carbon steel (decision D4);
- wind loads;
- nozzle flexibility;
- expansion joints;
- mitred-bend factors;
- supports connected to other nodes, beyond a coincident anchor.

A UXML field for any of these would be named on import, not analysed.
