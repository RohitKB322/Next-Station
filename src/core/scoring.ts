import {
  GOOD_STOP_TOLERANCE_M,
  ON_TIME_TOLERANCE_S,
  PERFECT_STOP_TOLERANCE_M,
} from './constants';
import type {
  CollisionReport,
  Direction,
  EndReason,
  JourneyReport,
  PenaltyEntry,
  RakeData,
  StationData,
  StationStopResult,
  TimeOfDay,
  WeatherMode,
} from './types';
import { getPlatformBounds, getStopMarkPosM } from './data';

/**
 * Exact Journey Rating formula from specification §13:
 * - Starts at 80 points, capped 0..100
 * - Stop within 1 m: +2
 * - On-time arrival (within 60 s): +1
 * - Jerky braking: -3
 * - Stop > 1 m and <= 5 m off: -2
 * - Some coaches outside platform: -10
 * - Missed whole platform or skipped halt: -15
 * - Overspeed: -5
 * - Passed a red signal: Run ends, rating 0
 * Apply only the LARGEST stopping penalty at each station.
 */
export function evaluateStationStop(
  station: StationData,
  rake: RakeData,
  direction: Direction,
  frontPosM: number,
  _rearPosM: number,
  arrivalTimeS: number,
  targetArrS: number,
  alighted: number,
  boarded: number
): StationStopResult {
  const dirSign = direction === 'down' ? 1 : -1;
  const stopMark = getStopMarkPosM(station, rake, direction);
  const stopErrorM = (frontPosM - stopMark) * dirSign;
  const absErrorM = Math.abs(stopErrorM);

  const bounds = getPlatformBounds(station);
  const coachStep = rake.coach_length_m + rake.coach_gap_m;
  let coachesOutside = 0;

  for (let i = 0; i < rake.coaches.length; i += 1) {
    const coachFront = frontPosM - dirSign * (i * coachStep);
    const coachRear = coachFront - dirSign * rake.coach_length_m;
    const cMin = Math.min(coachFront, coachRear);
    const cMax = Math.max(coachFront, coachRear);
    const overlap = Math.min(cMax, bounds.endM) - Math.max(cMin, bounds.startM);
    // Require at least half the coach to be aligned with the platform
    if (overlap < rake.coach_length_m * 0.5) {
      coachesOutside += 1;
    }
  }

  const missedWhole = coachesOutside >= rake.coaches.length;
  const arrivalDelayS = arrivalTimeS - targetArrS;
  const onTime = Math.abs(arrivalDelayS) <= ON_TIME_TOLERANCE_S;

  // Apply only the largest stopping penalty at each station (spec §13)
  let stoppingPoints = 0;
  let stoppingReason = 'Stopped on platform';
  if (missedWhole) {
    stoppingPoints = -15;
    stoppingReason = 'Missed entire platform';
  } else if (coachesOutside > 0) {
    stoppingPoints = -10;
    stoppingReason = `${coachesOutside} coach${coachesOutside === 1 ? '' : 'es'} outside platform`;
  } else if (absErrorM <= PERFECT_STOP_TOLERANCE_M) {
    stoppingPoints = 2;
    stoppingReason = `Perfect stop (${absErrorM.toFixed(1)} m off)`;
  } else if (absErrorM <= GOOD_STOP_TOLERANCE_M) {
    stoppingPoints = -2;
    stoppingReason = `Slightly off mark (${absErrorM.toFixed(1)} m)`;
  } else {
    stoppingPoints = -2;
    stoppingReason = `Off mark (${absErrorM.toFixed(1)} m)`;
  }

  const onTimePoints = onTime ? 1 : 0;

  return {
    stationId: station.id,
    stationName: station.display_name.en,
    stopErrorM,
    absErrorM,
    coachesOutside,
    missedWhole,
    onTime,
    arrivalDelayS,
    stoppingPoints,
    stoppingReason,
    onTimePoints,
    alighted,
    boarded,
  };
}

export function createSkippedStopResult(
  station: StationData,
  arrivalTimeS: number,
  targetArrS: number
): StationStopResult {
  return {
    stationId: station.id,
    stationName: station.display_name.en,
    stopErrorM: null,
    absErrorM: null,
    coachesOutside: 12,
    missedWhole: true,
    onTime: false,
    arrivalDelayS: arrivalTimeS - targetArrS,
    stoppingPoints: -15,
    stoppingReason: 'Skipped halt',
    onTimePoints: 0,
    alighted: 0,
    boarded: 0,
  };
}

export function getStarRating(score: number): number {
  if (score >= 90) return 5;
  if (score >= 75) return 4;
  if (score >= 60) return 3;
  if (score >= 40) return 2;
  return 1;
}

export function getCareerRank(score: number): 'Trainee' | 'Motorman' | 'Senior Motorman' | 'Line Expert' {
  if (score >= 90) return 'Line Expert';
  if (score >= 75) return 'Senior Motorman';
  if (score >= 55) return 'Motorman';
  return 'Trainee';
}

export function buildJourneyReport(params: {
  endReason: EndReason;
  endMessage: string;
  serviceName: string;
  direction: Direction;
  weather: WeatherMode;
  timeOfDay: TimeOfDay;
  totalTimeS: number;
  distanceTravelledM: number;
  passengersCarried: number;
  maxSpeedKmh: number;
  stationResults: StationStopResult[];
  penalties: PenaltyEntry[];
  spadSignalId?: string;
  spadSignals?: string[];
  collision?: CollisionReport;
}): JourneyReport {
  let score = 80;
  for (const st of params.stationResults) {
    score += st.stoppingPoints + st.onTimePoints;
  }
  for (const p of params.penalties) {
    score += p.points;
  }
  score = Math.max(0, Math.min(100, Math.round(score)));

  if (params.endReason === 'spad') {
    score = 0;
  } else if (params.endReason === 'collision' && params.collision?.severity === 'severe') {
    score = 0;
  }

  return {
    endReason: params.endReason,
    endMessage: params.endMessage,
    serviceName: params.serviceName,
    direction: params.direction,
    weather: params.weather,
    timeOfDay: params.timeOfDay,
    totalTimeS: params.totalTimeS,
    distanceTravelledM: params.distanceTravelledM,
    passengersCarried: params.passengersCarried,
    maxSpeedKmh: params.maxSpeedKmh,
    score,
    stars: getStarRating(score),
    rank: getCareerRank(score),
    stationResults: params.stationResults,
    penalties: params.penalties,
    spadSignalId: params.spadSignalId,
    spadSignals: params.spadSignals ?? (params.spadSignalId ? [params.spadSignalId] : []),
    collision: params.collision,
  };
}
