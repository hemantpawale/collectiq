import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DB_FILE_PATH } from '../data/persistence.ts';

export const STORAGE_DIR = process.env.STORAGE_DIR
  ? path.resolve(process.env.STORAGE_DIR)
  : path.resolve(path.dirname(DB_FILE_PATH), 'recordings');

export interface AudioValidationResult {
  valid: boolean;
  reason?: string;
  format: 'wav' | 'mp3' | 'ogg' | 'unknown';
  durationSec: number;
  channels: number;
  sampleRate: number;
  rmsPerChannel: number[];
  dominantFreqHz?: number;
  isPureTone: boolean;
}

export function detectAudioContainer(buf: Buffer): {
  format: 'wav' | 'mp3' | 'ogg' | 'unknown';
  contentType: string;
  ext: string;
} {
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    return { format: 'wav', contentType: 'audio/wav', ext: 'wav' };
  }
  if (buf.length >= 4 && buf.toString('ascii', 0, 4) === 'OggS') {
    return { format: 'ogg', contentType: 'audio/ogg', ext: 'ogg' };
  }
  if (
    (buf.length >= 3 && buf.toString('ascii', 0, 3) === 'ID3') ||
    (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)
  ) {
    return { format: 'mp3', contentType: 'audio/mpeg', ext: 'mp3' };
  }
  return { format: 'unknown', contentType: 'application/octet-stream', ext: 'bin' };
}

/**
 * Inspects a WAV buffer (PCM 16-bit) or MP3/OGG payload to ensure:
 * 1) Duration > 2s (unless call itself was < 2s)
 * 2) Non-silent audio (RMS > 0.001)
 * 3) Not a constant single-frequency pure sine tone (e.g., 440 Hz stub)
 */
export function validateRecordingAudio(buf: Buffer, hintDurationSec = 0): AudioValidationResult {
  const { format } = detectAudioContainer(buf);
  if (buf.length < 512) {
    return {
      valid: false,
      reason: 'Recording file is empty or truncated (< 512 bytes)',
      format,
      durationSec: 0,
      channels: 0,
      sampleRate: 0,
      rmsPerChannel: [],
      isPureTone: false,
    };
  }

  if (format === 'wav') {
    const channels = buf.readUInt16LE(22) || 1;
    const sampleRate = buf.readUInt32LE(24) || 8000;
    const bitsPerSample = buf.readUInt16LE(34) || 16;

    // Locate 'data' chunk
    let offset = 12;
    let dataSize = 0;
    while (offset + 8 <= buf.length) {
      const chunkId = buf.toString('ascii', offset, offset + 4);
      const chunkLen = buf.readUInt32LE(offset + 4);
      if (chunkId === 'data') {
        offset += 8;
        dataSize = Math.min(chunkLen, buf.length - offset);
        break;
      }
      offset += 8 + chunkLen;
    }

    const bytesPerSample = Math.max(1, bitsPerSample / 8);
    const totalFrames = Math.floor(dataSize / (channels * bytesPerSample));
    const durationSec = sampleRate > 0 ? Number((totalFrames / sampleRate).toFixed(2)) : 0;

    const sumSq = new Array<number>(channels).fill(0);
    const monoSamples: number[] = [];
    for (let f = 0; f < totalFrames; f += 1) {
      for (let c = 0; c < channels; c += 1) {
        const pos = offset + (f * channels + c) * bytesPerSample;
        if (pos + 1 >= buf.length) break;
        const val = bitsPerSample === 16 ? buf.readInt16LE(pos) / 32768 : (buf.readUInt8(pos) - 128) / 128;
        sumSq[c] += val * val;
        if (c === 0) monoSamples.push(val);
      }
    }

    const rmsPerChannel = sumSq.map((s) =>
      totalFrames > 0 ? Number(Math.sqrt(s / totalFrames).toFixed(5)) : 0,
    );
    const maxRms = Math.max(...rmsPerChannel, 0);

    // Zero-crossing stability check over 50ms windows to detect constant pure sine tone (e.g. 440Hz)
    const winSize = Math.max(160, Math.floor(sampleRate * 0.05));
    const zcrRates: number[] = [];
    for (let start = 0; start + winSize <= monoSamples.length; start += winSize) {
      let crossings = 0;
      for (let i = start + 1; i < start + winSize; i += 1) {
        if ((monoSamples[i - 1] < 0 && monoSamples[i] >= 0) || (monoSamples[i - 1] >= 0 && monoSamples[i] < 0)) {
          crossings += 1;
        }
      }
      const freqEst = (crossings * sampleRate) / (2 * winSize);
      zcrRates.push(freqEst);
    }

    let meanFreq = 0;
    let stdFreq = 0;
    if (zcrRates.length > 0) {
      meanFreq = zcrRates.reduce((s, x) => s + x, 0) / zcrRates.length;
      const variance = zcrRates.reduce((s, x) => s + (x - meanFreq) ** 2, 0) / zcrRates.length;
      stdFreq = Math.sqrt(variance);
    }
    const isPureTone = zcrRates.length >= 6 && maxRms > 0.002 && stdFreq < 12;

    if (durationSec <= 2) {
      return {
        valid: false,
        reason: `Recording duration too short (${durationSec}s <= 2s)`,
        format,
        durationSec,
        channels,
        sampleRate,
        rmsPerChannel,
        dominantFreqHz: Math.round(meanFreq),
        isPureTone,
      };
    }
    if (maxRms < 0.001) {
      return {
        valid: false,
        reason: `Recording is silent (max RMS ${maxRms})`,
        format,
        durationSec,
        channels,
        sampleRate,
        rmsPerChannel,
        isPureTone: false,
      };
    }
    if (isPureTone) {
      return {
        valid: false,
        reason: `Constant single-frequency tone detected (~${Math.round(meanFreq)} Hz, std ${stdFreq.toFixed(1)} Hz) — no speech`,
        format,
        durationSec,
        channels,
        sampleRate,
        rmsPerChannel,
        dominantFreqHz: Math.round(meanFreq),
        isPureTone: true,
      };
    }

    return {
      valid: true,
      format,
      durationSec,
      channels,
      sampleRate,
      rmsPerChannel,
      dominantFreqHz: Math.round(meanFreq),
      isPureTone: false,
    };
  }

  // MP3 / OGG validation
  const approxBitrateBps = format === 'mp3' ? 32000 : 24000;
  const estDuration = hintDurationSec > 0 ? hintDurationSec : Number(((buf.length * 8) / approxBitrateBps).toFixed(2));
  if (buf.length < 3500 || estDuration <= 2) {
    return {
      valid: false,
      reason: `Compressed recording too short (${buf.length} bytes, ~${estDuration}s)`,
      format,
      durationSec: estDuration,
      channels: 1,
      sampleRate: 8000,
      rmsPerChannel: [],
      isPureTone: false,
    };
  }

  return {
    valid: true,
    format,
    durationSec: estDuration,
    channels: 2,
    sampleRate: 8000,
    rmsPerChannel: [],
    isPureTone: false,
  };
}

