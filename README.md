# Art Generative Motion Lab

A modern, motion-controlled reconstruction of the **art-generative** demo from
the creative programming workshop about Firefox OS (ECSL 2015). This
experiment continues the original demonstrations while updating them with
modern web technology.

The historical demos remain available in
[kurai021/ECSL_2015](https://github.com/kurai021/ECSL_2015). The original used
a Firefox OS webapp, a Connect/`nodejs-websocket` server, p5.js, and Gibber.
This version keeps the idea — move a phone to generate graphics and sound —
using modern Node.js, WebSockets, Canvas, Web Audio, Device Motion, and Wake
Lock.

## What was in the original repository

- `ejemplos/art-generative/motion.js`: opened `ws://192.168.43.189:8322` and
  sent messages like:

  ```json
  {
    "type": "devicemotion",
    "deviceId": "device-identifier",
    "x": 1.2,
    "y": -9.8
  }
  ```

- `ejemplos/servers/server.js`: served files on port `8321` and relayed
  WebSocket messages on port `8322`.
- `ejemplos/servers/art-generative/main.js`: received that data, drew ellipses
  with p5.js, and generated notes with Gibber.

The repository did not include the HTML that tied those pieces together. The
pages in `public/` reconstruct that missing part. The copied historical files
live in `legacy/` and are not executed or modified.

## Current architecture

- `/`: generative visualization and jazz instrument for the computer.
- `/controller`: touch controller for the phone.
- `/ws?role=controller`: sends acceleration.
- `/ws?role=visual`: receives motion events and connection status.
- Locally, one Node process serves the static files and WebSockets on port
  `8321`.
- On Vercel, `public/` is static output and `api/ws.js` runs the same WebSocket
  relay as a Vercel Function. `vercel.json` rewrites `/ws` to that function.
- The controller uses `location.host`, so there is no hard-coded IP address.
- HTTPS pages automatically use `wss://` for WebSockets.
- Messages are validated before being relayed.

## Requirements

- Node.js 20 or newer.
- A computer and phone on the same local network for local use.
- HTTPS is the most reliable option for reading motion sensors from a phone.
  Browsers often block those sensors on plain HTTP when using a LAN IP.

## Local quick start

```bash
cd ~/Projects/art-generative-2015-modern
npm install
npm start
```

The server prints the available addresses. Open:

- On the computer: `http://localhost:8321/`.
- On the phone: `http://COMPUTER-LAN-IP:8321/controller`.

If the browser allows the sensor in that context, tap **Enable motion**, grant
permission if asked, and move the phone. On the visualization, click
**Start jazz** to enable Web Audio.

## HTTPS for phone sensors

### Quick option: self-signed certificate

Pass the computer's LAN IP to the script so it is included in the certificate:

```bash
npm run cert -- 192.168.1.50
npm start
```

Then open `https://192.168.1.50:8321/controller` on the phone. The browser will
warn about the self-signed certificate; for a local test, continue through the
advanced options. The exact address is printed when the server starts.

### Trusted development certificate

If you use `mkcert` or another local certificate, point to its files:

```bash
TLS_CERT=/path/to/certificate.pem \
TLS_KEY=/path/to/key.pem \
npm start
```

`mkcert` makes it easier for the device to trust the certificate, but its
certificate authority must also be installed and enabled on the phone. For a
permanent installation, use a hostname and a certificate recognized by the
device.

## Deploy to Vercel

This project is set up for Vercel's Node.js WebSocket support in Functions:

1. Push this folder to a Git repository.
2. Import the repository in Vercel. No framework preset is required.
3. Keep the default install command (`npm install`). There is no build step.
4. Deploy.

`vercel.json` enables Fluid Compute, serves `public/` as static output, and
rewrites `/ws` to `api/ws.js`. The browser client uses the same `/ws` path in
local and Vercel deployments.

### Important WebSocket limitations on Vercel

- Vercel closes WebSocket connections when a Function reaches its maximum
  duration. The controller and visualization already include reconnect logic.
- Relay state is local to each Function instance. For reliable delivery between
  a phone and a computer, add Redis so instances can share messages. This
  project automatically uses `REDIS_URL` or `KV_URL` when either is present and
  namespaces the channel by `VERCEL_ENV`.
- The simplest option is to install **Upstash for Redis** from the Vercel
  Marketplace and connect it to this project. The integration supplies the
  connection environment variables automatically. No code change is needed.
- The local `server.js`, certificate files, and LAN addresses are not used by
  Vercel. Vercel provides HTTPS automatically.

### Vercel CLI

You can also deploy from the project directory:

```bash
npx vercel
```

For local development with the Vercel routing layer, use `npx vercel dev`
instead of `npm start`.

## Controls

- **Enable motion**: asks for permission when needed and starts listening to
  `devicemotion`.
- **Calibrate range**: records the actual acceleration range for 8 seconds
  while you move the phone side to side and up and down. That range is mapped
  to the central 90% of the canvas. Calibration is stored in the browser and
  can be repeated when you change posture or orientation.
- **Axis settings → Invert X / Invert Y**: correct direction if a browser or
  posture reports an axis the other way around. The options apply during
  calibration and subsequent transmissions.
- **Stop sending / Resume sending**: pauses or resumes transmission without
  closing the connection.
- **Start jazz / Stop jazz**: starts or stops the electric piano, walking bass,
  and ride accompaniment. While it is active, phone motion improvises the
  melody. Browsers require a click before enabling Web Audio.
- **Clear canvas**: erases the accumulated composition.

The page tries to keep the screen awake with Screen Wake Lock. If the browser
does not support it, streaming may pause when the phone locks.

## Generative music

The `public/jazz-audio.js` module runs a 32-bar AABA bebop form based on Rhythm
Changes, in B-flat at 184 BPM:

- The A sections chain two chords per bar; the bridge moves through dominant
  chords. The piano/Rhodes voicings omit the root.
- The bass walks in quarter notes and uses chromatic approach notes to the next
  chord.
- The melody uses bebop scales for each chord type, with approach notes,
  chromaticism, rests, and occasional double-time bursts.
- X guides the register the line walks toward, motion energy changes intensity,
  and Z opens the filter.
- The accompaniment continues even when the phone is still. Stopping the jazz
  silences both the backing and the melody.

You can adjust `tempo` and `swing` in the `JazzAudio` class.

## Protocol

The controller sends JSON over WebSocket. After calibration, each reading
includes the measured range and axis options:

```json
{
  "type": "devicemotion",
  "deviceId": "uuid-stable-for-this-tab",
  "x": 0.42,
  "y": -9.71,
  "z": 0.18,
  "timestamp": 1767225600000,
  "calibration": {
    "minX": -2.4,
    "maxX": 2.8,
    "minY": 7.1,
    "maxY": 12.3,
    "invertX": false,
    "invertY": false
  }
}
```

The visualization maps those minimum and maximum values to the central 90% of
the canvas. Without calibration, it uses the first reading as the center and a
default range.

The server only relays those events to visualizations. It also emits status
messages:

```json
{ "type": "status", "controllers": 1, "visuals": 1 }
```

## Development and tests

```bash
npm run dev
npm test
```

`npm run dev` restarts the server when files change. The tests cover serving
the controller page, WebSocket relay, invalid-message rejection, axis
orientation, range calibration, and bebop scale notes.

## Troubleshooting

- **The phone cannot open the page**: check that both devices are on the same
  network and that the firewall allows inbound connections to port `8321`.
  You can change it with `PORT=3000 npm start`.
- **No permission prompt or sensor readings**: use HTTPS and an up-to-date
  mobile browser. On iOS, permission must be requested from the button.
- **The image moves but there is no sound**: click **Start jazz** in the
  visualization. Web Audio cannot start without user interaction.
- **The phone locks**: keep the page visible; Wake Lock is not available in
  every browser.
- **The deployed Vercel client connects but does not reach the other device**:
  reconnect both pages. If the problem persists, check that an Upstash Redis
  resource is connected to the project and that `REDIS_URL` or `KV_URL` is
  available to the deployment. You can also inspect the Function logs with
  `npx vercel logs`.
- **Local-only testing**: the visualization and controller can be opened in
  two tabs on the same computer, although a computer without an accelerometer
  will not generate real motion.

## Security

The local server is intended for a trusted network and does not implement
accounts or authentication. Do not expose it directly to the internet without
adding an appropriate access-control layer.

## Origin

Historical repository:
[kurai021/ECSL_2015](https://github.com/kurai021/ECSL_2015), `ejemplos/`
directory. This repository is the modern continuation of those demos.
Original example author: Richard Armuelles, according to the 2015 manifest.