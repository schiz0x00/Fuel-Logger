import app from "./app";
import { logger } from "./lib/logger";

const rawPort = process.env["PORT"] ?? "8080";
const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

/**
 * A listen error, logged the way the rest of the server logs errors: the
 * message and the code, not the whole Error. Pino serialises an Error as a
 * stack, and a stack in a log line about a port conflict is noise — the
 * message and the code are what identify the failure.
 */
function logListenError(err: NodeJS.ErrnoException): void {
  logger.error(
    { err: err.message, code: err.code ?? "UNKNOWN" },
    "Error listening on port",
  );
  process.exit(1);
}

// Express 5's `app.listen(port, cb)` does NOT pass a plain listening callback
// to Node. It registers `cb` as a one-time "error" listener on the server
// (see express/lib/application.js) AND passes it to `server.listen` as the
// normal listening callback. So the callback runs on BOTH paths: with
// `undefined` when the bind succeeds, and with the Error when it fails.
//
// That means the error argument here is real, and the two cases must be told
// apart by whether it is undefined — not by the presence of the argument,
// which is always present.
const server = app.listen(port, (err?: Error) => {
  if (err) {
    logListenError(err as NodeJS.ErrnoException);
    return;
  }
  logger.info({ port }, "Server listening");
});

// A listen error that arrives after the callback has already run — or on a
// path the callback did not cover — is an unhandled "error" event otherwise,
// and takes the process down with no log line.
server.on("error", logListenError);
