/**
 * Lab-only compare-and-write for cooperating browser tabs. The worker's
 * snapshot is not a saved checkpoint until the storage write succeeds.
 */
export function createHybridWorkerCheckpoint({ storage, locks, key }) {
  if (typeof key !== 'string' || !key) throw new TypeError('Expected a lab save key');
  let expectedRaw;
  let initialized = false;
  let pending = false;
  let stale = false;

  function read() {
    const raw = storage.getItem(key);
    if (raw !== null && typeof raw !== 'string') throw new TypeError('Invalid checkpoint read');
    return raw;
  }

  return {
    load() {
      if (pending) throw new Error('Checkpoint write in progress');
      initialized = false;
      expectedRaw = read();
      stale = false;
      initialized = true;
      return expectedRaw;
    },

    async save(raw) {
      if (typeof raw !== 'string' || !raw) throw new TypeError('Expected a serialized checkpoint');
      if (pending) return 'busy';
      if (stale) return 'stale';
      if (!initialized || typeof locks?.request !== 'function') return 'unavailable';

      pending = true;
      try {
        return await locks.request(key, { mode: 'exclusive' }, () => {
          if (read() !== expectedRaw) {
            stale = true;
            return 'stale';
          }
          storage.setItem(key, raw);
          expectedRaw = raw;
          return 'saved';
        });
      } catch {
        return 'unavailable';
      } finally {
        pending = false;
      }
    },
  };
}
