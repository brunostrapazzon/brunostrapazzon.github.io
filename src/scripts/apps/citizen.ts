// Citizen Assist AI in the browser: a faithful port of the project's search (src/core/busca.py),
// with the same weights and thresholds, over the project's knowledge base (CC BY 4.0).
interface Rec {
  id: string; tema: string; titulo: string; pergunta: string; palavras_chave: string[]; resumo: string; orientacao: string;
  passos: string[]; fonte: { nome: string; url: string }; data_verificacao: string; aviso?: string;
}
const PESOS: Record<string, number> = { titulo: 3, palavras_chave: 3, pergunta: 2, resumo: 1, orientacao: 1 };
const PESO_REFERENCIA = 2, FATOR_CORRECAO = 0.7, SEMELHANCA_MINIMA = 0.8, COBERTURA_MINIMA = 0.5, COBERTURA_ALTA = 0.6;
const CONFIANCA_MINIMA = 0.35, CONFIANCA_ALTA = 0.6, MARGEM_AMBIGUIDADE = 0.8, LIMITE = 5;
const STOP = new Set(`a o as os um uma uns umas de da do das dos em no na nos nas ao aos à às
para pra pro por pelo pela pelos pelas com sem e ou que qual quais como onde
quando quem eu meu minha meus minhas me mim voce voces se seu sua seus suas
lhe isso isto esse essa este esta sobre quero queria preciso precisa gostaria
saber posso pode podem devo faco faz fazer ter tem tenho ja nao sim mais muito
ser sao e esta estou foi vai vou ha hoje agora oi ola bom dia tarde noite
obrigado obrigada favor ajuda ajudar`.split(/\s+/));

const normalizar = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).join(" ");
function radical(t: string) {
  if (t.length <= 4) return t;
  for (const [suf, troca] of [["coes", "cao"], ["soes", "sao"], ["oes", "ao"], ["aes", "ao"], ["ais", "al"], ["eis", "el"], ["ns", "m"]]) {
    if (t.endsWith(suf)) return t.slice(0, -suf.length) + troca;
  }
  return t.endsWith("s") ? t.slice(0, -1) : t;
}
const tokenizar = (s: string) => normalizar(s).split(" ").filter((t) => t && !STOP.has(t)).map(radical);

// difflib.SequenceMatcher(None, a, b).ratio(), Ratcliff/Obershelp
function matches(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  let best = 0, ai = 0, bj = 0;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
    let k = 0;
    while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k++;
    if (k > best) { best = k; ai = i; bj = j; }
  }
  if (!best) return 0;
  return best + matches(a.slice(0, ai), b.slice(0, bj)) + matches(a.slice(ai + best), b.slice(bj + best));
}
const ratio = (a: string, b: string) => (2 * matches(a, b)) / (a.length + b.length);

type Status = "encontrado" | "ambiguo" | "baixa_confianca" | "sem_resultado";
interface Hit { id: string; pontuacao: number; confianca: number; cobertura: number }

export function motor(regs: Rec[]) {
  const postings = new Map<string, Map<string, number>>();
  for (const r of regs) for (const [campo, peso] of Object.entries(PESOS)) {
    const v = (r as unknown as Record<string, string | string[]>)[campo];
    for (const texto of Array.isArray(v) ? v : [v]) for (const t of tokenizar(texto)) {
      const docs = postings.get(t) ?? new Map<string, number>();
      docs.set(r.id, Math.max(docs.get(r.id) ?? 0, peso));
      postings.set(t, docs);
    }
  }
  const vocab = [...postings.keys()].sort();
  const N = regs.length;
  const idf = (t: string) => Math.log(1 + N / Math.max(postings.get(t)?.size ?? 0, 1));
  const idfMax = Math.log(1 + N);
  const resolver = (t: string): [string | null, number] => {
    if (postings.has(t)) return [t, 1];
    if (t.length >= 4) {
      let best: string | null = null, br = SEMELHANCA_MINIMA;
      for (const v of vocab) if (v[0] === t[0]) { const r = ratio(t, v); if (r >= br) { br = r; best = v; } }
      if (best) return [best, FATOR_CORRECAO];
    }
    return [null, 0];
  };
  return (consulta: string): { status: Status; hits: Hit[] } => {
    const termos = [...new Set(tokenizar(consulta))];
    if (!termos.length) return { status: "sem_resultado", hits: [] };
    const res = termos.map((t) => resolver(t));
    const total = res.reduce((s, [alvo]) => s + (alvo ? idf(alvo) : idfMax), 0);
    const ideal = PESO_REFERENCIA * total;
    const pts = new Map<string, number>(), info = new Map<string, number>();
    for (const [alvo, f] of res) {
      if (!alvo) continue;
      const w = idf(alvo);
      for (const [rid, peso] of postings.get(alvo)!) {
        pts.set(rid, (pts.get(rid) ?? 0) + f * w * peso);
        info.set(rid, (info.get(rid) ?? 0) + f * w);
      }
    }
    const cands: Hit[] = [...pts.keys()].map((id) => ({ id, pontuacao: pts.get(id)!, confianca: Math.min(1, pts.get(id)! / ideal), cobertura: info.get(id)! / total }));
    cands.sort((a, b) => b.pontuacao - a.pontuacao || a.id.localeCompare(b.id));
    const ok = cands.filter((c) => c.cobertura >= COBERTURA_MINIMA && c.confianca >= CONFIANCA_MINIMA);
    if (!ok.length) return { status: "sem_resultado", hits: [] };
    const near = ok.filter((c) => c.pontuacao >= MARGEM_AMBIGUIDADE * ok[0].pontuacao);
    if (near.length > 1) return { status: "ambiguo", hits: near.slice(0, LIMITE) };
    const sure = ok[0].confianca >= CONFIANCA_ALTA && ok[0].cobertura >= COBERTURA_ALTA;
    return { status: sure ? "encontrado" : "baixa_confianca", hits: ok.slice(0, LIMITE) };
  };
}

