import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { helpPictures } from "./scripts/help-pictures.mts";

export default defineConfig({
  plugins: [react()],
  define: { __HELP_PICTURES__: JSON.stringify(helpPictures()) },
  test: {
    environment: "jsdom",
    globals: true,
    pool: 'forks',
    poolOptions: { forks: { execArgv: ['--no-experimental-webstorage'] } },
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
