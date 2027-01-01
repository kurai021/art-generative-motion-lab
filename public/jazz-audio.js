import { clamp } from './visual-math.js';

export const BEBOP_SCALES = {
  maj7: [0, 2, 4, 5, 7, 8, 9, 11],
  min7: [0, 2, 3, 4, 5, 7, 9, 10],
  dom7: [0, 2, 4, 5, 7, 9, 10, 11],
};

const CHORD_TYPES = {
  maj7: { intervals: [4, 7, 11, 14], tones: [0, 4, 7, 11] },
  min7: { intervals: [3, 7, 10, 14], tones: [0, 3, 7, 10] },
  dom7: { intervals: [4, 7, 10, 14], tones: [0, 4, 7, 10] },
};

function makeChord(name, rootPitchClass, type) {
  const root = 36 + rootPitchClass;
  const { intervals, tones } = CHORD_TYPES[type];

  return {
    name,
    type,
    root,
    rootPitchClass,
    tones,
    voicing: intervals.map((interval) => root + 12 + interval),
  };
}

const CHORDS = {
  Bbmaj7: makeChord('Bbmaj7', 10, 'maj7'),
  G7: makeChord('G7', 7, 'dom7'),
  Cm7: makeChord('Cm7', 0, 'min7'),
  F7: makeChord('F7', 5, 'dom7'),
  Dm7: makeChord('Dm7', 2, 'min7'),
  Fm7: makeChord('Fm7', 5, 'min7'),
  Bb7: makeChord('Bb7', 10, 'dom7'),
  Ebmaj7: makeChord('Ebmaj7', 3, 'maj7'),
  Ab7: makeChord('Ab7', 8, 'dom7'),
  D7: makeChord('D7', 2, 'dom7'),
  C7: makeChord('C7', 0, 'dom7'),
};

const A_SECTION = [
  ['Bbmaj7', 'G7'],
  ['Cm7', 'F7'],
  ['Dm7', 'G7'],
  ['Cm7', 'F7'],
  ['Fm7', 'Bb7'],
  ['Ebmaj7', 'Ab7'],
  ['Dm7', 'G7'],
  ['Cm7', 'F7'],
];

const BRIDGE = [
  ['D7', 'D7'],
  ['G7', 'G7'],
  ['C7', 'C7'],
  ['F7', 'F7'],
  ['D7', 'D7'],
  ['G7', 'G7'],
  ['C7', 'C7'],
  ['F7', 'F7'],
];

export const JAZZ_FORM = [
  ...A_SECTION,
  ...A_SECTION,
  ...BRIDGE,
  ...A_SECTION,
];

const COMPING_PATTERNS = [
  [1, 3, 6],
  [1, 5],
  [3, 6],
  [1, 3, 5, 7],
  [1, 6],
];

