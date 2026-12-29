import {
  Application,
  Container,
  Graphics,
  Sprite,
  Text,
  TextStyle,
  TilingSprite,
} from 'pixi.js';
import {
  COACH_HEIGHT_M,
  OHE_CONTACT_WIRE_Y_M,
  OHE_MAST_SPACING_M,
  OHE_MESSENGER_WIRE_Y_M,
  PLATFORM_ROOF_Y_M,
  PLATFORM_SURFACE_Y_M,
  PX_PER_M,
} from '../core/constants';
import {
  getPlatformBounds,
  getStopMarkPosM,
} from '../core/data';
import type { GameSimulation } from '../core/simulation';
import type { SignalAspect, TimeOfDay, WeatherMode } from '../core/types';
import { CrowdSystem } from './crowd';
import { bakeAllAssets, mulberry32, type BakedAssetBank } from './textures';

interface CoachVisual {
  container: Container;
  interiorGlow: Sprite;
  shell: Sprite;
  bogieLeft: Sprite;
  bogieRight: Sprite;
  wheels: Sprite[];
  pantoGraphics: Graphics | null;
  headlightGlow: Graphics | null;
  destText: Text | null;
}

interface SignalVisual {
  id: string;
  container: Container;
  lenses: {
    topYellow: Graphics;
    green: Graphics;
    midYellow: Graphics;
    red: Graphics;
  };
  lastAspect: SignalAspect | null;
}

interface SparkParticle {
  g: Graphics;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface RainDrop {
  x: number;
  y: number;
  speed: number;
  len: number;
}

interface LightingPalette {
  skyTop: number;
  skyBottom: number;
  sunColor: number;
  sunAlpha: number;
  sunYFrac: number;
  farCity: number;
  midCity: number;
  midCityLit: number;
  ambientTint: number;
  ambientAlpha: number;
  fogAlpha: number;
  lightsOn: boolean;
}

function getLightingPalette(timeOfDay: TimeOfDay, weather: WeatherMode): LightingPalette {
  if (weather === 'monsoon') {
    return {
      skyTop: 0x3a4859,
      skyBottom: 0x7c8a98,
      sunColor: 0xd0d8e0,
      sunAlpha: 0.14,
      sunYFrac: 0.25,
      farCity: 0x5c6978,
      midCity: 0x45505e,
      midCityLit: 0xffd584,
      ambientTint: 0x1e2c3e,
      ambientAlpha: 0.22,
      fogAlpha: 0.16,
      lightsOn: true,
    };
  }
  if (weather === 'fog') {
    return {
      skyTop: 0x7e8a96,
      skyBottom: 0xc8cdd1,
      sunColor: 0xf4eee0,
      sunAlpha: 0.35,
      sunYFrac: 0.28,
      farCity: 0xa4acb3,
      midCity: 0x6f7882,
      midCityLit: 0xffdf99,
      ambientTint: 0xd4d8dc,
      ambientAlpha: 0.15,
      fogAlpha: 0.34,
      lightsOn: true,
    };
  }
  switch (timeOfDay) {
    case 'morning_peak':
      return {
        skyTop: 0x3d6d9e,
        skyBottom: 0xf3c89c,
        sunColor: 0xffe4a8,
        sunAlpha: 0.78,
        sunYFrac: 0.38,
        farCity: 0x7d8ea6,
        midCity: 0x5a5862,
        midCityLit: 0xffd480,
        ambientTint: 0xffb878,
        ambientAlpha: 0.08,
        fogAlpha: 0.05,
        lightsOn: false,
      };
    case 'afternoon':
      return {
        skyTop: 0x2f74b5,
        skyBottom: 0x9ec8e8,
        sunColor: 0xfff5d4,
        sunAlpha: 0.72,
        sunYFrac: 0.18,
        farCity: 0x7c9cb8,
        midCity: 0x5c6875,
        midCityLit: 0xffe9b5,
        ambientTint: 0xffffff,
        ambientAlpha: 0.0,
        fogAlpha: 0.02,
        lightsOn: false,
      };
    case 'evening_peak':
      return {
        skyTop: 0x2c3464,
        skyBottom: 0xe68452,
        sunColor: 0xffa860,
        sunAlpha: 0.85,
        sunYFrac: 0.48,
        farCity: 0x594c68,
        midCity: 0x3a3245,
        midCityLit: 0xffc76e,
        ambientTint: 0x45283d,
        ambientAlpha: 0.18,
        fogAlpha: 0.06,
        lightsOn: true,
      };
    case 'late_night':
      return {
        skyTop: 0x091120,
        skyBottom: 0x1c2c4a,
        sunColor: 0xdce6f5,
        sunAlpha: 0.45,
        sunYFrac: 0.22,
        farCity: 0x1b2436,
        midCity: 0x141b29,
        midCityLit: 0xffcf78,
        ambientTint: 0x070d18,
        ambientAlpha: 0.42,
        fogAlpha: 0.06,
        lightsOn: true,
      };
  }
}

export class WorldRenderer {
  public readonly app = new Application();
  private assets!: BakedAssetBank;
  private crowd!: CrowdSystem;

  // Screen-space layers
  private skyLayer = new Graphics();
  private cloudsLayer = new Container();
  private farSkylineLayer = new Graphics();
  private midBuildingsLayer = new Graphics();
  private midTreesContainer = new Container();
  private weatherLayer = new Graphics();
  private ambientOverlay = new Graphics();
  private impactFlashOverlay = new Graphics();

  // World-space layers (strictly one world scale: 48 px = 1 m)
  private worldRoot = new Container();
  private groundApron = new Graphics();
  private farTrackBedTile!: TilingSprite;
  private trackBedTile!: TilingSprite;
  private boundaryWallContainer = new Container();
  private catenaryGraphics = new Graphics();
  private oheBackContainer = new Container();
  private farPlatformsContainer = new Container();
  private bridgesContainer = new Container();
  private tunnelsBackContainer = new Container();
  private tunnelsFrontContainer = new Container();
  private crossingsContainer = new Container();
  private aiTrainContainer = new Container();
  private playerTrainContainer = new Container();
  private signalsContainer = new Container();
  private nearPlatformsContainer = new Container();
  private overbridgesContainer = new Container();
  private fgPolesContainer = new Container();
  private sparksContainer = new Container();
  private crashDustContainer = new Container();
  private debrisContainer = new Container();
  private fireContainer = new Container();
  private smokeContainer = new Container();
  private evacPeopleContainer = new Container();

  private readonly farParallaxPeriod = 1600;
  private readonly midParallaxPeriod = 1800;
  private lastContactTriggered: number | null = null;
  private crashDustPool: { g: Graphics; vx: number; vy: number; life: number; maxLife: number }[] = [];
  private debrisPool: { g: Graphics; vx: number; vy: number; rotVel: number; life: number; maxLife: number; groundY: number }[] = [];
  private fireTongues: { g: Graphics; offsetX: number; baseY: number; phase: number }[] = [];
  private smokePuffs: { g: Graphics; vx: number; vy: number; life: number; maxLife: number }[] = [];
  private evacRunners: { s: Sprite; variantIdx: number; vx: number; phase: number; active: boolean }[] = [];
  private smokeSpawnAccum = 0;

  private playerCoaches: CoachVisual[] = [];
  private aiFleetCoaches: CoachVisual[][] = [];
  private signalVisuals: SignalVisual[] = [];
  private oheMasts: Sprite[] = [];
  private fgPosts: Container[] = [];
  private ceilingFans: Graphics[] = [];
  private sparks: SparkParticle[] = [];
  private rainDrops: RainDrop[] = [];
  private clouds: { g: Graphics; x: number; speed: number }[] = [];

  private width = 1280;
  private height = 720;
  private cameraX = 135 * PX_PER_M;
  private worldScale = 0.56;
  private railHeadScreenY = 0;
  private lastPaletteKey = '';
  private simRef: GameSimulation | null = null;
  private animTimeS = 0;
  private initialized = false;
  private fpsAccum = 0;
  private fpsFrames = 0;
  public currentFps = 60;
  public visiblePeopleCount = 0;

  public async init(host: HTMLElement, sim: GameSimulation): Promise<void> {
    this.simRef = sim;
    this.width = Math.max(320, host.clientWidth || window.innerWidth);
    this.height = Math.max(240, host.clientHeight || window.innerHeight);

    await this.app.init({
      width: this.width,
      height: this.height,
      antialias: true,
      backgroundAlpha: 1,
      backgroundColor: 0x101826,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      powerPreference: 'high-performance',
    });

    host.innerHTML = '';
    host.appendChild(this.app.canvas);

    this.assets = bakeAllAssets();
    this.crowd = new CrowdSystem(this.assets);

    // Mount strict back-to-front layer order (spec §7.2)
    this.app.stage.addChild(this.skyLayer);
    this.app.stage.addChild(this.cloudsLayer);
    this.app.stage.addChild(this.farSkylineLayer);
    this.app.stage.addChild(this.midBuildingsLayer);
    this.app.stage.addChild(this.midTreesContainer);
    this.app.stage.addChild(this.worldRoot);
    this.app.stage.addChild(this.ambientOverlay);
    this.app.stage.addChild(this.weatherLayer);
    this.app.stage.addChild(this.impactFlashOverlay);

    // World root children (back to front)
    this.worldRoot.addChild(this.boundaryWallContainer);
    this.worldRoot.addChild(this.bridgesContainer);
    this.worldRoot.addChild(this.tunnelsBackContainer);
    this.worldRoot.addChild(this.oheBackContainer);
    this.worldRoot.addChild(this.catenaryGraphics);
    this.worldRoot.addChild(this.farPlatformsContainer);
    this.worldRoot.addChild(this.crossingsContainer);
    this.worldRoot.addChild(this.crowd.farContainer);
    this.farTrackBedTile = new TilingSprite({
      texture: this.assets.trackBed,
      width: 4000,
      height: 24,
    });
    this.farTrackBedTile.y = -18;
    this.farTrackBedTile.tint = 0x7a818c;
    this.farTrackBedTile.alpha = 0.72;
    this.trackBedTile = new TilingSprite({
      texture: this.assets.trackBed,
      width: 4000,
      height: 104,
    });
    this.trackBedTile.y = 0;
    this.worldRoot.addChild(this.groundApron);
    this.worldRoot.addChild(this.farTrackBedTile);
    this.worldRoot.addChild(this.trackBedTile);
    this.worldRoot.addChild(this.aiTrainContainer);
    this.worldRoot.addChild(this.playerTrainContainer);
    this.worldRoot.addChild(this.evacPeopleContainer);
    this.worldRoot.addChild(this.smokeContainer);
    this.worldRoot.addChild(this.crashDustContainer);
    this.worldRoot.addChild(this.fireContainer);
    this.worldRoot.addChild(this.debrisContainer);
    this.worldRoot.addChild(this.sparksContainer);
    this.worldRoot.addChild(this.signalsContainer);
    this.worldRoot.addChild(this.nearPlatformsContainer);
    this.worldRoot.addChild(this.crowd.nearContainer);
    this.worldRoot.addChild(this.tunnelsFrontContainer);
    this.worldRoot.addChild(this.overbridgesContainer);
    this.worldRoot.addChild(this.fgPolesContainer);

    this.buildClouds();
    this.buildRouteWorld(sim);
    this.buildTrains(sim);
    this.buildSparkPool();
    this.buildCrashDustPool();
    this.buildDebrisAndFirePools();
    this.buildRainPool();

    this.rebuildBackdrop(sim.config.timeOfDay, sim.config.weather);
    this.resize(this.width, this.height);
    this.initialized = true;
  }

