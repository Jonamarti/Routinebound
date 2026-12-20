import assert from 'node:assert/strict';
import test from 'node:test';
import { createHybridWorkerCheckpoint } from '../scripts/labs/hybrid-worker-checkpoint.mjs';

const key = 'worker-lab';
function fixture() {
  const values = new Map([[key, 'checkpoint0'], ['ordinary', 'untouched']]);
  let tail = Promise.resolve();
  const storage = {
    getItem: (name) => values.get(name) ?? null,
    setItem: (name, value) => values.set(name, value),
  };
  const locks = {
    request(name, options, action) {
      assert.equal(name, key);
      assert.deepEqual(options, { mode: 'exclusive' });
      const result = tail.then(action);
      tail = result.catch(() => {});
      return result;
    },
  };
  return { values, storage, locks, key };
}

test('first confirmed write wins even when the stale tab is further ahead', async () => {
  const f = fixture();
  const left = createHybridWorkerCheckpoint(f);
  const right = createHybridWorkerCheckpoint(f);
  assert.equal(left.load(), 'checkpoint0');
  assert.equal(right.load(), 'checkpoint0');
  assert.deepEqual(await Promise.all([left.save('checkpoint5'), right.save('checkpoint15')]), ['saved', 'stale']);
  assert.equal(await right.save('checkpoint15'), 'stale');
  assert.equal(f.values.get(key), 'checkpoint5');
  assert.equal(right.load(), 'checkpoint5');
  assert.equal(await right.save('checkpoint20'), 'saved');
  assert.equal(f.values.get('ordinary'), 'untouched');
});

test('missing locks and write failure cannot acknowledge or alter the checkpoint', async () => {
  const f = fixture();
  const noLocks = createHybridWorkerCheckpoint({ ...f, locks: undefined });
  noLocks.load();
  assert.equal(await noLocks.save('checkpoint15'), 'unavailable');
  const storage = { ...f.storage, setItem() { throw new Error('quota'); } };
  const denied = createHybridWorkerCheckpoint({ ...f, storage });
  denied.load();
  assert.equal(await denied.save('checkpoint15'), 'unavailable');
  assert.equal(f.values.get(key), 'checkpoint0');
});

test('a queued write is not acknowledged early and rejects an overlapping write or load', async () => {
  const f = fixture();
  const s = createHybridWorkerCheckpoint(f);
  assert.equal(await s.save('checkpoint5'), 'unavailable');
  s.load();
  const promise = s.save('checkpoint5');
  assert.equal(f.values.get(key), 'checkpoint0');
  assert.throws(() => s.load(), /in progress/);
  assert.equal(await s.save('checkpoint15'), 'busy');
  assert.equal(await promise, 'saved');
  assert.equal(f.values.get(key), 'checkpoint5');
});

test('failed initial read and failed in-lock reread prevent writes', async () => {
  const f = fixture();
  let unreadable = true;
  const storage = { ...f.storage, getItem(name) {
    if (unreadable) throw new Error('read');
    return f.storage.getItem(name);
  } };
  const s = createHybridWorkerCheckpoint({ ...f, storage });
  assert.throws(() => s.load(), /read/);
  assert.equal(await s.save('checkpoint5'), 'unavailable');
  unreadable = false;
  assert.equal(s.load(), 'checkpoint0');
  unreadable = true;
  assert.equal(await s.save('checkpoint5'), 'unavailable');
  assert.equal(f.values.get(key), 'checkpoint0');
});
