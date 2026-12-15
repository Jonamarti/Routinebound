# M3b1: opt-in real sleep materialization experiment (#38)

The default engine and save schema remain unchanged. The diagnostic
`measureNpcSleepDeferral(state, command)` exercises the actual world
transaction with a private, bounded, two-slice sleep scope. It reports
real population actor-dispatch requests, actual calls, batches and
flushes. It is not wired to the game, UI or default benchmarks.

The first slice can retain an already detached, ordinary validated
actor's anchor and publish a private provisional view with an advanced
implicit clock. Only exclusive remote sleep qualifies, strictly before
activity completion, midnight and the command end, with the original
sleep descriptor and no player initiative/active player conversation.
No money, attention, event, secondary, travel or food effect is deferred.
The next compatible slice materializes both slices through the original
actor engine; conservation reports still account for each slice. A
shorter slice, changed priority, social reservation or command exit
flushes the anchor first. On failure, the diagnostic replays the
ordinary transaction to preserve its exact public error and rollback.

## Private consumer contract

- Detail/perception uses stationary place/position, not needs or skills.
- Social candidate filtering rejects exclusive sleep before using needs.
- Encounter/relationship validation checks unchanged activity ownership,
  place and history. No sleeper can be a reserved participant.
- The private slice validator still checks all records for ordinary
  structural, bounded numeric, time, agenda, mobility and social
  invariants. A provisional sleeper has **anchor needs/learning**, not a
  fully current canonical actor. Only those audited readers may see it.
- Flush before reservations, final full public validation, public return,
  save/load or any additional consumer. There is no deferred save state.

This is deliberately not a production correctness or speedup claim.
The test gate compares full state and report serialization against
ordinary commands (including 100 NPCs, split/reloaded advances, local
wake, changed catalogue, disabled policy and late rollback). Default
paired CI benchmarks still use the ordinary engine; add an explicit
opt-in paired benchmark and measure memory and longer replays before
considering activation. If the private observer contract or exact
error-order proof cannot be established, retain the diagnostic only or
replace the representation. Work deferral is not enabled.
