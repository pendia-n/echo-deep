import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, newDive, repairSteps, trench, diveFrameMs, diveBatchSize } from '../src/game/simulation.ts';

function damagedDive(hull = 75) {
  return { ...newDive(31), y: 230, deepest: 230, hull, repairProgress: repairSteps - 1 };
}

test('hull repair waits for two active minutes, repeats, and caps at full', () => {
  const dive = damagedDive();
  advance(dive, 5);
  assert.equal(dive.hull, 75);
  advance(dive, 5);
  assert.equal(dive.hull, 85);
  assert.equal(dive.repairProgress, 0);

  const almostFull = damagedDive(95);
  advance(almostFull, 5);
  advance(almostFull, 5);
  assert.equal(almostFull.hull, 100);
  assert.equal(almostFull.repairProgress, 0);
});

test('parking clears repair progress and moving outside the reward frontier still repairs', () => {
  const dive = damagedDive();
  for (let frame = 0; frame < repairSteps; frame++) advance(dive, 0);
  assert.equal(dive.hull, 75);
  assert.equal(dive.repairProgress, 0);

  dive.deepest = 1000;
  dive.repairProgress = repairSteps - .5;
  advance(dive, 5);
  assert.equal(dive.active, 0);
  assert.equal(dive.hull, 85);
});

test('a real wall strike resets repairs and a lethal hit cannot heal', () => {
  for (const hull of [75, 25]) {
    const dive = damagedDive(hull);
    dive.x = trench(dive.seed, dive.y).right - 22.25;
    advance(dive, 3);
    assert.equal(dive.hull, hull - 25);
    assert.equal(dive.repairProgress, 0);
  }
});

test('new dives sample twice as often while old dives retain their timing', () => {
  const quick = newDive(31);
  const old = { ...newDive(31), model: 3 };
  assert.equal(diveFrameMs(quick.model), 50);
  assert.equal(diveFrameMs(old.model), 100);
  for (const dive of [old, quick]) assert.equal(diveFrameMs(dive.model) * diveBatchSize(dive.model), 1000);
  advance(quick, 3);
  assert.ok(quick.x > 0);
  assert.equal(quick.step, 1);
});
