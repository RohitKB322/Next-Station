import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../src/core/constants';
import { EMU_12_RAKE, getStopMarkPosM, STAGE1_STATIONS } from '../src/core/data';
import { buildJourneyReport, evaluateStationStop, getStarRating } from '../src/core/scoring';
import { GameSimulation } from '../src/core/simulation';

describe('Scoring engine (spec §13)', () => {
  const marineLines = STAGE1_STATIONS[1];

  it('awards +2 for stop within 1m and +1 for on-time arrival', () => {
    const mark = getStopMarkPosM(marineLines, EMU_12_RAKE, 'down');
    const res = evaluateStationStop(marineLines, EMU_12_RAKE, 'down', mark + 0.6, mark - 256.9, 100, 96, 30, 45);
    expect(res.stoppingPoints).toBe(2);
    expect(res.onTimePoints).toBe(1);
    expect(res.coachesOutside).toBe(0);
  });

  it('applies -2 for stop 1m..5m off mark and only largest penalty when coaches hang off', () => {
    const mark = getStopMarkPosM(marineLines, EMU_12_RAKE, 'down');
    const offRes = evaluateStationStop(marineLines, EMU_12_RAKE, 'down', mark + 3.2, mark - 254.3, 96, 96, 20, 20);
    expect(offRes.stoppingPoints).toBe(-2);

    const partialRes = evaluateStationStop(marineLines, EMU_12_RAKE, 'down', mark + 38, mark - 219.5, 96, 96, 15, 10);
    expect(partialRes.coachesOutside).toBeGreaterThan(0);
    expect(partialRes.stoppingPoints).toBe(-10);

    const missRes = evaluateStationStop(marineLines, EMU_12_RAKE, 'down', mark + 320, mark + 62.5, 96, 96, 0, 0);
    expect(missRes.missedWhole).toBe(true);
    expect(missRes.stoppingPoints).toBe(-15);
  });

  it('forces rating to 0 when ended by SPAD and maps star tiers accurately', () => {
    const spadReport = buildJourneyReport({
      endReason: 'spad',
      endMessage: 'Passed red signal',
      serviceName: 'CCG-MMCT Slow',
      direction: 'down',
      weather: 'clear',
      timeOfDay: 'morning_peak',
      totalTimeS: 60,
      distanceTravelledM: 400,
      passengersCarried: 1000,
      maxSpeedKmh: 48,
      stationResults: [],
      penalties: [],
      spadSignalId: 'S-01',
    });
    expect(spadReport.score).toBe(0);
    expect(spadReport.stars).toBe(1);
    expect(getStarRating(92)).toBe(5);
    expect(getStarRating(78)).toBe(4);
    expect(getStarRating(64)).toBe(3);
    expect(getStarRating(44)).toBe(2);
    expect(getStarRating(30)).toBe(1);
  });
});

describe('Full Stage 1 simulation loop', () => {
  it('terminates immediately with score 0 when passing a red signal', () => {
    const sim = new GameSimulation({
      direction: 'down',
      weather: 'clear',
      timeOfDay: 'morning_peak',
      aiTrainEnabled: true,
      soundEnabled: false,
      showDebug: false,
    });
    sim.startRun();
    // Force S-01 red and position train immediately before crossing it
    sim.signals[0].aspect = 'red';
    sim.config.aiTrainEnabled = false; // keep manual red aspect for deterministic test
    sim.physics.frontPosM = sim.signals[0].def.pos_m - 0.5;
    sim.physics.speedMps = 8;
    sim.setBrakeTarget(0);
    sim.setPowerNotch(4);

    // Manually inject SPAD crossing by stepping physics directly with S-01 locked red
    const sigPos = sim.signals[0].def.pos_m;
    sim.aiTrain.active = true;
    sim.aiTrain.rearPosM = sigPos + 10;
    sim.aiTrain.frontPosM = sigPos + 260;

    for (let i = 0; i < 60; i += 1) {
      sim.step(FIXED_DT);
      if (sim.phase === 'ended') break;
    }

    expect(sim.phase).toBe('ended');
    expect(sim.endReason).toBe('spad');
    expect(sim.report?.score).toBe(0);
  });

  it('completes a station stop cycle (alight -> board -> guard double bell -> ack B)', () => {
    const sim = new GameSimulation({
      direction: 'down',
      weather: 'clear',
      timeOfDay: 'morning_peak',
      aiTrainEnabled: false,
      soundEnabled: false,
      showDebug: false,
    });
    sim.startRun();

    // Depart origin briefly so hasDepartedOrigin becomes true
    sim.setBrakeTarget(0);
    sim.setPowerNotch(6);
    for (let i = 0; i < 60 * 4; i += 1) sim.step(FIXED_DT);

    // Place train cleanly stopped at Marine Lines stop mark
    const mel = STAGE1_STATIONS[1];
    sim.physics.frontPosM = getStopMarkPosM(mel, EMU_12_RAKE, 'down');
    sim.physics.speedMps = 0;
    sim.setPowerNotch(0);
    sim.setBrakeTarget(0.8);

    // Step through alighting -> boarding -> guard double bell
    for (let i = 0; i < 60 * 14; i += 1) {
      sim.step(FIXED_DT);
      if (sim.stopCyclePhase === 'awaiting_bell_ack') break;
    }
    expect(sim.stopCyclePhase).toBe('awaiting_bell_ack');
    expect(sim.stationResults.length).toBe(1);
    expect(sim.stationResults[0].stationId).toBe('WR_MEL');

    // Acknowledge guard double bell with B
    sim.acknowledgeBell();
    expect(sim.stopCyclePhase).toBe('ready_to_depart');
  });
});
