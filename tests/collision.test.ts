import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../src/core/constants';
import { GameSimulation } from '../src/core/simulation';
import { resolveRearEndImpact } from '../src/physics/collisionPhysics';

describe('Rear-end train collision physics', () => {
  it('conserves linear momentum during contact and matches severity tiers', () => {
    const m1 = 650_000;
    const m2 = 600_000;
    const v1 = 6.0; // ~21.6 km/h
    const v2 = 0.0;
    const res = resolveRearEndImpact({
      playerMassKg: m1,
      playerSpeedMps: v1,
      aiMassKg: m2,
      aiSpeedMps: v2,
    });

    const pBefore = m1 * v1 + m2 * v2;
    const pAfter = m1 * res.playerPostSpeedMps + m2 * res.aiPostSpeedMps;
    expect(pAfter).toBeCloseTo(pBefore, -3);
    expect(res.energyMj).toBeGreaterThan(2);
    expect(res.peakForceMn).toBeGreaterThan(1.0);
    expect(res.aiPostSpeedMps).toBeGreaterThan(1.5);
    expect(res.severity).toBe('moderate');
    expect(res.endsJourney).toBe(true);
  });

  it('absorbs low-speed bump as minor without ending journey', () => {
    const minor = resolveRearEndImpact({
      playerMassKg: 600_000,
      playerSpeedMps: 1.6, // 5.8 km/h
      aiMassKg: 600_000,
      aiSpeedMps: 0,
    });
    expect(minor.severity).toBe('minor');
    expect(minor.endsJourney).toBe(false);
    expect(minor.bufferCompressionM).toBeLessThanOrEqual(1.0);
  });

  it('classifies high-speed rear-end impact as severe with high energy', () => {
    const severe = resolveRearEndImpact({
      playerMassKg: 650_000,
      playerSpeedMps: 11.0, // 39.6 km/h
      aiMassKg: 600_000,
      aiSpeedMps: 0,
    });
    expect(severe.severity).toBe('severe');
    expect(severe.energyMj).toBeGreaterThan(15);
    expect(severe.endsJourney).toBe(true);
  });

  it('shoves AI train forward and triggers inquiry report after SPAD collision', () => {
    const sim = new GameSimulation({
      line: 'WR',
      branch: 'kasara',
      serviceType: 'slow',
      direction: 'down',
      weather: 'clear',
      timeOfDay: 'morning_peak',
      aiTrainEnabled: true,
      soundEnabled: false,
      showDebug: false,
    });
    sim.startRun();
    sim.setBrakeTarget(0);
    sim.setPowerNotch(6);

    // Place stopped AI train 10m past red signal S-01 so player crosses red and collides
    const sigPos = sim.signals[0].def.pos_m;
    sim.aiTrain.active = true;
    sim.aiTrain.rearPosM = sigPos + 12;
    sim.aiTrain.frontPosM = sigPos + 268.9;
    sim.aiTrain.speedMps = 0;
    sim.aiTrain.stoppedAtStationId = 'WR_MEL';
    sim.aiTrain.dwellTimerS = 60;

    // Approach right before S-01 at ~25 km/h
    sim.physics.frontPosM = sigPos - 1;
    sim.physics.rearPosM = sigPos - 257.9;
    sim.physics.speedMps = 7.0;

    // Step through SPAD crossing (must NOT end run immediately!)
    for (let i = 0; i < 15; i += 1) sim.step(FIXED_DT);
    expect(sim.spadSignals).toContain('S-01');
    expect(sim.phase).toBe('running');

    // Step until rear-end collision triggers and 4.2s watch window opens popup
    for (let i = 0; i < 60 * 8; i += 1) {
      sim.step(FIXED_DT);
      if (sim.phase === 'ended') break;
    }

    expect(sim.aiTrains.length).toBeGreaterThanOrEqual(2);
    expect(sim.activeCollision).not.toBeNull();
    expect(sim.activeCollision!.afterSpadSignalId).toBe('S-01');
    expect(sim.aiTrain.impactHoldS).toBeGreaterThan(0);
    expect(sim.phase).toBe('ended');
    expect(sim.endReason).toBe('collision');
    expect(sim.report?.collision?.energyMj).toBeGreaterThan(0.5);

    // Player can hide & reopen the Inquiry Report modal to inspect the scene
    sim.setReportHidden(true);
    expect(sim.reportHidden).toBe(true);
    sim.setReportHidden(false);
    expect(sim.reportHidden).toBe(false);
  });

  it('spawns AI fleet with closest train holding right at the next station', () => {
    const sim = new GameSimulation({
      line: 'WR',
      branch: 'kasara',
      serviceType: 'slow',
      direction: 'down',
      weather: 'clear',
      timeOfDay: 'morning_peak',
      aiTrainEnabled: true,
      soundEnabled: false,
      showDebug: false,
    });
    sim.startRun();
    expect(sim.aiTrains.length).toBe(6);
    expect(sim.aiTrains[0].stoppedAtStationId).toBe(sim.route.stations[1].id);
    expect(sim.aiTrains[1].stoppedAtStationId).toBe(sim.route.stations[2].id);
    expect(sim.aiTrains[2].stoppedAtStationId).toBe(sim.route.stations[3].id);
    expect(sim.aiTrains[0].dwellTimerS).toBeGreaterThanOrEqual(40);
    // Signals behind occupied next station show restrictive aspect immediately
    expect(sim.signals[0].aspect === 'single_yellow' || sim.signals[0].aspect === 'red' || sim.signals[0].aspect === 'double_yellow').toBe(true);
  });

  it('computes cab crush, multi-coach damage, fire, smoke, and evacuation on severe impact', () => {
    const res = resolveRearEndImpact({
      playerMassKg: 670_000,
      playerSpeedMps: 10.5,
      aiMassKg: 600_000,
      aiSpeedMps: 0,
    });
    expect(res.severity).toBe('severe');
    expect(res.crushDistanceM).toBeGreaterThan(1.0);
    expect(res.coachesDamaged).toBeGreaterThanOrEqual(3);
    expect(res.fireIntensity).toBeGreaterThan(0.5);
    expect(res.smokeIntensity).toBe(1.0);
    expect(res.debrisCount).toBeGreaterThanOrEqual(40);
  });
});