  private buildRouteWorld(sim: GameSimulation): void {
    this.boundaryWallContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.bridgesContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.tunnelsBackContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.tunnelsFrontContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.crossingsContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.oheBackContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.oheMasts = [];
    this.farPlatformsContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.nearPlatformsContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.ceilingFans = [];
    this.overbridgesContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.signalsContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.signalVisuals = [];
    this.fgPolesContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.fgPosts = [];

    this.buildTracksideEnvironment(sim);
    this.buildOheInfrastructure(sim);
    this.buildSectionFeatures(sim);
    this.buildStations(sim);
    this.buildOverbridges(sim);
    this.buildSignals(sim);
    this.buildForegroundFurniture(sim);
    this.crowd.rebuildForRoute(sim);
  }

  public rebuildForSession(sim: GameSimulation): void {
    this.simRef = sim;
    this.buildRouteWorld(sim);

    // Update destination boards on player coaches
    for (const cv of this.playerCoaches) {
      if (cv.destText) {
        cv.destText.text = sim.service.destination_label;
      }
    }

    this.cameraX = sim.physics.frontPosM * PX_PER_M;
    this.rebuildBackdrop(sim.config.timeOfDay, sim.config.weather);
  }

  private buildClouds(): void {
    const rand = mulberry32(3141);
    for (let i = 0; i < 8; i += 1) {
      const g = new Graphics();
      const w = 120 + rand() * 140;
      g.ellipse(0, 0, w * 0.5, 22 + rand() * 12).fill({ color: 0xffffff, alpha: 0.22 });
      g.ellipse(-w * 0.22, 6, w * 0.34, 16 + rand() * 8).fill({ color: 0xffffff, alpha: 0.18 });
      g.ellipse(w * 0.24, 8, w * 0.32, 14 + rand() * 8).fill({ color: 0xffffff, alpha: 0.18 });
      g.x = rand() * 2000;
      g.y = 48 + rand() * 135;
      this.cloudsLayer.addChild(g);
      this.clouds.push({ g, x: g.x, speed: 6 + rand() * 12 });
    }
  }

  private rebuildBackdrop(timeOfDay: TimeOfDay, weather: WeatherMode): void {
    const key = `${timeOfDay}_${weather}_${this.width}_${this.height}`;
    if (key === this.lastPaletteKey) return;
    this.lastPaletteKey = key;

    const pal = getLightingPalette(timeOfDay, weather);

    // 1. Sky vertical gradient rendered cleanly via stacked smooth strips
    this.skyLayer.clear();
    const strips = 28;
    const topR = (pal.skyTop >> 16) & 0xff;
    const topG = (pal.skyTop >> 8) & 0xff;
    const topB = pal.skyTop & 0xff;
    const botR = (pal.skyBottom >> 16) & 0xff;
    const botG = (pal.skyBottom >> 8) & 0xff;
    const botB = pal.skyBottom & 0xff;
    const stripH = Math.ceil(this.height / strips) + 1;
    for (let i = 0; i < strips; i += 1) {
      const t = i / (strips - 1);
      const r = Math.round(topR + (botR - topR) * t);
      const g = Math.round(topG + (botG - topG) * t);
      const b = Math.round(topB + (botB - topB) * t);
      this.skyLayer.rect(0, i * (this.height / strips), this.width, stripH).fill((r << 16) | (g << 8) | b);
    }

    // Sun / moon glow
    const sunX = this.width * 0.72;
    const sunY = this.height * pal.sunYFrac;
    this.skyLayer.circle(sunX, sunY, 120).fill({ color: pal.sunColor, alpha: pal.sunAlpha * 0.14 });
    this.skyLayer.circle(sunX, sunY, 64).fill({ color: pal.sunColor, alpha: pal.sunAlpha * 0.25 });
    this.skyLayer.circle(sunX, sunY, 30).fill({ color: pal.sunColor, alpha: pal.sunAlpha * 0.85 });

    // 2. Far skyline (STRICTLY SEAMLESS PERIODIC TILE stamped identically across viewport)
    this.farSkylineLayer.clear();
    const farPeriod = this.farParallaxPeriod;
    const farBaseY = this.railHeadScreenY - 12;
    const farCopies = Math.ceil((this.width + farPeriod) / farPeriod) + 1;
    const farSpecs: { x: number; w: number; h: number; crown: boolean }[] = [];
    const randFar = mulberry32(901);
    for (let x = 0; x < farPeriod; ) {
      const w = 48 + Math.floor(randFar() * 88);
      const actualW = Math.min(w, farPeriod - x);
      const h = 70 + Math.floor(randFar() * 190);
      farSpecs.push({ x, w: actualW, h, crown: randFar() > 0.55 && actualW > 42 });
      x += actualW;
    }
    for (let copy = 0; copy < farCopies; copy += 1) {
      const ox = copy * farPeriod;
      for (const b of farSpecs) {
        this.farSkylineLayer.rect(ox + b.x, farBaseY - b.h, b.w - 3, b.h + 160).fill(pal.farCity);
        if (b.crown) {
          this.farSkylineLayer.rect(ox + b.x + 10, farBaseY - b.h - 18, b.w - 23, 18).fill(pal.farCity);
        }
      }
    }

    // 3. Mid city buildings (PHOTO-INSPIRED weathered Mumbai concrete apartments with balconies,
    // hanging colorful laundry lines, boxy window AC units, monsoon stains & lush greenery!)
    this.midBuildingsLayer.clear();
    this.midTreesContainer.removeChildren();
    const midPeriod = this.midParallaxPeriod;
    const midBaseY = this.railHeadScreenY + 8;
    const midCopies = Math.ceil((this.width + midPeriod) / midPeriod) + 1;
    const decoColors = timeOfDay === 'late_night'
      ? [0x1c2330, 0x222938, 0x181f2c, 0x252b38]
      : [0x9f9587, 0x8d8375, 0xb0a596, 0x7e766a, 0x978b7d];
    const laundryPalette = [0xd44b4b, 0x3b7ab8, 0xe8b93c, 0xf2f0eb, 0x4b9968];

    interface MidBldgSpec {
      x: number;
      w: number;
      h: number;
      col: number;
      tank: boolean;
      windows: { rx: number; ry: number; lit: boolean; hasAc: boolean; hasBalcony: boolean; laundryCol: number | null }[];
      tree: { isPalm: boolean; s: number } | null;
    }
    const midSpecs: MidBldgSpec[] = [];
    const randMid = mulberry32(2026);
    for (let x = 0; x < midPeriod; ) {
      const rawW = 122 + Math.floor(randMid() * 116);
      const w = midPeriod - x < 145 ? midPeriod - x : rawW;
      const maxH = Math.min(255, Math.max(105, this.height * 0.45));
      const h = 98 + Math.floor(randMid() * (maxH - 98));
      const col = decoColors[Math.floor(randMid() * decoColors.length)];
      const tank = randMid() > 0.5;
      const cols = Math.max(2, Math.floor((w - 28) / 34));
      const rows = Math.max(2, Math.floor((h - 30) / 34));
      const windows: MidBldgSpec['windows'] = [];
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          windows.push({
            rx: 14 + c * 32,
            ry: 20 + r * 32,
            lit: pal.lightsOn && randMid() > 0.52,
            hasAc: randMid() > 0.72,
            hasBalcony: randMid() > 0.48,
            laundryCol: randMid() > 0.62 ? laundryPalette[Math.floor(randMid() * laundryPalette.length)] : null,
          });
        }
      }
      const tree = randMid() > 0.3 ? { isPalm: randMid() > 0.58, s: 0.7 + randMid() * 0.25 } : null;
      midSpecs.push({ x, w, h, col, tank, windows, tree });
      x += w;
    }

