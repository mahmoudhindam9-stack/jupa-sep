import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build as esbuild } from "esbuild";

const rootDir = process.cwd();
const distDir = path.join(rootDir, "dist");
const apiDir = path.join(rootDir, "api");
const vercelOutputDir = path.join(rootDir, ".vercel", "output");
const staticOutDir = path.join(vercelOutputDir, "static");
const functionsOutDir = path.join(vercelOutputDir, "functions");

const SUPABASE_PROXY_ORIGIN = "https://myqtvbfibvgxkqwxvuru.supabase.co";

// Static entries inside dist/ that must NOT be exposed publicly by Vercel.
const EXCLUDED_STATIC_ENTRIES = new Set(["server", "_redirects"]);

const FUNCTION_SPECS = [
  { route: "/api/sync", source: "api/sync.ts", funcSubdir: "api/sync.func" },
  { route: "/api/updates", source: "api/updates.ts", funcSubdir: "api/updates.func" },
  {
    route: "/api/update/manifest",
    source: "api/update/manifest.ts",
    funcSubdir: "api/update/manifest.func",
  },
  {
    route: "/api/update/publish",
    source: "api/update/publish.ts",
    funcSubdir: "api/update/publish.func",
  },
];

function copyStaticDistToVercel() {
  if (!fs.existsSync(distDir)) {
    throw new Error("[build-vercel-output] dist/ directory is missing. Run vite build + build-complete.js first.");
  }

  fs.mkdirSync(staticOutDir, { recursive: true });
  for (const entry of fs.readdirSync(distDir)) {
    if (EXCLUDED_STATIC_ENTRIES.has(entry)) continue;
    const src = path.join(distDir, entry);
    const dest = path.join(staticOutDir, entry);
    fs.cpSync(src, dest, { recursive: true, force: true });
  }

  // Dedicated JSON 404 body so unknown /api/* paths never return SPA index.html
  fs.writeFileSync(
    path.join(staticOutDir, "__api_404.json"),
    JSON.stringify({ ok: false, error: "api-route-not-found" }) + "\n",
    "utf8",
  );
}

async function bundleApiFunctions() {
  for (const spec of FUNCTION_SPECS) {
    const entryPath = path.join(rootDir, spec.source);
    if (!fs.existsSync(entryPath)) {
      throw new Error(`[build-vercel-output] Missing API handler source: ${spec.source}`);
    }

    const funcDir = path.join(functionsOutDir, spec.funcSubdir);
    fs.mkdirSync(funcDir, { recursive: true });
    const outfile = path.join(funcDir, "index.mjs");

    await esbuild({
      entryPoints: [entryPath],
      outfile,
      bundle: true,
      platform: "node",
      target: "node22",
      format: "esm",
      sourcemap: false,
      legalComments: "none",
      logLevel: "warning",
    });

    fs.writeFileSync(
      path.join(funcDir, "package.json"),
      JSON.stringify({ type: "module" }, null, 2) + "\n",
      "utf8",
    );

    // Keep shouldAddHelpers=false so POST /api/update/publish always receives the
    // untouched raw Node IncomingMessage stream for exact HMAC-SHA256 verification.
    fs.writeFileSync(
      path.join(funcDir, ".vc-config.json"),
      JSON.stringify(
        {
          runtime: "nodejs22.x",
          handler: "index.mjs",
          launcherType: "Nodejs",
          shouldAddHelpers: false,
          supportsResponseStreaming: false,
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  }
}

function writeVercelOutputConfig() {
  const noStoreHeaders = {
    "Cache-Control": "no-store, no-cache, must-revalidate",
  };

  const config = {
    version: 3,
    routes: [
      { src: "^/$", headers: noStoreHeaders, continue: true },
      { src: "^/index\\.html$", headers: noStoreHeaders, continue: true },
      { src: "^/build-meta\\.json$", headers: noStoreHeaders, continue: true },
      { src: "^/app-update-manifest\\.json$", headers: noStoreHeaders, continue: true },
      { src: "^/sw\\.js$", headers: noStoreHeaders, continue: true },

      { src: "^/auth/v1/(.*)$", dest: `${SUPABASE_PROXY_ORIGIN}/auth/v1/$1` },
      { src: "^/rest/v1/(.*)$", dest: `${SUPABASE_PROXY_ORIGIN}/rest/v1/$1` },
      { src: "^/storage/v1/(.*)$", dest: `${SUPABASE_PROXY_ORIGIN}/storage/v1/$1` },
      { src: "^/functions/v1/(.*)$", dest: `${SUPABASE_PROXY_ORIGIN}/functions/v1/$1` },
      { src: "^/realtime/v1/(.*)$", dest: `${SUPABASE_PROXY_ORIGIN}/realtime/v1/$1` },
      { src: "^/graphql/v1/(.*)$", dest: `${SUPABASE_PROXY_ORIGIN}/graphql/v1/$1` },

      ...FUNCTION_SPECS.map((spec) => ({
        src: `^${spec.route.replace(/\//g, "\\/")}/?$`,
        dest: spec.route,
      })),

      {
        src: "^/api(?:/.*)?$",
        status: 404,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
        dest: "/__api_404.json",
      },
      { src: "^/server(?:/.*)?$", status: 404 },

      { handle: "filesystem" },

      { src: "^/assets/.*$", status: 404 },
      { src: "^/(?!api(?:/|$)|server(?:/|$)|assets/).*$", dest: "/index.html" },
    ],
  };

  fs.writeFileSync(
    path.join(vercelOutputDir, "config.json"),
    JSON.stringify(config, null, 2) + "\n",
    "utf8",
  );
}

export async function buildVercelOutput() {
  if (!fs.existsSync(apiDir)) {
    throw new Error("[build-vercel-output] Missing root api/ directory.");
  }

  fs.rmSync(vercelOutputDir, { recursive: true, force: true });
  fs.mkdirSync(vercelOutputDir, { recursive: true });

  copyStaticDistToVercel();
  await bundleApiFunctions();
  writeVercelOutputConfig();

  console.log(
    `[build-vercel-output] Generated Vercel Build Output API v3 in .vercel/output (${FUNCTION_SPECS.length} Node 22 functions: ${FUNCTION_SPECS.map((s) => s.route).join(", ")}).`,
  );
}

const isDirectExecution =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  await buildVercelOutput();
}
