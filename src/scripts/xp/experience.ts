import { reduced } from "../motion";
// The home page as one continuous scene. The face hologram falls apart into points, and the motherboard
// forms where they land, from the centre out; the camera rises to see the whole board from above, then comes
// down to its front edge, where the board reads as a city, and drives up its avenue towards the processor, always
// forwards and level, turning only its head to the district of each project with a page as it stops there. The opening
// ends with the camera lifting off the avenue until all of the districts are in view.
// For the sections that are read (the projects, how I work, the timeline, about) it holds a high view of the
// whole board, out of focus behind the text (pointing at a project in the list glides the camera to its
// district and brings it into focus); at the contact the board fades away and the face comes back together.
// Scroll drives everything; the camera follows Catmull-Rom curves through the stops. The scene follows the
// page's theme, live: the night board, or a pale one in daylight.
import { CatmullRomCurve3, MathUtils, Matrix3, Matrix4, PerspectiveCamera, Raycaster, Vector2, Vector3 } from "three";
import { loadModels } from "./models";
import { BOARD_Y, STAND, buildBoard, type District, type Landmarks } from "./board";
import { BUILD, BUILD_DONE } from "./build";
import { LENS, buildHologram } from "./hologram";
import { BOARD, ZONES } from "./plan";
import { buildIntro } from "./intro";
import { TRAIL, fadeTrail, followPointer } from "./trail";
import { watchQuality } from "./quality";
import { onTheme } from "./theme";
import { buildView, pause } from "./view";

interface Stop { y: number; pos: Vector3; look: Vector3; via?: boolean }

