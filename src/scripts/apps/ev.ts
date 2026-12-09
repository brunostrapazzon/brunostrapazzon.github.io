// EV ChargeOps simulation: a month of charging sessions in a building, made-up data.
// Readings that make no physical sense are blocked before the bill is split.
interface S { id: number; apt: string; min: number; kwh: number; kw: number; bad?: string; flag?: string }
const APTS = ["101", "102", "201", "202", "301", "302", "401", "402"];
const MAX_KW = 7.4;           // the building's charger
const TARIFA = 0.95;          // made-up tariff, R$ per kWh

function month(withBad: boolean, seed: number): S[] {
  let s = seed >>> 0;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const out: S[] = [];
  for (let i = 0; i < 48; i++) {
    const min = Math.round(40 + r() * 320);
    const kw = 5.6 + r() * 1.5;
    out.push({ id: i + 1, apt: APTS[Math.floor(r() * APTS.length)], min, kwh: +(kw * min / 60).toFixed(1), kw });
  }
  if (withBad) {
    const pick = () => out[Math.floor(r() * out.length)];
    const a = pick(); a.kwh = +(a.kwh * 3.2).toFixed(1); a.bad = "spike";
    const b = pick(); b.min = 2; b.bad = "short";
    const c = pick(); c.kwh = +(c.kwh * 0.12).toFixed(1); c.bad = "stuck";
  }
  for (const x of out) x.kw = x.kwh / (x.min / 60);
  return out;
}

// physical limit first, then a robust z-score of the average power (median and MAD)
function check(list: S[]) {
  const kws = list.map((x) => x.kw).sort((a, b) => a - b);
  const med = kws[Math.floor(kws.length / 2)];
  const mad = [...kws].map((k) => Math.abs(k - med)).sort((a, b) => a - b)[Math.floor(kws.length / 2)] || 0.1;
  for (const x of list) {
    const z = (0.6745 * (x.kw - med)) / mad;
    if (x.kw > MAX_KW * 1.1) x.flag = "over";
    else if (Math.abs(z) > 3.5) x.flag = "odd";
  }
}

let fmt = (v: number, d = 1) => v.toFixed(d);

const T = {
  pt: {
    split: "Conta dividida", apt: "Apto", kwh: "kWh", value: "Valor", blocked: "Medições barradas", none: "Nenhuma medição barrada neste mês.",
    over: (x: S) => `Sessão ${x.id}, apto ${x.apt}: ${fmt(x.kwh)} kWh em ${x.min} min dá ${fmt(x.kw)} kW, acima do carregador (${fmt(MAX_KW)} kW).`,
    odd: (x: S) => `Sessão ${x.id}, apto ${x.apt}: ${fmt(x.kwh)} kWh em ${x.min} min, potência média de ${fmt(x.kw)} kW, muito fora do padrão do mês.`,
    chart: "Cada ponto é uma recarga: duração no eixo horizontal, energia no vertical. Em vermelho, as barradas.",
    total: (n: number, v: string) => `${n} recargas válidas, total de R$ ${v}.`,
  },
  en: {
    split: "Split bill", apt: "Apt", kwh: "kWh", value: "Amount", blocked: "Blocked readings", none: "No readings blocked this month.",
    over: (x: S) => `Session ${x.id}, apt ${x.apt}: ${fmt(x.kwh)} kWh in ${x.min} min means ${fmt(x.kw)} kW, above the charger’s ${fmt(MAX_KW)} kW.`,
    odd: (x: S) => `Session ${x.id}, apt ${x.apt}: ${fmt(x.kwh)} kWh in ${x.min} min, an average of ${fmt(x.kw)} kW, far outside this month’s pattern.`,
    chart: "Each dot is a charging session: duration across, energy up. Blocked ones in red.",
    total: (n: number, v: string) => `${n} valid sessions, R$ ${v} in total.`,
  },
};

export function init(root: HTMLElement) {
  const box = root.querySelector<HTMLElement>(".ev")!;
  const lang = (box.dataset.lang as "pt" | "en") ?? "pt";
  const t = T[lang];
  const out = box.querySelector<HTMLElement>(".ev-out")!;
  const bad = box.querySelector<HTMLInputElement>("[data-ev-bad]")!;
  fmt = (v: number, d = 1) => v.toLocaleString(lang === "pt" ? "pt-BR" : "en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const money = (v: number) => v.toLocaleString(lang === "pt" ? "pt-BR" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let seed = 7;

  function render() {
    const list = month(bad.checked, seed);
    check(list);
    const ok = list.filter((x) => !x.flag), no = list.filter((x) => x.flag);
    // chart
    const W = 520, H = 220, P = 28;
    const maxMin = 380, maxKwh = Math.max(50, ...list.map((x) => x.kwh)) * 1.05;
    const dots = list.map((x) => {
      const cx = P + (x.min / maxMin) * (W - P * 1.5), cy = H - P - (x.kwh / maxKwh) * (H - P * 1.6);
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${x.flag ? 6 : 4.5}" class="${x.flag ? "dot-bad" : "dot-ok"}"><title>${fmt(x.kwh)} kWh, ${x.min} min</title></circle>`;
    }).join("");
    const limit = `<line x1="${P}" y1="${H - P}" x2="${P + (W - P * 1.5)}" y2="${(H - P - ((MAX_KW * maxMin / 60) / maxKwh) * (H - P * 1.6)).toFixed(1)}" class="ev-limit" />`;
    // bill
    const per = new Map<string, number>();
    for (const x of ok) per.set(x.apt, (per.get(x.apt) ?? 0) + x.kwh);
    const rows = APTS.filter((a) => per.has(a)).map((a) => `<tr><td>${a}</td><td>${fmt(per.get(a)!)}</td><td>R$ ${money(per.get(a)! * TARIFA)}</td></tr>`).join("");
    const total = ok.reduce((s, x) => s + x.kwh, 0) * TARIFA;
    out.innerHTML = `
      <figure class="ev-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t.chart}"><line x1="${P}" y1="${H - P}" x2="${W - 8}" y2="${H - P}" class="ev-axis"/><line x1="${P}" y1="8" x2="${P}" y2="${H - P}" class="ev-axis"/>${limit}${dots}</svg><figcaption>${t.chart}</figcaption></figure>
      <div class="ev-cols">
        <div><h3>${t.split}</h3><table class="ev-table"><thead><tr><th>${t.apt}</th><th>${t.kwh}</th><th>${t.value}</th></tr></thead><tbody>${rows}</tbody></table><p class="ev-total">${t.total(ok.length, money(total))}</p></div>
        <div><h3>${t.blocked}</h3>${no.length ? `<ul class="ev-blocked">${no.map((x) => `<li>${x.flag === "over" ? t.over(x) : t.odd(x)}</li>`).join("")}</ul>` : `<p>${t.none}</p>`}</div>
      </div>`;
  }
  box.querySelector("[data-ev-run]")!.addEventListener("click", () => { seed = (seed * 48271) % 2147483647; render(); });
  bad.addEventListener("change", render);
  render();
}
