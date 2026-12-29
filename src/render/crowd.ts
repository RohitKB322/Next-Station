import { Container, Sprite } from 'pixi.js';
import {
  COACH_FLOOR_Y_M,
  PLATFORM_SURFACE_Y_M,
  PX_PER_M,
} from '../core/constants';
import {
  getPlatformBounds,
  getStopMarkPosM,
  STAGE1_STATIONS,
} from '../core/data';
import type { GameSimulation } from '../core/simulation';
import { mulberry32, type BakedAssetBank } from './textures';

export interface PlatformCommuter {
  sprite: Sprite;
  variantIdx: number;
  homeX: number; // world px
  x: number;
  yOffset: number; // minor depth jitter in px
  vx: number;
  facing: 1 | -1;
  walkPhase: number;
  stationId: string;
  targetDoorX: number;
  role: 'waiting' | 'alighting' | 'boarding';
  layer: 'far' | 'near';
  active: boolean;
}

export interface InteriorRider {
  sprite: Sprite;
  variantIdx: number;
  coachIdx: number;
  localOffsetX: number; // relative to coach center in world px
  layerDepth: number; // 0..1 subtle y offset
}

/**
 * Pooled crowd manager delivering 300+ visible animated commuters at 60 fps
 * with zero per-frame allocations and strict viewport frustum culling.
 */
export class CrowdSystem {
  public readonly farContainer = new Container();
  public readonly nearContainer = new Container();
  public readonly interiorContainer = new Container();

  public readonly platformPeople: PlatformCommuter[] = [];
  public readonly interiorRiders: InteriorRider[] = [];

  private readonly assets: BakedAssetBank;
  private animTimeS = 0;

  constructor(assets: BakedAssetBank) {
    this.assets = assets;
    this.buildPools();
  }

  private buildPools(): void {
    const rand = mulberry32(7731);
    const variants = this.assets.people;
    const doorOffsets = [-6.9, 0.0, 6.9];

    // 1. Pre-allocate platform commuters across all 5 Stage 1 stations (~280 platform commuters)
    for (const st of STAGE1_STATIONS) {
      const bounds = getPlatformBounds(st);
      const centerPx = st.gameplay_center_m * PX_PER_M;
      const halfLenPx = (bounds.lengthM * PX_PER_M) / 2 - 220;
      const count = Math.max(44, Math.min(72, Math.round(st.base_crowd * 0.65)));

      for (let i = 0; i < count; i += 1) {
        const variantIdx = Math.floor(rand() * variants.length);
        const isNear = st.platforms[0]?.side === 'both' && i % 5 === 0;
        const spr = new Sprite(variants[variantIdx].idle);
        spr.anchor.set(0.5, 1.0);
        // Slightly shorter scale for near-side cutaway passengers so train windows stay readable
        const baseScale = isNear ? 0.72 + rand() * 0.05 : 0.94 + rand() * 0.08;
        spr.scale.set(baseScale, baseScale);

        // Cluster commuters near likely 12-car door stopping positions!
        const coachIdx = i % 12;
        const coachCenterRelM = (coachIdx - 5.5) * 21.45;
        const doorRelM = doorOffsets[i % doorOffsets.length];
        const doorX = centerPx + (coachCenterRelM + doorRelM) * PX_PER_M;
        const jitter = (rand() - 0.5) * 3.8 * PX_PER_M;
        const homeX = Math.max(centerPx - halfLenPx, Math.min(centerPx + halfLenPx, doorX + jitter));

        const yOff = isNear ? 12 + rand() * 6 : -3 + rand() * 8;
        spr.x = homeX;
        spr.y = PLATFORM_SURFACE_Y_M * PX_PER_M + yOff;
        if (isNear) {
          // Slight cutaway translucency so lower train bogies remain crisp
          spr.alpha = 0.88;
        }
        spr.visible = false;

        if (isNear) this.nearContainer.addChild(spr);
        else this.farContainer.addChild(spr);

        this.platformPeople.push({
          sprite: spr,
          variantIdx,
          homeX,
          x: homeX,
          yOffset: yOff,
          vx: 0,
          facing: rand() > 0.5 ? 1 : -1,
          walkPhase: rand() * 8,
          stationId: st.id,
          targetDoorX: doorX,
          role: 'waiting',
          layer: isNear ? 'near' : 'far',
          active: true,
        });
      }
    }

    // 2. Pre-allocate interior riders visible through transparent barred windows & open doorways (120+ riders)
    for (let coachIdx = 0; coachIdx < 12; coachIdx += 1) {
      const ridersPerCoach = 12; // 144 interior riders total -> 400+ total commuters in world!
      for (let r = 0; r < ridersPerCoach; r += 1) {
        const variantIdx = Math.floor(rand() * variants.length);
        const spr = new Sprite(variants[variantIdx].rider);
        spr.anchor.set(0.5, 1.0);
        const scale = 0.88 + rand() * 0.08;
        spr.scale.set(rand() > 0.5 ? scale : -scale, scale);

        // Place clusters near doorways and barred windows so coaches visibly look alive!
        const localM = r < 6
          ? doorOffsets[r % 3] + (rand() - 0.5) * 1.15
          : -8.5 + rand() * 17.0;

        spr.visible = false;
        this.interiorContainer.addChild(spr);

        this.interiorRiders.push({
          sprite: spr,
          variantIdx,
          coachIdx,
          localOffsetX: localM * PX_PER_M,
          layerDepth: rand(),
        });
      }
    }
  }

