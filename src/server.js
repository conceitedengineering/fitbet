import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const port = Number(process.env.PORT || 3000);
const db = openDb(process.env.FITBET_DB || join(ROOT, 'data/fitbet.db'));
const app = createApp(db);

// Phones only allow the camera on https (or localhost). To test on a phone,
// point HTTPS_CERT and HTTPS_KEY at a local certificate, for example one made with mkcert.
const { HTTPS_CERT, HTTPS_KEY } = process.env;
const server =
  HTTPS_CERT && HTTPS_KEY
    ? createHttps({ cert: readFileSync(HTTPS_CERT), key: readFileSync(HTTPS_KEY) }, app)
    : createHttp(app);

server.listen(port, () => {
  const scheme = HTTPS_CERT && HTTPS_KEY ? 'https' : 'http';
  console.log(`Fitbet is running at ${scheme}://localhost:${port}`);
});
