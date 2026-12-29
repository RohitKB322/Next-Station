import './ui/styles.css';
import { SoundEngine } from './core/audio';
import { FIXED_DT, MAX_FRAME_DT } from './core/constants';
import { GameSimulation } from './core/simulation';
import type { SessionConfig } from './core/types';
import { WorldRenderer } from './render/worldRenderer';
import { UiController } from './ui/uiController';

const DEFAULT_CONFIG: SessionConfig = {
  line: 'WR',
  branch: 'kasara',
  serviceType: 'slow',
  direction: 'down',
  weather: 'clear',
  timeOfDay: 'morning_peak',
  aiTrainEnabled: true,
  soundEnabled: true,
  showDebug: false,
};

async function bootstrap(): Promise<void> {
  const host = document.getElementById('canvas-host');
  const uiRoot = document.getElementById('ui-root');
  if (!host || !uiRoot) return;

  const sim = new GameSimulation(DEFAULT_CONFIG);
  const renderer = new WorldRenderer();
  const audio = new SoundEngine();

  await renderer.init(host, sim);

  const ui = new UiController(uiRoot, DEFAULT_CONFIG, {
    onStart: (cfg) => {
      audio.unlock();
      audio.setEnabled(cfg.soundEnabled);
      sim.startRun(cfg);
      renderer.rebuildForSession(sim);
      ui.syncConfig(sim.config);
      ui.addToast(`Depart ${sim.route.service.stops[0].station_id.split('_')[1]} — release brake & apply power [W]`, 'info', 4.5);
    },
    onRestart: () => {
      audio.unlock();
      sim.startRun(sim.config);
      renderer.rebuildForSession(sim);
      ui.addToast('Run restarted — clear to depart!', 'info', 3.0);
    },
    onMenu: () => {
      sim.phase = 'menu';
      sim.reset();
      renderer.rebuildForSession(sim);
      ui.syncConfig(sim.config);
    },
    onTogglePause: () => {
      sim.togglePause();
      ui.addToast(sim.phase === 'paused' ? 'Simulation paused' : 'Resumed', 'info', 1.6);
    },
    onToggleMute: () => {
      audio.unlock();
      sim.config.soundEnabled = !sim.config.soundEnabled;
      audio.setEnabled(sim.config.soundEnabled);
    },
    onToggleDebug: () => {
      sim.config.showDebug = !sim.config.showDebug;
    },
  });

  // Expose read-only hook for automated browser inspection (no cheat mutators!)
  (window as unknown as { __MUMBAI_SIM__: { getState: () => unknown } }).__MUMBAI_SIM__ = {
    getState: () => ({
      phase: sim.phase,
      frontPosM: sim.physics.frontPosM,
      speedKmh: sim.physics.speedMps * 3.6,
      powerNotch: sim.controls.powerNotch,
      brakeTarget: sim.controls.brakeTarget,
      fps: renderer.currentFps,
      visiblePeople: renderer.visiblePeopleCount,
      nextSignalAspect: sim.atp.nextSignalAspect,
      nextStop: sim.getNextStopStatus()?.station.display_name.en ?? null,
      score: sim.report?.score ?? null,
    }),
  };

  // Keyboard controls strictly following spec §6.1
  const pressedKeys = new Set<string>();
  window.addEventListener('keydown', (e) => {
    if (e.repeat && (e.code === 'Space' || e.code === 'KeyB' || e.code === 'KeyP' || e.code === 'KeyR' || e.code === 'F3')) {
      return;
    }
    audio.unlock();

    if (e.code === 'F3') {
      e.preventDefault();
      sim.config.showDebug = !sim.config.showDebug;
      return;
    }
    if (e.code === 'KeyM') {
      sim.config.soundEnabled = !sim.config.soundEnabled;
      audio.setEnabled(sim.config.soundEnabled);
      return;
    }
    if (sim.phase !== 'running' && sim.phase !== 'paused') return;

    if (e.code === 'KeyP') {
      sim.togglePause();
      return;
    }
    if (e.code === 'KeyR') {
      sim.startRun(sim.config);
      renderer.rebuildForSession(sim);
      return;
    }
    if (sim.phase !== 'running') return;

    pressedKeys.add(e.code);

    switch (e.code) {
      case 'KeyW':
        sim.setPowerNotch(sim.controls.powerNotch + 1);
        break;
      case 'KeyS':
        sim.setPowerNotch(sim.controls.powerNotch - 1);
        break;
      case 'Space':
        e.preventDefault();
        sim.setEmergencyBrake(!sim.controls.emergencyBrake);
        break;
      case 'KeyH':
        sim.triggerHorn(true);
        break;
      case 'KeyB':
        sim.acknowledgeBell();
        break;
      case 'KeyD':
        ui.addToast('Non-AC EMU: open doorways active automatically at stations', 'info', 2.4);
        break;
      case 'ArrowDown':
      case 'ArrowUp':
        e.preventDefault();
        break;
    }
  });

  window.addEventListener('keyup', (e) => {
    pressedKeys.delete(e.code);
    if (e.code === 'KeyH') sim.triggerHorn(false);
  });

  window.addEventListener('resize', () => {
    renderer.resize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight);
  });

  // Main decoupled fixed-timestep loop
  let accumulator = 0;
  let lastTime = performance.now();

  const frame = (now: number) => {
    const rawDt = Math.min(MAX_FRAME_DT, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    // Smooth continuous brake lever adjustment when holding Up/Down arrows
    if (sim.phase === 'running') {
      if (pressedKeys.has('ArrowDown')) {
        sim.setEmergencyBrake(false);
        sim.setBrakeTarget(sim.controls.brakeTarget + rawDt * 0.85);
      }
      if (pressedKeys.has('ArrowUp')) {
        sim.setEmergencyBrake(false);
        sim.setBrakeTarget(sim.controls.brakeTarget - rawDt * 0.95);
      }
    }

    accumulator += rawDt;
    while (accumulator >= FIXED_DT) {
      sim.step(FIXED_DT);
      if (sim.phase === 'running' && sim.physics.lastJointTriggered) {
        audio.playRailJoint(sim.physics.speedMps);
      }
      accumulator -= FIXED_DT;
    }

    // Drain simulation events for audio + HUD feedback
    const events = sim.consumeEvents();
    for (const ev of events) {
      switch (ev.type) {
        case 'bell_double':
          audio.playGuardDoubleBell();
          if (ev.message) ui.addToast(ev.message, 'warn', 4.5);
          break;
        case 'bell_ack':
          audio.playBellAck();
          if (ev.message) ui.addToast(ev.message, 'good', 2.8);
          break;
        case 'horn':
          audio.playHorn();
          break;
        case 'brake_emergency':
          audio.playBrakeHiss(0.95, 0.24);
          if (ev.message) ui.addToast(ev.message, 'danger', 3.2);
          break;
        case 'brake_release':
          audio.playBrakeHiss(0.45, Math.min(0.16, (ev.intensity ?? 0.5) * 0.16));
          break;
        case 'atp_warn':
          audio.playAtpChime();
          if (ev.message) ui.addToast(ev.message, 'warn', 3.0);
          break;
        case 'atp_brake':
          audio.playAtpChime();
          audio.playBrakeHiss(0.7, 0.18);
          if (ev.message) ui.addToast(ev.message, 'danger', 3.5);
          break;
        case 'spad':
          audio.playAtpChime();
          audio.playBrakeHiss(0.6, 0.16);
          if (ev.message) ui.addToast(ev.message, 'danger', 4.6);
          break;
        case 'collision':
          audio.playCollisionCrunch(ev.intensity ?? 0.7);
          audio.playBrakeHiss(1.1, 0.25);
          if (ev.message) ui.addToast(ev.message, 'danger', 5.0);
          break;
        case 'station_stop':
          if (ev.message) ui.addToast(ev.message, 'good', 4.2);
          break;
        case 'station_miss':
        case 'jerk_warn':
        case 'overspeed_warn':
          if (ev.message) ui.addToast(ev.message, 'danger', 3.6);
          break;
        default:
          break;
      }
    }

    audio.updateContinuous(
      sim.physics.speedMps,
      sim.controls.powerNotch,
      sim.config.weather,
      sim.phase === 'running' && sim.config.soundEnabled
    );

    renderer.render(sim, rawDt);
    ui.tick(sim, rawDt, renderer.currentFps, renderer.visiblePeopleCount);

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

void bootstrap();
