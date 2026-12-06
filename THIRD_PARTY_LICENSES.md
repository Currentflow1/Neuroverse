# Third-Party Licenses and Attributions

NEUROVERSE's own Django and JavaScript code is separate from the third-party
material listed below and does not relicense it.

## 1. 3D brain model and manifest

- **Source:** brainproject by Itay Inbar
  https://github.com/itayinbarr/brainproject
- **Files used:** `brain.glb` (3D model) and `manifest.json` (anatomical node list),
  stored in `static/neuroverse/models/`.
- **Upstream sources of the anatomy:** Z-Anatomy and BodyParts3D.

According to the brainproject repository, the project is dual-licensed (see its
`LICENSE` file for the full text):

| Part | License |
|---|---|
| Viewer source code (HTML, CSS, JS, JSX, build and export scripts) | Apache License 2.0 |
| 3D anatomy assets (`brain.glb` and the metadata derived from it) | Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0) |

**Attribution for the 3D anatomy assets:**
(c) Z-Anatomy contributors and BodyParts3D / DBCLS (The Database Center for
Life Science).

CC BY-SA 4.0: https://creativecommons.org/licenses/by-sa/4.0/

**Share-alike notice:** If a modified version of the model is distributed, it
must stay under CC BY-SA 4.0 and keep this attribution. The Apache 2.0 license
of the viewer code does not relicense the model, and this notice must be kept
with the `.glb` file.

### Imaging-registered structures

The globus pallidus internal/external split, the thalamic nuclei groups, the
subthalamic nucleus, the substantia nigra, the nucleus accumbens, the amygdala
functional groups, the hypothalamus zones, and the white-matter tracts are not in
the original source model. They were registered from open MNI-space imaging
atlases and remain under CC BY-SA 4.0. They are approximate (about 7 mm) and are
intended for education only, not for clinical use.

Atlases credited by the brainproject repository:

| Atlas | Reference | License | Link |
|---|---|---|---|
| CIT168 subcortical atlas | Pauli, Nili, and Tyszka (2018), *Scientific Data* | CC BY 4.0 | https://osf.io/jkzwp/ |
| CIT168 amygdala atlas | Tyszka and Pauli (2016), *Human Brain Mapping* | CC BY-SA 4.0 | https://osf.io/hksa6/ |
| In-vivo probabilistic thalamic atlas | Najdenovska et al. (2018), *Scientific Data* | CC BY-SA 4.0 | https://doi.org/10.5281/zenodo.1405484 |
| Hypothalamic region atlas | Neudorfer et al. (2020), *Scientific Data* | CC BY 4.0 | https://doi.org/10.5281/zenodo.3942115 |
| HCP1065 white-matter tract templates | Yeh et al. (2018), *NeuroImage* (population-averaged, Human Connectome Project) | See source | Used to build the tract centerlines |

## 2. Software libraries

| Library | Use in NEUROVERSE | License |
|---|---|---|
| Three.js (including `OrbitControls`, `GLTFLoader`, `DRACOLoader`) | 3D rendering | MIT |
| Draco decoder (loaded from gstatic.com) | Decompressing the GLB model | Apache License 2.0 |
| Django | Backend, database models, API, admin | BSD 3-Clause |
| Tailwind CSS | Interface styling | MIT |

## 3. Disclaimer

NEUROVERSE is an educational tool and is not intended for medical diagnosis or
treatment.

---

*Before publishing, confirm the terms above against the brainproject repository's
`LICENSE` file and README, and against each library's own license file.*