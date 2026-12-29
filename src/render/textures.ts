import { Texture } from 'pixi.js';
import { PX_PER_M } from '../core/constants';
import type { CoachDefinition } from '../core/types';

export interface CoachTextureSet {
  shell: Texture;
  interiorGlow: Texture;
}

export interface PersonVariantTextures {
  walkFrames: Texture[]; // 8-frame strict side-profile walk cycle
  idle: Texture;
  rider: Texture; // standing holding pole / compact side silhouette
  archetype: string;
}

export interface BakedAssetBank {
  coachShells: Map<string, CoachTextureSet>;
  bogie: Texture;
  wheel: Texture;
  trackBed: Texture;
  ballastFar: Texture;
  oheMast: Texture;
  platformEdge: Texture;
  platformPillar: Texture;
  platformRoofTile: Texture;
  platformBench: Texture;
  signalMast: Texture;
  people: PersonVariantTextures[];
  treePalm: Texture;
  treeBanyan: Texture;
  destroy: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function textureFromCanvas(canvas: HTMLCanvasElement): Texture {
  const tex = Texture.from(canvas);
  tex.source.scaleMode = 'linear';
  return tex;
}

/**
 *Deterministic PRNG for reproducible weathering, rivets, and commuter styles.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Bakes a high-detail orthographic side elevation of a Mumbai suburban EMU coach
 * strictly at 48 px = 1 m (1008 x 192 px).
 * Windows & open doorways are punched transparent so interior riders and cab lights show through!
 */
function bakeCoachShell(
  coachClass: CoachDefinition['class'],
  cabEnd: 'front' | 'back' | null,
  hasPantographBase: boolean
): CoachTextureSet {
  const W = Math.round(21.0 * PX_PER_M); // 1008
  const H = Math.round(4.02 * PX_PER_M); // 193
  const [canvas, ctx] = makeCanvas(W, H);

  // Subtle rounded roof profile & underframe coordinates
  const roofTop = 10;
  const bodyTop = 28;
  const bodyBottom = 152;
  const skirtBottom = 166;

  // 1. Roof curved sheet metal with corrugations and vents
  const roofGrad = ctx.createLinearGradient(0, roofTop, 0, bodyTop + 6);
  roofGrad.addColorStop(0, '#c8ccd2');
  roofGrad.addColorStop(0.35, '#9ea5ae');
  roofGrad.addColorStop(0.85, '#6d747e');
  roofGrad.addColorStop(1, '#4c525b');
  ctx.fillStyle = roofGrad;
  ctx.beginPath();
  ctx.moveTo(8, bodyTop + 2);
  ctx.quadraticCurveTo(22, roofTop, 56, roofTop);
  ctx.lineTo(W - 56, roofTop);
  ctx.quadraticCurveTo(W - 22, roofTop, W - 8, bodyTop + 2);
  ctx.closePath();
  ctx.fill();

  // Roof resistor/AC cowls
  ctx.fillStyle = '#737a84';
  const cowlPositions = hasPantographBase ? [130, 310, 690, 845] : [180, 480, 770];
  for (const cx of cowlPositions) {
    ctx.fillRect(cx, roofTop - 6, 42, 8);
    ctx.fillStyle = '#535963';
    ctx.fillRect(cx + 3, roofTop - 4, 36, 3);
    ctx.fillStyle = '#737a84';
  }
  if (hasPantographBase) {
    ctx.fillStyle = '#595f68';
    ctx.fillRect(W * 0.5 - 58, roofTop - 7, 116, 10);
    ctx.fillStyle = '#9aa1aa';
    ctx.fillRect(W * 0.5 - 48, roofTop - 9, 10, 6);
    ctx.fillRect(W * 0.5 + 38, roofTop - 9, 10, 6);
  }

  // 2. Main body shell — original cream & royal purple/maroon Mumbai local livery
  const bodyGrad = ctx.createLinearGradient(0, bodyTop, 0, bodyBottom);
  bodyGrad.addColorStop(0, '#eef0ec');
  bodyGrad.addColorStop(0.18, '#e3e4de');
  bodyGrad.addColorStop(0.58, '#d6d4cc');
  bodyGrad.addColorStop(1, '#c3beb4');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(6, bodyTop, W - 12, bodyBottom - bodyTop);

  // Upper royal purple-indigo fascia band
  const primaryBand = coachClass === 'FIRST' ? '#7a1f36' : '#532d6f';
  const accentBand = coachClass === 'LADIES' ? '#d96b38' : coachClass === 'FIRST' ? '#c89b3c' : '#8e2d56';
  ctx.fillStyle = primaryBand;
  ctx.fillRect(6, bodyTop, W - 12, 13);

  // Mid waist livery band
  const waistY = 104;
  const waistGrad = ctx.createLinearGradient(0, waistY, 0, bodyBottom);
  waistGrad.addColorStop(0, primaryBand);
  waistGrad.addColorStop(0.7, coachClass === 'FIRST' ? '#5e1628' : '#3d2054');
  waistGrad.addColorStop(1, '#2b193a');
  ctx.fillStyle = waistGrad;
  ctx.fillRect(6, waistY, W - 12, bodyBottom - waistY);

  // Crisp accent pinstripe
  ctx.fillStyle = accentBand;
  ctx.fillRect(6, waistY - 5, W - 12, 5);
  ctx.fillRect(6, bodyBottom - 7, W - 12, 4);

  // Subtle horizontal metallic sheen & rain gutter
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillRect(6, bodyTop + 13, W - 12, 2);
  ctx.fillStyle = 'rgba(25,28,36,0.28)';
  ctx.fillRect(6, bodyTop - 1, W - 12, 3);

  // Diagonal safety/ladies stripe cue beside doorways
  if (coachClass === 'LADIES') {
    ctx.save();
    ctx.beginPath();
    ctx.rect(6, bodyTop + 13, W - 12, waistY - bodyTop - 18);
    ctx.clip();
    ctx.fillStyle = 'rgba(217, 107, 56, 0.22)';
    for (let x = 0; x < W; x += 26) {
      ctx.fillRect(x, waistY - 24, 12, 16);
    }
    ctx.restore();
  }

  // Class badge plates near ends (original typography, zero logos)
  const label = coachClass === 'LADIES' ? 'L' : coachClass === 'FIRST' ? 'I' : coachClass === 'LUGGAGE' ? 'V' : 'II';
  for (const bx of [54, W - 82]) {
    ctx.fillStyle = coachClass === 'FIRST' ? '#a62639' : coachClass === 'LADIES' ? '#c95c2b' : '#2d3142';
    ctx.fillRect(bx, waistY + 11, 28, 22);
    ctx.strokeStyle = '#ece6d4';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 0.5, waistY + 11.5, 27, 21);
    ctx.fillStyle = '#f6f2e8';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 14, waistY + 23);
  }

  // Subtle vertical panel seams & rivets
  ctx.fillStyle = 'rgba(35,32,42,0.12)';
  for (let x = 42; x < W - 40; x += 48) {
    ctx.fillRect(x, bodyTop, 1, bodyBottom - bodyTop);
  }

  // Lower skirt & underframe equipment boxes
  ctx.fillStyle = '#2c2f36';
  ctx.fillRect(10, bodyBottom, W - 20, skirtBottom - bodyBottom);
  ctx.fillStyle = '#1e2127';
  const boxSpecs = [
    [225, 68, 22],
    [310, 92, 24],
    [422, 150, 26],
    [594, 118, 24],
    [728, 72, 22],
  ];
  for (const [bx, bw, bh] of boxSpecs) {
    ctx.fillRect(bx, bodyBottom, bw, bh);
    ctx.fillStyle = '#383d46';
    ctx.fillRect(bx + 3, bodyBottom + 3, bw - 6, 4);
    ctx.fillStyle = '#1e2127';
  }
  // Brake air cylinders
  ctx.fillStyle = '#40454e';
  ctx.fillRect(390, bodyBottom + 4, 24, 14);
  ctx.fillRect(700, bodyBottom + 4, 24, 14);

  // Subtle dirt/brake-dust weathering near bottom edge
  const grime = ctx.createLinearGradient(0, bodyBottom - 26, 0, bodyBottom);
  grime.addColorStop(0, 'rgba(65, 50, 42, 0)');
  grime.addColorStop(1, 'rgba(58, 43, 35, 0.34)');
  ctx.fillStyle = grime;
  ctx.fillRect(6, bodyBottom - 26, W - 12, 26);

  // 3. Punch out 3 WIDE OPEN DOORWAYS (72 x 96 px = 1.5m x 2.0m exact spec)
  const doorCenters = [W / 2 - 6.9 * PX_PER_M, W / 2, W / 2 + 6.9 * PX_PER_M];
  const doorW = Math.round(1.5 * PX_PER_M); // 72
  const doorH = Math.round(2.0 * PX_PER_M); // 96
  const doorTop = bodyBottom - doorH - 2;

  for (const dcx of doorCenters) {
    const dx = Math.round(dcx - doorW / 2);
    // Clear interior hole for doorway
    ctx.clearRect(dx, doorTop, doorW, doorH);
    // Subtle dark frame bevel
    ctx.strokeStyle = '#3b2e43';
    ctx.lineWidth = 3;
    ctx.strokeRect(dx - 1, doorTop - 1, doorW + 2, doorH + 2);
    // Overhead rain drip hood
    ctx.fillStyle = '#343840';
    ctx.fillRect(dx - 6, doorTop - 7, doorW + 12, 5);
    // Brushed aluminum step tread
    ctx.fillStyle = '#aeb3bc';
    ctx.fillRect(dx - 2, bodyBottom - 3, doorW + 4, 5);
    // Exterior grab handrails
    ctx.fillStyle = '#d4d9df';
    ctx.fillRect(dx - 7, doorTop + 14, 3, doorH - 20);
    ctx.fillRect(dx + doorW + 4, doorTop + 14, 3, doorH - 20);
    // Iconic center yellow grab pole rendered slightly translucent so riders pass behind/in front
    ctx.fillStyle = '#e5b833';
    ctx.fillRect(dcx - 2, doorTop + 2, 4, doorH - 4);
  }

  // 4. Punch out BARRED WINDOWS with crisp frames & glass reflection
  const winRanges: [number, number][] = [];
  if (cabEnd === 'back') {
    winRanges.push([108, doorCenters[0] - doorW / 2 - 14]);
  } else {
    winRanges.push([28, doorCenters[0] - doorW / 2 - 14]);
  }
  winRanges.push([doorCenters[0] + doorW / 2 + 14, doorCenters[1] - doorW / 2 - 14]);
  winRanges.push([doorCenters[1] + doorW / 2 + 14, doorCenters[2] - doorW / 2 - 14]);
  if (cabEnd === 'front') {
    winRanges.push([doorCenters[2] + doorW / 2 + 14, W - 108]);
  } else {
    winRanges.push([doorCenters[2] + doorW / 2 + 14, W - 28]);
  }

  const winTop = bodyTop + 21;
  const winH = 48;
  for (const [xStart, xEnd] of winRanges) {
    const avail = xEnd - xStart;
    const count = Math.max(1, Math.floor(avail / 54));
    const gap = 10;
    const wWidth = Math.floor((avail - gap * (count - 1)) / count);
    for (let i = 0; i < count; i += 1) {
      const wx = Math.round(xStart + i * (wWidth + gap));
      if (coachClass === 'LUGGAGE' && i % 2 === 1) {
        // Louvered vent panel for luggage coach
        ctx.fillStyle = '#626873';
        ctx.fillRect(wx, winTop + 4, wWidth, winH - 6);
        ctx.fillStyle = '#383d46';
        for (let ly = winTop + 9; ly < winTop + winH - 4; ly += 6) {
          ctx.fillRect(wx + 4, ly, wWidth - 8, 2);
        }
        continue;
      }
      // Clear glass window opening
      ctx.clearRect(wx, winTop, wWidth, winH);
      // Aluminum rubber gasket frame
      ctx.strokeStyle = '#3a3c45';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(wx, winTop, wWidth, winH);
      // Subtle translucent blue-grey glass sheen
      const sheen = ctx.createLinearGradient(wx, winTop, wx + wWidth, winTop + winH);
      sheen.addColorStop(0, 'rgba(205, 226, 244, 0.24)');
      sheen.addColorStop(0.5, 'rgba(130, 160, 190, 0.08)');
      sheen.addColorStop(1, 'rgba(255, 255, 255, 0.16)');
      ctx.fillStyle = sheen;
      ctx.fillRect(wx + 1, winTop + 1, wWidth - 2, winH - 2);
      // Horizontal stainless-steel Mumbai local window bars
      ctx.fillStyle = 'rgba(218, 222, 228, 0.88)';
      for (const barOff of [13, 24, 35]) {
        ctx.fillRect(wx + 1, winTop + barOff, wWidth - 2, 2);
      }
    }
  }

  // 5. Rubber gangway end seals & vertical corner pillars
  ctx.fillStyle = '#25272d';
  if (cabEnd !== 'back') {
    ctx.fillRect(0, bodyTop + 12, 8, bodyBottom - bodyTop - 16);
  }
  if (cabEnd !== 'front') {
    ctx.fillRect(W - 8, bodyTop + 12, 8, bodyBottom - bodyTop - 16);
  }

  // 6. Aerodynamic Motorman Driving Cab (front or back)
  if (cabEnd) {
    const isFront = cabEnd === 'front';
    ctx.save();
    if (!isFront) {
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
    }

    // Sloped nose cone mask
    ctx.clearRect(W - 20, roofTop - 6, 26, 40);
    const noseGrad = ctx.createLinearGradient(W - 85, bodyTop, W, bodyBottom);
    noseGrad.addColorStop(0, '#462660');
    noseGrad.addColorStop(0.5, '#682450');
    noseGrad.addColorStop(1, '#261833');
    ctx.fillStyle = noseGrad;
    ctx.beginPath();
    ctx.moveTo(W - 92, bodyTop);
    ctx.lineTo(W - 24, bodyTop);
    ctx.quadraticCurveTo(W - 4, bodyTop + 18, W - 2, bodyTop + 56);
    ctx.lineTo(W - 2, bodyBottom + 8);
    ctx.lineTo(W - 92, bodyBottom + 8);
    ctx.closePath();
    ctx.fill();

    // Cream angled band on cab side
    ctx.fillStyle = '#e5e4dc';
    ctx.beginPath();
    ctx.moveTo(W - 92, bodyTop + 13);
    ctx.lineTo(W - 28, bodyTop + 13);
    ctx.lineTo(W - 14, waistY - 8);
    ctx.lineTo(W - 92, waistY - 8);
    ctx.closePath();
    ctx.fill();

    // Cab side window (dark tinted glass)
    ctx.fillStyle = '#182434';
    ctx.fillRect(W - 76, winTop, 36, 42);
    ctx.strokeStyle = '#c8cfd8';
    ctx.lineWidth = 2;
    ctx.strokeRect(W - 76, winTop, 36, 42);
    ctx.fillStyle = 'rgba(180,220,255,0.22)';
    ctx.fillRect(W - 73, winTop + 3, 14, 24);

    // Front wraparound windshield edge
    ctx.fillStyle = '#14202f';
    ctx.beginPath();
    ctx.moveTo(W - 30, bodyTop + 16);
    ctx.quadraticCurveTo(W - 10, bodyTop + 26, W - 7, bodyTop + 54);
    ctx.lineTo(W - 26, bodyTop + 54);
    ctx.closePath();
    ctx.fill();

    // Yellow hazard chevron bumper skirt
    ctx.fillStyle = '#e6b325';
    ctx.fillRect(W - 24, bodyBottom - 6, 22, 14);
    ctx.fillStyle = '#1d1e22';
    ctx.fillRect(W - 18, bodyBottom - 6, 5, 14);
    ctx.fillRect(W - 8, bodyBottom - 6, 5, 14);

    // Buffer coupler pocket
    ctx.fillStyle = '#33373f';
    ctx.fillRect(W - 2, bodyBottom - 2, 8, 12);

    ctx.restore();
  }

  // 7. Interior backing glow texture (rendered behind riders for warm evening/tunnel interior depth)
  const [intCanvas, ictx] = makeCanvas(W, H);
  const ig = ictx.createLinearGradient(0, bodyTop + 10, 0, bodyBottom);
  ig.addColorStop(0, '#4d4a46');
  ig.addColorStop(0.2, '#625b51');
  ig.addColorStop(0.7, '#3f3934');
  ig.addColorStop(1, '#262220');
  ictx.fillStyle = ig;
  ictx.fillRect(14, bodyTop + 14, W - 28, bodyBottom - bodyTop - 16);
  // Subtle interior ceiling fluorescent tubes
  ictx.fillStyle = 'rgba(255, 248, 224, 0.85)';
  for (let lx = 68; lx < W - 90; lx += 135) {
    ictx.fillRect(lx, bodyTop + 18, 66, 5);
  }
  // Vertical interior grab poles
  ictx.fillStyle = 'rgba(220, 200, 120, 0.45)';
  for (let px = 110; px < W - 110; px += 92) {
    ictx.fillRect(px, bodyTop + 20, 3, bodyBottom - bodyTop - 22);
  }

  return {
    shell: textureFromCanvas(canvas),
    interiorGlow: textureFromCanvas(intCanvas),
  };
}

