import { describe, expect, it } from 'vitest';
import { buildActiveRoute, getAllNetworkStationCounts } from '../src/core/routes';

describe('Stage 2 full Mumbai network data & routing', () => {
  it('loads all 88 unique stations across Western, Central trunk, Kasara, and Khopoli', () => {
    const counts = getAllNetworkStationCounts();
    expect(counts.western).toBe(37);
    expect(counts.centralKasara).toBe(37);
    expect(counts.centralKhopoli).toBe(40);
    expect(counts.totalUnique).toBe(88);
  });

  it('builds Western Slow (37 stops) and Western Fast (skips inner slows, stops everywhere north of Virar)', () => {
    const slow = buildActiveRoute({ line: 'WR', branch: 'kasara', serviceType: 'slow', direction: 'down' });
    const fast = buildActiveRoute({ line: 'WR', branch: 'kasara', serviceType: 'fast', direction: 'down' });
    expect(slow.service.stops.length).toBe(37);
    expect(fast.service.stops.length).toBeLessThan(slow.service.stops.length);

    const fastIds = new Set(fast.service.stops.map((s) => s.station_id));
    expect(fastIds.has('WR_CCG')).toBe(true);
    expect(fastIds.has('WR_DDR')).toBe(true);
    expect(fastIds.has('WR_BA')).toBe(true);
    expect(fastIds.has('WR_VR')).toBe(true);
    // Inner slow station skipped by fast
    expect(fastIds.has('WR_MEL')).toBe(false);
    // North of Virar, fast stops at all stations
    expect(fastIds.has('WR_VTN')).toBe(true);
    expect(fastIds.has('WR_PLG')).toBe(true);
    expect(fastIds.has('WR_DRD')).toBe(true);
    // Creek bridges present
    expect((fast.section.bridges?.length ?? 0)).toBe(3);
  });

  it('builds Central Fast with Parsik Tunnel, Thane Creek bridge, and Diva level crossing', () => {
    const crFastKasara = buildActiveRoute({ line: 'CR', branch: 'kasara', serviceType: 'fast', direction: 'down' });
    const crSlowKhopoli = buildActiveRoute({ line: 'CR', branch: 'khopoli', serviceType: 'slow', direction: 'up' });

    expect(crFastKasara.stations.length).toBe(37);
    expect(crSlowKhopoli.stations.length).toBe(40);
    expect(crFastKasara.section.tunnels?.some((t) => t.name.includes('Parsik'))).toBe(true);
    expect(crSlowKhopoli.section.tunnels?.length ?? 0).toBe(0);
    expect(crFastKasara.section.bridges?.some((b) => b.name.includes('Thane'))).toBe(true);
    expect(crFastKasara.section.crossings?.some((c) => c.name.includes('Diva'))).toBe(true);
  });

  it('marks major/interchange stations with dual-side platforms', () => {
    const wr = buildActiveRoute({ line: 'WR', branch: 'kasara', serviceType: 'slow', direction: 'down' });
    const dadar = wr.stationMap.get('WR_DDR');
    const bandra = wr.stationMap.get('WR_BA');
    const andheri = wr.stationMap.get('WR_ADH');
    expect(dadar?.platforms[0].side).toBe('both');
    expect(bandra?.platforms[0].side).toBe('both');
    expect(andheri?.platforms[0].side).toBe('both');
  });
});
