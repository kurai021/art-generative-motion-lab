import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BEBOP_SCALES,
  JAZZ_FORM,
  midiToFrequency,
  motionToMidi,
} from '../public/jazz-audio.js';

test('the form has 32 bars of AABA rhythm changes', () => {
  assert.equal(JAZZ_FORM.length, 32);
  assert.deepEqual(JAZZ_FORM[0], ['Bbmaj7', 'G7']);
  assert.deepEqual(JAZZ_FORM[8], ['Bbmaj7', 'G7']);
  assert.deepEqual(JAZZ_FORM[16], ['D7', 'D7']);
  assert.deepEqual(JAZZ_FORM[31], ['Cm7', 'F7']);
});

test('MIDI conversion uses A440 as reference', () => {
  assert.equal(midiToFrequency(69), 440);
  assert.ok(Math.abs(midiToFrequency(60) - 261.6256) < 0.001);
});

test('motion produces notes from the chord bebop scale', () => {
  const pitchClasses = new Set(BEBOP_SCALES.dom7);

  for (let x = -12; x <= 12; x += 0.25) {
    const midi = motionToMidi(x, 'C7');
    assert.ok(Number.isInteger(midi));
    assert.ok(midi >= 55 && midi <= 90);
    assert.ok(pitchClasses.has(midi % 12));
  }
});

test('the extremes of motion open up the melodic register', () => {
  assert.equal(motionToMidi(-8, 'C7'), 60);
  assert.equal(motionToMidi(8, 'C7'), 77);
});

test('the scale changes with the rhythm changes harmony', () => {
  const bbMajorPitchClasses = new Set(
    BEBOP_SCALES.maj7.map((interval) => (10 + interval) % 12),
  );
  const midi = motionToMidi(0, 'Bbmaj7');

  assert.ok(bbMajorPitchClasses.has(midi % 12));
});