import westernFullRaw from '../../data/stations/western_full.json';
import centralTrunkRaw from '../../data/stations/central_trunk.json';
import centralKasaraRaw from '../../data/stations/central_kasara.json';
import centralKhopoliRaw from '../../data/stations/central_khopoli.json';
import type {
  BranchId,
  Direction,
  LineId,
  RouteBridge,
  RouteCrossing,
  RouteTunnel,
  SectionData,
  ServiceDefinition,
  ServiceStop,
  ServiceType,
  SignalDefinition,
  StationData,
} from './types';

interface RawStation {
  id: string;
  code: string;
  display_name: { en: string; hi: string; mr: string };
  km: number | null;
  fast_halt: boolean;
  platform_side: 'far' | 'both';
  hero_art: string | null;
  is_terminus: boolean;
  interchange?: string[];
  scenery_zone: string;
  base_crowd: number;
  verify: boolean;
}

interface RawFeature {
  kind: 'bridge' | 'tunnel' | 'crossing';
  name: string;
  after_station_id: string;
  fast_only?: boolean;
  gameplay_length_m: number;
  verify: boolean;
}

export interface ActiveRoute {
  line: LineId;
  branch: BranchId;
  serviceType: ServiceType;
  direction: Direction;
  stations: StationData[];
  stationMap: Map<string, StationData>;
  section: SectionData;
  service: ServiceDefinition;
  fastHaltIds: Set<string>;
}

export function getAllNetworkStationCounts(): { western: number; centralKasara: number; centralKhopoli: number; totalUnique: number } {
  const wr = westernFullRaw.stations.length;
  const crTrunk = centralTrunkRaw.stations.length;
  const kasara = centralKasaraRaw.stations.length;
  const khopoli = centralKhopoliRaw.stations.length;
  return {
    western: wr,
    centralKasara: crTrunk + kasara,
    centralKhopoli: crTrunk + khopoli,
    totalUnique: wr + crTrunk + kasara + khopoli,
  };
}

/**
 * Dynamically compiles a full playable Stage 2 route directly from JSON files.
 * Zero hard-coded station lists or route arrays in simulation logic!
 */
