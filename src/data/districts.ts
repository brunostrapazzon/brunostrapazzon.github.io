// Where each project sits on the circuit board, shared by the home opening and the project pages.
// Every project gets a district. A project with a `slot` keeps it (so its district and its prerendered poster
// stay put when a project is added); the others take the free slots in order. The projects with a page come
// first and are the ones the opening stops at.
import { pageProjects, projects } from "./index";
import { ui, type Lang } from "./i18n";

// the lots along the avenue (see src/scripts/xp/plan.ts), mirrored on it: the first four are the opening's stops,
// left and right in turn on the way to the processor
export const slots: [number, number][] = [[-8, 32], [-8, 0], [8, -16], [8, 16], [8, 32], [-8, -16], [-8, 16], [8, 0]];

const onBoard = [...pageProjects, ...projects.filter((p) => !p.page)].slice(0, slots.length);
const taken = new Set(onBoard.map((p) => p.slot).filter((s) => s !== undefined));
const free = slots.map((_, i) => i).filter((i) => !taken.has(i));
const slotOf = onBoard.map((p) => p.slot ?? free.shift()!);
/** the projects the opening stops at, in the order the camera meets them on its way up the avenue */
export const boardProjects = onBoard.map((p, i) => ({ p, z: slots[slotOf[i]][1] })).filter((o) => o.p.page).sort((a, b) => b.z - a.z).map((o) => o.p);

export const districts = (lang: Lang) =>
  onBoard.map((p, i) => ({
    slug: p.slug, title: p[lang].title, color: p.color, kind: p.object, x: slots[slotOf[i]][0], z: slots[slotOf[i]][1],
    ...(p.page ? { href: `${ui[lang].projectBase}${p.slug}/`, stop: true } : {}),
  }));

/** Projects whose app runs in the page (window id). */
export const appOf: Record<string, string> = { netdoctor: "netdoctor", "citizen-assist-ai": "citizen", "ev-chargeops": "ev" };

/** Labels printed on the board for the story's landmarks after the districts. */
export const landmarks = (lang: Lang) => ({
  principles: lang === "pt"
    ? [{ label: "Regras", color: "#3D63FF" }, { label: "Métricas", color: "#1DB47C" }, { label: "Conferir", color: "#FFC62E" }]
    : [{ label: "Rules", color: "#3D63FF" }, { label: "Metrics", color: "#1DB47C" }, { label: "Checks", color: "#FFC62E" }],
  path: [
    { label: lang === "pt" ? "out 2023" : "Oct 2023", color: "#3D63FF" },
    { label: "2026 FIAP", color: "#3D63FF" },
    { label: "2026 Citizen", color: "#3D63FF" },
    { label: "2026 EV", color: "#3D63FF" },
    { label: "2026 NetDoctor", color: "#3D63FF" },
    { label: lang === "pt" ? "próximo" : "next", color: "#FF5A8F" },
  ],
  core: "Bruno Strapazzon",
});
