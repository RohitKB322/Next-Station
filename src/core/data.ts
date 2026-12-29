import westernLineRaw from '../../data/lines/western.json';
import westernStationsRaw from '../../data/stations/western_stage1.json';
import westernSectionRaw from '../../data/sections/western_stage1.json';
import emu12RakeRaw from '../../data/rakes/emu_12car.json';
import servicesRaw from '../../data/services/wr_stage1_slow.json';
import type {
  Direction,
  RakeData,
  SectionData,
  ServiceDefinition,
  StationData,
} from './types';

export const WESTERN_LINE = westernLineRaw;
export const STAGE1_STATIONS: StationData[] = westernStationsRaw.stations as StationData[];
export const STAGE1_SECTION: SectionData = westernSectionRaw as SectionData;
export const EMU_12_RAKE: RakeData = emu12RakeRaw as RakeData;
export const STAGE1_SERVICES: ServiceDefinition[] = servicesRaw.services as ServiceDefinition[];

export const STATION_MAP: Map<string, StationData> = new Map(
  STAGE1_STATIONS.map((s) => [s.id, s])
);

export function getServiceByDirection(direction: Direction): ServiceDefinition {
  const svc = STAGE1_SERVICES.find((s) => s.direction === direction);
  return svc ?? STAGE1_SERVICES[0];
}

export function getRakeTotalLengthM(rake: RakeData): number {
  const count = rake.coaches.length;
  return count * rake.coach_length_m + Math.max(0, count - 1) * rake.coach_gap_m;
}

export function getRakeTareMassT(rake: RakeData): number {
  return rake.coaches.reduce((sum, c) => sum + c.tare_t, 0);
}

export function getSpeedLimitKmh(section: SectionData, posM: number): number {
  for (const seg of section.speed_limits) {
    if (posM >= seg.from_m && posM < seg.to_m) {
      return seg.limit_kmh;
    }
  }
  return section.default_speed_limit_kmh;
}

export function getGradientPct(section: SectionData, posM: number, direction: Direction): number {
  const sign = direction === 'down' ? 1 : -1;
  for (const seg of section.gradients) {
    if (posM >= seg.from_m && posM < seg.to_m) {
      return seg.grade_pct * sign;
    }
  }
  return 0;
}

export function getCurveResistanceNPerT(section: SectionData, posM: number): number {
  for (const seg of section.curves) {
    if (posM >= seg.from_m && posM < seg.to_m) {
      return seg.resistance_n_per_t;
    }
  }
  return 0;
}

export function getSceneryZone(section: SectionData, posM: number): string {
  for (const seg of section.scenery_zones) {
    if (posM >= seg.from_m && posM < seg.to_m) {
      return seg.zone;
    }
  }
  return 'marine_drive';
}

export function getPlatformBounds(station: StationData): { startM: number; endM: number; lengthM: number } {
  const lengthM = station.platforms[0]?.gameplay_length_m ?? 268;
  return {
    startM: station.gameplay_center_m - lengthM / 2,
    endM: station.gameplay_center_m + lengthM / 2,
    lengthM,
  };
}

/**
 * Stop mark (leading cab front) position for stopping a 12-car rake centered cleanly on platform.
 */
export function getStopMarkPosM(station: StationData, rake: RakeData, direction: Direction): number {
  const rakeLen = getRakeTotalLengthM(rake);
  if (direction === 'down') {
    return station.gameplay_center_m + rakeLen / 2;
  }
  return station.gameplay_center_m - rakeLen / 2;
}