export async function start(root: HTMLElement) {
  // the board's modelled parts, fetched while the scene is set up
  const models = loadModels("/xp/board-models.glb");
  models.catch(() => {});  // (a failure is thrown where it is awaited)
  const reduce = reduced();
  const small = matchMedia("(max-width: 719px)").matches;
  const canvas = root.querySelector<HTMLCanvasElement>(".xp-gl")!;
  const view = buildView(canvas, { small, fov: 38, glow: 0.85 });
  const { scene, camera, sky, sun, fog, bg, haze, bloom } = view;
  // if the browser drops the GPU mid-visit, fall back to the still picture instead of a black screen
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); document.documentElement.classList.add("gl-lost"); });
  // reduced motion: the scene draws only until this time (set when the loop starts and on every input)
  let wakeUntil = 0;
  canvas.addEventListener("webglcontextrestored", () => { document.documentElement.classList.remove("gl-lost"); wakeUntil = performance.now() + 3000; redraw = 3; });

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
  // where in the opening's progress the face starts to fall
  const FALL = 0.13;
  const holo = await buildHologram("/xp/face.bin", facePos, FACE_SCALE, (n) => board.sample(n), "/xp/face-back.bin");
  scene.add(holo.points);
  // the points are drawn as a photograph too (each in its own tone), for the moments they are the face
  const FACE_GAIN = 0.96;
  holo.uniforms.uPhoto.value = 1;
  // (the opening's face is further away and smaller than the intro's, so its points are drawn a little brighter)
  holo.uniforms.uGain.value = FACE_GAIN * 1.5;
  // and the same points, falling and on the board, as bright together as the old, sparser face's were
  const LEVEL = Math.min(1, Math.sqrt(19000 / holo.front));
  holo.uniforms.uLevel.value = LEVEL;

  // ---------- the intro: the face, large, and the name, made of points; the page opens from it at the first scroll ----------
  // (with the sides of the head, or as it turns to the mouse a gap would open between the cheeks and the ears)
  const lumArr = holo.points.geometry.getAttribute("aLum").array as Float32Array;
  const faceModel = holo.model;
  const nrmArr = holo.points.geometry.getAttribute("aNrm").array as Float32Array;
  const introName = root.querySelector<HTMLElement>(".xp-intro-name");
  let introSeq: ReturnType<typeof buildIntro> | null = null;
  if (!reduce && introName && document.documentElement.classList.contains("intro")) {
    const face = new Float32Array(faceModel.length);
    for (let i = 0; i < face.length; i += 3) {
      face[i] = FACE.x + faceModel[i] * FACE_SCALE; face[i + 1] = FACE.y + faceModel[i + 1] * FACE_SCALE; face[i + 2] = FACE.z + faceModel[i + 2] * FACE_SCALE;
    }
    introSeq = buildIntro({ model: faceModel, lum: lumArr, nrm: nrmArr, front: holo.front, face, faceScale: FACE_SCALE, name: introName, nName: small ? 10000 : 18000, thin: small ? 0.2 : 0.19, pr: Math.min(devicePixelRatio, 2), flying: small ? 0.6 : 1, gain: FACE_GAIN });
    scene.add(introSeq.points);
  }
  // the hologram follows the pointer; after the intro, it starts to only gently
  let lookK = introSeq ? 0 : 1;
  // and its points react to where the mouse passes
  if (!reduce) followPointer();
  await pause();

  // ---------- the opening's own keys, in its progress (0..1) ----------
  const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
  // (`via`: a place it only passes through, on its way from one stop to the next)
  const xpKeys: { p: number; pos: Vector3; look: Vector3; via?: boolean }[] = [
    { p: 0.0, pos: V(0, 0.45, 7.6), look: V(0, 0.3, 0) },
    { p: 0.14, pos: V(0, 0.6, 7.0), look: V(0, 0.2, 0) },
    // (over the avenue between the last two projects: a pair of them, one on each side of the words)
    { p: 0.39, pos: V(0, 0, 0), look: V(0, 0, 0) },
  ];
  // the whole motherboard from straight above (framed in resize), then down into the city
  const overview = [{ p: 0.48, pos: V(0, 0, 0), look: V(0, 0, 0) }, { p: 0.53, pos: V(0, 0, 0), look: V(0, 0, 0) }];
  xpKeys.push(...overview);
  // the opening stops at the districts of the projects with a page
  // (in the order it meets them; the panels come in the same one: see boardProjects)
  const tour = districts.filter((d) => d.stop).sort((a, b) => b.z - a.z);
  const FIRST = 0.64, LAST = 0.86, span = LAST - FIRST, n = tour.length;
  // the drive's own views: where the camera is on the streets and what it looks at, on wide screens and on tall ones
  // (each at its own height, set in resize). It stays over the road, and its look goes to the side
  type View = { x: number; z: number; look: [number, number, number] };
  const drive: { key: (typeof xpKeys)[number]; wide: View; tall: View; high: number }[] = [];
  const road = (p: number, wide: View, tall: View, high = 0, via = false) => {
    const key = { p, pos: V(0, 0, 0), look: V(0, 0, 0), via };
    xpKeys.push(key);
    drive.push({ key, wide, tall, high });
  };
  /** a view from (x, z), turned `deg` to the right of straight up the avenue */
  const facing = (x: number, z: number, deg: number, ly: number): View => {
    const a = MathUtils.degToRad(deg);
    return { x, z, look: [x + Math.sin(a) * STAND, ly, z - Math.cos(a) * STAND] };
  };
  // down over the front edge, looking up the avenue
  const door = tour[0]?.z ?? 20;
  road(0.59, { x: 0, z: door + 10 + STAND, look: [0, 0, door - 14] }, { x: 0, z: door + 15 + STAND, look: [0, -3.6, door - 14] }, 4.5);
  // a panel's window is ±0.055 of the opening, once the camera has turned to its project; with stops closer than twice that, it shrinks to half the gap
  const panelFit = n > 1 ? Math.min(1, span / (n - 1) / 0.14) : 1;
  // (and with more than the four of today, so do the rest at each stop and the time its way stays lit)
  const close = n > 1 ? Math.min(1, span / (n - 1) / 0.08) : 1;
  const panelKeys: number[] = [];
  const near = (xp: number, key: number) => 1 - MathUtils.smoothstep(Math.abs(xp - key), 0.02 * close, 0.05 * close);
  // On wide screens the second project is seen from the far side of its lot: the camera turns off the avenue
  // before it, goes round it by the side streets with the project in view all the way, and meets the avenue again at
  // the next one. (Tall screens are too narrow for the turns and stay on the avenue.) It needs the next project
  // across the avenue, one block further on.
  const second = tour[1], third = tour[2];
  const round = second && third && tour[0].z - second.z >= 16 && second.z - third.z === 16 && second.x * third.x < 0 ? second : null;
  const rest = 0.0115 * close;
  let from = Infinity;
  const at = tour.map((d, i) => {
    // (of two projects facing each other, the second is seen from a step further on: the camera never goes back)
    const z = Math.min(d.z, from - 1.5);
    from = z;
    // (every other one from closer by, its building larger, so the views are not one stamp)
    const step = i % 2 ? -2.4 : 0, lx = d.x * (i % 2 ? 0.66 : 0.6), ly = i % 2 ? 2.6 : 2.3;
    const p = n > 1 ? FIRST + (span * i) / (n - 1) : 0.75, s = Math.sign(d.x);
    // two views, nearly the same: the camera all but rests at each district for a moment (it still creeps forwards:
    // between two equal ones the curve would swing back)
    const tall = [0.3, -0.3].map((e): View => ({ x: 0, z: z + step + e + STAND + 5, look: [lx * 1.6, ly - 3.6, d.z] }));
    const wide = d === round ? [facing(s * 17.4, z + 4.9, s * -71, 2.5), facing(s * 17.4, z + 4.3, s * -74, 2.5)]
      : round && d === third ? [facing(s * -1.2, z + 8, s * 37, 2.4), facing(s * -0.5, z + 7.6, s * 36, 2.4)]
      : [0.3, -0.3].map((e): View => ({ x: 0, z: z + step + e + STAND, look: [lx, ly, d.z] }));
    return { d, p, s, wide, tall };
  });
  at.forEach(({ d, p, s, wide, tall }, i) => {
    road(p - rest, wide[0], tall[0]);
    road(p + rest, wide[1], tall[1]);
    panelKeys.push(p);
    const next = at[i + 1];
    if (!next || next.d.z >= d.z) return;
    // and between two stops, where it passes: each `f` of the way there
    const t = next.s;
    const ways: [number, View][] = next.d === round ? [
      [0.19, facing(0, next.d.z + 17.4, t * -2, 2)], [0.38, facing(t * 2, next.d.z + 10.6, t * 5, 2.1)],
      [0.7, facing(t * 11.8, next.d.z + 9.1, t * -24, 1.8)], [0.92, facing(t * 15.8, next.d.z + 8, t * -51, 2)],
    ]
      : d === round ? [[0.4, facing(s * 14.6, d.z - 6.4, s * -66, 2)], [0.6, facing(s * 10.6, d.z - 7.8, s * -58, 2)]]
      : [[0.5, facing(0, (wide[1].z + next.wide[0].z) / 2, s * 4, 2)]];
    for (const [f, view] of ways) {
      const a = tall[1], b = next.tall[0], mix = (k: 0 | 1 | 2) => MathUtils.lerp(a.look[k], b.look[k], f);
      road(MathUtils.lerp(p + rest, next.p - rest, f), view, { x: 0, z: MathUtils.lerp(a.z, b.z, f), look: [mix(0), mix(1), mix(2)] }, 0.8, true);
    }
  });
  // the opening ends high over the avenue: the camera lifts off, backwards, until every district and the processor
  // are in view, with the front of the board left clear under the closing words
  const above = { p: 1, pos: V(0, 0, 0), look: V(0, 0, 0) };
  // (it climbs fast and leaves with a last look at the project it stopped at)
  const end = tour[n - 1];
  xpKeys.push({ p: 0.91, pos: V((end?.x ?? 0) * 0.4, B + 33, 18), look: V((end?.x ?? 0) * 0.8, B, (end?.z ?? -16) - 2) }, above);

  // ---------- the stops after the opening, anchored to the sections ----------
  const story = (name: string) => document.querySelector<HTMLElement>(`[data-story="${name}"]`);
  const sections = { projects: story("projects"), principles: story("principles"), path: story("path"), about: story("about"), contact: story("contact") };
  let stops: Stop[] = [];
  let posCurve: CatmullRomCurve3, lookCurve: CatmullRomCurve3;
  let xpTop = 0, xpRange = 1, pathA = 0, pathB = 1, prinA = 0, prinB = 1, contactA = 0, contactB = 1, formB = 1, clearA = 0, clearB = 1, endB = 2, readA = 0, readB = 1;
  const top = (el: HTMLElement) => el.getBoundingClientRect().top + scrollY;
  // how far the hero's text runs past the screen (small screens): it scrolls first, then the opening starts
  const heroEl = root.querySelector<HTMLElement>(".xp-hero"), heroIn = root.querySelector<HTMLElement>(".xp-hero-in");
  const stage = root.querySelector<HTMLElement>(".xp-stage");
  let spill = 0, start = 0;
  function measureHero() {
    if (!heroEl || !heroIn || !root.classList.contains("xp-live")) return;
    const now = Math.max(0, heroIn.offsetHeight - heroEl.clientHeight);
    if (now === spill) return;
    spill = now;
    root.style.setProperty("--spill", `${spill}px`);
  }
  /** where the hero's text ends, across the screen: its longest line there, not its box */
  function textEnd(what: string) {
    const r = document.createRange();
    return Math.max(0, ...[...(heroIn?.querySelectorAll(what) ?? [])].map((el) => (r.selectNodeContents(el), r.getBoundingClientRect().right)));
  }
  let heroMoved = 0;
  function moveHero() {
    const to = MathUtils.clamp(scrollY - xpTop, 0, spill);
    if (!heroIn || to === heroMoved) return;
    heroMoved = to;
    heroIn.style.transform = `translateY(${-to}px)`;
    // the text stops at the header, which is see-through here
    heroIn.style.clipPath = to ? `inset(${to - 8}px -100vw -100vh)` : "";
  }
  // the keyboard reaching a link below the fold: show it here, or the browser scrolls past the whole hero and hides it
  // (only the keyboard: moving a half-seen button under a pressed pointer would lose the click)
  heroEl?.addEventListener("focusin", (e) => {
    const link = e.target as Element;
    if (!spill || !link.matches(":focus-visible")) return;
    if (stage?.scrollTop) stage.scrollTop = 0; // browsers without overflow: clip
    const seen = scrollY <= xpTop + spill && link.getBoundingClientRect().bottom < innerHeight;
    if (seen) return;
    scrollTo({ top: xpTop + spill, behavior: "instant" });
    moveHero();
  });
  let offX = 0, offY = 0, listOffX = 0;
  let around = false; // the drive goes round the second project's block (see `round`)
  // the face at the contact, framed for the room it has: beside the words where they leave some, as large as fits
  // there and in its middle; else behind them, as in the opening. contactX, contactY: how far the picture is shifted,
  // and endX, endY: how far the page's end shifts it (the camera stays level with the face, or it would look down on it)
  let contactX = 0, contactY = 0, endX = 0, endY = 0;
  // where there is no room beside the words it goes along with the page, in the gap over them: from where to where that is
  let gapA = 0, gapB = 0;
  // and then in the one over the footer, whose middle is `foot` (0: there is none): it comes apart as the first goes by (outA to
  // outB) and forms again as that one comes (backA to backB)
  let foot = 0, outA = 0, outB = 0, backA = 0, backB = 0;
  const inGap = () => gapB > gapA;
  /** how far the picture is shifted at the contact now (reduced motion: it moves over where the camera cuts, half way) */
  const contactNow = (y: number) => (inGap() ? innerHeight / 2 - Math.max((foot && y >= (reduce ? (outB + backA) / 2 : outB) ? foot : (gapA + gapB) / 2) - scrollY, gapA - gapB) : contactY);
  function frameContact(contact: HTMLElement) {
    const w = innerWidth, h = innerHeight, tan = Math.tan(MathUtils.degToRad(camera.fov / 2));
    const words = contact.querySelector(".wrap")?.getBoundingClientRect().right ?? w;
    const header = 64, beside = w >= 960 && h > 240 && w - words > 240;
    // the bust's width, shoulder to shoulder, and its height, down to under the collar, in the scene's units
    const across = 3.6 * FACE_SCALE, tall = 2.45 * FACE_SCALE;
    let scale = beside ? Math.min(((w - words) * 0.9) / across, ((h - header) * 0.76) / tall) : h / (2 * tan * xpKeys[0].pos.z);
    contactX = endX = beside ? w / 2 - (words + w) / 2 : offX;
    contactY = endY = beside ? -header / 2 : offY;
    const over = contact.previousElementSibling?.querySelector(".wrap");
    gapA = gapB = foot = 0;
    if (!beside && over) {
      const from = over.getBoundingClientRect().bottom + scrollY, to = (contact.querySelector(".wrap") ?? contact).getBoundingClientRect().top + scrollY;
      if (to - from > 160) {
        gapA = from; gapB = to;
        scale = Math.min((w * 0.95) / across, ((to - from) * 0.84) / tall);
        contactX = endX = 0;
      }
    }
    // (the bust's middle, a little over the model's own)
    const mid = CORE_FACE.y + (beside || inGap() ? 0.07 : 0) * FACE_SCALE;
    const at = { y: mid, z: CORE_FACE.z + h / (2 * tan * scale) }, end = { ...at };
    // at the end of the page the room behind the words is the gap between them and the footer: the whole bust moves
    // into it (left where it was, the gap would show a strip of it)
    const page = document.documentElement.scrollHeight - scrollY - h;
    const top = contact.getBoundingClientRect().bottom - page, bottom = (contact.closest("main")?.nextElementSibling?.getBoundingClientRect().top ?? 0) - page;
    if (beside && bottom > header + 200 && bottom < h) {
      // beside them, it stays in the middle of what the footer leaves
      end.z = CORE_FACE.z + h / (2 * tan * Math.min(scale, ((bottom - header) * 0.8) / tall));
      endY = h / 2 - (header + bottom) / 2;
    }
    if (!beside && bottom - top > 80) {
      const fit = Math.min((w * 0.95) / across, ((bottom - top) * 0.76) / tall);
      end.z = CORE_FACE.z + h / (2 * tan * fit);
      // (the bust's middle, in the gap's middle)
      end.y = CORE_FACE.y + 0.07 * FACE_SCALE;
      endX = 0;
      endY = h / 2 - (top + bottom) / 2;
      if (inGap()) foot = (top + bottom) / 2 + page + scrollY;
    }
    return [at, end].map((p) => ({ pos: V(CORE_FACE.x, p.y, p.z), look: V(CORE_FACE.x, p.y, CORE_FACE.z) }));
  }
  // ---------- the face keeps facing the camera ----------
  // The camera climbs over the board while the face falls apart, and comes down from over it while the face forms again:
  // standing in the scene, the face was seen from above, lying on its back. What is still (or already) a face stays on the
  // screen as it is seen where it is whole, and only the points that have left it are in the scene.
  // `whole`: the camera's place there, before the opening's fall and at the contact
  const whole = { open: new Matrix4(), contact: new Matrix4() };
  const eyeThen = new PerspectiveCamera(), carry = new Matrix4(), step = new Matrix4();
  const posNow = new Vector3(), lookNow = new Vector3();
  function holdFrom(y: number, out: Matrix4) {
    posNow.copy(camPos); lookNow.copy(camLook);
    cameraAt(y);
    eyeThen.position.copy(camPos);
    eyeThen.up.set(0, 1, 0);
    eyeThen.lookAt(camLook);
    eyeThen.updateMatrixWorld();
    out.copy(eyeThen.matrixWorld).invert();
    // (the camera itself has not moved)
    camPos.copy(posNow); camLook.copy(lookNow);
  }
  /** places the face before the camera as it is where it is whole; moved by (dx, dy) screen pixels */
  function holdFace(from: Matrix4 | null, dx: number, dy: number) {
    const u = holo.uniforms, stand = u.uStand.value as Matrix3;
    if (!from) { stand.identity(); u.uGrow.value = 1; return; }
    // how far before the camera it is, and how many times further (and larger, the same on the screen) it has to be not to
    // be cut by the camera's near plane, which goes out as the camera climbs
    const dist = -carry.copy(from).multiply(step.makeTranslation(facePos)).elements[14];
    const grow = Math.max(1, (camera.near * 1.15) / Math.max(0.1, dist - 2 * FACE_SCALE));
    const px = (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)) * dist) / innerHeight;
    carry.copy(camera.matrixWorld).multiply(step.makeScale(grow, grow, grow)).multiply(step.makeTranslation(dx * px, dy * px, 0)).multiply(from);
    facePos.applyMatrix4(carry);
    stand.setFromMatrix4(carry).multiplyScalar(1 / grow);
    u.uGrow.value = grow;
  }
  let laid = "";
  function layout() {
    const ih = innerHeight;
    measureHero();
    xpTop = top(root);
    // called often, for sections that get their real height late: with nothing moved, the curves stay as they are
    const now = [xpTop, root.offsetHeight, spill, innerWidth, ih, camera.aspect, offX, offY, xpKeys[0].pos.z, document.documentElement.scrollHeight, ...Object.values(sections).flatMap((el) => (el ? [top(el), el.offsetHeight] : []))].join();
    if (now === laid) return;
    laid = now;
    moveHero();
    // reduced motion cuts to the next view: not right where the text ends, or a scroll to read its end would hide it
    start = xpTop + spill + (reduce && spill ? ih * 0.4 : 0);
    xpRange = Math.max(1, root.offsetHeight - ih - spill);
    const s: Stop[] = xpKeys.map((k) => ({ y: start + k.p * xpRange, pos: k.pos, look: k.look, via: k.via }));
    const add = (y: number, pos: Vector3, look: Vector3) => s.push({ y, pos, look });
    const { projects, principles, path, about, contact } = sections;
    // the sections that are read: one still, high view of the whole board (the overview's, framed for the
    // screen in resize), held from the project list to the end of "about"
    const read = [projects, principles, path, about].filter((el): el is HTMLElement => !!el);
    if (read.length) {
      const first = read[0], last = read[read.length - 1];
      readA = top(first) - ih * 0.1;
      readB = top(last) + last.offsetHeight - ih * 0.5;
      add(readA, overview[0].pos, overview[0].look);
      add(Math.max(readA + 1, readB), overview[0].pos, overview[0].look);
    }
    // the processors and the timeline's milestones still light up as their sections are read
    if (principles) { const t = top(principles); prinA = t - ih * 0.4; prinB = t + principles.offsetHeight - ih * 0.5; }
    if (path) { const t = top(path); pathA = t - ih * 0.35; pathB = t + path.offsetHeight - ih * 0.55; }
    if (contact) {
      const t = top(contact);
      // (late enough for the face to form in sight, not behind the end of "about"; the board has cleared by then)
      contactB = formB = t - ih * 0.16; contactA = t - ih * 0.95;
      clearA = t - ih; clearB = t - ih * 0.68;
      const [at, end] = frameContact(contact);
      if (inGap()) {
        // (seen only in that gap, it forms while the gap comes up the screen, and is whole by its middle)
        const mid = (gapA + gapB) / 2;
        clearA = gapA - ih * 1.1; clearB = gapA - ih * 0.88;
        // (on a low screen sooner, to stand whole for a while before it goes: see outA)
        formB = Math.min(mid - ih * 0.64, gapA - 64 - ih * 0.36); contactA = formB - ih * 0.36; contactB = formB + ih * 0.04;
        // (the camera has to have left the board's view by then, however low or tall the screen)
        const last = s[s.length - 1];
        last.y = Math.max(s.length > 1 ? s[s.length - 2].y + 1 : last.y, Math.min(last.y, contactB - ih * 0.15));
      }
      // (reduced motion: the board gives way to the face at once, where the camera cuts to it)
      if (reduce) contactA = formB = clearA = clearB = (s[s.length - 1].y + contactB) / 2;
      add(contactB, at.pos, at.look);
      endB = Math.max(contactB + 2, document.documentElement.scrollHeight - ih);
      // (with no page left to scroll between the two there is no room to come apart and form again)
      if (endB < contactB + ih * 0.5) foot = 0;
      if (foot) {
        backB = Math.max(contactB + 4, Math.min(foot - ih * 0.7, endB - 1));
        backA = Math.max(contactB + 3, Math.min(foot - ih, backB - ih * 0.2));
        // (it is coming apart as the gap reaches the header, or the head would go under it whole)
        const under = gapA - 64;
        outB = Math.max(contactB + 2, Math.min(under + ih * 0.22, backA - 1));
        outA = Math.max(contactB + 1, Math.min(under - ih * 0.08, outB - ih * 0.15));
        add(outB, at.pos, at.look);
        add(backA, end.pos, end.look);
      }
      // (it goes over to the page's end only where it comes apart and forms again there)
      const stay = inGap() && !foot;
      add(endB, stay ? at.pos : end.pos, stay ? at.look : end.look);
    }
    s.sort((a, b) => a.y - b.y);
    for (let i = 1; i < s.length; i++) if (s[i].y <= s[i - 1].y) s[i].y = s[i - 1].y + 1;
    stops = s;
    posCurve = new CatmullRomCurve3(s.map((x) => x.pos), false, "centripetal");
    lookCurve = new CatmullRomCurve3(s.map((x) => x.look), false, "centripetal");
    holdFrom(start + FALL * xpRange, whole.open);
    holdFrom(contactB, whole.contact);
  }

  // smootherstep blended with linear: eases into each stop without stopping dead between them
  const ease = (t: number) => MathUtils.lerp(t, t * t * t * (t * (t * 6 - 15) + 10), 0.7);
  const between = (y: number, a: number, b: number) => {
    const t = MathUtils.clamp((y - a) / (b - a), 0, 1);
    return reduce ? (t < 0.5 ? 0 : 1) : ease(t);
  };
  /** how far the page has gone from a to b, 0..1; at once with reduced motion */
  const passed = (y: number, a: number, b: number) => (reduce ? (y >= a ? 1 : 0) : MathUtils.smoothstep(y, a, b));
  const camPos = new Vector3(), camLook = new Vector3();
  function cameraAt(y: number) {
    // one movement from stop to stop, through whatever lies on the way, not one from each place to the next
    let from = 0, to = 1;
    for (;;) {
      while (stops[to].via) to++;
      if (y <= stops[to].y || to >= stops.length - 1) break;
      from = to++;
    }
    const at = MathUtils.lerp(stops[from].y, stops[to].y, between(y, stops[from].y, stops[to].y));
    let i = from;
    while (i < to - 1 && at > stops[i + 1].y) i++;
    // held still, it is still: between two equal points the curve swings out a little
    const p = stops[i], q = stops[i + 1];
    if (p.pos.equals(q.pos) && p.look.equals(q.look)) { camPos.copy(p.pos); camLook.copy(p.look); return; }
    const u = (i + (at - stops[i].y) / (stops[i + 1].y - stops[i].y)) / (stops.length - 1);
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
  const shownAs = new Map<HTMLElement, string>();
  const setVis = (el: HTMLElement, o: number, y: number, stay = false) => {
    // (most of them stand still most of the time: nothing is written then)
    const now = `${o} ${y} ${stay}`;
    if (shownAs.get(el) === now) return;
    shownAs.set(el, now);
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
  const openable = board.picks.filter((p) => p.href), targets = openable.map((p) => p.target);
  let dive: { t0: number; from: Vector3; fromLook: Vector3; to: Vector3; toLook: Vector3 } | null = null;
  const veil = document.createElement("div");
  veil.className = "dive-veil";
  veil.setAttribute("aria-hidden", "true");
  document.body.append(veil);
  function diveTo(slug: string, href: string) {
    const d = districts.find((x) => x.slug === slug);
    if (!d || reduce || dive) { location.href = href; return; }
    dive = { t0: performance.now(), from: camera.position.clone(), fromLook: camLook.clone(), to: V(d.x * 0.6, B + 4.6, d.z + 6.4), toLook: V(d.x, B + 1.8, d.z) };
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

  // ---------- reading: the board out of focus behind the text ----------
  // one layer over the scene, its blur fixed: only its opacity changes, from the projects to the end of "about"
  // (the gaps between the sections included)
  const blur = document.createElement("div");
  blur.className = "xp-blur";
  blur.setAttribute("aria-hidden", "true");
  // over the scene's canvas and under its text, so the end of the opening never goes out of focus as it leaves
  canvas.after(blur);
  let blurO = -1;

  // ---------- pointing at a project in the list: the glass frosts over and the camera glides to its district ----------
  // a short wait before each move, so sweeping the pointer across the list does not drag the camera along
  let listSlug: string | null = null, listTimer = 0;
  const list = sections.projects?.querySelector<HTMLElement>(".rows");
  const aimAt = (slug: string | null, wait: number) => {
    clearTimeout(listTimer);
    listTimer = window.setTimeout(() => {
      listSlug = slug;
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

  // frames to draw even when nothing seems to move (after a theme change or a resize, under the blur too)
  let redraw = 0;
  function resize() {
    const w = innerWidth, h = innerHeight;
    redraw = 3;
    view.setSize(w, h);
    camera.fov = w / h < 0.8 ? 56 : 38;
    camera.updateProjectionMatrix();
    // shift the framing, not the camera: wide screens put the face right of centre, tall screens higher up
    // (as far right as leaves its shoulder some room at the edge: the bust is 0.88 of the screen's height wide, and
    // drawn smaller where that is more than the text leaves: the shoulders beside the paragraph, the head beside the rest)
    const edge = Math.max(24, 0.03 * h), side = w / h > 1.1;
    const lede = textEnd(".xp-lede") + 16, rest = textEnd(".xp-tag, .pill") + 16;
    const fit = side && w >= 720 ? MathUtils.clamp(Math.min((w - edge - lede) / 0.88, (w - edge - rest) / 0.63) / h, 0.34, 1) : 1;
    const clear = Math.max(lede + 0.44 * h * fit, rest + 0.19 * h * fit) - w / 2;
    offX = side ? -Math.min(Math.max(0.19 * w, clear), w / 2 - edge - 0.44 * h * fit) : 0;
    xpKeys[0].pos.set(0, 0.3 + 0.15 / fit, 7.6 / fit);
    xpKeys[1].pos.set(0, 0.2 + 0.4 / fit, 7 / fit);
    // a district pointed at in the list sits right of centre, behind the quieter end of the rows
    listOffX = w / h > 1.1 ? -0.2 * w : 0;
    offY = w / h < 0.8 ? 0.2 * h : w / h < 1.1 ? 0.12 * h : 0;
    // the avenue, higher and further back on tall screens, where the view is narrower
    // (there the project is in the middle of the screen, over its panel, not beside it)
    const tall = w / h < 0.8, eye = tall ? 6.2 : 3.5;
    around = !tall;
    for (const { key, high, ...views } of drive) {
      const { x, z, look: [lx, ly, lz] } = tall ? views.tall : views.wide;
      key.pos.set(x, B + eye + high, z);
      key.look.set(lx, B + ly, lz);
    }
    // (narrow screens see that first pair from further off, whole)
    xpKeys[2].pos.set(0, B + 52, tall ? 14 : 0);
    xpKeys[2].look.set(0, B, tall ? -8.5 : -8.6);
    // the end: the whole board between the header and the closing words, from as near as it fits
    {
      const eye = new PerspectiveCamera(camera.fov, w / h), up = MathUtils.degToRad(tall ? 62 : 41), v = V(0, 0, 0);
      // (on low windows, as a phone lying down, the header and the words take their share of the height, not more)
      const top = 1 - 2 * Math.min(84 / h, 0.15), low = 2 * Math.min((tall ? 230 : 222) / h, 0.43) - 1;
      const seen = (d: number, z: number) => {
        eye.position.set(0, B + d * Math.sin(up), z + d * Math.cos(up));
        eye.lookAt(0, B, z);
        eye.updateMatrixWorld();
        const back = v.set(BOARD.x0, B + 3, BOARD.z0).project(eye).y, front = v.set(BOARD.x0, B, BOARD.z1).project(eye);
        return { back, front: front.y, wide: Math.abs(front.x) };
      };
      let d = 200, z = 0;
      for (let i = 0; i < 40; i++) {
        const s = seen(d, z);
        // (never past what the camera can see)
        d = Math.min(360, d * (1 + 0.5 * (Math.max((s.back - s.front) / (top - low), s.wide / 0.95) - 1)));
        // (looking further down the board moves it up the screen)
        z += ((top + low) / 2 - (s.back + s.front) / 2) * d * 0.25;
      }
      seen(d, z);
      above.pos.copy(eye.position);
      above.look.set(0, B, z);
    }
    // the whole board from above: it stands, as the screen of a phone does, so it is never turned
    const t = Math.tan(MathUtils.degToRad(camera.fov / 2)), a = w / h;
    const bw = BOARD.x1 - BOARD.x0, bd = BOARD.z1 - BOARD.z0, cx = (BOARD.x0 + BOARD.x1) / 2, cz = (BOARD.z0 + BOARD.z1) / 2;
    const hgt = Math.max(bw / (2 * t * a), bd / (2 * t)) * (tall ? 1.09 : 1.24);
    overview.forEach((o, i) => {
      const k = i === 0 ? 1 : 0.96;
      // (its middle a little under the screen's, clear of the header; and straight down but for a hair, which tells
      // the camera which way is up)
      const z = cz - hgt * k * t * 0.07;
      o.pos.set(cx, B + hgt * k, z + hgt * 0.002);
      o.look.set(cx, B, z);
    });
    layout();
    introSeq?.relayout();
  }
  addEventListener("resize", resize);
  // something may move without changing the page's height, which the observer would miss: the stops are refreshed now and then
  setInterval(() => { if (!document.hidden) layout(); }, 1500);
  new ResizeObserver(() => layout()).observe(document.body);

  // weaker GPUs: measure a couple of seconds once the intro is done, then step quality down
  const quality = watchQuality(3.2, (level) => {
    const k = view.stepDown(level);
    if (level > 1) return;
    // the points are sized in the canvas's pixels: fewer of them, smaller points, the same size on the screen
    holo.uniforms.uPR.value = (holo.uniforms.uPR.value as number) * k;
    introSeq?.scalePoints(k);
    resize();
  });

  // ---------- the theme: the night board, or the pale one in daylight ----------
  let day = false;
  function setTheme(l: boolean) {
    redraw = 3;
    day = l;
    view.setTheme(l);
    board.setTheme(l);
    holo.setInk(l);
    introSeq?.setInk(l);
    wakeUntil = performance.now() + 3000;
  }
  setTheme(onTheme(setTheme));

  let last = performance.now(), skip = false, introBusy = false, touring = false;
  // reduced motion: nothing moves by itself, so the scene draws only for a few seconds after the visitor does
  // something (the camera and the highlights still ease into place) and then stops using the GPU
  if (reduce) for (const ev of ["scroll", "pointermove", "pointerdown", "keydown", "focusin", "resize"]) addEventListener(ev, () => { wakeUntil = performance.now() + 3000; }, { passive: true });
  const hintEl = root.querySelector(".xp-hint");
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
      if (skip && !quality.sample(dt, (now - t0) / 1000)) return;
      skip = false; sampled = true;
    } else if (skip) { skip = false; sampled = true; }
    last = now;
    const time = (now - t0) / 1000;
    if (!sampled) quality.sample(dt, time);
    y += (targetY - y) * (reduce ? 1 : 1 - Math.exp(-dt * 5));
    look.lerp(lookTo, 1 - Math.exp(-dt * 3));

    const xp = MathUtils.clamp((y - start) / xpRange, 0, 1);
    moveHero();
    cameraAt(y);
    // the district of the project pointed at in the list: a low view from the south, a little to the side
    const ld = listSlug ? bySlug.get(listSlug) : undefined;
    const kl = 1 - Math.exp(-dt * 2.0);
    listW1 += ((ld ? 1 : 0) - listW1) * kl;
    listW += (listW1 - listW) * kl;
    if (ld) {
      listTo.set(ld.x * 0.4, B + 8.5, ld.z + 13.5); listToLook.set(ld.x, B + 1.4, ld.z);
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
    // (nor does it ever lean past the vertical, on the way up to the whole board)
    if (xp < 0.6) camPos.z = Math.max(camPos.z, camLook.z);
    camera.position.copy(camPos);
    const drift = MathUtils.smoothstep(xp, 0.3, 0.45) * (1 - MathUtils.smoothstep(y, contactA, contactB));
    camera.position.x += look.x * 0.5 * drift;
    camera.position.y += -look.y * 0.4 * drift;
    const height = camera.position.y - B;
    // looking straight down there is no sky to tell which way is up: there the top of the screen is the board's far
    // edge (without this the view would spin as it passes the vertical, or with the pointer)
    const down = (camera.position.y - camLook.y) / Math.max(0.001, camera.position.distanceTo(camLook));
    camera.up.set(0, 1, -MathUtils.smoothstep(down, 0.9, 0.99));
    camera.lookAt(camLook);
    // (from high up nothing is near: a nearer limit there would only make thin layers flicker)
    camera.near = 0.3 + Math.max(0, height - 20) * 0.4;
    camera.updateMatrixWorld(); // (the intro places its points by it)
    // the intro runs first; it says how far the opening around it has appeared
    if (xp > FALL) introSeq?.end();
    const iv = introSeq ? introSeq.update(time, camera, look) : null;
    introBusy = !!iv?.busy;

    // the face: falls during the opening, comes back together over the core for contact
    const rebuild = passed(y, contactA, formB);
    const intro = reduce || introSeq ? 1 : MathUtils.clamp((time - 0.15) / 2.6, 0, 1);
    const fallOpen = reduce ? (xp >= FALL + 0.15 ? 1 : 0) : MathUtils.clamp((xp - FALL) / 0.3, 0, 1);
    // (reduced motion: it only changes places)
    const apart = foot && !reduce ? (y < outB ? passed(y, outA, outB) : 1 - passed(y, backA, backB)) : 0;
    const fall = rebuild > 0 ? Math.max(1 - rebuild, apart) : fallOpen;
    facePos.copy(rebuild > 0 ? CORE_FACE : FACE);
    // (in the middle, over where the board forms, by the time it comes apart)
    const kh = 1 - MathUtils.smoothstep(xp, 0.085, 0.2);
    const ko = kh * (iv ? iv.offset : 1);
    // at the contact the board fades into the background, leaving only the face as it comes back together; the picture
    // has moved over to the face's place by the time it forms
    const faceOnly = passed(y, clearA, clearB);
    const atEnd = rebuild > 0 && !inGap() ? between(y, contactB, endB) : 0, cy = contactNow(y);
    const shiftX = faceOnly > 0 ? MathUtils.lerp(contactX, endX, atEnd) * faceOnly : offX * ko + listOffX * listW;
    const shiftY = faceOnly > 0 ? MathUtils.lerp(cy, endY, atEnd) * faceOnly : offY * ko;
    camera.setViewOffset(innerWidth, innerHeight, shiftX, shiftY, innerWidth, innerHeight);
    // (at the contact it forms where it will be, however far the picture has been shifted)
    if (rebuild > 0) holdFace(y < contactB ? whole.contact : null, shiftX - contactX, cy - shiftY);
    else holdFace(fallOpen > 0 && fallOpen < 1 ? whole.open : null, 0, 0);
    lookK += ((iv ? iv.look : 1) - lookK) * (1 - Math.exp(-dt * 1.2));
    look2.set(look.x * (1 - fall) * lookK, look.y * (1 - fall) * lookK);
    holo.uniforms.uAlone.value = rebuild > 0 ? 1 : 0;
    holo.update({ time: reduce ? 0 : time, intro, fall, look: look2 });
    // the points react to the mouse's trail (see trail.ts)
    fadeTrail(dt, camera);
    const lens = Math.tan(MathUtils.degToRad(camera.fov / 2));
    // (the face as large on screen as in the opening, 7.6 away through the same lens, has a reach of 1)
    LENS.uPx.value = view.renderer.domElement.height / (2 * lens);
    TRAIL.uReach.value = introBusy ? 1 : MathUtils.clamp((7.6 * 0.344 * (holo.uniforms.uGrow.value as number)) / (camera.position.distanceTo(facePos) * lens), 0.2, 1);
    holo.uniforms.uStir.value = reduce ? 0 : 1;
    // the board forms where the points have landed, a little ahead of them; its last edge fills in as the camera
    // rises over it. Shadows come in once it stands.
    if (!reduce) {
      const reach = holo.reach(fallOpen), w = BUILD.uBuildW.value;
      const front = reach < 0 ? -w : reach + w * 0.55;
      BUILD.uBuildR.value = fallOpen >= 1 ? BUILD_DONE : MathUtils.lerp(front, 112, MathUtils.smoothstep(fallOpen, 0.9, 1));
      sun.shadow.intensity = MathUtils.smoothstep(fallOpen, 0.86, 1);
    }
    // before the first point lands there is no board at all: it is not drawn (nor its shadows), which keeps
    // the intro and the face light to render; nor once it has faded away for the contact
    board.group.visible = BUILD.uBuildR.value > -BUILD.uBuildW.value + 0.01 && faceOnly < 0.999;

    // while the face is shown up close (the intro, the opening, the contact) the glow is softer, so the face
    // stays sharp enough to be recognised
    const faceUp = Math.max(1 - MathUtils.smoothstep(xp, 0.06, 0.2), rebuild);
    // (and among the districts, or the projects' own white parts would lose their shape)
    bloom.strength = 0.85 - 0.55 * faceUp - 0.57 * MathUtils.smoothstep(xp, 0.2, 0.36) * (1 - faceUp) - 0.12 * MathUtils.smoothstep(xp, 0.55, 0.62) * (1 - MathUtils.smoothstep(xp, 0.92, 0.97));
    // the board stays in fog until the face starts to fall
    const fallen = day ? MathUtils.smoothstep(xp, 0.1, 0.24) : MathUtils.smoothstep(xp, 0.12, 0.32);
    let fogD = MathUtils.lerp(0.13, 0.02, fallen);
    // high above the board the fog thins out, so the whole board is seen clearly (and in daylight it is thinner from
    // then on: a pale haze hides more than a dark one)
    const aloft = MathUtils.smoothstep(height, 20, 90);
    board.setAloft(1 + 1.4 * aloft, MathUtils.smoothstep(height, 13, 28) * Math.atan2(height, Math.hypot(camera.position.x - camLook.x, camera.position.z - camLook.z)) * 0.85);
    const far = Math.max(height, camera.position.distanceTo(CORE_FACE));
    fogD = MathUtils.lerp(day ? fogD * MathUtils.lerp(1, 0.45, fallen) : fogD, 0.17 / far, MathUtils.smoothstep(height, 13, 40));
    // and at the contact it closes in completely: the board is gone, the face is alone on the background
    fogD = MathUtils.lerp(fogD, 0.6, faceOnly);
    fog.density = fogD;
    board.setFog(fogD);
    // the horizon glow comes up as the face falls; in the opening the background stays plain behind the face,
    // and again at the contact
    const glow = MathUtils.smoothstep(xp, 0.15, 0.4) * (1 - faceOnly);
    sky.uniforms.uGlow.value = glow;
    fog.color.copy(bg).lerp(haze, glow);
    board.setFogColor(fog.color);
    sky.mesh.position.copy(camera.position);
    // shadows follow what the camera looks at
    sun.target.position.set(camLook.x, B, camLook.z);
    sun.position.set(camLook.x + 12, B + 29, camLook.z + 10);
    // and cover more of the board the higher the camera is
    const ext = MathUtils.clamp(height * 1.4, 30, 100), sc = sun.shadow.camera;
    if (sc.right !== ext) { Object.assign(sc, { left: -ext, right: ext, top: ext, bottom: -ext, far: 60 + ext }); sc.updateProjectionMatrix(); }
    // timeline milestones light up along the bus; the processor in view glows
    board.setPath(MathUtils.clamp((y - pathA) / (pathB - pathA), 0, 1) * 6.2);
    const pr = (y - prinA) / (prinB - prinA);
    board.setFocus(pr >= 0 && pr <= 1 ? Math.min(2, Math.floor(pr * 3)) : -1, 0.5 + 0.5 * Math.sin(time * 3));
    // (the project it goes round keeps its face to the camera, all the way)
    if (round) {
      const from = Math.abs(xp - panelKeys[1]);
      board.face(round.slug, camera.position, around ? (1 - MathUtils.smoothstep(from, 0.042, 0.06)) * (1 - listW) : 0);
    }
    if (board.group.visible) board.tick(reduce ? 0 : dt, reduce ? 0 : time);

    holo.uniforms.uVis.value = iv ? iv.holo : 1;
    holo.points.visible = (holo.uniforms.uVis.value as number) > 0;

    // reading: the board out of focus from the projects to "about"; a project pointed at in the list comes into focus
    const blurIn = MathUtils.smoothstep(y, readA - innerHeight * 0.85, readA - innerHeight * 0.1);
    // (it clears as the board fades away for the contact, so the face comes back sharp)
    const blurOut = 1 - (reduce ? faceOnly : MathUtils.smoothstep(y, MathUtils.lerp(clearA, clearB, 0.3), clearB));
    const bo = Math.min(blurIn, blurOut) * (1 - listW);
    if (Math.abs(bo - blurO) > 0.002) {
      blurO = bo;
      blur.style.opacity = bo.toFixed(3);
      blur.style.visibility = bo < 0.005 ? "hidden" : "visible";
    }
    // which district is under the pointer: its ring lights up and the cursor says it can be opened
    // (only where the board is seen in focus: not behind the reading, nor at the contact)
    let over: string | null = null;
    if (pointer && !dive && bo < 0.5 && faceOnly <= 0) {
      ndc.set((pointer.x / innerWidth) * 2 - 1, -(pointer.y / innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(targets, false)[0];
      over = hit ? openable.find((p) => p.target === hit.object)!.slug : null;
    }
    if (over !== hovered) { hovered = over; document.documentElement.classList.toggle("over-district", !!over); }

    for (const s of phases) {
      // (the closing words wait for the camera to be all but there)
      const fade = s.a > 0.9 ? 0.015 : 0.035;
      const inn = s.a <= 0 ? 1 : MathUtils.smoothstep(xp, s.a - fade, s.a);
      const out = 1 - MathUtils.smoothstep(xp, s.b, s.b + fade);
      // the hero and its hint wait for the intro
      const waits = !!iv && (s.el === heroEl || s.el === hintEl);
      const o = Math.min(inn, out) * (iv && waits ? iv.hero : 1);
      setVis(s.el, o, (1 - o) * 14, waits && s.el === heroEl && inn * out > 0.02);
    }
    // the project the camera stops at (or the one pointed at in the list): its way to the processor lights up, and
    // the others go quiet meanwhile
    // (and those the drive does not stop at stay quiet all along it), until the end, when every way lights up and the
    // empty lots show where the next projects go
    const passing = MathUtils.smoothstep(xp, 0.55, 0.6) * (1 - MathUtils.smoothstep(xp, 0.92, 0.97));
    const all = MathUtils.smoothstep(xp, 0.95, 1) * (1 - blurIn);
    board.setFinale(all, reduce ? 1 : 0.8 + 0.2 * Math.sin(time * 2.4));
    const shownAt = Math.max(listW, ...panelKeys.map((k) => near(xp, k)));
    for (const d of districts) {
      const i = tour.indexOf(d), at = Math.max(i < 0 ? 0 : near(xp, panelKeys[i]), d.slug === listSlug ? listW : 0);
      board.setRoute(d.slug, Math.max(at, all));
      board.light(d.slug, d.slug === hovered || d.slug === listSlug ? 2.2 : 1 - 0.78 * Math.max(shownAt - at, i < 0 ? passing * (1 - listW) : 0));
    }
    // the dock steps aside for as long as the tour is on the screen (see the CSS)
    if (xp > 0.12 !== touring) document.documentElement.classList.toggle("on-tour", (touring = !touring));
    for (const p of panels) {
      // each panel holds for a while, then gives way before the next stop (the window narrows with more stops,
      // so it is gone by the halfway point and two panels never show at once)
      const o = 1 - MathUtils.smoothstep(Math.abs(xp - p.key), 0.036 * panelFit, 0.055 * panelFit);
      setVis(p.el, o, (1 - o) * 16);
    }
    // a board fully out of focus behind still text does not need drawing: the last frame stays under the blur
    if (redraw > 0) redraw--;
    else if (bo > 0.995 && idle && !introBusy) return;
    view.render(board.group.visible && sun.shadow.intensity > 0);
  }
  // the intro samples the name's letters: their font must be in
  if (introSeq) await document.fonts.ready;
  await view.warmUp();
  // reduced motion: a short opening with the still face; the rest of the page cuts between views
  if (reduce) root.classList.add("xp-short");
  // the opening grows tall once it is live; anyone already further down keeps their place
  const before = root.offsetHeight, wasY = scrollY;
  root.classList.add("xp-live");
  measureHero();
  // (someone still reading a hero taller than the screen stays in it)
  if (wasY > Math.max(40, spill)) scrollTo({ top: wasY + root.offsetHeight - before, behavior: "instant" });
  document.documentElement.classList.add("story-live");
  resize();
  y = targetY = scrollY;
  wakeUntil = performance.now() + 3000;
  // (the bust stands beside the hero's text: without the intro's wait, its lines may still change with their font)
  if (!introSeq) document.fonts.ready.then(() => { resize(); wakeUntil = performance.now() + 3000; });
  requestAnimationFrame(frame);
}
