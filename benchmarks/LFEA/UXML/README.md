# UXML fixtures

These files were written by the GLB-PCF 2.5 editor's own UXML export
(`formats/engineering/export-snapshot.js`, `serializeEngineeringExport('uxml', …)`,
editor commit `c9b0020`). They are used by `scripts/lfea-uxml-import-check.mjs`.

| File | What it holds |
|---|---|
| `editor-route-L.uxml` | A route drawn with the editor's route tool: Z up, three legs (6 m east, 4 m north, 3 m up), DN 150 schedule 40, A106-B, two automatic 90° elbows of 250 mm trim, an anchor at each end, a rest + guide at 3 m and a rest at the middle of the second leg. Fields `LFEA-T1-C` = 120 and `LFEA-P1-KPA` = 1000. |
| `editor-components-L.uxml` | The same route as PCF-style components: each pipe stops at the elbow's end points. It must convert to the same InputXML as the route. |
| `editor-components-tee-reducer.uxml` | PCF-style components: pipe, flange (40 kg), welding tee with a branch, reducer DN 200 × 150, elbow up and three anchors and a rest. No temperature, pressure or material: the labelled defaults apply. |

None of these models has been run in CAESAR II.
