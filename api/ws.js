import { createArtServer } from '../src/art-server.js';

// Vercel routes /ws to this Function through vercel.json. The WebSocket server
// accepts the upgraded request without requiring a second path check.
const app = createArtServer({
  protocol: 'https',
  wsPath: null,
  redisUrl: process.env.REDIS_URL ?? process.env.KV_URL ?? null,
  redisChannel: `art-generative:${process.env.VERCEL_ENV ?? 'production'}`,
});

export default app.server;