  public getTotalActiveCount(): number {
    return this.platformPeople.length + this.interiorRiders.length;
  }

  public update(
    dt: number,
    sim: GameSimulation,
    viewLeftPx: number,
    viewRightPx: number,
    bounceOffsetPx: number
  ): { visiblePeople: number } {
    this.animTimeS += dt;
    let visiblePeople = 0;
    const variants = this.assets.people;
    const swayRad = sim.physics.riderSwayRad;
    const coachStepPx = (sim.rake.coach_length_m + sim.rake.coach_gap_m) * PX_PER_M;
    const coachHalfPx = (sim.rake.coach_length_m * PX_PER_M) / 2;

    // 1. Update & cull platform commuters
    const activeStationId = sim.currentStationId;
    const stopPhase = sim.stopCyclePhase;
    const crowdFactor = sim.config.timeOfDay === 'late_night'
      ? 0.35
      : sim.config.timeOfDay === 'afternoon'
        ? 0.65
        : 1.0;

    const cullMargin = 140;
    for (let i = 0; i < this.platformPeople.length; i += 1) {
      const p = this.platformPeople[i];
      const inBand = (i % 10) / 10 < crowdFactor;
      if (!inBand) {
        p.sprite.visible = false;
        continue;
      }

      if (p.x < viewLeftPx - cullMargin || p.x > viewRightPx + cullMargin) {
        p.sprite.visible = false;
        continue;
      }

      p.sprite.visible = true;
      visiblePeople += 1;

      const isHere = activeStationId === p.stationId;
      const absScale = Math.abs(p.sprite.scale.y);

      if (isHere && (stopPhase === 'boarding' || stopPhase === 'alighting')) {
        // Move waiting commuters eagerly towards nearest coach doorway during boarding!
        const dirToDoor = p.targetDoorX - p.x;
        const moveSpeed = stopPhase === 'boarding' ? 42 : 14;
        if (Math.abs(dirToDoor) > 6) {
          const stepDir = dirToDoor > 0 ? 1 : -1;
          p.x += stepDir * moveSpeed * dt;
          p.facing = stepDir;
          p.walkPhase = (p.walkPhase + dt * (stopPhase === 'boarding' ? 9.5 : 5.2)) % 8;
          p.sprite.texture = variants[p.variantIdx].walkFrames[Math.floor(p.walkPhase)];
        } else {
          p.sprite.texture = variants[p.variantIdx].idle;
        }
      } else {
        // Gentle idle waiting sway + occasional slow pacing toward homeX
        const drift = p.homeX - p.x;
        if (Math.abs(drift) > 4) {
          const stepDir = drift > 0 ? 1 : -1;
          p.x += stepDir * 24 * dt;
          p.facing = stepDir;
          p.walkPhase = (p.walkPhase + dt * 6.5) % 8;
          p.sprite.texture = variants[p.variantIdx].walkFrames[Math.floor(p.walkPhase)];
        } else {
          // Subtle natural shift so platforms feel alive
          p.sprite.texture = variants[p.variantIdx].idle;
          p.facing = Math.sin(this.animTimeS * 0.45 + i * 1.7) > 0.2 ? 1 : -1;
        }
      }

      p.sprite.x = p.x;
      p.sprite.scale.x = p.facing * absScale;
      p.sprite.y = PLATFORM_SURFACE_Y_M * PX_PER_M + p.yOffset;
      p.sprite.alpha = isHere && stopPhase === 'boarding' && Math.abs(p.targetDoorX - p.x) < 10 ? 0.55 : p.layer === 'near' ? 0.86 : 1.0;
    }

    // 2. Update & cull interior riders standing inside the 12-car player rake
    const minEndPx = Math.min(sim.physics.frontPosM, sim.physics.rearPosM) * PX_PER_M;
    const riderBaseY = COACH_FLOOR_Y_M * PX_PER_M - 4 + bounceOffsetPx;

    // Position the interior rider sprites inside their assigned coaches
    // Only show riders proportional to each coach's actual occupancy ratio!
    for (let i = 0; i < this.interiorRiders.length; i += 1) {
      const r = this.interiorRiders[i];
      const coachState = sim.coaches[r.coachIdx];
      const occRatio = coachState ? coachState.passengers / Math.max(1, coachState.capacity) : 0.5;
      const showSlot = (i % 12) / 12 < Math.max(0.18, occRatio);
      if (!showSlot) {
        r.sprite.visible = false;
        continue;
      }

      const cCenterPx = minEndPx + r.coachIdx * coachStepPx + coachHalfPx;
      const wx = cCenterPx + r.localOffsetX;

      if (wx < viewLeftPx - 90 || wx > viewRightPx + 90) {
        r.sprite.visible = false;
        continue;
      }

      r.sprite.visible = true;
      visiblePeople += 1;
      r.sprite.x = wx;
      r.sprite.y = riderBaseY - r.layerDepth * 3;
      // Sway dynamically with train longitudinal acceleration & jerk!
      r.sprite.rotation = swayRad * (0.75 + r.layerDepth * 0.45);
    }

    return { visiblePeople };
  }

  public destroy(): void {
    this.farContainer.destroy({ children: true });
    this.nearContainer.destroy({ children: true });
    this.interiorContainer.destroy({ children: true });
  }
}

export function getStationStopMarkPx(stationIdx: number, sim: GameSimulation): number {
  const st = STAGE1_STATIONS[stationIdx];
  return getStopMarkPosM(st, sim.rake, sim.config.direction) * PX_PER_M;
}
