import { Container, Sprite } from 'pixi.js';
import {
  COACH_FLOOR_Y_M,
  PLATFORM_SURFACE_Y_M,
  PX_PER_M,
} from '../core/constants';
import { getPlatformBounds } from '../core/data';
import type { GameSimulation } from '../core/simulation';
import { mulberry32, type BakedAssetBank } from './textures';

export interface PlatformCommuter {
  sprite: Sprite;
  variantIdx: number;
  homeX: number;
  x: number;
  yOffset: number;
  facing: 1 | -1;
  walkPhase: number;
  stationId: string;
  targetDoorX: number;
  layer: 'far' | 'near';
}

export interface InteriorRider {
  sprite: Sprite;
  variantIdx: number;
  coachIdx: number;
  localOffsetX: number;
  layerDepth: number;
}

/**
 * Dynamic pooled crowd manager supporting up to 40-station routes at 60 fps.
 * Only populates sprites for stations within active nearby range of the player train,
 * keeping GPU sprite count strictly bounded (~220 platform + 144 interior riders = 364 max).
 */
export class CrowdSystem {
  public readonly farContainer = new Container();
  public readonly nearContainer = new Container();
  public readonly interiorContainer = new Container();

  public readonly platformPeople: PlatformCommuter[] = [];
  public readonly interiorRiders: InteriorRider[] = [];

  private readonly assets: BakedAssetBank;
  private animTimeS = 0;
  private populatedStationIds = new Set<string>();
  private lastRouteKey = '';

  constructor(assets: BakedAssetBank) {
    this.assets = assets;
    this.buildInteriorPool();
  }