function bakeBogieTexture(): Texture {
  const W = 136;
  const H = 48;
  const [canvas, ctx] = makeCanvas(W, H);

  ctx.fillStyle = '#252930';
  ctx.fillRect(8, 10, W - 16, 14);
  ctx.fillStyle = '#383e48';
  ctx.fillRect(14, 6, W - 28, 7);

  // Primary & secondary coil springs
  ctx.fillStyle = '#4e5562';
  for (const sx of [22, 60, 106]) {
    for (let sy = 16; sy < 34; sy += 5) {
      ctx.fillRect(sx, sy, 10, 3);
    }
  }
  // Axle box housings
  ctx.fillStyle = '#2f343d';
  ctx.fillRect(16, 20, 20, 18);
  ctx.fillRect(W - 36, 20, 20, 18);
  ctx.fillStyle = '#5c6472';
  ctx.fillRect(21, 25, 10, 8);
  ctx.fillRect(W - 31, 25, 10, 8);

  // Crossbar shadow & brake rigging
  ctx.fillStyle = '#1b1e24';
  ctx.fillRect(36, 26, W - 72, 6);
  ctx.fillStyle = '#4a4e57';
  ctx.fillRect(46, 14, 44, 6);

  return textureFromCanvas(canvas);
}

function bakeWheelTexture(): Texture {
  const R = 22; // ~0.457 m * 48 px/m = 21.9 px
  const S = R * 2 + 2;
  const [canvas, ctx] = makeCanvas(S, S);
  const cx = S / 2;
  const cy = S / 2;

  // Machined steel outer flange & rim
  ctx.fillStyle = '#8b939e';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#505661';
  ctx.beginPath();
  ctx.arc(cx, cy, R - 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#2a2e36';
  ctx.beginPath();
  ctx.arc(cx, cy, R - 6.5, 0, Math.PI * 2);
  ctx.fill();

  // Radial bolts / disc marks so real rotation speed is unmistakably readable
  ctx.fillStyle = '#8c94a1';
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * (R - 11.5), cy + Math.sin(a) * (R - 11.5), 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // White calibration stripe (classic rail wheel alignment mark!)
  ctx.fillStyle = '#d5dbe2';
  ctx.fillRect(cx + 6, cy - 1.5, 11, 3);

  // Center axle hub
  ctx.fillStyle = '#606773';
  ctx.beginPath();
  ctx.arc(cx, cy, 6.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#23262c';
  ctx.beginPath();
  ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
  ctx.fill();

  return textureFromCanvas(canvas);
}

function bakeTrackBedTexture(): Texture {
  // Exact 13m-friendly repeating width? Keep 512px (~10.67m) high-contrast granite + bold concrete sleepers
  // so track motion reads unmistakably even at low speeds!
  const W = 512;
  const H = 104;
  const [canvas, ctx] = makeCanvas(W, H);
  const rand = mulberry32(404);

  // Rich crushed granite ballast embankment
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#5f5951');
  g.addColorStop(0.24, '#4c463f');
  g.addColorStop(0.72, '#3a3530');
  g.addColorStop(1, '#262320');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Distinct high-contrast crushed granite ballast stones
  const stones = ['#7a7369', '#575149', '#8a8275', '#34302b', '#6d665c', '#454039'];
  for (let i = 0; i < 820; i += 1) {
    ctx.fillStyle = stones[Math.floor(rand() * stones.length)];
    const x = rand() * W;
    const y = 10 + rand() * (H - 14);
    ctx.fillRect(x, y, 3 + rand() * 6, 2 + rand() * 5);
  }

  // Concrete PSC sleepers every 32 px (~0.66m spacing) with crisp highlight + shadow edges
  for (let x = 0; x < W; x += 32) {
    ctx.fillStyle = '#8b847a';
    ctx.fillRect(x + 5, 5, 16, 11);
    ctx.fillStyle = '#625c54';
    ctx.fillRect(x + 5, 14, 16, 7);
    ctx.fillStyle = '#23201d';
    ctx.fillRect(x + 21, 5, 3, 16);
    // Pandrol clip shadow
    ctx.fillStyle = '#25211e';
    ctx.fillRect(x + 9, 2, 8, 5);
  }

  // Subtle horizontal gravel ridge shadow for parallax speed cue
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 28, W, 3);
  ctx.fillStyle = 'rgba(255,248,236,0.08)';
  ctx.fillRect(0, 31, W, 2);

  // Rail foot shadow, oxidized rust web, and gleaming machined steel railhead
  ctx.fillStyle = '#1e1b18';
  ctx.fillRect(0, 6, W, 6);
  ctx.fillStyle = '#664636';
  ctx.fillRect(0, 3, W, 4);
  const railGrad = ctx.createLinearGradient(0, 0, 0, 4);
  railGrad.addColorStop(0, '#f4f7fc');
  railGrad.addColorStop(0.55, '#c2c9d4');
  railGrad.addColorStop(1, '#6f6b67');
  ctx.fillStyle = railGrad;
  ctx.fillRect(0, 0, W, 4);

  // Periodic bright rail-joint fishplate seam on tile boundary
  ctx.fillStyle = '#32363c';
  ctx.fillRect(0, 1, 12, 7);
  ctx.fillStyle = '#9aa1ab';
  ctx.fillRect(2, 2, 2, 3);
  ctx.fillRect(8, 2, 2, 3);

  return textureFromCanvas(canvas);
}

function bakeOheMastTexture(): Texture {
  const W = 54;
  const H = 370;
  const [canvas, ctx] = makeCanvas(W, H);

  // Galvanized steel H-beam lattice mast
  ctx.fillStyle = '#5b636e';
  ctx.fillRect(6, 0, 5, H);
  ctx.fillRect(19, 0, 5, H);
  ctx.fillStyle = '#404650';
  for (let y = 10; y < H - 10; y += 22) {
    ctx.fillRect(10, y, 10, 3);
    ctx.beginPath();
    ctx.moveTo(10, y);
    ctx.lineTo(20, y + 18);
    ctx.lineTo(20, y + 21);
    ctx.lineTo(10, y + 3);
    ctx.closePath();
    ctx.fill();
  }
  // Concrete plinth base
  ctx.fillStyle = '#7b7c7a';
  ctx.fillRect(0, H - 24, 30, 24);
  ctx.fillStyle = '#5c5d5b';
  ctx.fillRect(0, H - 8, 30, 8);

  // Cantilever arm & porcelain insulators
  ctx.strokeStyle = '#606874';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(22, 34);
  ctx.lineTo(52, 86);
  ctx.moveTo(22, 92);
  ctx.lineTo(52, 86);
  ctx.stroke();

  // Porcelain brown insulators
  ctx.fillStyle = '#7a452e';
  ctx.fillRect(26, 40, 8, 6);
  ctx.fillRect(26, 86, 8, 6);

  // Yellow-black mast number plate
  ctx.fillStyle = '#e5b832';
  ctx.fillRect(7, 175, 16, 26);
  ctx.fillStyle = '#1b1d22';
  ctx.fillRect(9, 180, 12, 3);
  ctx.fillRect(9, 187, 12, 3);
  ctx.fillRect(9, 194, 12, 3);

  return textureFromCanvas(canvas);
}

function bakePlatformEdgeTexture(): Texture {
  const W = 256;
  const H = 74;
  const [canvas, ctx] = makeCanvas(W, H);
  const rand = mulberry32(99);

  // Concrete platform face under coping
  ctx.fillStyle = '#68635b';
  ctx.fillRect(0, 14, W, H - 14);
  for (let i = 0; i < 120; i += 1) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(rand() * W, 16 + rand() * (H - 18), 4 + rand() * 14, 3 + rand() * 8);
  }
  // Black-and-white railway coping safety blocks
  for (let x = 0; x < W; x += 48) {
    ctx.fillStyle = '#e2dfd5';
    ctx.fillRect(x, 4, 24, 10);
    ctx.fillStyle = '#2d3036';
    ctx.fillRect(x + 24, 4, 24, 10);
  }
  // Bright yellow tactile warning line on top surface
  ctx.fillStyle = '#e7b932';
  ctx.fillRect(0, 0, W, 4);

  return textureFromCanvas(canvas);
}

