import { reduced } from "../motion";
// The home page as one continuous scene. The face hologram falls apart into points, and the motherboard
// forms where they land, from the centre out; the camera rises to see the whole board from above, then comes
// down into it, where the board reads as a city, and flies over the district of each project with a page.
// It keeps going, section by section: a high view of the whole board for the project list (pointing at a
// project there glides the camera to its district), three processors for "how I work", along a bus that
// lights up with the timeline, and to a core chip where the face comes back together for contact.
// Scroll drives everything; the camera follows Catmull-Rom curves through the stops.
import {
  ACESFilmicToneMapping, CatmullRomCurve3, Raycaster, Color, DirectionalLight, FogExp2, HemisphereLight, MathUtils, PCFShadowMap,
  PerspectiveCamera, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { loadModels } from "./models";
import { BOARD, BOARD_Y, ZONES, buildBoard, type District, type Landmarks } from "./board";
import { BUILD, BUILD_DONE } from "./build";
import { buildHologram } from "./hologram";
import { buildMorph, sampleFormation, type Formation } from "./morph";
import { buildIntro } from "./intro";
import { fadeTrail, followPointer } from "./trail";
import { buildSky, HORIZON } from "./sky";

interface Stop { y: number; pos: Vector3; look: Vector3 }
/** hands the main thread back to the browser between the heavy steps of building the scene */
const pause = () => new Promise<void>((r) => setTimeout(r, 0));

export async function start(root: HTMLElement) {
  // the board's modelled parts, fetched while the scene is set up
  const models = loadModels("/xp/board-models.glb");
  models.catch(() => {});  // (a failure is thrown where it is awaited)
  const reduce = reduced();
  const small = matchMedia("(max-width: 719px)").matches;
  const canvas = root.querySelector<HTMLCanvasElement>(".xp-gl")!;
  const renderer = new WebGLRenderer({ canvas, antialias: !small, powerPreference: "high-performance" });
  // if the browser drops the GPU mid-visit, fall back to the still picture instead of a black screen
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); document.documentElement.classList.add("gl-lost"); });
  // reduced motion: the scene draws only until this time (set when the loop starts and on every input)
  let wakeUntil = 0;
  canvas.addEventListener("webglcontextrestored", () => { document.documentElement.classList.remove("gl-lost"); wakeUntil = performance.now() + 3000; });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = !small;
  renderer.shadowMap.type = PCFShadowMap;

  const bg = new Color("#06080f");
  const scene = new Scene();
  scene.background = bg;
  scene.fog = new FogExp2(bg, 0.02);
  const sky = buildSky();
  scene.add(sky.mesh);
  const camera = new PerspectiveCamera(38, 1, 0.3, 420);

  scene.add(new HemisphereLight(0x9fb4ff, 0x0a0c14, 1.1));
  const sun = new DirectionalLight(0xffffff, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 90 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  const districts: District[] = JSON.parse(root.dataset.districts!);
  const marks: Landmarks = JSON.parse(root.dataset.marks!);
  await pause();
  const board = buildBoard(districts, marks, await models, { lite: small });
  scene.add(board.group);
  await pause();

  const B = BOARD_Y;
  const FACE = new Vector3(0, 0.22, 0);
  const CORE_FACE = new Vector3(ZONES.core[0], B + 6.6, ZONES.core[1]);
  const facePos = FACE.clone();
  const FACE_SCALE = 1.36;
  const holo = await buildHologram("/xp/face.bin", facePos, FACE_SCALE, (n) => board.sample(n), 1, "/xp/face-back.bin");
  scene.add(holo.points);
  // the points are drawn as a photograph too (each in its own tone), for the moments they are the face
  const FACE_GAIN = 0.7;
  holo.uniforms.uPhoto.value = 1;
  // (the opening's face is further away and smaller than the intro's, so its points are drawn a little brighter)
  holo.uniforms.uGain.value = FACE_GAIN * 1.4;
  // and the same points, falling and on the board, as bright together as the old, sparser face's were
  const LEVEL = Math.min(1, Math.sqrt(19000 / holo.front));
  holo.uniforms.uLevel.value = LEVEL;

  // ---------- the hologram's points become the page's information ----------
  // (the face's points only: the back of the head stays with the hologram, the information and the intro are
  // made of the photo's points as before)
  const boardPts = (holo.points.geometry.getAttribute("aBoard").array as Float32Array).subarray(0, holo.front * 3);
  const lumArr = (holo.points.geometry.getAttribute("aLum").array as Float32Array).subarray(0, holo.front);
  const faceModel = holo.model.subarray(0, holo.front * 3);
  const morph = reduce ? null : buildMorph(boardPts, lumArr, Math.min(devicePixelRatio, 2) * (small ? 0.6 : 1));
  if (morph) { morph.uniforms.uLevel.value = LEVEL; scene.add(morph.points); }
  // the intro: the face, large, and the name, made of points; the page opens from it at the first scroll
  const introName = root.querySelector<HTMLElement>(".xp-intro-name");
  let introSeq: ReturnType<typeof buildIntro> | null = null;
  if (morph && introName && document.documentElement.classList.contains("intro")) {
    const face = new Float32Array(faceModel.length);
    for (let i = 0; i < face.length; i += 3) {
      face[i] = FACE.x + faceModel[i] * FACE_SCALE; face[i + 1] = FACE.y + faceModel[i + 1] * FACE_SCALE; face[i + 2] = FACE.z + faceModel[i + 2] * FACE_SCALE;
    }
    introSeq = buildIntro({ model: faceModel, lum: lumArr, face, name: introName, nName: small ? 3000 : 6000, pr: Math.min(devicePixelRatio, 2) * (small ? 0.6 : 1), gain: FACE_GAIN });
    scene.add(introSeq.points);
  }
  // the hologram follows the pointer; after the intro, it starts to only gently
  let lookK = introSeq ? 0 : 1;
  // and its points react to where the mouse passes
  if (!reduce) followPointer();
  await pause();
  const onBoardFormation: Formation = { local: false, pts: boardPts };
  const order = ["projects", "principles", "path", "about"] as const;
  type Part = (typeof order)[number] | "board";
  let active: Part = "board";
  const shift = new Vector2();
  let morphAlpha = 1;

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.85, 0.55, 0.32);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---------- the opening's own keys, in its progress (0..1) ----------
  const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const xpKeys: { p: number; pos: Vector3; look: Vector3 }[] = [
    { p: 0.0, pos: V(0, 0.45, 7.6), look: V(0, 0.3, 0) },
    { p: 0.14, pos: V(0, 0.6, 7.0), look: V(0, 0.2, 0) },
    { p: 0.42, pos: V(0, 4, 19), look: V(0, B, 0) },
  ];
  // the whole motherboard from straight above (framed in resize), then down into the city
  const overview = [{ p: 0.5, pos: V(0, 0, 0), look: V(0, 0, 0) }, { p: 0.57, pos: V(0, 0, 0), look: V(0, 0, 0) }];
  xpKeys.push(...overview);
  let portrait = false;
  // the opening stops at the districts of the projects with a page
  const tour = districts.filter((d) => d.stop);
  const span = 0.9 - 0.62, n = tour.length;
  const panelKeys: number[] = [];
  tour.forEach((d, i) => {
    const p = n > 1 ? 0.62 + (span * i) / (n - 1) : 0.7;
    const side = d.x > 4 ? -1 : d.x < -4 ? 1 : 0.2;
    const pos = V(d.x + side * 4.5, B + 5.2, d.z + 8.8), look = V(d.x, B + 1.3, d.z);
    // two keys with the same view: the camera rests on each district for a moment
    xpKeys.push({ p: p - 0.025, pos, look }, { p: p + 0.025, pos: pos.clone(), look: look.clone() });
    panelKeys.push(p);
  });
  // a panel's window is ±0.07 of the opening; with stops closer than twice that, it shrinks to half the gap
  const panelFit = n > 1 ? Math.min(1, span / (n - 1) / 0.14) : 1;
  // the opening ends looking out over the board to the horizon, where it fades into the fog
  const horizon = { p: 1.0, pos: V(0, B + 7, 26), look: V(0, B + 1.2, -40) };
  xpKeys.push(horizon);

  // ---------- the stops after the opening, anchored to the sections ----------
  const story = (name: string) => document.querySelector<HTMLElement>(`[data-story="${name}"]`);
  const sections = { projects: story("projects"), principles: story("principles"), path: story("path"), about: story("about"), contact: story("contact") };
  // keyboard users reaching a section before its points arrive see it at once
  Object.values(sections).forEach((el) => el?.addEventListener("focusin", () => el.classList.add("formed")));
  let stops: Stop[] = [];
  let posCurve: CatmullRomCurve3, lookCurve: CatmullRomCurve3;
  let xpTop = 0, xpRange = 1, pathA = 0, pathB = 1, prinA = 0, prinB = 1, contactA = 0, contactB = 1;
  const top = (el: HTMLElement) => el.getBoundingClientRect().top + scrollY;
  function layout() {
    const ih = innerHeight;
    xpTop = top(root);
    xpRange = Math.max(1, root.offsetHeight - ih);
    const s: Stop[] = xpKeys.map((k) => ({ y: xpTop + k.p * xpRange, pos: k.pos, look: k.look }));
    const add = (y: number, pos: Vector3, look: Vector3) => s.push({ y, pos, look });
    const { projects, principles, path, about, contact } = sections;
    if (projects) {
      const t = top(projects), h = projects.offsetHeight;
      add(t - ih * 0.1, V(0, B + 30, 26), V(0, B, -4));
      add(t + h - ih * 0.7, V(-8, B + 24, 4), V(-2, B, -18));
    }
    if (principles) {
      const t = top(principles), h = principles.offsetHeight;
      prinA = t - ih * 0.4; prinB = t + h - ih * 0.5;
      add(prinA, V(0, B + 9, -12), V(0, B + 1.5, -30));
      add(prinB, V(4, B + 6.5, -17), V(0, B + 1.6, -30));
    }
    if (path) {
      const t = top(path), h = path.offsetHeight;
      pathA = t - ih * 0.35; pathB = t + h - ih * 0.55;
      add(pathA, V(-38, B + 5.5, -38), V(-29, B + 0.6, -50));
      add(pathB, V(38, B + 5.5, -38), V(29, B + 0.6, -50));
    }
    if (about) {
      const t = top(about);
      add(t - ih * 0.3, V(0, B + 18, -38), V(0, B, -62));
    }
    if (contact) {
      const t = top(contact);
      contactA = t - ih * 1.1; contactB = t - ih * 0.25;
      add(contactB, V(0, B + 7.4, -50.5), V(CORE_FACE.x, CORE_FACE.y - 0.2, CORE_FACE.z));
      add(Math.max(contactB + 1, document.documentElement.scrollHeight - ih), V(0, B + 7.6, -51), V(CORE_FACE.x, CORE_FACE.y - 0.2, CORE_FACE.z));
    }
    s.sort((a, b) => a.y - b.y);
    for (let i = 1; i < s.length; i++) if (s[i].y <= s[i - 1].y) s[i].y = s[i - 1].y + 1;
    stops = s;
    posCurve = new CatmullRomCurve3(s.map((x) => x.pos), false, "centripetal");
    lookCurve = new CatmullRomCurve3(s.map((x) => x.look), false, "centripetal");
  }

  const rebuildDim = (yy: number) => 0.6 * MathUtils.smoothstep(yy, contactA, contactB);

  // smootherstep blended with linear: eases into each stop without stopping dead between them
  const ease = (t: number) => MathUtils.lerp(t, t * t * t * (t * (t * 6 - 15) + 10), 0.7);
  const camPos = new Vector3(), camLook = new Vector3();
  function cameraAt(y: number) {
    let i = 0;
    while (i < stops.length - 2 && y > stops[i + 1].y) i++;
    const a = stops[i], b = stops[i + 1];
    let t = MathUtils.clamp((y - a.y) / (b.y - a.y), 0, 1);
    t = reduce ? (t < 0.5 ? 0 : 1) : ease(t);
    const u = (i + t) / (stops.length - 1);
    posCurve.getPoint(u, camPos);
    lookCurve.getPoint(u, camLook);
  }

  // ---------- overlay of the opening ----------
  const phases = [...root.querySelectorAll<HTMLElement>("[data-range]")].map((el) => {
    const [a, b] = el.dataset.range!.split(",").map(Number);
    return { el, a, b };
  });
  const panels = [...root.querySelectorAll<HTMLElement>("[data-district]")].map((el, i) => ({ el, key: panelKeys[i] }));
  // `stay`: see-through but still in the page (the hero during the intro keeps its h1 for screen readers;
  // site.ts makes its links inert meanwhile)
  const setVis = (el: HTMLElement, o: number, y: number, stay = false) => {
    el.style.opacity = String(o);
    el.style.transform = `translateY(${y}px)`;
    const hidden = o < 0.02 && !stay;
    if (el.inert !== hidden) el.inert = hidden;
    el.style.visibility = hidden ? "hidden" : "visible";
  };

  // ---------- pointing at a district, and the dive into a project ----------
  const ray = new Raycaster(), ndc = new Vector2();
  let pointer: { x: number; y: number } | null = null, hovered: string | null = null;
  // the scene is only pointed at where nothing else is: not through text panels, links or controls
  const blockers = "a, button, input, label, .xp-hero, .xp-panel, .xp-caption, .xp-end, section[data-story] > .wrap, .site-header, .dock, .win, .site-footer";
  addEventListener("pointermove", (e) => { pointer = e.pointerType === "mouse" && !(e.target as Element).closest?.(blockers) ? { x: e.clientX, y: e.clientY } : null; }, { passive: true });
  const hrefOf = Object.fromEntries(districts.map((d) => [d.slug, d.href ?? ""]));
  const openable = board.picks.filter((p) => p.href);
  let dive: { t0: number; from: Vector3; fromLook: Vector3; to: Vector3; toLook: Vector3 } | null = null;
  const veil = document.createElement("div");
  veil.className = "dive-veil";
  veil.setAttribute("aria-hidden", "true");
  document.body.append(veil);
  function diveTo(slug: string, href: string) {
    const d = districts.find((x) => x.slug === slug);
    if (!d || reduce || dive) { location.href = href; return; }
    dive = { t0: performance.now(), from: camera.position.clone(), fromLook: camLook.clone(), to: V(d.x + 2.4, B + 4.6, d.z + 6.4), toLook: V(d.x, B + 1.8, d.z) };
    veil.classList.add("on");
    setTimeout(() => { location.href = href; }, 950);
  }
  addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
    if (a) {
      const d = districts.find((x) => x.href && a.getAttribute("href") === x.href);
      if (d) { e.preventDefault(); diveTo(d.slug, a.href); }
      return;
    }
    if (hovered && pointer) { e.preventDefault(); diveTo(hovered, hrefOf[hovered]); }
  });
  // coming back with the browser's back button restores this page as it was left: lift the veil
  addEventListener("pageshow", () => { veil.classList.remove("on"); dive = null; });

  // ---------- pointing at a project in the list: the glass frosts over and the camera glides to its district ----------
  // a short wait before each move, so sweeping the pointer across the list does not drag the camera along
  let listSlug: string | null = null, listTimer = 0;
  const list = sections.projects?.querySelector<HTMLElement>(".rows");
  const aimAt = (slug: string | null, wait: number) => {
    clearTimeout(listTimer);
    listTimer = window.setTimeout(() => {
      listSlug = slug && sections.projects?.classList.contains("formed") ? slug : null;
      document.documentElement.classList.toggle("list-focus", !!listSlug);
    }, wait);
  };
  if (list && !reduce) {
    list.querySelectorAll<HTMLElement>(".row[data-slug]").forEach((row) => {
      row.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") aimAt(row.dataset.slug!, listSlug ? 110 : 180); });
      row.addEventListener("focusin", (e) => { if ((e.target as Element).matches(":focus-visible")) aimAt(row.dataset.slug!, 0); });
    });
    list.addEventListener("pointerleave", () => aimAt(null, 280));
    list.addEventListener("focusout", (e) => { if (!list.contains(e.relatedTarget as Node | null)) aimAt(null, 0); });
  }
  const bySlug = new Map(districts.map((d) => [d.slug, d]));
  // two smoothing steps in a row: the glide starts gently and settles gently
  let listW1 = 0, listW = 0;
  const listPos1 = new Vector3(), listPos = new Vector3(), listLook1 = new Vector3(), listLook = new Vector3();
  const listTo = new Vector3(), listToLook = new Vector3();

  // ---------- input ----------
  let targetY = scrollY, y = scrollY, lastScroll = performance.now();
  const look = new Vector2(), lookTo = new Vector2();
  addEventListener("scroll", () => { targetY = scrollY; lastScroll = performance.now(); }, { passive: true });
  if (!reduce) addEventListener("pointermove", (e) => { if (Number.isFinite(e.clientX)) lookTo.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); }, { passive: true });

  let offX = 0, offY = 0, listOffX = 0;
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(small ? w / 2 : w, small ? h / 2 : h);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 56 : 38;
    camera.updateProjectionMatrix();
    // shift the framing, not the camera: wide screens put the face right of centre, tall screens higher up
    offX = w / h > 1.1 ? -0.17 * w : 0;
    // a district pointed at in the list sits right of centre, behind the quieter end of the rows
    listOffX = w / h > 1.1 ? -0.2 * w : 0;
    offY = w / h < 0.8 ? 0.2 * h : w / h < 1.1 ? 0.12 * h : 0;
    // on tall screens the horizon view looks further down, so the city fills the screen instead of the sky
    horizon.look.set(0, w / h < 0.8 ? B - 3 : w / h < 1.1 ? B - 1 : B + 1.2, w / h < 0.8 ? -22 : -40);
    // frame the whole board from above; on a tall screen the view turns so the board's long side runs down it
    portrait = w / h < 0.8;
    const t = Math.tan(MathUtils.degToRad(camera.fov / 2)), a = w / h;
    const bw = BOARD.x1 - BOARD.x0, bd = BOARD.z1 - BOARD.z0, cx = (BOARD.x0 + BOARD.x1) / 2, cz = (BOARD.z0 + BOARD.z1) / 2;
    const [across, along] = portrait ? [bd, bw] : [bw, bd];
    const hgt = Math.max(across / (2 * t * a), along / (2 * t)) * (portrait ? 1.06 : 1.2);
    overview.forEach((o, i) => {
      const k = i === 0 ? 1 : 0.9;
      o.pos.set(cx + (portrait ? hgt * 0.1 * k : 0), B + hgt * k, cz + (portrait ? 0 : hgt * 0.1 * k));
      o.look.set(cx, B, cz);
    });
    layout();
    introSeq?.relayout();
  }
  addEventListener("resize", resize);
  // sections below the fold get their real height only as they render, so the stops are refreshed now and then
  setInterval(() => { if (!document.hidden) layout(); }, 1500);
  new ResizeObserver(() => layout()).observe(document.body);

  // weaker GPUs: measure a couple of seconds once the intro is done, then step quality down
  let frames = 0, spent = 0, level = 0;
  // says whether it stepped down, so a frame that was going to be skipped draws instead (a resize clears the canvas)
  function adapt(dt: number, time: number) {
    if (level > 1 || time < 3.2) return false;
    frames++; spent += dt;
    if (frames < 90) return false;
    const avg = spent / frames;
    frames = 0; spent = 0;
    if (avg < 1 / 45) return false;
    level++;
    if (level === 1) { renderer.setPixelRatio(1); composer.setPixelRatio(1); resize(); }
    else bloom.enabled = false;
    return true;
  }

  let last = performance.now(), skip = false, introBusy = false;
  // reduced motion: nothing moves by itself, so the scene draws only for a few seconds after the visitor does
  // something (the camera and the highlights still ease into place) and then stops using the GPU
  if (reduce) for (const ev of ["scroll", "pointermove", "pointerdown", "keydown", "focusin", "resize"]) addEventListener(ev, () => { wakeUntil = performance.now() + 3000; }, { passive: true });
  const heroEl = root.querySelector(".xp-hero"), hintEl = root.querySelector(".xp-hint");
  const t0 = last;
  const look2 = new Vector2();
  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    if (document.hidden || (reduce && now > wakeUntil)) { last = now; return; }
    // reading, not scrolling: half the frame rate is plenty and saves the battery
    const idle = now - lastScroll > 1500 && Math.abs(targetY - y) < 1;
    // the quality check samples each drawn frame once: a skipped frame's dt is how long the frame drawn before it
    // took, at any refresh rate; a frame drawn after a skipped one spans two and is left out, or a healthy GPU
    // would look slow and lose its resolution and bloom
    let sampled = false;
    if (idle && !introBusy) {
      skip = !skip;
      if (skip && !adapt(dt, (now - t0) / 1000)) return;
      skip = false; sampled = true;
    } else if (skip) { skip = false; sampled = true; }
    last = now;
    const time = (now - t0) / 1000;
    if (!sampled) adapt(dt, time);
    y += (targetY - y) * (reduce ? 1 : 1 - Math.exp(-dt * 5));
    look.lerp(lookTo, 1 - Math.exp(-dt * 3));

    const xp = MathUtils.clamp((y - xpTop) / xpRange, 0, 1);
    cameraAt(y);
    // the district of the project pointed at in the list: a low view from the south, a little to the side
    const ld = listSlug ? bySlug.get(listSlug) : undefined;
    const kl = 1 - Math.exp(-dt * 2.0);
    listW1 += ((ld ? 1 : 0) - listW1) * kl;
    listW += (listW1 - listW) * kl;
    if (ld) {
      listTo.set(ld.x + 3.5, B + 8.5, ld.z + 13.5); listToLook.set(ld.x, B + 1.4, ld.z);
      if (listW < 0.01) { listPos1.copy(listTo); listPos.copy(listTo); listLook1.copy(listToLook); listLook.copy(listToLook); }
    }
    listPos1.lerp(listTo, kl); listPos.lerp(listPos1, kl);
    listLook1.lerp(listToLook, kl); listLook.lerp(listLook1, kl);
    if (listW > 0.001) { camPos.lerp(listPos, listW); camLook.lerp(listLook, listW); }
    if (dive) {
      const k = MathUtils.smootherstep(Math.min(1, (now - dive.t0) / 900), 0, 1);
      camPos.lerpVectors(dive.from, dive.to, k);
      camLook.lerpVectors(dive.fromLook, dive.toLook, k);
    }
    camera.position.copy(camPos);
    const drift = MathUtils.smoothstep(xp, 0.3, 0.45);
    camera.position.x += look.x * 0.8 * drift;
    camera.position.y += -look.y * 0.4 * drift;
    const above = camera.position.y - B;
    // turned for tall screens while high above the board, upright again on the way down
    const turn = portrait ? MathUtils.smoothstep(above, 50, 140) : 0;
    camera.up.set(-turn, 1 - turn, 0).normalize();
    camera.lookAt(camLook);
    // the intro runs first; it says how far the opening around it has appeared
    const iv = introSeq ? introSeq.update(time, camera, look) : null;
    introBusy = !!iv?.busy;

    // the face: falls during the opening, comes back together over the core for contact
    const rebuild = MathUtils.smoothstep(y, contactA, contactB);
    const intro = reduce || introSeq ? 1 : MathUtils.clamp((time - 0.15) / 2.6, 0, 1);
    const fallOpen = MathUtils.clamp((xp - 0.13) / 0.4, 0, 1);
    const fall = rebuild > 0 ? 1 - rebuild : fallOpen;
    facePos.copy(rebuild > 0 ? CORE_FACE : FACE);
    const kh = 1 - MathUtils.smoothstep(xp, 0.06, 0.3);
    const ko = kh * (iv ? iv.offset : 1);
    camera.setViewOffset(innerWidth, innerHeight, offX * Math.max(ko, rebuild * 0.8) + listOffX * listW, offY * Math.max(ko, rebuild), innerWidth, innerHeight);
    lookK += ((iv ? iv.look : 1) - lookK) * (1 - Math.exp(-dt * 1.2));
    look2.set(look.x * (1 - fall) * lookK, look.y * (1 - fall) * lookK);
    holo.update({ time: reduce ? 0 : time, intro, fall, look: look2 });
    // the points react to the mouse's trail (see trail.ts)
    fadeTrail(dt, camera);
    holo.uniforms.uStir.value = reduce ? 0 : 1;
    // the board forms where the points have landed, a little ahead of them; its last edge fills in as the camera
    // rises over it. Shadows come in once it stands.
    if (!reduce) {
      const reach = holo.reach(fallOpen), w = BUILD.uBuildW.value;
      const front = reach < 0 ? -w : reach + w * 0.55;
      BUILD.uBuildR.value = fallOpen >= 1 ? BUILD_DONE : MathUtils.lerp(front, 112, MathUtils.smoothstep(fallOpen, 0.9, 1));
      sun.shadow.intensity = MathUtils.smoothstep(fallOpen, 0.86, 1);
    }
    // the arcs of light between the landmarks come in as the camera rises over the board: from low down,
    // during the fall, they would cut across the screen
    board.setArcs(reduce ? 1 : MathUtils.smoothstep(xp, 0.4, 0.5));
    // before the first point lands there is no board at all: it is not drawn (nor its shadows), which keeps
    // the intro and the face light to render
    board.group.visible = BUILD.uBuildR.value > -BUILD.uBuildW.value + 0.01;

    // while the face is shown up close (the intro, the opening, the contact) the glow is softer, so the face
    // stays sharp enough to be recognised
    const faceUp = Math.max(1 - MathUtils.smoothstep(xp, 0.06, 0.2), rebuild);
    bloom.strength = 0.85 - 0.45 * faceUp;
    // the board stays in fog until the face starts to fall
    let fogD = MathUtils.lerp(0.02, 0.13, 1 - MathUtils.smoothstep(xp, 0.12, 0.32));
    // high above the board the fog thins out, so the whole board is seen clearly
    fogD = MathUtils.lerp(fogD, 0.3 / Math.max(above, 1), MathUtils.smoothstep(above, 30, 90));
    (scene.fog as FogExp2).density = fogD;
    board.setFog(fogD);
    // the horizon glow comes up as the face falls; in the opening the background stays black behind the face
    const glow = MathUtils.smoothstep(xp, 0.15, 0.4) * (1 - rebuildDim(y));
    sky.uniforms.uGlow.value = glow;
    (scene.fog as FogExp2).color.copy(bg).lerp(HORIZON, glow);
    board.setFogColor((scene.fog as FogExp2).color);
    sky.mesh.position.copy(camera.position);
    // shadows follow what the camera looks at
    sun.target.position.set(camLook.x, B, camLook.z);
    sun.position.set(camLook.x + 12, B + 29, camLook.z + 10);
    // and cover more of the board the higher the camera is
    const ext = MathUtils.clamp(above * 0.75, 30, 100), sc = sun.shadow.camera;
    if (sc.right !== ext) { Object.assign(sc, { left: -ext, right: ext, top: ext, bottom: -ext, far: 60 + ext }); sc.updateProjectionMatrix(); }
    // timeline milestones light up along the bus; the processor in view glows
    board.setPath(MathUtils.clamp((y - pathA) / (pathB - pathA), 0, 1) * 6.2);
    const pr = (y - prinA) / (prinB - prinA);
    board.setFocus(pr >= 0 && pr <= 1 ? Math.min(2, Math.floor(pr * 3)) : -1, 0.5 + 0.5 * Math.sin(time * 3));
    board.tick(reduce ? 0 : dt, reduce ? 0 : time);

    // which formation the points should hold: the title of the section being read, or the board
    if (morph) {
      camera.updateMatrixWorld();
      const ih = innerHeight;
      let want: Part = "board";
      for (const k of order) { const el = sections[k]; if (el && el.getBoundingClientRect().top < ih * 0.7) want = k; }
      const atContact = !!sections.contact && sections.contact.getBoundingClientRect().top < ih * 1.9;
      if (atContact) want = "board";
      if (want !== active) {
        active = want;
        const el = want === "board" ? null : sections[want];
        const title = el?.querySelector<HTMLElement>(".sec-title");
        const f = el && title ? sampleFormation(title, el.querySelector<HTMLElement>(":scope > .wrap"), morph.n, camera) : onBoardFormation;
        morph.to(f, time, camera.matrixWorld);
        // the content does not wait for the points: it shows a moment after the section comes in
        if (el) setTimeout(() => el.classList.add("formed"), 250);
        // sections above the one being read count as read: their content stays shown
        // at the contact, every section is above: even one scrolled past too fast to form
        const idx = atContact ? order.length : order.indexOf(want as (typeof order)[number]);
        order.forEach((k, i) => { if (i < idx) sections[k]?.classList.add("formed"); });
      }
      // a formation on screen follows its title as the page scrolls
      shift.set(0, 0);
      const f = morph.formation;
      if (f.local && f.anchor) shift.y = -((f.anchor.getBoundingClientRect().top - f.anchorTop!) / ih) * 2 * 10 * Math.tan(MathUtils.degToRad(camera.fov / 2));
      morph.update(time, camera, shift);
      const pr = morph.progress(time);
      const resting = active === "board" && pr >= 1;
      morph.points.visible = !resting;
      holo.uniforms.uVis.value = (resting ? 1 : 0) * (iv ? iv.holo : 1);
      holo.points.visible = (holo.uniforms.uVis.value as number) > 0;
      // the panel appears once the title is spelled out; then the points fade back behind the glass
      const here = active !== "board" ? sections[active] : null;
      // the spelled-out title holds for a moment on its own before the panel forms around it
      if (here && morph.rested(time) > 0.7) here.classList.add("formed");
      // the content no longer waits for the points; they dim behind it soon after they rest
      const settled = !!here && here.classList.contains("formed") && morph.rested(time) > 0.5;
      const fadeTo = settled ? 0.28 : 1;
      morphAlpha += (fadeTo - morphAlpha) * (1 - Math.exp(-dt * (settled ? 1.6 : 6)));
      morph.uniforms.uAlpha.value = morphAlpha;
    }
    // which district is under the pointer: its ring lights up and the cursor says it can be opened
    let over: string | null = null;
    if (pointer && !dive) {
      ndc.set((pointer.x / innerWidth) * 2 - 1, -(pointer.y / innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(openable.map((p) => p.target), false)[0];
      over = hit ? openable.find((p) => p.target === hit.object)!.slug : null;
    }
    if (over !== hovered) { hovered = over; document.documentElement.classList.toggle("over-district", !!over); }
    for (const p of board.picks) p.ring.color.copy(p.base).multiplyScalar(p.slug === hovered || p.slug === listSlug ? 2.2 : 1);

    const fade = 0.035;
    for (const s of phases) {
      const inn = s.a <= 0 ? 1 : MathUtils.smoothstep(xp, s.a - fade, s.a);
      const out = 1 - MathUtils.smoothstep(xp, s.b, s.b + fade);
      // the hero and its hint wait for the intro
      const waits = !!iv && (s.el === heroEl || s.el === hintEl);
      const o = Math.min(inn, out) * (iv && waits ? iv.hero : 1);
      setVis(s.el, o, (1 - o) * 14, waits && s.el === heroEl && inn * out > 0.02);
    }
    for (const p of panels) {
      // each panel holds for a while, then gives way before the next stop (the window narrows with more stops,
      // so it is gone by the halfway point and two panels never show at once)
      const o = 1 - MathUtils.smoothstep(Math.abs(xp - p.key), 0.05 * panelFit, 0.07 * panelFit);
      setVis(p.el, o, (1 - o) * 16);
    }
    composer.render();
  }
  // the intro samples the name's letters: their font must be in
  if (introSeq) await document.fonts.ready;
  // compile the shaders off the main thread where the browser can, so the first frame does not stall
  try { await renderer.compileAsync(scene, camera); } catch { /* the first frame compiles them instead */ }
  // then draw once without and once with the glow, each in its own task, before the first visible frame
  renderer.render(scene, camera);
  await pause();
  composer.render();
  await pause();
  if (morph) document.documentElement.classList.add("morph-live");
  // reduced motion: a short opening with the still face; the rest of the page cuts between views
  if (reduce) root.classList.add("xp-short");
  // the opening grows tall once it is live; anyone already further down keeps their place
  const before = root.offsetHeight, wasY = scrollY;
  root.classList.add("xp-live");
  if (wasY > 40) scrollTo(0, wasY + root.offsetHeight - before);
  document.documentElement.classList.add("story-live");
  resize();
  y = targetY = scrollY;
  wakeUntil = performance.now() + 3000;
  requestAnimationFrame(frame);
}
