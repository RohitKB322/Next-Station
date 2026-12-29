import {
  JERK_PENALTY_THRESHOLD_MPS3,
  OVERSPEED_GRACE_KMH,
  OVERSPEED_PENALTY_DURATION_S,
  STOPPED_SPEED_MPS,
} from './constants';
import {
  EMU_12_RAKE,
  getPlatformBounds,
  getRakeTotalLengthM,
  getSpeedLimitKmh,
  getStopMarkPosM,
} from './data';
import { buildActiveRoute, type ActiveRoute } from './routes';
import {
  buildJourneyReport,
  createSkippedStopResult,
  evaluateStationStop,
} from './scoring';
import type {
  AiTrainState,
  AtpState,
  CoachRuntimeState,
  CollisionReport,
  ControlInput,
  EndReason,
  GamePhase,
  JourneyReport,
  PenaltyEntry,
  PhysicsState,
  RakeData,
  SectionData,
  ServiceDefinition,
  SessionConfig,
  SignalState,
  SimEvent,
  StationData,
  StationStopResult,
  StopCyclePhase,
} from './types';
import { resolveRearEndImpact } from '../physics/collisionPhysics';
import { createInitialPhysicsState, stepTrainPhysics } from '../physics/trainPhysics';
import {
  createAiTrainState,
  createSignalStates,
  detectSpad,
  evaluateAtp,
  stepAiTrain,
  updateSignalAspectsMulti,
} from '../signalling/signals';

export interface StopStatusSnapshot {
  station: StationData;
  targetArrS: number;
  targetDepS: number;
  distToMarkM: number; // signed: + ahead, - overshot
  phase: StopCyclePhase;
  dwellProgress: number; // 0..1
  alightingCount: number;
  boardingCount: number;
}

export class GameSimulation {
  public readonly rake: RakeData = EMU_12_RAKE;
  public route: ActiveRoute;
  public section: SectionData;

  public config: SessionConfig;
  public service: ServiceDefinition;
  public phase: GamePhase = 'menu';
  public elapsedS = 0;

  public inTunnel = false;
  public onBridge = false;
  public activeCrossingName: string | null = null;
  public activeBridgeName: string | null = null;
  public activeTunnelName: string | null = null;

  public controls: ControlInput = {
    powerNotch: 0,
    brakeTarget: 0.45,
    emergencyBrake: false,
    hornActive: false,
    bellAckQueued: false,
  };

  public physics: PhysicsState;
  public signals: SignalState[];
  public aiTrains: AiTrainState[] = [];
  public aiTrain: AiTrainState;
  public atp: AtpState;
  public coaches: CoachRuntimeState[] = [];

  public nextStopIdx = 1; // index 0 is starting station
  public stopCyclePhase: StopCyclePhase = 'approaching';
  public stopTimerS = 0;
  public doorsOpen = false;
  public bellAcked = false;
  public currentStationId: string | null = null;
  public currentStopAlighting = 0;
  public currentStopBoarding = 0;
  public totalPassengersCarried = 0;
  public maxSpeedKmh = 0;

  public stationResults: StationStopResult[] = [];
  public penalties: PenaltyEntry[] = [];
  public spadSignals: string[] = [];
  public activeCollision: CollisionReport | null = null;
  public report: JourneyReport | null = null;
  public endReason: EndReason | null = null;

  // Impact & visual juice feedback state read by renderer
  public cameraShake = 0;
  public cabPitchRad = 0;
  public cabPitchVel = 0;
  public crushRatio = 0; // 0 = pristine, up to ~0.16 compressed/crumpled front cab!
  public secondCoachBuckleRad = 0;
  public coachShockAngles: number[] = Array(12).fill(0);
  public coachShockVels: number[] = Array(12).fill(0);
  public crashFireIntensity = 0;
  public crashSmokeIntensity = 0;
  public crashDebrisCount = 0;
  public evacuateActive = false;
  public slowMoTimerS = 0;
  public impactFlash = 0;
  public lastCollisionContactPosM: number | null = null;
  public pendingCrashReportTimerS = -1;
  public crashBannerDismissed = false;
  public reportHidden = false;
  private collisionCooldownS = 0;
  private pendingCrashMessage = '';
  private aiTrainConfigs: import('./types').AiTrainConfig[] = [];

  private overspeedTimerS = 0;
  private overspeedCooldownS = 0;
  private jerkCooldownS = 0;
  private prevHornActive = false;
  private prevEmergency = false;
  private prevAtpWarn = false;
  private prevAtpBrake = false;
  private activeDwellDurationS = 12;
  private hasDepartedOrigin = false;
  private eventQueue: SimEvent[] = [];

