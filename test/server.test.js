import assert from 'node:assert/strict';
import test from 'node:test';

import { WebSocket } from 'ws';

import { createArtServer } from '../src/art-server.js';

async function startServer() {
  const app = createArtServer();

  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(0, '127.0.0.1', resolve);
  });

  const address = app.server.address();
  return {
    app,
    baseUrl: `http://127.0.0.1:${address.port}`,
    wsUrl: `ws://127.0.0.1:${address.port}/ws`,
  };
}

function openSocket(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
}

function nextMessage(socket, predicate, timeoutMs = 2_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Tiempo de espera agotado'));
    }, timeoutMs);

    const onMessage = (raw) => {
      let data;
      try {
        data = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (predicate(data)) {
        cleanup();
        resolve(data);
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      socket.off('message', onMessage);
    };

    socket.on('message', onMessage);
  });
}

test('serves the controller page', async () => {
  const { app, baseUrl } = await startServer();

  try {
    const response = await fetch(`${baseUrl}/controller`);
    const html = await response.text();

    assert.equal(response.status, 200);
    assert.match(html, /Enable motion/);
  } finally {
    await app.close();
  }
});

test('relays devicemotion from the controller to the visualization', async () => {
  const { app, wsUrl } = await startServer();
  const visual = await openSocket(`${wsUrl}?role=visual`);
  const controller = await openSocket(`${wsUrl}?role=controller`);

  try {
    const relayed = nextMessage(visual, (data) => data.type === 'devicemotion');

    controller.send(
      JSON.stringify({
        type: 'devicemotion',
        deviceId: 'test-phone',
        x: 1.25,
        y: -9.8,
        z: 0.5,
        timestamp: 1234,
        calibration: {
          minX: -3,
          maxX: 4,
          minY: 6,
          maxY: 12,
          invertX: false,
          invertY: true,
        },
      }),
    );

    assert.deepEqual(await relayed, {
      type: 'devicemotion',
      deviceId: 'test-phone',
      x: 1.25,
      y: -9.8,
      z: 0.5,
      timestamp: 1234,
      calibration: {
        minX: -3,
        maxX: 4,
        minY: 6,
        maxY: 12,
        invertX: false,
        invertY: true,
      },
    });
  } finally {
    visual.terminate();
    controller.terminate();
    await app.close();
  }
});

test('ignores invalid messages and keeps valid ones', async () => {
  const { app, wsUrl } = await startServer();
  const visual = await openSocket(`${wsUrl}?role=visual`);
  const controller = await openSocket(`${wsUrl}?role=controller`);

  try {
    const relayed = nextMessage(visual, (data) => data.type === 'devicemotion');

    controller.send('this is not JSON');
    controller.send(JSON.stringify({ type: 'other', x: 1, y: 2 }));
    controller.send(
      JSON.stringify({
        type: 'devicemotion',
        deviceId: 'calibracion-invalida',
        x: 1,
        y: 2,
        calibration: { minX: 5, maxX: 1, minY: 0, maxY: 1 },
      }),
    );
    controller.send(
      JSON.stringify({
        type: 'devicemotion',
        deviceId: 'another-phone',
        x: 3,
        y: 4,
      }),
    );

    const message = await relayed;
    assert.equal(message.deviceId, 'another-phone');
    assert.equal(message.z, 0);
    assert.equal(typeof message.timestamp, 'number');
  } finally {
    visual.terminate();
    controller.terminate();
    await app.close();
  }
});