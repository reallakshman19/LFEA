# UXML fixtures

These files were written by the GLB-PCF 2.5 editor's own UXML export
(`formats/engineering/export-snapshot.js`, `serializeEngineeringExport('uxml', …)`,
editor commit `c9b0020`), except `bm1-drawing.uxml` (see below). They are used by
`scripts/lfea-uxml-import-check.mjs` and `scripts/lfea-uxml-phase2-check.mjs`.

| File | What it holds |
|---|---|
| `editor-route-L.uxml` | A route drawn with the editor's route tool: Z up, three legs (6 m east, 4 m north, 3 m up), DN 150 schedule 40, A106-B, two automatic 90° elbows of 250 mm trim, an anchor at each end, a rest + guide at 3 m and a rest at the middle of the second leg. Fields `LFEA-T1-C` = 120 and `LFEA-P1-KPA` = 1000. |
| `editor-components-L.uxml` | The same route as PCF-style components: each pipe stops at the elbow's end points. It must convert to the same InputXML as the route. |
| `editor-components-tee-reducer.uxml` | PCF-style components: pipe, flange (40 kg), welding tee with a branch, reducer DN 200 × 150, elbow up and three anchors and a rest. No temperature, pressure or material: the labelled defaults apply. |

| `bm1-drawing.uxml` | BM1 (`benchmarks/LFEA/BM1/BM1_InputXML.xml`) drawn in the editor's layout by `bm1-to-uxml.mjs`, as a user would draft it: 15 elements as pipes, two route-style elbows, a concentric reducer, two flanges and a valve with their dry mass, rests (two with friction 0.3), guides and two anchors, and the process data as engineering fields. LFEA gives the same stress at all 138 B31.3 checks for it as for BM1's own InputXML (UXM-09). Re-write it with `node benchmarks/LFEA/UXML/bm1-to-uxml.mjs`; the check fails if the file and the script disagree. |

The three editor fixtures have not been run in CAESAR II. `bm1-drawing.uxml`
is BM1, which has (`benchmarks/LFEA/BM1/BM1_CIIOutput.xml`).
