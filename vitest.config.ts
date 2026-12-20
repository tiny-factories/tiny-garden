import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    // Tests must never touch a real database or external API.
    env: {
      DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
      DIRECT_URL: "postgresql://test:test@127.0.0.1:1/test",
      SESSION_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
    },
  },
});
