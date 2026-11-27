# SWARM
Bio-mechanical artificial life simulator. Shape the conditions under which life evolves.

## Play
Enable GitHub Pages in Settings > Pages, choose Deploy from a branch, main, / (root), and Save. Intended URL: https://vitmonko.github.io/swarm/

Start an experiment, optionally enter a seed, and manage nutrient supply, power, mutation, cohesion and repair. Respond to resource disruptions and thermal anomalies. Click organisms to inspect their genomes. Survive 12 minutes and meet population, health, diversity, generation, stability and maintenance thresholds.

## Architecture
Native HTML/CSS/JavaScript modules, Canvas 2D, no runtime dependencies or backend. simulation.mjs contains the seeded fixed-step agent model; game.js handles rendering and UI. Run locally with a static HTTP server, e.g. python3 -m http.server 8000. Run smoke checks using node test.mjs.

## Science
Conceptual foundations: agent-based modelling, natural selection, asexual inheritance, stochastic mutation, chemotaxis, spatial hashing, stigmergy, quorum-related local signals, diffusion and carrying capacity. See Reynolds (1987), Flocks, Herds and Schools: A Distributed Behavioral Model (doi:10.1145/37402.37406); Miller and Bassler (2001), Quorum sensing in bacteria (doi:10.1146/annurev.micro.55.1.165).
This is a fictional simulation, not a validated biological model.

## MVP limitations
Balance and browser performance require testing. Biomass is represented indirectly by nutrient availability; distributed consensus, detailed phenotype classification, separate tutorial, visual layer toggles and a high-score browser are future features. Scores are saved locally. The initial implementation uses JavaScript rather than TypeScript to avoid a build step.
