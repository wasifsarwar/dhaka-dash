import assert from 'node:assert/strict';
import test from 'node:test';
import {
  approachSpeed,
  baseSpeed,
  canSpawnWave,
  createRun,
  DIFFICULTY,
  HITBOXES,
  isTraffic,
  POWERUPS,
  seededRandom,
  spawnWave,
  stepRun,
  waveInterval,
  WORLD,
} from '../lib/game/core.ts';

const running = () => {
  const state = createRun();
  state.mode = 'running';
  state.spawnIn = 1000;
  state.crossingIn = 1000;
  return state;
};

test('medium speed and wave intervals ramp gradually and stay bounded', () => {
  assert.equal(baseSpeed(0), 260);
  assert.equal(baseSpeed(75), 440);
  assert.equal(baseSpeed(1000), 440);
  assert.ok(baseSpeed(30) > 320);
  let previous = 0;
  for (let seconds = 0; seconds <= 200; seconds += 0.1) {
    const speed = baseSpeed(seconds);
    assert.ok(speed >= previous && speed <= 440);
    assert.ok(waveInterval(seconds) >= 0.8 && waveInterval(seconds) <= 1.15);
    previous = speed;
  }
});

test('vehicles reverse relative to the road; road hazards and cha do not', () => {
  const state = running();
  state.objects = ['car', 'bus', 'pothole', 'cha'].map((kind, id) => ({
    id,
    kind,
    lane: 0,
    y: 0,
    reverseSpeed: 100,
  }));
  stepRun(state, 0.05, seededRandom(1));
  assert.ok(Math.abs(state.objects[0].y - state.scroll - 5) < 0.001);
  assert.ok(Math.abs(state.objects[1].y - state.scroll - 5) < 0.001);
  assert.equal(state.objects[2].y, state.scroll);
  assert.equal(state.objects[3].y, state.scroll);
  state.mode = 'paused';
  const frozen = JSON.stringify(state);
  stepRun(state, 0.05, seededRandom(1));
  assert.equal(JSON.stringify(state), frozen);
});

test('waves leave an adjacent gap, vary reverse speeds, and use two lanes more often', () => {
  const random = seededRandom(140);
  const state = running();
  state.elapsed = 60;
  let doubles = 0;
  let changes = 0;
  const speeds = new Set();
  for (let i = 0; i < 10000; i++) {
    state.objects = [];
    const before = state.safeLane;
    assert.equal(spawnWave(state, random), true);
    assert.ok(Math.abs(state.safeLane - before) <= 1);
    if (state.safeLane !== before) changes++;
    const hazards = state.objects.filter((object) => isTraffic(object.kind));
    if (hazards.length === 2) doubles++;
    for (const object of hazards) {
      assert.notEqual(object.lane, state.safeLane);
      if (object.kind === 'car' || object.kind === 'bus') {
        assert.ok(
          object.reverseSpeed >= 40 &&
            object.reverseSpeed <= DIFFICULTY.maxReverseSpeed,
        );
        speeds.add(Math.floor(object.reverseSpeed));
      }
    }
  }
  assert.ok(doubles > 6500 && doubles < 8000);
  assert.ok(changes > 7000);
  assert.ok(speeds.size > 30);
});

test('overtaking-wave guard waits without mutating a blocked wave', () => {
  const state = running();
  state.objects = [{ id: 1, kind: 'bus', lane: 0, y: -80, reverseSpeed: 40 }];
  assert.equal(canSpawnWave(state), false);
  const before = JSON.stringify(state);
  assert.equal(spawnWave(state, seededRandom(5)), false);
  assert.equal(JSON.stringify(state), before);
  state.objects[0].y = WORLD.height;
  assert.equal(canSpawnWave(state), true);
});

