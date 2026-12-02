// The browser and the Worker replay the same fixed-rate submarine physics.
export const frameMs = 100;
export const diveFrameMs = (model = 1) => model >= 4 ? 50 : frameMs;
export const diveBatchSize = (model = 1) => 1000 / diveFrameMs(model);
export const diveTickScale = (model = 1) => diveFrameMs(model) / frameMs;
export const repairSteps = 120_000 / frameMs;
export const rewardSteps = 600_000 / frameMs;
export const thrust = [
  [0, 0], [0, -1], [Math.SQRT1_2, -Math.SQRT1_2], [1, 0],
  [Math.SQRT1_2, Math.SQRT1_2], [0, 1], [-Math.SQRT1_2, Math.SQRT1_2],
  [-1, 0], [-Math.SQRT1_2, -Math.SQRT1_2],
] as const;
const clearance = 22;
const specimenGap = (model: number) => model === 1 ? 130 : 218;
export type Dive = {
  seed: number; model?: number; step: number; active: number; repairProgress?: number; x: number; y: number;
  vx: number; vy: number; heading: number; hull: number; wall: boolean;
  hurt: number; sonar: number; sonarX: number; sonarY: number; deepest: number;
  still: number; discoveries: number[]; creatureContacts: number[];
};

export function hash(seed: number, key: number) {
  let n = Math.imul(seed ^ (key | 0), 0x85ebca6b);
  n ^= n >>> 16;
  n = Math.imul(n, 0xc2b2ae35);
  n ^= n >>> 13;
  return (n >>> 0) / 4294967296;
}

export function trench(seed: number, y: number, model = 2) {
  const depth = Math.max(0, y);
  const ease = Math.min(1, Math.max(0, (depth - 180) / 800));
  const phase = hash(seed, 125) * 6.283;
  const middle = (Math.sin(depth / 445 + phase) * 168
    + Math.cos(depth / 220 + phase * 2) * 61
    + Math.sin(depth / 1400 + phase) * 96) * ease;
  const half = (model === 1 ? 201 - Math.min(53, Math.floor(depth / 1100) * 3) : 216 - Math.min(39, Math.floor(depth / 1100) * 2))
    + 29 * Math.sin(depth / 310 + phase)
    + 10 * Math.cos(depth / 69 + phase);
  return { middle, left: middle - half, right: middle + half };
}

const families = ['Jelly', 'Lanternfish', 'Ribbon eel', 'Glass ray', 'Squid', 'Crab'] as const;
export function creature(seed: number, id: number, step: number, model = 2) {
  const base = 385 + id * specimenGap(model) + hash(seed, id * 7 + 1) * (model === 1 ? 58 : 82);
  const tier = Math.min(25, 1 + Math.floor(base / 420));
  const r = hash(seed, id * 7 + 2);
  const phase = hash(seed, id * 7 + 3) * 6.283;
  const size = 14 + tier * .46 + r * 15;
  const family = Math.floor(hash(seed, id * 7 + 4) * families.length);
  const speed = model >= 3 ? 1 + 1.8 * (1 - Math.exp(-base / 3400)) : 1;
  const t = step * diveTickScale(model) / 10 * speed;
  const y = base + Math.sin(t * .53 + phase) * (model >= 3 ? 25 + r * 51 : 11 + r * 24);
  const wall = trench(seed, y, model);
  const fraction = .15 + r * .7 + Math.sin(t * (.55 + tier * .014) + phase) * (.12 + tier * .002);
  const x = wall.left + 18 + (wall.right - wall.left - 36) * Math.max(.06, Math.min(.94, fraction));
  const hue = [190, 44, 294, 158, 348, 28][family] + (tier - 1) * 1.4;
  return {
    id, x, y, tier, size, family, phase, hue, name: families[family],
    damage: model === 1 ? 8 + Math.ceil(tier * 1.1) : 6 + Math.ceil(tier * .68),
    facing: Math.cos(t * (.55 + tier * .014) + phase) >= 0 ? 1 : -1,
  };
}

export function nearby(seed: number, from: number, to: number, step: number, model = 2) {
  const first = Math.max(0, Math.floor((from - (model === 1 ? 460 : 510)) / specimenGap(model)));
  const last = Math.max(-1, Math.ceil((to - 325) / specimenGap(model)));
  const result = [];
  for (let id = first; id <= last; id++) result.push(creature(seed, id, step, model));
  return result;
}

// Predict closest approach within the next 600 ms for the visual warning.
export function creatureWarning(dive: Dive, fish: ReturnType<typeof creature>) {
  const offsetX=fish.x-dive.x, offsetY=fish.y-dive.y;
  if(Math.hypot(offsetX,offsetY)>200)return 0;
  const ahead=creature(dive.seed,fish.id,dive.step+600/diveFrameMs(dive.model),dive.model);
  const moveX=ahead.x-fish.x-dive.vx*.6, moveY=ahead.y-fish.y-dive.vy*.6;
  const speedSquared=moveX*moveX+moveY*moveY;
  const nearest=speedSquared>0?Math.max(0,Math.min(1,-(offsetX*moveX+offsetY*moveY)/speedSquared)):0;
  const gap=Math.hypot(offsetX+nearest*moveX,offsetY+nearest*moveY)-(fish.size*.71+18);
  return Math.max(0,Math.min(1,1-gap/28));
}

