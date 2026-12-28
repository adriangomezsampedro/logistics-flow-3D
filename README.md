# Logistics Flow 3D

A 3D dashboard of a small depot, driven by a discrete-event simulation. It answers a common question in operations: **if deliveries are too slow, what should we add: a loading dock or a truck?**

**[Open the live dashboard](https://adriangomezsampedro.github.io/logistics-flow-3D/)**

> **All data is simulated.** The companies are fictional and the figures come from the simulation, not from a real operation.

![Dashboard at 12 orders per hour: the trucks are marked in red as the resource that limits the flow](docs/images/dashboard.png)

## The problem

Orders arrive at a depot at random. They wait until a truck can be loaded, the truck needs a free dock, and then it delivers and returns. Docks and trucks are shared, so a delay in one place causes waiting in another. Averages alone do not show where the limit is.

The dashboard shows the flow, detects which resource limits it and tests what would improve it.

## Results

Main example: 3 docks, 5 trucks, 6 orders per truck, 12 orders per hour, 45 min average loading and 90 min average route. An order is on time if it is delivered in less than 3 h.

| | Total time per order | Change | On-time deliveries | Change |
|---|---|---|---|---|
| No investment | 119.8 min ±2.7 | | 95.0% ±1.5 | |
| A: one more dock | 118.8 min ±2.5 | −1.0 min ±0.4 | 95.4% ±1.4 | +0.4 points ±0.2 |
| **B: one more truck** | **104.3 min ±0.6** | **−15.5 min ±2.3** | **99.7% ±0.1** | **+4.7 points ±1.5** |
| Test: 20% less loading time | 100.2 min ±1.1 | −19.6 min ±1.7 | 99.5% ±0.3 | +4.5 points ±1.3 |

*[`configs/urban-delivery.json`](configs/urban-delivery.json), 30 runs of 120 operating hours after 24 h of warm-up, seed 2026. Values are averages ± 95% confidence interval. Changes are paired differences from "No investment". To get the same figures: `npm run sim -- urban-delivery`.*

## Conclusions

1. **Between the two investments, the truck is the better one.** Trucks are in use 91% of the time, and a load is waiting for a truck 36% of the time. Docks are in use only 51% of the time.
2. **The extra dock makes a clear but unimportant difference.** One minute out of 120 is statistically clear and has little practical value.
3. **Before buying, look at the loading process.** Loading 20% faster saves more time per order than a truck. Of the 19.6 min saved, 9.0 come from the shorter loading and the rest from less waiting. Whether 20% is achievable has to be checked in the real operation.
4. **The answer depends on the demand.** At 10 orders per hour, no resource limits the flow and an extra truck saves only 2.0 min ±0.4.
5. **It also depends on the company.** In the second example, a screw supplier with 1 dock and 4 vans, the dock limits the flow: a second dock saves 20.8 min ±4.2 per box and a fifth van 8.4 min ±2.6 ([`configs/screw-supplier.json`](configs/screw-supplier.json), 30 runs of 100 h after 20 h of warm-up, seed 2026).

Costs are not included, so these results support an investment decision but do not make it.

![Diagnosis panel: trucks limit the flow, with the evidence and the effect of each improvement](docs/images/diagnosis.png)

<details>
<summary>More screenshots</summary>

Comparison of the two investments:

![Table comparing no investment, one more dock and one more truck](docs/images/scenarios.png)

Second company, generated from its configuration file:

![3D view of the screw supplier with one dock, marked in red as the limit](docs/images/screw-supplier.png)

Mobile:

<img src="docs/images/mobile.png" width="300" alt="Dashboard on a mobile screen">

</details>

## How it works

- **Simulation:** each run follows every order from arrival to delivery. The engine is independent of the interface, and the same seed always gives the same result.
- **Bottleneck rule:** a resource limits the flow when it is in use at least 85% of the time **and** something is waiting for it at least 10% of the time. High use without a queue is just efficient.
- **Check of the rule:** the Diagnosis panel then adds one dock, adds one truck and shortens loading, one at a time, to see whether the detected resource really is the limit.
- **Fair comparison:** every option receives the same random orders and times, so the differences come from the change and not from luck.

The full specification is in [docs/MODEL.md](docs/MODEL.md).

## Main assumptions

- Orders arrive independently of each other (Poisson process).
- Loading and route times vary around their average (lognormal distribution, never negative).
- A truck is loaded when 6 orders are waiting, or when the oldest has waited 45 min.
- Trucks and docks are identical, and trucks are available again as soon as they return.

Every value of a company is listed in the Assumptions panel with its source: assumed, estimated or measured. In both examples, all of them are assumed.

## Limitations

- One warehouse. No shifts, breaks, breakdowns, failed deliveries or priorities.
- Loading and route times do not depend on the number of orders, the addresses or the time of day.
- The road in the 3D view is an illustration, not a map.
- The model has not been compared with a real operation.

The complete list is in [docs/MODEL.md](docs/MODEL.md#10-limitations).

## Run it

It needs [Node.js](https://nodejs.org) 22.18 or later.

```
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the website on this computer |
| `npm run sim` | Prints the results of every company |
| `npm test` | Runs the automatic tests |
| `npm run build` | Creates the static website in `dist/` |

The tests check, among other things, that no order is lost or duplicated, that there are never more trucks loading than docks, a small case calculated by hand, and two known results of queueing theory (Little's law and the Pollaczek–Khinchine formula).

Built with TypeScript, Three.js and Vite, without a backend. Every push to `main` is tested and published on GitHub Pages.

## Use it for another company

Each company is one JSON file, and the engine contains no business data. [ADAPTING.md](ADAPTING.md) explains the steps, the questions to ask and how to check the model against real times.
