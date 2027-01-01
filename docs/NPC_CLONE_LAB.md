# M2c4 clone lab (#38)

This is an isolated research branch based on M2c2. It changes no engine
code, saved state, actor validation, social cadence or public behavior.

Run under Node 22:

```sh
node scripts/benchmark-npc-clone.mjs --npcs=100 --pairs=5 --iterations=5
node --test test/npc-clone-lab.test.mjs
```

The corpus uses real committed 100-NPC snapshots from the social world
over one day. Each trial copies the same masked actor graph and reattaches
the existing week, corresponding to the detached-week path. Candidate
results are checked against native structuredClone, including serialized
key order, before timing. The guarded variant rejects aliases, cycles,
accessors, exotic prototypes and unsupported properties, falling back to
a complete native clone of the masked graph. The prequalified variant is
an optimistic upper bound only on the already-verified fixed corpus.
It is intentionally not exposed to the production engine.

Report paired medians and ranges, not a threshold assertion. These
microbenchmarks do not measure a full command, end-to-end memory usage
or production speedup. If a candidate wins here, next prove eligibility
across actual internal actor transitions and rollback; compare complete
state/report fingerprints, all existing gates, 28-day replays and full
paired benchmarks on the same runner. Preserve public snapshot isolation,
ordinary alias/cycle behavior and native fallback. Do not merge an
engine change before the independent M2c3 comparison is accepted.
