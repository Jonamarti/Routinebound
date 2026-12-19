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
