const toggleButton = document.querySelector('#motion-toggle');
const calibrateButton = document.querySelector('#calibrate-motion');
const calibrationStatus = document.querySelector('#calibration-status');
const invertXInput = document.querySelector('#invert-x');
const invertYInput = document.querySelector('#invert-y');
const connectionLabel = document.querySelector('#connection');
const contextWarning = document.querySelector('#context-warning');
const sensorError = document.querySelector('#sensor-error');
const sendState = document.querySelector('#send-state');
const endpointLabel = document.querySelector('#endpoint');
const visualCount = document.querySelector('#visual-count');
const outputs = {
  x: document.querySelector('#value-x'),
  y: document.querySelector('#value-y'),
  z: document.querySelector('#value-z'),
};

const SEND_INTERVAL_MS = 1000 / 30;
const CALIBRATION_DURATION_MS = 8_000;
const CALIBRATION_STORAGE_KEY = 'art-generative-calibration-v1';
let socket;
let reconnectTimer;
let reconnectAttempt = 0;
let sendTimer;
let active = false;
let latestMotion = null;
let frameRequest = 0;
let wakeLock = null;
let calibration = loadCalibration();
let calibrationSession = null;

function createId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  return `telefono-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function getDeviceId() {
  try {
    const saved = sessionStorage.getItem('art-generative-device-id');
    if (saved) return saved;

    const id = createId();
    sessionStorage.setItem('art-generative-device-id', id);
    return id;
  } catch {
    return createId();
  }
}

const deviceId = getDeviceId();

function setConnectionStatus(state, text) {
  connectionLabel.dataset.state = state;
  connectionLabel.textContent = text;
}

function connect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = undefined;

  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = `${scheme}://${location.host}/ws?role=controller`;
  endpointLabel.textContent = url;

  socket = new WebSocket(url);

  socket.addEventListener('open', () => {
    reconnectAttempt = 0;
    setConnectionStatus('connected', 'Connected to server');
  });

  socket.addEventListener('message', (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }

    if (data.type === 'status') {
      visualCount.textContent = String(data.visuals ?? 0);
    }
  });

  socket.addEventListener('close', () => {
    setConnectionStatus('disconnected', 'Connection lost; retrying…');
    visualCount.textContent = '0';
    scheduleReconnect();
  });

  socket.addEventListener('error', () => {
    socket.close();
  });
}

function scheduleReconnect() {
  if (reconnectTimer !== undefined) return;

  const delay = Math.min(1000 * 2 ** reconnectAttempt, 10_000);
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(connect, delay);
}

function showSensorError(message) {
  sensorError.textContent = message;
  sensorError.hidden = false;
}

function clearSensorError() {
  sensorError.hidden = true;
  sensorError.textContent = '';
}

async function requestMotionPermission() {
  if (typeof window.DeviceMotionEvent === 'undefined') {
    throw new Error(
      'This browser does not provide DeviceMotionEvent. Try an up-to-date mobile browser and HTTPS.',
    );
  }

  if (typeof window.DeviceMotionEvent.requestPermission === 'function') {
    const result = await window.DeviceMotionEvent.requestPermission();
    if (result !== 'granted') {
      throw new Error(
        'Motion permission was denied. You can enable it in the browser settings.',
      );
    }
  }
}

function renderMotion() {
  frameRequest = 0;
  if (!latestMotion) return;

  outputs.x.textContent = latestMotion.x.toFixed(2);
  outputs.y.textContent = latestMotion.y.toFixed(2);
  outputs.z.textContent = latestMotion.z.toFixed(2);
}

function onDeviceMotion(event) {
  const acceleration = event.accelerationIncludingGravity;
  if (!acceleration) return;

  latestMotion = {
    type: 'devicemotion',
    deviceId,
    x: Number.isFinite(acceleration.x) ? acceleration.x : 0,
    y: Number.isFinite(acceleration.y) ? acceleration.y : 0,
    z: Number.isFinite(acceleration.z) ? acceleration.z : 0,
    timestamp: Date.now(),
  };

  if (calibrationSession) {
    calibrationSession.samples.push({
      x: latestMotion.x,
      y: latestMotion.y,
    });
  }

  if (!frameRequest) {
    frameRequest = requestAnimationFrame(renderMotion);
  }
}

function sendLatestMotion() {
  if (!active || !latestMotion || socket?.readyState !== WebSocket.OPEN) return;

  const payload = {
    ...latestMotion,
    timestamp: Date.now(),
  };

  if (calibration) {
    payload.calibration = calibration;
  }

  socket.send(JSON.stringify(payload));
}

async function acquireWakeLock() {
  if (!('wakeLock' in navigator)) return;

  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener(
      'release',
      () => {
        wakeLock = null;
      },
      { once: true },
    );
  } catch {
    // Screen wake lock is a convenience, not a requirement for streaming.
  }
}

async function releaseWakeLock() {
  if (!wakeLock) return;

  try {
    await wakeLock.release();
  } catch {
    // The browser may already have released it.
  }
  wakeLock = null;
}

function isValidCalibration(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    Number.isFinite(value.minX) &&
    Number.isFinite(value.maxX) &&
    Number.isFinite(value.minY) &&
    Number.isFinite(value.maxY) &&
    value.maxX > value.minX &&
    value.maxY > value.minY
  );
}

function loadCalibration() {
  try {
    const saved = JSON.parse(localStorage.getItem(CALIBRATION_STORAGE_KEY));
    if (!isValidCalibration(saved)) return null;

    return {
      minX: saved.minX,
      maxX: saved.maxX,
      minY: saved.minY,
      maxY: saved.maxY,
      invertX: saved.invertX === true,
      invertY: saved.invertY === true,
    };
  } catch {
    return null;
  }
}