function bakePlatformRoofTile(): Texture {
  const W = 384;
  const H = 64;
  const [canvas, ctx] = makeCanvas(W, H);

  // Sloped corrugated roof canopy
  const g = ctx.createLinearGradient(0, 0, 0, 26);
  g.addColorStop(0, '#5a6d7e');
  g.addColorStop(0.6, '#3f4f5c');
  g.addColorStop(1, '#263038');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 24);

  // Vertical corrugation ribs
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  for (let x = 0; x < W; x += 12) ctx.fillRect(x, 0, 2, 24);

  // Steel lattice truss under canopy
  ctx.strokeStyle = '#33404c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 24);
  ctx.lineTo(W, 24);
  ctx.moveTo(0, 48);
  ctx.lineTo(W, 48);
  for (let x = 0; x < W; x += 48) {
    ctx.moveTo(x, 24);
    ctx.lineTo(x + 24, 48);
    ctx.lineTo(x + 48, 24);
  }
  ctx.stroke();

  // Warm-white hanging fluorescent tube light
  ctx.fillStyle = '#fff5da';
  ctx.fillRect(160, 50, 64, 5);
  ctx.fillStyle = 'rgba(255, 244, 210, 0.25)';
  ctx.fillRect(148, 52, 88, 12);

  return textureFromCanvas(canvas);
}