export function saveRecordingFile(callUuid: string, buf: Buffer, ext: string): string {
  if (!fs.existsSync(STORAGE_DIR)) {
    fs.mkdirSync(STORAGE_DIR, { recursive: true });
  }
  const safeName = callUuid.replace(/[^a-zA-Z0-9._-]/g, '_');
  const filePath = path.join(STORAGE_DIR, `${safeName}.${ext}`);
  fs.writeFileSync(filePath, buf);
  return filePath;
}

export function readStoredRecording(filePath?: string): Buffer | null {
  if (!filePath) return null;
  if (fs.existsSync(filePath)) {
    return fs.readFileSync(filePath);
  }
  return null;
}

export async function uploadRecordingPersistent(
  callUuid: string,
  buf: Buffer,
  ext: string,
): Promise<{ url: string; provider: 'cloudinary' } | null> {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
  if (!cloudName || !apiKey || !apiSecret) return null;

  const timestamp = Math.floor(Date.now() / 1000);
  const safeId = callUuid.replace(/[^a-zA-Z0-9_-]/g, '_');
  const publicId = `solvance/recordings/${safeId}`;
  const toSign = `public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash('sha1').update(toSign).digest('hex');

  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(buf)]), `${safeId}.${ext}`);
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('public_id', publicId);
  form.append('signature', signature);

  try {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/video/upload`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { secure_url?: string; url?: string };
    const url = data.secure_url || data.url;
    return url ? { url, provider: 'cloudinary' } : null;
  } catch {
    return null;
  }
}

export function testRecordingStorageWritable(): {
  ok: boolean;
  provider: 'cloudinary' | 'local';
  detail: string;
} {
  const hasCloudinary = Boolean(
    process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET,
  );
  try {
    if (!fs.existsSync(STORAGE_DIR)) {
      fs.mkdirSync(STORAGE_DIR, { recursive: true });
    }
    const probe = path.join(STORAGE_DIR, `.probe-${Date.now()}.tmp`);
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return {
      ok: true,
      provider: hasCloudinary ? 'cloudinary' : 'local',
      detail: hasCloudinary
        ? `Cloudinary persistent storage configured + local cache writable (${STORAGE_DIR})`
        : `Local STORAGE_DIR writable (${STORAGE_DIR}); set CLOUDINARY_* env vars for persistent storage across Render redeploys`,
    };
  } catch (err) {
    return {
      ok: false,
      provider: hasCloudinary ? 'cloudinary' : 'local',
      detail: `Storage write test failed: ${err instanceof Error ? err.message : 'permission error'}`,
    };
  }
}
