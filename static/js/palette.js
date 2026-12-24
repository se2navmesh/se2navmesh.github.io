/* Colours of the figures, the same as in the paper. One colour, one meaning.
 * The logo, the hero drawing and the buttons keep the colours of the logo (site.css). */
export const SAFE = "#74c476", SOME = "#fec44f";                 // voxels: every heading fits, some headings fit. The mesh made from them is blue
export const REGION = "#c6dbef", REGION_B = "#fdd0a2", ACTIVE = "#9cc4de", FADED = "#e1e9f0", OUTLINE = "#1d4e6b";  // drawn regions
export const MESH = "#93bdd5", REBUILT = "#5fa03c";              // the mesh in 3D, and the part just rebuilt
export const START = "#00a040", GOAL = "#d62222", PATH = "#ffe500", EDGE = "#1a1a1a", PULL = "#08519c", VERTEX = "#ffd35c";

export const BLUE = { pale: "#9ecae1", mid: "#3182bd", dark: "#08519c" }, GREEN = { pale: "#bfe0a8", mid: "#5fa03c", dark: "#2f6416" };
export const TEAL = { pale: "#a5d8d0", mid: "#1f9486", dark: "#0b5f55" }, GOLD = { pale: "#f6dc9a", mid: "#b57a00", dark: "#8a5c00" }, ROSE = { pale: "#f3bccb", mid: "#cf5a7e", dark: "#8e2c4c" };

export const AREA = { ours: TEAL, classic: GOLD };               // SE(2) NavMesh, classical NavMesh
export const UPDATE = { global: BLUE, local: GREEN };
export const STAGE = [{ mid: "#9ecae1", dark: "#4d4d4d" }, ROSE, BLUE];  // first A*, straightened, refined
export const STAGE_PATH = ["#9ecae1", ROSE.mid, PATH];           // the same stages drawn on a map, where a path is yellow

/* One hue per algorithm. The variant on the SE(2) NavMesh is the pale one, except that ASA is dark and A* pale. */
export const PLANNER = {
  "A*": { color: "#9ecae1", dash: "6 3" }, "ASA": { color: "#3182bd" },
  "RRT-SE2NM": { color: "#fdd0a2" }, "RRT": { color: "#fd8d3c" },
  "RRT*-SE2NM": { color: "#a1d99b", mark: "star" }, "RRT*": { color: "#31a354", dash: "6 3", mark: "star", hollow: true },
  "PRM-SE2NM": { color: "#bcbddc", mark: "square" }, "PRM": { color: "#756bb1", dash: "6 3", mark: "square", hollow: true },
};
