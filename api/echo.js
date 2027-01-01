import http from 'node:http';

import { WebSocketServer } from 'ws';

const server = http.createServer();
const wss = new WebSocketServer({ server });

wss.on('connection', (socket) => {
  socket.send(JSON.stringify({ type: 'status', controllers: 0, visuals: 1 }));
});

export default server;