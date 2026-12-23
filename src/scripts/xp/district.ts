import { reduced } from "../motion";
// A project page as a scene: the endless board fills the screen behind the page, starting close on
// this project's district. As the page scrolls, the camera circles the district and rises, so the
// rest of the board opens up around it; the text scrolls over in glass panels. Like the home page, it follows
// the page's theme, live.
import { MathUtils, Vector2, Vector3 } from "three";
import { loadModels } from "./models";
import { BOARD_Y, buildBoard, type District } from "./board";
import { watchQuality } from "./quality";
import { onTheme } from "./theme";
import { buildView, pause } from "./view";

export async function start(root: HTMLElement) {
  // the board's modelled parts, fetched while the scene is set up
  const models = loadModels("/xp/board-models.glb");
  models.catch(() => {});  // (a failure is thrown where it is awaited)
  const reduce = reduced();
  const small = matchMedia("(max-width: 719px)").matches;
  const canvas = root.querySelector<HTMLCanvasElement>("canvas")!;
  const FOG = 0.024;
  const view = buildView(canvas, { small, fov: 36, glow: 0.28 });
  const { scene, camera, sky, sun, fog, haze } = view;
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); root.classList.remove("live"); });
  let wakeUntil = 0; // reduced motion: the still view draws only until this time
  canvas.addEventListener("webglcontextrestored", () => { root.classList.add("live"); wakeUntil = performance.now() + 1000; });

  const districts: District[] = JSON.parse(root.dataset.districts!);
  const d = districts.find((x) => x.slug === root.dataset.slug) ?? districts[0];
  await pause();
  const board = buildBoard(districts, JSON.parse(root.dataset.marks!), await models, { lite: small, quiet: d.slug });
  scene.add(board.group);
  sun.target.position.set(d.x, BOARD_Y, d.z);
  sun.position.set(d.x + 12, BOARD_Y + 29, d.z + 10);

  // weaker GPUs: as on the home page, the resolution drops first, then the glow goes
  const quality = watchQuality(1.5, (level) => {
    view.stepDown(level);
    if (level < 2) resize();
  });

  function setTheme(l: boolean) {
    view.setTheme(l);
    fog.color.copy(haze);
    // (thinner by day, as in the opening: a pale haze hides more than a dark one)
    fog.density = l ? FOG * 0.45 : FOG;
    board.setFog(fog.density);
    board.setFogColor(haze);
    board.setTheme(l);
    // (the other projects stay in the background of this one's page)
    for (const o of districts) board.light(o.slug, o === d ? 1 : 0.3);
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

  let offX = 0, offY = 0, far = 1, skip = false;
  function resize() {
    const w = innerWidth, h = innerHeight;
    view.setSize(w, h);
    camera.fov = w / h < 0.8 ? 52 : 36;
    camera.updateProjectionMatrix();
    // the project's object sits right of the title on wide screens, above it on tall ones (clear of the way back)
    offX = w / h > 1.1 ? -0.23 * w : w / h < 0.8 ? -0.125 * w : 0;
    // (and smaller there, so it fits over the title)
    offY = w / h < 0.8 ? 0.245 * h : w / h < 1.1 ? 0.2 * h : 0.06 * h;
    far = w / h < 0.8 ? 1.5 : 1;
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
    // (starting on the avenue's side, where the project's object looks)
    const a = (d.x < 0 ? -1 : 1) * (-0.3 + p * 1.7) + Math.sin(t * 0.12) * 0.06 + look.x * 0.12;
    const dist = 11.5 * far + p * 14.5, height = 6.8 * far + p * 17.4;
    pos.set(d.x + Math.sin(a) * dist, BOARD_Y + height - look.y * 0.6, d.z + Math.cos(a) * dist);
    aim.set(d.x, BOARD_Y + 2.2 - p * 2, d.z);
    camera.position.copy(pos);
    camera.lookAt(aim);
    const k = 1 - MathUtils.smoothstep(p, 0.0, 0.25);
    camera.setViewOffset(innerWidth, innerHeight, offX * k, offY * k, innerWidth, innerHeight);
    sky.mesh.position.copy(camera.position);
    board.tick(reduce ? 0 : dt, t);
    view.render();
  }
  await pause();
  await view.warmUp();
  wakeUntil = performance.now() + 3000;
  if (reduce) addEventListener("resize", () => { wakeUntil = performance.now() + 1000; });
  requestAnimationFrame(frame);
  root.classList.add("live");
}
