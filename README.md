# SE(2) NavMesh Project Page

Anonymous static project page for `se2-navmesh.github.io`. Everything needed for
the site lives in this folder and can be uploaded directly to GitHub Pages.

## Interactive Path-Planning Explorer

The headline interactive (`#explorer`) is a from-scratch Three.js viewer driven by
**real, ROS-generated SE(2) NavMesh data** on **textured HM3D scenes**:

- **Textured environment** — the original HM3D `.glb`, decimated + meshopt-compressed
  and baked into the navmesh coordinate frame (`static/scenes/<dir>/scene.glb`).
- **Yaw-dependent traversability field** — one cell per walkable surface patch, each
  carrying a bitmask of feasible headings (`field.bin`), colored **safe** (fits at
  every heading) vs **restricted** (fits at only some). This makes the paper's core
  claim tangible.
- **Live in-browser planning** — click a start and a goal and a yaw-aware path is
  planned by a browser-side polygon ASA pipeline over `polyfield.bin`: exact
  yaw-layer start/goal snapping, first-stage polygon/yaw A\*, Detour-style
  string pulling with all portal crossings, and a second crossing-constrained
  A\*. Directional cost makes lateral motion more expensive than forward motion,
  so the route prefers to face the way it travels.
- **Scene selector** across several HM3D scenes; each scene opens with its
  configured start/goal query and computes the route live in the browser.

Scenes are listed in `static/scenes/index.json`; each `static/scenes/<dir>/` holds
`scene.glb`, `field.bin`, `polyfield.bin`, `polyfield.json`, and `scene.json`
(agent, yaw layers, bounds, and start/goal).

> **Full write-up:** [`docs/explorer-rebuild.md`](docs/explorer-rebuild.md) — the
> rebuild rationale, architecture/data-flow, coordinate frames, the planner, how to
> add a scene, and environment gotchas. Read that first to extend the explorer.

## Figures

Every figure of the page is interactive; there are no static result images. One module per figure in `static/js/`:

| Module | Figure | Data |
|---|---|---|
| `realworld.js` | real robot runs: recording and map in step | `realworld-data.js`, `static/videos/`, `static/images/real/` |
| `pipeline.js` | the steps from geometry to path | computed in the browser |
| `method.js` | footprint mask, heading layers, planner stages | computed in the browser (`mask.js`, `iso.js`) |
| `replay.js` | local updates during a recorded walk | `static/replay/` |
| `coverage.js` | SE(2) and classical NavMesh on six scans, with a divider or on top of each other | `static/regions/`, `results-data.js` |
| `tasks.js` | planner race, success and SPC curves | `static/data/tasks.json`, `static/regions/` |
| `results.js` | refinement, random tasks, update time | `results-data.js` |

`palette.js` holds the colours of all figures, the same as in the paper; change them there. `stage3d.js` (3D view),
`ui.js` (tooltip, buttons, tables) and `pack.js` (binary files) are shared. The binary files
are built by `tools/make_regions.py`, `make_walk.py`, `make_surface.py` and `make_tasks.py`; each starts with its usage.
Open the page with `?debug` to set the time of the replay, the race and the pipeline from the console
(`__replay`, `__race`, `__pipe`).

The clips in `static/videos/` have no sound and no recording data. The picture follows the robot; everything away from
it is blurred and labels are covered. Never add an original recording. `garden.mp4` and `tables.mp4` hold two views side by side, so both stay in
step; the `.webp` next to each clip is its first frame. The robot's place on a map comes from the `track` table of
each run in `realworld.js`: seconds in the recording and share of the route.

## Regenerating scene assets

Two independent pipelines feed each scene. Both are scripted in `tools/`.

### 1. Textured mesh (no ROS)

```bash
tools/make_scene_glb.sh <hm3d_source.glb> static/scenes/<dir>/scene.glb [simplify=0.3] [tex=512] [quality=80]
```

Pipeline: **Blender** (`blender_export_scene.py`) imports the HM3D glb, rotates it
into the navmesh frame (`(x,y,z) -> (-x,-z,-y)`, derived by matching the workspace OBJ
bounds — see `blender_probe_bounds.py`), exports Z-up → **PIL** (`glb_shrink_textures.py`)
downscales the embedded textures → **gltfpack** (`tools/bin/gltfpack`) simplifies and
meshopt-compresses. Result is a few MB, in the navmesh frame, loaded in three.js with
`GLTFLoader` + `MeshoptDecoder`.

`tools/bin/gltfpack` is built from [zeux/meshoptimizer](https://github.com/zeux/meshoptimizer)
(`cmake -DMESHOPT_BUILD_GLTFPACK=ON`); rebuild it for your platform if needed.

`DATA=<hm3d glb folder> MESH_DIR=<obj folder> tools/make_all_glbs.sh` runs this for every
scene in its table.

### 2. SE(2) traversability field (ROS)

```bash
# one scene
roslaunch tools/web_export_field.launch \
  mesh_file:=$WS/src/mesh/<id>.obj \
  recast_cfg:=.../config/<id>.yaml \
  startgoal:=.../config/<id>_start_goal_hard.yaml
python3 tools/export_field.py --scene-dir static/scenes/<dir>
```

The launch builds the SE(2) NavMesh with `store_span_data` + `display_span_area`
enabled; `export_field.py` subscribes to the latched span-area markers (per-cell yaw
bitmask) and the planner mission (continuous-yaw ASA path) and writes `field.bin` +
`scene.json`. `WS=<catkin workspace> tools/export_all_fields.sh` runs this for every scene sequentially.

### Verify & preview

```bash
python3 tools/verify_scenes.py            # QA all scenes: alignment + a planned path
tools/validate_explorer_paths.sh          # headless-Chrome ASA planner sweep
tools/screenshot_scene.sh 00473 out.png   # headless-Chrome render of one scene
python3 -m http.server 8020               # then /tools/preview_harness.html?scene=00473
```

## The rest of the page

Plain HTML, one stylesheet and ES modules, no build step. Three.js (+ addons) loads
from the import map in `index.html`, the fonts from Google Fonts.

| File | What it does |
| --- | --- |
| `static/css/site.css` | all styles |
| `static/brand/` | logo files |
| `static/js/hero.js`, `logo-scene.js` | the logo as a live 3D scene; falls back to the SVG without WebGL or with reduced motion |
| `static/js/robot.js` | the quadruped used by the hero and the explorer |
| `static/js/steps.js` | footsteps: every foot stays fixed on the ground until it steps; used by the hero, the explorer and the drawing board |
| `static/js/playground.js`, `se2grid.js` | "Draw a map": a 2D SE(2) grid, its tile rebuild and a small A\* / straighten / refine planner |
| `static/js/results.js`, `results-data.js` | the charts, with the numbers from the paper |
| `static/js/main.js` | navigation state and menu |

Logo, hero and buttons use the logo's colours. The figures use the paper's, and its rule: voxels are green (every
heading fits) or orange (some fit), the mesh made from them is always blue, and a freshly rebuilt part of it is green.
Paths are yellow, the robot is coral.

## Keep it anonymous

No names, affiliations, home-folder paths or personal git identity in anything that is
committed. Check text, file metadata (PDF, images) and commit author before pushing.

## Videos

This copy has no YouTube video. All clips are in `static/videos/`.

## Local preview

```bash
python3 -m http.server 8020
# open http://127.0.0.1:8020/
```