  constructor(initialConfig: SessionConfig) {
    this.config = { ...initialConfig };
    this.route = buildActiveRoute({
      line: this.config.line,
      branch: this.config.branch,
      serviceType: this.config.serviceType,
      direction: this.config.direction,
    });
    this.section = this.route.section;
    this.service = this.route.service;
    this.physics = this.initPhysics();
    this.signals = createSignalStates(this.section, this.config.direction);
    this.initAiFleet();
    this.aiTrain = this.aiTrains[0];
    this.atp = evaluateAtp(
      this.physics.frontPosM,
      0,
      this.signals,
      this.section,
      this.rake,
      this.config.direction,
      this.config.weather
    );
    this.initCoaches();
    updateSignalAspectsMulti(this.signals, this.aiTrains, this.config.direction, this.section);
  }

  private initAiFleet(): void {
    const enabled = this.config.aiTrainEnabled;
    const stops = this.service.stops;
    const dirSign = this.getDirectionSign();

    if (!enabled || stops.length < 2) {
      const dummyCfg = { ...this.service.ai_train_ahead, enabled: false };
      this.aiTrainConfigs = [dummyCfg];
      this.aiTrains = [createAiTrainState(dummyCfg, this.config.direction, this.rake)];
      return;
    }

    // Spawn a BUSY peak-hour Mumbai local fleet packed at EVERY station ahead!
    // Train #0 holds at the VERY NEXT station (e.g. Marine Lines) for ~45 s so players
    // IMMEDIATELY see a Red / Single Yellow signal & encounter the train right away!
    const maxFleet = Math.min(6, Math.max(1, stops.length - 1));
    const startIndices: number[] = [];
    for (let k = 1; k <= maxFleet; k += 1) {
      startIndices.push(k);
    }

    this.aiTrainConfigs = [];
    this.aiTrains = [];

    for (let k = 0; k < startIndices.length; k += 1) {
      const stIdx = startIndices[k];
      const st = this.route.stationMap.get(stops[stIdx].station_id);
      if (!st) continue;
      const stopMark = getStopMarkPosM(st, this.rake, this.config.direction);
      const laterStops = stops.slice(stIdx + 1).map((s) => ({
        station_id: s.station_id,
        dwell_s: k === 0 ? 32 : 22 + (k % 3) * 6,
      }));
      const cfg = {
        enabled: true,
        initial_front_m: stopMark,
        cruise_speed_kmh: this.config.serviceType === 'fast' ? 60 : 48,
        stops: laterStops,
      };
      const ai = createAiTrainState(cfg, this.config.direction, this.rake);
      // Stagger dwell timers cleanly so Train #0 holds at Marine Lines long enough that
      // players running a Red signal encounter it RIGHT at Marine Lines (not 3-4 stops later!)
      ai.frontPosM = stopMark;
      ai.rearPosM = stopMark - dirSign * getRakeTotalLengthM(this.rake);
      ai.speedMps = 0;
      ai.stoppedAtStationId = st.id;
      ai.dwellTimerS = k === 0 ? 78 : 55 + k * 22;
      this.aiTrainConfigs.push(cfg);
      this.aiTrains.push(ai);
    }

    if (this.aiTrains.length === 0) {
      const dummyCfg = { ...this.service.ai_train_ahead, enabled: false };
      this.aiTrainConfigs = [dummyCfg];
      this.aiTrains = [createAiTrainState(dummyCfg, this.config.direction, this.rake)];
    }
  }

  private getInitialCrowdFactor(): number {
    switch (this.config.timeOfDay) {
      case 'morning_peak':
      case 'evening_peak':
        return 0.78;
      case 'afternoon':
        return 0.42;
      case 'late_night':
        return 0.2;
    }
  }

  private initCoaches(): void {
    const crowdFactor = this.getInitialCrowdFactor();
    this.coaches = this.rake.coaches.map((c, idx) => {
      const wave = 0.85 + ((idx * 17) % 7) * 0.05;
      const passengers = Math.round(Math.min(c.capacity, c.capacity * crowdFactor * wave));
      return {
        index: c.index,
        passengers,
        capacity: c.capacity,
        onPlatform: true,
      };
    });
    this.totalPassengersCarried = this.getTotalPassengers();
  }

  private initPhysics(): PhysicsState {
    const originStop = this.service.stops[0];
    const originStation = this.route.stationMap.get(originStop.station_id) ?? this.route.stations[0];
    const frontPosM = getStopMarkPosM(originStation, this.rake, this.config.direction);
    const estPax = Math.round(
      this.rake.coaches.reduce((sum, c) => sum + c.capacity * this.getInitialCrowdFactor(), 0)
    );
    return createInitialPhysicsState(frontPosM, this.config.direction, this.rake, estPax);
  }

