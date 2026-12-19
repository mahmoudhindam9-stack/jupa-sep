import { defineConfig, type Plugin } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { fileURLToPath } from "url";
import { transformCssForLegacyBrowsers } from "../src/shared/utils/legacyCssCompat.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");

function legacyBrowserCssCompatPlugin(): Plugin {
  return {
    name: "restocash-legacy-browser-css-compat",
    apply: "build",
    enforce: "post",
    transform(code, id) {
      const cleanId = id.split("?")[0];
      if (!cleanId.endsWith(".css")) return null;
      if (
        !code.includes("oklch(") &&
        !code.includes("oklab(") &&
        !code.includes("color-mix(") &&
        !code.includes("in oklab") &&
        !code.includes("in oklch")
      ) {
        return null;
      }
      return {
        code: transformCssForLegacyBrowsers(code),
        map: null,
      };
    },
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === "asset" && item.fileName.endsWith(".css")) {
          const source =
            typeof item.source === "string"
              ? item.source
              : Buffer.from(item.source).toString("utf8");
          item.source = transformCssForLegacyBrowsers(source);
        }
      }
    },
  };
}

const REAL_SUPABASE_URL = "https://myqtvbfibvgxkqwxvuru.supabase.co";
const REAL_SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im15cXR2YmZpYnZneGtxd3h2dXJ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ4MjY0NjgsImV4cCI6MjEwMDQwMjQ2OH0.LDFW826N2GRzG9WnLHgYxoeOcTkDOeLjTiFK6aQ-BSE";

// Browser builds (web and Windows EXE) use the production Vercel reverse proxy.
const VERCEL_SUPABASE_PROXY_URL = "https://juba-aug.vercel.app";

function isPlaceholderUrl(val?: string) {
  if (!val) return true;
  const v = val.trim().toLowerCase();
  return (
    (!v.startsWith("http://") && !v.startsWith("https://")) ||
    v.includes("your-project-id") ||
    v.includes("your_project") ||
    v.includes("example.com") ||
    v.includes("placeholder")
  );
}

function isPlaceholderKey(val?: string) {
  if (!val) return true;
  const v = val.trim();
  return !v.startsWith("eyJ") && !v.startsWith("sb_publishable_") && !v.startsWith("sb_secret_");
}

// Keep browser traffic behind Vercel. The server-side SUPABASE_URL remains the direct
// Supabase integration URL, so Vercel forwards application requests to the existing database.
process.env.VITE_SUPABASE_URL = VERCEL_SUPABASE_PROXY_URL;
if (isPlaceholderUrl(process.env.SUPABASE_URL)) {
  process.env.SUPABASE_URL = REAL_SUPABASE_URL;
}
if (isPlaceholderKey(process.env.VITE_SUPABASE_ANON_KEY)) {
  process.env.VITE_SUPABASE_ANON_KEY = REAL_SUPABASE_ANON_KEY;
}
if (isPlaceholderKey(process.env.VITE_SUPABASE_PUBLISHABLE_KEY)) {
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = REAL_SUPABASE_ANON_KEY;
}

export default defineConfig(({ command }) => ({
  root: projectRoot,
  plugins: [
    tanstackStart({
      ...(command === "build"
        ? {
            router: {
              codeSplittingOptions: {
                defaultBehavior: [],
              },
            },
            spa: {
              enabled: true,
              prerender: {
                outputPath: "/index",
                crawlLinks: false,
              },
            },
            prerender: {
              enabled: true,
              autoStaticPathsDiscovery: false,
              crawlLinks: false,
              failOnError: false,
            },
          }
        : {}),
    }),
    react(),
    tailwindcss(),
    legacyBrowserCssCompatPlugin(),
  ],
  optimizeDeps: {
    holdUntilCrawlEnd: false,
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@supabase/supabase-js",
    ],
    exclude: [
      "@tanstack/react-start",
      "@tanstack/react-start/client",
      "@tanstack/react-start-client",
      "@tanstack/start-client-core",
      "@tanstack/react-router",
      "@tanstack/router-core",
    ],
  },
  resolve: {
    dedupe: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-router",
      "@tanstack/router-core",
      "@tanstack/react-start",
      "@tanstack/react-start-client",
      "@tanstack/start-client-core",
    ],
    alias: {
      "@": path.resolve(projectRoot, "./src"),
      "node:async_hooks": path.resolve(projectRoot, "./src/shared/services/asyncHooksPolyfill.ts"),
      async_hooks: path.resolve(projectRoot, "./src/shared/services/asyncHooksPolyfill.ts"),
    },
  },
  build: {
    target: ["chrome87", "edge88", "firefox78", "safari14"],
    cssTarget: ["chrome87", "edge88", "firefox78", "safari14"],
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("/xlsx/")) return "vendor-xlsx";
            if (id.includes("/recharts/") || id.includes("/d3-")) return "vendor-charts";
            if (id.includes("/jszip/")) return "vendor-jszip";
            if (id.includes("/@supabase/")) return "vendor-supabase";
            if (id.includes("/lucide-react/")) return "vendor-icons";
          }
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    hmr: false,
    watch: {
      ignored: [
        "**/dist/**",
        "**/installer/**",
        "**/docs/**",
        "**/scripts/**",
        "**/supabase/**",
        "**/traning/**",
        "**/.aistudio/**",
        "**/.git/**",
      ],
    },
  },
  preview: {
    host: "0.0.0.0",
    port: Number(process.env.PORT) || 3000,
    allowedHosts: true,
  },
}));
