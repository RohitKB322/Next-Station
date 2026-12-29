export type CollisionSeverity = 'minor' | 'moderate' | 'severe';

export interface RearEndImpactInput {
  playerMassKg: number;
  playerSpeedMps: number; // along travel direction
  aiMassKg: number;
  aiSpeedMps: number; // along travel direction
  bufferMaxForceN?: number;
  bufferStrokeM?: number;
}

export interface RearEndImpactResult {
  impactSpeedKmh: number;
  energyMj: number;
  peakForceMn: number;
  bufferCompressionM: number;
  crushDistanceM: number;
  playerPostSpeedMps: number;
  aiPostSpeedMps: number;
  severity: CollisionSeverity;
  damageSummary: string;
  cabPitchRad: number;
  secondCoachAngleRad: number;
  coachesDamaged: number;
  fireIntensity: number; // 0..1
  smokeIntensity: number; // 0..1
  debrisCount: number;
  scorePenalty: number;
  endsJourney: boolean;
}

/**
 * Deterministic rear-end train-to-train collision solver using fixed 1 ms sub-steps.
 * Conserves linear momentum between the two rakes while a hydraulic buffer/coupler
 * spring-damper absorbs closing energy and excess energy crushes the front cab/coaches.
 */
export function resolveRearEndImpact(input: RearEndImpactInput): RearEndImpactResult {
  const m1 = Math.max(100000, input.playerMassKg);
  const m2 = Math.max(100000, input.aiMassKg);
  const vRel0 = Math.max(0.2, input.playerSpeedMps - input.aiSpeedMps);
  const impactSpeedKmh = vRel0 * 3.6;

  // Reduced-mass closing kinetic energy: E = 0.5 * (m1*m2/(m1+m2)) * v_rel^2
  const reducedMass = (m1 * m2) / (m1 + m2);
  const energyJ = 0.5 * reducedMass * vRel0 * vRel0;
  const energyMj = energyJ / 1e6;

  const bufferMaxForceN = input.bufferMaxForceN ?? 1.5e6;
  const bufferStrokeM = input.bufferStrokeM ?? 1.0;

  // Sub-stepped 1 ms spring-damper contact solver (max 0.45 s contact window)
  const subDt = 0.001;
  let x1 = 0;
  let x2 = 0;
  let v1 = input.playerSpeedMps;
  let v2 = input.aiSpeedMps;
  let peakForceN = 0;
  let maxCompM = 0;
  let separated = false;

  const kBuffer = bufferMaxForceN / bufferStrokeM;
  const cBuffer = 2 * 0.68 * Math.sqrt(kBuffer * reducedMass);
  const kCrush = kBuffer * 3.6;

  for (let step = 0; step < 450; step += 1) {
    const comp = x1 - x2;
    const relV = v1 - v2;

    if (step > 8 && comp <= 0 && relV <= 0) {
      separated = true;
      break;
    }

    if (comp > 0) {
      maxCompM = Math.max(maxCompM, comp);
      const springF = comp <= bufferStrokeM
        ? kBuffer * comp
        : bufferMaxForceN + kCrush * (comp - bufferStrokeM);
      const dampF = cBuffer * relV;
      const contactF = Math.max(0, springF + dampF);
      peakForceN = Math.max(peakForceN, contactF);

      const a1 = -contactF / m1;
      const a2 = contactF / m2;
      v1 += a1 * subDt;
      v2 += a2 * subDt;
    }

    x1 += v1 * subDt;
    x2 += v2 * subDt;
  }

  if (!separated && v1 > v2) {
    const sharedV = (m1 * v1 + m2 * v2) / (m1 + m2);
    v1 = sharedV;
    v2 = sharedV;
  }

  const peakForceMn = peakForceN / 1e6;
  const bufferCompressionM = Math.min(2.4, maxCompM);
  // Excess energy past 1.5 MJ hydraulic buffer capacity permanently crushes/squeezes front cab structure
  const leftoverMj = Math.max(0, energyMj - 1.5);
  const crushDistanceM = Math.min(3.2, leftoverMj * 0.19);

  let severity: CollisionSeverity = 'minor';
  let damageSummary = 'Hydraulic buffers absorbed the jolt — passengers stumble, minor bumper scuff.';
  let cabPitchRad = -0.022;
  let secondCoachAngleRad = 0;
  let coachesDamaged = 1;
  let fireIntensity = 0;
  let smokeIntensity = 0.18;
  let debrisCount = 8;
  let scorePenalty = -12;
  let endsJourney = false;

  if (impactSpeedKmh >= 24 || energyMj >= 6.8) {
    severity = 'severe';
    damageSummary = 'Severe rear-end collision — front cab crumpled, traction fire ignited, leading coaches buckled. Evacuation underway.';
    cabPitchRad = -0.135;
    secondCoachAngleRad = 0.055;
    coachesDamaged = Math.min(4, 2 + Math.floor(energyMj / 8));
    fireIntensity = Math.min(1, 0.58 + (energyMj - 6) * 0.032);
    smokeIntensity = 1.0;
    debrisCount = 46;
    scorePenalty = -50;
    endsJourney = true;
  } else if (impactSpeedKmh >= 9 || energyMj >= 0.85) {
    severity = 'moderate';
    damageSummary = 'Buffers bottomed out — front cab squeezed & dented, broken glass & smoke, passengers evacuating.';
    cabPitchRad = -0.072;
    secondCoachAngleRad = 0.024;
    coachesDamaged = 2;
    fireIntensity = impactSpeedKmh >= 15 ? 0.35 : 0.15;
    smokeIntensity = 0.68;
    debrisCount = 26;
    scorePenalty = -28;
    endsJourney = true;
  }

  return {
    impactSpeedKmh,
    energyMj,
    peakForceMn,
    bufferCompressionM,
    crushDistanceM,
    playerPostSpeedMps: Math.max(0, v1),
    aiPostSpeedMps: Math.max(0, v2),
    severity,
    damageSummary,
    cabPitchRad,
    secondCoachAngleRad,
    coachesDamaged,
    fireIntensity,
    smokeIntensity,
    debrisCount,
    scorePenalty,
    endsJourney,
  };
}