  public getTotalPassengers(): number {
    return this.coaches.reduce((sum, c) => sum + c.passengers, 0);
  }

  public getDirectionSign(): 1 | -1 {
    return this.config.direction === 'down' ? 1 : -1;
  }

  public getCurrentSpeedLimitKmh(): number {
    return Math.min(getSpeedLimitKmh(this.section, this.physics.frontPosM), this.rake.max_speed_kmh);
  }

  public reset(newConfig?: Partial<SessionConfig>): void {
    if (newConfig) {
      this.config = { ...this.config, ...newConfig };
    }
    this.route = buildActiveRoute({
      line: this.config.line,
      branch: this.config.branch,
      serviceType: this.config.serviceType,
      direction: this.config.direction,
    });
    this.section = this.route.section;
    this.service = this.route.service;
    this.inTunnel = false;
    this.onBridge = false;
    this.activeCrossingName = null;
    this.activeBridgeName = null;
    this.activeTunnelName = null;
    this.elapsedS = 0;
    this.eventQueue = [];
    this.stationResults = [];
    this.penalties = [];
    this.spadSignals = [];
    this.activeCollision = null;
    this.cameraShake = 0;
    this.cabPitchRad = 0;
    this.cabPitchVel = 0;
    this.crushRatio = 0;
    this.secondCoachBuckleRad = 0;
    this.coachShockAngles.fill(0);
    this.coachShockVels.fill(0);
    this.crashFireIntensity = 0;
    this.crashSmokeIntensity = 0;
    this.crashDebrisCount = 0;
    this.evacuateActive = false;
    this.slowMoTimerS = 0;
    this.impactFlash = 0;
    this.lastCollisionContactPosM = null;
    this.collisionCooldownS = 0;
    this.pendingCrashReportTimerS = -1;
    this.crashBannerDismissed = false;
    this.reportHidden = false;
    this.pendingCrashMessage = '';
    this.report = null;
    this.endReason = null;
    this.overspeedTimerS = 0;
    this.overspeedCooldownS = 0;
    this.jerkCooldownS = 0;
    this.prevHornActive = false;
    this.prevEmergency = false;
    this.prevAtpWarn = false;
    this.prevAtpBrake = false;
    this.nextStopIdx = 1;
    this.hasDepartedOrigin = false;
    this.stopCyclePhase = 'awaiting_bell_ack';
    this.stopTimerS = 0;
    this.doorsOpen = false;
    this.bellAcked = false;
    this.currentStationId = this.service.stops[0].station_id;
    this.currentStopAlighting = 0;
    this.currentStopBoarding = 0;
    this.maxSpeedKmh = 0;

    this.controls = {
      powerNotch: 0,
      brakeTarget: 0.35,
      emergencyBrake: false,
      hornActive: false,
      bellAckQueued: false,
    };

    this.initCoaches();
    this.physics = this.initPhysics();

    this.signals = createSignalStates(this.section, this.config.direction);
    this.initAiFleet();
    this.aiTrain = this.aiTrains[0];
    updateSignalAspectsMulti(this.signals, this.aiTrains, this.config.direction, this.section);
    this.atp = evaluateAtp(
      this.physics.frontPosM,
      0,
      this.signals,
      this.section,
      this.rake,
      this.config.direction,
      this.config.weather
    );
  }

  public startRun(newConfig?: Partial<SessionConfig>): void {
    this.reset(newConfig);
    this.phase = 'running';
    // Give the origin station guard double-bell immediately so the player learns B -> depart!
    this.stopCyclePhase = 'ready_to_depart';
    this.bellAcked = true;
    this.eventQueue.push({
      type: 'bell_double',
      message: 'Guard double bell! Release brake & apply power.',
    });
  }

  public consumeEvents(): SimEvent[] {
    if (this.eventQueue.length === 0) return [];
    const copy = this.eventQueue;
    this.eventQueue = [];
    return copy;
  }

  public togglePause(): void {
    if (this.phase === 'running') this.phase = 'paused';
    else if (this.phase === 'paused') this.phase = 'running';
  }

  public setPowerNotch(notch: number): void {
    this.controls.powerNotch = Math.max(0, Math.min(this.rake.power_notches, Math.round(notch)));
  }

  public setBrakeTarget(val: number): void {
    const clamped = Math.max(0, Math.min(1, val));
    if (this.controls.brakeTarget > 0.3 && clamped <= 0.15 && this.phase === 'running') {
      this.eventQueue.push({ type: 'brake_release', intensity: this.controls.brakeTarget });
    }
    this.controls.brakeTarget = clamped;
  }

