import { build, defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import { VitePWA } from "vite-plugin-pwa";
import path from "path";
import fs from "node:fs";
import { helpPictures } from "./scripts/help-pictures.mts";

const alias = { "@": path.resolve(__dirname, "./src") };
const RECORDING_UPLOADS_WORKER = "recording-uploads-sw.js";

// The service worker loads this with importScripts, so it must be one classic
// script. It shares the upload code with the page (src/lib/recording-*.ts).
function recordingUploadsWorker(): Plugin {
  return {
    name: "unihub-recording-uploads-worker",
    apply: "build",
    async generateBundle() {
      const result = await build({
        configFile: false,
        logLevel: "warn",
        // A classic script cannot wait for the German chunk: the worker gets its own small text layer.
        resolve: { alias: [{ find: /^@\/i18n$/, replacement: path.resolve(__dirname, "src/i18n/worker.ts") }, { find: "@", replacement: alias["@"] }] },
        build: {
          write: false,
          minify: true,
          lib: {
            entry: path.resolve(__dirname, "src/sw/recording-uploads.ts"),
            formats: ["iife"],
            name: "UniHubRecordingUploads",
            fileName: () => RECORDING_UPLOADS_WORKER,
          },
        },
      });
      const outputs = (Array.isArray(result) ? result : [result]) as Array<{ output: Array<{ type: string; code?: string }> }>;
      const chunk = outputs[0]?.output.find(item => item.type === "chunk");
      if (!chunk?.code) throw new Error("Recording upload worker did not build");
      this.emitFile({ type: "asset", fileName: RECORDING_UPLOADS_WORKER, source: chunk.code });
    },
  };
}

// Keep classic worker URLs stable while authoring their source in TypeScript.
function classicWorkers(): Plugin {
  const files = ["sw-custom.js", "audio-recorder-worklet.js", "call-media-worklet.js"];
  return {
    name: "unihub-classic-workers",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split("?")[0]?.slice(1);
        if (!name || !files.includes(name)) return next();
        fs.readFile(path.resolve(__dirname, ".worker-dist", name), (error, source) => {
          if (error) return next(error);
          res.setHeader("Content-Type", "application/javascript");
          res.end(source);
        });
      });
    },
    generateBundle() {
      for (const fileName of files) this.emitFile({
        type: "asset", fileName,
        source: fs.readFileSync(path.resolve(__dirname, ".worker-dist", fileName)),
      });
    },
  };
}

