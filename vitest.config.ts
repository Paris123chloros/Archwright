import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const mcpSrc = fileURLToPath(new URL("./packages/mcp/src/index.ts", import.meta.url));

export default defineConfig({
  resolve: {
    // Tests exercise source directly, so `npm test` does not depend on a build.
    alias: { "archwright-mcp": mcpSrc },
  },
  test: { include: ["packages/**/test/**/*.test.ts"] },
});
