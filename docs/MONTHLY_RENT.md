# #127: first monthly obligation and explicit payment

The fiction's old daily housing charge lives in `settleMinuteEnd`, shared by
both minute engines. It can put wallets into the red. It is also assumed in
food estimates, bus/fuel forecasts, walking fare checks and the legacy hour
economy. A real switch must update all minute consumers without rewriting
the legacy mode, or budgeting and settlement would diverge. Monthly payroll
does not by itself switch housing. The compatibility fixture crosses the
first month boundary with both engines and keeps exactly one daily charge.

This cut adds a pure prospective fixture contract. It requires the caller
to provide a registered unit and validated parties; it does not claim that a
map home node is a rentable unit. It shares the existing fictional monthly
calendar with wages, including short months, and creates obligations only
for actual dates crossed after opening. Rent is agreed, not inferred from
liquid money or a housing price. One atomic plan pays an explicit amount
from tenant to owner, supports partial settlement and replay by payment ID,
and leaves outstanding debt separate from liquid cash. No automatic charge,
overdraft, historical debt, retroactive prorating, eviction, real law,
world store, save migration or player-facing defaults.

Before activation: catalogue actual units and occupancy separately from
waypoints, make reservations exclusive, define activation order with wages,
commit both balances plus contract together, audit granular/hybrid shared
calendar and all forward quotes, then implement moves without erasing old
obligations. Agreement end, holds, notice, deposits and dispute handling
remain explicit design steps.

## Catalogue evidence before reservations

In actual pilot fixtures (100/500/1,000 NPC), enabled catalogues contain
120/568/1,128 units at 6/22/42 walking nodes. Assigned units number
100/500/1,000 respectively: Alex and Elena share b01-1. The 20/68/128
units without a known assignment are **not** verified rental vacancies.
The source describes geometry and resident identities, not owners,
availability, contract status or willingness to rent. Shops marked
“vacante” are separate and do not imply a housing offer.

At all three sizes 21 actors use authored identity fallback rather than a
canonical residenceUnit, including Alex. The minute validator currently
precludes explicit actor-site fields alongside Alex's food/population;
a move has to reconcile domestic and transport state atomically rather
than overwrite a map node. The diagnostic is internal and read-only.
An offering fixture must supply explicit ownership and availability
for existing units before proving exclusive reservations.
