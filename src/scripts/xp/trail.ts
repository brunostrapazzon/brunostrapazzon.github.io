// Where the mouse has just passed over the screen. The points of the face and the name react to it: those it
// passes near light up, grow a little and turn gently around it, then settle as the trail fades. The trail
// is a handful of recent pointer positions, each with a strength that grows with how fast the mouse moved
// and fades over about a second; the shaders read them all.
import { MathUtils, Vector3, type PerspectiveCamera } from "three";

const N = 6;

/** shared by every material that reacts to the mouse: x, y on screen (-1..1) and a strength per point */
export const TRAIL = {
  uTrail: { value: Array.from({ length: N }, () => new Vector3(9, 9, 0)) },
  uAspect: { value: 1 },
  uTanHalf: { value: 0.35 },
  /** how large the face is on screen, against the opening's: the trail is as much smaller, or it would bend it all */
  uReach: { value: 1 },
};

/** stir(mv, strength): how far the trail turns a point around it (view space, xy) and how lit it is (z) */
export const stirGlsl = /* glsl */ `
uniform vec3 uTrail[${N}];
uniform float uAspect, uTanHalf, uReach;
vec3 stir(vec4 mv, float strength) {
  if (strength <= 0.0) return vec3(0.0);
  vec4 cp = projectionMatrix * mv;
  vec2 at = cp.xy / cp.w;
  vec2 push = vec2(0.0);
  float lit = 0.0;
  for (int k = 0; k < ${N}; k++) {
    vec2 d = (at - uTrail[k].xy) * vec2(uAspect, 1.0);
    float f = uTrail[k].z * exp(-dot(d, d) / (0.016 * uReach * uReach));
    // around the mouse, not away from it: the points shift along a circle, so no gap opens
    push += normalize(vec2(-d.y, d.x) + 1e-5) * f;
    lit += f;
  }
  push *= strength;
  return vec3(push * 0.022 * uReach * -mv.z * uTanHalf, min(lit, 1.0) * strength);
}`;

let following = false;
/** start listening to the mouse (touch has no hover, so only a mouse leaves a trail) */
export function followPointer() {
  if (following) return;
  following = true;
  let k = 0, lx = -1e9, ly = -1e9;
  addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const moved = Math.hypot(e.clientX - lx, e.clientY - ly);
    if (moved < 14) return;
    // a new point every little way along the path; quicker moves leave stronger ones
    const fresh = lx < -1e8;
    lx = e.clientX; ly = e.clientY;
    if (fresh) return;
    TRAIL.uTrail.value[k].set((lx / innerWidth) * 2 - 1, -(ly / innerHeight) * 2 + 1, 0.3 + 0.7 * Math.min(1, moved / 70));
    k = (k + 1) % N;
  }, { passive: true });
}

/** each frame: the trail fades, and the shaders get the camera's shape */
export function fadeTrail(dt: number, camera: PerspectiveCamera) {
  const keep = Math.exp(-dt * 2.2);
  for (const p of TRAIL.uTrail.value) p.z *= keep;
  TRAIL.uAspect.value = camera.aspect;
  TRAIL.uTanHalf.value = Math.tan(MathUtils.degToRad(camera.fov / 2));
}
