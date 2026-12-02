import { creatureWarning, diveTickScale } from './simulation';
import { hash, nearby, trench, thrust, type Dive } from './simulation';

export type Camera = { x: number; y: number };
type Fish = ReturnType<typeof nearby>[number];

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, angle = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
}

function fishArt(ctx: CanvasRenderingContext2D, fish: Fish, time: number, highlighted: boolean) {
  const { x, y, family, facing, size: s, hue, phase } = fish;
  const beat = Math.sin(time * 3 + phase);
  const luminous = 'hsl(' + hue + ' 84% 68%)';
  const trace = 'hsl(' + hue + ' 50% 41%)';
  const bodyPaint = ctx.createLinearGradient(0, -s, 0, s);
  bodyPaint.addColorStop(0, 'hsl(' + hue + ' 37% 36%)');
  bodyPaint.addColorStop(.48, 'hsl(' + hue + ' 45% 19%)');
  bodyPaint.addColorStop(1, '#0d181c');
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 1.15;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = trace;
  ctx.fillStyle = bodyPaint;
  if (family === 0) {
    ctx.translate(0, beat * 3);
    const width = s * (1 + beat * .08);
    ctx.beginPath();
    ctx.moveTo(-width, 1);
    ctx.bezierCurveTo(-width, -s, width, -s * 1.48, width, 1);
    ctx.bezierCurveTo(width * .5, s * .39, -width * .52, s * .36, -width, 1);
    ctx.fill(); ctx.stroke();
    for (let i = -3; i <= 3; i++) {
      const px = i * s * .22;
      ctx.beginPath();
      ctx.moveTo(px, s * .17);
      ctx.bezierCurveTo(px + beat * s * .55, s * .55, px - beat * s * .58, s * .96, px + Math.sin(time * 2 + i) * s * .42, s * 1.42);
      ctx.stroke();
      ctx.fillStyle = luminous;
      ellipse(ctx, px, -s * (.31 + ((i % 2) * .09)), 1.6, 1.4);
      ctx.fill();
    }
  } else if (family === 2) {
    ctx.scale(facing, 1);
    for (let i = 8; i >= 0; i--) {
      const ratio = 1 - i / 12;
      const py = Math.sin(time * 3 - i * .42 + phase) * s * .34 * (1 - ratio);
      ellipse(ctx, s * (.64 - i * .29), py, s * .42 * ratio, s * .35 * ratio);
      ctx.fillStyle = i % 2 === 0 ? bodyPaint : '#263944';
      ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = luminous;
    ellipse(ctx, s * .75, -s * .1, 2, 2); ctx.fill();
  } else if (family === 3) {
    ctx.scale(facing, 1);
    ctx.beginPath();
    ctx.moveTo(-s * 1.45, 0);
    ctx.quadraticCurveTo(-s * 1.02, -s * .3, -s * .34, -s * .34);
    ctx.quadraticCurveTo(s * .34, -s * (1 + beat * .16), s * 1.2, -s * .51);
    ctx.lineTo(s * .42, 0);
    ctx.lineTo(s * 1.2, s * .53);
    ctx.quadraticCurveTo(0, s * (1 - beat * .16), -s * .38, s * .3);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * .95, 0);
    ctx.quadraticCurveTo(-s * 1.7, -beat * s * .35, -s * 2.05, s * .22); ctx.stroke();
    ctx.fillStyle = luminous;
    ellipse(ctx, s * .36, 0, 2.1, 2.1); ctx.fill();
  } else {
    ctx.scale(facing, 1);
    const squid = family === 4;
    const crab = family === 5;
    ellipse(ctx, 0, 0, s * (squid ? .9 : .84), s * (crab ? .54 : .54));
    ctx.fill(); ctx.stroke();
    if (squid || crab) {
      for (let i = -3; i <= 3; i++) {
        const px = s * (i / 5);
        ctx.beginPath();
        if (crab) {
          ctx.moveTo(px, s * .22);
          ctx.quadraticCurveTo(px * 1.48, s * .45, px * 1.62 + beat * 3, s * .94);
        } else {
          ctx.moveTo(-s * .47, px * .6);
          ctx.bezierCurveTo(-s * .88, px, -s * 1.28, px - beat * 4, -s * 1.7, px * 1.1 + Math.sin(time * 2 + i) * 5);
        }
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(-s * .6, 0);
      ctx.lineTo(-s * 1.35, -s * .46 + beat * 4);
      ctx.lineTo(-s * 1.19, s * .44 + beat * 4);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * .37, -s * .34);
      ctx.quadraticCurveTo(s * .52, -s * 1.12, s * 1.23, -s * .82 + beat * 3); ctx.stroke();
      ctx.fillStyle = luminous;
      ellipse(ctx, s * 1.23, -s * .82 + beat * 3, 2.8, 2.8); ctx.fill();
    }
    ctx.fillStyle = luminous;
    ellipse(ctx, s * .43, -s * .13, 2.7, 2.7); ctx.fill();
    for (let i = 0; i < 4; i++) {
      ellipse(ctx, s * (.11 - i * .16), s * .18, 1.3, 1.3); ctx.fill();
    }
  }
  if (highlighted) {
    ctx.strokeStyle = luminous;
    ctx.globalAlpha = .9;
    ellipse(ctx, 0, 0, s * 1.53, s * 1.42); ctx.stroke();
  }
  ctx.restore();
}