  public setEmergencyBrake(active: boolean): void {
    this.controls.emergencyBrake = active;
    if (active) {
      this.controls.powerNotch = 0;
      this.controls.brakeTarget = 1;
    }
  }

  public acknowledgeBell(): void {
    if (this.phase !== 'running') return;
    if (this.stopCyclePhase === 'awaiting_bell_ack') {
      this.bellAcked = true;
      this.stopCyclePhase = 'ready_to_depart';
      this.doorsOpen = false;
      this.eventQueue.push({ type: 'bell_ack', message: 'Guard bell acknowledged — clear to depart!' });
    }
  }

  public triggerHorn(active: boolean): void {
    this.controls.hornActive = active;
  }

  public getNextStopStatus(): StopStatusSnapshot | null {
    if (this.nextStopIdx >= this.service.stops.length) return null;
    const stop = this.service.stops[this.nextStopIdx];
    const station = this.route.stationMap.get(stop.station_id);
    if (!station) return null;
    const stopMark = getStopMarkPosM(station, this.rake, this.config.direction);
    const distToMarkM = (stopMark - this.physics.frontPosM) * this.getDirectionSign();
    const dwellProgress = this.activeDwellDurationS > 0
      ? Math.min(1, Math.max(0, this.stopTimerS / this.activeDwellDurationS))
      : 0;

    return {
      station,
      targetArrS: stop.target_arr_s,
      targetDepS: stop.target_dep_s,
      distToMarkM,
      phase: this.stopCyclePhase,
      dwellProgress,
      alightingCount: this.currentStopAlighting,
      boardingCount: this.currentStopBoarding,
    };
  }

  private updateCoachPlatformAlignment(station: StationData | null): void {
    if (!station) {
      for (const c of this.coaches) c.onPlatform = false;
      return;
    }
    const bounds = getPlatformBounds(station);
    const dirSign = this.getDirectionSign();
    const coachStep = this.rake.coach_length_m + this.rake.coach_gap_m;
    for (let i = 0; i < this.coaches.length; i += 1) {
      const cFront = this.physics.frontPosM - dirSign * (i * coachStep);
      const cRear = cFront - dirSign * this.rake.coach_length_m;
      const cMin = Math.min(cFront, cRear);
      const cMax = Math.max(cFront, cRear);
      const overlap = Math.min(cMax, bounds.endM) - Math.max(cMin, bounds.startM);
      this.coaches[i].onPlatform = overlap >= this.rake.coach_length_m * 0.5;
    }
  }

  private exchangePassengersAtStop(station: StationData): { alighted: number; boarded: number } {
    this.updateCoachPlatformAlignment(station);
    const crowdFactor = this.getInitialCrowdFactor();
    const isFinal = this.nextStopIdx === this.service.stops.length - 1;
    let totalAlighted = 0;
    let totalBoarded = 0;

    for (const coach of this.coaches) {
      if (!coach.onPlatform) continue;
      const alightFrac = isFinal ? 0.85 : 0.18 + ((station.base_crowd + coach.index * 7) % 14) * 0.012;
      const alighted = Math.round(coach.passengers * alightFrac);
      const room = Math.max(0, coach.capacity - (coach.passengers - alighted));
      const wantBoard = isFinal
        ? 0
        : Math.round((station.base_crowd * 0.42 * crowdFactor) * (0.75 + (coach.index % 3) * 0.2));
      const boarded = Math.min(room, wantBoard);
      coach.passengers = Math.max(0, coach.passengers - alighted + boarded);
      totalAlighted += alighted;
      totalBoarded += boarded;
    }

    this.totalPassengersCarried += totalBoarded;
    return { alighted: totalAlighted, boarded: totalBoarded };
  }

  private finishRun(reason: EndReason, message: string, spadSignalId?: string): void {
    this.phase = 'ended';
    this.endReason = reason;
    this.controls.powerNotch = 0;
    this.controls.emergencyBrake = reason === 'spad';
    this.report = buildJourneyReport({
      endReason: reason,
      endMessage: message,
      serviceName: this.service.display_name,
      direction: this.config.direction,
      weather: this.config.weather,
      timeOfDay: this.config.timeOfDay,
      totalTimeS: this.elapsedS,
      distanceTravelledM: this.physics.distanceTravelledM,
      passengersCarried: this.totalPassengersCarried,
      maxSpeedKmh: this.maxSpeedKmh,
      stationResults: this.stationResults,
      penalties: this.penalties,
      spadSignalId: spadSignalId ?? this.spadSignals[0],
      spadSignals: this.spadSignals,
      collision: this.activeCollision ?? undefined,
    });
    this.eventQueue.push({
      type: reason === 'spad' ? 'spad' : reason === 'collision' ? 'collision' : 'completed',
      message,
    });
  }