const T = {
  pt: {
    you: "Você", bot: "Assistente",
    none: "Não sei responder isso com segurança. A base cobre documentos, serviços públicos e direitos do cidadão; tente perguntar de outro jeito.",
    fail: "Não consegui carregar a base de conhecimento agora. Confira a conexão e pergunte de novo.",
    low: "Não tenho certeza. Talvez seja uma destas orientações:",
    amb: "Encontrei mais de uma orientação parecida. Qual delas?",
    steps: "Passo a passo", source: "Fonte", checked: "verificada em",
    score: (c: number, v: number) => `Confiança ${Math.round(c * 100)}% e cobertura ${Math.round(v * 100)}%`,
  },
  en: {
    you: "You", bot: "Assistant",
    none: "I can’t answer that safely. The knowledge base covers documents, public services and citizens’ rights; try asking another way.",
    fail: "I couldn’t load the knowledge base just now. Check your connection and ask again.",
    low: "I’m not sure. It might be one of these entries:",
    amb: "I found more than one similar entry. Which one?",
    steps: "Step by step", source: "Source", checked: "checked on",
    score: (c: number, v: number) => `Confidence ${Math.round(c * 100)}% and coverage ${Math.round(v * 100)}%`,
  },
};

export function init(root: HTMLElement) {
  const box = root.querySelector<HTMLElement>(".chat")!;
  const t = T[(box.dataset.lang as "pt" | "en") ?? "pt"];
  const log = box.querySelector<HTMLOListElement>(".chat-log")!;
  const form = box.querySelector<HTMLFormElement>(".chat-form")!;
  let regs: Rec[] = [], buscar: ReturnType<typeof motor> | null = null;
  // fetched once, ahead of the first question; a failed try is forgotten, so the next question tries again
  let loading: Promise<void> | null = null;
  const load = () => (loading ??= fetch("/apps/citizen-base.json")
    .then((r) => { if (!r.ok) throw new Error(`citizen-base.json: ${r.status}`); return r.json(); })
    .then((d) => { regs = d.registros; buscar = motor(regs); })
    .catch((e) => { loading = null; throw e; }));
  load().catch(() => {});

  const el = (tag: string, cls?: string, text?: string) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const say = (who: "you" | "bot", body: Node) => {
    const li = el("li", `msg msg-${who}`);
    li.append(el("span", "msg-who", who === "you" ? t.you : t.bot), body);
    log.append(li);
    log.scrollTop = log.scrollHeight;
  };
  const answer = (r: Rec, hit?: Hit) => {
    const d = el("div", "msg-body");
    d.append(el("strong", "", r.titulo), el("p", "", r.orientacao));
    if (r.passos?.length) {
      d.append(el("p", "msg-sub", t.steps));
      const ol = el("ol");
      r.passos.forEach((p) => ol.append(el("li", "", p)));
      d.append(ol);
    }
    const src = el("p", "msg-src");
    const a = el("a", "link", r.fonte.nome) as HTMLAnchorElement;
    a.href = r.fonte.url; a.rel = "noopener"; a.target = "_blank";
    src.append(`${t.source}: `, a, `, ${t.checked} ${r.data_verificacao.split("-").reverse().join("/")}.`);
    d.append(src);
    if (hit) d.append(el("p", "msg-score", t.score(hit.confianca, hit.cobertura)));
    say("bot", d);
  };
  const options = (text: string, hits: Hit[]) => {
    const d = el("div", "msg-body");
    d.append(el("p", "", text));
    const row = el("div", "chat-opts");
    hits.forEach((h) => {
      const r = regs.find((x) => x.id === h.id)!;
      const b = el("button", "chip", r.titulo) as HTMLButtonElement;
      b.type = "button";
      b.addEventListener("click", () => answer(r, h));
      row.append(b);
    });
    d.append(row);
    say("bot", d);
  };
  const ask = async (q: string) => {
    q = q.trim();
    if (!q) return;
    say("you", el("p", "", q));
    try { await load(); } catch { say("bot", el("p", "", t.fail)); return; }
    const r = buscar!(q);
    if (r.status === "encontrado") answer(regs.find((x) => x.id === r.hits[0].id)!, r.hits[0]);
    else if (r.status === "sem_resultado") say("bot", el("p", "", t.none));
    else options(r.status === "ambiguo" ? t.amb : t.low, r.hits);
  };
  form.addEventListener("submit", (e) => { e.preventDefault(); const i = form.elements.namedItem("q") as HTMLInputElement; ask(i.value); i.value = ""; });
  box.querySelectorAll<HTMLButtonElement>("[data-q]").forEach((b) => b.addEventListener("click", () => ask(b.dataset.q!)));
}
