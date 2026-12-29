import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadJson<T>(relPath: string): T {
  const fullPath = path.join(rootDir, relPath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8')) as T;
}

interface RawStation {
  id: string;
  code: string;
  display_name: { en: string; hi: string; mr: string };
  platform_side?: 'far' | 'both';
  verify?: boolean;
}

interface StationListFile {
  stations: RawStation[];
  features?: { kind: string; name: string; after_station_id: string }[];
}

interface RakeFile {
  coach_length_m: number;
  coach_gap_m: number;
  coaches: { index: number }[];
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

const files = [
  'data/lines/western.json',
  'data/lines/central.json',
  'data/stations/western_full.json',
  'data/stations/central_trunk.json',
  'data/stations/central_kasara.json',
  'data/stations/central_khopoli.json',
  'data/rakes/emu_12car.json',
];
for (const f of files) {
  countVerify(loadJson<unknown>(f));
}

const wr = loadJson<StationListFile>('data/stations/western_full.json');
const crTrunk = loadJson<StationListFile>('data/stations/central_trunk.json');
const crKasara = loadJson<StationListFile>('data/stations/central_kasara.json');
const crKhopoli = loadJson<StationListFile>('data/stations/central_khopoli.json');
const rake = loadJson<RakeFile>('data/rakes/emu_12car.json');

const expectedCounts: [string, StationListFile, number][] = [
  ['Western full', wr, 37],
  ['Central trunk', crTrunk, 26],
  ['Central Kasara branch', crKasara, 11],
  ['Central Khopoli branch', crKhopoli, 14],
];

const seenIds = new Set<string>();
for (const [label, list, exp] of expectedCounts) {
  if (list.stations.length !== exp) {
    errors.push(`${label}: expected ${exp} stations, found ${list.stations.length}`);
  }
  for (const st of list.stations) {
    if (seenIds.has(st.id)) errors.push(`Duplicate station id: ${st.id}`);
    seenIds.add(st.id);
    if (!st.display_name.en || !st.display_name.hi || !st.display_name.mr) {
      errors.push(`Station ${st.id} missing multilingual display_name`);
    }
  }
}

if (rake.coaches.length !== 12) {
  errors.push(`Expected 12 coaches in rake, found ${rake.coaches.length}`);
}

const rakeLength = rake.coaches.length * rake.coach_length_m + (rake.coaches.length - 1) * rake.coach_gap_m;

if (errors.length > 0) {
  console.error('Data validation FAILED:');
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}

console.log(
  `Data validation PASSED: ${seenIds.size} unique stations (WR:${wr.stations.length}, CR trunk:${crTrunk.stations.length}, ` +
    `Kasara:${crKasara.stations.length}, Khopoli:${crKhopoli.stations.length}), ` +
    `12-car rake (${rakeLength.toFixed(1)}m), ${unverifiedCount} entries flagged verify:true.`
);
