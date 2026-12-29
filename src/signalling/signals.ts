import { WHEEL_RADIUS_M } from '../core/constants';
import {
  getRakeTotalLengthM,
  getSpeedLimitKmh,
  getStopMarkPosM,
  STATION_MAP,
} from '../core/data';
import type {
  AiTrainConfig,
  AiTrainState,
  AtpState,
  Direction,
  RakeData,
  SectionData,
  SignalAspect,
  SignalDefinition,
  SignalState,
  StationData,
  WeatherMode,
} from '../core/types';
import { estimateStoppingDistanceM } from '../physics/trainPhysics';

export function createSignalStates(section: SectionData, direction: Direction): SignalState[] {
  const defs: SignalDefinition[] = direction === 'down'
    ? [...section.signals].sort((a, b) => a.pos_m - b.pos_m)
    : [...section.signals_up].sort((a, b) => b.pos_m - a.pos_m);

  return defs.map((def) => ({
    def,
    aspect: 'green',
    passed: false,
  }));
}

export function createAiTrainState(
  config: AiTrainConfig,
  direction: Direction,
  rake: RakeData
): AiTrainState {
  const dirSign = direction === 'down' ? 1 : -1;
  const rakeLen = getRakeTotalLengthM(rake);
  if (!config.enabled) {
    return {
      active: false,
      frontPosM: direction === 'down' ? 99999 : -99999,
      rearPosM: direction === 'down' ? 99999 : -99999,
      speedMps: 0,
      dwellTimerS: 0,
      stoppedAtStationId: null,
      nextStopIdx: 0,
      wheelAngleRad: 0,
      impactHoldS: 0,
      joltOffsetM: 0,
      joltVelMps: 0,
    };
  }
  return {
    active: true,
    frontPosM: config.initial_front_m,
    rearPosM: config.initial_front_m - dirSign * rakeLen,
    speedMps: config.cruise_speed_kmh / 3.6 * 0.65,
    dwellTimerS: 0,
    stoppedAtStationId: null,
    nextStopIdx: 0,
    wheelAngleRad: 0,
    impactHoldS: 0,
    joltOffsetM: 0,
    joltVelMps: 0,
  };
}

/**
 * Updates the AI local train running ahead of the player on the same line.
 * Provides realistic dynamic Green -> Double Yellow -> Single Yellow -> Red block progression.
 */
export function stepAiTrain(
  ai: AiTrainState,
  dt: number,
  config: AiTrainConfig,
  direction: Direction,
  rake: RakeData,
  section: SectionData,
  stationMap?: Map<string, StationData>,
  trainAheadRearPosM?: number | null
): void {
  if (!ai.active) return;

  const dirSign = direction === 'down' ? 1 : -1;
  const rakeLen = getRakeTotalLengthM(rake);
  const cruiseMps = config.cruise_speed_kmh / 3.6;

  // Damped longitudinal jolt oscillation after rear-end bump
  if (Math.abs(ai.joltOffsetM) > 0.001 || Math.abs(ai.joltVelMps) > 0.001) {
    const jAccel = -42 * ai.joltOffsetM - 8.5 * ai.joltVelMps;
    ai.joltVelMps += jAccel * dt;
    ai.joltOffsetM += ai.joltVelMps * dt;
  }

  // If shoved by a player collision, coast/decelerate under automatic emergency brake!
  if (ai.impactHoldS > 0) {
    ai.impactHoldS -= dt;
    ai.speedMps = Math.max(0, ai.speedMps - 1.15 * dt);
    const slideDist = ai.speedMps * dt;
    ai.frontPosM += dirSign * slideDist;
    ai.rearPosM = ai.frontPosM - dirSign * rakeLen;
    ai.wheelAngleRad += (slideDist / WHEEL_RADIUS_M) * dirSign;
    return;
  }

  if (ai.stoppedAtStationId) {
    ai.speedMps = 0;
    ai.dwellTimerS -= dt;
    if (ai.dwellTimerS <= 0) {
      ai.stoppedAtStationId = null;
      ai.nextStopIdx += 1;
    }
    return;
  }

  let targetSpeedMps = cruiseMps;

  // Respect safe headway behind any AI train ahead so AI locals never collide with each other
  if (trainAheadRearPosM !== null && trainAheadRearPosM !== undefined) {
    const gapToAhead = (trainAheadRearPosM - ai.frontPosM) * dirSign;
    if (gapToAhead < 420) {
      if (gapToAhead < 95) {
        targetSpeedMps = 0;
      } else {
        targetSpeedMps = Math.min(targetSpeedMps, Math.sqrt(Math.max(0, 2 * 0.65 * (gapToAhead - 95))));
      }
    }
  }

  const nextStop = config.stops[ai.nextStopIdx];
  if (nextStop) {
    const station = stationMap?.get(nextStop.station_id) ?? STATION_MAP.get(nextStop.station_id);
    if (station) {
      const stopMark = getStopMarkPosM(station, rake, direction);
      const distToStop = (stopMark - ai.frontPosM) * dirSign;
      if (distToStop <= 2.0) {
        ai.frontPosM = stopMark;
        ai.rearPosM = stopMark - dirSign * rakeLen;
        ai.speedMps = 0;
        ai.stoppedAtStationId = station.id;
        ai.dwellTimerS = nextStop.dwell_s;
        return;
      }
      if (distToStop < 190) {
        targetSpeedMps = Math.min(targetSpeedMps, Math.sqrt(Math.max(0.2, 2 * 0.72 * distToStop)));
      }
    }
  }

  // Smooth acceleration / braking for AI train
  if (ai.speedMps < targetSpeedMps) {
    ai.speedMps = Math.min(targetSpeedMps, ai.speedMps + 0.85 * dt);
  } else {
    ai.speedMps = Math.max(targetSpeedMps, ai.speedMps - 0.95 * dt);
  }

  const stepDist = ai.speedMps * dt;
  ai.frontPosM += dirSign * stepDist;
  ai.rearPosM = ai.frontPosM - dirSign * rakeLen;
  ai.wheelAngleRad += (stepDist / WHEEL_RADIUS_M) * dirSign;

  // Despawn cleanly once well past the section end
  if (
    (direction === 'down' && ai.rearPosM > section.world_length_m + 300) ||
    (direction === 'up' && ai.rearPosM < -300)
  ) {
    ai.active = false;
    ai.speedMps = 0;
  }
}