function bakePlatformPillar(): Texture {
  const W = 20;
  const H = 224;
  const [canvas, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#3d4c59';
  ctx.fillRect(5, 0, 10, H);
  ctx.fillStyle = '#536574';
  ctx.fillRect(5, 0, 4, H);
  // Subtle lower tiled/painted dado band
  ctx.fillStyle = '#73303a';
  ctx.fillRect(3, H - 64, 14, 64);
  ctx.fillStyle = '#c89b3c';
  ctx.fillRect(3, H - 68, 14, 4);
  return textureFromCanvas(canvas);
}

function bakePlatformBench(): Texture {
  const W = 86;
  const H = 34;
  const [canvas, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#5c4230';
  ctx.fillRect(6, 4, W - 12, 8);
  ctx.fillRect(4, 16, W - 8, 6);
  ctx.fillStyle = '#2d333b';
  ctx.fillRect(12, 12, 5, 22);
  ctx.fillRect(W - 17, 12, 5, 22);
  return textureFromCanvas(canvas);
}

function bakeSignalMast(): Texture {
  const W = 44;
  const H = 230;
  const [canvas, ctx] = makeCanvas(W, H);
  // Grey cylindrical mast
  ctx.fillStyle = '#6c737d';
  ctx.fillRect(18, 22, 8, H - 22);
  ctx.fillStyle = '#9aa1ab';
  ctx.fillRect(19, 22, 2.5, H - 22);
  // Ladder rungs on left
  ctx.fillStyle = '#40454e';
  ctx.fillRect(10, 42, 2, H - 48);
  for (let y = 50; y < H - 10; y += 16) ctx.fillRect(10, y, 8, 2);
  // Signal housing box (4 aspect lenses added dynamically with crisp WebGL glow)
  ctx.fillStyle = '#181a1f';
  ctx.beginPath();
  ctx.roundRect(10, 4, 24, 72, 11);
  ctx.fill();
  ctx.strokeStyle = '#d4d8df';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Concrete footing
  ctx.fillStyle = '#73706a';
  ctx.fillRect(11, H - 14, 22, 14);
  return textureFromCanvas(canvas);
}

function bakePalmTree(): Texture {
  const W = 128;
  const H = 240;
  const [canvas, ctx] = makeCanvas(W, H);
  // Curved coconut trunk
  ctx.strokeStyle = '#5c4b3c';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(62, H);
  ctx.quadraticCurveTo(46, 120, 68, 48);
  ctx.stroke();
  // Fronds
  const frondAngles = [-2.6, -2.0, -1.4, -0.7, -0.1, 0.5, 2.8];
  for (const a of frondAngles) {
    ctx.strokeStyle = a < -0.5 ? '#2f5a38' : '#3d6f45';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(68, 48);
    ctx.quadraticCurveTo(
      68 + Math.cos(a) * 32,
      48 + Math.sin(a) * 24 - 8,
      68 + Math.cos(a) * 58,
      48 + Math.sin(a) * 44 + 14
    );
    ctx.stroke();
  }
  return textureFromCanvas(canvas);
}

function bakeBanyanTree(): Texture {
  const W = 170;
  const H = 168;
  const [canvas, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#4e3f33';
  ctx.fillRect(76, 98, 18, 70);
  // Aerial roots
  ctx.fillStyle = '#5c4c3e';
  ctx.fillRect(54, 102, 4, 64);
  ctx.fillRect(114, 106, 4, 60);
  // Layered warm-lit foliage canopy
  const blobs: [number, number, number, string][] = [
    [52, 84, 34, '#27472f'],
    [116, 86, 36, '#27472f'],
    [84, 66, 44, '#325b3b'],
    [66, 60, 28, '#3f6e47'],
    [104, 58, 26, '#396641'],
  ];
  for (const [bx, by, br, col] of blobs) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }
  return textureFromCanvas(canvas);
}

interface PersonStyle {
  archetype: string;
  skin: string;
  hair: string;
  top: string;
  bottom: string;
  shoe: string;
  bag: string | null;
  isSaree: boolean;
  isStudent: boolean;
  hasCap: boolean;
}

function drawPersonPose(
  ctx: CanvasRenderingContext2D,
  style: PersonStyle,
  cx: number,
  footY: number,
  stride: number, // -1..1 walk cycle
  armRaise: number // 0 = natural, 1 = holding overhead pole inside coach
): void {
  const bob = Math.abs(stride) * 2.1;
  const yHip = footY - 36 - bob;
  const yShoulder = footY - 62 - bob;
  const yHead = footY - 72 - bob;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Back leg
  const backLegX = cx - stride * 10;
  ctx.strokeStyle = style.bottom;
  ctx.lineWidth = style.isSaree ? 8.5 : 6.2;
  ctx.beginPath();
  ctx.moveTo(cx, yHip);
  ctx.lineTo(cx - stride * 4.5, yHip + 18);
  ctx.lineTo(backLegX, footY - 3);
  ctx.stroke();
  ctx.fillStyle = style.shoe;
  ctx.fillRect(backLegX - 3, footY - 4, 8, 4);

  // Back arm
  ctx.strokeStyle = style.top;
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(cx, yShoulder + 2);
  ctx.lineTo(cx + stride * 8, yShoulder + 20);
  ctx.stroke();

  // Optional backpack / dabbawala crate / school bag
  if (style.bag) {
    ctx.fillStyle = style.bag;
    const bagH = style.isStudent ? 18 : 16;
    ctx.beginPath();
    ctx.roundRect(cx - 12, yShoulder + 2, 10, bagH, 3);
    ctx.fill();
  }

  // Torso (office shirt / kurta / saree drape)
  ctx.fillStyle = style.top;
  ctx.beginPath();
  ctx.roundRect(cx - 6.5, yShoulder, 13, 27, 4);
  ctx.fill();

  // Saree skirt silhouette
  if (style.isSaree) {
    ctx.fillStyle = style.bottom;
    ctx.beginPath();
    ctx.moveTo(cx - 7, yHip - 2);
    ctx.lineTo(cx + 8, yHip - 2);
    ctx.lineTo(cx + 10 + stride * 3, footY - 3);
    ctx.lineTo(cx - 10 - stride * 3, footY - 3);
    ctx.closePath();
    ctx.fill();
    // Pallu shoulder stripe
    ctx.strokeStyle = style.top;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 4, yShoulder + 2);
    ctx.lineTo(cx + 7, yHip + 6);
    ctx.stroke();
  } else {
    // Front leg
    const frontLegX = cx + stride * 10;
    ctx.strokeStyle = style.bottom;
    ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.moveTo(cx, yHip);
    ctx.lineTo(cx + stride * 5.5, yHip + 18);
    ctx.lineTo(frontLegX, footY - 3);
    ctx.stroke();
    ctx.fillStyle = style.shoe;
    ctx.fillRect(frontLegX - 2, footY - 4, 8, 4);
  }

  // Head & hair/cap (strict side profile)
  ctx.fillStyle = style.skin;
  ctx.beginPath();
  ctx.arc(cx + 1.5, yHead, 6.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = style.hair;
  ctx.beginPath();
  ctx.arc(cx - 0.5, yHead - 1.5, 6.6, Math.PI * 0.72, Math.PI * 2.08);
  ctx.fill();
  if (style.hasCap) {
    ctx.fillStyle = '#f2f0e6';
    ctx.beginPath();
    ctx.arc(cx + 0.5, yHead - 4, 6.2, Math.PI, Math.PI * 2);
    ctx.fill();
  }

  // Front arm (either swinging while walking or raised holding grab pole inside coach)
  ctx.strokeStyle = style.top;
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(cx + 1, yShoulder + 2);
  if (armRaise > 0.5) {
    ctx.lineTo(cx + 6, yShoulder - 11);
    ctx.lineTo(cx + 3, yShoulder - 22);
  } else {
    ctx.lineTo(cx - stride * 8, yShoulder + 20);
  }
  ctx.stroke();
  // Hand
  ctx.fillStyle = style.skin;
  ctx.beginPath();
  if (armRaise > 0.5) {
    ctx.arc(cx + 3, yShoulder - 22, 2.3, 0, Math.PI * 2);
  } else {
    ctx.arc(cx - stride * 8, yShoulder + 21, 2.2, 0, Math.PI * 2);
  }
  ctx.fill();

  ctx.restore();
}

/**
 * Generates 40 distinct baked commuter variants (sampled from 200+ modular combinations),
 * each with an 8-frame walk cycle + idle + interior pole-hold rider sprite.
 */
function bakeCommuterBank(): PersonVariantTextures[] {
  const rand = mulberry32(202612);
  const skins = ['#8d5a3b', '#a8704a', '#70442c', '#bd865f', '#976342'];
  const hairs = ['#1e1b18', '#2a221d', '#141312', '#4c4642'];
  const tops = [
    '#e4e6e9', '#3a6b9e', '#c94c4c', '#e6a83a', '#4f8c6c',
    '#7c5295', '#d97254', '#2c4257', '#b83c63', '#8c9c4a',
  ];
  const bottoms = ['#242c38', '#3c4554', '#504237', '#1d2128', '#7a2c44', '#a84b2c'];
  const bags = ['#2a2c33', '#6b4730', '#38516b', '#8c3c3c', null, null];
  const archetypes = [
    'office', 'office', 'student', 'elder', 'dabbawala', 'vendor', 'commuter', 'commuter',
  ];

  const variants: PersonVariantTextures[] = [];
  const W = 40;
  const H = 88; // matches 1.7m adult (~82px) with headroom for raised pole arm

  for (let i = 0; i < 40; i += 1) {
    const archetype = archetypes[i % archetypes.length];
    const isSaree = archetype === 'vendor' || (archetype === 'commuter' && i % 3 === 0);
    const style: PersonStyle = {
      archetype,
      skin: skins[Math.floor(rand() * skins.length)],
      hair: archetype === 'elder' ? '#a5a29c' : hairs[Math.floor(rand() * hairs.length)],
      top: archetype === 'dabbawala' ? '#f2f1ec' : tops[Math.floor(rand() * tops.length)],
      bottom: archetype === 'dabbawala' ? '#f2f1ec' : bottoms[Math.floor(rand() * bottoms.length)],
      shoe: '#1b1d20',
      bag: archetype === 'vendor' ? '#9e6b35' : bags[Math.floor(rand() * bags.length)],
      isSaree,
      isStudent: archetype === 'student',
      hasCap: archetype === 'dabbawala',
    };

    // 8-frame walk cycle baked onto small dedicated canvases (fast upload + zero runtime draw cost)
    const walkFrames: Texture[] = [];
    for (let f = 0; f < 8; f += 1) {
      const [fc, fctx] = makeCanvas(W, H);
      const stride = Math.sin((f / 8) * Math.PI * 2);
      drawPersonPose(fctx, style, W / 2, H - 2, stride, 0);
      walkFrames.push(textureFromCanvas(fc));
    }

    const [ic, ictx] = makeCanvas(W, H);
    drawPersonPose(ictx, style, W / 2, H - 2, 0.08, 0);
    const idle = textureFromCanvas(ic);

    const [rc, rctx] = makeCanvas(W, H);
    drawPersonPose(rctx, style, W / 2, H - 2, 0.04, 1);
    const rider = textureFromCanvas(rc);

    variants.push({ walkFrames, idle, rider, archetype });
  }

  return variants;
}

export function bakeAllAssets(): BakedAssetBank {
  const coachShells = new Map<string, CoachTextureSet>();
  const keys: { key: string; cls: CoachDefinition['class']; cab: 'front' | 'back' | null; panto: boolean }[] = [
    { key: 'LADIES_back_false', cls: 'LADIES', cab: 'back', panto: false },
    { key: 'GEN_none_true', cls: 'GEN', cab: null, panto: true },
    { key: 'FIRST_none_false', cls: 'FIRST', cab: null, panto: false },
    { key: 'GEN_none_false', cls: 'GEN', cab: null, panto: false },
    { key: 'LUGGAGE_none_false', cls: 'LUGGAGE', cab: null, panto: false },
    { key: 'LADIES_none_true', cls: 'LADIES', cab: null, panto: true },
    { key: 'GEN_front_false', cls: 'GEN', cab: 'front', panto: false },
  ];

  for (const k of keys) {
    coachShells.set(k.key, bakeCoachShell(k.cls, k.cab, k.panto));
  }

  const bogie = bakeBogieTexture();
  const wheel = bakeWheelTexture();
  const trackBed = bakeTrackBedTexture();
  const ballastFar = bakeTrackBedTexture();
  const oheMast = bakeOheMastTexture();
  const platformEdge = bakePlatformEdgeTexture();
  const platformPillar = bakePlatformPillar();
  const platformRoofTile = bakePlatformRoofTile();
  const platformBench = bakePlatformBench();
  const signalMast = bakeSignalMast();
  const treePalm = bakePalmTree();
  const treeBanyan = bakeBanyanTree();
  const people = bakeCommuterBank();

  return {
    coachShells,
    bogie,
    wheel,
    trackBed,
    ballastFar,
    oheMast,
    platformEdge,
    platformPillar,
    platformRoofTile,
    platformBench,
    signalMast,
    people,
    treePalm,
    treeBanyan,
    destroy: () => {
      for (const s of coachShells.values()) {
        s.shell.destroy(true);
        s.interiorGlow.destroy(true);
      }
      bogie.destroy(true);
      wheel.destroy(true);
      trackBed.destroy(true);
      ballastFar.destroy(true);
      oheMast.destroy(true);
      platformEdge.destroy(true);
      platformPillar.destroy(true);
      platformRoofTile.destroy(true);
      platformBench.destroy(true);
      signalMast.destroy(true);
      treePalm.destroy(true);
      treeBanyan.destroy(true);
      for (const p of people) {
        p.idle.destroy(true);
        p.rider.destroy(true);
        for (const f of p.walkFrames) f.destroy(true);
      }
    },
  };
}
