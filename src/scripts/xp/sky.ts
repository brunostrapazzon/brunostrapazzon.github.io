// A dome around the scene: near-black overhead, a faint blue glow at the horizon where the endless
// board dissolves into the fog. The fog uses the same horizon colour, so the ground has no visible end.
import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry } from "three";

export const HORIZON = new Color("#0a1030");

export function buildSky() {
  const uniforms = { uTop: { value: new Color("#05070d") }, uHorizon: { value: HORIZON.clone() }, uGlow: { value: 1 } };
  const mat = new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms,
    vertexShader: /* glsl */ `varying vec3 vDir; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vDir = normalize(w.xyz - cameraPosition); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `uniform vec3 uTop, uHorizon; uniform float uGlow; varying vec3 vDir;
      void main() { float h = clamp(vDir.y, -1.0, 1.0); vec3 c = mix(uHorizon, uTop, smoothstep(-0.02, 0.32, h)); gl_FragColor = vec4(mix(uTop, c, uGlow), 1.0); }`,
  });
  const mesh = new Mesh(new SphereGeometry(400, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return { mesh, uniforms };
}
