import type { Project } from "../types";

const repo = "https://github.com/brunostrapazzon/finbot";
// the eval results the figures come from, pinned to the commit they were read at
const pinned = `${repo}/blob/dbf3c709ed6318bbdce8dc6b1bff1149ea75053b`;

export default {
  slug: "finbot",
  order: 2,
  hue: 192,
  color: "#1FB5D6",
  onColor: "#00222B",
  object: "coins",
  page: true,
  slot: 3,
  themes: ["ia", "dados", "automacao"],
  stack: ["Python", "Claude/Groq/Ollama", "SQLAlchemy", "FastAPI", "MCP"],
  repo,
  pt: {
    title: "finbot",
    context: "Projeto pessoal de 2026, um bot para o Telegram",
    summary: "Assistente de finanças pessoais para o Telegram: a IA entende a pergunta e escolhe a ferramenta, mas toda conta sai de SQL testado e nenhuma mudança vale sem a confirmação do usuário. 496 testes automatizados e evals medidos.",
    headline: "A IA entende a pergunta, o código faz a conta",
    intro:
      "Um bot feito para o Telegram: registra os gastos (Open Finance, extrato OFX ou CSV, ou texto livre no chat), responde perguntas como “quanto gastei com mercado esse mês?”, avisa gastos fora do padrão e prevê o saldo do fim do mês. Cada parte com IA ou com aprendizado de máquina foi medida com evals antes de entrar, e onde uma regra simples ganhou, ficou a regra. Por enquanto, tudo rodou com dados fictícios e um modelo local.",
    notes: [
      { h: "A IA não faz conta", p: "Todos os números saem de consultas SQL testadas. A IA escolhe a ferramenta e redige a resposta, e cada valor em reais que ela escreve é conferido contra o resultado das ferramentas: se um não bater, o bot descarta o texto e usa uma resposta fixa. Pedido de conselho financeiro também recebe uma resposta fixa." },
      { h: "O eval achou um defeito real", p: "Na primeira rodada, só 29% das respostas traziam o valor certo: o bot mandava os valores em centavos, e a IA tinha de converter, ou seja, fazer conta. Com os valores já escritos em reais, o acerto foi para 93% (13 de 14 perguntas), num modelo local (Ollama)." },
      { h: "Nada muda sem o usuário confirmar", p: "Quando a IA propõe uma mudança, como “coloca o limite de mercado em 900”, ela vira uma ação pendente que só executa depois de um toque em Confirmar, e tudo fica numa auditoria. A parte que lê os gastos, por onde um texto malicioso numa descrição chegaria à IA, não tem nenhuma ferramenta que mude dados." },
      { h: "Regra simples quando ela ganha", p: "Para achar gastos fora do padrão, uma regra (valor acima de 4 vezes a referência) teve F1 de 98%, contra 93% de um Isolation Forest. Na previsão do saldo, um método simples errou menos que uma regressão linear. O CI reprova se esses números caírem." },
      { h: "Privacidade antes da IA", p: "Nomes de pessoas, CPF, conta e telefone viram marcadores antes de qualquer chamada à IA, e há testes que falham se um deles chegar ao provedor. O repositório não tem nenhum dado real: testes e evals usam uma base fictícia de 12 meses." },
    ],
    figures: [
      { value: "496", label: "testes automatizados" },
      { value: "13 de 14", label: "respostas com o valor certo no eval com IA local" },
      { value: "98%", label: "de F1 da regra que acha gastos fora do padrão" },
    ],
    proofs: [
      { label: "Os testes rodando no GitHub Actions", href: `${repo}/actions/workflows/ci.yml` },
      { label: "O resultado do eval das respostas", href: `${pinned}/evals/resultados/2026-12-01-respostas-ollama.md` },
      { label: "O eval dos gastos fora do padrão", href: `${pinned}/evals/resultados/2026-12-01-anomalias.md` },
      { label: "As decisões de arquitetura", href: `${repo}/tree/main/docs/adr` },
    ],
    links: [{ label: "Código no GitHub", href: repo, primary: true }],
  },
  en: {
    title: "finbot",
    context: "Personal project from 2026, a bot for Telegram",
    summary: "A personal finance assistant for Telegram: AI understands the question and picks the tool, but every number comes from tested SQL and no change takes effect until the user confirms it. 496 automated tests and measured evals.",
    headline: "AI understands the question, the code does the math",
    intro:
      "A bot made for Telegram: it records spending (Open Finance, OFX or CSV statements, or free text in the chat), answers questions like “how much did I spend on groceries this month?”, flags unusual spending and forecasts the end-of-month balance. Every part that uses AI or machine learning was measured with evals before it went in, and where a simple rule won, the rule stayed. So far, everything has run on fictional data and a local model.",
    notes: [
      { h: "The AI does no math", p: "Every number comes from tested SQL queries. The AI picks the tool and writes the answer, and each amount in reais it writes is checked against the tools’ results: if one doesn’t match, the bot drops the text and uses a fixed answer. Requests for financial advice also get a fixed answer." },
      { h: "The eval found a real bug", p: "In the first run, only 29% of the answers had the right amount: the bot sent amounts in cents, and the AI had to convert them, which means doing math. With the amounts already written in reais, accuracy went to 93% (13 of 14 questions), on a local model (Ollama)." },
      { h: "Nothing changes until the user confirms", p: "When the AI proposes a change, like “set the groceries limit to 900”, it becomes a pending action that runs only after a tap on Confirm, and everything goes into an audit log. The part that reads spending, where malicious text in a description would reach the AI, has no tool that changes data." },
      { h: "A simple rule when it wins", p: "To find unusual spending, a rule (amount above 4 times the reference) scored 98% F1, against 93% for an Isolation Forest. For the balance forecast, a simple method erred less than a linear regression. CI fails if these numbers drop." },
      { h: "Privacy before the AI", p: "People’s names, CPF (Brazil’s taxpayer ID), account and phone numbers become placeholders before any AI call, and there are tests that fail if one of them reaches the provider. The repository has no real data: tests and evals use a fictional 12-month dataset." },
    ],
    figures: [
      { value: "496", label: "automated tests" },
      { value: "13 of 14", label: "answers with the right amount in the eval with a local AI" },
      { value: "98%", label: "F1 for the rule that finds unusual spending" },
    ],
    proofs: [
      { label: "The tests running on GitHub Actions", href: `${repo}/actions/workflows/ci.yml` },
      { label: "The answers eval result", href: `${pinned}/evals/resultados/2026-12-01-respostas-ollama.md` },
      { label: "The unusual spending eval", href: `${pinned}/evals/resultados/2026-12-01-anomalias.md` },
      { label: "The architecture decisions", href: `${repo}/tree/main/docs/adr` },
    ],
    links: [{ label: "Code on GitHub", href: repo, primary: true }],
  },
} satisfies Project;
