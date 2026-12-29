import type { WeatherMode } from './types';

/**
 * Original synthesized Web Audio engine for Mumbai Local EMU.
 * Zero copyrighted audio files; unlocked cleanly on first user gesture.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private motorOsc1: OscillatorNode | null = null;
  private motorOsc2: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private motorFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = true;
  private unlocked = false;

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.55 : 0;
      this.masterGain.connect(this.ctx.destination);

      // Shared white noise buffer for brake hiss, rain, and rail joints
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;

      // Iconic traction motor inverter whine (dual harmonic oscillators)
      this.motorFilter = this.ctx.createBiquadFilter();
      this.motorFilter.type = 'bandpass';
      this.motorFilter.frequency.value = 260;
      this.motorFilter.Q.value = 3.2;

      this.motorGain = this.ctx.createGain();
      this.motorGain.gain.value = 0;

      this.motorOsc1 = this.ctx.createOscillator();
      this.motorOsc1.type = 'sawtooth';
      this.motorOsc1.frequency.value = 110;

      this.motorOsc2 = this.ctx.createOscillator();
      this.motorOsc2.type = 'triangle';
      this.motorOsc2.frequency.value = 220;

      this.motorOsc1.connect(this.motorFilter);
      this.motorOsc2.connect(this.motorFilter);
      this.motorFilter.connect(this.motorGain);
      this.motorGain.connect(this.masterGain);

      this.motorOsc1.start();
      this.motorOsc2.start();

      // Monsoon rain bed
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = this.noiseBuffer;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'lowpass';
      rainFilter.frequency.value = 1600;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();

      this.unlocked = true;
    } catch {
      // Silently ignore if browser blocks audio
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.55 : 0, this.ctx.currentTime, 0.05);
    }
  }

  public updateContinuous(
    speedMps: number,
    powerNotch: number,
    weather: WeatherMode,
    active: boolean
  ): void {
    if (!this.unlocked || !this.ctx || !this.motorOsc1 || !this.motorOsc2 || !this.motorGain || !this.motorFilter || !this.rainGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const speedKmh = speedMps * 3.6;

    if (!active) {
      this.motorGain.gain.setTargetAtTime(0, now, 0.1);
      this.rainGain.gain.setTargetAtTime(0, now, 0.15);
      return;
    }

    // Authentic stepped inverter-like whine pitch curve
    const baseFreq = speedKmh < 16
      ? 145 + speedKmh * 18
      : speedKmh < 42
        ? 210 + (speedKmh - 16) * 14
        : 315 + (speedKmh - 42) * 8.5;

    const loadBoost = powerNotch > 0 ? 0.045 + powerNotch * 0.008 : 0.014;
    const motorVol = speedKmh < 0.8 ? 0 : Math.min(0.11, loadBoost * Math.min(1, speedKmh / 12));

    this.motorOsc1.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.motorOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.06);
    this.motorFilter.frequency.setTargetAtTime(baseFreq * 1.65, now, 0.06);
    this.motorGain.gain.setTargetAtTime(motorVol, now, 0.08);

    const rainTarget = weather === 'monsoon' ? 0.085 : 0;
    this.rainGain.gain.setTargetAtTime(rainTarget, now, 0.25);
  }

  public playRailJoint(speedMps: number): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer || !this.enabled) return;
    if (speedMps < 1.2) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.22, 0.04 + speedMps * 0.007);

    const hit = (offset: number, gainMul: number) => {
      if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 180 + Math.min(120, speedMps * 4);
      flt.Q.value = 2.0;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol * gainMul, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.065);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.masterGain);
      src.start(now + offset);
      src.stop(now + offset + 0.08);
    };

    // Classic railway double thud ("ba-dum")
    hit(0, 1.0);
    hit(Math.max(0.07, 0.14 - speedMps * 0.003), 0.72);
  }

  public playHorn(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const freqs = [295, 368];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = 1250;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.045);
      g.gain.setValueAtTime(0.105, now + 0.42);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
      osc.connect(flt);
      flt.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.66);
    }
  }

  public playGuardDoubleBell(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    for (const offset of [0, 0.24]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1480, now + offset);
      const over = this.ctx.createOscillator();
      over.type = 'sine';
      over.frequency.setValueAtTime(2960, now + offset);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.22);
      osc.connect(g);
      over.connect(g);
      g.connect(this.masterGain);
      osc.start(now + offset);
      over.start(now + offset);
      osc.stop(now + offset + 0.25);
      over.stop(now + offset + 0.25);
    }
  }

  public playBellAck(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(1240, now + 0.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playBrakeHiss(durationS = 0.55, volume = 0.15): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer || !this.enabled) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'highpass';
    flt.frequency.value = 1850;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(volume, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + durationS);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + durationS + 0.05);
  }

  public playAtpChime(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(740, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playCollisionCrunch(intensity = 0.7): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer || !this.enabled) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.25, Math.min(1, intensity));

    // Heavy low metallic thud
    const sub = this.ctx.createOscillator();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.38);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.28 * clamped, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.45);

    // Screeching crunch noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(620, now);
    flt.frequency.exponentialRampToValueAtTime(240, now + 0.55);
    flt.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32 * clamped, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.7);
  }

  public destroy(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.unlocked = false;
  }
}
