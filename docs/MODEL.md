# Simulation model

Specification of the engine in `src/sim/`. All example data is fictional.

The model answers one kind of question: **in a depot with shared docks and a shared fleet, which resource limits the flow, and what happens if we change it?** Business values live in `configs/*.json` (see [CONFIG_FORMAT.md](CONFIG_FORMAT.md)); this document describes only the rules.

## 1. Flow

1. A delivery unit (order, box, pallet) **arrives** and waits in the warehouse.
2. The **release rule** decides when a load is due.
3. When a load is due and a truck is free, the truck is **assigned** up to `capacity` units, oldest first.
4. The truck takes a free dock or joins the **dock queue** (first come, first served).
5. It **loads**, frees the dock and leaves.
6. It **delivers** units one by one along the route.
7. It **returns** and is available again immediately.

If no truck is free, units stay in the warehouse. A late truck takes every eligible unit that fits, including units that arrived after the load became due.

### Release rules

| Rule | A load is due when |
|---|---|
| `full` | `capacity` units are waiting |
| `full_or_max_wait` | `capacity` units are waiting, or the oldest has waited `maxWait` |
| `fixed_schedule` | A scheduled time is reached. Everything waiting at that moment is released, in as many trucks as needed; the last load may be partial. Later arrivals wait for the next time |

With `full`, some units may remain in the warehouse with no departure planned. They are reported as pending.

## 2. Randomness

| Quantity | Distribution | Why |
|---|---|---|
| Arrivals | Poisson process: exponential gaps | Standard model for many independent customers. Gaps are never negative |
| Loading time | Lognormal | Always positive and right-skewed: long delays are more likely than equally large time savings |
| Route time | Lognormal | Same reasons |

Lognormal times are configured by mean `m` and coefficient of variation `cv` (standard deviation / mean), which can be calculated directly from measured times:

```
sigma² = ln(1 + cv²)      mu = ln(m) − sigma² / 2
```

A normal distribution was rejected because it can produce negative times, and truncating it would shift the mean.

If an hourly profile is set, the arrival rate is `ratePerHour × multiplier(hour)`, sampled by thinning.

**Deliveries along the route:** a truck with `n` units and route time `R` delivers unit `i` at `R × i / (n + 1)` after departure. The last segment is the return to the depot.

## 3. Time

- The internal time unit is the minute.
- The simulation covers **operating time only**. Closed hours are cut out: work in progress at closing continues at the next opening. Shifts, breaks and overtime are not modelled.
- Each run starts empty. The **warm-up** is discarded, and indicators use the **measurement window** that follows.

## 4. Indicators

All are calculated over the measurement window.

| Indicator | Definition |
|---|---|
| Total time per unit | Delivery − arrival, averaged over units delivered in the window |
| Dock wait | Dock occupied − truck assigned and ready, averaged over loads that start loading in the window. Zero waits count |
| Truck use | Time loading or on route / (trucks × window). Waiting for a dock is **not** use |
| Dock use | Time loading / (docks × window) |
| On-time deliveries | Units delivered within the deadline / units delivered |
| Warehouse wait | Truck assigned − arrival, averaged over units assigned in the window. Supporting figure |
| Pending | Units not yet delivered at the end, split into **within deadline** and **overdue** |

On time means strictly less than the deadline.

On-time deliveries alone can mislead: in an overloaded system, the worst delays have not been delivered yet. Pending and overdue units are therefore always shown beside it.

## 5. Bottleneck detection

For each resource, two signals are measured in the same window:

| Resource | Occupancy | Queue present when |
|---|---|---|
| Docks | Dock use | At least one assigned truck is waiting for a dock |
| Trucks | Truck use | A load is due and no truck is free |

A resource **limits the flow** when both hold:

- occupancy ≥ `occupancyThreshold`
- a queue is present for at least `queueShareThreshold` of the window

If both resources qualify, the one with higher occupancy is marked; a tie is decided by the larger queue share. If none qualifies, the interface says that no resource limits the flow.

- **Why two signals:** high occupancy without a queue is efficient use, and a short queue at low occupancy is random variation.
- **Why waiting trucks are not "used":** when docks limit, trucks are stuck in the dock queue. Counting that as use would blame the fleet for a dock problem.

### Live view and diagnosis

