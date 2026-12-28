# Logistics Flow 3D

Portfolio project: a 3D dashboard of a fictional logistics company, driven by a discrete-event simulation. It must also accept other companies' data through a configuration file.

- Speak Spanish with the user. Interface, code and documents are in English.
- Specification: `docs/MODEL.md` (rules, indicators) and `docs/CONFIG_FORMAT.md` (company files). Read both before changing the engine or a configuration. If the code must differ, update them in the same change.

## Status

Phases 0 to 4 approved. Phase 5 (mobile, publishing workflow, README, ADAPTING.md) prepared, waiting for the user's approval. The website is not online until the user creates the GitHub repository; then add its address to the README.

| Phase | Scope |
|---|---|
| 0 | Model, assumptions, configuration format |
| 1 | Simulation, validation and tests with both examples |
| 2 | 2D panel with controls |
| 3 | 3D scene |
| 4 | Scenario comparison and diagnosis |
| 5 | Mobile, GitHub Pages, README, ADAPTING.md |

After each phase: run the tests, tell the user how to check it, explain the key decisions so they can defend them in an interview, and **wait for approval**. Update this section.

## Commands

- `npm run dev`: local website
- `npm run build`: type check and static website in `dist/`
- `npm test`: automatic tests
- `npm run typecheck`: type check
- `npm run sim`: indicators, scenario comparison and diagnosis of every company; `npm run sim -- <id>` for one. It uses the same code as the website, so the figures must match

Node runs the TypeScript files directly, so imports need the `.ts` extension.

## Stack and structure

TypeScript, Vite, Three.js and Vitest. No interface framework. Replications run in a Web Worker (`src/analysis/worker.ts`). Three.js is loaded after the page, only from `src/scene/`.

```
configs/       one JSON file per company
src/config/    format and validation
src/sim/       engine; must not import from ui, scene or the DOM
src/analysis/  replications, intervals, paired comparison, bottleneck, diagnosis
scripts/       command line tools
src/ui/        panel and controls; texts are generated in texts.ts and analysisTexts.ts
src/scene/     3D; only reads simulation state; must not import from ui, config or analysis
tests/  docs/
.github/workflows/pages.yml   tests, builds and publishes every push to main
```

## Rules

- No business data in the engine, panel or 3D scene. It belongs in `configs/`.
- Never use `Math.random()` or the system clock in `src/sim/`. Playback speed must not change results.
- Never invent figures. Published results come from real runs of this simulation; state the configuration, seed and replications.
- Diagnosis text is generated from results. If no resource limits the flow, say so.
- Do not change the agreed example values without telling the user first.
- The live view plays replication 1 of the run plan. Changing a control recalculates that run from the start with the same seed.
- Keep "Simulated data" visible in the interface.
- README figures come from `npm run sim`. If a configuration or the engine changes, update the figures and the screenshots in `docs/images/`.
- Bottlenecks are shown with text or an icon as well as colour.

## Out of scope for V1

Real maps, several warehouses, backend, user accounts, visual configuration editor, plugin system.

## Adapting to another company

1. Create a **new** file in `configs/`. Do not modify existing ones.
2. Ask the user for whatever is missing.
3. Point out inconsistencies, such as demand above capacity or a deadline shorter than loading + route.
4. Mark anything you propose as `"source": "assumed"`, with a note.
5. If the company does not fit the format, explain which engine change is needed and ask before making it.
6. Warn against publishing confidential data: everything in `configs/` is public on the website.
7. Before trusting a diagnosis, compare the simulation with the company's real times.