export function newDive(seed: number): Dive {
  return {
    seed, model: 4, step: 0, active: 0, repairProgress: 0, x: 0, y: 148, vx: 0, vy: 0, heading: 5,
    wall: false, hull: 100, hurt: -40, sonar: -130, sonarX: 0, sonarY: 148,
    deepest: 148, still: 0, discoveries: [], creatureContacts: [],
  };
}

export function advance(dive: Dive, input: number) {
  if (dive.hull <= 0) return;
  dive.step += 1;
  const direction = input & 15;
  const model = dive.model ?? 1;
  const tickScale = diveTickScale(model);
  if ((input & 16) && (dive.step - dive.sonar) * tickScale >= 34) {
    dive.sonar = dive.step;
    dive.sonarX = dive.x;
    dive.sonarY = dive.y;
  }
  const [dx, dy] = thrust[direction];
  const descent = Math.max(0, dive.y - 1600);
  const topSpeed = model >= 3 ? 99 + 68 * (1 - Math.exp(-descent / 2200)) : 99;
  const handling = model >= 3 ? .84 - .08 * (1 - Math.exp(-descent / 1900)) : .58;
  if (direction > 0) dive.heading = direction;
  const response = model >= 4 ? 1 - (1 - handling) ** tickScale : handling;
  dive.vx += (dx * topSpeed - dive.vx) * response;
  dive.vy += (dy * topSpeed - dive.vy) * response;
  const oldX = dive.x;
  const oldY = dive.y;
  dive.y = Math.max(28, dive.y + dive.vy * tickScale / 10);
  const wall = trench(dive.seed, dive.y, model);
  const low = wall.left + clearance;
  const high = wall.right - clearance;
  dive.x += dive.vx * tickScale / 10;
  const impact = dive.x < low || dive.x > high;
  if (impact) {
    dive.x = Math.max(low, Math.min(high, dive.x));
    dive.vx *= .18;
    if (!dive.wall) {
      dive.hull = Math.max(0, dive.hull - 25);
      dive.hurt = dive.step;
      dive.wall = true;
    }
  } else if (dive.x > low + 13 && dive.x < high - 13) {
    dive.wall = false;
  }
  const hits: number[] = [];
  for (const fish of nearby(dive.seed, dive.y - 130, dive.y + 130, dive.step, model)) {
    const distance = Math.hypot(fish.x - dive.x, fish.y - dive.y);
    if (distance <= fish.size * .71 + 18) {
      hits.push(fish.id);
      if ((dive.step - dive.hurt) * tickScale >= 13 && !dive.creatureContacts.includes(fish.id)) {
        dive.hull = Math.max(0, dive.hull - fish.damage);
        dive.hurt = dive.step;
      }
    }
  }
  dive.creatureContacts = hits;
  const sonarAge = (dive.step - dive.sonar) * tickScale;
  if (sonarAge <= 20) {
    for (const fish of nearby(dive.seed, dive.sonarY - 340, dive.sonarY + 340, dive.step, model)) {
      const d = Math.hypot(fish.x - dive.sonarX, fish.y - dive.sonarY);
      if (Math.abs(d - sonarAge * 17) < 40 && !dive.discoveries.includes(fish.id)) {
        dive.discoveries.push(fish.id);
      }
    }
  }
  // Movement counts only near the expedition frontier. Repeating a safe loop or
  // leaving the submarine parked cannot earn survival minutes.
  dive.deepest = Math.max(dive.deepest, dive.y);
  const moving = direction !== 0 && Math.hypot(dive.x - oldX, dive.y - oldY) > 2.8 * tickScale;
  const nearFrontier = dive.y > Math.max(190, dive.deepest - 420);
  if (moving && nearFrontier && dive.hull > 0) {
    dive.still = dive.y >= dive.deepest - 1 && dive.y > oldY ? 0 : dive.still + tickScale;
    if (dive.still <= 180) dive.active += tickScale;
  }

  // Repairs need uninterrupted navigation, independent of the reward frontier.
  if (dive.hurt === dive.step || dive.hull >= 100 || direction === 0 || Math.hypot(dive.x - oldX, dive.y - oldY) <= .8 * tickScale) {
    dive.repairProgress = 0;
  } else if (dive.hull > 0) {
    dive.repairProgress = (dive.repairProgress ?? 0) + tickScale;
    if (dive.repairProgress >= repairSteps) {
      dive.hull = Math.min(100, dive.hull + 10);
      dive.repairProgress = 0;
    }
  }
}
