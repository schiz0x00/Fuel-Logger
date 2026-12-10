/**
 * Standalone production server for Expo static builds.
 *
 * Serves the output of build.js (static-build/) with two special routes:
 * - GET / or /manifest with expo-platform header → platform manifest JSON
 * - GET / without expo-platform → landing page HTML
 * Everything else falls through to static file serving from ./static-build/.
 *
 * Zero external dependencies — uses only Node.js built-ins (http, fs, path).
 */

const http = require("http");
const fs = require("fs");
const path = require("path");

const STATIC_ROOT = path.resolve(__dirname, "..", "static-build");
const TEMPLATE_PATH = path.resolve(__dirname, "templates", "landing-page.html");
const basePath = (process.env.BASE_PATH || "/").replace(/\/+$/, "");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".map": "application/json",
};

function getAppName() {
  try {
    const appJsonPath = path.resolve(__dirname, "..", "app.json");
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, "utf-8"));
    return appJson.expo?.name || "App Landing Page";
  } catch {
    return "App Landing Page";
  }
}

/**
 * Escapes the five characters that can break out of an HTML text node or an
 * attribute value.
 *
 * The host header reaches this file unfiltered — it is whatever the client
 * sent — and the template interpolates it into `href="exps://..."` and into a
 * <script> string literal. Without escaping, a Host of
 * `x"><script>alert(1)</script>` closes the attribute and injects a script
 * into a page served from the deployment's own origin, so the injected code
 * runs with that origin's authority. Escaping is the fix; validating the
 * host is a second layer, not a substitute.
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The host to build links from, or null when it is not one we can use.
 *
 * A host is a DNS name, optionally with a port. Anything else — a scheme, a
 * path, whitespace, a quote — is a request trying to smuggle markup through
 * the template rather than a client naming the server, and is rejected rather
 * than escaped. Escaping alone would be enough to stop the injection; this
 * stops the value from being nonsense in the first place.
 */
function readHost(req) {
  const raw = req.headers["x-forwarded-host"] || req.headers["host"];
  if (typeof raw !== "string" || raw === "") return null;
  // A forwarded chain carries one host per hop; the client-facing one is the
  // first, and only that one is used to build a link.
  const candidate = raw.split(",")[0].trim();
  // A bracketed IPv6 literal is a legitimate host form, so it is allowed
  // through the same check as a DNS name.
  const isIpv6 = /^\[[0-9A-Fa-f:]+\](:\d{1,5})?$/.test(candidate);
  if (!isIpv6 && !/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(candidate)) return null;
  if (candidate.includes("..")) return null;
  return candidate;
}

function serveManifest(platform, res) {
  const manifestPath = path.join(STATIC_ROOT, platform, "manifest.json");

  if (!fs.existsSync(manifestPath)) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(
      JSON.stringify({ error: `Manifest not found for platform: ${platform}` }),
    );
    return;
  }

  const manifest = fs.readFileSync(manifestPath, "utf-8");
  res.writeHead(200, {
    "content-type": "application/json",
    "expo-protocol-version": "1",
    "expo-sfv-version": "0",
  });
  res.end(manifest);
}

function serveLandingPage(req, res, landingPageTemplate, appName) {
  const forwardedProto = req.headers["x-forwarded-proto"];
  const protocol = forwardedProto === "http" ? "http" : "https";
  const host = readHost(req);
  // No usable host means the request did not name this server. There is
  // nothing to point the deep link at, so the page is served without one
  // rather than with a guess — a wrong link that opens Expo Go is a worse
  // outcome than a link that does not.
  const baseUrl = host === null ? "" : `${protocol}://${host}`;
  const expsUrl = host === null ? "" : host;

  const html = landingPageTemplate
    .replace(/BASE_URL_PLACEHOLDER/g, escapeHtml(baseUrl))
    .replace(/EXPS_URL_PLACEHOLDER/g, escapeHtml(expsUrl))
    .replace(/APP_NAME_PLACEHOLDER/g, escapeHtml(appName));

  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
}

function serveStaticFile(urlPath, res) {
  const safePath = path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = path.join(STATIC_ROOT, safePath);

  if (!filePath.startsWith(STATIC_ROOT)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end("Not Found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const content = fs.readFileSync(filePath);
  res.writeHead(200, { "content-type": contentType });
  res.end(content);
}

const landingPageTemplate = fs.readFileSync(TEMPLATE_PATH, "utf-8");
const appName = getAppName();

const server = http.createServer((req, res) => {
  // The base is a fixed literal rather than the Host header: `new URL`
  // throws on a base it cannot parse, so a request with a malformed Host
  // ("a b" is enough) would take the whole server down. The pathname is all
  // this handler needs from the URL.
  let pathname;
  try {
    pathname = new URL(req.url || "/", "http://localhost").pathname;
  } catch {
    res.writeHead(400);
    res.end("Bad Request");
    return;
  }

  if (basePath && pathname.startsWith(basePath)) {
    pathname = pathname.slice(basePath.length) || "/";
  }

  if (pathname === "/" || pathname === "/manifest") {
    const platform = req.headers["expo-platform"];
    if (platform === "ios" || platform === "android") {
      return serveManifest(platform, res);
    }

    if (pathname === "/") {
      return serveLandingPage(req, res, landingPageTemplate, appName);
    }
  }

  serveStaticFile(pathname, res);
});

const port = parseInt(process.env.PORT || "3000", 10);
server.listen(port, "0.0.0.0", () => {
  console.log(`Serving static Expo build on port ${port}`);
});
