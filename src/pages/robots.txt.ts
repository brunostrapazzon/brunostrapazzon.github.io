// ---------- robots.txt ----------
// Search engines and AI search (which cite and link the site) are welcome; crawlers that collect pages to train
// AI models are not. robots.txt is a request, not a lock: the serious crawlers honour it.
import type { APIRoute } from "astro";

const training = [
  "GPTBot", // OpenAI, training
  "ClaudeBot", "anthropic-ai", "Claude-Web", // Anthropic, training
  "Google-Extended", // Google, use in Gemini training (Google Search is not affected)
  "Applebot-Extended", // Apple, use in model training (Apple search is not affected)
  "CCBot", // Common Crawl, the source of many training sets
  "Bytespider", // ByteDance
  "meta-externalagent", "FacebookBot", // Meta, training
  "Amazonbot", // Amazon
  "cohere-ai", "cohere-training-data-crawler", // Cohere
  "Diffbot", "Omgilibot", "Omgili", "ImagesiftBot", "Timpibot", "AI2Bot", "PanguBot", "Kangaroo Bot",
];

export const GET: APIRoute = ({ site }) => {
  const body = [
    ...training.flatMap((ua) => [`User-agent: ${ua}`, "Disallow: /", ""]),
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${new URL("/sitemap.xml", site)}`,
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
