import { existsSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createArtServer } from './src/art-server.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

function resolveFromRoot(filePath) {
  return path.isAbsolute(filePath)
    ? filePath
    : path.resolve(ROOT, filePath);
}

function loadTlsConfig() {
  const { TLS_CERT, TLS_KEY } = process.env;

  if (TLS_CERT || TLS_KEY) {
    if (!TLS_CERT || !TLS_KEY) {
      throw new Error('TLS_CERT and TLS_KEY must be set together.');
    }

    return {
      cert: readFileSync(resolveFromRoot(TLS_CERT)),
      key: readFileSync(resolveFromRoot(TLS_KEY)),
    };
  }

  const automaticCert = path.join(ROOT, 'certs', 'dev-cert.pem');
  const automaticKey = path.join(ROOT, 'certs', 'dev-key.pem');
  const hasCert = existsSync(automaticCert);
  const hasKey = existsSync(automaticKey);

  if (hasCert !== hasKey) {
    throw new Error(
      'One of the files in certs/ is missing. Run "npm run cert" to regenerate them.',
    );
  }

  if (hasCert && hasKey) {
    return {
      cert: readFileSync(automaticCert),
      key: readFileSync(automaticKey),
    };
  }

  return null;
}

function readPort() {
  const port = Number(process.env.PORT ?? 8321);

  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error(`Invalid port: ${process.env.PORT}`);
  }

  return port;
}

let tls;
try {
  tls = loadTlsConfig();
} catch (error) {
  console.error(`Configuration error: ${error.message}`);
  process.exit(1);
}

const host = process.env.HOST ?? '0.0.0.0';
const requestedPort = readPort();
const protocol = tls ? 'https' : 'http';
const app = createArtServer({ tls, protocol });

app.server.on('error', (error) => {
  console.error(`Could not start the server: ${error.message}`);
  process.exit(1);
});

app.server.listen(requestedPort, host, () => {
  const address = app.server.address();
  const port = typeof address === 'object' && address ? address.port : requestedPort;
  const localHost = host === '0.0.0.0' ? 'localhost' : host;
  const lanAddresses = [];

  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        lanAddresses.push(entry.address);
      }
    }
  }

  console.log('\nArt Generative — 2015 reconstruction → modern Node');
  console.log(`Visualization: ${protocol}://${localHost}:${port}/`);

  for (const lanAddress of [...new Set(lanAddresses)]) {
    console.log(
      `Phone controller: ${protocol}://${lanAddress}:${port}/controller`,
    );
  }

  console.log(
    `WebSocket: ${protocol === 'https' ? 'wss' : 'ws'}://<host>:${port}/ws`,
  );

  console.log('\nPress Ctrl+C to stop.\n');

  if (protocol === 'http') {
    console.log(
      'Note: motion sensors may require HTTPS. Run "npm run cert" if the phone browser does not expose them.\n',
    );
  }
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  await app.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);