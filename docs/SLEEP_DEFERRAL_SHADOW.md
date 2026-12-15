# M3a1 — shadow remote sleep deferral (#38)

The engine still advances every NPC at every ordinary world slice. This
diagnostic asks how many dispatches *could* be replaced by a single exact
materialization at a future boundary. It starts with exclusive remote
sleep because the existing engine already supports exact idle horizons
and sleepers cannot participate in ordinary or secondary conversations
or automatic hydration during that activity.

The indexed queue retains one deadline per leased actor. A lease is
strictly bounded before activity completion, midnight and the command
window; it wakes at a committed local-perception/interaction boundary.
It never changes the authoritative world, social scan cadence, report
ordering or save. Each elapsed observation still runs the original
engine and verifies uninterrupted sleep and report conservation.
At wake, independently replay the detached anchor through the existing
actor engine; compare the entire state and effects with the ordinary
world, including reload and final full-day replay.

Run under Node 22:

```sh
node scripts/audit-sleep-deferral.mjs --npcs=100 --days=1 --social=true
node --test test/sleep-deferral-shadow.test.mjs
```

The reported avoided calls are hypothetical and compare quarter-hour
dispatches, not CPU time. In particular with social disabled the normal
one-day command uses one world slice, not 96; do not interpret this
diagnostic's 15-minute observation cadence as an improvement there.

Before production, define a private transaction-local authoritative
actor representation and materialization contract for every consumer:
perception, reservations, consent, global validation, report merging,
midnight settlement, public outputs, failure rollback, load/save and
debug/UI. Preserve deterministic actor order and first error; an actor
must be exact before an observation can use fields affected by time.
No lazy state in a public snapshot. The shadow audit is evidence of
opportunity, not proof that those consumers may be skipped. Extend to
other activities only with separate proofs.
