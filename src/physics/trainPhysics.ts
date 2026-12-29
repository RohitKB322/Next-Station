import {
  GRAVITY_MPS2,
  RAIL_JOINT_SPACING_M,
  WHEEL_RADIUS_M,
} from '../core/constants';
import type {
  Direction,
  PhysicsState,
  RakeData,
  SectionData,
  WeatherMode,
} from '../core/types';
import {
  getCurveResistanceNPerT,
  getGradientPct,
  getRakeTareMassT,
  getRakeTotalLengthM,
} from '../core/data';

export interface PhysicsStepInput {
  dt: number;
  powerNotch: number; // 0..8
  brakeTarget: number; // 0..1
  emergencyBrake: boolean;
  passengerCount: number;
  weather: WeatherMode;
  direction: Direction;
  rake: RakeData;
  section: SectionData;
}

export function createInitialPhysicsState(
  frontPosM: number,
  direction: Direction,
  rake: RakeData,
  initialPassengers: number
): PhysicsState {
  const rakeLen = getRakeTotalLengthM(rake);
  const dirSign = direction === 'down' ? 1 : -1;
  const tareT = getRakeTareMassT(rake);
  const totalMassT = tareT + (initialPassengers * rake.avg_passenger_mass_kg) / 1000;

  return {
    frontPosM,
    rearPosM: frontPosM - dirSign * rakeLen,
    speedMps: 0,
    signedVelocityMps: 0,
    accelMps2: 0,
    jerkMps3: 0,
    brakePressure: 0.4,
    brakeHeat: 0,
    tractiveEffortKn: 0,
    brakeForceKn: 0,
    resistanceKn: 0,
    gradientPct: 0,
    totalMassT,
    wheelAngleRad: 0,
    jointAccumM: 0,
    jointBounceM: 0,
    jointBounceVelMps: 0,
    riderSwayRad: 0,
    riderSwayVel: 0,
    wheelSlip: 0,
    lastJointTriggered: false,
    distanceTravelledM: 0,
  };
}

/**
 * Computes wheel-rail adhesion multiplier from weather and speed.
 * Monsoon wet rails measurably increase stopping distances and wheel slip risk.
 */
export function getAdhesionFactor(weather: WeatherMode, speedMps: number): number {
  const speedDrop = 1 / (1 + speedMps * 0.011);
  if (weather === 'monsoon') {
    return 0.68 * (0.86 + 0.14 * speedDrop);
  }
  if (weather === 'fog') {
    return 0.86 * (0.9 + 0.1 * speedDrop);
  }
  return 1.0 * (0.92 + 0.08 * speedDrop);
}

/**
 * Advances longitudinal train physics by a single fixed timestep.
 * Strictly deterministic for identical inputs.
 */