  public showPendingReportNow(): void {
    if (this.pendingCrashReportTimerS >= 0) {
      this.pendingCrashReportTimerS = -1;
      this.reportHidden = false;
      this.finishRun('collision', this.pendingCrashMessage);
    }
  }

  public dismissCrashBanner(): void {
    this.crashBannerDismissed = true;
    // Let player stay on scene cleanly after watching the collision
    this.pendingCrashReportTimerS = -1;
  }

  public setReportHidden(hidden: boolean): void {
    this.reportHidden = hidden;
  }

  public getTimeScale(): number {
    return this.slowMoTimerS > 0 ? 0.3 : 1.0;
  }

  public step(dt: number): void {
    if (this.phase !== 'running') return;

    // Decay visual impact juice smoothly even during slow-motion
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.4);
    this.impactFlash = Math.max(0, this.impactFlash - dt * 3.0);
    this.collisionCooldownS = Math.max(0, this.collisionCooldownS - dt);
    this.slowMoTimerS = Math.max(0, this.slowMoTimerS - dt);

    // Damped spring for front cab dent/pitch rock + coach-by-coach accordion shockwave!
    const targetCabRest = this.crushRatio > 0.03 ? -this.crushRatio * 0.65 : 0;
    const pitchAccel = -26 * (this.cabPitchRad - targetCabRest) - 5.4 * this.cabPitchVel;
    this.cabPitchVel += pitchAccel * dt;
    this.cabPitchRad += this.cabPitchVel * dt;

    for (let i = 0; i < 12; i += 1) {
      const rest = i === 1 ? this.secondCoachBuckleRad : 0;
      const a = -32 * (this.coachShockAngles[i] - rest) - 6.8 * this.coachShockVels[i];
      this.coachShockVels[i] += a * dt;
      this.coachShockAngles[i] += this.coachShockVels[i] * dt;
    }

    // If a moderate/severe crash occurred, let slow-mo impact settle before opening inquiry report
    if (this.pendingCrashReportTimerS >= 0) {
      this.pendingCrashReportTimerS -= dt;
      if (this.pendingCrashReportTimerS < 0) {
        this.finishRun('collision', this.pendingCrashMessage);
        return;
      }
    }

    const simDt = dt * this.getTimeScale();
    this.elapsedS += simDt;
    this.overspeedCooldownS = Math.max(0, this.overspeedCooldownS - simDt);
    this.jerkCooldownS = Math.max(0, this.jerkCooldownS - simDt);

    if (this.controls.bellAckQueued) {
      this.controls.bellAckQueued = false;
      this.acknowledgeBell();
    }

    if (this.controls.hornActive && !this.prevHornActive) {
      this.eventQueue.push({ type: 'horn' });
    }
    this.prevHornActive = this.controls.hornActive;

    if (this.controls.emergencyBrake && !this.prevEmergency) {
      this.eventQueue.push({ type: 'brake_emergency', message: 'Emergency brake applied!' });
    }
    this.prevEmergency = this.controls.emergencyBrake;

    // Step entire AI local fleet ahead (with headway spacing) & update all 4-aspect signals
    for (let k = this.aiTrains.length - 1; k >= 0; k -= 1) {
      const ahead = k < this.aiTrains.length - 1 && this.aiTrains[k + 1].active ? this.aiTrains[k + 1].rearPosM : null;
      stepAiTrain(this.aiTrains[k], simDt, this.aiTrainConfigs[k] ?? this.service.ai_train_ahead, this.config.direction, this.rake, this.section, this.route.stationMap, ahead);
    }
    this.aiTrain = this.aiTrains[0];
    updateSignalAspectsMulti(this.signals, this.aiTrains, this.config.direction, this.section);

    // Evaluate Automatic Train Protection (ATP)
    this.atp = evaluateAtp(
      this.physics.frontPosM,
      this.physics.speedMps,
      this.signals,
      this.section,
      this.rake,
      this.config.direction,
      this.config.weather
    );
    if (this.atp.activeWarning && !this.prevAtpWarn) {
      this.eventQueue.push({ type: 'atp_warn', message: this.atp.reason });
    }
    if (this.atp.autoBraking && !this.prevAtpBrake) {
      this.eventQueue.push({ type: 'atp_brake', message: this.atp.reason });
    }
    this.prevAtpWarn = this.atp.activeWarning;
    this.prevAtpBrake = this.atp.autoBraking;

    // ATP warns loudly on overspeed / approaching red, and applies gentle safety assist
    // (does not completely freeze the player so running a red signal carries genuine crash risk!)
    const appliedPower = this.stopCyclePhase === 'alighting' || this.stopCyclePhase === 'boarding'
      ? 0
      : this.controls.powerNotch;
    const appliedBrake = this.atp.autoBraking
      ? Math.max(this.controls.brakeTarget, 0.35)
      : this.controls.brakeTarget;