    for (let copy = 0; copy < midCopies; copy += 1) {
      const ox = copy * midPeriod;
      for (const b of midSpecs) {
        // Aged weathered plaster building facade
        this.midBuildingsLayer.rect(ox + b.x, midBaseY - b.h, b.w - 8, b.h + 160).fill(b.col);
        // Subtle damp vertical weathering streak
        this.midBuildingsLayer.rect(ox + b.x + b.w * 0.28, midBaseY - b.h, 8, b.h).fill({ color: 0x3b352e, alpha: 0.12 });
        this.midBuildingsLayer.rect(ox + b.x + b.w * 0.72, midBaseY - b.h, 6, b.h).fill({ color: 0x3b352e, alpha: 0.1 });
        // Roof parapet ledge
        this.midBuildingsLayer.rect(ox + b.x - 2, midBaseY - b.h - 6, b.w - 4, 8).fill(pal.midCity);
        if (b.tank && b.w > 70) {
          this.midBuildingsLayer.rect(ox + b.x + 22, midBaseY - b.h - 22, 18, 16).fill(0x282d35);
        }
        for (const win of b.windows) {
          const wx = ox + b.x + win.rx;
          const wy = midBaseY - b.h + win.ry;
          // Recessed apartment window
          this.midBuildingsLayer
            .rect(wx, wy, 19, 18)
            .fill({ color: win.lit ? pal.midCityLit : 0x262d36, alpha: win.lit ? 0.8 : 0.65 });
          // Balcony railing + tiny colorful hanging laundry cloth
          if (win.hasBalcony) {
            this.midBuildingsLayer.rect(wx - 3, wy + 13, 25, 7).stroke({ width: 1.4, color: 0x3a3733 });
            if (win.laundryCol !== null && timeOfDay !== 'late_night') {
              this.midBuildingsLayer.rect(wx + 2, wy + 10, 6, 8).fill({ color: win.laundryCol, alpha: 0.82 });
              this.midBuildingsLayer.rect(wx + 11, wy + 10, 5, 7).fill({ color: 0xf2f0eb, alpha: 0.78 });
            }
          }
          // Iconic white window AC unit box
          if (win.hasAc) {
            this.midBuildingsLayer.rect(wx + 13, wy + 14, 9, 6).fill(0xdadcd8);
          }
        }
        if (b.tree) {
          const tree = new Sprite(b.tree.isPalm ? this.assets.treePalm : this.assets.treeBanyan);
          tree.anchor.set(0.5, 1.0);
          tree.scale.set(b.tree.s, b.tree.s);
          tree.x = ox + b.x + b.w - 6;
          tree.y = midBaseY + 12;
          tree.alpha = timeOfDay === 'late_night' ? 0.65 : 0.94;
          this.midTreesContainer.addChild(tree);
        }
      }
    }