  private buildInteriorPool(): void {
    const rand = mulberry32(7731);
    const variants = this.assets.people;
    const doorOffsets = [-6.9, 0.0, 6.9];

    for (let coachIdx = 0; coachIdx < 12; coachIdx += 1) {
      for (let r = 0; r < 12; r += 1) {
        const variantIdx = Math.floor(rand() * variants.length);
        const spr = new Sprite(variants[variantIdx].rider);
        spr.anchor.set(0.5, 1.0);
        const scale = 0.88 + rand() * 0.08;
        spr.scale.set(rand() > 0.5 ? scale : -scale, scale);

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

  public rebuildForRoute(sim: GameSimulation): void {
    const routeKey = `${sim.config.line}_${sim.config.branch}_${sim.config.serviceType}_${sim.config.direction}`;
    if (routeKey === this.lastRouteKey) return;
    this.lastRouteKey = routeKey;

    this.farContainer.removeChildren().forEach((c) => c.destroy());
    this.nearContainer.removeChildren().forEach((c) => c.destroy());
    this.platformPeople.length = 0;
    this.populatedStationIds.clear();

    // Pre-populate only the first 4 stations initially; rest stream in lazily near camera
    this.ensureNearbyStationsPopulated(sim, sim.physics.frontPosM * PX_PER_M);
  }

  private ensureNearbyStationsPopulated(sim: GameSimulation, centerPx: number): void {
    const variants = this.assets.people;
    const doorOffsets = [-6.9, 0.0, 6.9];
    const streamRadiusPx = 3200 * PX_PER_M;

    for (const st of sim.route.stations) {
      if (this.populatedStationIds.has(st.id)) continue;
      const stPx = st.gameplay_center_m * PX_PER_M;
      if (Math.abs(stPx - centerPx) > streamRadiusPx) continue;

      this.populatedStationIds.add(st.id);
      const rand = mulberry32(st.id.charCodeAt(3) * 997 + st.gameplay_center_m);
      const bounds = getPlatformBounds(st);
      const halfLenPx = (bounds.lengthM * PX_PER_M) / 2 - 220;
      const isBoth = st.platforms[0]?.side === 'both';
      const count = Math.max(36, Math.min(72, Math.round(st.base_crowd * 0.62)));

      for (let i = 0; i < count; i += 1) {
        const variantIdx = Math.floor(rand() * variants.length);
        const isNear = isBoth && i % 5 === 0;
        const spr = new Sprite(variants[variantIdx].idle);
        spr.anchor.set(0.5, 1.0);
        const baseScale = isNear ? 0.68 + rand() * 0.05 : 0.94 + rand() * 0.08;
        spr.scale.set(baseScale, baseScale);

        const coachIdx = i % 12;
        const coachCenterRelM = (coachIdx - 5.5) * 21.45;
        const doorRelM = doorOffsets[i % doorOffsets.length];
        const doorX = stPx + (coachCenterRelM + doorRelM) * PX_PER_M;
        const jitter = (rand() - 0.5) * 3.8 * PX_PER_M;
        const homeX = Math.max(stPx - halfLenPx, Math.min(stPx + halfLenPx, doorX + jitter));
        const yOff = isNear ? 12 + rand() * 6 : -3 + rand() * 8;

        spr.x = homeX;
        spr.y = PLATFORM_SURFACE_Y_M * PX_PER_M + yOff;
        if (isNear) spr.alpha = 0.85;
        spr.visible = false;

        if (isNear) this.nearContainer.addChild(spr);
        else this.farContainer.addChild(spr);

        this.platformPeople.push({
          sprite: spr,
          variantIdx,
          homeX,
          x: homeX,
          yOffset: yOff,
          facing: rand() > 0.5 ? 1 : -1,
          walkPhase: rand() * 8,
          stationId: st.id,
          targetDoorX: doorX,
          layer: isNear ? 'near' : 'far',
        });
      }
    }

    // Prune distant stations (> 6500m away) so memory stays tiny on 40-station routes
    if (this.platformPeople.length > 520) {
      const keepDist = 4800 * PX_PER_M;
      for (let i = this.platformPeople.length - 1; i >= 0; i -= 1) {
        const p = this.platformPeople[i];
        if (Math.abs(p.homeX - centerPx) > keepDist) {
          this.populatedStationIds.delete(p.stationId);
          p.sprite.destroy();
          this.platformPeople.splice(i, 1);
        }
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
    const centerPx = (viewLeftPx + viewRightPx) * 0.5;
    this.ensureNearbyStationsPopulated(sim, centerPx);

    let visiblePeople = 0;
    const variants = this.assets.people;
    const swayRad = sim.physics.riderSwayRad;
    const coachStepPx = (sim.rake.coach_length_m + sim.rake.coach_gap_m) * PX_PER_M;
    const coachHalfPx = (sim.rake.coach_length_m * PX_PER_M) / 2;

    const activeStationId = sim.currentStationId;
    const stopPhase = sim.stopCyclePhase;
    const crowdFactor = sim.config.timeOfDay === 'late_night'
      ? 0.35
      : sim.config.timeOfDay === 'afternoon'
        ? 0.65
        : 1.0;

    const cullMargin = 220;
    for (let i = 0; i < this.platformPeople.length; i += 1) {
      const p = this.platformPeople[i];
      if ((i % 10) / 10 >= crowdFactor || p.x < viewLeftPx - cullMargin || p.x > viewRightPx + cullMargin) {
        p.sprite.visible = false;
        continue;
      }

      p.sprite.visible = true;
      visiblePeople += 1;

      const isHere = activeStationId === p.stationId;
      const absScale = Math.abs(p.sprite.scale.y);

      if (isHere && (stopPhase === 'boarding' || stopPhase === 'alighting')) {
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
        const drift = p.homeX - p.x;
        if (Math.abs(drift) > 4) {
          const stepDir = drift > 0 ? 1 : -1;
          p.x += stepDir * 24 * dt;
          p.facing = stepDir;
          p.walkPhase = (p.walkPhase + dt * 6.5) % 8;
          p.sprite.texture = variants[p.variantIdx].walkFrames[Math.floor(p.walkPhase)];
        } else {
          p.sprite.texture = variants[p.variantIdx].idle;
          p.facing = Math.sin(this.animTimeS * 0.45 + i * 1.7) > 0.2 ? 1 : -1;
        }
      }

      p.sprite.x = p.x;
      p.sprite.scale.x = p.facing * absScale;
      p.sprite.y = PLATFORM_SURFACE_Y_M * PX_PER_M + p.yOffset;
      p.sprite.alpha = isHere && stopPhase === 'boarding' && Math.abs(p.targetDoorX - p.x) < 10 ? 0.55 : p.layer === 'near' ? 0.84 : 1.0;
    }

    // Interior swaying riders visible through barred windows & wide open doorways
    const minEndPx = Math.min(sim.physics.frontPosM, sim.physics.rearPosM) * PX_PER_M;
    const riderBaseY = COACH_FLOOR_Y_M * PX_PER_M - 4 + bounceOffsetPx;

    for (let i = 0; i < this.interiorRiders.length; i += 1) {
      const r = this.interiorRiders[i];
      const coachState = sim.coaches[r.coachIdx];
      const occRatio = coachState ? coachState.passengers / Math.max(1, coachState.capacity) : 0.5;
      if ((i % 12) / 12 >= Math.max(0.22, occRatio)) {
        r.sprite.visible = false;
        continue;
      }

      const cCenterPx = minEndPx + r.coachIdx * coachStepPx + coachHalfPx;
      const wx = cCenterPx + r.localOffsetX;
      if (wx < viewLeftPx - 120 || wx > viewRightPx + 120) {
        r.sprite.visible = false;
        continue;
      }

      r.sprite.visible = true;
      visiblePeople += 1;
      r.sprite.x = wx;
      r.sprite.y = riderBaseY - r.layerDepth * 3;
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
