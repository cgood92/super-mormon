import { defineConfig, type Plugin } from "vite";
import { adminDevPlugin } from "./src/dev/admin-plugin";

const base = process.env.VITE_BASE_PATH || "/";
const buildId =
  process.env.VITE_BUILD_ID ||
  process.env.GITHUB_SHA ||
  Date.now().toString(36);

function versionManifestPlugin(version: string): Plugin {
  return {
    name: "version-manifest",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: `${JSON.stringify({ buildId: version })}\n`,
      });
    },
  };
}

export default defineConfig({
  base,
  define: {
    __APP_BUILD_ID__: JSON.stringify(buildId),
  },
  server: { hmr: false },
  plugins: [adminDevPlugin(base), versionManifestPlugin(buildId)],
  build: {
    manifest: "scene-manifest.json",
    rolldownOptions: {
      input: {
        game: "index.html",
        cast: "tools/cast/index.html",
        roster: "roster.html",
        variety: "variety.html",
        mormon: "mormon.html",
      },
      output: {
        codeSplitting: {
          groups: [{ name: "three", test: /[\\/]node_modules[\\/]three[\\/]/ }],
        },
      },
    },
  },
});
