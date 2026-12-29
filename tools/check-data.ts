import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadJson<T>(relPath: string): T {
  const fullPath = path.join(rootDir, relPath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8')) as T;
}

interface StationData {
  id: string;
  code: string;
  display_name: { en: string; hi: string; mr: string };
  gameplay_center_m: number;
  platforms: { gameplay_length_m: number }[];
  verify?: boolean;
}

interface StationsFile {
  stations: StationData[];
}

interface SectionFile {
  world_length_m: number;
  speed_limits: { from_m: number; to_m: number; limit_kmh: number; verify?: boolean }[];
  signals: { id: string; pos_m: number; direction: string; verify?: boolean }[];
  signals_up: { id: string; pos_m: number; direction: string; verify?: boolean }[];
}

interface RakeFile {
  coach_length_m: number;
  coach_gap_m: number;
  coaches: { index: number; role: string; tare_t: number; capacity: number; has_pantograph: boolean }[];
}

interface ServicesFile {
  services: {
    id: string;
    direction: 'down' | 'up';
    stops: { station_id: string; target_arr_s: number; target_dep_s: number }[];
  }[];
}

const errors: string[] = [];
let unverifiedCount = 0;

function countVerify(obj: unknown): void {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (const item of obj) countVerify(item);
    return;
  }
  const rec = obj as Record<string, unknown>;
  if (rec.verify === true) unverifiedCount += 1;
  for (const val of Object.values(rec)) countVerify(val);
}

const line = loadJson<Record<string, unknown>>('data/lines/western.json');
const stationsFile = loadJson<StationsFile>('data/stations/western_stage1.json');
const sectionFile = loadJson<SectionFile>('data/sections/western_stage1.json');
const rakeFile = loadJson<RakeFile>('data/rakes/emu_12car.json');
const servicesFile = loadJson<ServicesFile>('data/services/wr_stage1_slow.json');

countVerify(line);
countVerify(stationsFile);
countVerify(sectionFile);
countVerify(rakeFile);
countVerify(servicesFile);

const stationIds = new Set<string>();
let prevCenter = -Infinity;
for (const st of stationsFile.stations) {
  if (stationIds.has(st.id)) errors.push(`Duplicate station id: ${st.id}`);
  stationIds.add(st.id);
  if (!st.display_name.en || !st.display_name.hi || !st.display_name.mr) {
    errors.push(`Station ${st.id} missing multilingual display_name`);
  }
  if (st.gameplay_center_m <= prevCenter) {
    errors.push(`Station ${st.id} gameplay_center_m not strictly increasing`);
  }
  prevCenter = st.gameplay_center_m;
  if (st.platforms.length === 0 || st.platforms[0].gameplay_length_m < 250) {
    errors.push(`Station ${st.id} platform shorter than 12-car rake`);
  }
}

if (rakeFile.coaches.length !== 12) {
  errors.push(`Expected 12 coaches in rake, found ${rakeFile.coaches.length}`);
}

const rakeLength = rakeFile.coaches.length * rakeFile.coach_length_m + (rakeFile.coaches.length - 1) * rakeFile.coach_gap_m;
if (rakeLength > stationsFile.stations[0].platforms[0].gameplay_length_m) {
  errors.push(`Rake length (${rakeLength.toFixed(1)}m) exceeds Churchgate platform length`);
}

let prevSig = -Infinity;
for (const sig of sectionFile.signals) {
  if (sig.pos_m <= prevSig) errors.push(`Down signal ${sig.id} out of order`);
  if (sig.pos_m <= 0 || sig.pos_m >= sectionFile.world_length_m) errors.push(`Down signal ${sig.id} out of bounds`);
  prevSig = sig.pos_m;
}

let prevUpSig = Infinity;
for (const sig of sectionFile.signals_up) {
  if (sig.pos_m >= prevUpSig) errors.push(`Up signal ${sig.id} out of descending order`);
  if (sig.pos_m <= 0 || sig.pos_m >= sectionFile.world_length_m) errors.push(`Up signal ${sig.id} out of bounds`);
  prevUpSig = sig.pos_m;
}

for (const svc of servicesFile.services) {
  for (const stop of svc.stops) {
    if (!stationIds.has(stop.station_id)) {
      errors.push(`Service ${svc.id} references unknown station ${stop.station_id}`);
    }
    if (stop.target_dep_s < stop.target_arr_s) {
      errors.push(`Service ${svc.id} stop ${stop.station_id} departure precedes arrival`);
    }
  }
}

if (errors.length > 0) {
  console.error('Data validation FAILED:');
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}

console.log(
  `Data validation PASSED: ${stationsFile.stations.length} stations, ${rakeFile.coaches.length} coaches (${rakeLength.toFixed(1)}m), ` +
    `${sectionFile.signals.length} down signals, ${sectionFile.signals_up.length} up signals, ` +
    `${servicesFile.services.length} services (${unverifiedCount} entries flagged verify:true).`
);
