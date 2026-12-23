// A small terminal: a quick way around the site for people who like typing.
const DATA = {
  pt: {
    help: [
      ["ajuda", "mostra esta lista"], ["sobre", "quem eu sou"], ["projetos", "lista os projetos"], ["abrir <app>", "abre netdoctor, citizen ou ev"],
      ["contato", "e-mail, WhatsApp e redes"], ["cv", "baixa o currículo em PDF"], ["tema", "alterna claro e escuro"], ["idioma", "muda para o inglês"], ["limpar", "limpa a tela"],
    ],
    about: "Bruno Strapazzon. Estudo Ciência da Computação na FIAP (2026–2029), como bolsista pelo ENEM, e trabalho com suporte de TI desde out. 2023. Faço automação e IA aplicada em Python que dá para conferir.",
    unknown: (c: string) => `Comando não encontrado: ${c}. Digite ajuda.`,
    opening: (a: string) => `Abrindo ${a}…`, noapp: "Apps: netdoctor, citizen, ev.",
    projects: "Projetos:", cv: "/cv/Bruno-Strapazzon-Curriculo.pdf", other: "/en/", cmds: { help: "ajuda", about: "sobre", projects: "projetos", open: "abrir", contact: "contato", cv: "cv", theme: "tema", lang: "idioma", clear: "limpar" },
  },
  en: {
    help: [
      ["help", "shows this list"], ["about", "who I am"], ["projects", "lists the projects"], ["open <app>", "opens netdoctor, citizen or ev"],
      ["contact", "email, WhatsApp and profiles"], ["cv", "downloads the PDF resume"], ["theme", "toggles light and dark"], ["lang", "switches to Portuguese"], ["clear", "clears the screen"],
    ],
    about: "Bruno Strapazzon. I study Computer Science at FIAP (2026–2029) on an ENEM scholarship and have worked in IT support since Oct 2023. I build automation and applied AI in Python that you can check.",
    unknown: (c: string) => `Command not found: ${c}. Type help.`,
    opening: (a: string) => `Opening ${a}…`, noapp: "Apps: netdoctor, citizen, ev.",
    projects: "Projects:", cv: "/cv/Bruno-Strapazzon-Resume.pdf", other: "/", cmds: { help: "help", about: "about", projects: "projects", open: "open", contact: "contact", cv: "cv", theme: "theme", lang: "lang", clear: "clear" },
  },
};

export function init(root: HTMLElement) {
  const box = root.querySelector<HTMLElement>(".term")!;
  const lang = (box.dataset.lang as "pt" | "en") ?? "pt";
  const d = DATA[lang];
  const out = box.querySelector<HTMLElement>(".term-out")!;
  const form = box.querySelector<HTMLFormElement>(".term-form")!;
  const input = form.querySelector<HTMLInputElement>("input")!;
  const hist: string[] = [];
  let hi = 0;
  const links = [...document.querySelectorAll<HTMLAnchorElement>(".row-link")].map((a) => ({ title: a.querySelector(".row-title")?.textContent?.trim() ?? "", href: a.href }));
  const cvLink = document.querySelector<HTMLAnchorElement>('a[type="application/pdf"]')?.href ?? d.cv;
  const contact = {
    mail: document.querySelector<HTMLAnchorElement>('a[href^="mailto:"]')?.href ?? "",
    wa: document.querySelector<HTMLAnchorElement>('a[href*="wa.me"]')?.href ?? "",
    li: document.querySelector<HTMLAnchorElement>('a[href*="linkedin.com"]')?.href ?? "",
    gh: document.querySelector<HTMLAnchorElement>('a[href^="https://github.com/brunostrapazzon"]')?.href ?? "",
  };
  const line = (html: string, cls = "") => { const p = document.createElement("p"); if (cls) p.className = cls; p.innerHTML = html; out.append(p); out.scrollTop = out.scrollHeight; };
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const a = (href: string, text: string) => `<a class="link" href="${esc(href)}" rel="noopener">${esc(text)}</a>`;
  const C = d.cmds;

  function run(raw: string) {
    const [cmd, ...args] = raw.trim().toLowerCase().split(/\s+/);
    line(`<span class="term-ps">$</span> ${esc(raw)}`, "term-echo");
    if (!cmd) return;
    if (cmd === C.help || cmd === "help" || cmd === "ajuda") line(d.help.map(([c, w]) => `<b>${esc(c)}</b>  ${esc(w)}`).join("<br>"));
    else if (cmd === C.about || cmd === "whoami") line(esc(d.about));
    else if (cmd === C.projects || cmd === "ls") line(`${d.projects}<br>${links.map((l) => a(l.href, l.title)).join("<br>")}`);
    else if (cmd === C.open || cmd === "open") {
      const app = ({ netdoctor: "netdoctor", citizen: "citizen", "citizen-assist-ai": "citizen", ev: "ev", "ev-chargeops": "ev" } as Record<string, string>)[args[0] ?? ""];
      if (app) { line(esc(d.opening(app))); dispatchEvent(new CustomEvent("app:open", { detail: app })); } else line(d.noapp);
    } else if (cmd === C.contact) line([a(contact.mail, contact.mail.replace("mailto:", "")), a(contact.wa, "WhatsApp"), a(contact.li, "LinkedIn"), a(contact.gh, "GitHub")].join("<br>"));
    else if (cmd === C.cv) { line(a(cvLink, "PDF")); location.href = cvLink; }
    else if (cmd === C.theme) document.querySelector<HTMLButtonElement>("[data-theme-toggle]")?.click();
    else if (cmd === C.lang) location.href = d.other;
    else if (cmd === C.clear || cmd === "clear" || cmd === "cls") out.textContent = "";
    else if (cmd === "sudo") line(lang === "pt" ? "Boa tentativa." : "Nice try.");
    else line(esc(d.unknown(cmd)), "term-err");
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); const v = input.value; if (v.trim()) hist.push(v); hi = hist.length; run(v); input.value = ""; });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp" && hi > 0) { input.value = hist[--hi]; e.preventDefault(); }
    if (e.key === "ArrowDown") { hi = Math.min(hist.length, hi + 1); input.value = hist[hi] ?? ""; e.preventDefault(); }
  });
}
