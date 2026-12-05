import { describe, expect, it } from 'vitest';
import { detectAudioContainer, validateRecordingAudio } from './recordingService';

function buildPcmWav(samples: number[], sampleRate = 8000): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(samples[i]))), 44 + i * 2);
  }
  return buf;
}

describe('recordingService audio validator', () => {
  it('detects WAV and MP3 headers', () => {
    const wav = buildPcmWav(new Array(8000).fill(0));
    expect(detectAudioContainer(wav).format).toBe('wav');
    const mp3 = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]);
    expect(detectAudioContainer(mp3).format).toBe('mp3');
  });

  it('rejects WAV <= 2s, flat silence, and constant 440Hz sine tone', () => {
    const shortWav = buildPcmWav(new Array(8000).fill(1500));
    expect(validateRecordingAudio(shortWav).valid).toBe(false);

    const silentWav = buildPcmWav(new Array(24000).fill(0));
    expect(validateRecordingAudio(silentWav).valid).toBe(false);

    // 440Hz constant pure tone for 4 seconds
    const tone440 = Array.from({ length: 32000 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / 8000) * 1800);
    const res440 = validateRecordingAudio(buildPcmWav(tone440));
    expect(res440.valid).toBe(false);
    expect(res440.isPureTone).toBe(true);
  });

  it('accepts multi-frequency varying voice-like WAV > 2s', () => {
    const speechLike = Array.from({ length: 32000 }, (_, i) => {
      const f = 180 + Math.sin(i / 350) * 140 + Math.cos(i / 120) * 90;
      const env = i % 1600 < 900 ? 4500 : 800;
      return Math.sin((2 * Math.PI * f * i) / 8000) * env;
    });
    const res = validateRecordingAudio(buildPcmWav(speechLike));
    expect(res.valid).toBe(true);
    expect(res.durationSec).toBe(4);
    expect(res.isPureTone).toBe(false);
  });
});
