export type LineId = 'WR' | 'CR';
export type BranchId = 'kasara' | 'khopoli';
export type ServiceType = 'slow' | 'fast';
export type Direction = 'down' | 'up';
export type WeatherMode = 'clear' | 'monsoon' | 'fog';
export type TimeOfDay = 'morning_peak' | 'afternoon' | 'evening_peak' | 'late_night';
export type GamePhase = 'menu' | 'running' | 'paused' | 'ended';
export type EndReason = 'completed' | 'spad' | 'collision' | 'buffer_hit';

export type SignalAspect = 'green' | 'double_yellow' | 'single_yellow' | 'red';

export type StopCyclePhase =
  | 'approaching'
  | 'alighting'
  | 'boarding'
  | 'awaiting_bell_ack'
  | 'ready_to_depart'
  | 'departing';

export interface MultiLangName {
  en: string;
  hi: string;
  mr: string;
}

export interface PlatformData {
  number: number | null;
  tracks: string;
  side: 'near' | 'far' | 'both';
  length_m: number | null;
  gameplay_length_m: number;
  roof_coverage: number;
}

export interface FootbridgeData {
  offset_m: number | null;
  gameplay_offset_m: number;
  escalator: boolean;
}

export interface StationData {
  id: string;
  code: string;
  display_name: MultiLangName;
  km: number | null;
  gameplay_center_m: number;
  hero_art: string | null;
  is_terminus: boolean;
  platforms: PlatformData[];
  footbridges: FootbridgeData[];
  interchange: string[];
  scenery_zone: string;
  base_crowd: number;
  verify: boolean;
}

export interface SpeedLimitSegment {
  from_m: number;
  to_m: number;
  limit_kmh: number;
  verify?: boolean;
}

export interface GradientSegment {
  from_m: number;
  to_m: number;
  grade_pct: number;
  verify?: boolean;
}

export interface CurveSegment {
  from_m: number;
  to_m: number;
  resistance_n_per_t: number;
  verify?: boolean;
}

export interface SceneryZoneSegment {
  from_m: number;
  to_m: number;
  zone: string;
}

export interface OverbridgeData {
  pos_m: number;
  width_m: number;
  style: string;
  verify?: boolean;
}

export interface SignalDefinition {
  id: string;
  pos_m: number;
  direction: Direction;
  kind: 'starter' | 'auto' | 'home';
  verify?: boolean;
}

export interface RouteBridge {
  name: string;
  startM: number;
  endM: number;
}

export interface RouteTunnel {
  name: string;
  startM: number;
  endM: number;
}

export interface RouteCrossing {
  name: string;
  posM: number;
  widthM: number;
}

export interface SectionData {
  line_id: string;
  section_id: string;
  world_length_m: number;
  buffer_stop_down_m: number;
  default_speed_limit_kmh: number;
  verify?: boolean;
  speed_limits: SpeedLimitSegment[];
  gradients: GradientSegment[];
  curves: CurveSegment[];
  scenery_zones: SceneryZoneSegment[];
  overbridges: OverbridgeData[];
  bridges?: RouteBridge[];
  tunnels?: RouteTunnel[];
  crossings?: RouteCrossing[];
  signals: SignalDefinition[];
  signals_up: SignalDefinition[];
}

export interface CoachDefinition {
  index: number;
  role: string;
  class: 'LADIES' | 'GEN' | 'FIRST' | 'LUGGAGE';
  label: string;
  tare_t: number;
  capacity: number;
  has_pantograph: boolean;
  cab_end: 'front' | 'back' | null;
}

export interface RakeData {
  id: string;
  display_name: string;
  is_ac: boolean;
  coach_length_m: number;
  coach_gap_m: number;
  coach_height_m: number;
  floor_height_m: number;
  door_width_m: number;
  door_height_m: number;
  door_offsets_m: number[];
  max_speed_kmh: number;
  power_notches: number;
  max_tractive_effort_kn: number;
  max_power_kw: number;
  max_service_brake_kn: number;
  emergency_brake_kn: number;
  brake_build_time_s: number;
  brake_release_time_s: number;
  avg_passenger_mass_kg: number;
  coaches: CoachDefinition[];
  verify?: boolean;
}

export interface ServiceStop {
  station_id: string;
  target_arr_s: number;
  target_dep_s: number;
  min_dwell_s: number;
}

export interface AiTrainConfig {
  enabled: boolean;
  initial_front_m: number;
  cruise_speed_kmh: number;
  stops: { station_id: string; dwell_s: number }[];
}

