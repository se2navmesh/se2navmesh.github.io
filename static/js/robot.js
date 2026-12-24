/* Low-poly quadruped from the SE(2) NavMesh logo, shared by the hero scene and
 * the 3D explorer. Frame: x forward, y left, z up, origin on the ground. */
import * as THREE from "three";
import { planFeet, freeFeet } from "./steps.js";

/* Flat three-tone shading by world-space normal: one colour for faces that look
 * up, one for faces along world x, one for faces along world y. */
export function isoMaterial(top, sideX, sideY, extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(top) },
      uX: { value: new THREE.Color(sideX) },
      uY: { value: new THREE.Color(sideY) },
      uFade: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      void main() {
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uX, uY; uniform float uFade;
      varying vec3 vN;
      void main() {
        vec3 n = normalize(vN); vec3 w = n * n;
        vec3 c = (n.z > 0.0 ? uTop : uX) * w.z + uX * w.x + uY * w.y;
        gl_FragColor = vec4(c, uFade);
        #include <colorspace_fragment>
      }`,
    ...extra,
  });
}

function roundedRect(l, w, r) {
  const s = new THREE.Shape(), x = l / 2, y = w / 2;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0);
  s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2);
  s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5);
  return s;
}

/* length, width, height in metres; outline = white sticker edge (hero only); paint = body colours (top, end, side). */
export function createQuadruped({ length = 0.93, width = 0.53, height = 0.89, outline = 0, paint = ["#ff7a5c", "#c8402a", "#e45d43"] } = {}) {
  const root = new THREE.Group();
  const coral = isoMaterial(...paint);
  const navy = isoMaterial("#1e2a5c", "#0a1138", "#33437f");
  const visor = new THREE.MeshBasicMaterial({ color: "#101a4a" });
  const eye = new THREE.MeshBasicMaterial({ color: "#cfe8ff" });
  const white = new THREE.MeshBasicMaterial({ color: "#ffffff", side: THREE.BackSide, depthWrite: false });

  const bodyH = height * 0.29, bodyZ = height - bodyH / 2;
  const legW = width * 0.19, legT = length * 0.115;
  const hipX = length * 0.34, hipY = width * 0.5 - legW * 0.62, hipZ = height - bodyH * 0.92;
  const link = hipZ * 0.565, foot = legT * 0.5;

  const addOutline = (mesh, size) => {
    if (!outline) return;
    const hull = new THREE.Mesh(mesh.geometry, white);
    hull.scale.set(1 + (2 * outline) / size[0], 1 + (2 * outline) / size[1], 1 + (2 * outline) / size[2]);
    hull.renderOrder = 10;
    mesh.add(hull);
  };

  const body = new THREE.Group();
  const bodyGeo = new THREE.ExtrudeGeometry(roundedRect(length, width, width * 0.17), {
    depth: bodyH, bevelEnabled: false, curveSegments: 8,
  });
  bodyGeo.translate(0, 0, -bodyH / 2);
  const trunk = new THREE.Mesh(bodyGeo, coral);
  trunk.renderOrder = 11;
  addOutline(trunk, [length, width, bodyH]);
  body.add(trunk);

  const face = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(width * 0.62, bodyH * 0.6, bodyH * 0.28), 8), visor);
  face.rotation.set(Math.PI / 2, Math.PI / 2, 0);
  face.position.set(length / 2 + 0.004 * length, 0, 0);
  face.renderOrder = 12;
  body.add(face);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.CircleGeometry(bodyH * 0.12, 16), eye);
    e.scale.set(0.8, 1.35, 1);
    e.rotation.copy(face.rotation);
    e.position.set(length / 2 + 0.009 * length, s * width * 0.15, 0);
    e.renderOrder = 13;
    body.add(e);
  }
  root.add(body);

  // upper link runs past the knee a little; the lower one ends in a round foot
  const upperGeo = new THREE.BoxGeometry(legT, legW, link + legT * 0.55);
  const lowerGeo = new THREE.BoxGeometry(legT, legW, link + legT * 0.275); lowerGeo.translate(0, 0, -legT * 0.1375);
  const jointGeo = new THREE.CylinderGeometry(legT / 2, legT / 2, legW, 14);
  const legs = [];
  const part = (geo, size) => { const m = new THREE.Mesh(geo, navy); m.renderOrder = 11; if (size) addOutline(m, size); root.add(m); return m; };
  // trot: diagonal legs step together
  for (const [sx, sy, phase] of [[1, 1, 0], [1, -1, 0.5], [-1, 1, 0.5], [-1, -1, 0]]) legs.push({
    sx, sy, phase, x: sx * hipX, y: sy * hipY,
    upper: part(upperGeo, [legT, legW, link + legT * 0.55]), lower: part(lowerGeo, [legT, legW, link + legT * 0.275]),
    knee: part(jointGeo), foot: part(jointGeo, [legT, legW, legT]),
    fx: 0, fy: 0, fz: 0, air: 0,
  });

  const H = new THREE.Vector3(), F = new THREE.Vector3(), U = new THREE.Vector3(), N = new THREE.Vector3(), K = new THREE.Vector3();
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4();
  const reach = link * 1.985;
  /* Bends the legs to the feet. Each leg carries its foot in the root frame:
   * fx, fy, fz (sole) and air (height above the ground). base: ground height
   * under the body; slope: dz/dx of the ground ahead. */
  function pose(base = 0, slope = 0) {
    const pitch = Math.atan(slope), cp = Math.cos(pitch), sp = Math.sin(pitch), bx = -sp * bodyZ * 0.18;
    const hip = (l, z) => H.set(l.x * cp - (hipZ - bodyZ) * sp + bx, l.y, z + l.x * sp + (hipZ - bodyZ) * cp);
    let z = base + bodyZ, drop = 0;
    for (const l of legs) {  // lower the body when a leg would not reach
      hip(l, z);
      const flat = (l.fx - H.x) ** 2 + (l.fy - H.y) ** 2;
      drop = Math.max(drop, H.z - (l.fz + foot + Math.sqrt(Math.max(0, reach * reach - flat))));
    }
    z -= drop;
    body.rotation.y = -pitch; body.position.set(bx, 0, z);
    for (const l of legs) {
      hip(l, z); F.set(l.fx, l.fy, l.fz + foot);
      U.subVectors(F, H); const d = Math.min(U.length(), link * 1.998); U.normalize();
      N.set(-cp, 0, -sp).addScaledVector(U, cp * U.x + sp * U.z).normalize();  // knees point backwards
      Y.crossVectors(U, N);
      K.copy(H).addScaledVector(U, d / 2).addScaledVector(N, Math.sqrt(link * link - d * d / 4));
      F.copy(H).addScaledVector(U, d);
      place(l.upper, H, K); place(l.lower, K, F);
      l.knee.position.copy(K); l.knee.quaternion.copy(l.lower.quaternion);
      l.foot.position.copy(F); l.foot.quaternion.copy(l.lower.quaternion);
    }
  }
  function place(m, a, b) {
    Z.subVectors(a, b).normalize(); X.crossVectors(Y, Z);
    m.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
    m.position.addVectors(a, b).multiplyScalar(0.5);
  }
  for (const l of legs) { l.fx = l.x; l.fy = l.y; }
  pose();
  return { root, pose, legs, size: { length, width, height } };
}

/* Walks the quadruped along a known path with fixed footholds, see steps.js.
 * Returns walk(g), which places the robot at gait distance g. */
export function planSteps(quad, { total, frame, ground }) {
  const { legs, size } = quad;
  const at = planFeet({ legs, length: size.length, lift: size.height * 0.12, total, frame, ground });
  return (g) => { const { body, feet } = at(g); placeRobot(quad, body, feet); };
}

/* Puts the body at f = { x, y, z, yaw, slope } and bends the legs to feet given in the world. */
export function placeRobot(quad, f, feet) {
  const { root, legs } = quad, c = Math.cos(f.yaw), s = Math.sin(f.yaw); let base = 0;
  root.position.set(f.x, f.y, f.z); root.rotation.set(0, 0, f.yaw);
  feet.forEach((p, i) => {
    const l = legs[i], dx = p.x - f.x, dy = p.y - f.y;
    l.fx = dx * c + dy * s; l.fy = dy * c - dx * s; l.fz = p.z - f.z + p.air; l.air = p.air;
    base += (p.z - f.z) / 4;
  });
  quad.pose(base, f.slope);
}

/* The same robot, steered live: reset(pose) stands it up, step(dt, pose) walks. */
export function liveSteps(quad, ground) {
  const feet = freeFeet({ legs: quad.legs, length: quad.size.length, lift: quad.size.height * 0.12, ground });
  return { reset: (f) => placeRobot(quad, f, feet.reset(f)), step: (dt, f) => placeRobot(quad, f, feet.step(dt, f)) };
}