export function midiToFrequency(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function motionToMidi(x, chordName = 'C7') {
  const chord = CHORDS[chordName] ?? CHORDS.C7;
  const scale = BEBOP_SCALES[chord.type];
  const normalized = clamp((x + 8) / 16, 0, 1);
  const degree = Math.round(normalized * 11);
  const octave = Math.floor(degree / scale.length);
  const base = 60 + chord.rootPitchClass;

  return base + scale[degree % scale.length] + octave * 12;
}

function nearestChordTone(midi, chord) {
  let nearest = midi;
  let smallestDistance = Infinity;

  for (let candidate = midi - 12; candidate <= midi + 12; candidate += 1) {
    const pitchClass = ((candidate % 12) + 12) % 12;
    if (!chord.tones.includes(pitchClass)) continue;

    const distance = Math.abs(candidate - midi);
    if (distance < smallestDistance) {
      smallestDistance = distance;
      nearest = candidate;
    }
  }

  return nearest;
}

function chordAtStep(step) {
  const bar = Math.floor(step / 8) % JAZZ_FORM.length;
  const half = Math.floor((step % 8) / 4);
  const name = JAZZ_FORM[bar][half];

  return { name, chord: CHORDS[name] };
}

export class JazzAudio {
  constructor() {
    this.context = null;
    this.input = null;
    this.master = null;
    this.noiseBuffer = null;
    this.enabled = false;
    this.motion = null;
    this.lastMotionAt = -Infinity;
    this.lastMelodyNote = null;
    this.tempo = 184;
    this.swing = 0.6;
    this.step = 0;
    this.nextStepTime = 0;
    this.schedulerTimer = null;
  }

  setup() {
    const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;

    if (!AudioContextClass) {
      throw new Error('Web Audio is not available in this browser.');
    }

    const context = new AudioContextClass();
    this.context = context;
    this.input = context.createGain();
    this.master = context.createGain();
    this.master.gain.value = 0;

    const warmth = context.createBiquadFilter();
    warmth.type = 'lowshelf';
    warmth.frequency.value = 240;
    warmth.gain.value = 3;

    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -22;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;

    const impulseLength = Math.floor(context.sampleRate * 1.8);
    const impulse = context.createBuffer(2, impulseLength, context.sampleRate);

    for (let channel = 0; channel < impulse.numberOfChannels; channel += 1) {
      const samples = impulse.getChannelData(channel);
      for (let index = 0; index < impulseLength; index += 1) {
        const decay = (1 - index / impulseLength) ** 2.6;
        samples[index] = (Math.random() * 2 - 1) * decay;
      }
    }

    const reverb = context.createConvolver();
    reverb.buffer = impulse;
    const wet = context.createGain();
    wet.gain.value = 0.26;

    this.input.connect(this.master);
    this.input.connect(reverb);
    reverb.connect(wet);
    wet.connect(this.master);
    this.master.connect(warmth);
    warmth.connect(compressor);
    compressor.connect(context.destination);

    const noiseLength = context.sampleRate;
    this.noiseBuffer = context.createBuffer(1, noiseLength, context.sampleRate);
    const noise = this.noiseBuffer.getChannelData(0);
    for (let index = 0; index < noiseLength; index += 1) {
      noise[index] = Math.random() * 2 - 1;
    }

    this.nextStepTime = context.currentTime + 0.1;
  }

  async start() {
    if (!this.context) {
      this.setup();
    }

    await this.context.resume();

    if (this.nextStepTime < this.context.currentTime - 0.5) {
      this.nextStepTime = this.context.currentTime + 0.06;
    }
  }

  setEnabled(enabled) {
    if (!this.context || !this.master) return;

    this.enabled = enabled;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(enabled ? 0.38 : 0, now, 0.04);

    if (enabled) {
      this.nextStepTime = Math.max(this.nextStepTime, now + 0.06);
      this.startScheduler();
    } else {
      this.stopScheduler();
    }
  }

  startScheduler() {
    if (this.schedulerTimer !== null) return;
    this.schedulerTimer = setInterval(() => this.schedule(), 80);
  }

  stopScheduler() {
    clearInterval(this.schedulerTimer);
    this.schedulerTimer = null;
  }

  dispose() {
    this.stopScheduler();
    this.enabled = false;
    this.context?.close();
  }

  note(deviceId, x, y, z) {
    if (!this.context || this.context.state !== 'running') return;

    this.motion = { deviceId, x, y, z };
    this.lastMotionAt = this.context.currentTime;
  }

  schedule() {
    if (!this.context || !this.enabled) return;

    const now = this.context.currentTime;
    if (this.nextStepTime < now - 0.5) {
      this.nextStepTime = now + 0.05;
    }

    while (this.nextStepTime < now + 0.2) {
      this.scheduleStep(this.step, this.nextStepTime);
      const beat = 60 / this.tempo;
      this.nextStepTime +=
        this.step % 2 === 0 ? beat * this.swing : beat * (1 - this.swing);
      this.step += 1;
    }
  }

  scheduleStep(step, time) {
    const barStep = ((step % 8) + 8) % 8;
    const bar = Math.floor(step / 8);
    const { name: chordName, chord } = chordAtStep(step);
    const context = this.context;

    if (barStep % 2 === 0) {
      this.playBass(this.bassNoteForStep(step, barStep, chord), time);
    }

    if (COMPING_PATTERNS[bar % COMPING_PATTERNS.length].includes(barStep)) {
      this.playComping(chord.voicing, time);
    }

    this.playRide(time, barStep % 4 === 0 ? 0.9 : 0.55);
    if (barStep === 2 || barStep === 6) {
      this.playHiHat(time);
    }

    const motionIsRecent = context.currentTime - this.lastMotionAt < 0.3;
    if (!motionIsRecent || !this.motion) return;

    const probability = barStep % 2 === 1 ? 0.75 : 0.45;
    if (Math.random() < probability) {
      this.playMelody(this.motion, time, barStep, chordName, chord);
    }
  }

  bassNoteForStep(step, barStep, chord) {
    const beatInHalfBar = (barStep % 4) / 2;

    if (beatInHalfBar === 0) return chord.root;

    const nextChord = chordAtStep(step + 2).chord;
    const approach = nextChord.root > chord.root ? -1 : 1;
    return nextChord.root + approach;
  }

  createPanner(pan) {
    const panner = this.context.createStereoPanner?.();

    if (!panner) {
      return this.input;
    }

    panner.pan.value = clamp(pan, -1, 1);
    panner.connect(this.input);
    return panner;
  }

  playVoice(midi, time, duration, velocity, pan, brightness) {
    const context = this.context;
    const frequency = midiToFrequency(midi);
    const fundamental = context.createOscillator();
    const body = context.createOscillator();
    const harmonic = context.createOscillator();
    const bodyGain = context.createGain();
    const harmonicGain = context.createGain();
    const mix = context.createGain();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    const destination = this.createPanner(pan);

    fundamental.type = 'sine';
    fundamental.frequency.setValueAtTime(frequency, time);

    body.type = 'triangle';
    body.frequency.setValueAtTime(frequency, time);
    body.detune.value = (Math.random() - 0.5) * 5;
    bodyGain.gain.value = 0.22;

    harmonic.type = 'sine';
    harmonic.frequency.setValueAtTime(frequency * 2, time);
    harmonicGain.gain.value = 0.08;

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1300 + brightness * 2600, time);
    filter.Q.value = 0.7;

    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(velocity, time + 0.008);
    envelope.gain.exponentialRampToValueAtTime(
      velocity * 0.55,
      time + 0.09,
    );
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    fundamental.connect(mix);
    body.connect(bodyGain);
    bodyGain.connect(mix);
    harmonic.connect(harmonicGain);
    harmonicGain.connect(mix);
    mix.connect(filter);
    filter.connect(envelope);
    envelope.connect(destination);

    const stopAt = time + duration + 0.03;
    fundamental.start(time);
    body.start(time);
    harmonic.start(time);
    fundamental.stop(stopAt);
    body.stop(stopAt);
    harmonic.stop(stopAt);

    fundamental.addEventListener(
      'ended',
      () => {
        fundamental.disconnect();
        body.disconnect();
        harmonic.disconnect();
        bodyGain.disconnect();
        harmonicGain.disconnect();
        mix.disconnect();
        filter.disconnect();
        envelope.disconnect();
        if (destination !== this.input) destination.disconnect();
      },
      { once: true },
    );
  }

  playMelody(motion, time, barStep, chordName, chord) {
    const target = motionToMidi(motion.x, chordName);
    let midi;

    if (this.lastMelodyNote === null) {
      midi = target;
    } else {
      const delta = target - this.lastMelodyNote;
      const direction =
        Math.sign(delta) || (Math.random() < 0.5 ? -1 : 1);
      const distance = Math.abs(delta);
      const stepSize =
        distance > 7 ? 3 + Math.floor(Math.random() * 2) : Math.random() < 0.72 ? 1 : 2;

      midi =
        this.lastMelodyNote +
        direction * Math.max(1, Math.min(stepSize, distance || 1));

      if (barStep % 2 === 0 && Math.random() < 0.7) {
        midi = nearestChordTone(midi, chord);
      } else if (Math.random() < 0.45) {
        midi += Math.random() < 0.5 ? -1 : 1;
      }

      if (midi === this.lastMelodyNote) {
        midi += direction;
      }
    }

    midi = Math.round(clamp(midi, 50, 92));
    this.lastMelodyNote = midi;

    const energy = clamp(
      Math.hypot(motion.x, motion.y, motion.z) / 16,
      0,
      1,
    );
    const duration = barStep % 2 === 1 ? 0.14 : 0.24;
    const velocity = 0.055 + energy * 0.06 + Math.random() * 0.012;
    const pan = clamp(motion.x / 9, -1, 1);
    const brightness = clamp(Math.abs(motion.z) / 10, 0, 1);
    const humanizedTime = time + (Math.random() - 0.5) * 0.008;

    this.playVoice(
      midi,
      humanizedTime,
      duration,
      velocity,
      pan,
      brightness,
    );

    if (Math.random() < 0.18) {
      const passingNote = midi + (target >= midi ? 1 : -1);
      this.lastMelodyNote = passingNote;
      this.playVoice(
        passingNote,
        humanizedTime + 0.07,
        0.1,
        velocity * 0.65,
        pan,
        brightness,
      );
    }
  }

  playComping(voicing, time) {
    voicing.forEach((midi, index) => {
      this.playVoice(
        midi,
        time + index * 0.007,
        0.24 + Math.random() * 0.12,
        0.024 + Math.random() * 0.01,
        (index - 1.5) * 0.22,
        0.35,
      );
    });
  }

  playBass(midi, time) {
    const context = this.context;
    const fundamental = context.createOscillator();
    const body = context.createOscillator();
    const bodyGain = context.createGain();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    const destination = this.createPanner(-0.15);
    const duration = 0.34;

    fundamental.type = 'sine';
    fundamental.frequency.setValueAtTime(midiToFrequency(midi), time);
    body.type = 'triangle';
    body.frequency.setValueAtTime(midiToFrequency(midi), time);
    bodyGain.gain.value = 0.25;

    filter.type = 'lowpass';
    filter.frequency.value = 480;
    filter.Q.value = 0.8;

    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(0.17, time + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    fundamental.connect(filter);
    body.connect(bodyGain);
    bodyGain.connect(filter);
    filter.connect(envelope);
    envelope.connect(destination);

    fundamental.start(time);
    body.start(time);
    fundamental.stop(time + duration + 0.03);
    body.stop(time + duration + 0.03);

    fundamental.addEventListener(
      'ended',
      () => {
        fundamental.disconnect();
        body.disconnect();
        bodyGain.disconnect();
        filter.disconnect();
        envelope.disconnect();
        if (destination !== this.input) destination.disconnect();
      },
      { once: true },
    );
  }

  playRide(time, accent) {
    const context = this.context;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    const duration = accent > 0.7 ? 0.32 : 0.18;

    source.buffer = this.noiseBuffer;
    filter.type = 'highpass';
    filter.frequency.value = 5200;
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(
      0.018 * accent,
      time + 0.003,
    );
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.input);
    source.start(time, Math.random() * 0.5, duration + 0.02);
    source.stop(time + duration + 0.03);
    source.addEventListener(
      'ended',
      () => {
        source.disconnect();
        filter.disconnect();
        envelope.disconnect();
      },
      { once: true },
    );
  }

  playHiHat(time) {
    const context = this.context;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    const duration = 0.07;

    source.buffer = this.noiseBuffer;
    filter.type = 'highpass';
    filter.frequency.value = 7600;
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(0.025, time + 0.002);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.input);
    source.start(time, Math.random() * 0.5, duration + 0.02);
    source.stop(time + duration + 0.03);
    source.addEventListener(
      'ended',
      () => {
        source.disconnect();
        filter.disconnect();
        envelope.disconnect();
      },
      { once: true },
    );
  }
}