function wallArt(ctx: CanvasRenderingContext2D, seed: number, model: number, top: number, bottom: number, left: number, right: number, side: 'left' | 'right') {
  const start = Math.floor(top / 20) * 20;
  const end = bottom + 24;
  const sign = side === 'left' ? -1 : 1;
  const edge = side === 'left' ? left - 80 : right + 80;
  const rock = ctx.createLinearGradient(left, 0, right, 0);
  rock.addColorStop(0, side === 'left' ? '#0c252c' : '#1b4549');
  rock.addColorStop(1, side === 'left' ? '#1b4143' : '#0b2028');
  ctx.beginPath();
  ctx.moveTo(edge, start);
  for (let y = start; y < end; y += 20) ctx.lineTo(trench(seed, y, model)[side], y);
  ctx.lineTo(edge, end); ctx.closePath();
  ctx.fillStyle = rock; ctx.fill();
  ctx.save();
  ctx.clip();
  for (let y = Math.floor(top / 43) * 43; y <= bottom + 100; y += 43) {
    const marker = Math.floor(y / 43);
    const r = hash(seed, marker * 535 + sign);
    const origin = trench(seed, y, model)[side];
    const a = origin + sign * (15 + r * 36);
    const b = origin + sign * (65 + r * 150);
    ctx.fillStyle = r > .58 ? '#234b4b' : r > .29 ? '#173239' : '#0d272f';
    ctx.globalAlpha = .47 + r * .27;
    ctx.beginPath(); ctx.moveTo(origin, y);
    ctx.lineTo(a, y - 28 + r * 30);
    ctx.lineTo(b, y + 35 - r * 50);
    ctx.lineTo(a + sign * 35, y + 62);
    ctx.lineTo(origin, y + 25); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#769187'; ctx.globalAlpha = .15;
    ctx.beginPath(); ctx.moveTo(a, y - 28 + r * 30); ctx.lineTo(b, y + 35 - r * 50); ctx.stroke();
    if (r > .65) {
      ctx.globalAlpha = .60; ctx.strokeStyle = '#3c8275';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.moveTo(a + i * sign * 4, y + 10);
        ctx.quadraticCurveTo(a + i * 8 * sign, y - 17, a + sign * (i * 11 - 2), y - 29 - i * 4); ctx.stroke();
      }
    }
  }
  ctx.restore();
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#70a29880';
  ctx.beginPath();
  for (let y = start, first = true; y < end; y += 12, first = false) {
    const x = trench(seed, y, model)[side];
    if (first) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

export function drawScene(ctx: CanvasRenderingContext2D, w: number, h: number, dive: Dive, camera: Camera, time: number, scale: number) {
  const viewW = w / scale;
  const viewH = h / scale;
  const originX = viewW / 2;
  const originY = viewH * .33;
  const left = camera.x - originX;
  const right = left + viewW;
  const top = camera.y - originY;
  const bottom = top + viewH;
  const wallpaper = ctx.createLinearGradient(0, 0, w, h);
  const band = Math.min(1, Math.max(0, dive.y / 4000));
  wallpaper.addColorStop(0, '#112f38');
  wallpaper.addColorStop(.60, band < .6 ? '#0b262f' : '#1c2339');
  wallpaper.addColorStop(1, '#071219');
  ctx.fillStyle = wallpaper;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-left, -top);
  const haze = ctx.createRadialGradient(camera.x, camera.y + 156, 20, camera.x, camera.y + 156, viewH * .71);
  haze.addColorStop(0, '#386f6d6a');
  haze.addColorStop(.58, '#244e4646');
  haze.addColorStop(1, '#06141c00');
  ctx.fillStyle = haze; ctx.fillRect(left, top, viewW, viewH);
  for (let i = 0; i < 72; i++) {
    const f = hash(dive.seed, i * 147 + 42);
    const g = hash(dive.seed, i * 97 + 62);
    const x = left + ((f * viewW + Math.sin(time * .2 + i) * 20 - camera.x * .23) % viewW + viewW) % viewW;
    const y = top + ((g * viewH - time * (2 + f * 4) - camera.y * .37) % viewH + viewH) % viewH;
    ctx.fillStyle = i % 5 === 0 ? '#a5d5c86e' : '#8ebaac32';
    ellipse(ctx, x, y, .55 + g * 1.18, .55 + g * 1.18); ctx.fill();
  }
  wallArt(ctx, dive.seed, dive.model ?? 1, top, bottom, left, right, 'left');
  wallArt(ctx, dive.seed, dive.model ?? 1, top, bottom, left, right, 'right');

  const [dx, dy] = thrust[dive.heading];
  ctx.save();
  ctx.translate(dive.x, dive.y);
  ctx.rotate(Math.atan2(dy, dx) - Math.PI / 2);
  const lamp = ctx.createRadialGradient(0, 15, 3, 0, 15, 228);
  lamp.addColorStop(0, '#ffe9a4a8'); lamp.addColorStop(.3, '#d3bc7552'); lamp.addColorStop(1, '#fbc75b00');
  ctx.fillStyle = lamp;
  ctx.beginPath(); ctx.moveTo(-4, 13); ctx.lineTo(-111, 229); ctx.lineTo(111, 229); ctx.lineTo(4, 13); ctx.closePath(); ctx.fill();
  ctx.restore();

  const ping = (dive.step - dive.sonar) * diveTickScale(dive.model);
  if (ping >= 0 && ping <= 20) {
    ctx.lineWidth = 2.4 - ping * .08;
    ctx.strokeStyle = 'rgba(107,234,209,' + ((1 - ping / 20) * .72) + ')';
    ellipse(ctx, dive.sonarX, dive.sonarY, Math.max(2, ping * 17), Math.max(2, ping * 17)); ctx.stroke();
  }
  for (const fish of nearby(dive.seed, top - 45, bottom + 45, dive.step, dive.model ?? 1)) {
    const distance = Math.hypot(fish.x - dive.x, fish.y - dive.y);
    const echo = Math.abs(Math.hypot(fish.x - dive.sonarX, fish.y - dive.sonarY) - ping * 17) < 52 && ping < 20;
    ctx.globalAlpha = echo ? 1 : Math.max(.47, 1 - distance / 670);
    fishArt(ctx, fish, time, echo);
    ctx.globalAlpha = 1;
    const warning=creatureWarning(dive,fish);
    if(warning>0){
      const size=fish.size+6;
      ctx.save();
      ctx.strokeStyle='#ff916f';
      ctx.globalAlpha=warning*.93;
      ctx.lineWidth=2;
      ctx.setLineDash([6,5]);
      ellipse(ctx,fish.x,fish.y,size,size);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.save();
  ctx.translate(dive.x, dive.y);
  ctx.rotate(Math.atan2(dy, dx));
  const metal = ctx.createLinearGradient(0, -13, 0, 14);
  metal.addColorStop(0, '#ffe7a0'); metal.addColorStop(.38, '#e6a852'); metal.addColorStop(1, '#97601f');
  ctx.lineWidth = 1.2; ctx.strokeStyle = '#312814';
  if (Math.hypot(dive.vx, dive.vy) > 7) {
    ctx.fillStyle = '#6db4a8b0';
    for (let i = 0; i < 5; i++) {
      const f = (time * 49 + i * 8) % 35;
      ellipse(ctx, -21 - f, Math.sin(f * .25 + i) * (3 + f * .08), 1 + f * .04, 1 + f * .04); ctx.fill();
    }
  }
  ctx.fillStyle = '#9e713d';
  ctx.beginPath(); ctx.moveTo(-10, -3); ctx.lineTo(-26, -12); ctx.lineTo(-24, 10); ctx.lineTo(-10, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = metal; ellipse(ctx, 1, 0, 21, 13); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#40534a';
  ctx.fillRect(-9, -9, 3, 18); ctx.fillRect(-15, -7, 2, 14);
  ctx.fillStyle = '#164f5d'; ellipse(ctx, 7, 0, 8, 8); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#82d8cb'; ellipse(ctx, 9, -3, 3, 1.6, -.35); ctx.fill();
  ctx.fillStyle = '#fff5b9'; ellipse(ctx, 22, 0, 3.8, 3.1); ctx.fill();
  ctx.restore();
  ctx.restore();
  if (((dive.step - dive.hurt) * diveTickScale(dive.model)) < 7) {
    ctx.strokeStyle = 'rgba(231, 97, 72, ' + ((1 - (((dive.step - dive.hurt) * diveTickScale(dive.model))) / 7) * .65) + ')';
    ctx.lineWidth = 11;
    ctx.strokeRect(2, 2, w - 4, h - 4);
  }

  return { x: (dive.x - left) * scale, y: (dive.y - top) * scale };
}
