import { clamp, screenPointForMotion } from './visual-math.js';
import { JazzAudio } from './jazz-audio.js';

const canvas = document.querySelector('#art-canvas');
const context = canvas.getContext('2d');
const connectionLabel = document.querySelector('#connection');
const controllerCount = document.querySelector('#controller-count');
const deviceCount = document.querySelector('#device-count');
const phoneLink = document.querySelector('#phone-link');
const audioButton = document.querySelector('#audio-toggle');
const clearButton = document.querySelector('#clear-canvas');

const devices = new Map();
let width = 0;
let height = 0;
let audio = null;
let audioEnabled = false;
let reconnectTimer;
let reconnectAttempt = 0;

function resizeCanvas() {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  width = window.innerWidth;
  height = window.innerHeight;

  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  clearCanvas();
}

function clearCanvas() {
  context.globalCompositeOperation = 'source-over';
  context.fillStyle = '#050608';
  context.fillRect(0, 0, width, height);

  for (const device of devices.values()) {
    device.point = null;
  }
}

const BRISTLES = [
  { offset: -0.36, width: 0.08, lightness: 38 },
  { offset: -0.14, width: 0.07, lightness: 62 },
  { offset: 0.18, width: 0.1, lightness: 42 },
  { offset: 0.36, width: 0.06, lightness: 58 },
];

function paintBrushStroke(from, to, hue, magnitude) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const elapsed = Math.max(1, to.at - from.at);
  const speed = distance / elapsed;
  const normalX = distance > 0 ? -dy / distance : 0;
  const normalY = distance > 0 ? dx / distance : 0;
  const brushWidth = clamp(34 - speed * 18, 12, 34) + magnitude * 10;

  const paintPass = (offsetX, offsetY, lineWidth, color) => {
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.beginPath();
    context.moveTo(from.x + offsetX, from.y + offsetY);
    context.lineTo(to.x + offsetX + 0.01, to.y + offsetY + 0.01);
    context.stroke();
  };

  context.save();
  context.globalCompositeOperation = 'source-over';
  context.globalAlpha = 1;
  context.lineCap = 'round';
  context.lineJoin = 'round';

  paintPass(0, 0, brushWidth, `hsl(${hue}, 88%, 48%)`);

  for (const bristle of BRISTLES) {
    paintPass(
      normalX * brushWidth * bristle.offset,
      normalY * brushWidth * bristle.offset,
      Math.max(0.8, brushWidth * bristle.width),
      `hsl(${hue}, 92%, ${bristle.lightness}%)`,
    );
  }

  context.restore();
}

function drawMotion(data, device, now) {
  const x = Number.isFinite(data.x) ? data.x : 0;
  const y = Number.isFinite(data.y) ? data.y : 0;
  const z = Number.isFinite(data.z) ? data.z : 0;
  const { origin, calibration } = device;
  const point = screenPointForMotion(
    x,
    y,
    origin,
    width,
    height,
    calibration,
  );
  const magnitude = Math.min(
    1,
    Math.hypot(x - origin.x, y - origin.y, z - origin.z) / 18,
  );
  const hue = ((x * 25) % 360 + 360) % 360;
  const previousPoint = device.point;

  if (previousPoint && now - previousPoint.at <= 250) {
    paintBrushStroke(
      previousPoint,
      { ...point, at: now },
      hue,
      magnitude,
    );
  }

  device.point = { ...point, at: now };
}

function handleMotion(data) {
  const now = Date.now();
  const previous = devices.get(data.deviceId);
  const origin = previous?.origin ?? {
    x: data.x,
    y: data.y,
    z: data.z ?? 0,
  };
  const calibration = data.calibration ?? previous?.calibration ?? null;
  const calibrationChanged =
    JSON.stringify(previous?.calibration) !== JSON.stringify(calibration);

  const device = {
    x: data.x,
    y: data.y,
    z: data.z,
    lastSeen: now,
    origin,
    calibration,
    point: calibrationChanged ? null : (previous?.point ?? null),
  };

  devices.set(data.deviceId, device);
  deviceCount.textContent = String(devices.size);

  drawMotion(data, device, now);

  if (audioEnabled) {
    audio?.note(data.deviceId, data.x, data.y, data.z ?? 0);
  }
}

function setConnectionStatus(state, text) {
  connectionLabel.dataset.state = state;
  connectionLabel.textContent = text;
}

function connect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = undefined;

  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = new WebSocket(
    `${scheme}://${location.host}/ws?role=visual`,
  );

  socket.addEventListener('open', () => {
    reconnectAttempt = 0;
    setConnectionStatus('connected', 'Waiting for motion…');
  });

  socket.addEventListener('message', (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }

    if (data.type === 'devicemotion') {
      handleMotion(data);
    } else if (data.type === 'status') {
      controllerCount.textContent = String(data.controllers ?? 0);
    }
  });

  socket.addEventListener('close', () => {
    setConnectionStatus('disconnected', 'Connection lost; retrying…');
    controllerCount.textContent = '0';

    const delay = Math.min(1000 * 2 ** reconnectAttempt, 10_000);
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(connect, delay);
  });

  socket.addEventListener('error', () => {
    socket.close();
  });
}

async function showPhoneAddress() {
  try {
    const response = await fetch('/api/info', { cache: 'no-store' });
    const info = await response.json();
    const address = info.addresses?.[0];

    if (!address || !info.port) return;

    const url = `${info.protocol}://${address}:${info.port}${info.controllerPath}`;
    phoneLink.href = url;
    phoneLink.textContent = url;
  } catch {
    phoneLink.textContent = 'Open /controller in your phone browser';
  }
}

audioButton.addEventListener('click', async () => {
  try {
    if (!audio) {
      audio = new JazzAudio();
    }

    await audio.start();
    audioEnabled = !audioEnabled;
    audio.setEnabled(audioEnabled);
    audioButton.textContent = audioEnabled
      ? 'Stop jazz'
      : 'Start jazz';
    audioButton.setAttribute('aria-pressed', String(audioEnabled));
  } catch (error) {
    audioButton.textContent = 'Audio unavailable';
    audioButton.title = error.message;
  }
});

clearButton.addEventListener('click', clearCanvas);
window.addEventListener('resize', resizeCanvas);
window.addEventListener('pagehide', () => audio?.dispose());

setInterval(() => {
  const cutoff = Date.now() - 30_000;
  for (const [id, device] of devices) {
    if (device.lastSeen < cutoff) devices.delete(id);
  }
  deviceCount.textContent = String(devices.size);
}, 5_000);

resizeCanvas();
connect();
showPhoneAddress();