/**
 * Checks whether a train occupying [rearPosM, frontPosM] overlaps block [blockStartM, blockEndM].
 */
function trainOccupiesBlock(
  trainRearM: number,
  trainFrontM: number,
  blockStartM: number,
  blockEndM: number
): boolean {
  const tMin = Math.min(trainRearM, trainFrontM);
  const tMax = Math.max(trainRearM, trainFrontM);
  const bMin = Math.min(blockStartM, blockEndM);
  const bMax = Math.max(blockStartM, blockEndM);
  return tMax > bMin && tMin < bMax;
}

/**
 * Four-aspect automatic block signalling update (spec §6.3) across ALL active AI trains:
 * takes the most restrictive aspect caused by any occupying train ahead.
 */
export function updateSignalAspectsMulti(
  signals: SignalState[],
  aiTrains: AiTrainState[],
  direction: Direction,
  section: SectionData
): void {
  const dirSign = direction === 'down' ? 1 : -1;
  const farBoundary = direction === 'down' ? section.world_length_m + 600 : -600;
  const severityRank: Record<SignalAspect, number> = {
    green: 0,
    double_yellow: 1,
    single_yellow: 2,
    red: 3,
  };

  for (let i = 0; i < signals.length; i += 1) {
    const blockStarts: number[] = [];
    const blockEnds: number[] = [];
    for (let k = 0; k < 3; k += 1) {
      const idx = i + k;
      if (idx >= signals.length) break;
      const start = signals[idx].def.pos_m;
      const end = idx + 1 < signals.length ? signals[idx + 1].def.pos_m : farBoundary;
      blockStarts.push(start);
      blockEnds.push(end);
    }

    let worst: SignalAspect = 'green';
    for (const ai of aiTrains) {
      if (!ai.active) continue;
      let aspect: SignalAspect = 'green';
      const occ0 = blockStarts[0] !== undefined && trainOccupiesBlock(ai.rearPosM, ai.frontPosM, blockStarts[0], blockEnds[0]);
      const occ1 = blockStarts[1] !== undefined && trainOccupiesBlock(ai.rearPosM, ai.frontPosM, blockStarts[1], blockEnds[1]);
      const occ2 = blockStarts[2] !== undefined && trainOccupiesBlock(ai.rearPosM, ai.frontPosM, blockStarts[2], blockEnds[2]);

      if (occ0) aspect = 'red';
      else if (occ1) aspect = 'single_yellow';
      else if (occ2) aspect = 'double_yellow';

      const sigPos = signals[i].def.pos_m;
      const rearDistAhead = (ai.rearPosM - sigPos) * dirSign;
      if (rearDistAhead >= -15 && rearDistAhead < 28) {
        aspect = 'red';
      }

      if (severityRank[aspect] > severityRank[worst]) {
        worst = aspect;
      }
    }

    signals[i].aspect = worst;
  }
}

