import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [{ find: /^core-js\/modules\/.*$/, replacement: fileURLToPath(new URL("./src/empty.js", import.meta.url)) }],
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    // Bez tego testy brałyby twitter-text z polyfillami, czyli nie to, co trafia do programu.
    server: { deps: { inline: ["twitter-text"] } },
  },
});
