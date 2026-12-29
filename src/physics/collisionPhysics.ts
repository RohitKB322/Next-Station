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
  playerPostSpeedMps: number;
  aiPostSpeedMps: number;
  severity: CollisionSeverity;
  damageSummary: string;
  cabPitchRad: number;
  scorePenalty: number;
  endsJourney: boolean;
}

/**
 * Deterministic rear-end train-to-train collision solver using fixed 1 ms sub-steps.
 * Conserves linear momentum between the two rakes while a hydraulic buffer/coupler
 * spring-damper absorbs closing energy (inspired by spec §17 gameplay physics).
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
  // Stiffer structural frame resistance once hydraulic buffers bottom out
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

      // Equal-and-opposite impulse conserves momentum (no external force during brief contact)
      const a1 = -contactF / m1;
      const a2 = contactF / m2;
      v1 += a1 * subDt;
      v2 += a2 * subDt;
    }

    x1 += v1 * subDt;
    x2 += v2 * subDt;
  }

  // Clamp subtle numerical drift and ensure realistic non-negative forward speeds
  if (!separated && v1 > v2) {
    const sharedV = (m1 * v1 + m2 * v2) / (m1 + m2);
    v1 = sharedV;
    v2 = sharedV;
  }

  const peakForceMn = peakForceN / 1e6;
  const bufferCompressionM = Math.min(2.2, maxCompM);

  let severity: CollisionSeverity = 'minor';
  let damageSummary = 'Hydraulic buffers absorbed the jolt — passengers stumble, minor bumper scuff.';
  let cabPitchRad = -0.022;
  let scorePenalty = -12;
  let endsJourney = false;

  if (impactSpeedKmh >= 24 || energyMj >= 6.8) {
    severity = 'severe';
    damageSummary = 'Severe rear-end collision — front cab crumpled & leading bogie lifted. Service suspended for inquiry.';
    cabPitchRad = -0.095;
    scorePenalty = -50;
    endsJourney = true;
  } else if (impactSpeedKmh >= 9 || energyMj >= 0.85) {
    severity = 'moderate';
    damageSummary = 'Buffers bottomed out — front cab panels dented, train ahead shoved forward. Inquiry required.';
    cabPitchRad = -0.052;
    scorePenalty = -28;
    endsJourney = true;
  }

  return {
    impactSpeedKmh,
    energyMj,
    peakForceMn,
    bufferCompressionM,
    playerPostSpeedMps: Math.max(0, v1),
    aiPostSpeedMps: Math.max(0, v2),
    severity,
    damageSummary,
    cabPitchRad,
    scorePenalty,
    endsJourney,
  };
}
