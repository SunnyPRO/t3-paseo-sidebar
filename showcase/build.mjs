// Bundles the real plugin source with a fake Paseo host into showcase/dist (gitignored).
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
mkdirSync(here("dist"), { recursive: true });
await build({
  entryPoints: [here("src/main.tsx")],
  outfile: here("dist/app.js"),
  bundle: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', __DEV__: "false", global: "window" },
  resolveExtensions: [".web.js", ".tsx", ".ts", ".js"],
  nodePaths: [here("node_modules")],
  alias: {
    "@getpaseo/plugin/client/ui": here("src/paseo-ui.tsx"),
    "@getpaseo/plugin/client": here("src/paseo-client.ts"),
    "react-native": here("node_modules/react-native-web"),
    react: here("node_modules/react"),
    "react-dom": here("node_modules/react-dom"),
    "@tanstack/react-query": here("node_modules/@tanstack/react-query"),
    zod: here("node_modules/zod"),
  },
  logLevel: "warning",
});
writeFileSync(
  here("dist/index.html"),
  '<!doctype html><meta charset="utf-8"><title>T3 Paseo Sidebar showcase</title><body><div id="root"></div><script src="app.js"></script></body>',
);
