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
 * Helper to draw angled diagonal zebra hatching beside Mumbai EMU doorways
 * (saffron/orange for First Class, emerald/lime for Ladies — matching real iconic style!).
 */
function drawDiagonalDoorBand(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colA: string,
  colB: string,
  leanRight: boolean
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + (leanRight ? 0 : 12), y);
  ctx.lineTo(x + w + (leanRight ? -10 : 0), y);
  ctx.lineTo(x + w + (leanRight ? 0 : -12), y + h);
  ctx.lineTo(x + (leanRight ? 12 : 0), y + h);
  ctx.closePath();
  ctx.clip();

  ctx.fillStyle = colA;
  ctx.fillRect(x - 16, y, w + 32, h);

  ctx.strokeStyle = colB;
  ctx.lineWidth = 6.5;
  for (let sx = x - h; sx < x + w + h; sx += 13) {
    ctx.beginPath();
    if (leanRight) {
      ctx.moveTo(sx, y);
      ctx.lineTo(sx + h * 0.52, y + h);
    } else {
      ctx.moveTo(sx + h * 0.52, y);
      ctx.lineTo(sx, y + h);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Bakes a hyper-detailed orthographic side elevation of a Mumbai suburban EMU coach
 * inspired directly by real-world EMU livery curves, diagonal door hatching,
 * paired barred windows, hinged motorman door, cattle-guard, roof horns & weathering.
 * Strictly 48 px = 1 m (1008 x 193 px). Original branding only (no official logos).
 */
function bakeCoachShell(
  coachClass: CoachDefinition['class'],
  cabEnd: 'front' | 'back' | null,
  hasPantographBase: boolean
): CoachTextureSet {
  const W = Math.round(21.0 * PX_PER_M); // 1008
  const H = Math.round(4.02 * PX_PER_M); // 193
  const [canvas, ctx] = makeCanvas(W, H);
  const rand = mulberry32(coachClass.charCodeAt(0) * 137 + (cabEnd ? 99 : 0));

  const roofTop = 10;
  const bodyTop = 27;
  const bodyBottom = 152;
  const waistY = 107;

  // 1. Curved weathered white-grey steel roof + subtle soot/rain gutter line
  const roofGrad = ctx.createLinearGradient(0, roofTop, 0, bodyTop + 6);
  roofGrad.addColorStop(0, '#c2bfb8');
  roofGrad.addColorStop(0.28, '#e3dfd8');
  roofGrad.addColorStop(0.75, '#a8a39b');
  roofGrad.addColorStop(1, '#6f6a63');
  ctx.fillStyle = roofGrad;
  ctx.beginPath();
  ctx.moveTo(4, bodyTop + 2);
  ctx.quadraticCurveTo(18, roofTop, 46, roofTop);
  ctx.lineTo(W - 46, roofTop);
  ctx.quadraticCurveTo(W - 18, roofTop, W - 4, bodyTop + 2);
  ctx.closePath();
  ctx.fill();

  // Subtle roof corrugation seams & vent domes
  ctx.fillStyle = 'rgba(70,64,58,0.22)';
  for (let rx = 70; rx < W - 70; rx += 64) {
    ctx.fillRect(rx, roofTop + 1, 2, bodyTop - roofTop - 2);
  }
  const cowlPositions = hasPantographBase ? [160, 320, 680, 825] : [180, 480, 770];
  for (const cx of cowlPositions) {
    ctx.fillStyle = '#8b8780';
    ctx.beginPath();
    ctx.roundRect(cx, roofTop - 5, 44, 8, 3);
    ctx.fill();
    ctx.fillStyle = '#5d5953';
    ctx.fillRect(cx + 4, roofTop - 3, 36, 3);
  }
  // Raised curved roof AC/blower dome behind cab nose (iconic Mumbai EMU silhouette!)
  if (cabEnd) {
    const dx = cabEnd === 'front' ? W - 196 : 118;
    ctx.fillStyle = '#cbc7c0';
    ctx.beginPath();
    ctx.roundRect(dx, roofTop - 10, 78, 12, 4);
    ctx.fill();
    ctx.fillStyle = '#6f6c66';
    ctx.fillRect(dx + 8, roofTop - 7, 62, 5);
    ctx.fillStyle = '#a09c95';
    ctx.fillRect(dx + 4, roofTop - 11, 70, 2);
  }
  if (hasPantographBase) {
    // Row of brown ribbed porcelain insulators under pantograph frame
    ctx.fillStyle = '#52565e';
    ctx.fillRect(W * 0.5 - 64, roofTop - 6, 128, 9);
    for (const ix of [-50, -34, 34, 50]) {
      ctx.fillStyle = '#6e4532';
      ctx.fillRect(W * 0.5 + ix - 4, roofTop - 11, 8, 6);
      ctx.fillStyle = '#996449';
      ctx.fillRect(W * 0.5 + ix - 5, roofTop - 9, 10, 2);
    }
  }

  // 2. Main body shell — off-white warm ivory steel with subtle vertical weathering
  const bodyGrad = ctx.createLinearGradient(0, bodyTop, 0, bodyBottom);
  bodyGrad.addColorStop(0, '#ebe8e1');
  bodyGrad.addColorStop(0.22, '#e2dfd8');
  bodyGrad.addColorStop(0.62, '#d9d5cd');
  bodyGrad.addColorStop(1, '#c9c4bc');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(4, bodyTop, W - 8, bodyBottom - bodyTop);

  // Subtle vertical panel joints & monsoon drip stains
  for (let x = 36; x < W - 36; x += 56) {
    ctx.fillStyle = 'rgba(55,48,44,0.1)';
    ctx.fillRect(x, bodyTop, 1, bodyBottom - bodyTop);
    if (rand() > 0.45) {
      const sg = ctx.createLinearGradient(x, bodyTop, x, bodyTop + 26 + rand() * 28);
      sg.addColorStop(0, 'rgba(72,62,54,0.18)');
      sg.addColorStop(1, 'rgba(72,62,54,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(x - 3, bodyTop, 7, 54);
    }
  }

  // Top roof gutter shadow & thin magenta-purple upper fascia trim
  ctx.fillStyle = '#53494a';
  ctx.fillRect(4, bodyTop - 1, W - 8, 3);
  ctx.fillStyle = '#9c3e8f';
  ctx.fillRect(4, bodyTop + 2, W - 8, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillRect(4, bodyTop + 8, W - 8, 2);

  // Lower iconic royal magenta-orchid purple waist band!
  const waistGrad = ctx.createLinearGradient(0, waistY, 0, bodyBottom);
  waistGrad.addColorStop(0, '#a84596');
  waistGrad.addColorStop(0.32, '#8d307c');
  waistGrad.addColorStop(0.84, '#6b225d');
  waistGrad.addColorStop(1, '#4c1842');
  ctx.fillStyle = waistGrad;
  ctx.fillRect(4, waistY, W - 8, bodyBottom - waistY);

  // Crisp ivory highlight pinstripe along purple band edges
  ctx.fillStyle = 'rgba(255,244,252,0.52)';
  ctx.fillRect(4, waistY, W - 8, 2);
  ctx.fillStyle = '#ece8e0';
  ctx.fillRect(4, bodyBottom - 5, W - 8, 3);

  // Original subtle Hindi/English class markings above windows & on waist band (NO official logos!)
  ctx.fillStyle = 'rgba(245,240,248,0.88)';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('LOCAL EMU', W * 0.5 - 155, waistY + 23);
  ctx.fillText('उपनगरीय लोकल', W * 0.5 + 165, waistY + 23);

  ctx.fillStyle = '#3f2e3a';
  ctx.font = 'bold 10px system-ui, sans-serif';
  const hdrTxt = coachClass === 'FIRST' ? 'प्रथम श्रेणी' : coachClass === 'LADIES' ? 'महिला' : coachClass === 'LUGGAGE' ? 'सामान' : 'द्वितीय श्रेणी';
  ctx.fillText(hdrTxt, W * 0.5 - 160, bodyTop + 17);

  // 3. Heavy solid underframe chassis sill, bolster brackets & machinery between footboard and wheels!
  const grime = ctx.createLinearGradient(0, bodyBottom - 20, 0, bodyBottom);
  grime.addColorStop(0, 'rgba(55,44,38,0)');
  grime.addColorStop(1, 'rgba(48,38,32,0.32)');
  ctx.fillStyle = grime;
  ctx.fillRect(4, bodyBottom - 20, W - 8, 20);

  // Continuous dark-steel longitudinal underframe sill beam & footboard drop
  ctx.fillStyle = '#202329';
  ctx.fillRect(6, bodyBottom, W - 12, 16);
  ctx.fillStyle = '#383d47';
  ctx.fillRect(6, bodyBottom + 2, W - 12, 3);
  // Pneumatic & high-voltage conduit pipe runs running cleanly under footboard
  ctx.fillStyle = '#484f5c';
  ctx.fillRect(16, bodyBottom + 10, W - 32, 3);
  ctx.fillStyle = '#181a1f';
  ctx.fillRect(16, bodyBottom + 14, W - 32, 4);

  // Solid center bolster brackets & air-spring risers connecting chassis DIRECTLY to bogies!
  for (const bogieCx of [Math.round(W * 0.16), Math.round(W * 0.84)]) {
    ctx.fillStyle = '#1b1e24';
    ctx.fillRect(bogieCx - 58, bodyBottom + 12, 116, 22);
    ctx.fillStyle = '#313640';
    ctx.fillRect(bogieCx - 48, bodyBottom + 14, 96, 6);
    // Vertical bolster ribs & yaw damper brackets
    ctx.fillStyle = '#464d59';
    ctx.fillRect(bogieCx - 38, bodyBottom + 12, 6, 20);
    ctx.fillRect(bogieCx + 32, bodyBottom + 12, 6, 20);
  }

  // Heavy traction converter, compressor, battery banks & ribbed cooling fins filling mid bay
  const boxSpecs: [number, number, number][] = [
    [258, 76, 28],
    [346, 86, 26],
    [442, 134, 30],
    [588, 118, 28],
    [716, 56, 24],
  ];
  for (const [bx, bw, bh] of boxSpecs) {
    ctx.fillStyle = '#1e2127';
    ctx.fillRect(bx, bodyBottom + 6, bw, bh);
    ctx.fillStyle = '#393f49';
    ctx.fillRect(bx + 3, bodyBottom + 9, bw - 6, 4);
    // Cooling louver ribs
    ctx.fillStyle = '#2d323b';
    for (let rx = bx + 8; rx < bx + bw - 8; rx += 10) {
      ctx.fillRect(rx, bodyBottom + 16, 5, bh - 12);
    }
    ctx.fillStyle = '#14161a';
    ctx.fillRect(bx + 4, bodyBottom + bh + 2, bw - 8, 3);
  }
  // Cylindrical air brake reservoir drums + vertical hanging straps
  for (const tx of [394, 650]) {
    ctx.fillStyle = '#4e5460';
    ctx.beginPath();
    ctx.roundRect(tx, bodyBottom + 12, 36, 18, 8);
    ctx.fill();
    ctx.fillStyle = '#737a87';
    ctx.fillRect(tx + 5, bodyBottom + 14, 26, 3);
    ctx.fillStyle = '#1d2026';
    ctx.fillRect(tx + 7, bodyBottom + 10, 4, 22);
    ctx.fillRect(tx + 25, bodyBottom + 10, 4, 22);
  }

  // 4. Three WIDE OPEN DOORWAYS (72 x 96 px = 1.5m x 2.0m exact spec!)
  // with iconic diagonal chevron hatching (saffron/orange First, emerald/lime Ladies!)
  const doorCenters = [W / 2 - 6.9 * PX_PER_M, W / 2, W / 2 + 6.9 * PX_PER_M];
  const doorW = Math.round(1.5 * PX_PER_M); // 72
  const doorH = Math.round(2.0 * PX_PER_M); // 96
  const doorTop = bodyBottom - doorH - 2;

  for (let di = 0; di < doorCenters.length; di += 1) {
    const dcx = doorCenters[di];
    const dx = Math.round(dcx - doorW / 2);

    // Paint iconic diagonal angled warning bands flanking doors (just like real Mumbai locals!)
    if (coachClass === 'LADIES' || (coachClass === 'GEN' && di === 2)) {
      // Emerald green & lime-yellow diagonal bands for Ladies door zone
      drawDiagonalDoorBand(ctx, dx - 34, bodyTop + 10, 34, waistY - bodyTop + 2, '#2d8b4d', '#dcd83a', false);
      drawDiagonalDoorBand(ctx, dx + doorW, bodyTop + 10, 34, waistY - bodyTop + 2, '#2d8b4d', '#dcd83a', true);
    } else if (coachClass === 'FIRST' || (coachClass === 'GEN' && di === 0)) {
      // Warm saffron-amber & red-orange diagonal bands for First Class door zone
      drawDiagonalDoorBand(ctx, dx - 34, bodyTop + 10, 34, waistY - bodyTop + 2, '#e39627', '#c23f26', false);
      drawDiagonalDoorBand(ctx, dx + doorW, bodyTop + 10, 34, waistY - bodyTop + 2, '#e39627', '#c23f26', true);
    }

    // Punch transparent doorway hole so interior riders show inside!
    ctx.clearRect(dx, doorTop, doorW, doorH);
    ctx.strokeStyle = '#3f3540';
    ctx.lineWidth = 2.6;
    ctx.strokeRect(dx - 1, doorTop - 1, doorW + 2, doorH + 2);
    // Rain gutter lip over doorway
    ctx.fillStyle = '#3a3538';
    ctx.fillRect(dx - 5, doorTop - 6, doorW + 10, 4);
    // Aluminum brushed step plate
    ctx.fillStyle = '#b4b8c0';
    ctx.fillRect(dx - 3, bodyBottom - 3, doorW + 6, 5);
    // Exterior grab rails
    ctx.fillStyle = '#d4d8de';
    ctx.fillRect(dx - 6, doorTop + 12, 2.5, doorH - 18);
    ctx.fillRect(dx + doorW + 3.5, doorTop + 12, 2.5, doorH - 18);
    // Iconic vertical brushed stainless-steel / brass center pole
    ctx.fillStyle = '#cfd4dc';
    ctx.fillRect(dcx - 2, doorTop + 2, 4, doorH - 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(dcx - 1, doorTop + 2, 1.5, doorH - 4);

    // Small crisp bordered class square indicator beside upper doorway (matching photo!)
    const badgeTxt = coachClass === 'LADIES' || (coachClass === 'GEN' && di === 2)
      ? 'L'
      : coachClass === 'FIRST' || (coachClass === 'GEN' && di === 0)
        ? 'I'
        : coachClass === 'LUGGAGE' ? 'V' : 'II';
    const bx = dx + doorW + 5;
    const by = doorTop + 3;
    ctx.fillStyle = '#f2f0eb';
    ctx.fillRect(bx, by, 14, 15);
    ctx.strokeStyle = '#323036';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bx, by, 14, 15);
    ctx.fillStyle = '#201e24';
    ctx.font = 'bold 9.5px system-ui, sans-serif';
    ctx.fillText(badgeTxt, bx + 7, by + 8);
  }

  // 5. PAIRED SQUARE RECESSED BARRED WINDOWS (exact photo rhythm: 2 wide windows per bay!)
  const winPairs: [number, number][] = [];
  if (cabEnd !== 'back') {
    winPairs.push([38, doorCenters[0] - doorW / 2 - 28]);
  }
  winPairs.push([doorCenters[0] + doorW / 2 + 28, doorCenters[1] - doorW / 2 - 28]);
  winPairs.push([doorCenters[1] + doorW / 2 + 28, doorCenters[2] - doorW / 2 - 28]);
  if (cabEnd !== 'front') {
    winPairs.push([doorCenters[2] + doorW / 2 + 28, W - 38]);
  }

  const winTop = bodyTop + 26;
  const winH = 48;
  for (const [xStart, xEnd] of winPairs) {
    const avail = xEnd - xStart;
    if (avail < 38) continue;
    const count = avail > 130 ? 2 : 1;
    const gap = 16;
    const wWidth = Math.min(72, Math.floor((avail - gap * (count - 1)) / count));
    const startOff = xStart + Math.floor((avail - (wWidth * count + gap * (count - 1))) / 2);

    for (let i = 0; i < count; i += 1) {
      const wx = startOff + i * (wWidth + gap);
      // Clear glass window opening
      ctx.clearRect(wx, winTop, wWidth, winH);
      // Dark weathered rubber window gasket with rounded corners
      ctx.strokeStyle = '#332f33';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(wx, winTop, wWidth, winH, 3);
      ctx.stroke();
      // Subtle reflective glass sheen
      const sheen = ctx.createLinearGradient(wx, winTop, wx + wWidth, winTop + winH);
      sheen.addColorStop(0, 'rgba(220,234,246,0.22)');
      sheen.addColorStop(0.5, 'rgba(120,145,170,0.06)');
      sheen.addColorStop(1, 'rgba(255,255,255,0.16)');
      ctx.fillStyle = sheen;
      ctx.fillRect(wx + 1, winTop + 1, wWidth - 2, winH - 2);
      // Subtle vertical center mullion + 5 crisp horizontal louver/grill bars (matching photo!)
      ctx.fillStyle = 'rgba(170,174,180,0.55)';
      ctx.fillRect(wx + wWidth * 0.5 - 1, winTop + 1, 2, winH - 2);
      ctx.fillStyle = 'rgba(218,220,224,0.88)';
      for (const barOff of [8, 16, 24, 32, 40]) {
        ctx.fillRect(wx + 1, winTop + barOff, wWidth - 2, 1.9);
      }
      // Thin rain eyebrow drip hood
      ctx.fillStyle = 'rgba(70,64,58,0.45)';
      ctx.fillRect(wx - 2, winTop - 3, wWidth + 4, 2);
    }
  }

  // 6. Rubber gangway end seals on non-cab ends
  ctx.fillStyle = '#25272d';
  if (cabEnd !== 'back') ctx.fillRect(0, bodyTop + 10, 7, bodyBottom - bodyTop - 14);
  if (cabEnd !== 'front') ctx.fillRect(W - 7, bodyTop + 10, 7, bodyBottom - bodyTop - 14);

  // 7. ICONIC MUMBAI EMU DRIVING CAB (rounded bevel nose, bold marigold-yellow front wrap,
  // twin angled windshields, brow headlight, roof air horns, hinged motorman door & cattle-guard!)
  if (cabEnd) {
    const isFront = cabEnd === 'front';
    ctx.save();
    if (!isFront) {
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
    }

    // Carve outer top curve for authentic swept cab roof profile
    ctx.clearRect(W - 34, 0, 40, bodyTop + 16);
    // Clean off-white side panel behind yellow cab wrap
    ctx.fillStyle = '#e5e2db';
    ctx.fillRect(W - 118, bodyTop, 90, bodyBottom - bodyTop);
    // Carry purple lower waist band crisply around cab skirt
    ctx.fillStyle = '#8d307c';
    ctx.fillRect(W - 118, waistY, 108, bodyBottom - waistY);
    ctx.fillStyle = '#ece8e0';
    ctx.fillRect(W - 118, bodyBottom - 5, 108, 3);

    // Rounded cream-and-yellow curved cab nose face (exact curve from reference photo!)
    const cabGrad = ctx.createLinearGradient(W - 44, bodyTop, W, bodyBottom);
    cabGrad.addColorStop(0, '#f2c42a');
    cabGrad.addColorStop(0.55, '#dfa81e');
    cabGrad.addColorStop(1, '#b88212');
    ctx.fillStyle = cabGrad;
    ctx.beginPath();
    ctx.moveTo(W - 34, bodyTop - 2);
    ctx.quadraticCurveTo(W - 10, bodyTop + 4, W - 4, bodyTop + 34);
    ctx.lineTo(W - 2, bodyBottom + 6);
    ctx.lineTo(W - 30, bodyBottom + 6);
    ctx.lineTo(W - 34, bodyTop + 12);
    ctx.closePath();
    ctx.fill();

    // Swept roof cap merging into cab crown
    ctx.fillStyle = '#d8d4cd';
    ctx.beginPath();
    ctx.moveTo(W - 60, roofTop);
    ctx.quadraticCurveTo(W - 28, roofTop, W - 16, bodyTop + 4);
    ctx.lineTo(W - 60, bodyTop + 4);
    ctx.closePath();
    ctx.fill();

    // Twin protruding roof air horns!
    ctx.fillStyle = '#5c6066';
    ctx.fillRect(W - 48, roofTop - 6, 18, 5);
    ctx.fillRect(W - 34, roofTop - 8, 6, 9);

    // Iconic protruding brow headlight housing at top edge of cab face
    ctx.fillStyle = '#33363c';
    ctx.beginPath();
    ctx.roundRect(W - 16, bodyTop + 10, 14, 14, 3);
    ctx.fill();
    ctx.fillStyle = '#fff5cf';
    ctx.beginPath();
    ctx.arc(W - 3, bodyTop + 17, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Angled front wraparound windshield with dark rubber frame + wiper blade
    ctx.fillStyle = '#182430';
    ctx.beginPath();
    ctx.moveTo(W - 28, bodyTop + 26);
    ctx.quadraticCurveTo(W - 9, bodyTop + 30, W - 7, bodyTop + 62);
    ctx.lineTo(W - 25, bodyTop + 62);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(185,220,248,0.28)';
    ctx.fillRect(W - 22, bodyTop + 32, 8, 22);
    // Wiper blade
    ctx.strokeStyle = '#101418';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(W - 16, bodyTop + 61);
    ctx.lineTo(W - 10, bodyTop + 38);
    ctx.stroke();

    // Vertical hinged MOTORMAN SIDE DOOR with tall window & grab bar (right behind cab nose!)
    ctx.strokeStyle = '#4f4a48';
    ctx.lineWidth = 2;
    ctx.strokeRect(W - 102, bodyTop + 16, 36, bodyBottom - bodyTop - 22);
    ctx.fillStyle = '#1c2633';
    ctx.fillRect(W - 95, bodyTop + 26, 22, 46);
    ctx.strokeStyle = '#2d3036';
    ctx.lineWidth = 2;
    ctx.strokeRect(W - 95, bodyTop + 26, 22, 46);
    ctx.fillStyle = 'rgba(200,225,245,0.22)';
    ctx.fillRect(W - 93, bodyTop + 28, 7, 28);
    // Chrome handle
    ctx.fillStyle = '#cfd4dc';
    ctx.fillRect(W - 73, bodyTop + 76, 3, 18);

    // Lower front marker lamp & heavy steel CATTLE-GUARD / COWCATCHER slatted grille!
    ctx.fillStyle = '#2b2e35';
    ctx.fillRect(W - 24, bodyBottom - 4, 24, 10);
    // Slatted diagonal cowcatcher underneath front cab
    ctx.fillStyle = '#383d46';
    ctx.beginPath();
    ctx.moveTo(W - 32, bodyBottom + 6);
    ctx.lineTo(W - 4, bodyBottom + 6);
    ctx.lineTo(W + 2, bodyBottom + 28);
    ctx.lineTo(W - 26, bodyBottom + 28);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#181a1f';
    ctx.lineWidth = 2;
    for (let cx = W - 26; cx <= W - 4; cx += 5.5) {
      ctx.beginPath();
      ctx.moveTo(cx, bodyBottom + 6);
      ctx.lineTo(cx + 4, bodyBottom + 28);
      ctx.stroke();
    }
    // Red lower buffer skirt trim + hanging pneumatic hose loop
    ctx.fillStyle = '#9c2d34';
    ctx.fillRect(W - 30, bodyBottom + 24, 30, 3);
    ctx.fillStyle = '#24272c';
    ctx.fillRect(W - 2, bodyBottom - 2, 10, 12);
    ctx.strokeStyle = '#14161a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(W + 4, bodyBottom + 10);
    ctx.quadraticCurveTo(W + 2, bodyBottom + 22, W - 8, bodyBottom + 20);
    ctx.stroke();

    ctx.restore();
  }

  // 8. Interior backing glow texture (warm ceiling lights & vertical grab poles behind riders)
  const [intCanvas, ictx] = makeCanvas(W, H);
  const ig = ictx.createLinearGradient(0, bodyTop + 10, 0, bodyBottom);
  ig.addColorStop(0, '#55504a');
  ig.addColorStop(0.24, '#6b6256');
  ig.addColorStop(0.72, '#3d3630');
  ig.addColorStop(1, '#221d1a');
  ictx.fillStyle = ig;
  ictx.fillRect(14, bodyTop + 14, W - 28, bodyBottom - bodyTop - 16);
  ictx.fillStyle = 'rgba(255, 248, 224, 0.88)';
  for (let lx = 68; lx < W - 90; lx += 135) {
    ictx.fillRect(lx, bodyTop + 18, 66, 5);
  }
  ictx.fillStyle = 'rgba(218, 214, 200, 0.48)';
  for (let px = 110; px < W - 110; px += 92) {
    ictx.fillRect(px, bodyTop + 20, 3, bodyBottom - bodyTop - 22);
  }

  return {
    shell: textureFromCanvas(canvas),
    interiorGlow: textureFromCanvas(intCanvas),
  };
}

function bakeBogieTexture(): Texture {
  // Beefy solid heavy EMU bogie spanning cleanly from underframe bolster right onto wheel axles
  const W = 164;
  const H = 62;
  const [canvas, ctx] = makeCanvas(W, H);

  // Top black rubber secondary air-spring bellows & steel bolster plate (connects into chassis!)
  ctx.fillStyle = '#181b20';
  ctx.fillRect(28, 0, W - 56, 12);
  ctx.fillStyle = '#2a2e36';
  ctx.fillRect(42, 2, 24, 14);
  ctx.fillRect(W - 66, 2, 24, 14);
  ctx.fillStyle = '#4b525e';
  ctx.fillRect(40, 8, 28, 3);
  ctx.fillRect(W - 68, 8, 28, 3);

  // Main heavy cast-steel H-frame side girder
  ctx.fillStyle = '#272b33';
  ctx.beginPath();
  ctx.roundRect(6, 12, W - 12, 24, 4);
  ctx.fill();
  ctx.fillStyle = '#424956';
  ctx.fillRect(10, 14, W - 20, 5);
  ctx.fillStyle = '#191c22';
  ctx.fillRect(12, 28, W - 24, 6);

  // Vertical hydraulic yaw damper & brake beam struts
  ctx.fillStyle = '#5a6270';
  ctx.fillRect(W * 0.5 - 22, 10, 44, 18);
  ctx.fillStyle = '#20232a';
  ctx.fillRect(W * 0.5 - 14, 14, 28, 12);
  ctx.fillStyle = '#737c8c';
  ctx.fillRect(W * 0.5 - 26, 24, 52, 4);

  // Primary coiled steel suspension springs beside each axle box
  for (const sx of [16, 48, W - 58, W - 26]) {
    ctx.fillStyle = '#16191f';
    ctx.fillRect(sx, 22, 10, 22);
    ctx.fillStyle = '#5e6673';
    for (let sy = 24; sy <= 40; sy += 5) {
      ctx.fillRect(sx, sy, 10, 2.6);
    }
  }

  // Heavy bolted axle-box housings centered over both wheel axles
  for (const ax of [38, W - 38]) {
    ctx.fillStyle = '#2f343d';
    ctx.beginPath();
    ctx.roundRect(ax - 13, 28, 26, 22, 3);
    ctx.fill();
    ctx.fillStyle = '#5a6372';
    ctx.fillRect(ax - 7, 33, 14, 10);
    ctx.fillStyle = '#1c1f25';
    ctx.fillRect(ax - 3, 36, 6, 4);
  }

  // Cast-iron brake caliper shoes hugging the wheel rims + low rail life-guard bar
  ctx.fillStyle = '#3b3733';
  ctx.fillRect(58, 32, 10, 18);
  ctx.fillRect(W - 68, 32, 10, 18);
  ctx.fillStyle = '#202329';
  ctx.fillRect(2, 36, 8, 22);
  ctx.fillRect(W - 10, 36, 8, 22);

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
