import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../src/core/constants';
import { EMU_12_RAKE, STAGE1_SECTION } from '../src/core/data';
import {
  createInitialPhysicsState,
  estimateStoppingDistanceM,
  stepTrainPhysics,
} from '../src/physics/trainPhysics';

function runToStop(weather: 'clear' | 'monsoon', passengers: number): { stopDistM: number; maxSpeedMps: number } {
  let state = createInitialPhysicsState(260, 'down', EMU_12_RAKE, passengers);
  // Accelerate to ~20 m/s (72 km/h)
  for (let i = 0; i < 60 * 50; i += 1) {
    state = stepTrainPhysics(state, {
      dt: FIXED_DT,
      powerNotch: 8,
      brakeTarget: 0,
      emergencyBrake: false,
      passengerCount: passengers,
      weather: 'clear',
      direction: 'down',
      rake: EMU_12_RAKE,
      section: STAGE1_SECTION,
    });
    if (state.speedMps >= 20) break;
  }

  const brakeStartPos = state.frontPosM;
  const maxSpeedMps = state.speedMps;

  // Apply full service brake until standstill
  for (let i = 0; i < 60 * 90; i += 1) {
    state = stepTrainPhysics(state, {
      dt: FIXED_DT,
      powerNotch: 0,
      brakeTarget: 1.0,
      emergencyBrake: false,
      passengerCount: passengers,
      weather,
      direction: 'down',
      rake: EMU_12_RAKE,
      section: STAGE1_SECTION,
    });
    if (state.speedMps <= 0.01) break;
  }

  return { stopDistM: state.frontPosM - brakeStartPos, maxSpeedMps };
}

describe('Train physics engine', () => {
  it('increases total train mass realistically with passenger load', () => {
    const empty = createInitialPhysicsState(260, 'down', EMU_12_RAKE, 0);
    const loaded = createInitialPhysicsState(260, 'down', EMU_12_RAKE, 2000);
    expect(loaded.totalMassT).toBeGreaterThan(empty.totalMassT + 100);
  });

  it('accelerates deterministically and stays capped at 100 km/h', () => {
    const run = () => {
      let s = createInitialPhysicsState(260, 'down', EMU_12_RAKE, 1000);
      for (let i = 0; i < 60 * 120; i += 1) {
        s = stepTrainPhysics(s, {
          dt: FIXED_DT,
          powerNotch: 8,
          brakeTarget: 0,
          emergencyBrake: false,
          passengerCount: 1000,
          weather: 'clear',
          direction: 'down',
          rake: EMU_12_RAKE,
          section: STAGE1_SECTION,
        });
      }
      return s;
    };
    const a = run();
    const b = run();
    expect(a.frontPosM).toBeCloseTo(b.frontPosM, 6);
    expect(a.speedMps * 3.6).toBeLessThanOrEqual(100.5);
    expect(a.speedMps * 3.6).toBeGreaterThan(92);
  });

  it('takes measurably longer to stop on monsoon wet rails than clear dry rails', () => {
    const dry = runToStop('clear', 1200);
    const wet = runToStop('monsoon', 1200);
    expect(wet.stopDistM).toBeGreaterThan(dry.stopDistM * 1.15);
  });

  it('models pneumatic brake cylinder lag instead of instant deceleration', () => {
    let s = createInitialPhysicsState(500, 'down', EMU_12_RAKE, 800);
    s.speedMps = 18;
    s.brakePressure = 0;
    const afterOneTick = stepTrainPhysics(s, {
      dt: FIXED_DT,
      powerNotch: 0,
      brakeTarget: 1.0,
      emergencyBrake: false,
      passengerCount: 800,
      weather: 'clear',
      direction: 'down',
      rake: EMU_12_RAKE,
      section: STAGE1_SECTION,
    });
    expect(afterOneTick.brakePressure).toBeGreaterThan(0);
    expect(afterOneTick.brakePressure).toBeLessThan(0.15);
  });

  it('heavier passenger load lengthens stopping distance & induces rider sway under hard brake', () => {
    const light = runToStop('clear', 100);
    const heavy = runToStop('clear', 2800);
    expect(heavy.stopDistM).toBeGreaterThan(light.stopDistM);

    let s = createInitialPhysicsState(500, 'down', EMU_12_RAKE, 1000);
    s.speedMps = 20;
    s.brakePressure = 1;
    for (let i = 0; i < 40; i += 1) {
      s = stepTrainPhysics(s, {
        dt: FIXED_DT,
        powerNotch: 0,
        brakeTarget: 1,
        emergencyBrake: true,
        passengerCount: 1000,
        weather: 'clear',
        direction: 'down',
        rake: EMU_12_RAKE,
        section: STAGE1_SECTION,
      });
    }
    expect(Math.abs(s.riderSwayRad)).toBeGreaterThan(0.05);
  });

  it('triggers rail-joint bounce pulses at 13m intervals and rotates wheels', () => {
    let s = createInitialPhysicsState(400, 'down', EMU_12_RAKE, 500);
    s.speedMps = 15;
    let jointCount = 0;
    for (let i = 0; i < 60 * 3; i += 1) {
      s = stepTrainPhysics(s, {
        dt: FIXED_DT,
        powerNotch: 2,
        brakeTarget: 0,
        emergencyBrake: false,
        passengerCount: 500,
        weather: 'clear',
        direction: 'down',
        rake: EMU_12_RAKE,
        section: STAGE1_SECTION,
      });
      if (s.lastJointTriggered) jointCount += 1;
    }
    expect(jointCount).toBeGreaterThanOrEqual(2);
    expect(s.wheelAngleRad).toBeGreaterThan(40);
  });

  it('estimates larger stopping distance for monsoon than clear weather', () => {
    const clearEst = estimateStoppingDistanceM(22, 'clear', EMU_12_RAKE);
    const wetEst = estimateStoppingDistanceM(22, 'monsoon', EMU_12_RAKE);
    expect(wetEst).toBeGreaterThan(clearEst);
  });
});
