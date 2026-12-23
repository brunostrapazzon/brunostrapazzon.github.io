import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://brunostrapazzon.dev",
  trailingSlash: "always",
  build: { format: "directory", inlineStylesheets: "always" },
  compressHTML: true,
  devToolbar: { enabled: false },
});
