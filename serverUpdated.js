const fs = require("fs");
const path = require("path");
const express = require("express");

// config.properties in the sibling backend folder (relative to this file)
const CONFIG_PATH = path.join(__dirname, "../stubServerAuth-backend/build/stubserver_config/server/config.properties");

// --- read a single key from config.properties ---
function readProp(file, key) {
  const text = fs.readFileSync(file, "utf8");
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;       // skip blanks/comments
    const i = line.indexOf("=");
    if (i === -1) continue;
    if (line.slice(0, i).trim() === key) return line.slice(i + 1).trim();
  }
  return undefined;
}

// --- read ui.port (fail clearly if missing) ---
const port = Number(readProp(CONFIG_PATH, "ui.port"));
if (!port) {
  console.error(`ui.port not found / invalid in ${CONFIG_PATH}`);
  process.exit(1);
}

// --- read the two backend ports from the same config file ---
const portalServerPort = readProp(CONFIG_PATH, "portalserver.port"); // -> API_BASE backend
const stubServerPort   = readProp(CONFIG_PATH, "stubserver.port");   // -> BACKEND_API backend

// --- where the React build comes from -------------------------------------
//   local dev    -> real ./build folder on disk
//   packaged exe -> embedded virtual-fs.js (no build/ folder on disk)
const buildDir = path.join(__dirname, "build");
const DISK_MODE = fs.existsSync(path.join(buildDir, "index.html"));

let _vfs = null;
const vfs = () => (_vfs || (_vfs = require("./virtual-fs.js"))); // esbuild bundles this into the exe

// fetch one file from whichever source is active; returns a Buffer or null
function readAsset(urlPath) {
  if (DISK_MODE) {
    const clean = path.posix.normalize(urlPath);
    if (clean.includes("..")) return null;                 // block path traversal
    try { return fs.readFileSync(path.join(buildDir, clean)); } catch { return null; }
  }
  const b64 = vfs()[urlPath];                              // keys look like "/index.html", "/static/js/main.js"
  return b64 ? Buffer.from(b64, "base64") : null;
}

// --- minimal content-type lookup (express.static used to do this for us) ---
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".eot": "application/vnd.ms-fontobject",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
};
const contentType = (p) => MIME[path.extname(p).toLowerCase()] || "application/octet-stream";

// --- build the injected index.html ONCE (fail fast if missing in both sources) ---
const indexBuf = readAsset("/index.html");
if (!indexBuf) {
  console.error("index.html not found (no disk build/ and no embedded virtual-fs.js)");
  process.exit(1);
}
const INDEX_HTML = indexBuf.toString("utf8").replace(
  "</head>",
  `<script>window.__SERVER_CONFIG__={portalServerPort:"${portalServerPort}",stubServerPort:"${stubServerPort}"};</script></head>`
);

const app = express();

// one route serves both: real assets, then injected index.html for SPA routes
app.get(/.*/, (req, res) => {
  const key = decodeURIComponent(req.path);
  if (key !== "/" && key !== "/index.html") {
    const buf = readAsset(key);                            // js/css/img/font…
    if (buf) return res.type(contentType(key)).send(buf);
  }
  res.type("text/html; charset=utf-8").send(INDEX_HTML);   // root + SPA routes
});

app.listen(port, () =>
  console.log(`UI on ${port} | ${DISK_MODE ? "disk build/" : "embedded VFS"} | config: ${CONFIG_PATH}`)
);