// pdf.js's JavaScript image decoders (JPEG 2000, JBIG2), which it imports by
// name from one folder at run time (src/lib/pdf.ts, PDF_DECODERS_PATH).
function pdfImageDecoders(): Plugin {
  const folder = path.resolve(__dirname, "node_modules/pdfjs-dist/wasm");
  const files = ["openjpeg_nowasm_fallback.js", "jbig2_nowasm_fallback.js", "LICENSE_OPENJPEG", "LICENSE_PDFJS_OPENJPEG", "LICENSE_JBIG2", "LICENSE_PDFJS_JBIG2"];
  return {
    name: "unihub-pdf-image-decoders",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split("?")[0]?.match(/^\/pdfjs\/wasm\/([^/]+)$/)?.[1];
        if (!name || !files.includes(name)) return next();
        res.setHeader("Content-Type", name.endsWith(".js") ? "application/javascript" : "text/plain");
        res.end(fs.readFileSync(path.join(folder, name)));
      });
    },
    generateBundle() {
      for (const name of files) this.emitFile({ type: "asset", fileName: `pdfjs/wasm/${name}`, source: fs.readFileSync(path.join(folder, name)) });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(() => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  // Chat's device worker loads its encryption module when it starts, which needs a worker that can split.
  worker: { format: "es" as const },
  plugins: [
    react(),
    recordingUploadsWorker(),
    classicWorkers(),
    pdfImageDecoders(),
    VitePWA({
      registerType: "prompt",
      // theme-init.js and viewport-init.js run before the stylesheet, start-init.js asks for the start answer; an offline cold start needs them precached.
      includeAssets: ["favicon.ico", "favicon.svg", "robots.txt", "theme-init.js", "viewport-init.js", "start-init.js"],
      workbox: {
        // Workbox's default patterns plus mjs: the pdf.js worker is a hashed
        // .mjs asset, and an open tab must still find it after a deploy.
        globPatterns: ["**/*.{js,mjs,wasm,css,html}"],
        // pdf.js's image decoders keep their names across deploys and are only
        // needed for a PDF, which is never available offline.
        globIgnores: ["pdfjs/**"],
        navigateFallbackDenylist: [
          /^\/api\//,
          // The Android app download (served by Nginx, not the page).
          /^\/downloads\//,
        ],
        // No route answers /api/ requests. The browser sends them straight to
        // the network, so a slow or stalled API request (a long sync, a request
        // cut off by a container restart) does not keep the old worker alive.
        // A worker only stops after all its fetch events have finished, and
        // Chrome kept waiting for such requests even after the page had given
        // them up, so "Refresh now" timed out and the update never applied.
        // This also leaves /api/events (Server-Sent Events) and file downloads
        // (backups, recordings, attachments) streaming outside the worker.
        // The precache route never matches /api/ URLs, and navigateFallbackDenylist
        // keeps them from being answered with index.html.
        // Inject custom service worker code. Recording uploads come first so
        // their sync handler is registered before the catch-all in sw-custom.js.
        importScripts: [`/${RECORDING_UPLOADS_WORKER}`, '/sw-custom.js'],
      },
      manifest: {
        name: "UniHub",
        short_name: "UniHub",
        description: "Your unified productivity suite for Contacts, Calendar, and Mail",
        start_url: "/",
        display: "standalone",
        background_color: "#000000",
        theme_color: "#000000",
        orientation: "any",
        icons: [
          { src: "/icons/icon-512x512.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
          { src: "/icons/icon-72x72.png", sizes: "72x72", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-96x96.png", sizes: "96x96", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-128x128.png", sizes: "128x128", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-144x144.png", sizes: "144x144", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-152x152.png", sizes: "152x152", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-180x180.png", sizes: "180x180", type: "image/png", purpose: "any" },
          { src: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-384x384.png", sizes: "384x384", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
        ],
        categories: ["productivity", "utilities"],
        // The installed web app as the computer's email app: the composer page the Android app opens (docs/PWA.md, Email links).
        protocol_handlers: [{ protocol: "mailto", url: "/mail?action=compose&mailto=%s" }],
        // Chromium offers the installed app in the share sheet; the service worker takes the POST (workers/sw-custom.ts).
        share_target: {
          action: "/share",
          method: "POST",
          enctype: "multipart/form-data",
          params: {
            title: "title",
            text: "text",
            url: "url",
            files: [{ name: "files", accept: ["*/*", "text/calendar", ".ics", "text/vcard", "text/x-vcard", ".vcf"] }],
          },
        },
        shortcuts: [
          {
            name: "Contacts",
            short_name: "Contacts",
            description: "View your contacts",
            url: "/contacts",
            icons: [{ src: "/icons/icon-96x96.png", sizes: "96x96", type: "image/png" }]
          },
          {
            name: "Calendar",
            short_name: "Calendar",
            description: "View your calendar",
            url: "/calendar",
            icons: [{ src: "/icons/icon-96x96.png", sizes: "96x96", type: "image/png" }]
          },
          {
            name: "Mail",
            short_name: "Mail",
            description: "View your mail",
            url: "/mail",
            icons: [{ src: "/icons/icon-96x96.png", sizes: "96x96", type: "image/png" }]
          }
        ]
      }
    }),
  ],
  resolve: {
    alias,
  },
  // Help's pictures, their sizes and looks (scripts/help-pictures.mts).
  define: { __HELP_PICTURES__: JSON.stringify(helpPictures()) },
  // The page waits for the German chunk while it starts, so that chunk must not import from the page's own chunk: what both use of date-fns' locales gets a chunk of its own.
  build: { rollupOptions: { output: { manualChunks: (id: string) => id.includes("/date-fns/locale/_lib/") ? "date-locale" : undefined } } },
}));
