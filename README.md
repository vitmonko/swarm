# SWARM

Bio-mechanical artificial life simulator. Shape the conditions under which life evolves.

**Play:** https://vitmonko.github.io/swarm/

## How to play

Start an experiment, optionally with a seed, and tune five habitat controls: nutrient supply, electrical energy,
mutation pressure, swarm cohesion and repair priority. Supply, power and repair all draw on one shared provisioning
budget.

About once a minute an event arrives: a nutrient shortage, a power disruption, a thermal anomaly or a resource
discovery. You have **25 seconds** to answer. If you don't, the free option is applied automatically. Failed supply
nodes keep running at 30% until restored. Thermal zones last 150 seconds; cooling burns them out about six times faster
and cuts their damage.

Survive 12 minutes and meet all six objectives: population ≥ 150, health ≥ 60%, diversity ≥ 0.15, generation ≥ 5, a
stable final minute and covered maintenance. The objectives panel tracks each one live.

Click an organism (or press <kbd>N</kbd> / <kbd>P</kbd>) to inspect its genome against the colony mean, its vitals and
its lineage.

| Key                                    | Action                         |
| -------------------------------------- | ------------------------------ |
| <kbd>Space</kbd>                       | Pause / resume                 |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> | Choose an event option         |
| <kbd>S</kbd>                           | Cycle speed 1× / 2× / 4×       |
| <kbd>N</kbd> <kbd>P</kbd>              | Next / previous organism       |
| <kbd>Esc</kbd>                         | Clear selection, close dialogs |
| <kbd>R</kbd>                           | Restart with the same seed     |
| <kbd>?</kbd>                           | Shortcut help                  |

Scores are saved in your browser's local storage, and the best five appear on the start screen.

## Architecture

Native HTML, CSS and JavaScript modules on Canvas 2D, with no runtime dependencies, build step or backend.

- `simulation.mjs`: the seeded, fixed-step agent model, with no DOM access, so it runs the same in Node.
- `game.js`: rendering, HUD and input. Resource fields are drawn as one upscaled `ImageData`, and the canvas is scaled
  for high-DPI screens.
- `test.mjs`: behaviour and balance tests.

```sh
npm start                # or: python3 -m http.server 8000
npm test                 # fast behaviour tests
npm run test:balance     # plays full games headless (~30 s)
npm run format           # Prettier
```

A given seed replays identically in the same browser. Exact replays across different browsers aren't guaranteed,
because `Math.cos`, `Math.sin` and `Math.hypot` may differ in their last bits between engines.

### Balance

`npm run test:balance` plays eight seeds two ways. Doing nothing should rarely win; buying interventions with sensible
sliders should win clearly more often and score higher. At the time of writing, that's 1/8 against 6/8 games won.

## Science

Conceptual foundations: agent-based modelling, natural selection, asexual inheritance, stochastic mutation, chemotaxis,
spatial hashing, stigmergy, quorum-related local signals, diffusion and carrying capacity. See Reynolds (1987), _Flocks,
Herds and Schools: A Distributed Behavioral Model_ (doi:10.1145/37402.37406); Miller and Bassler (2001), _Quorum sensing
in bacteria_ (doi:10.1146/annurev.micro.55.1.165).

This is a fictional simulation, not a validated biological model.

## Future ideas

Distributed consensus, detailed phenotype classification, an interactive tutorial, toggles for individual visual layers,
and sharing seeds or scores online.
