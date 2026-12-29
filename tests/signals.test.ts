import { describe, expect, it } from 'vitest';
import { EMU_12_RAKE, STAGE1_SECTION } from '../src/core/data';
import {
  createAiTrainState,
  createSignalStates,
  detectSpad,
  evaluateAtp,
  updateSignalAspects,
} from '../src/signalling/signals';

describe('Four-aspect signalling and ATP', () => {
  it('propagates Red -> Single Yellow -> Double Yellow -> Green behind an occupying train', () => {
    const signals = createSignalStates(STAGE1_SECTION, 'down');
    const ai = createAiTrainState(
      { enabled: true, initial_front_m: 2050, cruise_speed_kmh: 50, stops: [] },
      'down',
      EMU_12_RAKE
    );
    // AI occupies roughly [1793m, 2050m], crossing S-04 (1860m)
    updateSignalAspects(signals, ai, 'down', STAGE1_SECTION);

    const byId = new Map(signals.map((s) => [s.def.id, s.aspect]));
    expect(byId.get('S-03')).toBe('red'); // block [1375, 1860] occupied
    expect(byId.get('S-02')).toBe('single_yellow'); // next block [780, 1375] clear, following occupied
    expect(byId.get('S-01')).toBe('double_yellow'); // 3rd block ahead occupied
  });

  it('shows all green when no train occupies the line ahead', () => {
    const signals = createSignalStates(STAGE1_SECTION, 'down');
    const ai = createAiTrainState({ enabled: false, initial_front_m: 99999, cruise_speed_kmh: 0, stops: [] }, 'down', EMU_12_RAKE);
    updateSignalAspects(signals, ai, 'down', STAGE1_SECTION);
    for (const s of signals) {
      expect(s.aspect).toBe('green');
    }
  });

  it('detects SPAD strictly when front cab crosses a red signal', () => {
    const signals = createSignalStates(STAGE1_SECTION, 'down');
    signals[0].aspect = 'red'; // S-01 at 275 m
    expect(detectSpad(signals, 260, 274.5, 'down')).toBeNull();
    const spad = detectSpad(signals, 274.5, 276.2, 'down');
    expect(spad?.def.id).toBe('S-01');
  });

  it('triggers ATP warning & protection braking on overspeed or approaching red too fast', () => {
    const signals = createSignalStates(STAGE1_SECTION, 'down');
    signals[1].aspect = 'red'; // S-02 at 780 m
    const atpRed = evaluateAtp(710, 22, signals, STAGE1_SECTION, EMU_12_RAKE, 'down', 'clear');
    expect(atpRed.activeWarning).toBe(true);
    expect(atpRed.autoBraking).toBe(true);

    const atpOver = evaluateAtp(100, 16, signals, STAGE1_SECTION, EMU_12_RAKE, 'down', 'clear'); // 57.6 km/h in 30 km/h zone
    expect(atpOver.activeWarning).toBe(true);
    expect(atpOver.autoBraking).toBe(true);
  });
});