    // 4. Subtle atmospheric/time-of-day tint overlay
    this.ambientOverlay.clear();
    if (pal.ambientAlpha > 0) {
      this.ambientOverlay.rect(0, 0, this.width, this.height).fill({ color: pal.ambientTint, alpha: pal.ambientAlpha });
    }
    if (pal.fogAlpha > 0) {
      this.ambientOverlay.rect(0, this.height * 0.42, this.width, this.height * 0.58).fill({ color: 0xd8dfe6, alpha: pal.fogAlpha });
    }
  }

  private buildTracksideEnvironment(sim: GameSimulation): void {
    const worldPx = sim.section.world_length_m * PX_PER_M;
    const g = new Graphics();
    g.rect(-400, -52, worldPx + 800, 52).fill(0x55524c);
    g.rect(-400, -56, worldPx + 800, 5).fill(0x7d796f);
    const rand = mulberry32(5050);
    for (let x = -200; x < worldPx + 400; x += 480) {
      g.rect(x, -56, 8, 56).fill(0x3f3c37);
      if (rand() > 0.52) {
        const r = 18 + rand() * 14;
        g.circle(x + 120, -46, r).fill(rand() > 0.4 ? 0x2d4e34 : 0x3b6340);
        g.circle(x + 144, -42, r * 0.84).fill(0x355a3b);
      }
      if (rand() > 0.82) {
        g.rect(x + 260, -72, 34, 66).fill(0xb8bcc2);
        g.rect(x + 260, -76, 34, 6).fill(0x3c434d);
        g.rect(x + 275, -58, 4, 20).fill(0x6b727d);
      }
    }
    this.boundaryWallContainer.addChild(g);
  }

  private buildSectionFeatures(sim: GameSimulation): void {
    // 1. Creek & River Steel Truss Bridges (Mahim, Vasai, Vaitarna, Thane Creek!)
    for (const br of sim.section.bridges ?? []) {
      const startX = br.startM * PX_PER_M;
      const lenPx = (br.endM - br.startM) * PX_PER_M;
      const g = new Graphics();
      // Shimmering creek/river water below bridge piers
      g.rect(startX, 34, lenPx, 180).fill(0x2d546e);
      for (let wx = startX; wx < startX + lenPx; wx += 140) {
        g.rect(wx + 12, 52, 64, 4).fill({ color: 0xaad4eb, alpha: 0.35 });
        g.rect(wx + 48, 86, 52, 4).fill({ color: 0xaad4eb, alpha: 0.24 });
      }
      // Concrete river piers
      for (let px = startX + 240; px < startX + lenPx; px += 960) {
        g.rect(px - 34, 10, 68, 200).fill(0x6e6a63);
        g.rect(px - 38, 10, 76, 14).fill(0x88837b);
      }
      // Riveted steel bridge truss girder spans above rail
      for (let tx = startX; tx < startX + lenPx; tx += 480) {
        const sw = Math.min(480, startX + lenPx - tx);
        g.rect(tx, -290, sw, 14).fill(0x454e58);
        g.rect(tx, -20, sw, 26).fill(0x3a424c);
        g.moveTo(tx, -16).lineTo(tx + sw * 0.5, -282).lineTo(tx + sw, -16).stroke({ width: 8, color: 0x4b5560 });
        g.moveTo(tx + sw * 0.25, -148).lineTo(tx + sw * 0.75, -148).stroke({ width: 5, color: 0x404952 });
      }
      this.bridgesContainer.addChild(g);
    }

    // 2. Parsik Tunnel (Central Fast line bypassing Mumbra!)
    for (const tun of sim.section.tunnels ?? []) {
      const startX = tun.startM * PX_PER_M;
      const lenPx = (tun.endM - tun.startM) * PX_PER_M;

      const backG = new Graphics();
      backG.rect(startX, -420, lenPx, 460).fill(0x13151a);
      // Warm amber tunnel interior wall lamps every 650px
      for (let lx = startX + 300; lx < startX + lenPx - 200; lx += 650) {
        backG.circle(lx, -180, 38).fill({ color: 0xffb85c, alpha: 0.16 });
        backG.rect(lx - 12, -186, 24, 8).fill(0xffdca3);
      }
      this.tunnelsBackContainer.addChild(backG);

      // Dark rock arched ceiling cap & concrete stone portals on foreground layer
      const frontG = new Graphics();
      frontG.rect(startX - 40, -580, lenPx + 80, 315).fill(0x1c1e22);
      // Left portal arch masonry
      frontG.rect(startX - 60, -520, 72, 540).fill(0x524c44);
      // Right portal arch masonry
      frontG.rect(startX + lenPx - 12, -520, 72, 540).fill(0x524c44);
      this.tunnelsFrontContainer.addChild(frontG);
    }

    // 3. Diva Level Crossing (gates, bells, road apron & waiting vehicle silhouette!)
    for (const cr of sim.section.crossings ?? []) {
      const cx = cr.posM * PX_PER_M;
      const cw = cr.widthM * PX_PER_M;
      const g = new Graphics();
      // Asphalt road crossing slab
      g.rect(cx - cw * 0.5, -18, cw, 56).fill(0x2d3036);
      // Red/white striped gate booms standing beside track
      for (const sideX of [cx - cw * 0.5 - 30, cx + cw * 0.5 + 30]) {
        g.rect(sideX - 5, -180, 10, 180).fill(0x3a3f48);
        g.rect(sideX - 8, -188, 16, 12).fill(0xe63946);
        g.rect(sideX - 75, -110, 150, 8).fill(0xf2f0eb);
        for (let sx = sideX - 70; sx < sideX + 70; sx += 28) {
          g.rect(sx, -110, 14, 8).fill(0xd62828);
        }
        // Iconic black-yellow auto-rickshaw waiting behind gate!
        const ax = sideX < cx ? sideX - 110 : sideX + 70;
        g.roundRect(ax, -56, 48, 38, 8).fill(0x1b1e22);
        g.rect(ax + 4, -36, 40, 18).fill(0xf0b429);
        g.circle(ax + 12, -16, 7).fill(0x14161a);
        g.circle(ax + 38, -16, 7).fill(0x14161a);
      }
      this.crossingsContainer.addChild(g);
    }
  }

  private buildOheInfrastructure(sim: GameSimulation): void {
    const worldPx = sim.section.world_length_m * PX_PER_M;
    const spacingPx = OHE_MAST_SPACING_M * PX_PER_M;
    const contactY = OHE_CONTACT_WIRE_Y_M * PX_PER_M;
    const messengerY = OHE_MESSENGER_WIRE_Y_M * PX_PER_M;

    // Continuous 25 kV AC contact wire & messenger catenary
    this.catenaryGraphics.clear();
    this.catenaryGraphics.moveTo(-200, contactY).lineTo(worldPx + 200, contactY).stroke({ width: 2.4, color: 0x383d44 });
    this.catenaryGraphics.moveTo(-200, messengerY).lineTo(worldPx + 200, messengerY).stroke({ width: 2.0, color: 0x454b54 });

    for (let x = 0; x < worldPx; x += spacingPx) {
      // Mast sprite
      const mast = new Sprite(this.assets.oheMast);
      mast.anchor.set(0.38, 1.0);
      mast.x = x;
      mast.y = 14;
      this.oheBackContainer.addChild(mast);
      this.oheMasts.push(mast);

      // Droppers between messenger and contact wire
      for (let dx = 220; dx < spacingPx; dx += 320) {
        const sag = Math.sin((dx / spacingPx) * Math.PI) * 14;
        this.catenaryGraphics
          .moveTo(x + dx, messengerY + sag)
          .lineTo(x + dx, contactY)
          .stroke({ width: 1.3, color: 0x565d68, alpha: 0.72 });
      }
    }
  }

  private buildStations(sim: GameSimulation): void {
    const platY = PLATFORM_SURFACE_Y_M * PX_PER_M; // -53.8 px
    const roofY = PLATFORM_ROOF_Y_M * PX_PER_M; // -271 px

    const nameEnStyle = new TextStyle({
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: 22,
      fontWeight: '800',
      fill: 0x1e2229,
      letterSpacing: 0.5,
    });
    const nameIndicStyle = new TextStyle({
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: 16,
      fontWeight: '700',
      fill: 0x353942,
    });
    const heroTitleStyle = new TextStyle({
      fontFamily: 'Georgia, serif',
      fontSize: 38,
      fontWeight: '700',
      fill: 0xf4ead4,
      letterSpacing: 3,
    });
    const stopMarkStyle = new TextStyle({
      fontFamily: 'system-ui, sans-serif',
      fontSize: 30,
      fontWeight: '900',
      fill: 0x14161a,
    });

    for (const st of sim.route.stations) {
      const bounds = getPlatformBounds(st);
      const startX = bounds.startM * PX_PER_M;
      const lenPx = bounds.lengthM * PX_PER_M;
      const centerX = st.gameplay_center_m * PX_PER_M;
      const roofCoverage = st.platforms[0]?.roof_coverage ?? 0.75;
      const roofLen = lenPx * roofCoverage;
      const roofStartX = centerX - roofLen / 2;

      const farSt = new Container();

      // Platform tiled back wall / hero station architecture (Churchgate, CSMT, Dadar, Bandra, Thane!)
      const backWall = new Graphics();
      if (st.hero_art === 'churchgate' || st.hero_art === 'csmt') {
        const isCsmt = st.hero_art === 'csmt';
        backWall.rect(startX - 180, platY - 375, lenPx + 240, 375).fill(isCsmt ? 0x8b6c5c : 0x9b7e66);
        backWall.rect(startX - 180, platY - 375, lenPx + 240, 26).fill(isCsmt ? 0x5c3e33 : 0x6e5440);
        for (let ax = startX - 100; ax < startX + lenPx; ax += 280) {
          backWall.roundRect(ax, platY - 265, 190, 265, 95).fill(0x4a3930);
          backWall.roundRect(ax + 12, platY - 252, 166, 252, 83).fill(0x2d2626);
          backWall.rect(ax + 24, platY - 170, 142, 170).fill({ color: 0xffdf9e, alpha: 0.14 });
        }
        const banner = new Graphics();
        banner.rect(centerX - 380, roofY - 82, 760, 62).fill(isCsmt ? 0x47232c : 0x263242);
        banner.rect(centerX - 380, roofY - 82, 760, 6).fill(0xd9a845);
        banner.rect(centerX - 380, roofY - 24, 760, 6).fill(0xd9a845);
        farSt.addChild(backWall, banner);

        const heroTitle = new Text({ text: isCsmt ? 'C. S. M. T.' : 'CHURCHGATE', style: heroTitleStyle });
        heroTitle.anchor.set(0.5);
        heroTitle.x = centerX;
        heroTitle.y = roofY - 50;
        farSt.addChild(heroTitle);

        if (sim.config.direction === 'down' && st.is_terminus) {
          const buf = new Graphics();
          buf.rect(180, -78, 120, 78).fill(0xb8292f);
          buf.rect(168, -62, 144, 18).fill(0xe6b832);
          buf.rect(300, -56, 46, 18).fill(0x2c3038);
          buf.circle(348, -47, 16).fill(0x1f2228);
          farSt.addChild(buf);
        }
      } else if (st.platforms[0]?.side === 'both') {
        // Large / interchange dual-platform hub wall with tall glass-and-tile bay aesthetic
        const wallCol = st.hero_art === 'bandra' ? 0xc8a484 : st.hero_art === 'dadar' ? 0xd2cbc2 : 0xd9d4c8;
        const dadoCol = st.hero_art === 'bandra' ? 0x7c3a2b : st.hero_art === 'thane' ? 0x2a5c72 : 0x6c3d4a;
        backWall.rect(startX, platY - 148, lenPx, 148).fill(wallCol);
        backWall.rect(startX, platY - 52, lenPx, 52).fill(dadoCol);
        backWall.rect(startX, platY - 56, lenPx, 5).fill(0xd9aa44);
        for (let wx = startX; wx < startX + lenPx; wx += 420) {
          backWall.rect(wx, platY - 148, 16, 148).fill(0x8e887d);
        }
        farSt.addChild(backWall);

        // Hanging glowing digital LED train indicator on large platforms!
        for (const ix of [centerX - 1100, centerX + 1100]) {
          const ind = new Graphics();
          ind.rect(ix - 2, roofY + 24, 4, 34).fill(0x2a2e36);
          ind.roundRect(ix - 82, roofY + 56, 164, 36, 4).fill(0x141820);
          ind.roundRect(ix - 82, roofY + 56, 164, 36, 4).stroke({ width: 2, color: 0x454e5c });
          farSt.addChild(ind);
          const indTxt = new Text({
            text: `${sim.service.destination_label}  ${sim.config.direction === 'down' ? 'PF 1' : 'PF 2'}`,
            style: new TextStyle({ fontFamily: 'ui-monospace, monospace', fontSize: 13, fontWeight: '800', fill: 0xffb838 }),
          });
          indTxt.anchor.set(0.5);
          indTxt.x = ix;
          indTxt.y = roofY + 74;
          farSt.addChild(indTxt);
        }
      } else {
        // Authentic Mumbai suburban tiled station back wall
        backWall.rect(startX, platY - 118, lenPx, 118).fill(0xd9d4c8);
        backWall.rect(startX, platY - 46, lenPx, 46).fill(0x7c4349);
        backWall.rect(startX, platY - 50, lenPx, 5).fill(0xd6a640);
        for (let wx = startX; wx < startX + lenPx; wx += 420) {
          backWall.rect(wx, platY - 118, 14, 118).fill(0x9f998d);
        }
        farSt.addChild(backWall);
      }

      // Platform raised concrete deck + safety coping edge
      const platEdge = new TilingSprite({
        texture: this.assets.platformEdge,
        width: lenPx,
        height: 74,
      });
      platEdge.x = startX;
      platEdge.y = platY;
      farSt.addChild(platEdge);

      // Platform steel support pillars
      for (let px = roofStartX + 48; px < roofStartX + roofLen - 24; px += 384) {
        const pillar = new Sprite(this.assets.platformPillar);
        pillar.x = px;
        pillar.y = roofY + 24;
        farSt.addChild(pillar);
      }

      // Corrugated steel roof canopy & lattice trusses
      const roof = new TilingSprite({
        texture: this.assets.platformRoofTile,
        width: roofLen,
        height: 64,
      });
      roof.x = roofStartX;
      roof.y = roofY;
      farSt.addChild(roof);

      // Spinning ceiling fans under roof canopy
      for (let fx = roofStartX + 190; fx < roofStartX + roofLen - 160; fx += 768) {
        const fan = new Graphics();
        fan.rect(-2, 0, 4, 22).fill(0x2d3238);
        fan.rect(-28, 20, 56, 5).fill(0xe4e2da);
        fan.x = fx;
        fan.y = roofY + 46;
        farSt.addChild(fan);
        this.ceilingFans.push(fan);
      }

      // Benches, tea/snack stall (original artwork), water tap
      for (let bx = startX + 380; bx < startX + lenPx - 360; bx += 1180) {
        const bench = new Sprite(this.assets.platformBench);
        bench.anchor.set(0.5, 1.0);
        bench.x = bx;
        bench.y = platY + 2;
        farSt.addChild(bench);
      }

      // Original tea & snack stall kiosk
      const stallX = centerX - 1800;
      if (stallX > startX + 200) {
        const stall = new Graphics();
        stall.rect(stallX, platY - 122, 168, 122).fill(0x2a5c5c);
        stall.rect(stallX - 8, platY - 134, 184, 16).fill(0xe6a83a);
        stall.rect(stallX + 12, platY - 96, 144, 52).fill(0x1f282c);
        stall.rect(stallX + 16, platY - 90, 136, 40).fill({ color: 0xffd788, alpha: 0.42 });
        stall.rect(stallX + 8, platY - 46, 152, 8).fill(0xb8c0c8);
        farSt.addChild(stall);
      }

      // Tri-lingual yellow station name boards (exact spec §3.5 & §7.5!)
      const boardPositions = [startX + lenPx * 0.22, centerX, startX + lenPx * 0.78];
      for (const bx of boardPositions) {
        const b = new Graphics();
        b.roundRect(bx - 160, platY - 154, 320, 74, 4).fill(0xf2bf2c);
        b.roundRect(bx - 160, platY - 154, 320, 74, 4).stroke({ width: 5, color: 0x1a1e24 });
        farSt.addChild(b);

        const en = new Text({ text: st.display_name.en.toUpperCase(), style: nameEnStyle });
        en.anchor.set(0.5);
        en.x = bx;
        en.y = platY - 132;
        farSt.addChild(en);

        const indic = new Text({
          text: `${st.display_name.hi}  •  ${st.display_name.mr}`,
          style: nameIndicStyle,
        });
        indic.anchor.set(0.5);
        indic.x = bx;
        indic.y = platY - 101;
        farSt.addChild(indic);
      }

      // Footbridges crossing above the station
      for (const fb of st.footbridges) {
        const fbx = centerX + fb.gameplay_offset_m * PX_PER_M;
        const deck = new Graphics();
        deck.rect(fbx - 95, roofY - 120, 190, 32).fill(0x465463);
        deck.rect(fbx - 95, roofY - 148, 190, 28).stroke({ width: 4, color: 0x2c3642 });
        deck.rect(fbx - 16, roofY - 88, 32, Math.abs(platY - (roofY - 88))).fill(0x3a4652);
        farSt.addChild(deck);
      }

      // Coach position indicators (12-car) & bright STOP MARK board (`S`)
      const stopMarkX = getStopMarkPosM(st, sim.rake, sim.config.direction) * PX_PER_M;
      const stopBoard = new Graphics();
      stopBoard.rect(stopMarkX - 3, platY - 220, 6, 220).fill(0x2a2e36);
      stopBoard.roundRect(stopMarkX - 28, platY - 236, 56, 56, 6).fill(0xffd02b);
      stopBoard.roundRect(stopMarkX - 28, platY - 236, 56, 56, 6).stroke({ width: 4, color: 0x1a1d22 });
      // Ground vertical laser-thin alignment guide chevron at stop mark
      stopBoard.rect(stopMarkX - 2, -8, 4, 62).fill(0xffd02b);
      farSt.addChild(stopBoard);

      const sLabel = new Text({ text: '12', style: stopMarkStyle });
      sLabel.anchor.set(0.5);
      sLabel.x = stopMarkX;
      sLabel.y = platY - 208;
      farSt.addChild(sLabel);

      // Sloped concrete platform END RAMPS + yellow/black safety railings for smooth transitions!
      const ramps = new Graphics();
      // Left approach ramp
      ramps.moveTo(startX - 240, 0).lineTo(startX, platY).lineTo(startX, 20).lineTo(startX - 240, 20).closePath().fill(0x5c5851);
      ramps.moveTo(startX - 240, -2).lineTo(startX, platY - 2).stroke({ width: 5, color: 0xe7b932 });
      // Right departure ramp
      ramps.moveTo(startX + lenPx, platY).lineTo(startX + lenPx + 240, 0).lineTo(startX + lenPx + 240, 20).lineTo(startX + lenPx, 20).closePath().fill(0x5c5851);
      ramps.moveTo(startX + lenPx, platY - 2).lineTo(startX + lenPx + 240, -2).stroke({ width: 5, color: 0xe7b932 });
      farSt.addChild(ramps);

      this.farPlatformsContainer.addChild(farSt);

      // NEAR PLATFORM (CUT AWAY strictly per spec §7.2: edge + yellow line + low furniture + sloped end ramps)
      if (st.platforms[0]?.side === 'both') {
        const nearSt = new Graphics();
        nearSt.moveTo(startX - 180, 96).lineTo(startX, 34).lineTo(startX, 126).lineTo(startX - 180, 126).closePath().fill(0x4b4741);
        nearSt.rect(startX, 34, lenPx, 10).fill(0xe7b932);
        nearSt.rect(startX, 44, lenPx, 82).fill(0x4b4741);
        nearSt.moveTo(startX + lenPx, 34).lineTo(startX + lenPx + 180, 96).lineTo(startX + lenPx + 180, 126).lineTo(startX + lenPx, 126).closePath().fill(0x4b4741);
        for (let x = startX; x < startX + lenPx; x += 64) {
          nearSt.rect(x, 38, 32, 6).fill(0xd6d2c8);
        }
        // Rich low near-side furniture (bollards, coach indicators, waste bins, low benches)
        // staying strictly BELOW train window height so the EMU stays crystal clear!
        for (let fx = startX + 360; fx < startX + lenPx - 360; fx += 920) {
          nearSt.rect(fx, 44, 62, 16).fill(0x5a4636); // low wooden bench top
          nearSt.rect(fx + 6, 60, 6, 10).fill(0x282d34);
          nearSt.rect(fx + 50, 60, 6, 10).fill(0x282d34);
          nearSt.roundRect(fx + 140, 32, 22, 28, 4).fill(0x2b6e58); // low green waste bin
          nearSt.rect(fx + 144, 34, 14, 4).fill(0x1b4638);
          nearSt.rect(fx + 320, 26, 10, 22).fill(0xe5b832); // safety bollard
          nearSt.rect(fx + 320, 34, 10, 5).fill(0x1d2026);
        }
        this.nearPlatformsContainer.addChild(nearSt);
      }
    }
  }

  private buildOverbridges(sim: GameSimulation): void {
    for (const ob of sim.section.overbridges) {
      const bx = ob.pos_m * PX_PER_M;
      const bw = ob.width_m * PX_PER_M;
      const g = new Graphics();
      const yDeck = -7.6 * PX_PER_M;
      g.rect(bx - bw / 2, yDeck, bw, 58).fill(0x454c56);
      g.rect(bx - bw / 2, yDeck - 28, bw, 28).fill(0x5b636e);
      g.rect(bx - bw / 2, yDeck - 34, bw, 6).fill(0xe5b832);
      g.rect(bx - bw / 2 + 12, yDeck + 58, 36, Math.abs(yDeck) - 36).fill(0x3a4048);
      g.rect(bx + bw / 2 - 48, yDeck + 58, 36, Math.abs(yDeck) - 36).fill(0x3a4048);
      this.overbridgesContainer.addChild(g);
    }
  }

  private createCoachVisual(coachDef: GameSimulation['rake']['coaches'][number], destLabel: string, isAi: boolean): CoachVisual {
    const W = 21.0 * PX_PER_M;
    const H = COACH_HEIGHT_M * PX_PER_M;
    const container = new Container();

    const key = `${coachDef.class}_${coachDef.cab_end ?? 'none'}_${coachDef.has_pantograph}`;
    const texSet = this.assets.coachShells.get(key) ?? this.assets.coachShells.get('GEN_none_false')!;

    // 1. Interior glow behind riders
    const interiorGlow = new Sprite(texSet.interiorGlow);
    interiorGlow.anchor.set(0.5, 1.0);
    interiorGlow.y = -24;
    container.addChild(interiorGlow);

    // 2. Wheels & Bogies (mounted under shell, grounded at y = 0 railhead)
    const wheels: Sprite[] = [];
    const bogieLeftX = -W * 0.34;
    const bogieRightX = W * 0.34;
    const bogieWheelOff = 44;

    for (const bx of [bogieLeftX, bogieRightX]) {
      for (const wx of [-bogieWheelOff, bogieWheelOff]) {
        const w = new Sprite(this.assets.wheel);
        w.anchor.set(0.5);
        w.x = bx + wx;
        w.y = -22;
        container.addChild(w);
        wheels.push(w);
      }
    }

    // Solid heavy bogies anchored seamlessly into chassis bolsters (y=-31, height=62 -> -62..0!)
    const bogieLeft = new Sprite(this.assets.bogie);
    bogieLeft.anchor.set(0.5, 0.5);
    bogieLeft.x = bogieLeftX;
    bogieLeft.y = -31;
    container.addChild(bogieLeft);

    const bogieRight = new Sprite(this.assets.bogie);
    bogieRight.anchor.set(0.5, 0.5);
    bogieRight.x = bogieRightX;
    bogieRight.y = -31;
    container.addChild(bogieRight);

    // 3. Body shell with punched-out windows & wide open doorways
    const shell = new Sprite(texSet.shell);
    shell.anchor.set(0.5, 1.0);
    shell.y = -24;
    if (isAi) {
      shell.tint = 0xbfd0e2; // slightly cooler tint to clearly distinguish the AI local ahead
    }
    container.addChild(shell);

    // Inter-coach rubber gangway bellows & coupler so the 12-car rake reads as one articulated train
    if (coachDef.cab_end !== 'front') {
      const gangway = new Graphics();
      gangway.rect(W / 2 - 4, -172, 24, 134).fill(0x23262c);
      gangway.rect(W / 2 - 2, -168, 20, 126).stroke({ width: 2, color: 0x383d46 });
      // Hydraulic coupler bar underneath
      gangway.rect(W / 2 - 4, -44, 28, 12).fill(0x3a3e46);
      container.addChild(gangway);
    }

    // Rear red tail marker lamp on AI train so players immediately spot a train ahead!
    if (isAi && coachDef.cab_end === 'back') {
      const tailLamp = new Graphics();
      tailLamp.circle(-W / 2 + 4, -88, 22).fill({ color: 0xff3b3b, alpha: 0.25 });
      tailLamp.circle(-W / 2 + 4, -88, 10).fill({ color: 0xff3b3b, alpha: 0.85 });
      tailLamp.circle(-W / 2 + 4, -88, 4.5).fill({ color: 0xffd6d6, alpha: 1.0 });
      container.addChild(tailLamp);
    }

    // 4. Articulated diamond/single-arm Pantograph reaching the 25 kV OHE wire!
    let pantoGraphics: Graphics | null = null;
    if (coachDef.has_pantograph) {
      pantoGraphics = new Graphics();
      const baseTopY = -24 - H + 12;
      const wireY = OHE_CONTACT_WIRE_Y_M * PX_PER_M;
      const midY = (baseTopY + wireY) / 2;
      pantoGraphics.moveTo(-26, baseTopY).lineTo(28, midY).lineTo(-18, wireY + 3).stroke({ width: 4, color: 0x3b4048 });
      pantoGraphics.moveTo(-22, baseTopY).lineTo(24, midY).stroke({ width: 2.5, color: 0x8b929d });
      // Copper contact panhead sliding cleanly along contact wire
      pantoGraphics.roundRect(-34, wireY - 2, 68, 6, 2).fill(0x282c33);
      pantoGraphics.rect(-24, wireY - 3, 48, 3).fill(0xc48b58);
      container.addChild(pantoGraphics);
    }

    // Bright glowing cab headlight beam positioned at the new brow headlight + lower marker height!
    // (Skip headlight beam cone on AI rear/trailing trains — they show glowing red tail lamps instead!)
    let headlightGlow: Graphics | null = null;
    let destText: Text | null = null;
    if (coachDef.cab_end) {
      if (!isAi) {
        headlightGlow = new Graphics();
        const endX = coachDef.cab_end === 'front' ? W / 2 - 2 : -W / 2 + 2;
        const dir = coachDef.cab_end === 'front' ? 1 : -1;
        headlightGlow
          .moveTo(endX, -158)
          .lineTo(endX + dir * 700, -210)
          .lineTo(endX + dir * 700, 12)
          .lineTo(endX, -138)
          .closePath()
          .fill({ color: 0xfff2c2, alpha: 0.14 });
        headlightGlow
          .moveTo(endX, -154)
          .lineTo(endX + dir * 340, -172)
          .lineTo(endX + dir * 340, -24)
          .lineTo(endX, -142)
          .closePath()
          .fill({ color: 0xfff6d6, alpha: 0.22 });
        headlightGlow.circle(endX, -149, 14).fill({ color: 0xfff0b0, alpha: 0.48 });
        headlightGlow.circle(endX, -149, 6).fill({ color: 0xffffff, alpha: 0.96 });
        container.addChild(headlightGlow);
      }

      const endX = coachDef.cab_end === 'front' ? W / 2 - 2 : -W / 2 + 2;
      const dir = coachDef.cab_end === 'front' ? 1 : -1;
      // Dedicated dark LED housing box neatly placed on cab side above motorman door
      const ledBox = new Graphics();
      ledBox.roundRect(endX - dir * 82 - 24, -172, 48, 17, 3).fill(0x11151b);
      ledBox.roundRect(endX - dir * 82 - 24, -172, 48, 17, 3).stroke({ width: 1.4, color: 0x38404d });
      container.addChild(ledBox);

      destText = new Text({
        text: destLabel,
        style: new TextStyle({
          fontFamily: 'ui-monospace, monospace',
          fontSize: 10,
          fontWeight: '800',
          fill: 0xffbe3d,
        }),
      });
      destText.anchor.set(0.5);
      destText.x = endX - dir * 82;
      destText.y = -163.5;
      container.addChild(destText);
    }

    return {
      container,
      interiorGlow,
      shell,
      bogieLeft,
      bogieRight,
      wheels,
      pantoGraphics,
      headlightGlow,
      destText,
    };
  }

  private buildTrains(sim: GameSimulation): void {
    // Player 12-car EMU rake
    for (const c of sim.rake.coaches) {
      const cv = this.createCoachVisual(c, sim.service.destination_label, false);
      this.playerTrainContainer.addChild(cv.container);
      this.playerCoaches.push(cv);
    }
    // Mount interior riders BETWEEN interior glow & shell? Putting them right over playerTrainContainer
    // with careful z-order: actually we insert interiorContainer into playerTrainContainer,
    // wait: since each coach has shell above interior, better to place interior riders in world-space
    // using a clean dedicated container right before shells, OR swap draw order!
    // Even simpler and ultra-fast: place player interiors behind a second shell pass? No, in PixiJS
    // we can simply put `this.crowd.interiorContainer` right in front of `playerTrainContainer`'s glow
    // by keeping 100% opaque windows? NO — our windows & doors are transparent! So let's keep `playerTrainContainer`
    // in TWO clean sub-layers: `playerInteriorLayer` -> `crowd.interiorContainer` -> `playerShellLayer`!
    this.playerTrainContainer.addChildAt(this.crowd.interiorContainer, this.playerTrainContainer.children.length);
    // Re-layer: move shells above interior riders cleanly using a dedicated parent container order:
    const backLayer = new Container();
    const frontLayer = new Container();
    this.playerTrainContainer.removeChildren();
    for (const cv of this.playerCoaches) {
      cv.container.removeChild(cv.interiorGlow);
      const glowWrap = new Container();
      glowWrap.addChild(cv.interiorGlow);
      // Store glowWrap reference via parent tracking
      (cv.interiorGlow as unknown as { __wrap: Container }).__wrap = glowWrap;
      backLayer.addChild(glowWrap);
      frontLayer.addChild(cv.container);
    }
    this.playerTrainContainer.addChild(backLayer);
    this.playerTrainContainer.addChild(this.crowd.interiorContainer);
    this.playerTrainContainer.addChild(frontLayer);

    // Busy peak-hour AI train fleet ahead (6 rakes pooled — packed at upcoming stations!)
    for (let t = 0; t < 6; t += 1) {
      const fleetRake: CoachVisual[] = [];
      for (const c of sim.rake.coaches) {
        const cv = this.createCoachVisual(c, sim.service.destination_label, true);
        cv.container.visible = false;
        this.aiTrainContainer.addChild(cv.container);
        fleetRake.push(cv);
      }
      this.aiFleetCoaches.push(fleetRake);
    }
  }

  private buildSignals(sim: GameSimulation): void {
    const idStyle = new TextStyle({
      fontFamily: 'ui-monospace, monospace',
      fontSize: 13,
      fontWeight: '800',
      fill: 0x16181c,
    });

    for (const sig of sim.signals) {
      const c = new Container();
      c.x = sig.def.pos_m * PX_PER_M;
      c.y = 8;

      const mast = new Sprite(this.assets.signalMast);
      mast.anchor.set(0.5, 1.0);
      c.addChild(mast);

      // Plate showing signal ID
      const plate = new Graphics();
      plate.rect(-24, -128, 48, 22).fill(0xebe9e0);
      plate.rect(-24, -128, 48, 22).stroke({ width: 2, color: 0x20242c });
      c.addChild(plate);
      const lbl = new Text({ text: sig.def.id, style: idStyle });
      lbl.anchor.set(0.5);
      lbl.y = -117;
      c.addChild(lbl);

      const makeLens = (yOff: number) => {
        const g = new Graphics();
        g.y = yOff;
        c.addChild(g);
        return g;
      };

      const sv: SignalVisual = {
        id: sig.def.id,
        container: c,
        lenses: {
          topYellow: makeLens(-213),
          green: makeLens(-197),
          midYellow: makeLens(-181),
          red: makeLens(-165),
        },
        lastAspect: null,
      };
      this.paintSignalLenses(sv, sig.aspect);
      this.signalsContainer.addChild(c);
      this.signalVisuals.push(sv);
    }
  }

  private paintSignalLenses(sv: SignalVisual, aspect: SignalAspect): void {
    if (sv.lastAspect === aspect) return;
    sv.lastAspect = aspect;

    const draw = (g: Graphics, active: boolean, color: number) => {
      g.clear();
      if (active) {
        g.circle(0, 0, 18).fill({ color, alpha: 0.24 });
        g.circle(0, 0, 11).fill({ color, alpha: 0.45 });
        g.circle(0, 0, 6.2).fill(color);
        g.circle(-1.5, -1.5, 2.2).fill({ color: 0xffffff, alpha: 0.72 });
      } else {
        g.circle(0, 0, 5.4).fill(0x282b30);
      }
    };

    draw(sv.lenses.topYellow, aspect === 'double_yellow', 0xffc629);
    draw(sv.lenses.green, aspect === 'green', 0x26e878);
    draw(sv.lenses.midYellow, aspect === 'double_yellow' || aspect === 'single_yellow', 0xffc629);
    draw(sv.lenses.red, aspect === 'red', 0xff3b3b);
  }

  private buildForegroundFurniture(sim: GameSimulation): void {
    const labelStyle = new TextStyle({
      fontFamily: 'ui-monospace, monospace',
      fontSize: 16,
      fontWeight: '800',
      fill: 0x16181c,
    });
    const worldPx = sim.section.world_length_m * PX_PER_M;

    // Speed boards along the line
    for (const seg of sim.section.speed_limits) {
      const x = seg.from_m * PX_PER_M + 120;
      const g = new Container();
      g.x = x;
      g.y = 28;
      const board = new Graphics();
      board.rect(-2, -62, 4, 62).fill(0x454a52);
      board.circle(0, -68, 22).fill(0xf5e049);
      board.circle(0, -68, 22).stroke({ width: 4, color: 0x1d2026 });
      g.addChild(board);
      const t = new Text({ text: `${seg.limit_kmh}`, style: labelStyle });
      t.anchor.set(0.5);
      t.y = -68;
      g.addChild(t);
      this.fgPolesContainer.addChild(g);
      this.fgPosts.push(g);
    }

    // Km posts every 500m
    for (let m = 500; m < sim.section.world_length_m; m += 500) {
      const g = new Container();
      g.x = m * PX_PER_M;
      g.y = 42;
      const post = new Graphics();
      post.roundRect(-18, -32, 36, 36, 4).fill(0xebe7dd);
      post.rect(-18, -32, 36, 8).fill(0x28303b);
      g.addChild(post);
      const t = new Text({
        text: `${(m / 1000).toFixed(1)}`,
        style: new TextStyle({ fontFamily: 'ui-monospace, monospace', fontSize: 12, fontWeight: '800', fill: 0x1a1c20 }),
      });
      t.anchor.set(0.5);
      t.y = -11;
      g.addChild(t);
      this.fgPolesContainer.addChild(g);
      this.fgPosts.push(g);
    }

    // Subtle track marker at end of world
    void worldPx;
  }

  private buildSparkPool(): void {
    for (let i = 0; i < 36; i += 1) {
      const g = new Graphics();
      g.circle(0, 0, 2.5).fill(0xe4f4ff);
      g.visible = false;
      this.sparksContainer.addChild(g);
      this.sparks.push({ g, vx: 0, vy: 0, life: 0, maxLife: 0.2 });
    }
  }

  private buildCrashDustPool(): void {
    for (let i = 0; i < 28; i += 1) {
      const g = new Graphics();
      g.circle(0, 0, 14 + (i % 4) * 5).fill({ color: 0xbcb6ac, alpha: 0.55 });
      g.visible = false;
      this.crashDustContainer.addChild(g);
      this.crashDustPool.push({ g, vx: 0, vy: 0, life: 0, maxLife: 0.9 });
    }
  }

  private buildDebrisAndFirePools(): void {
    // 1. Tumbling broken metal / yellow cab / glass shards
    const colors = [0xe8b92e, 0x8d307c, 0xd8d5ce, 0xc8e4f5, 0x2c3038, 0xb8292f];
    for (let i = 0; i < 48; i += 1) {
      const g = new Graphics();
      const c = colors[i % colors.length];
      if (i % 3 === 0) {
        g.moveTo(-6, -4).lineTo(8, -2).lineTo(4, 6).lineTo(-4, 5).closePath().fill(c);
      } else {
        g.rect(-7, -3, 14, 6).fill(c);
      }
      g.visible = false;
      this.debrisContainer.addChild(g);
      this.debrisPool.push({ g, vx: 0, vy: 0, rotVel: 0, life: 0, maxLife: 2.5, groundY: 4 + (i % 5) * 4 });
    }

    // 2. Layered flickering fire tongues anchored on crumpled cab contact zone
    for (let i = 0; i < 18; i += 1) {
      const g = new Graphics();
      const isCore = i % 3 === 0;
      const col = isCore ? 0xfff08a : i % 2 === 0 ? 0xff922b : 0xe03131;
      const r = isCore ? 12 : 18 + (i % 4) * 5;
      g.moveTo(-r * 0.7, 0).quadraticCurveTo(0, -r * 2.5, r * 0.7, 0).closePath().fill({ color: col, alpha: isCore ? 0.92 : 0.76 });
      g.visible = false;
      this.fireContainer.addChild(g);
      this.fireTongues.push({
        g,
        offsetX: (i - 9) * 14,
        baseY: -48 - (i % 4) * 24,
        phase: i * 1.15,
      });
    }

    // 3. Billowing dark charcoal smoke puffs rising from the fire
    for (let i = 0; i < 36; i += 1) {
      const g = new Graphics();
      g.circle(0, 0, 20 + (i % 5) * 7).fill({ color: i % 3 === 0 ? 0x262930 : 0x3b3f47, alpha: 0.62 });
      g.visible = false;
      this.smokeContainer.addChild(g);
      this.smokePuffs.push({ g, vx: 0, vy: 0, life: 0, maxLife: 2.8 });
    }

    // 4. Panicked rushing commuter pool (burst out of open doorways away from wreck — zero gore!)
    for (let i = 0; i < 32; i += 1) {
      const variantIdx = i % this.assets.people.length;
      const s = new Sprite(this.assets.people[variantIdx].walkFrames[0]);
      s.anchor.set(0.5, 1.0);
      s.visible = false;
      this.evacPeopleContainer.addChild(s);
      this.evacRunners.push({
        s,
        variantIdx,
        vx: 0,
        phase: (i * 0.8) % 8,
        active: false,
      });
    }
  }

  private spawnCollisionBurst(contactX: number, debrisCount = 42, evacuate = true): void {
    // Sparks explosion
    for (let i = 0; i < 36; i += 1) {
      this.spawnSpark(contactX, -88 + (Math.random() - 0.5) * 44);
    }
    // Billowing concrete/dust puff cloud
    for (const d of this.crashDustPool) {
      d.life = 0.85 + Math.random() * 0.65;
      d.maxLife = d.life;
      d.g.x = contactX + (Math.random() - 0.5) * 56;
      d.g.y = -40 - Math.random() * 100;
      d.vx = (Math.random() - 0.5) * 160;
      d.vy = -30 - Math.random() * 120;
      d.g.scale.set(0.75 + Math.random() * 0.7);
      d.g.visible = true;
    }
    // Flying broken metal, yellow cab pieces & shattered glass!
    for (let i = 0; i < Math.min(debrisCount, this.debrisPool.length); i += 1) {
      const p = this.debrisPool[i];
      p.life = 2.6 + Math.random() * 2.2;
      p.maxLife = p.life;
      p.g.x = contactX + (Math.random() - 0.5) * 48;
      p.g.y = -88 - Math.random() * 68;
      p.vx = (Math.random() - 0.5) * 440;
      p.vy = -120 - Math.random() * 340;
      p.rotVel = (Math.random() - 0.5) * 14;
      p.g.visible = true;
      p.g.alpha = 1;
    }
    // Evacuating rushing commuters sprinting away from both trains!
    if (evacuate) {
      for (let i = 0; i < this.evacRunners.length; i += 1) {
        const r = this.evacRunners[i];
        const runLeft = i < this.evacRunners.length / 2;
        const doorSpread = (i % 8) * 110;
        r.s.x = contactX + (runLeft ? -140 - doorSpread : 140 + doorSpread);
        r.s.y = -6 + (i % 3) * 8;
        r.vx = (runLeft ? -1 : 1) * (95 + Math.random() * 90);
        r.s.scale.set(runLeft ? -0.95 : 0.95, 0.95);
        r.s.visible = true;
        r.active = true;
      }
    }
  }

  private buildRainPool(): void {
    const rand = mulberry32(888);
    for (let i = 0; i < 160; i += 1) {
      this.rainDrops.push({
        x: rand() * 2000,
        y: rand() * 1200,
        speed: 580 + rand() * 340,
        len: 14 + rand() * 18,
      });
    }
  }

  private spawnSpark(x: number, y: number): void {
    for (const s of this.sparks) {
      if (s.life <= 0) {
        s.life = 0.14 + Math.random() * 0.12;
        s.maxLife = s.life;
        s.g.x = x;
        s.g.y = y;
        s.vx = (Math.random() - 0.5) * 260;
        s.vy = -40 + Math.random() * 190;
        s.g.visible = true;
        return;
      }
    }
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
    this.app.renderer.resize(this.width, this.height);

    // Compute ONE uniform world scale tailored cleanly for Desktop, Portrait Phone, AND Landscape Phone!
    const isShortLandscape = this.height <= 500;
    const targetMetersVisibleVertically = isShortLandscape ? 9.8 : this.width < 700 ? 11.2 : 12.2;
    const rawScale = this.height / (targetMetersVisibleVertically * PX_PER_M);
    this.worldScale = Math.max(0.32, Math.min(0.68, rawScale));
    this.worldRoot.scale.set(this.worldScale, this.worldScale);

    // Position railhead cleanly above bottom cab console (extra clearance on short landscape phones!)
    this.railHeadScreenY = Math.round(this.height * (isShortLandscape ? 0.68 : this.width < 700 ? 0.66 : 0.72));
    this.worldRoot.y = this.railHeadScreenY;

    // Solid embankment ground apron under the ballast so mid-city buildings never show beneath rails
    this.groundApron.clear();
    this.groundApron.rect(-20000, 62, 400000, 1400).fill(0x21201f);

    if (this.simRef) {
      this.rebuildBackdrop(this.simRef.config.timeOfDay, this.simRef.config.weather);
    }
  }

  public render(sim: GameSimulation, dt: number): void {
    if (!this.initialized) return;
    this.animTimeS += dt;
    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    this.rebuildBackdrop(sim.config.timeOfDay, sim.config.weather);

    // Smooth camera tracking keeping the leading cab heroically framed at 46-58% viewport width
    // so the front coach, interior riders, pantograph sparks AND forward signals are always visible!
    const dirSign = sim.getDirectionSign();
    const targetCamX = sim.physics.frontPosM * PX_PER_M;
    this.cameraX += (targetCamX - this.cameraX) * (1 - Math.exp(-dt * 12));

    const speedRatio = Math.min(1, sim.physics.speedMps / 25);
    const cabAnchorFrac = dirSign > 0
      ? 0.56 - speedRatio * 0.1
      : 0.44 + speedRatio * 0.1;

    // Subtle damped camera shake during SPAD warning or train-to-train collision!
    const shakeAmt = sim.cameraShake * 18;
    const shakeX = shakeAmt > 0.2 ? (Math.sin(this.animTimeS * 68) * shakeAmt) : 0;
    const shakeY = shakeAmt > 0.2 ? (Math.cos(this.animTimeS * 54) * shakeAmt * 0.7) : 0;

    this.worldRoot.x = this.width * cabAnchorFrac - this.cameraX * this.worldScale + shakeX;
    this.worldRoot.y = this.railHeadScreenY + shakeY;

    // Trigger burst VFX on fresh collision contact (or clear pools on restart!)
    if (sim.lastCollisionContactPosM !== null && sim.lastCollisionContactPosM !== this.lastContactTriggered) {
      this.lastContactTriggered = sim.lastCollisionContactPosM;
      this.spawnCollisionBurst(sim.lastCollisionContactPosM * PX_PER_M, sim.crashDebrisCount, sim.evacuateActive);
    } else if (sim.lastCollisionContactPosM === null && this.lastContactTriggered !== null) {
      this.lastContactTriggered = null;
      for (const f of this.fireTongues) f.g.visible = false;
      for (const s of this.smokePuffs) { s.life = 0; s.g.visible = false; }
      for (const p of this.debrisPool) { p.life = 0; p.g.visible = false; }
      for (const r of this.evacRunners) { r.active = false; r.s.visible = false; }
    }

    // Impact flash & Parsik Tunnel ambient darkness overlay
    this.impactFlashOverlay.clear();
    if (sim.inTunnel) {
      this.impactFlashOverlay
        .rect(0, 0, this.width, this.height)
        .fill({ color: 0x06080c, alpha: 0.48 });
    }
    if (sim.impactFlash > 0.01) {
      this.impactFlashOverlay
        .rect(0, 0, this.width, this.height)
        .fill({ color: 0xffd2a8, alpha: sim.impactFlash * 0.36 });
    }

    // Visible world bounds for strict frustum culling
    const viewLeftPx = -this.worldRoot.x / this.worldScale;
    const viewRightPx = viewLeftPx + this.width / this.worldScale;
    const viewW = viewRightPx - viewLeftPx;

    // Keep ground apron covering full viewport seamlessly
    this.groundApron.x = viewLeftPx - 400;

    // Scroll clouds & SEAMLESS periodic skyline (exact tile period modulo -> ZERO pop/teleport!)
    for (const c of this.clouds) {
      c.x -= c.speed * dt;
      if (c.x < -260) c.x = this.width + 260;
      c.g.x = c.x;
    }
    this.farSkylineLayer.x = -(((this.cameraX * 0.04) % this.farParallaxPeriod) + this.farParallaxPeriod) % this.farParallaxPeriod;
    this.midBuildingsLayer.x = -(((this.cameraX * 0.14) % this.midParallaxPeriod) + this.midParallaxPeriod) % this.midParallaxPeriod;
    this.midTreesContainer.x = this.midBuildingsLayer.x;

    // TRUE 1:1 WORLD-LOCKED TRACK BED & SLEEPERS SCROLLING (generous overscan -> never cuts off!)
    const trackLeftPx = Math.floor(viewLeftPx) - 1024;
    const trackWidthPx = Math.max(Math.ceil(viewW) + 2048, 5200);
    this.trackBedTile.x = trackLeftPx;
    this.trackBedTile.width = trackWidthPx;
    this.trackBedTile.tilePosition.x = -trackLeftPx;

    this.farTrackBedTile.x = trackLeftPx;
    this.farTrackBedTile.width = trackWidthPx;
    this.farTrackBedTile.tilePosition.x = -trackLeftPx * 0.96;

    // Cull OHE masts with generous margin so nothing pops at screen edge
    for (const mast of this.oheMasts) {
      mast.visible = mast.x >= viewLeftPx - 720 && mast.x <= viewRightPx + 720;
    }

    // Cull foreground speed/km boards with generous margin
    for (const post of this.fgPosts) {
      post.visible = post.x >= viewLeftPx - 720 && post.x <= viewRightPx + 720;
    }

    // Spin ceiling fans under platform roofs
    const fanScale = Math.cos(this.animTimeS * 8.5);
    for (const fan of this.ceilingFans) {
      fan.scale.x = fanScale;
    }

    // Update signals & cull with generous margin
    for (let i = 0; i < this.signalVisuals.length; i += 1) {
      const sv = this.signalVisuals[i];
      const st = sim.signals[i];
      if (!st) continue;
      const vis = sv.container.x >= viewLeftPx - 720 && sv.container.x <= viewRightPx + 720;
      sv.container.visible = vis;
      if (vis) {
        this.paintSignalLenses(sv, st.aspect);
      }
    }

    // Update player 12-car EMU train (culling offscreen coaches!)
    // Always orient coach 11 (front aerodynamic cab, facing right) at the Down lead end
    // and coach 0 (back cab, facing left) at the Up lead end!
    const coachStepPx = (sim.rake.coach_length_m + sim.rake.coach_gap_m) * PX_PER_M;
    const coachHalfPx = (sim.rake.coach_length_m * PX_PER_M) / 2;
    const minEndPx = Math.min(sim.physics.frontPosM, sim.physics.rearPosM) * PX_PER_M;
    const bouncePx = sim.physics.jointBounceM * PX_PER_M;
    const pal = getLightingPalette(sim.config.timeOfDay, sim.config.weather);
    const showHeadlightDown = dirSign > 0;

    for (let i = 0; i < this.playerCoaches.length; i += 1) {
      const cv = this.playerCoaches[i];
      const cCenterPx = minEndPx + i * coachStepPx + coachHalfPx;
      const vis = cCenterPx + coachHalfPx >= viewLeftPx - 160 && cCenterPx - coachHalfPx <= viewRightPx + 160;

      cv.container.visible = vis;
      const glowWrap = (cv.interiorGlow as unknown as { __wrap: Container }).__wrap;
      glowWrap.visible = vis;

      if (!vis) continue;

      cv.container.x = cCenterPx;
      cv.container.y = 0;
      const orderFromFront = showHeadlightDown ? (this.playerCoaches.length - 1 - i) : i;
      const isLeadingCoach = orderFromFront === 0;
      cv.container.rotation = isLeadingCoach
        ? sim.cabPitchRad * dirSign
        : (sim.coachShockAngles[orderFromFront] ?? 0) * dirSign;
      // Visually squeeze/crumple the leading front cab on impact + subtle scorch darken!
      if (isLeadingCoach && sim.crushRatio > 0.01) {
        cv.container.scale.x = Math.max(0.84, 1 - sim.crushRatio);
        cv.shell.tint = sim.crashFireIntensity > 0.3 ? 0xa3958e : 0xd0c8c2;
      } else {
        cv.container.scale.x = 1;
        cv.shell.tint = orderFromFront === 1 && sim.crashFireIntensity > 0.4 ? 0xcac0ba : 0xffffff;
      }
      cv.shell.y = -24 + bouncePx;
      cv.bogieLeft.y = -31 + bouncePx * 0.35;
      cv.bogieRight.y = -31 + bouncePx * 0.35;

      glowWrap.x = cCenterPx;
      glowWrap.y = bouncePx;
      cv.interiorGlow.alpha = pal.lightsOn ? 1.0 : 0.72;

      for (const w of cv.wheels) {
        w.rotation = sim.physics.wheelAngleRad;
      }

      if (cv.headlightGlow) {
        const isLeadingCab = (i === this.playerCoaches.length - 1 && showHeadlightDown) || (i === 0 && !showHeadlightDown);
        cv.headlightGlow.visible = isLeadingCab;
        cv.headlightGlow.alpha = pal.lightsOn ? 1.0 : 0.55;
      }

      // Pantograph spark effect in monsoon or rapid power acceleration!
      if (cv.pantoGraphics && sim.physics.speedMps > 2.5) {
        const sparkChance = sim.config.weather === 'monsoon' ? 0.22 : 0.015;
        if (sim.controls.powerNotch > 1 && Math.random() < sparkChance) {
          this.spawnSpark(cCenterPx, OHE_CONTACT_WIRE_Y_M * PX_PER_M + 2);
        }
      }
    }

    // Update ALL active AI trains in fleet ahead (includes post-impact longitudinal jolt oscillation!)
    this.aiTrainContainer.visible = true;
    for (let t = 0; t < this.aiFleetCoaches.length; t += 1) {
      const fleetRake = this.aiFleetCoaches[t];
      const ai = sim.aiTrains[t];
      if (!ai || !ai.active) {
        for (const cv of fleetRake) cv.container.visible = false;
        continue;
      }
      const aiMinPx = (Math.min(ai.frontPosM, ai.rearPosM) + ai.joltOffsetM) * PX_PER_M;
      for (let i = 0; i < fleetRake.length; i += 1) {
        const cv = fleetRake[i];
        const cCenterPx = aiMinPx + i * coachStepPx + coachHalfPx;
        const vis = cCenterPx + coachHalfPx >= viewLeftPx - 420 && cCenterPx - coachHalfPx <= viewRightPx + 420;
        cv.container.visible = vis;
        if (vis) {
          cv.container.x = cCenterPx;
          for (const w of cv.wheels) w.rotation = ai.wheelAngleRad;
        }
      }
    }

    // Update crash dust, tumbling debris, flickering FIRE, rising smoke plume & rushing commuters!
    for (const d of this.crashDustPool) {
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.g.visible = false;
        continue;
      }
      d.g.x += d.vx * dt;
      d.g.y += d.vy * dt;
      d.vx *= 0.96;
      d.vy *= 0.96;
      const ratio = d.life / d.maxLife;
      d.g.alpha = ratio * 0.55;
      d.g.scale.set(0.9 + (1 - ratio) * 1.1);
    }

    for (const p of this.debrisPool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.g.visible = false;
        continue;
      }
      p.g.x += p.vx * dt;
      p.g.y += p.vy * dt;
      p.vy += 680 * dt;
      if (p.g.y >= p.groundY) {
        p.g.y = p.groundY;
        p.vy *= -0.34;
        p.vx *= 0.72;
        p.rotVel *= 0.6;
      }
      p.g.rotation += p.rotVel * dt;
      p.g.alpha = Math.min(1, p.life * 0.85);
    }

    // Active flickering FIRE & billowing dark charcoal smoke ANCHORED RIGHT ON THE CRUMPLED FRONT CAB!
    // (Stays visibly burning wherever the train slides AND throughout View Scene inspection!)
    if (sim.crashFireIntensity > 0.05) {
      const fxBase = (sim.physics.frontPosM - dirSign * 1.4) * PX_PER_M;
      for (const f of this.fireTongues) {
        f.g.visible = true;
        f.g.x = fxBase + f.offsetX * (0.65 + sim.crashFireIntensity * 0.55);
        f.g.y = f.baseY - 12;
        const flick = 0.8 + Math.abs(Math.sin(this.animTimeS * 14 + f.phase)) * 0.95;
        f.g.scale.set(0.95 + sim.crashFireIntensity * 0.65, flick * (0.75 + sim.crashFireIntensity * 1.05));
      }
      this.smokeSpawnAccum += dt;
      if (this.smokeSpawnAccum > 0.08) {
        this.smokeSpawnAccum = 0;
        for (const sp of this.smokePuffs) {
          if (sp.life <= 0) {
            sp.life = 2.2 + Math.random() * 1.4;
            sp.maxLife = sp.life;
            sp.g.x = fxBase + (Math.random() - 0.5) * 95;
            sp.g.y = -115 - Math.random() * 55;
            sp.vx = -24 + (Math.random() - 0.5) * 44;
            sp.vy = -85 - Math.random() * 68;
            sp.g.scale.set(0.75);
            sp.g.visible = true;
            break;
          }
        }
      }
    } else {
      for (const f of this.fireTongues) f.g.visible = false;
    }

    for (const sp of this.smokePuffs) {
      if (sp.life <= 0) continue;
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.g.visible = false;
        continue;
      }
      sp.g.x += sp.vx * dt;
      sp.g.y += sp.vy * dt;
      sp.vx += 8 * dt;
      const ratio = sp.life / sp.maxLife;
      sp.g.alpha = ratio * 0.58;
      sp.g.scale.set(0.65 + (1 - ratio) * 2.2);
    }

    // Evacuating rushing commuters sprinting away from the wreck (8-frame walk/run cycle!)
    for (const r of this.evacRunners) {
      if (!r.active) continue;
      r.s.x += r.vx * dt;
      r.phase = (r.phase + dt * 15) % 8;
      r.s.texture = this.assets.people[r.variantIdx].walkFrames[Math.floor(r.phase)];
    }

    // Update pooled 350+ commuters (platform + swaying interior riders)
    const { visiblePeople } = this.crowd.update(dt, sim, viewLeftPx, viewRightPx, bouncePx);
    this.visiblePeopleCount = visiblePeople;

    // Update sparks particle pool
    for (const s of this.sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.g.visible = false;
        continue;
      }
      s.g.x += s.vx * dt;
      s.g.y += s.vy * dt;
      s.vy += 420 * dt;
      s.g.alpha = s.life / s.maxLife;
    }

    // Render pooled monsoon rain streaks in a SINGLE batched stroke call for smooth 60 fps!
    this.weatherLayer.clear();
    if (sim.config.weather === 'monsoon') {
      const windX = -140 - sim.physics.speedMps * 9;
      for (const d of this.rainDrops) {
        d.x += windX * dt;
        d.y += d.speed * dt;
        if (d.y > this.height + 20) {
          d.y = -20;
          d.x = Math.random() * (this.width + 260);
        }
        if (d.x < -120) d.x = this.width + 80;
        this.weatherLayer.moveTo(d.x, d.y).lineTo(d.x + windX * 0.028, d.y + d.len);
      }
      this.weatherLayer.stroke({ width: 1.4, color: 0xcbe0f4, alpha: 0.4 });
    }
  }

  public destroy(): void {
    this.crowd?.destroy();
    this.assets?.destroy();
    this.app?.destroy(true);
  }
}
