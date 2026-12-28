# Adapting the dashboard to another company

> **Do not publish confidential data.** Everything in `configs/` becomes part of the public website, including the notes, and stays in the Git history after it is deleted. For a real company, work in a private copy that is not published, or get written permission and use anonymous or modified figures.

## 1. Check that the model fits

It fits an operation where units wait in one warehouse, are loaded at docks, leave in vehicles of one type and are delivered on a round trip.

It does not cover several warehouses, different vehicle types, shifts, priorities, breakdowns or failed deliveries. Those need a change in the engine, not a workaround in the file. See the [limitations](docs/MODEL.md#10-limitations).

## 2. Ask the company

| Question | Field |
|---|---|
| What do you deliver, with what vehicle and to whom? | `terms` |
| When do you open and for how long? | `operatingDay` |
| How many docks and vehicles are really available on a normal day? | `resources.docks`, `resources.trucks` |
| How many units fit in one vehicle? | `resources.capacity` |
| How many units arrive per hour? Are there peaks? | `demand` |
| How long does loading take, from entering the dock to leaving it? | `loading` |
| How long is a vehicle away, from leaving the dock until it can be loaded again? | `route` |
| When does a vehicle leave: when full, after a maximum wait or at fixed times? | `release` |
| What delivery time do you promise, counted from when? | `deadline` |
| Which two options are you considering? | `scenarios` |

Ask for records rather than opinions where possible. For each order: arrival and delivery time. For each trip: vehicle ready, dock entered, dock left and return.

**From records to values:** for loading and route times, use the average as `mean` and the standard deviation divided by the average as `cv`. If loading takes 40 min on average with a standard deviation of 12 min, `cv` is 0.3. Look at unusual values before removing them: a very long time may be an error or a real problem.

## 3. Create the file

1. Copy `configs/screw-supplier.json` to a new file such as `configs/my-company.json`. Do not change the existing examples.
2. Set `id` to the file name without `.json`.
3. Replace every value. The fields, units and limits are in [docs/CONFIG_FORMAT.md](docs/CONFIG_FORMAT.md).
4. Set the `source` of each value honestly, and explain it in `note`:
   - `measured`: calculated from records. State the period and the number of records.
   - `estimated`: given by someone who knows the operation.
   - `assumed`: proposed without company data.
5. Set `company.fictional` to `false` if it is a real company.
6. In `scenarios`, write only what changes from the base values.

No code needs to change. The website finds the new file by itself.

## 4. Check the file

```
npm run sim -- my-company
npm test
```

Errors name the field, the value found and what was expected. For example:

```
resources.docks.value: expected a whole number from 1 to 12, got 0
```

Warnings do not stop the simulation, but they need an explanation. The usual ones are demand close to or above capacity, and a deadline shorter than loading plus route.

Then run `npm run dev` and select the company at the top of the page.

## 5. Compare with reality before trusting the diagnosis

A model can run without errors and still be wrong. Compare the **Base** column of `npm run sim -- my-company` with records of the same period:

| Indicator | Real | Simulated | Difference |
|---|---|---|---|
| Total time per unit | | | |
| Dock wait | | | |
| Truck use | | | |
| On-time deliveries | | | |

1. **Measure the same thing.** Use the definitions in [docs/MODEL.md](docs/MODEL.md#4-indicators). For example, waiting for a dock does not count as truck use, and closed hours do not count as time.
2. **Do not compare with the input values.** Average loading time will match because you entered it. Total time and dock wait are results, so they are the real test.
3. **Agree on the acceptable difference first**, together with the company. About 10% of the total time is a reasonable starting point, not a standard.
4. **If the difference is larger, look for the cause.** Do not adjust values until the figures match. Common causes:

| Difference | Possible cause |
|---|---|
| Real waiting is longer | Breaks, breakdowns, demand peaks, or fewer vehicles available than stated |
| Real dock wait is longer | Vehicles arrive at the same time, or docks are also used for unloading |
| Real total time is longer, but waiting matches | Deliveries take longer than the route records show |
| Real waiting is shorter | People adapt: they help at busy times or send vehicles out early |

5. **Check a second period** that was not used to obtain the values, ideally with a different demand.

If the model does not match, its diagnosis is not a basis for a decision. If it does match, it still shows only the operational effect: add the costs separately.

## Checklist

- [ ] No confidential data, or the copy is private
- [ ] Every value has an honest source and a note
- [ ] No errors, and every warning is explained
- [ ] Results compared with real times, and the difference accepted by the company
- [ ] A second period checked