    const prevFrontPosM = this.physics.frontPosM;
    this.physics = stepTrainPhysics(this.physics, {
      dt: simDt,
      powerNotch: appliedPower,
      brakeTarget: appliedBrake,
      emergencyBrake: this.controls.emergencyBrake,
      passengerCount: this.getTotalPassengers(),
      weather: this.config.weather,
      direction: this.config.direction,
      rake: this.rake,
      section: this.section,
    });

    // Clamp against Churchgate buffer stop in Up direction (safety stop for Stage 1)
    if (this.config.direction === 'up' && this.physics.frontPosM < 8) {
      this.physics.frontPosM = 8;
      this.physics.rearPosM = 8 + getRakeTotalLengthM(this.rake);
      this.physics.speedMps = 0;
      this.physics.signedVelocityMps = 0;
    }

    const speedKmh = this.physics.speedMps * 3.6;
    if (speedKmh > this.maxSpeedKmh) this.maxSpeedKmh = speedKmh;

    // Detect SPAD (Signal Passed At Danger) — logs violation & alarm, does NOT end the run!
    const spadSignal = detectSpad(this.signals, prevFrontPosM, this.physics.frontPosM, this.config.direction);
    if (spadSignal) {
      this.spadSignals.push(spadSignal.def.id);
      this.penalties.push({
        timeS: this.elapsedS,
        stationName: spadSignal.def.id,
        reason: `Passed red signal ${spadSignal.def.id}`,
        points: -20,
      });
      this.cameraShake = Math.max(this.cameraShake, 0.32);
      this.eventQueue.push({
        type: 'spad',
        message: `SPAD! Passed red signal ${spadSignal.def.id} (-20). Brake now — train may be ahead!`,
      });
    }

    // Light realistic rear-end train-to-train crash physics against ANY active AI train ahead!
    if (this.collisionCooldownS <= 0 && this.pendingCrashReportTimerS < 0) {
      const dirSign = this.getDirectionSign();
      for (const targetAi of this.aiTrains) {
        if (!targetAi.active) continue;
        const gapM = (targetAi.rearPosM - this.physics.frontPosM) * dirSign;
        if (gapM <= 0 && gapM > -30) {
          const rakeLen = getRakeTotalLengthM(this.rake);
          const relSpeedMps = this.physics.speedMps - targetAi.speedMps;
          if (relSpeedMps > 0.15) {
            const contactPosM = targetAi.rearPosM;
            const aiMassKg = (540 + 60) * 1000;
            const impact = resolveRearEndImpact({
              playerMassKg: this.physics.totalMassT * 1000,
              playerSpeedMps: this.physics.speedMps,
              aiMassKg,
              aiSpeedMps: targetAi.speedMps,
            });

            this.physics.frontPosM = contactPosM - dirSign * 0.35;
            this.physics.rearPosM = this.physics.frontPosM - dirSign * rakeLen;

            this.physics.speedMps = impact.playerPostSpeedMps;
            this.physics.signedVelocityMps = impact.playerPostSpeedMps * dirSign;
            this.physics.riderSwayVel += -dirSign * (0.9 + Math.min(2.6, impact.impactSpeedKmh * 0.1));

            targetAi.speedMps = impact.aiPostSpeedMps;
            targetAi.stoppedAtStationId = null;
            targetAi.impactHoldS = 14.0;
            targetAi.joltVelMps = dirSign * Math.min(4.2, 0.9 + impact.impactSpeedKmh * 0.14);

            this.controls.powerNotch = 0;
            this.controls.emergencyBrake = true;
            this.controls.brakeTarget = 1.0;

            this.lastCollisionContactPosM = contactPosM;
            this.cameraShake = Math.min(1.6, 0.55 + impact.impactSpeedKmh * 0.038);
            this.cabPitchVel = impact.cabPitchRad * 11.5;
            this.crushRatio = Math.min(0.18, impact.crushDistanceM / 21.0);
            this.secondCoachBuckleRad = impact.secondCoachAngleRad;
            // Propagate shock wave back coach-by-coach!
            for (let ci = 0; ci < 12; ci += 1) {
              const decay = Math.exp(-ci * 0.35);
              this.coachShockVels[ci] = (ci % 2 === 0 ? -1 : 1) * decay * Math.min(0.9, impact.impactSpeedKmh * 0.025);
            }
            this.crashFireIntensity = impact.fireIntensity;
            this.crashSmokeIntensity = impact.smokeIntensity;
            this.crashDebrisCount = impact.debrisCount;
            this.evacuateActive = impact.severity !== 'minor';
            this.impactFlash = impact.severity === 'minor' ? 0.35 : 0.78;
            this.collisionCooldownS = 1.5;

            this.activeCollision = {
              impactSpeedKmh: impact.impactSpeedKmh,
              energyMj: impact.energyMj,
              peakForceMn: impact.peakForceMn,
              bufferCompressionM: impact.bufferCompressionM,
              crushDistanceM: impact.crushDistanceM,
              coachesDamaged: impact.coachesDamaged,
              fireIntensity: impact.fireIntensity,
              smokeIntensity: impact.smokeIntensity,
              severity: impact.severity,
              damageSummary: impact.damageSummary,
              contactPosM,
              aiShoveSpeedKmh: impact.aiPostSpeedMps * 3.6,
              afterSpadSignalId: this.spadSignals[this.spadSignals.length - 1],
            };

            this.penalties.push({
              timeS: this.elapsedS,
              stationName: 'Track Block',
              reason: `${impact.severity.toUpperCase()} impact (${impact.impactSpeedKmh.toFixed(1)} km/h, ${impact.energyMj.toFixed(2)} MJ)`,
              points: impact.scorePenalty,
            });

            this.eventQueue.push({
              type: 'collision',
              intensity: Math.min(1, impact.impactSpeedKmh / 24),
              message: `${impact.severity === 'minor' ? 'Buffer bump' : 'COLLISION'}! ${impact.impactSpeedKmh.toFixed(1)} km/h • ${impact.energyMj.toFixed(2)} MJ`,
            });

            // Let player WATCH the collision clearly for 4.2s (1.6s slow-mo + 2.6s settling) before popup!
            if (impact.endsJourney) {
              this.slowMoTimerS = 1.6;
              this.pendingCrashReportTimerS = 4.2;
              this.crashBannerDismissed = false;
              this.pendingCrashMessage = impact.damageSummary;
            }
            break;
          }
        }
      }
    }

