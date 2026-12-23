// What the two 3D pages (the home page and a project's) share: the renderer, the light, the sky and the glow, how
// they follow the theme and the screen's size, and how the first frame gets ready without stalling the page.
import {
  ACESFilmicToneMapping, Color, DirectionalLight, FogExp2, HalfFloatType, HemisphereLight, PCFShadowMap, PerspectiveCamera, Scene,
  SRGBColorSpace, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { buildSky } from "./sky";
import { EXPOSURE, sceneColors } from "./theme";

/** hands the main thread back to the browser between the heavy steps of building the scene */
export const pause = () => new Promise<void>((r) => setTimeout(r, 0));

/** frames between two drawings of the shadow map: the city stands still, only the projects' objects turn */
const SHADOW_EVERY = 3;

/** how many samples a pixel (up to 4) this GPU smooths the off-screen picture with: for its half-float format the
 *  number is optional, and asking for more than it has leaves the screen black */
function samples(renderer: WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (!gl.getExtension("EXT_color_buffer_float")) return 0;
  const has: Int32Array | null = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
  return Math.min(4, has?.[0] ?? 0);
}

export function buildView(canvas: HTMLCanvasElement, o: { small: boolean; fov: number; glow: number }) {
  const { small } = o;
  // (no antialiasing on the canvas itself: the scene is drawn off screen first, and smoothed there)
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;
  renderer.shadowMap.enabled = !small;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  // the background and the haze at the horizon are set by the theme (see setTheme)
  const bg = new Color(), haze = new Color(), fog = new FogExp2(0, 0.02);
  const scene = new Scene();
  scene.background = bg;
  scene.fog = fog;
  const sky = buildSky();
  scene.add(sky.mesh);
  const camera = new PerspectiveCamera(o.fov, 1, 0.3, 420);
  const hemi = new HemisphereLight(0x9fb4ff, 0x0a0c14, 1.5);
  scene.add(hemi);
  const sun = new DirectionalLight(0xffffff, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 90 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  // the edges are smoothed (4 samples a pixel) on a plain screen, and on phones, where the board's fine lines are
  // thinner than a pixel; a dense large one does not need it
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: small || renderer.getPixelRatio() < 1.5 ? samples(renderer) : 0 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new Vector2(1, 1), o.glow, 0.55, 0.32);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let level = 0, light = false, frame = 0;
  // where the light looked when the shadows were last drawn: after a jump they are drawn again at once
  const lit = new Vector3(Infinity);
  // (a lost context takes the shadow map with it; registered after the renderer's own listener, so it runs after)
  canvas.addEventListener("webglcontextrestored", () => { frame = 0; renderer.shadowMap.needsUpdate = true; });
  return {
    renderer, scene, camera, sky, sun, fog, bg, haze, composer, bloom,
    /** the canvas at w × h on the page (the phones' glow at half the resolution: it is soft anyway) */
    setSize(w: number, h: number) {
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      const pr = renderer.getPixelRatio();
      if (small) bloom.setSize((w * pr) / 2, (h * pr) / 2);
      camera.aspect = w / h;
    },
    /** one step down for a weaker GPU: first the resolution and the smoothing, then the glow. Says by how much the
     *  resolution changed; the caller sets the size again when it did */
    stepDown(to: number) {
      level = to;
      if (to > 1) { bloom.enabled = false; return 1; }
      const was = renderer.getPixelRatio(), now = Math.min(1, was);
      for (const t of [composer.renderTarget1, composer.renderTarget2]) { t.samples = 0; t.dispose(); }
      renderer.setPixelRatio(now); composer.setPixelRatio(now);
      return now / was;
    },
    /** daylight: a white sky over a pale ground; no glow (it would wash the pale board out) */
    setTheme(on: boolean) {
      light = on;
      const c = sceneColors(on);
      bg.copy(c.bg); haze.copy(c.horizon);
      sky.setTheme(on);
      hemi.color.set(on ? 0xf2f5ff : 0x9fb4ff);
      hemi.groundColor.set(on ? 0x8c95ab : 0x0a0c14);
      hemi.intensity = 1.5;
      bloom.enabled = !light && level < 2;
    },
    /** draws a frame; the shadows are drawn again only now and then, and not at all while they do not show */
    render(shadows = true) {
      if (!shadows) frame = 0;
      else if (frame++ % SHADOW_EVERY === 0 || lit.distanceToSquared(sun.target.position) > 4) {
        renderer.shadowMap.needsUpdate = true;
        lit.copy(sun.target.position);
      }
      composer.render();
    },
    /** before the first visible frame: the shaders compile off the main thread where the browser can, then the scene
     *  is drawn once, so nothing is left to stall it */
    async warmUp() {
      // (compiled for the target the scene is drawn into: for the screen they would be other shaders, and these
      // would compile again, all at once, in the first frame)
      try {
        renderer.setRenderTarget(composer.readBuffer);
        const ready = renderer.compileAsync(scene, camera);
        renderer.setRenderTarget(null);
        await ready;
      } catch { renderer.setRenderTarget(null); /* the first frame compiles them instead */ }
      frame = 0;
      renderer.shadowMap.needsUpdate = true;
      renderer.setRenderTarget(composer.readBuffer);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      await pause();
      composer.render();
      await pause();
    },
  };
}
