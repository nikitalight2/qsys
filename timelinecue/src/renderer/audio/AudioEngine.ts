// Nikita Visual Arts – nikitavisual.art
// Web Audio playback engine and master clock.
//
// Position is derived only from the audio clock: U = startOffset + (heardCtx - startedAtCtx),
// where heardCtx is the context time of the sample currently leaving the output
// (AudioContext.getOutputTimestamp), so cues line up with what is heard.

export class AudioEngine {
  readonly ctx: AudioContext;
  private gain: GainNode;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private startOffset = 0;
  private startedAtCtx = 0;
  private loop = false;
  playing = false;
  onDeviceProblem?: (msg: string) => void;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.gain = this.ctx.createGain();
    this.gain.connect(this.ctx.destination);
    this.ctx.addEventListener('statechange', () => {
      const st = this.ctx.state as string;
      if (this.playing && st !== 'running') {
        this.onDeviceProblem?.(`Audio output stopped (state: ${st}). Check the audio device.`);
      }
    });
    navigator.mediaDevices?.addEventListener?.('devicechange', () => {
      if (this.playing) this.onDeviceProblem?.('Audio devices changed during playback. Check that sound still reaches the right output.');
    });
    // Newer Chromium versions fire 'error' when the output device fails.
    this.ctx.addEventListener('error' as keyof BaseAudioContextEventMap, () => {
      this.onDeviceProblem?.('The audio device reported an error.');
    });
  }

  async decode(data: Uint8Array): Promise<AudioBuffer> {
    const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    return this.ctx.decodeAudioData(ab);
  }

  setBuffer(buf: AudioBuffer | null): void {
    this.stopSource();
    this.playing = false;
    this.buffer = buf;
  }

  get hasBuffer(): boolean {
    return this.buffer !== null;
  }

  get duration(): number {
    return this.buffer?.duration ?? 0;
  }

  setVolume(v: number): void {
    this.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, v)), this.ctx.currentTime, 0.01);
  }

  /** Context time of the sample being heard at performance time perfMs. */
  heardCtxAt(perfMs: number): number {
    const ts = this.ctx.getOutputTimestamp?.();
    if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.performanceTime > 0 && ts.contextTime > 0) {
      return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
    }
    // Fallback: no output timestamp yet (output just started). Approximate with currentTime minus latency.
    return this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0);
  }

  /** Estimated output latency in ms (difference between scheduled and heard time). */
  outputLatencyMs(): number {
    const heard = this.heardCtxAt(performance.now());
    return Math.max(0, (this.ctx.currentTime - heard) * 1000);
  }

  /** Unwrapped position at performance time perfMs (only meaningful while playing). */
  uAt(perfMs: number): number {
    const heard = this.heardCtxAt(perfMs);
    return this.startOffset + Math.max(0, heard - this.startedAtCtx);
  }

  /** Performance time (ms) at which the unwrapped position reaches u. */
  perfAtU(u: number): number {
    const ctxTime = this.startedAtCtx + (u - this.startOffset);
    const ts = this.ctx.getOutputTimestamp?.();
    if (ts && ts.performanceTime !== undefined && ts.contextTime !== undefined && ts.performanceTime > 0 && ts.contextTime > 0) {
      return ts.performanceTime + (ctxTime - ts.contextTime) * 1000;
    }
    const now = performance.now();
    return now + (ctxTime - this.heardCtxAt(now)) * 1000;
  }

  /** Starts playback at unwrapped position u (song position = u mod D with loop). */
  async play(u: number, songPos: number): Promise<void> {
    if (!this.buffer) return;
    if (this.ctx.state !== 'running') await this.ctx.resume();
    this.stopSource();
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = this.loop;
    src.connect(this.gain);
    const offset = Math.max(0, Math.min(songPos, this.buffer.duration));
    this.startedAtCtx = this.ctx.currentTime;
    this.startOffset = u;
    src.start(this.startedAtCtx, offset);
    this.source = src;
    this.playing = true;
  }

  /** Stops the source; returns nothing. Position bookkeeping is the controller's job. */
  stop(): void {
    this.stopSource();
    this.playing = false;
  }

  setLoop(loop: boolean): void {
    this.loop = loop;
    if (this.source) this.source.loop = loop;
  }

  /** Re-anchor the clock mapping so that the current unwrapped time u maps to newU (no audible change). */
  rebase(u: number, newU: number): void {
    this.startOffset += newU - u;
  }

  private stopSource(): void {
    if (this.source) {
      try { this.source.stop(); } catch { /* already stopped */ }
      this.source.disconnect();
      this.source = null;
    }
  }
}