export function updateSignalAspects(
  signals: SignalState[],
  ai: AiTrainState,
  direction: Direction,
  section: SectionData
): void {
  updateSignalAspectsMulti(signals, [ai], direction, section);
}

/**
 * Detects Signal Passed At Danger (SPAD) between previous and current front position.
 * Passing a red signal strictly ends the run with rating 0.
 */
export function detectSpad(
  signals: SignalState[],
  prevFrontPosM: number,
  currFrontPosM: number,
  direction: Direction
): SignalState | null {
  const dirSign = direction === 'down' ? 1 : -1;
  for (const sig of signals) {
    if (sig.passed) continue;
    const prevDelta = (prevFrontPosM - sig.def.pos_m) * dirSign;
    const currDelta = (currFrontPosM - sig.def.pos_m) * dirSign;
    if (prevDelta < 0 && currDelta >= 0) {
      sig.passed = true;
      if (sig.aspect === 'red') {
        return sig;
      }
    }
  }
  return null;
}

/**
 * Returns the nearest upcoming signal ahead of the player's leading cab.
 */
export function getNextSignal(
  signals: SignalState[],
  frontPosM: number,
  direction: Direction
): { signal: SignalState; distM: number } | null {
  const dirSign = direction === 'down' ? 1 : -1;
  let best: { signal: SignalState; distM: number } | null = null;
  for (const sig of signals) {
    const distM = (sig.def.pos_m - frontPosM) * dirSign;
    if (distM > 0 && (!best || distM < best.distM)) {
      best = { signal: sig, distM };
    }
  }
  return best;
}

/**
 * Automatic Train Protection (ATP) monitor:
 * Warns on overspeed or approaching a restrictive signal too fast, and applies protection braking.
 */
export function evaluateAtp(
  frontPosM: number,
  speedMps: number,
  signals: SignalState[],
  section: SectionData,
  rake: RakeData,
  direction: Direction,
  weather: WeatherMode
): AtpState {
  const speedKmh = speedMps * 3.6;
  const lineLimitKmh = Math.min(getSpeedLimitKmh(section, frontPosM), rake.max_speed_kmh);
  const next = getNextSignal(signals, frontPosM, direction);

  let targetLimitKmh = lineLimitKmh;
  let activeWarning = false;
  let autoBraking = false;
  let reason = '';

  if (next) {
    const stopDist = estimateStoppingDistanceM(speedMps, weather, rake);
    if (next.signal.aspect === 'red') {
      const safeCapKmh = Math.sqrt(Math.max(0, 2 * 0.78 * Math.max(0, next.distM - 12))) * 3.6;
      targetLimitKmh = Math.min(targetLimitKmh, Math.max(0, safeCapKmh));
      if (next.distM < stopDist + 24 && speedKmh > 18) {
        activeWarning = true;
        reason = `Red signal ${next.signal.def.id} ahead (${Math.round(next.distM)} m)`;
      }
      if (next.distM < Math.max(20, stopDist * 0.85) && speedKmh > 10) {
        autoBraking = true;
        reason = `ATP braking: Red ${next.signal.def.id}`;
      }
    } else if (next.signal.aspect === 'single_yellow') {
      targetLimitKmh = Math.min(targetLimitKmh, 45);
      if (next.distM < 190 && speedKmh > 52) {
        activeWarning = true;
        reason = `Caution ${next.signal.def.id}: slow to 45 km/h`;
      }
    } else if (next.signal.aspect === 'double_yellow') {
      targetLimitKmh = Math.min(targetLimitKmh, 70);
    }
  }

  if (speedKmh > lineLimitKmh + 3) {
    activeWarning = true;
    reason = `Overspeed (${Math.round(speedKmh)} / ${lineLimitKmh} km/h)`;
  }
  if (speedKmh > lineLimitKmh + 12) {
    autoBraking = true;
    reason = `ATP braking: limit ${lineLimitKmh} km/h`;
  }

  return {
    activeWarning,
    autoBraking,
    reason,
    targetLimitKmh,
    nextSignalAspect: next?.signal.aspect ?? null,
    nextSignalDistM: next?.distM ?? null,
    nextSignalId: next?.signal.def.id ?? null,
  };
}
