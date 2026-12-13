# ACCDB job profile

Open the original ACCDB in **Source**. The optional **ACCDB job profile (JSON)**
applies explicit missing inputs to that file only, identified by the SHA-256 shown
in Source. Pre-flight runs again when a profile is applied or removed. Reapply it
after reopening the source. No data is uploaded or written to the original ACCDB.

```json
{
  "schema": "lfea-accdb-job-profile/v1",
  "sourceSha256": "<64 lowercase hex characters from Source>",
  "evidence": "<which job specification, export, or reviewed record supplied the data>",
  "includeRigidTeeLoad": true,
  "reducers": [{"from": 70, "to": 75, "outletDiameter": 406.4, "outletWall": 9.525, "angle": 20.75}],
  "selectedHangers": [{"node": 20, "coldLoad": 6328.3, "springRate": 297.7, "count": 1}],
  "prescribedZeroD1": [{"node": 10, "pointer": 1}],
  "thermal": {
    "sourceId": "Reviewed thermal data",
    "sourceRevision": "1",
    "installationTemperature": 294.261111111,
    "meanCoefficientCurveByMaterial": {"106": [[623.15, 0.00001354], [723.15, 0.00001411]]}
  }
}
```

The entries above illustrate the format; do not reuse them as design inputs. Omit
any input group not needed. Reducer dimensions, cold hanger loads and spring rates
use the ACCDB's declared length, force and spring-rate units. Cone angle is in
degrees. Thermal temperatures are kelvin; each mean coefficient is in 1/K and is
relative to the profile's installation temperature. Curves are linear between
points and extrapolate at the ends using the current LFEA material engine. A
single-point curve is constant. Name every material requiring a job-specific
curve; no benchmark-derived table is automatically merged into a loaded profile.

Set `includeRigidTeeLoad` to true only where the reference model includes the
uniform load on the tee's centreline-to-surface distance. Omit it to preserve
the existing load convention; varying distributed loads are not modified.

Reducer completion requires a uniquely owned directed reducer span and missing
outlet geometry. The selected hanger input completes a source hanger, rather
than estimating its spring selection. `prescribedZeroD1` is an explicit six-DOF
prescription for a missing vector, not a blanket conversion of blanks to zeros.
P2/T1 and T2/T3-with-hanger cases are exposed separately. P2 does not change the
model-level P1 reference for bend stiffness. Select the benchmark's code edition,
smooth-90 rule, Bourdon mode and friction setting explicitly. A mechanical replay
compares support vectors; it does not verify code stress or independently
qualify a CAESAR-derived thermal curve or selected hanger.

