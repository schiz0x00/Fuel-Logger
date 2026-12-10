// Serves a web export as a single-page app: unknown extensionless paths get
// index.html, as they would behind any static host configured for
// client-side routing. A missing path WITH a file extension is a 404: a
// missing JS chunk answered with HTML surfaces as a MIME-type error far
// from the cause. A malformed URI (a bare "%" is enough) is a 400, not a
// crash that takes the test server down with every later test behind it.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, relative, resolve, sep } from "node:path";

const root = resolve(process.argv[2]);
const port = Number(process.argv[3]);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
};

createServer((req, res) => {
  let path;
  try {
    path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
  } catch {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }
  let file = join(root, path);
  // Containment is root-plus-separator, not a string prefix: a prefix test
  // lets a sibling whose name begins with the root's (".web-backup" beside
  // ".web") pass, and serves files from outside the export.
  const insideRoot = file === root || file.startsWith(root + sep);
  const rel = relative(root, file);
  const escapesRoot = rel.startsWith(".." + sep) || rel === "..";
  if (!insideRoot || escapesRoot || !existsSync(file) || statSync(file).isDirectory()) {
    if (extname(path) !== "") {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    file = join(root, "index.html");
  }
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(port, "127.0.0.1");
