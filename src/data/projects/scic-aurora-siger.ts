import type { Project } from "../types";

const repo = "https://github.com/brunostrapazzon/scic-aurora-siger";

export default {
  slug: "scic-aurora-siger",
  order: 6,
  hue: 2,
  color: "#FF5A8F",
  onColor: "#2B0013",
  object: "tree",
  page: false,
  themes: ["algoritmos", "dados"],
  stack: ["Python"],
  repo,
  pt: {
    title: "SCIC Aurora Siger",
    context: "Trabalho da FIAP em 2026, em equipe de 3",
    summary: "O Sistema de Comunicação Interplanetária da Colônia, protótipo para a missão Aurora Siger: análise de latência, previsão, priorização de alertas com heap e busca por prefixo com trie, com dados simulados, em Python.",
    headline: "",
    intro: "",
    notes: [],
    links: [{ label: "Repositório", href: repo }],
  },
  en: {
    title: "SCIC Aurora Siger",
    context: "FIAP coursework in 2026, team of 3",
    summary: "The colony’s interplanetary communication system (SCIC), a prototype for the Aurora Siger mission: latency analysis, forecasting, alert prioritization with a heap and prefix search with a trie, on simulated data, in Python.",
    headline: "",
    intro: "",
    notes: [],
    links: [{ label: "Repository", href: repo }],
  },
} satisfies Project;