test('randomized waves retain a lane-change window through speed and boost changes', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const random = seededRandom(seed);
    const state = running();
    const dt = 1 / 120;
    const groups = [];
    let nextWave = 1;
    for (let tick = 0; tick < 180 * 120; tick++) {
      state.elapsed += dt;
      state.speed =
        baseSpeed(state.elapsed) *
        (state.elapsed % 29 < 3 ? POWERUPS.boostMultiplier : 1);
      nextWave -= dt;
      if (nextWave <= 0) {
        const firstId = state.nextId;
        if (spawnWave(state, random)) {
          groups.push({
            objects: state.objects.filter(
              (o) => o.id >= firstId && isTraffic(o.kind),
            ),
            entered: null,
            cleared: null,
          });
          nextWave = waveInterval(state.elapsed);
        } else nextWave = 0.08;
      }
      for (const object of state.objects)
        object.y += approachSpeed(state.speed, object) * dt;
      for (const group of groups) {
        if (group.cleared !== null) continue;
        if (
          group.entered === null &&
          group.objects.some(
            (o) => o.y >= WORLD.playerY - (HITBOXES[o.kind].height + 43) / 2,
          )
        )
          group.entered = state.elapsed;
        if (
          group.objects.every(
            (o) => o.y > WORLD.playerY + (HITBOXES[o.kind].height + 43) / 2,
          )
        )
          group.cleared = state.elapsed;
      }
      state.objects = state.objects.filter((o) => o.y < WORLD.height + 140);
    }
    for (let i = 1; i < groups.length; i++) {
      if (groups[i].entered === null || groups[i - 1].cleared === null)
        continue;
      const gap = groups[i].entered - groups[i - 1].cleared;
      assert.ok(gap >= 0.26, `seed ${seed}, wave ${i}: ${gap.toFixed(3)}s gap`);
    }
  }
});

test('shorter protection expires, resets, and spawns less often', () => {
  const random = seededRandom(4);
  const state = running();
  state.powerupIn = 0;
  spawnWave(state, random);
  assert.ok(state.powerupIn >= 15 && state.powerupIn <= 19);
  state.objects = [{ id: 90, kind: 'shield', lane: 1, y: WORLD.playerY }];
  stepRun(state, 0.01, random);
  assert.equal(state.shieldLeft, 4);
  state.objects = [];
  for (let i = 0; i < 90; i++) stepRun(state, 0.05, random);
  assert.equal(state.shieldLeft, 0);
  assert.equal(POWERUPS.boostSeconds, 3);
  assert.equal(createRun().boostLeft, 0);
});

test('fast reversing traffic still collides at the largest frame step', () => {
  const state = running();
  state.elapsed = 75;
  state.objects = [{ id: 1, kind: 'car', lane: 1, y: 465, reverseSpeed: 120 }];
  stepRun(state, 0.05, seededRandom(1));
  assert.equal(state.mode, 'crashed');
  assert.equal(state.crashCause, 'car');
});

test('single-pedestrian crossings still wait for traffic and ignore protection', () => {
  const state = running();
  const random = seededRandom(17);
  state.crossingIn = 0;
  state.objects = [{ id: 1, kind: 'car', lane: 0, y: 300, reverseSpeed: 120 }];
  stepRun(state, 0.05, random);
  assert.equal(state.crossing, null);
  state.objects = [];
  stepRun(state, 0.05, random);
  assert.ok(state.crossing);
  assert.ok(state.crossing.wait > 1);
  state.crossing = { x: 210, y: WORLD.playerY, wait: 0, direction: 1 };
  state.boostLeft = 3;
  state.shieldLeft = 4;
  stepRun(state, 0.01, random);
  assert.equal(state.crashCause, 'pedestrian');
});

test('real eased steering can follow the safe gaps without power-ups', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const random = seededRandom(seed);
    const state = createRun();
    state.mode = 'running';
    let waves = [];
    for (let tick = 0; tick < 180 * 60; tick++) {
      state.objects = state.objects.filter((object) => isTraffic(object.kind));
      waves = waves.filter((wave) =>
        state.objects.some(
          (object) =>
            wave.ids.has(object.id) &&
            object.y <= WORLD.playerY + (HITBOXES[object.kind].height + 43) / 2,
        ),
      );
      if (state.crossing) state.lane = state.crossing.direction === 1 ? 2 : 0;
      else if (waves.length) state.lane = waves[0].safe;
      const firstId = state.nextId;
      stepRun(state, 1 / 60, random);
      const added = state.objects.filter(
        (object) => object.id >= firstId && isTraffic(object.kind),
      );
      if (added.length)
        waves.push({
          ids: new Set(added.map((object) => object.id)),
          safe: state.safeLane,
        });
      assert.equal(
        state.mode,
        'running',
        `seed ${seed}, ${state.elapsed.toFixed(2)}s, ${state.crashCause}`,
      );
      assert.equal(state.boostLeft, 0);
      assert.equal(state.shieldLeft, 0);
    }
  }
});
