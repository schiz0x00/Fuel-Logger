import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

/**
 * Origins allowed to call this API.
 *
 * `cors()` with no options reflects ANY origin back with
 * `Access-Control-Allow-Origin: *`, which lets any page on the internet read
 * this API's responses from a signed-in browser. The allowlist is explicit
 * and read from the environment, because the mobile app is not a browser and
 * is not subject to CORS at all — only web clients are.
 */
function allowedOrigins(): string[] {
  const raw = process.env["CORS_ALLOWED_ORIGINS"];
  if (!raw) return [];
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin !== "");
}

const origins = allowedOrigins();

app.use(
  cors({
    // With no configured allowlist, no browser origin is accepted. The API is
    // still reachable from native clients, which CORS does not govern.
    origin: origins.length > 0 ? origins : false,
    credentials: false,
  }),
);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
// A bounded body size. The default is 100kb, which is generous for a JSON
// API; the limit is stated explicitly so a change to it is a deliberate act
// rather than an accident of the framework version.
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

app.use("/api", router);

export default app;
