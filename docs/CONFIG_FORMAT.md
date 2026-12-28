# Configuration format

One company = one JSON file in `configs/`. The website finds every file in that folder when it is built and lists it in the company selector. The rules behind each value are in [MODEL.md](MODEL.md).

## Data points

Every business value has the same shape:

```json
{ "value": 45, "unit": "min", "source": "assumed", "note": "Why this value" }
```

| `source` | Meaning |
|---|---|
| `assumed` | Proposed without company data |
| `estimated` | Given by someone who knows the operation, not measured |
| `measured` | Calculated from records. The note should state the period and sample size |

Units are fixed per field. The validator rejects any other unit instead of converting it silently.

## Fields

"DP" marks a data point.

| Field | Unit | Rule |
|---|---|---|
| `formatVersion` | – | `1` |
| `id` | – | Lowercase letters, digits and hyphens; same as the file name |
| `company.name`, `company.description`, `company.question` | – | Non-empty text |
| `company.fictional` | – | `true` or `false` |
| `terms.unit`, `terms.vehicle`, `terms.destination` | – | `{ "singular", "plural" }`, used in every interface text |
| `operatingDay.startHour` DP | `h` | 0 to under 24; used for clock labels |
| `operatingDay.length` DP | `h` | Whole number, 1–24; start + length ≤ 24 |
| `resources.docks` DP | `docks` | Whole number, 1–12 |
| `resources.trucks` DP | `trucks` | Whole number, 1–30 |
| `resources.capacity` DP | `units/truck` | Whole number, ≥ 1 |
| `demand.ratePerHour` DP | `units/h` | > 0; average over the operating day |
| `demand.hourlyProfile` DP | `multiplier` | Optional. `value` is a list with one number ≥ 0 per operating hour and an average of 1 (±0.01) |
| `loading.mean` DP | `min` | > 0 |
| `loading.cv` DP | `ratio` | 0–2; 0 means constant |
| `route.mean` DP | `min` | > 0 |
| `route.cv` DP | `ratio` | 0–2 |
| `deadline` DP | `min` | > 0 |
| `release.rule` | – | `full`, `full_or_max_wait` or `fixed_schedule` |
| `release.maxWait` DP | `min` | > 0; required only with `full_or_max_wait` |
| `release.times` DP | `min` | Required only with `fixed_schedule`. `value` is an increasing list of minutes after opening, each inside the operating day |
| `bottleneck.occupancyThreshold` DP | `ratio` | Over 0, up to 1 |
| `bottleneck.queueShareThreshold` DP | `ratio` | 0–1 |
| `bottleneck.liveWindow` DP | `min` | > 0 |
| `simulation.warmup` DP | `h` | ≥ 0, operating hours |
| `simulation.horizon` DP | `h` | > 0, operating hours measured after the warm-up |
| `simulation.replications` DP | `runs` | Whole number, ≥ 30 |
| `simulation.seed` | – | Whole number, ≥ 0 |
| `scenarios.reference`, `scenarios.a`, `scenarios.b` | – | `{ "name", "overrides" }` |

`truck` and `dock` in field names and units are fixed technical names. The interface uses `terms`.

## Scenarios

`overrides` lists only what changes from the base values:

```json
"a": {
  "name": "Add one dock",
  "overrides": {
    "resources.docks": { "value": 4, "unit": "docks", "source": "assumed", "note": "Base + 1" }
  }
}
```

- Overrides are absolute values applied to the **base**, not to `reference`. A change shared by all scenarios must appear in each one.
- `reference` is the "do nothing" case that A and B are compared with.
- Allowed paths: numeric data points in `resources`, `demand`, `loading`, `route`, `deadline` and `release`.
- An overridden configuration must pass the same validation as the base.

## Validation

**Errors** block loading and state the path, the value found and what was expected. For example:

```
resources.docks.value: expected a whole number from 1 to 12, got 0
```

Unknown fields are errors, so that a typo is never ignored.

**Warnings** allow loading but are displayed:

- demand reaches 95 % of the theoretical capacity
- average loading + route time is longer than the deadline
- `maxWait` is not shorter than the deadline
- the live window is shorter than one average truck cycle

## Outside this format

Different truck types, several warehouses, shifts or priorities need an engine change, not a workaround in the file.