    // Track overspeed penalty (spec §13: -5)
    const speedLimitKmh = this.getCurrentSpeedLimitKmh();
    if (speedKmh > speedLimitKmh + OVERSPEED_GRACE_KMH) {
      this.overspeedTimerS += dt;
      if (this.overspeedTimerS >= OVERSPEED_PENALTY_DURATION_S && this.overspeedCooldownS <= 0) {
        this.overspeedCooldownS = 14;
        const nearestName = this.getNextStopStatus()?.station.display_name.en ?? 'Mainline';
        this.penalties.push({
          timeS: this.elapsedS,
          stationName: nearestName,
          reason: `Overspeed (${Math.round(speedKmh)} / ${speedLimitKmh} km/h)`,
          points: -5,
        });
        this.eventQueue.push({
          type: 'overspeed_warn',
          message: `Overspeed penalty (-5): ${Math.round(speedKmh)} in ${speedLimitKmh} km/h zone`,
        });
      }
    } else {
      this.overspeedTimerS = Math.max(0, this.overspeedTimerS - dt * 1.5);
    }

    // Track jerky braking penalty (spec §13: -3)
    if (
      this.physics.speedMps > 2.2 &&
      this.physics.accelMps2 < -0.55 &&
      Math.abs(this.physics.jerkMps3) > JERK_PENALTY_THRESHOLD_MPS3 &&
      this.jerkCooldownS <= 0 &&
      !this.atp.autoBraking
    ) {
      this.jerkCooldownS = 10;
      const nearestName = this.getNextStopStatus()?.station.display_name.en ?? 'En route';
      this.penalties.push({
        timeS: this.elapsedS,
        stationName: nearestName,
        reason: 'Jerky braking',
        points: -3,
      });
      this.eventQueue.push({
        type: 'jerk_warn',
        message: 'Jerky braking (-3)! Smooth out your brake lever.',
      });
    }

    // Track departure from origin
    if (!this.hasDepartedOrigin && this.physics.speedMps > 0.6) {
      this.hasDepartedOrigin = true;
      this.stopCyclePhase = 'approaching';
      this.currentStationId = null;
      this.bellAcked = false;
    }

    // Track section features (creek bridge, Parsik Tunnel on CR fast, Diva level crossing)
    const midPosM = (this.physics.frontPosM + this.physics.rearPosM) * 0.5;
    const bridge = this.section.bridges?.find((b) => midPosM >= b.startM && midPosM <= b.endM) ?? null;
    const tunnel = this.section.tunnels?.find((t) => this.physics.frontPosM >= t.startM && this.physics.rearPosM <= t.endM) ?? null;
    const crossing = this.section.crossings?.find((c) => Math.abs(this.physics.frontPosM - c.posM) <= c.widthM * 2.5) ?? null;
    this.onBridge = bridge !== null;
    this.activeBridgeName = bridge?.name ?? null;
    this.inTunnel = tunnel !== null;
    this.activeTunnelName = tunnel?.name ?? null;
    this.activeCrossingName = crossing?.name ?? null;