export function stepTrainPhysics(state: PhysicsState, input: PhysicsStepInput): PhysicsState {
  const { dt, rake, section, weather, direction } = input;
  const dirSign = direction === 'down' ? 1 : -1;
  const rakeLen = getRakeTotalLengthM(rake);

  // 1. Dynamic train mass (tare + passenger load)
  const tareT = getRakeTareMassT(rake);
  const paxMassT = (Math.max(0, input.passengerCount) * rake.avg_passenger_mass_kg) / 1000;
  const totalMassT = tareT + paxMassT;
  const massKg = totalMassT * 1000;

  // 2. Brake cylinder lag (electro-pneumatic build-up and release delay)
  const effectiveBrakeTarget = input.emergencyBrake ? 1.0 : Math.max(0, Math.min(1, input.brakeTarget));
  const tau = effectiveBrakeTarget > state.brakePressure
    ? input.emergencyBrake
      ? Math.max(0.18, rake.brake_build_time_s * 0.32)
      : rake.brake_build_time_s * 0.48
    : rake.brake_release_time_s * 0.55;

  const alpha = 1 - Math.exp(-dt / Math.max(0.05, tau));
  let brakePressure = state.brakePressure + (effectiveBrakeTarget - state.brakePressure) * alpha;
  if (Math.abs(brakePressure - effectiveBrakeTarget) < 0.002) {
    brakePressure = effectiveBrakeTarget;
  }

  // 3. Brake thermal fade (sustained heavy braking slightly warms blocks/discs)
  const heatingRate = brakePressure * (state.speedMps / 24) * 0.045;
  const coolingRate = (0.018 + state.speedMps * 0.0022) * state.brakeHeat;
  const brakeHeat = Math.max(0, Math.min(1, state.brakeHeat + (heatingRate - coolingRate) * dt));
  const fadeFactor = 1 - brakeHeat * 0.16;

  // 4. Adhesion limit (wet rails reduce available braking and tractive grip)
  const adhesion = getAdhesionFactor(weather, state.speedMps);

  // 5. Tractive effort (constant force up to base speed, constant power curve above)
  const notchRatio = Math.max(0, Math.min(rake.power_notches, input.powerNotch)) / rake.power_notches;
  // Power is interlocking-cut when brakes are heavily applied or emergency is active
  const powerInterlock = input.emergencyBrake || effectiveBrakeTarget > 0.25 ? 0 : Math.max(0, 1 - brakePressure * 2.2);
  let tractiveForceN = 0;
  if (notchRatio > 0 && powerInterlock > 0) {
    const maxForceN = rake.max_tractive_effort_kn * 1000 * notchRatio * powerInterlock;
    const maxPowerW = rake.max_power_kw * 1000 * Math.pow(notchRatio, 1.15) * powerInterlock;
    const vSafe = Math.max(state.speedMps, 0.5);
    const hyperbolaForceN = maxPowerW / vSafe;
    tractiveForceN = Math.min(maxForceN, hyperbolaForceN);

    // Taper smoothly near rake max speed (governor cutoff)
    const maxSpeedMps = rake.max_speed_kmh / 3.6;
    if (state.speedMps > maxSpeedMps * 0.94) {
      const taper = Math.max(0, (maxSpeedMps - state.speedMps) / (maxSpeedMps * 0.06));
      tractiveForceN *= taper;
    }

    // Wet rail tractive slip
    const maxTractGripN = rake.max_tractive_effort_kn * 1000 * adhesion * 1.1;
    if (tractiveForceN > maxTractGripN) {
      tractiveForceN = maxTractGripN;
    }
  }

  // 6. Braking force (dynamic/regen blend at low brake + pneumatic friction)
  const maxBrakeN = (input.emergencyBrake ? rake.emergency_brake_kn : rake.max_service_brake_kn) * 1000;
  const rawBrakeN = maxBrakeN * brakePressure * fadeFactor;
  const maxBrakeGripN = rake.max_service_brake_kn * 1000 * (input.emergencyBrake ? 1.18 : 1.08) * adhesion;
  let brakeForceN = Math.min(rawBrakeN, maxBrakeGripN);
  const wheelSlip = rawBrakeN > maxBrakeGripN && state.speedMps > 1.2
    ? Math.min(1, (rawBrakeN - maxBrakeGripN) / Math.max(1, maxBrakeN * 0.4))
    : 0;

  // 7. Rolling + aerodynamic + gradient + curve resistance (Davis equation tuned for 12-car EMU)
  const v = state.speedMps;
  const rollingN = totalMassT * (14.5 + 0.34 * v);
  const aeroN = 3.95 * v * v;
  const midPosM = state.frontPosM - dirSign * (rakeLen * 0.5);
  const gradientPct = getGradientPct(section, midPosM, direction);
  const gradientN = massKg * GRAVITY_MPS2 * (gradientPct / 100);
  const curveN = totalMassT * getCurveResistanceNPerT(section, midPosM);
  const totalResistanceN = rollingN + aeroN + gradientN + curveN;

  // 8. Integrate velocity & position
  const prevAccel = state.accelMps2;
  let netForceN = tractiveForceN - brakeForceN - totalResistanceN;

  // Static holding resistance at standstill so train doesn't creep on slight grade under brake
  if (state.speedMps <= 0.01 && netForceN <= 0) {
    netForceN = 0;
  }

  const rawAccel = netForceN / massKg;
  let nextSpeedMps = state.speedMps + rawAccel * dt;

  if (nextSpeedMps < 0) {
    nextSpeedMps = 0;
    brakeForceN = Math.max(0, tractiveForceN - totalResistanceN);
  }

  const actualAccel = dt > 0 ? (nextSpeedMps - state.speedMps) / dt : 0;
  const rawJerk = dt > 0 ? (actualAccel - prevAccel) / dt : 0;
  // Smooth jerk lightly with EMA to suppress numerical spike on discrete stops
  const jerkMps3 = state.jerkMps3 * 0.72 + rawJerk * 0.28;

  // Midpoint integration for cleaner stopping distance accuracy
  const avgSpeed = (state.speedMps + nextSpeedMps) * 0.5;
  const stepDistM = avgSpeed * dt;
  const nextFrontPosM = state.frontPosM + dirSign * stepDistM;
  const nextRearPosM = nextFrontPosM - dirSign * rakeLen;

  // 9. Wheel rotation & rail joint suspension bounce (every 13m rail segment)
  const wheelAngleRad = state.wheelAngleRad + (stepDistM / WHEEL_RADIUS_M) * dirSign;
  let jointAccumM = state.jointAccumM + stepDistM;
  let jointBounceM = state.jointBounceM;
  let jointBounceVelMps = state.jointBounceVelMps;
  let lastJointTriggered = false;

  if (jointAccumM >= RAIL_JOINT_SPACING_M) {
    jointAccumM -= RAIL_JOINT_SPACING_M;
    lastJointTriggered = true;
    const impulse = Math.min(0.18, 0.03 + nextSpeedMps * 0.0055);
    jointBounceVelMps -= impulse;
  }

  // Damped spring suspension (k = 140, c = 11.5)
  const suspAccel = -140 * jointBounceM - 11.5 * jointBounceVelMps;
  jointBounceVelMps += suspAccel * dt;
  jointBounceM += jointBounceVelMps * dt;
  jointBounceM = Math.max(-0.045, Math.min(0.045, jointBounceM));

  // 10. Standing passenger sway pendulum driven by longitudinal acceleration & jerk
  const targetSway = Math.max(-0.24, Math.min(0.24, -actualAccel * 0.115));
  const swayAccel = 24 * (targetSway - state.riderSwayRad) - 5.2 * state.riderSwayVel + jerkMps3 * -0.02;
  const riderSwayVel = state.riderSwayVel + swayAccel * dt;
  const riderSwayRad = Math.max(-0.32, Math.min(0.32, state.riderSwayRad + riderSwayVel * dt));

  return {
    frontPosM: nextFrontPosM,
    rearPosM: nextRearPosM,
    speedMps: nextSpeedMps,
    signedVelocityMps: nextSpeedMps * dirSign,
    accelMps2: actualAccel,
    jerkMps3,
    brakePressure,
    brakeHeat,
    tractiveEffortKn: tractiveForceN / 1000,
    brakeForceKn: brakeForceN / 1000,
    resistanceKn: totalResistanceN / 1000,
    gradientPct,
    totalMassT,
    wheelAngleRad,
    jointAccumM,
    jointBounceM,
    jointBounceVelMps,
    riderSwayRad,
    riderSwayVel,
    wheelSlip,
    lastJointTriggered,
    distanceTravelledM: state.distanceTravelledM + stepDistM,
  };
}

/**
 * Estimates safe stopping distance (m) from current speed given weather & service brake.
 */
export function estimateStoppingDistanceM(
  speedMps: number,
  weather: WeatherMode,
  rake: RakeData
): number {
  const adhesion = getAdhesionFactor(weather, speedMps * 0.5);
  const serviceDecel = 0.88 * adhesion;
  const reactionDist = speedMps * (rake.brake_build_time_s * 0.55);
  return reactionDist + (speedMps * speedMps) / (2 * Math.max(0.35, serviceDecel));
}
