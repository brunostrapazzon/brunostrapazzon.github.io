import { reduced } from "../motion";
// A project page as a scene: the endless board fills the screen behind the page, starting close on
// this project's district. As the page scrolls, the camera circles the district and rises, so the
// rest of the board opens up around it; the text scrolls over in glass panels. Like the home page, it follows
// the page's theme, live.
import {
  ACESFilmicToneMapping, Color, DirectionalLight, FogExp2, HemisphereLight, MathUtils, PCFShadowMap,
  PerspectiveCamera, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { loadModels } from "./models";
import { BOARD_Y, buildBoard, type District } from "./board";
import { watchQuality } from "./quality";
import { buildSky } from "./sky";
import { EXPOSURE, onTheme, sceneColors } from "./theme";

/** hands the main thread back to the browser between the heavy steps of building the scene */
const pause = () => new Promise<void>((r) => setTimeout(r, 0));

export async function start(root: HTMLElement) {
  // the board's modelled parts, fetched while the scene is set up
  const models = loadModels("/xp/board-models.glb");
  models.catch(() => {});  // (a failure is thrown where it is awaited)
  const reduce = reduced();
  const small = matchMedia("(max-width: 719px)").matches;
  const canvas = root.querySelector<HTMLCanvasElement>("canvas")!;
  const renderer = new WebGLRenderer({ canvas, antialias: !small, powerPreference: "high-performance" });
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); root.classList.remove("live"); });
  let wakeUntil = 0; // reduced motion: the still view draws only until this time
  canvas.addEventListener("webglcontextrestored", () => { root.classList.add("live"); wakeUntil = performance.now() + 1000; });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;
  renderer.shadowMap.enabled = !small;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const bg = new Color();
  scene.background = bg;
  scene.fog = new FogExp2(new Color(), 0.024);
  const sky = buildSky();
  scene.add(sky.mesh);
  const camera = new PerspectiveCamera(36, 1, 0.3, 420);
  const hemi = new HemisphereLight(0x9fb4ff, 0x0a0c14, 1.1);
  scene.add(hemi);
  const sun = new DirectionalLight(0xffffff, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 90 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  const districts: District[] = JSON.parse(root.dataset.districts!);
  const d = districts.find((x) => x.slug === root.dataset.slug) ?? districts[0];
  await pause();
  const board = buildBoard(districts, JSON.parse(root.dataset.marks!), await models, { lite: small });
  board.setFog(0.024);
  scene.add(board.group);
  sun.target.position.set(d.x, BOARD_Y, d.z);
  sun.position.set(d.x + 12, BOARD_Y + 29, d.z + 10);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.8, 0.55, 0.32);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // weaker GPUs: as on the home page, the resolution drops first, then the glow goes
  const quality = watchQuality(1.5, (level) => {
    if (level > 1) { bloom.enabled = false; return; }
    const ratio = Math.min(1, renderer.getPixelRatio());
    renderer.setPixelRatio(ratio); composer.setPixelRatio(ratio);
    resize();
  });

  // the theme: as on the home page (see experience.ts)
  function setTheme(l: boolean) {
    const c = sceneColors(l);
    bg.copy(c.bg);
    (scene.fog as FogExp2).color.copy(c.horizon);
    board.setFogColor(c.horizon);
    sky.setTheme(l);
    board.setTheme(l);
    hemi.color.set(l ? 0xf2f5ff : 0x9fb4ff);
    hemi.groundColor.set(l ? 0x8c95ab : 0x0a0c14);
    hemi.intensity = l ? 1.5 : 1.1;
    bloom.enabled = !l && quality.level < 2;
    skip = true; // the next frame draws, even when reading
    wakeUntil = performance.now() + 1000;
  }

  const look = new Vector2(), lookTo = new Vector2();
  if (!reduce) addEventListener("pointermove", (e) => { if (Number.isFinite(e.clientX)) lookTo.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); }, { passive: true });
  let target = 0, prog = 0, lastScroll = performance.now();
  const readScroll = () => { target = MathUtils.clamp(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight), 0, 1); lastScroll = performance.now(); };
  addEventListener("scroll", readScroll, { passive: true });
  readScroll();
  prog = target;

  let offX = 0, offY = 0, skip = false;
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(small ? w / 2 : w, small ? h / 2 : h);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 52 : 36;
    camera.updateProjectionMatrix();
    // the project's object sits right of the title on wide screens, above it on tall ones
    offX = w / h > 1.1 ? -0.16 * w : 0;
    offY = w / h < 1.1 ? 0.16 * h : 0.06 * h;
  }
  addEventListener("resize", resize);
  resize();

  const pos = new Vector3(), aim = new Vector3();
  let last = performance.now();
  setTheme(onTheme(setTheme));
  const t0 = last;
  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    // reduced motion: the view is still, so it draws only for a moment after a resize
    if (document.hidden || (reduce && now > wakeUntil)) { last = now; return; }
    // reading, not scrolling: half the frame rate is plenty (a frame drawn after a skipped one spans two, so it is
    // left out of the quality check, as on the home page)
    let sampled = false;
    if (now - lastScroll > 1500 && Math.abs(target - prog) < 0.001) {
      skip = !skip;
      if (skip && !quality.sample(dt, (now - t0) / 1000)) return;
      skip = false; sampled = true;
    } else if (skip) { skip = false; sampled = true; }
    last = now;
    if (!sampled) quality.sample(dt, (now - t0) / 1000);
    const t = reduce ? 0 : (now - t0) / 1000;
    prog += (target - prog) * (reduce ? 1 : 1 - Math.exp(-dt * 4));
    look.lerp(lookTo, 1 - Math.exp(-dt * 3));
    const p = reduce ? 0 : prog;
    // circle the district and rise: about a quarter turn and a climb over the length of the page
    const a = -0.3 + Math.sin(t * 0.12) * 0.06 + p * 1.7 + look.x * 0.12;
    const dist = 10 + p * 16, height = 6.2 + p * 18;
    pos.set(d.x + Math.sin(a) * dist, BOARD_Y + height - look.y * 0.6, d.z + Math.cos(a) * dist);
    aim.set(d.x, BOARD_Y + 2.2 - p * 2, d.z);
    camera.position.copy(pos);
    camera.lookAt(aim);
    const k = 1 - MathUtils.smoothstep(p, 0.0, 0.25);
    camera.setViewOffset(innerWidth, innerHeight, offX * k, offY * k, innerWidth, innerHeight);
    sky.mesh.position.copy(camera.position);
    board.tick(reduce ? 0 : dt, t);
    composer.render();
  }
  await pause();
  // compile the shaders off the main thread where the browser can, so the first frame does not stall
  try { await renderer.compileAsync(scene, camera); } catch { /* the first frame compiles them instead */ }
  // then draw once without and once with the glow, each in its own task, before the first visible frame
  renderer.render(scene, camera);
  await pause();
  composer.render();
  await pause();
  wakeUntil = performance.now() + 3000;
  if (reduce) addEventListener("resize", () => { wakeUntil = performance.now() + 1000; });
  requestAnimationFrame(frame);
  root.classList.add("live");
}
