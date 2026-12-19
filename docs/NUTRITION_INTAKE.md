# #125: first verified intake boundary, QA only

Read consumed portions from committed inventory, not from cash, bank
withdrawals, prepared food, elapsed actions or changes in satiety. Alex’s
current physical recipe consumes one rice and one vegetable portion per meal;
the output counts those recipe portions only when the meal is actually eaten.
Aggregate NPC stock proves a consumed portion but has no per-meal ingredient
provenance. Neither ledger implies nutrient quantities in human units.

The observer compares checkpoints of one actor and one continuous play
trajectory over (start, end]. Missing models or a model change are unobserved,
not assumed to be zero. No retention, write, historical inference or runtime
activation is added. Neither the UI nor public player observation exposes
NPC groceries or nutritional evidence. Tests cover a physical shared-bank
visit and cancellation/restore, spoilage, and detailed/compact NPC parity.
This slice is independent of the contributory benefits drafts.

Next: define a named fictional food profile/version shared by both food
resolutions, then verify conserved nutrient transfer through recipes and
storable portions. Do not infer nutrition from cash, or add bodily reserves,
deficiency, or recovery before proving the flow and selecting its units.

## 35-day matched stress measurement

Reuse the matched monthly economy QA harness from the bank audit, with
identical 100 NPC plus Alex, same initial stress cohort and audits of each
payment. The two policies retain the same aggregate NPC reserves; the only
difference is the shared bank. No scripted visits by Alex. At each simulated
midnight record the actual portions consumed since the previous midnight;
zero on that window means none recorded, not fasting or measured deficiency.
Both representations must match per actor, per day, after regular restores.
Track NPC-days without a meal, portions in the stressed cohort, and Alex
separately. Do not equate bank visits or donated portions to food eaten.
