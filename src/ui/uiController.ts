import type { GameSimulation } from '../core/simulation';
import type {
  BranchId,
  Direction,
  HudToast,
  LineId,
  ServiceType,
  SessionConfig,
  SignalAspect,
  TimeOfDay,
  WeatherMode,
} from '../core/types';

export interface UiCallbacks {
  onStart: (cfg: SessionConfig) => void;
  onRestart: () => void;
  onMenu: () => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onToggleDebug: () => void;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export class UiController {
  private readonly root: HTMLElement;
  private readonly callbacks: UiCallbacks;
  private draftConfig: SessionConfig;
  private lastPhase = '';
  private lastReportHidden = false;
  private toasts: HudToast[] = [];
  private nextToastId = 1;

  // Cached HUD element references to avoid full innerHTML churn at runtime
  private elStationName: HTMLElement | null = null;
  private elStationMeta: HTMLElement | null = null;
  private elSignalId: HTMLElement | null = null;
  private elSignalDist: HTMLElement | null = null;
  private elLensTop: HTMLElement | null = null;
  private elLensGreen: HTMLElement | null = null;
  private elLensMid: HTMLElement | null = null;
  private elLensRed: HTMLElement | null = null;
  private elLimit: HTMLElement | null = null;
  private elTime: HTMLElement | null = null;
  private elMass: HTMLElement | null = null;
  private elSpeed: HTMLElement | null = null;
  private elPowerVal: HTMLElement | null = null;
  private elBrakeVal: HTMLElement | null = null;
  private elPowerSlider: HTMLInputElement | null = null;
  private elBrakeSlider: HTMLInputElement | null = null;
  private elPressureFill: HTMLElement | null = null;
  private elBellBtn: HTMLButtonElement | null = null;
  private elEmergBtn: HTMLButtonElement | null = null;
  private elStopAlignBar: HTMLElement | null = null;
  private elStopAlignText: HTMLElement | null = null;
  private elStopAlignMarker: HTMLElement | null = null;
  private elToastArea: HTMLElement | null = null;
  private elCrashBanner: HTMLElement | null = null;
  private elDebugBox: HTMLElement | null = null;
  private elMuteBtn: HTMLButtonElement | null = null;
  private elDebugBtn: HTMLButtonElement | null = null;
  private elPauseBtn: HTMLButtonElement | null = null;

  private lastToastKey = '';
  private hudUpdateAccum = 0;

  constructor(root: HTMLElement, initialConfig: SessionConfig, callbacks: UiCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.draftConfig = { ...initialConfig };
  }

  public addToast(text: string, tone: HudToast['tone'] = 'info', ttl = 3.2): void {
    this.toasts.push({ id: this.nextToastId++, text, tone, ttl });
    if (this.toasts.length > 3) this.toasts.shift();
  }

  public syncConfig(cfg: SessionConfig): void {
    this.draftConfig = { ...cfg };
  }

  public tick(sim: GameSimulation, dt: number, fps: number, visiblePeople: number): void {
    // Update toast TTLs
    let changed = false;
    for (let i = this.toasts.length - 1; i >= 0; i -= 1) {
      this.toasts[i].ttl -= dt;
      if (this.toasts[i].ttl <= 0) {
        this.toasts.splice(i, 1);
        changed = true;
      }
    }

    if (sim.phase !== this.lastPhase || (sim.phase === 'ended' && sim.reportHidden !== this.lastReportHidden)) {
      this.lastPhase = sim.phase;
      this.lastReportHidden = sim.reportHidden;
      if (sim.phase === 'menu') this.renderMenu();
      else if (sim.phase === 'ended') {
        if (sim.reportHidden) this.renderHiddenReportPill(sim);
        else this.renderReport(sim);
      }
      else this.renderHud(sim);
    }

    if (sim.phase === 'running' || sim.phase === 'paused') {
      this.hudUpdateAccum += dt;
      if (this.hudUpdateAccum >= 0.08 || changed) {
        this.hudUpdateAccum = 0;
        this.updateHudValues(sim, fps, visiblePeople);
      }
    }
  }

  private renderMenu(): void {
    this.clearRefs();
    const cfg = this.draftConfig;

    const lineBtn = (val: LineId, label: string) =>
      `<button class="chip ${cfg.line === val ? 'active' : ''}" data-line="${val}">${label}</button>`;
    const branchBtn = (val: BranchId, label: string) =>
      `<button class="chip ${cfg.branch === val ? 'active' : ''}" data-branch="${val}">${label}</button>`;
    const svcBtn = (val: ServiceType, label: string) =>
      `<button class="chip ${cfg.serviceType === val ? 'active' : ''}" data-svc="${val}">${label}</button>`;
    const dirBtn = (val: Direction, label: string) =>
      `<button class="chip ${cfg.direction === val ? 'active' : ''}" data-dir="${val}">${label}</button>`;
    const timeBtn = (val: TimeOfDay, label: string) =>
      `<button class="chip ${cfg.timeOfDay === val ? 'active' : ''}" data-time="${val}">${label}</button>`;
    const weatherBtn = (val: WeatherMode, label: string) =>
      `<button class="chip ${cfg.weather === val ? 'active' : ''}" data-weather="${val}">${label}</button>`;

    const routeSummary = cfg.line === 'WR'
      ? `Western Line • Churchgate ↔ Dahanu Road (37 stations • ${cfg.serviceType === 'fast' ? 'Fast' : 'Slow'})`
      : `Central Line • CSMT ↔ ${cfg.branch === 'kasara' ? 'Kasara (37 stn)' : 'Khopoli (40 stn)'} • ${cfg.serviceType === 'fast' ? 'Fast (Parsik Tunnel)' : 'Slow'}`;

    this.root.innerHTML = `
      <div class="menu-overlay pointer-auto">
        <div class="menu-card">
          <div class="menu-badge">Stage 2: City • Full Network (88 Stations)</div>
          <h1 class="menu-title">Mumbai Local</h1>
          <p class="menu-subtitle">${routeSummary}</p>

          <div class="menu-grid">
            <div class="menu-section">
              <div class="menu-label">Line</div>
              <div class="chip-row">
                ${lineBtn('WR', 'Western (37)')}
                ${lineBtn('CR', 'Central (Trunk + Branches)')}
              </div>
            </div>

            <div class="menu-section">
              <div class="menu-label">Service Pattern</div>
              <div class="chip-row">
                ${svcBtn('slow', 'Slow (All Stops)')}
                ${svcBtn('fast', 'Fast ([F] Halts)')}
              </div>
            </div>

            ${cfg.line === 'CR' ? `
            <div class="menu-section">
              <div class="menu-label">Central Branch</div>
              <div class="chip-row">
                ${branchBtn('kasara', 'Kasara')}
                ${branchBtn('khopoli', 'Khopoli (via Karjat)')}
              </div>
            </div>` : ''}

            <div class="menu-section">
              <div class="menu-label">Direction</div>
              <div class="chip-row">
                ${dirBtn('down', 'Down (Away from Mumbai)')}
                ${dirBtn('up', 'Up (Towards Mumbai)')}
              </div>
            </div>

            <div class="menu-section">
              <div class="menu-label">Weather & Rail Adhesion</div>
              <div class="chip-row">
                ${weatherBtn('clear', 'Clear')}
                ${weatherBtn('monsoon', 'Monsoon')}
                ${weatherBtn('fog', 'Fog')}
              </div>
            </div>

            <div class="menu-section">
              <div class="menu-label">Time of Day</div>
              <div class="chip-row">
                ${timeBtn('morning_peak', 'Morning')}
                ${timeBtn('afternoon', 'Afternoon')}
                ${timeBtn('evening_peak', 'Evening')}
                ${timeBtn('late_night', 'Night')}
              </div>
            </div>

            <div class="menu-section">
              <div class="menu-label">Traffic</div>
              <div class="chip-row">
                <button class="chip ${cfg.aiTrainEnabled ? 'active' : ''}" data-ai="1">AI Ahead</button>
                <button class="chip ${!cfg.aiTrainEnabled ? 'active' : ''}" data-ai="0">Clear Line</button>
              </div>
            </div>
          </div>

          <div class="menu-footer">
            <button class="btn-primary" id="btn-start-run">Start Journey</button>
            <div class="key-hints">
              <span><kbd>W</kbd>/<kbd>S</kbd> Power</span>
              <span><kbd>↓</kbd>/<kbd>↑</kbd> Brake</span>
              <span><kbd>Space</kbd> Emergency</span>
              <span><kbd>H</kbd> Horn</span>
              <span><kbd>B</kbd> Guard Bell</span>
              <span><kbd>P</kbd> Pause</span>
            </div>
            <p class="disclaimer">
              Unofficial indie simulator — original artwork & synthesized audio.<br/>
              Real-world distances, gradients & signal offsets marked <code>verify: true</code> use gameplay placeholders.
            </p>
          </div>
        </div>
      </div>
    `;

    this.root.querySelectorAll('[data-line]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.draftConfig.line = (btn as HTMLElement).dataset.line as LineId;
        this.renderMenu();
      })
    );
    this.root.querySelectorAll('[data-branch]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.draftConfig.branch = (btn as HTMLElement).dataset.branch as BranchId;
        this.renderMenu();
      })
    );
    this.root.querySelectorAll('[data-svc]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.draftConfig.serviceType = (btn as HTMLElement).dataset.svc as ServiceType;
        this.renderMenu();
      })
    );
    this.root.querySelectorAll('[data-dir]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.draftConfig.direction = (btn as HTMLElement).dataset.dir as Direction;
        this.renderMenu();
      })
    );
    this.root.querySelectorAll('[data-time]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.draftConfig.timeOfDay = (btn as HTMLElement).dataset.time as TimeOfDay;
        this.renderMenu();
      })
    );
    this.root.querySelectorAll('[data-weather]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.draftConfig.weather = (btn as HTMLElement).dataset.weather as WeatherMode;
        this.renderMenu();
      })
    );
    this.root.querySelectorAll('[data-ai]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.draftConfig.aiTrainEnabled = (btn as HTMLElement).dataset.ai === '1';
        this.renderMenu();
      })
    );
    this.root.querySelector('#btn-start-run')?.addEventListener('click', () => {
      this.callbacks.onStart({ ...this.draftConfig });
    });
  }

  private renderHud(sim: GameSimulation): void {
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-pill station-block">
          <div>
            <div class="station-label" id="hud-stop-phase">Next Stop</div>
            <div class="station-name" id="hud-station-name">—</div>
            <div class="station-meta" id="hud-station-meta">—</div>
          </div>
        </div>

        <div class="hud-pill">
          <div class="signal-widget">
            <div class="signal-head">
              <div class="lens" id="sig-lens-top"></div>
              <div class="lens" id="sig-lens-green"></div>
              <div class="lens" id="sig-lens-mid"></div>
              <div class="lens" id="sig-lens-red"></div>
            </div>
            <div>
              <div class="station-label" id="hud-sig-id">—</div>
              <div class="station-meta" id="hud-sig-dist">—</div>
            </div>
          </div>
          <div class="limit-badge" id="hud-limit">80</div>
          <div class="hide-sm">
            <div class="station-label">Time</div>
            <div class="station-meta" id="hud-time">00:00</div>
          </div>
          <div class="hide-sm">
            <div class="station-label">Load</div>
            <div class="station-meta" id="hud-mass">—</div>
          </div>
        </div>

        <div class="hud-actions pointer-auto">
          <button class="icon-btn" id="btn-mute" title="Toggle Audio">🔊</button>
          <button class="icon-btn" id="btn-debug" title="FPS / Telemetry (F3)">i</button>
          <button class="icon-btn" id="btn-pause" title="Pause (P)">⏸</button>
          <button class="icon-btn" id="btn-restart" title="Restart (R)">↻</button>
          <button class="icon-btn" id="btn-menu" title="Main Menu">☰</button>
        </div>
      </div>

      <div class="stop-align-bar" id="stop-align-bar" style="display:none;">
        <div class="station-meta" id="stop-align-text">Stop mark</div>
        <div class="stop-align-track">
          <div class="stop-align-center"></div>
          <div class="stop-align-marker" id="stop-align-marker" style="left:50%;"></div>
        </div>
      </div>

      <div class="toast-area" id="toast-area"></div>
      <div class="crash-banner pointer-auto" id="crash-banner" style="display:none;"></div>
      <div class="debug-box" id="debug-box" style="display:none;"></div>

      <div class="hud-bottom pointer-auto">
        <div class="lever-panel">
          <div class="lever-header">
            <span class="lever-title">Brake</span>
            <span class="lever-val" id="hud-brake-val">35%</span>
          </div>
          <input class="lever-slider brake" id="slider-brake" type="range" min="0" max="100" step="1" value="35" />
          <div class="pressure-track"><div class="pressure-fill" id="pressure-fill" style="width:35%;"></div></div>
          <div class="lever-btns">
            <button class="step-btn" id="btn-brake-rel">−</button>
            <button class="step-btn" id="btn-brake-app">+</button>
          </div>
        </div>

        <div class="cab-center">
          <div class="speed-row">
            <span class="speed-num" id="hud-speed">0</span>
            <span class="speed-unit">KM/H</span>
          </div>
          <div class="cab-btns">
            <button class="cab-btn" id="btn-horn">Horn H</button>
            <button class="cab-btn" id="btn-bell">Bell B</button>
            <button class="cab-btn emerg" id="btn-emerg">Emerg</button>
          </div>
        </div>

        <div class="lever-panel">
          <div class="lever-header">
            <span class="lever-title">Power Notch</span>
            <span class="lever-val" id="hud-power-val">N0</span>
          </div>
          <input class="lever-slider" id="slider-power" type="range" min="0" max="8" step="1" value="0" />
          <div class="lever-btns">
            <button class="step-btn" id="btn-pow-dn">−</button>
            <button class="step-btn" id="btn-pow-up">+</button>
          </div>
        </div>
      </div>
    `;

    this.elStationName = this.root.querySelector('#hud-station-name');
    this.elStationMeta = this.root.querySelector('#hud-station-meta');
    this.elSignalId = this.root.querySelector('#hud-sig-id');
    this.elSignalDist = this.root.querySelector('#hud-sig-dist');
    this.elLensTop = this.root.querySelector('#sig-lens-top');
    this.elLensGreen = this.root.querySelector('#sig-lens-green');
    this.elLensMid = this.root.querySelector('#sig-lens-mid');
    this.elLensRed = this.root.querySelector('#sig-lens-red');
    this.elLimit = this.root.querySelector('#hud-limit');
    this.elTime = this.root.querySelector('#hud-time');
    this.elMass = this.root.querySelector('#hud-mass');
    this.elSpeed = this.root.querySelector('#hud-speed');
    this.elPowerVal = this.root.querySelector('#hud-power-val');
    this.elBrakeVal = this.root.querySelector('#hud-brake-val');
    this.elPowerSlider = this.root.querySelector('#slider-power');
    this.elBrakeSlider = this.root.querySelector('#slider-brake');
    this.elPressureFill = this.root.querySelector('#pressure-fill');
    this.elBellBtn = this.root.querySelector('#btn-bell');
    this.elEmergBtn = this.root.querySelector('#btn-emerg');
    this.elStopAlignBar = this.root.querySelector('#stop-align-bar');
    this.elStopAlignText = this.root.querySelector('#stop-align-text');
    this.elStopAlignMarker = this.root.querySelector('#stop-align-marker');
    this.elToastArea = this.root.querySelector('#toast-area');
    this.elCrashBanner = this.root.querySelector('#crash-banner');
    this.elDebugBox = this.root.querySelector('#debug-box');
    this.elMuteBtn = this.root.querySelector('#btn-mute');
    this.elDebugBtn = this.root.querySelector('#btn-debug');
    this.elPauseBtn = this.root.querySelector('#btn-pause');

    // Interactive cab controls
    this.elPowerSlider?.addEventListener('input', () => {
      sim.setPowerNotch(Number(this.elPowerSlider!.value));
    });
    this.elBrakeSlider?.addEventListener('input', () => {
      sim.setEmergencyBrake(false);
      sim.setBrakeTarget(Number(this.elBrakeSlider!.value) / 100);
    });
    this.root.querySelector('#btn-pow-up')?.addEventListener('click', () => {
      sim.setPowerNotch(sim.controls.powerNotch + 1);
    });
    this.root.querySelector('#btn-pow-dn')?.addEventListener('click', () => {
      sim.setPowerNotch(sim.controls.powerNotch - 1);
    });
    this.root.querySelector('#btn-brake-app')?.addEventListener('click', () => {
      sim.setEmergencyBrake(false);
      sim.setBrakeTarget(sim.controls.brakeTarget + 0.12);
    });
    this.root.querySelector('#btn-brake-rel')?.addEventListener('click', () => {
      sim.setEmergencyBrake(false);
      sim.setBrakeTarget(sim.controls.brakeTarget - 0.12);
    });

    const hornBtn = this.root.querySelector('#btn-horn');
    hornBtn?.addEventListener('pointerdown', () => sim.triggerHorn(true));
    hornBtn?.addEventListener('pointerup', () => sim.triggerHorn(false));
    hornBtn?.addEventListener('pointerleave', () => sim.triggerHorn(false));

    this.elBellBtn?.addEventListener('click', () => sim.acknowledgeBell());
    this.elEmergBtn?.addEventListener('click', () => {
      sim.setEmergencyBrake(!sim.controls.emergencyBrake);
    });

    this.elMuteBtn?.addEventListener('click', () => this.callbacks.onToggleMute());
    this.root.querySelector('#btn-debug')?.addEventListener('click', () => this.callbacks.onToggleDebug());
    this.elPauseBtn?.addEventListener('click', () => this.callbacks.onTogglePause());
    this.root.querySelector('#btn-restart')?.addEventListener('click', () => this.callbacks.onRestart());
    this.root.querySelector('#btn-menu')?.addEventListener('click', () => this.callbacks.onMenu());

    this.updateHudValues(sim, 60, 0);
  }

  private setLensAspect(aspect: SignalAspect | null): void {
    if (!this.elLensTop || !this.elLensGreen || !this.elLensMid || !this.elLensRed) return;
    this.elLensTop.className = 'lens' + (aspect === 'double_yellow' ? ' on-yellow' : '');
    this.elLensGreen.className = 'lens' + (aspect === 'green' ? ' on-green' : '');
    this.elLensMid.className = 'lens' + (aspect === 'double_yellow' || aspect === 'single_yellow' ? ' on-yellow' : '');
    this.elLensRed.className = 'lens' + (aspect === 'red' ? ' on-red' : '');
  }

  private updateHudValues(sim: GameSimulation, fps: number, visiblePeople: number): void {
    const speedKmh = sim.physics.speedMps * 3.6;
    const limitKmh = sim.getCurrentSpeedLimitKmh();
    if (this.elSpeed) {
      this.elSpeed.textContent = String(Math.round(speedKmh));
      this.elSpeed.className = 'speed-num' + (speedKmh > limitKmh + 2 ? ' overspeed' : '');
    }
    if (this.elLimit) this.elLimit.textContent = String(limitKmh);
    if (this.elTime) this.elTime.textContent = formatTime(sim.elapsedS);
    if (this.elMass) this.elMass.textContent = `${Math.round(sim.physics.totalMassT)}t • ${sim.getTotalPassengers()} pax`;

    // Next stop readout
    const stopInfo = sim.getNextStopStatus();
    if (stopInfo && this.elStationName && this.elStationMeta) {
      this.elStationName.textContent = `${stopInfo.station.display_name.en} (${stopInfo.station.code})`;
      if (stopInfo.phase === 'alighting') {
        this.elStationMeta.textContent = `Alighting ${stopInfo.alightingCount} • ${Math.round(stopInfo.dwellProgress * 100)}%`;
      } else if (stopInfo.phase === 'boarding') {
        this.elStationMeta.textContent = `Boarding ${stopInfo.boardingCount} • ${Math.round(stopInfo.dwellProgress * 100)}%`;
      } else if (stopInfo.phase === 'awaiting_bell_ack') {
        this.elStationMeta.textContent = 'Guard double bell! Press [B]';
      } else {
        const d = Math.round(stopInfo.distToMarkM);
        this.elStationMeta.textContent = d >= 0 ? `${d} m ahead` : `${Math.abs(d)} m past mark`;
      }

      // Precision alignment bar when within 240 m of stop mark
      if (this.elStopAlignBar && this.elStopAlignText && this.elStopAlignMarker) {
        const near = Math.abs(stopInfo.distToMarkM) <= 240 && stopInfo.phase === 'approaching';
        this.elStopAlignBar.style.display = near ? 'block' : 'none';
        if (near) {
          const pct = 50 + Math.max(-48, Math.min(48, (stopInfo.distToMarkM / 240) * -48));
          this.elStopAlignMarker.style.left = `${pct}%`;
          this.elStopAlignText.textContent = `Stop Mark: ${stopInfo.distToMarkM >= 0 ? `${stopInfo.distToMarkM.toFixed(1)} m ahead` : `${Math.abs(stopInfo.distToMarkM).toFixed(1)} m OVER`}`;
        }
      }
    }

    // Signal readout
    if (this.elSignalId && this.elSignalDist) {
      this.elSignalId.textContent = sim.atp.nextSignalId ?? 'END';
      this.elSignalDist.textContent = sim.atp.nextSignalDistM !== null ? `${Math.round(sim.atp.nextSignalDistM)} m` : '—';
      this.setLensAspect(sim.atp.nextSignalAspect);
    }

    // Levers & pneumatic cylinder readout
    if (this.elPowerVal) this.elPowerVal.textContent = `N${sim.controls.powerNotch}`;
    if (this.elPowerSlider && document.activeElement !== this.elPowerSlider) {
      this.elPowerSlider.value = String(sim.controls.powerNotch);
    }
    const brakePct = Math.round(sim.controls.brakeTarget * 100);
    if (this.elBrakeVal) this.elBrakeVal.textContent = sim.controls.emergencyBrake ? 'EMERG' : `${brakePct}%`;
    if (this.elBrakeSlider && document.activeElement !== this.elBrakeSlider) {
      this.elBrakeSlider.value = String(brakePct);
    }
    if (this.elPressureFill) {
      this.elPressureFill.style.width = `${Math.round(sim.physics.brakePressure * 100)}%`;
    }

    // Action buttons state
    if (this.elBellBtn) {
      this.elBellBtn.className = 'cab-btn' + (sim.stopCyclePhase === 'awaiting_bell_ack' ? ' bell-alert' : '');
    }
    if (this.elEmergBtn) {
      this.elEmergBtn.className = 'cab-btn emerg' + (sim.controls.emergencyBrake ? ' engaged' : '');
    }
    if (this.elMuteBtn) {
      this.elMuteBtn.textContent = sim.config.soundEnabled ? '🔊' : '🔇';
    }
    if (this.elDebugBtn) {
      this.elDebugBtn.className = 'icon-btn' + (sim.config.showDebug ? ' active' : '');
    }
    if (this.elPauseBtn) {
      this.elPauseBtn.textContent = sim.phase === 'paused' ? '▶' : '⏸';
    }

    // Toasts
    if (this.elToastArea) {
      const key = this.toasts.map((t) => `${t.id}:${t.text}`).join('|');
      if (key !== this.lastToastKey) {
        this.lastToastKey = key;
        this.elToastArea.innerHTML = this.toasts
          .map((t) => `<div class="toast ${t.tone}">${t.text}</div>`)
          .join('');
      }
    }

    // Non-blocking slim crash watch banner while player views collision scene before popup opens
    if (this.elCrashBanner) {
      const showWatch = sim.pendingCrashReportTimerS >= 0 && !sim.crashBannerDismissed && sim.activeCollision !== null;
      this.elCrashBanner.style.display = showWatch ? 'flex' : 'none';
      if (showWatch && sim.activeCollision) {
        const secs = Math.max(1, Math.ceil(sim.pendingCrashReportTimerS));
        this.elCrashBanner.innerHTML = `
          <span><strong>${sim.activeCollision.severity.toUpperCase()} IMPACT</strong> • ${sim.activeCollision.impactSpeedKmh.toFixed(1)} km/h • Report in ${secs}s</span>
          <button class="banner-btn" id="btn-crash-now">Report</button>
          <button class="banner-btn" id="btn-crash-hide">Hide Popup</button>
        `;
        this.elCrashBanner.querySelector('#btn-crash-now')?.addEventListener('click', () => sim.showPendingReportNow());
        this.elCrashBanner.querySelector('#btn-crash-hide')?.addEventListener('click', () => sim.dismissCrashBanner());
      }
    }

    // Optional debug telemetry overlay (F3)
    if (this.elDebugBox) {
      this.elDebugBox.style.display = sim.config.showDebug ? 'block' : 'none';
      if (sim.config.showDebug) {
        this.elDebugBox.innerHTML = [
          `FPS: ${fps} | Visible Pax: ${visiblePeople}`,
          `Pos: ${sim.physics.frontPosM.toFixed(1)} m | Grade: ${sim.physics.gradientPct.toFixed(2)}%`,
          `Accel: ${sim.physics.accelMps2.toFixed(2)} m/s² | Jerk: ${sim.physics.jerkMps3.toFixed(2)} m/s³`,
          `TE: ${sim.physics.tractiveEffortKn.toFixed(0)} kN | Brake: ${sim.physics.brakeForceKn.toFixed(0)} kN`,
          `Heat: ${(sim.physics.brakeHeat * 100).toFixed(0)}% | Slip: ${(sim.physics.wheelSlip * 100).toFixed(0)}%`,
          `ATP: ${sim.atp.autoBraking ? 'BRAKING' : sim.atp.activeWarning ? 'WARN' : 'OK'}`,
        ].join('<br/>');
      }
    }
  }

  private renderReport(sim: GameSimulation): void {
    this.clearRefs();
    const r = sim.report;
    if (!r) return;

    const starStr = '★'.repeat(r.stars) + '☆'.repeat(5 - r.stars);
    const rows = r.stationResults
      .map(
        (s) => `
        <tr>
          <td>${s.stationName}</td>
          <td>${s.stopErrorM === null ? 'SKIP' : `${s.absErrorM?.toFixed(1)} m`}</td>
          <td>${s.arrivalDelayS >= 0 ? `+${Math.round(s.arrivalDelayS)}s` : `${Math.round(s.arrivalDelayS)}s`}</td>
          <td>-${s.alighted} / +${s.boarded}</td>
          <td class="${s.stoppingPoints + s.onTimePoints >= 0 ? 'pts-pos' : 'pts-neg'}">
            ${s.stoppingPoints + s.onTimePoints >= 0 ? '+' : ''}${s.stoppingPoints + s.onTimePoints}
          </td>
          <td>${s.stoppingReason}</td>
        </tr>`
      )
      .join('');

    const penRows = r.penalties
      .map(
        (p) => `
        <tr>
          <td>${formatTime(p.timeS)}</td>
          <td>${p.stationName}</td>
          <td colspan="2">${p.reason}</td>
          <td class="pts-neg">${p.points}</td>
          <td>En route</td>
        </tr>`
      )
      .join('');

    this.root.innerHTML = `
      <div class="menu-overlay pointer-auto">
        <div class="report-card">
          <div class="report-hero">
            <div>
              <div class="menu-badge">${r.endReason === 'collision' ? 'Collision Inquiry Report' : r.endReason === 'spad' ? 'SPAD Inquiry Report' : 'Journey Report'}</div>
              <h2 class="menu-title" style="font-size:24px;">${r.serviceName}</h2>
              <div class="report-stars">${starStr}</div>
              <p class="menu-subtitle">${r.rank} • ${r.endMessage}</p>
            </div>
            <div style="text-align:right;">
              <div class="station-label">Rating</div>
              <div class="report-score" style="color:${r.score >= 75 ? 'var(--accent-green)' : r.score >= 45 ? 'var(--accent-gold)' : 'var(--accent-red)'}">${r.score}</div>
              <div class="station-label">/ 100</div>
            </div>
          </div>

          ${r.collision ? `
            <div class="report-spad">
              <strong>${r.collision.severity.toUpperCase()} REAR-END IMPACT:</strong>
              ${r.collision.impactSpeedKmh.toFixed(1)} km/h closing speed •
              ${r.collision.energyMj.toFixed(2)} MJ kinetic energy •
              ${r.collision.peakForceMn.toFixed(2)} MN peak force •
              ${r.collision.crushDistanceM.toFixed(2)} m cab crush (${r.collision.coachesDamaged} coach${r.collision.coachesDamaged === 1 ? '' : 'es'} damaged)
              ${r.collision.afterSpadSignalId ? `<br/>Occurred after passing red signal ${r.collision.afterSpadSignalId}.` : ''}
            </div>` : ''}
          ${!r.collision && r.spadSignals.length > 0 ? `<div class="report-spad">SPAD violations logged: ${r.spadSignals.join(', ')} (-20 each).</div>` : ''}

          <div class="report-stats">
            <div class="stat-box">
              <div class="station-label">Duration</div>
              <div class="stat-val">${formatTime(r.totalTimeS)}</div>
            </div>
            <div class="stat-box">
              <div class="station-label">Distance</div>
              <div class="stat-val">${(r.distanceTravelledM / 1000).toFixed(2)} km</div>
            </div>
            <div class="stat-box">
              <div class="station-label">Max Speed</div>
              <div class="stat-val">${Math.round(r.maxSpeedKmh)} km/h</div>
            </div>
            <div class="stat-box">
              <div class="station-label">Carried</div>
              <div class="stat-val">${r.passengersCarried}</div>
            </div>
          </div>

          <table class="report-table">
            <thead>
              <tr>
                <th>Station</th>
                <th>Error</th>
                <th>Timing</th>
                <th>Pax</th>
                <th>Pts</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              ${rows || '<tr><td colspan="6" style="color:var(--text-muted);">No stations completed.</td></tr>'}
              ${penRows}
            </tbody>
          </table>

          <div class="report-actions">
            <button class="btn-primary" id="btn-report-retry">Drive Again</button>
            <button class="btn-secondary" id="btn-report-hide">View Scene</button>
            <button class="btn-secondary" id="btn-report-menu">Main Menu</button>
          </div>
        </div>
      </div>
    `;

    this.root.querySelector('#btn-report-retry')?.addEventListener('click', () => this.callbacks.onRestart());
    this.root.querySelector('#btn-report-hide')?.addEventListener('click', () => sim.setReportHidden(true));
    this.root.querySelector('#btn-report-menu')?.addEventListener('click', () => this.callbacks.onMenu());
  }

  private renderHiddenReportPill(sim: GameSimulation): void {
    this.clearRefs();
    this.root.innerHTML = `
      <div class="hud-top pointer-auto" style="justify-content:flex-end;">
        <button class="btn-secondary" id="btn-reopen-report">Show Inquiry Report</button>
        <button class="btn-primary" style="width:auto;padding:8px 16px;font-size:13px;" id="btn-pill-retry">Drive Again</button>
      </div>
    `;
    this.root.querySelector('#btn-reopen-report')?.addEventListener('click', () => sim.setReportHidden(false));
    this.root.querySelector('#btn-pill-retry')?.addEventListener('click', () => this.callbacks.onRestart());
  }

  private clearRefs(): void {
    this.elStationName = null;
    this.elStationMeta = null;
    this.elSignalId = null;
    this.elSignalDist = null;
    this.elLensTop = null;
    this.elLensGreen = null;
    this.elLensMid = null;
    this.elLensRed = null;
    this.elLimit = null;
    this.elTime = null;
    this.elMass = null;
    this.elSpeed = null;
    this.elPowerVal = null;
    this.elBrakeVal = null;
    this.elPowerSlider = null;
    this.elBrakeSlider = null;
    this.elPressureFill = null;
    this.elBellBtn = null;
    this.elEmergBtn = null;
    this.elStopAlignBar = null;
    this.elStopAlignText = null;
    this.elStopAlignMarker = null;
    this.elToastArea = null;
    this.elCrashBanner = null;
    this.elDebugBox = null;
    this.elMuteBtn = null;
    this.elDebugBtn = null;
    this.elPauseBtn = null;
  }
}
