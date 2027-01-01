import { createArtServer } from '../src/art-server.js';

// Vercel routes /ws to this Function through vercel.json. The WebSocket server
// accepts the upgraded request without requiring a second path check.
const app = createArtServer({
  protocol: 'https',
  wsPath: null,
});

export default app.server;