import { defineConfig } from "vitest/config";
import path from "path";

// Vitest 4 removed `environmentMatchGlobs`. The per-glob environment routing is
// now expressed with `test.projects`: most suites run under node, while
// component and app .tsx tests run under jsdom. `extends: true` inherits the
// root `globals`/`setupFiles`/`resolve` into each project.
export default defineConfig({
  test: {
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: [
            "src/**/*.test.ts",
            "src/**/*.test.tsx",
            "scripts/**/*.test.ts",
          ],
          exclude: ["src/components/**", "src/app/**/*.test.tsx"],
        },
      },
      {
        extends: true,
        test: {
          name: "jsdom",
          environment: "jsdom",
          include: [
            "src/components/**/*.test.{ts,tsx}",
            "src/app/**/*.test.tsx",
          ],
        },
      },
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