export interface ServiceDefinition {
  id: string;
  code: string;
  display_name: string;
  direction: Direction;
  service_type: 'slow' | 'fast';
  rake_id: string;
  destination_label: string;
  stops: ServiceStop[];
  ai_train_ahead: AiTrainConfig;
  verify?: boolean;
}

export interface SessionConfig {
  line: LineId;
  branch: BranchId;
  serviceType: ServiceType;
  direction: Direction;
  weather: WeatherMode;
  timeOfDay: TimeOfDay;
  aiTrainEnabled: boolean;
  soundEnabled: boolean;
  showDebug: boolean;
}

export interface ControlInput {
  powerNotch: number; // 0..8
  brakeTarget: number; // 0..1
  emergencyBrake: boolean;
  hornActive: boolean;
  bellAckQueued: boolean;
}

export interface SignalState {
  def: SignalDefinition;
  aspect: SignalAspect;
  passed: boolean;
}

export interface StationStopResult {
  stationId: string;
  stationName: string;
  stopErrorM: number | null; // signed (positive = overshot past mark)
  absErrorM: number | null;
  coachesOutside: number;
  missedWhole: boolean;
  onTime: boolean;
  arrivalDelayS: number;
  stoppingPoints: number;
  stoppingReason: string;
  onTimePoints: number;
  alighted: number;
  boarded: number;
}

export interface PenaltyEntry {
  timeS: number;
  stationName: string;
  reason: string;
  points: number;
}

export interface CollisionReport {
  impactSpeedKmh: number;
  energyMj: number;
  peakForceMn: number;
  bufferCompressionM: number;
  crushDistanceM: number;
  coachesDamaged: number;
  fireIntensity: number;
  smokeIntensity: number;
  severity: 'minor' | 'moderate' | 'severe';
  damageSummary: string;
  contactPosM: number;
  aiShoveSpeedKmh: number;
  afterSpadSignalId?: string;
}

export interface JourneyReport {
  endReason: EndReason;
  endMessage: string;
  serviceName: string;
  direction: Direction;
  weather: WeatherMode;
  timeOfDay: TimeOfDay;
  totalTimeS: number;
  distanceTravelledM: number;
  passengersCarried: number;
  maxSpeedKmh: number;
  score: number;
  stars: number;
  rank: 'Trainee' | 'Motorman' | 'Senior Motorman' | 'Line Expert';
  stationResults: StationStopResult[];
  penalties: PenaltyEntry[];
  spadSignalId?: string;
  spadSignals: string[];
  collision?: CollisionReport;
}

export interface SimEvent {
  type:
    | 'bell_double'
    | 'bell_ack'
    | 'horn'
    | 'brake_emergency'
    | 'brake_release'
    | 'atp_warn'
    | 'atp_brake'
    | 'spad'
    | 'collision'
    | 'station_stop'
    | 'station_miss'
    | 'jerk_warn'
    | 'overspeed_warn'
    | 'door_cue'
    | 'completed';
  message?: string;
  intensity?: number;
}

export interface HudToast {
  id: number;
  text: string;
  tone: 'info' | 'good' | 'warn' | 'danger';
  ttl: number;
}

export interface AtpState {
  activeWarning: boolean;
  autoBraking: boolean;
  reason: string;
  targetLimitKmh: number;
  nextSignalAspect: SignalAspect | null;
  nextSignalDistM: number | null;
  nextSignalId: string | null;
}

export interface PhysicsState {
  frontPosM: number; // absolute line coordinate of leading cab front
  rearPosM: number; // absolute line coordinate of trailing coach end
  speedMps: number; // non-negative forward speed along direction of travel
  signedVelocityMps: number; // + for down, - for up
  accelMps2: number;
  jerkMps3: number;
  brakePressure: number; // 0..1 actual applied brake cylinder ratio
  brakeHeat: number; // 0..1 sustained thermal load causing slight fade
  tractiveEffortKn: number;
  brakeForceKn: number;
  resistanceKn: number;
  gradientPct: number;
  totalMassT: number;
  wheelAngleRad: number;
  jointAccumM: number;
  jointBounceM: number;
  jointBounceVelMps: number;
  riderSwayRad: number;
  riderSwayVel: number;
  wheelSlip: number; // 0..1 in monsoon
  lastJointTriggered: boolean;
  distanceTravelledM: number;
}

export interface AiTrainState {
  active: boolean;
  frontPosM: number;
  rearPosM: number;
  speedMps: number;
  dwellTimerS: number;
  stoppedAtStationId: string | null;
  nextStopIdx: number;
  wheelAngleRad: number;
  impactHoldS: number;
  joltOffsetM: number;
  joltVelMps: number;
}

export interface CoachRuntimeState {
  index: number;
  passengers: number;
  capacity: number;
  onPlatform: boolean;
}
