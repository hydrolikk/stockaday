import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname) } },
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"], environment: "node",
    // Imports "next/headers" without an extension, which Node alone refuses.
    server: { deps: { inline: ["@neon/auth"] } },
  },
});
