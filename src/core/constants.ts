/**
 * World scale and shared simulation constants.
 * Rule from spec §7.1: ONE world scale for everything (48 px = 1 metre).
 */
export const PX_PER_M = 48;

export const GRAVITY_MPS2 = 9.81;
export const RAIL_JOINT_SPACING_M = 13.0;
export const WHEEL_RADIUS_M = 0.457; // Standard EMU wheel radius (~915 mm diameter)
export const WHEEL_CIRCUMFERENCE_M = 2 * Math.PI * WHEEL_RADIUS_M;

// Side-view vertical coordinates in source metres (relative to railhead y = 0, negative = up)
export const RAILHEAD_Y_M = 0;
export const PLATFORM_SURFACE_Y_M = -1.12;
export const PLATFORM_ROOF_Y_M = -5.65;
export const OHE_CONTACT_WIRE_Y_M = -5.45;
export const OHE_MESSENGER_WIRE_Y_M = -6.55;
export const OHE_MAST_SPACING_M = 44.0;
export const COACH_HEIGHT_M = 4.02;
export const COACH_FLOOR_Y_M = -1.16;

// Human dimensions (spec §7.1: Adult 1.7m = 82px)
export const ADULT_HEIGHT_M = 1.7;

// Simulation fixed step
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;

// Thresholds for scoring & protection (spec §6.5 & §13)
export const PERFECT_STOP_TOLERANCE_M = 1.0;
export const GOOD_STOP_TOLERANCE_M = 5.0;
export const ON_TIME_TOLERANCE_S = 60.0;
export const JERK_PENALTY_THRESHOLD_MPS3 = 1.45;
export const HARD_BRAKE_SWAY_MPS2 = 0.95;
export const OVERSPEED_GRACE_KMH = 2.5;
export const OVERSPEED_PENALTY_DURATION_S = 1.8;
export const STOPPED_SPEED_MPS = 0.08;