export function buildActiveRoute(params: {
  line: LineId;
  branch: BranchId;
  serviceType: ServiceType;
  direction: Direction;
}): ActiveRoute {
  const { line, branch, serviceType, direction } = params;

  const rawStations: RawStation[] = line === 'WR'
    ? (westernFullRaw.stations as RawStation[])
    : [
        ...(centralTrunkRaw.stations as RawStation[]),
        ...((branch === 'kasara' ? centralKasaraRaw.stations : centralKhopoliRaw.stations) as RawStation[]),
      ];

  const rawFeatures: RawFeature[] = line === 'WR'
    ? (westernFullRaw.features as RawFeature[])
    : (centralTrunkRaw.features as RawFeature[]);

  // Assign calibrated gameplay distances (verify:true placeholder spacing)
  const spacingByZone = (zone: string): number => {
    if (zone === 'farms' || zone === 'hills') return 1450;
    if (zone === 'salt_pans' || zone === 'mangroves') return 1280;
    return 1080;
  };

  let cursorM = 135;
  const stations: StationData[] = [];
  const bridges: RouteBridge[] = [];
  const tunnels: RouteTunnel[] = [];
  const crossings: RouteCrossing[] = [];
  const fastHaltIds = new Set<string>();

  for (let i = 0; i < rawStations.length; i += 1) {
    const r = rawStations[i];
    if (i > 0) {
      let gap = spacingByZone(r.scenery_zone);
      // Add extra span when a bridge or tunnel lies between previous and current station
      const prevId = rawStations[i - 1].id;
      const featAfterPrev = rawFeatures.filter((f) => f.after_station_id === prevId);
      for (const f of featAfterPrev) {
        if (f.fast_only && serviceType !== 'fast') continue;
        gap = Math.max(gap, f.gameplay_length_m + 680);
      }
      cursorM += gap;
    }

    const isLarge = r.platform_side === 'both' || r.hero_art !== null;
    const platLen = isLarge ? 286 : 268;
    const st: StationData = {
      id: r.id,
      code: r.code,
      display_name: r.display_name,
      km: r.km,
      gameplay_center_m: cursorM,
      hero_art: r.hero_art,
      is_terminus: r.is_terminus,
      platforms: [
        {
          number: null,
          tracks: direction === 'down' ? `down_${serviceType}` : `up_${serviceType}`,
          side: r.platform_side,
          length_m: null,
          gameplay_length_m: platLen,
          roof_coverage: isLarge ? 0.92 : 0.72,
        },
      ],
      footbridges: isLarge
        ? [
            { offset_m: null, gameplay_offset_m: -68, escalator: r.hero_art !== null },
            { offset_m: null, gameplay_offset_m: 12, escalator: r.hero_art !== null },
            { offset_m: null, gameplay_offset_m: 78, escalator: false },
          ]
        : [
            { offset_m: null, gameplay_offset_m: -32, escalator: false },
            { offset_m: null, gameplay_offset_m: 58, escalator: false },
          ],
      interchange: r.interchange ?? [],
      scenery_zone: r.scenery_zone,
      base_crowd: r.base_crowd,
      verify: r.verify,
    };

    stations.push(st);
    if (r.fast_halt) fastHaltIds.add(r.id);

    // Place section features (bridges, Parsik Tunnel on CR fast, Diva crossing) right after station!
    const feats = rawFeatures.filter((f) => f.after_station_id === r.id);
    for (const f of feats) {
      if (f.fast_only && serviceType !== 'fast') continue;
      const startM = cursorM + 260;
      const endM = startM + f.gameplay_length_m;
      if (f.kind === 'bridge') {
        bridges.push({ name: f.name, startM, endM });
      } else if (f.kind === 'tunnel') {
        tunnels.push({ name: f.name, startM, endM });
      } else if (f.kind === 'crossing') {
        crossings.push({ name: f.name, posM: startM + f.gameplay_length_m * 0.5, widthM: f.gameplay_length_m });
      }
    }
  }

  const lastSt = stations[stations.length - 1];
  const worldLengthM = lastSt.gameplay_center_m + 520;
  const stationMap = new Map(stations.map((s) => [s.id, s]));

  // Build speed limits, gradients, curves, scenery zones, overbridges & 4-aspect automatic block signals
  const speedLimits = stations.flatMap((st, idx) => {
    const segs = [];
    const platHalf = st.platforms[0].gameplay_length_m / 2 + 12;
    if (idx === 0) {
      segs.push({ from_m: 0, to_m: st.gameplay_center_m + platHalf, limit_kmh: 35, verify: true });
    } else {
      const prev = stations[idx - 1];
      const fastCap = serviceType === 'fast' ? 95 : 85;
      segs.push({
        from_m: prev.gameplay_center_m + prev.platforms[0].gameplay_length_m / 2 + 12,
        to_m: st.gameplay_center_m - platHalf,
        limit_kmh: fastCap,
        verify: true,
      });
      segs.push({
        from_m: st.gameplay_center_m - platHalf,
        to_m: st.gameplay_center_m + platHalf,
        limit_kmh: serviceType === 'fast' && !fastHaltIds.has(st.id) ? 90 : 65,
        verify: true,
      });
    }
    return segs;
  });
  speedLimits.push({ from_m: lastSt.gameplay_center_m + 150, to_m: worldLengthM, limit_kmh: 50, verify: true });

  const gradients = stations.slice(0, -1).map((st, idx) => ({
    from_m: st.gameplay_center_m,
    to_m: stations[idx + 1].gameplay_center_m,
    grade_pct: st.scenery_zone === 'hills'
      ? (idx % 2 === 0 ? 0.85 : -0.6)
      : idx % 3 === 1 ? 0.35 : idx % 3 === 2 ? -0.3 : 0.0,
    verify: true,
  }));

  const curves = stations
    .filter((_, idx) => idx % 3 === 1 && idx < stations.length - 1)
    .map((st) => ({
      from_m: st.gameplay_center_m + 220,
      to_m: st.gameplay_center_m + 460,
      resistance_n_per_t: 8.5,
      verify: true,
    }));

  const sceneryZones = stations.map((st, idx) => ({
    from_m: idx === 0 ? 0 : (stations[idx - 1].gameplay_center_m + st.gameplay_center_m) / 2,
    to_m: idx === stations.length - 1 ? worldLengthM : (st.gameplay_center_m + stations[idx + 1].gameplay_center_m) / 2,
    zone: st.scenery_zone,
  }));

  const overbridges = stations
    .slice(0, -1)
    .filter((_, idx) => idx % 2 === 0)
    .map((st, idx) => ({
      pos_m: st.gameplay_center_m + 480 + (idx % 2) * 80,
      width_m: 18,
      style: 'road_bridge',
      verify: true,
    }));

  const signals: SignalDefinition[] = [];
  const signalsUp: SignalDefinition[] = [];
  let sigIdx = 1;
  for (let i = 0; i < stations.length; i += 1) {
    const st = stations[i];
    const platHalf = st.platforms[0].gameplay_length_m / 2;
    signals.push({
      id: `S-${String(sigIdx).padStart(2, '0')}`,
      pos_m: Math.round(st.gameplay_center_m + platHalf + 24),
      direction: 'down',
      kind: 'starter',
      verify: true,
    });
    if (i < stations.length - 1) {
      const next = stations[i + 1];
      signals.push({
        id: `S-${String(sigIdx + 1).padStart(2, '0')}`,
        pos_m: Math.round((st.gameplay_center_m + next.gameplay_center_m) / 2 + 40),
        direction: 'down',
        kind: 'auto',
        verify: true,
      });
    }
    sigIdx += 2;
  }

  let uIdx = 1;
  for (let i = stations.length - 1; i >= 0; i -= 1) {
    const st = stations[i];
    const platHalf = st.platforms[0].gameplay_length_m / 2;
    if (i > 0) {
      signalsUp.push({
        id: `U-${String(uIdx).padStart(2, '0')}`,
        pos_m: Math.round(st.gameplay_center_m - platHalf - 24),
        direction: 'up',
        kind: 'starter',
        verify: true,
      });
      const prev = stations[i - 1];
      signalsUp.push({
        id: `U-${String(uIdx + 1).padStart(2, '0')}`,
        pos_m: Math.round((st.gameplay_center_m + prev.gameplay_center_m) / 2 - 40),
        direction: 'up',
        kind: 'auto',
        verify: true,
      });
      uIdx += 2;
    }
  }

  const section: SectionData = {
    line_id: line,
    section_id: `${line}_${branch}_${serviceType.toUpperCase()}`,
    world_length_m: worldLengthM,
    buffer_stop_down_m: 0,
    default_speed_limit_kmh: serviceType === 'fast' ? 100 : 90,
    verify: true,
    speed_limits: speedLimits,
    gradients,
    curves,
    scenery_zones: sceneryZones,
    overbridges,
    bridges,
    tunnels,
    crossings,
    signals,
    signals_up: signalsUp,
  };

  // Build ordered stop list for Slow or Fast service
  const orderedStations = direction === 'down' ? stations : [...stations].reverse();
  const stopStations = serviceType === 'slow'
    ? orderedStations
    : orderedStations.filter((s, idx) => idx === 0 || idx === orderedStations.length - 1 || fastHaltIds.has(s.id));

  let tCursor = 0;
  const stops: ServiceStop[] = stopStations.map((st, idx) => {
    if (idx > 0) {
      const prev = stopStations[idx - 1];
      const distM = Math.abs(st.gameplay_center_m - prev.gameplay_center_m);
      const avgSpeedMps = serviceType === 'fast' ? 17.5 : 13.0;
      tCursor += Math.round(distM / avgSpeedMps) + 22;
    }
    const arr = tCursor;
    const dwell = st.is_terminus ? 12 : 16;
    const dep = idx === 0 ? 12 : arr + dwell;
    tCursor = dep;
    return {
      station_id: st.id,
      target_arr_s: arr,
      target_dep_s: dep,
      min_dwell_s: 12,
    };
  });

  const origin = orderedStations[0];
  const dest = orderedStations[orderedStations.length - 1];
  const dirSign = direction === 'down' ? 1 : -1;
  const aiFront = origin.gameplay_center_m + dirSign * 1420;

  const service: ServiceDefinition = {
    id: `${line}_${branch}_${serviceType}_${direction}`,
    code: dest.code,
    display_name: `${origin.display_name.en} – ${dest.display_name.en} ${serviceType === 'fast' ? 'Fast' : 'Slow'}`,
    direction,
    service_type: serviceType,
    rake_id: 'WR_EMU_12_BOMBARDIER',
    destination_label: `${dest.code.slice(0, 4)} ${serviceType === 'fast' ? 'F' : 'S'}`,
    stops,
    ai_train_ahead: {
      enabled: true,
      initial_front_m: Math.max(400, Math.min(worldLengthM - 400, aiFront)),
      cruise_speed_kmh: serviceType === 'fast' ? 68 : 54,
      stops: stopStations.slice(2, 6).map((s) => ({ station_id: s.id, dwell_s: 18 })),
    },
    verify: true,
  };

  return {
    line,
    branch,
    serviceType,
    direction,
    stations,
    stationMap,
    section,
    service,
    fastHaltIds,
  };
}
