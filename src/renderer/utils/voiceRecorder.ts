/**
 * Запись 16 kHz mono 16-bit PCM WAV в renderer через Web Audio API
 * (без нативных Node-аддонов и сторонних библиотек).
 */

const TARGET_SAMPLE_RATE = 16000;
const MAX_RECORD_MS = 30_000;

function downsampleBuffer(samples: Float32Array, inputRate: number, outputRate: number): Float32Array {
  if (outputRate >= inputRate) return samples;
  const ratio = inputRate / outputRate;
  const outLen = Math.round(samples.length / ratio);
  const result = new Float32Array(outLen);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < samples.length; i++) {
      accum += samples[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

export function encodeWav16kMono(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): ArrayBuffer {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private inputSampleRate = 48000;
  private maxTimer: number | null = null;
  private active = false;

  public isRecording(): boolean {
    return this.active;
  }

  public async start(onAutoStop?: () => void): Promise<void> {
    if (this.active) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const ctx = new AudioContext();
    this.inputSampleRate = ctx.sampleRate || 48000;
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);

    this.chunks = [];
    processor.onaudioprocess = (ev) => {
      if (!this.active) return;
      const input = ev.inputBuffer.getChannelData(0);
      this.chunks.push(new Float32Array(input));
    };

    source.connect(processor);
    processor.connect(ctx.destination);

    this.stream = stream;
    this.ctx = ctx;
    this.source = source;
    this.processor = processor;
    this.active = true;

    this.maxTimer = window.setTimeout(() => {
      if (this.active && onAutoStop) {
        onAutoStop();
      }
    }, MAX_RECORD_MS);
  }

  public async stop(): Promise<ArrayBuffer | null> {
    if (!this.active) return null;
    this.active = false;
    this.cleanupNodes();

    const totalLen = this.chunks.reduce((acc, c) => acc + c.length, 0);
    if (totalLen < this.inputSampleRate * 0.2) {
      this.chunks = [];
      return null;
    }

    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of this.chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    this.chunks = [];

    const downsampled = downsampleBuffer(merged, this.inputSampleRate, TARGET_SAMPLE_RATE);
    return encodeWav16kMono(downsampled, TARGET_SAMPLE_RATE);
  }

  public cancel(): void {
    this.active = false;
    this.chunks = [];
    this.cleanupNodes();
  }

  private cleanupNodes(): void {
    if (this.maxTimer !== null) {
      window.clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    try {
      this.processor?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.source?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    try {
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.processor = null;
    this.source = null;
    this.stream = null;
    this.ctx = null;
  }
}