    // Handle station stop cycle
    this.updateStopCycle(dt);
  }

  private updateStopCycle(dt: number): void {
    if (!this.hasDepartedOrigin) return;
    if (this.nextStopIdx >= this.service.stops.length) return;

    const stopDef = this.service.stops[this.nextStopIdx];
    const station = this.route.stationMap.get(stopDef.station_id);
    if (!station) return;

    const dirSign = this.getDirectionSign();
    const stopMark = getStopMarkPosM(station, this.rake, this.config.direction);
    const distToMarkM = (stopMark - this.physics.frontPosM) * dirSign;
    const isStopped = this.physics.speedMps <= STOPPED_SPEED_MPS;
    const bounds = getPlatformBounds(station);
    const minTrain = Math.min(this.physics.frontPosM, this.physics.rearPosM);
    const maxTrain = Math.max(this.physics.frontPosM, this.physics.rearPosM);
    const overlapsPlatform = Math.min(maxTrain, bounds.endM) - Math.max(minTrain, bounds.startM) > 12;

    if (this.stopCyclePhase === 'approaching') {
      // Check if player blew right past the entire platform
      if (distToMarkM < -(bounds.lengthM * 0.65) && this.physics.speedMps > 0.8) {
        const skipped = createSkippedStopResult(station, this.elapsedS, stopDef.target_arr_s);
        this.stationResults.push(skipped);
        this.eventQueue.push({
          type: 'station_miss',
          message: `Skipped ${station.display_name.en}! (-15)`,
        });
        this.nextStopIdx += 1;
        if (this.nextStopIdx >= this.service.stops.length) {
          this.finishRun('completed', `Run ended after skipping ${station.display_name.en}.`);
        }
        return;
      }

      // Trigger station stop cycle when train stops anywhere near the platform
      if (isStopped && (overlapsPlatform || Math.abs(distToMarkM) <= 185)) {
        const exch = this.exchangePassengersAtStop(station);
        this.currentStopAlighting = exch.alighted;
        this.currentStopBoarding = exch.boarded;
        this.currentStationId = station.id;
        this.doorsOpen = true;
        this.bellAcked = false;
        this.stopTimerS = 0;
        const loadRatio = Math.min(1.5, (exch.alighted + exch.boarded) / 140);
        this.activeDwellDurationS = Math.max(6.5, Math.min(11, stopDef.min_dwell_s * 0.62 + loadRatio * 2.5));
        this.stopCyclePhase = 'alighting';

        const result = evaluateStationStop(
          station,
          this.rake,
          this.config.direction,
          this.physics.frontPosM,
          this.physics.rearPosM,
          this.elapsedS,
          stopDef.target_arr_s,
          exch.alighted,
          exch.boarded
        );
        this.stationResults.push(result);

        this.eventQueue.push({
          type: 'station_stop',
          message: `${station.display_name.en}: ${result.stoppingReason} (${result.stoppingPoints >= 0 ? '+' : ''}${result.stoppingPoints})${result.onTime ? ' • On time (+1)' : ''}`,
        });
      }
      return;
    }

    if (this.stopCyclePhase === 'alighting' || this.stopCyclePhase === 'boarding') {
      this.stopTimerS += dt;
      if (this.stopCyclePhase === 'alighting' && this.stopTimerS >= this.activeDwellDurationS * 0.42) {
        this.stopCyclePhase = 'boarding';
      }
      if (this.stopTimerS >= this.activeDwellDurationS) {
        const isFinal = this.nextStopIdx === this.service.stops.length - 1;
        if (isFinal) {
          this.doorsOpen = false;
          this.finishRun('completed', `Arrived at ${station.display_name.en}! Service complete.`);
          return;
        }
        this.stopCyclePhase = 'awaiting_bell_ack';
        this.eventQueue.push({
          type: 'bell_double',
          message: 'Guard double bell! Press [B] or tap Bell to acknowledge.',
        });
      }
      return;
    }

    if (this.stopCyclePhase === 'ready_to_depart') {
      if (this.physics.speedMps > 0.7 || distToMarkM < -12) {
        this.nextStopIdx += 1;
        this.stopCyclePhase = 'approaching';
        this.currentStationId = null;
        this.doorsOpen = false;
        this.bellAcked = false;
        this.stopTimerS = 0;
        for (const c of this.coaches) c.onPlatform = false;
      }
    }
  }
}