- The **live view** plays the first replication, from the end of the warm-up to the end of the measurement window. It applies the rule to a recent window (`liveWindow`), so it describes the present and can flag a temporary peak. Changing docks, trucks or demand recalculates that run from the start with the same seed.
- The **Diagnosis panel** applies it to the averages of all replications. Conclusions must come from here.

## 6. Experiments

**Replications:** at least 30 independent runs per case. Results show the mean and the 95 % confidence interval (Student's t).

**Common random numbers:** arrivals, loading and routes use separate random streams derived from the seed. Replication `k` gives every scenario the same arrivals, and trip `j` the same underlying random draws. Differences then come mainly from the change being tested.

**Comparison:** scenarios are compared by the mean and 95 % interval of the **paired difference** per replication. If that interval contains zero, the interface reports no clear difference.

**Diagnosis tests**, one change at a time against the current settings: +1 dock, +1 truck, −20 % mean loading time (same `cv`). The detection is **confirmed** when adding the limiting resource clearly reduces the total time and adding the other resource does not clearly reduce it more. Otherwise the panel says that the tests do not confirm it.

**Better option between A and B:** decided by total time and on-time deliveries. If each option is clearly better in one of them, the result is reported as mixed. Truck use is shown without a verdict: high use is good for costs and bad for waiting times.

**How to read the results**

- "Clear" means statistically clear. A difference can be clear and still too small to matter, so the size is always shown.
- The 95 % applies to each interval separately. With many comparisons, an occasional false difference is expected.
- Shorter loading helps twice: each unit spends less time being loaded, and docks and trucks are free sooner. The panel separates the two effects.
- The 20 % reduction is a test, not a promise. Whether it is achievable has to be checked in the real operation.

## 7. Capacity check

Long-run upper limits, in units per hour, with full loads and mean times in minutes:

```
trucks: trucks × capacity × 60 / (loading + route)
docks:  docks  × capacity × 60 / loading
```

The lower value caps the flow. The interface warns when demand reaches 95 % of it, because results then depend on how long the simulation runs. At 100 % or more the backlog grows without limit.

Partial loads and dock waiting reduce the real capacity, so passing this check does not guarantee stability.

Docks can only limit before trucks when `trucks / docks > (loading + route) / loading`.

| Example | Truck limit | Dock limit | Demand |
|---|---|---|---|
| Urban delivery, base | 13.3 orders/h | 24 orders/h | 10 orders/h |
| Urban delivery, scenarios | 13.3 orders/h | 24 orders/h | 12 orders/h |
| Screw supplier | 27.4 boxes/h | 24 boxes/h | 21 boxes/h |

## 8. Reproducibility and verification

- Same configuration + same seed = same result.
- Playback only chooses how far to advance the simulated clock. It never changes event order or random draws.
- Simultaneous events are processed in this order: delivery, loading finished, truck return, arrival, scheduled departure, maximum wait reached. A unit that arrives exactly at a scheduled departure is therefore included.

Automatic tests (`npm test`) cover: no unit lost or duplicated, trucks loading never exceed docks, a small case calculated by hand, same seed gives the same result, playback speed does not change results, every release rule, Little's law (`L = λW`), and the exact waiting time of an M/G/1 queue (Pollaczek–Khinchine formula).

## 9. What the 3D view shows

The scene is generated from the number of docks and trucks, the capacity and the words of the company file. It reads the simulation and never changes it.

- **From the simulation:** units waiting, dock occupied, truck status, load on board, progress along the route and the moment of each delivery.
- **Only illustration:** the ring road and its destinations are not a map. Distances mean nothing; the position on the road is the share of the route time that has passed. A truck with a full load passes each destination at the exact time of the delivery (up to 20 destinations are drawn).
- **No simulated time:** a truck moves between its parking place, the queue and a dock in a short glide, but the model treats these movements as immediate. Add them to the loading time if they matter.
- At most 240 waiting units are drawn; the label always gives the real number.

## 10. Limitations

- One warehouse, identical trucks and docks, one capacity measure. No weight or volume.
- No driver breaks, shifts, breakdowns, returns, failed deliveries or priorities.
- Route time does not depend on the number of units, the addresses or the time of day.
- Loading time does not depend on the number of units.
- Docks are used only for loading.
- Costs are not included: the model shows operational effect, not return on investment.