function saveCalibration() {
  try {
    localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(calibration));
  } catch {
    // Calibration still works when the browser does not allow storage.
  }
}

function cancelCalibration(message) {
  if (!calibrationSession) return;

  clearInterval(calibrationSession.countdown);
  clearTimeout(calibrationSession.finishTimer);
  calibrationSession = null;
  calibrateButton.disabled = !active;
  calibrateButton.textContent = calibration
    ? 'Recalibrate range'
    : 'Calibrate range';

  if (message) {
    calibrationStatus.textContent = message;
  }
}

function finishCalibration() {
  const session = calibrationSession;
  if (!session) return;

  clearInterval(session.countdown);
  calibrationSession = null;
  calibrateButton.disabled = !active;

  if (session.samples.length < 10) {
    calibrationStatus.textContent =
      'Not enough readings received. Keep the page visible and repeat calibration.';
    return;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const sample of session.samples) {
    minX = Math.min(minX, sample.x);
    maxX = Math.max(maxX, sample.x);
    minY = Math.min(minY, sample.y);
    maxY = Math.max(maxY, sample.y);
  }

  if (maxX - minX < 0.35 || maxY - minY < 0.35) {
    calibrationStatus.textContent =
      'The range was too short or only one axis was detected. Move through a wider range in both directions and try again.';
    calibrateButton.textContent = calibration
      ? 'Recalibrate range'
      : 'Calibrate range';
    return;
  }

  calibration = {
    minX,
    maxX,
    minY,
    maxY,
    invertX: invertXInput.checked,
    invertY: invertYInput.checked,
  };
  saveCalibration();

  calibrateButton.textContent = 'Recalibrate range';
  calibrationStatus.textContent = `Range calibrated: X ${minX.toFixed(1)}…${maxX.toFixed(1)}, Y ${minY.toFixed(1)}…${maxY.toFixed(1)}. You can now paint across the whole canvas.`;
}

function startCalibration() {
  if (!active) {
    showSensorError('Enable motion before calibrating.');
    return;
  }

  clearSensorError();
  cancelCalibration();

  calibrationSession = {
    samples: [],
    countdown: null,
    finishTimer: null,
  };

  calibrateButton.disabled = true;
  calibrateButton.textContent = 'Calibrating…';

  let remaining = Math.ceil(CALIBRATION_DURATION_MS / 1000);
  const updateCountdown = () => {
    calibrationStatus.textContent = `Move the phone side to side and up and down. ${remaining}s remaining.`;
  };

  updateCountdown();
  calibrationSession.countdown = setInterval(() => {
    remaining -= 1;
    if (remaining > 0) updateCountdown();
  }, 1000);
  calibrationSession.finishTimer = setTimeout(
    finishCalibration,
    CALIBRATION_DURATION_MS,
  );
}

function updateAxisInversion() {
  if (!calibration) {
    calibrationStatus.textContent =
      'The inversion will be applied when you finish the next calibration.';
    return;
  }

  calibration = {
    ...calibration,
    invertX: invertXInput.checked,
    invertY: invertYInput.checked,
  };
  saveCalibration();
  calibrationStatus.textContent =
    'Axis orientation updated. It will be used on the next transmission.';
}

function startSending() {
  active = true;
  clearSensorError();
  window.addEventListener('devicemotion', onDeviceMotion);
  sendTimer = setInterval(sendLatestMotion, SEND_INTERVAL_MS);
  toggleButton.textContent = 'Stop sending';
  toggleButton.setAttribute('aria-pressed', 'true');
  sendState.textContent = 'Sending acceleration at up to 30 Hz.';
  calibrateButton.disabled = false;
  acquireWakeLock();
}

function stopSending() {
  active = false;
  clearInterval(sendTimer);
  sendTimer = undefined;
  window.removeEventListener('devicemotion', onDeviceMotion);
  toggleButton.textContent = 'Resume sending';
  toggleButton.setAttribute('aria-pressed', 'false');
  sendState.textContent = 'Sending stopped.';
  cancelCalibration();
  calibrateButton.disabled = true;
  releaseWakeLock();
}

toggleButton.addEventListener('click', async () => {
  if (active) {
    stopSending();
    return;
  }

  toggleButton.disabled = true;
  clearSensorError();

  try {
    await requestMotionPermission();
    startSending();
  } catch (error) {
    showSensorError(error.message);
  } finally {
    toggleButton.disabled = false;
  }
});

calibrateButton.addEventListener('click', startCalibration);
invertXInput.addEventListener('change', updateAxisInversion);
invertYInput.addEventListener('change', updateAxisInversion);

document.addEventListener('visibilitychange', () => {
  if (active && !document.hidden && !wakeLock) {
    acquireWakeLock();
  }
});

window.addEventListener('pagehide', () => {
  clearInterval(sendTimer);
  cancelCalibration();
  releaseWakeLock();
});

if (!window.isSecureContext) {
  contextWarning.hidden = false;
}

if (typeof window.DeviceMotionEvent === 'undefined') {
  showSensorError(
    'DeviceMotionEvent was not detected. In many browsers it is only available over HTTPS.',
  );
}

if (calibration) {
  invertXInput.checked = calibration.invertX;
  invertYInput.checked = calibration.invertY;
  calibrateButton.textContent = 'Recalibrate range';
  calibrationStatus.textContent =
    'A calibration is saved in this browser. You can use it or record a new one.';
}

connect();