// SWARM simulation core: a seeded, fixed-step agent-based model.
// No DOM access here, so it runs identically in the browser and in Node tests.

export const W = 96;
export const H = 64;
export const DT = 0.05;
export const DURATION = 720;
/** Seconds a player has to answer an event before the free option is chosen. */
export const EVENT_WINDOW = 25;
/** Seconds a thermal anomaly lasts if left alone. */
export const HAZARD_LIFE = 150;
export const MAX_AGENTS = 600;
/** Output of a failed supply node relative to a working one. */
export const FAILED_OUTPUT = 0.3;

export const GENES = [
  'Metabolism',
  'Mobility',
  'Resilience',
  'Sensing',
  'Cooperation',
  'Reproduction',
  'Adaptation',
  'Mechanization',
];

export const defaults = { nutrients: 65, power: 55, mutation: 20, cohesion: 60, repair: 35 };

const CELL = 4; // spatial-hash cell size in world units
const GW = Math.ceil(W / CELL);
const GH = Math.ceil(H / CELL);

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/** Seeded PRNG: FNV-1a hash of the seed feeding mulberry32. */
export function rng(seed) {
  let s = 2166136261;
  for (const c of String(seed)) s = Math.imul(s ^ c.charCodeAt(0), 16777619);
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Simulation {
  constructor(seed) {
    this.seed = seed;
    this.random = rng(seed);
    this.t = 0;
    this.tick = 0;
    this.nextId = 0;
    this.eventId = 0;
    this.controls = { ...defaults };
    this.budget = 100;
    this.births = 0;
    this.deaths = 0;
    this.agents = [];
    this.history = [];
    this.log = [];
    this.n = new Float32Array(W * H); // nutrients
    this.e = new Float32Array(W * H); // electrical energy
    this.p = new Float32Array(W * H); // success pheromone (stigmergy)
    this.q = new Float32Array(W * H); // presence signal (quorum-like)
    this.scratch = new Float32Array(W * H);
    this.grid = Array.from({ length: GW * GH }, () => []);
    this.sources = [];
    this.hazards = [];
    this.nextEvent = 45;
    this.event = null;
    this.end = null;

    // Balanced layout: a jittered 5x2 grid with nutrient and power nodes in a
    // checkerboard, so every seed starts with five of each, spread across the map.
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 5; col++) {
        this.sources.push({
          x: ((col + 0.5) * W) / 5 + (this.random() - 0.5) * 8,
          y: ((row + 0.5) * H) / 2 + (this.random() - 0.5) * 10,
          type: (col + row) % 2,
          r: 6 + this.random() * 2,
          active: true,
        });
      }
    }
    for (let i = 0; i < W * H; i++) {
      this.n[i] = this.random() * 0.15;
      this.e[i] = this.random() * 0.15;
    }
    for (let i = 0; i < 30; i++) this.agents.push(this.spawn());
  }

  spawn(parent) {
    const r = this.random;
    const rate = 0.08 + this.controls.mutation / 180;
    const genes = parent
      ? parent.genes.map((g) => clamp(g + (r() < rate ? (r() + r() + r() - 1.5) * rate : 0)))
      : Array.from({ length: 8 }, () => 0.35 + r() * 0.3);
    return {
      id: ++this.nextId,
      parent: parent?.id ?? null,
      x: parent ? clamp(parent.x + r() * 2 - 1, 0, W - 0.01) : W / 2 + r() * 10 - 5,
      y: parent ? clamp(parent.y + r() * 2 - 1, 0, H - 0.01) : H / 2 + r() * 10 - 5,
      angle: r() * Math.PI * 2,
      genes,
      age: 0,
      energy: parent ? 43 : 70,
      health: 1,
      gen: parent ? parent.gen + 1 : 1,
      cooldown: 10,
      flash: 0,
      state: 'explore',
    };
  }

  index(x, y) {
    return Math.floor(clamp(y, 0, H - 0.01)) * W + Math.floor(clamp(x, 0, W - 0.01));
  }

  /** One explicit diffusion step into a reused buffer; returns the new field. */
  diffuse(field, rate, decay) {
    const out = this.scratch;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const v = field[i];
        const lap =
          (x ? field[i - 1] : v) +
          (x < W - 1 ? field[i + 1] : v) +
          (y ? field[i - W] : v) +
          (y < H - 1 ? field[i + W] : v) -
          4 * v;
        out[i] = clamp(v * (1 - decay) + rate * lap, 0, 3);
      }
    }
    this.scratch = field;
    return out;
  }

  /** Sources emit, the shared provisioning budget is spent, and fields diffuse. */
  fields() {
    const c = this.controls;
    const fade = this.t > 540 ? Math.max(0.15, 1 - (this.t - 540) / 170) : 1;
    const demand = (c.nutrients + c.power + c.repair) / 100;
    const supply = Math.min(1, 1.3 / (demand || 1), this.budget / 15);
    this.budget = clamp(this.budget + 0.22 - 0.19 * demand * supply, 0, 100);
    for (const s of this.sources) {
      const f = s.type ? this.e : this.n;
      // A failed node keeps trickling at reduced output.
      const v =
        (s.active ? 1 : FAILED_OUTPUT) * (0.012 + (0.045 * fade * supply * (s.type ? c.power : c.nutrients)) / 100);
      const y0 = Math.max(0, Math.floor(s.y - s.r));
      const x0 = Math.max(0, Math.floor(s.x - s.r));
      for (let y = y0; y < Math.min(H, s.y + s.r); y++) {
        for (let x = x0; x < Math.min(W, s.x + s.r); x++) {
          const d = Math.hypot(x - s.x, y - s.y);
          if (d < s.r) f[y * W + x] = Math.min(3, f[y * W + x] + v * (1 - d / s.r));
        }
      }
    }
    this.n = this.diffuse(this.n, 0.12, 0.001);
    this.e = this.diffuse(this.e, 0.12, 0.001);
    this.p = this.diffuse(this.p, 0.17, 0.035);
    this.q = this.diffuse(this.q, 0.14, 0.08);
  }

  hazardAt(x, y) {
    for (const h of this.hazards) if (Math.hypot(x - h.x, y - h.y) < h.r) return h;
    return null;
  }

  rebuildGrid() {
    for (const cell of this.grid) cell.length = 0;
    for (const a of this.agents) {
      this.grid[Math.floor(a.y / CELL) * GW + Math.floor(a.x / CELL)].push(a);
    }
  }

  step(dt = DT) {
    if (this.end) return;
    this.t += dt;
    this.tick++;
    if (this.tick % 5 === 0) this.fields();
    this.updateHazards(dt);
    if (this.event && this.t >= this.event.expires) this.resolve(this.event.fallback, true);

    const r = this.random;
    const c = this.controls;
    this.rebuildGrid();
    const survivors = [];
    const newborn = [];
    let intake = 0;
    let maintenance = 0;

    for (const a of this.agents) {
      const [met, mob, res, intel, coop, rep, adapt, mech] = a.genes;
      a.age += dt;
      a.cooldown -= dt;
      a.flash = Math.max(0, a.flash - dt);

      // Neighbours from the spatial hash: cohesion vector and short-range separation.
      let nx = 0;
      let ny = 0;
      let count = 0;
      let sepX = 0;
      let sepY = 0;
      const bx = Math.floor(a.x / CELL);
      const by = Math.floor(a.y / CELL);
      for (let gy = Math.max(0, by - 1); gy <= Math.min(GH - 1, by + 1); gy++) {
        for (let gx = Math.max(0, bx - 1); gx <= Math.min(GW - 1, bx + 1); gx++) {
          for (const b of this.grid[gy * GW + gx]) {
            if (a === b) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const d = dx * dx + dy * dy;
            if (d < 20) {
              nx += dx;
              ny += dy;
              count++;
              if (d < 1.6) {
                sepX -= dx / (d + 0.1);
                sepY -= dy / (d + 0.1);
              }
            }
          }
        }
      }

      // Chemotaxis: sample eight headings and pick the most attractive.
      let best = -Infinity;
      let angle = a.angle;
      const reach = 2 + intel * 3;
      for (let k = 0; k < 8; k++) {
        const th = (k * Math.PI) / 4;
        const dx = Math.cos(th);
        const dy = Math.sin(th);
        const j = this.index(a.x + dx * reach, a.y + dy * reach);
        const danger = this.hazardAt(a.x + dx * 3, a.y + dy * 3) ? 1 : 0;
        let score =
          this.n[j] * (1 - mech) +
          this.e[j] * mech +
          this.p[j] * coop * 0.45 +
          this.q[j] * coop * 0.08 -
          danger * (0.5 + adapt) +
          r() * 0.12 +
          (dx * Math.cos(a.angle) + dy * Math.sin(a.angle)) * 0.06;
        if (count) {
          score += (((dx * nx + dy * ny) / count) * coop * c.cohesion) / 450;
          score += (dx * sepX + dy * sepY) * 0.18;
        }
        if (score > best) {
          best = score;
          angle = th;
        }
      }
      a.angle = angle;

      let i = this.index(a.x, a.y);
      const local = this.n[i] * (1 - mech) + this.e[i] * mech;
      const speed = (1.1 + mob * 2.7) * (local > 0.5 ? 0.35 : 1) * (a.energy < 15 ? 0.45 : 1);
      a.x = clamp(a.x + Math.cos(angle) * speed * dt, 0, W - 0.01);
      a.y = clamp(a.y + Math.sin(angle) * speed * dt, 0, H - 0.01);
      i = this.index(a.x, a.y);

      // Feeding and metabolic cost.
      const bite = dt * (0.2 + met * 0.25);
      const n = Math.min(this.n[i], bite * (1 - mech));
      const e = Math.min(this.e[i], bite * mech);
      this.n[i] -= n;
      this.e[i] -= e;
      const gain = (n + e) * 14;
      const cost = dt * (0.55 + mob * 0.5 + res * 0.32 + intel * 0.25 + mech * 0.3);
      a.energy = clamp(a.energy + gain - cost, 0, 100);
      intake += gain;
      maintenance += cost;
      this.q[i] = Math.min(3, this.q[i] + dt * 0.14);
      if (gain > dt * 1.5) this.p[i] = Math.min(3, this.p[i] + dt * 0.2);

      // Damage and repair.
      const hazard = this.hazardAt(a.x, a.y);
      if (hazard) a.health -= dt * 0.03 * (1 - res * 0.65) * (hazard.cooled ? 0.25 : 1);
      if (a.energy < 5) a.health -= dt * 0.045;
      else if (a.energy > 25 && a.health < 1) {
        const repair = (dt * 0.008 * c.repair) / 100;
        a.health = clamp(a.health + repair);
        a.energy -= repair * 30;
      }
      a.health = clamp(a.health);

      if (a.health <= 0 || a.age > 140 + res * 180 || (a.energy <= 0 && r() < dt * 0.02)) {
        this.deaths++;
        continue;
      }

      // Asexual reproduction with mutation.
      if (
        a.energy > 78 &&
        a.health > 0.55 &&
        a.age > 12 &&
        a.cooldown <= 0 &&
        count < 10 &&
        this.agents.length + newborn.length < MAX_AGENTS &&
        r() < dt * (0.08 + rep * 0.14)
      ) {
        a.energy -= 43;
        a.cooldown = 12;
        a.flash = 1.5;
        newborn.push(this.spawn(a));
        this.births++;
      }
      a.state =
        a.flash > 0 ? 'reproduce' : hazard ? 'retreat' : gain > dt ? 'forage' : a.energy < 15 ? 'conserve' : 'explore';
      survivors.push(a);
    }
    this.agents = survivors.concat(newborn);

    if (this.tick % 20 === 0) {
      this.history.push({ ...this.stats(), t: this.t, coverage: maintenance ? intake / maintenance : 0 });
      if (this.t >= this.nextEvent && !this.event) this.makeEvent();
    }
    if (!this.agents.length) this.end = { win: false, reason: 'Extinction', score: 0, checks: [] };
    else if (this.t >= DURATION) this.finish();
  }

  updateHazards(dt) {
    for (const h of this.hazards) {
      h.life -= dt * (h.cooled ? 6 : 1); // cooling burns a zone out roughly 6x faster
      h.r = h.r0 * clamp(h.life / 20, 0, 1); // shrink over the final 20 seconds
    }
    this.hazards = this.hazards.filter((h) => h.life > 0);
  }

  stats() {
    const n = this.agents.length || 1;
    const mean = Array(8).fill(0);
    let health = 0;
    let energy = 0;
    let gen = 0;
    for (const a of this.agents) {
      a.genes.forEach((g, i) => (mean[i] += g / n));
      health += a.health / n;
      energy += a.energy / n;
      gen = Math.max(gen, a.gen);
    }
    let variance = 0;
    for (const a of this.agents) a.genes.forEach((g, i) => (variance += (g - mean[i]) ** 2 / (8 * n)));
    return {
      population: this.agents.length,
      health,
      energy,
      gen,
      diversity: Math.min(1, Math.sqrt(variance) * 4),
      mechanical: mean[7],
      genes: mean,
      budget: this.budget,
      births: this.births,
      deaths: this.deaths,
    };
  }

  makeEvent() {
    const r = this.random;
    this.nextEvent = this.t + 45 + r() * 30;
    const pick = (list) => list[Math.floor(r() * list.length)];
    const live = (type) => this.sources.filter((s) => s.active && s.type === type);
    // Failure events only target a working node of the right kind, and never the last one.
    const kinds = ['thermal', 'discovery'];
    if (live(0).length > 1) kinds.push('shortage');
    if (live(1).length > 1) kinds.push('disruption');
    const kind = pick(kinds);
    const base = { id: ++this.eventId, kind, expires: this.t + EVENT_WINDOW, created: this.t };

    if (kind === 'shortage') {
      const s = pick(live(0));
      s.active = false;
      this.event = {
        ...base,
        title: 'Nutrient shortage',
        description: 'A nutrient source has failed. Restore it or let the colony adapt to scarcity.',
        target: s,
        options: [
          { label: 'Emergency biomass', cost: 18, effect: 'restore' },
          { label: 'Accept selection', cost: 0, effect: 'none' },
        ],
      };
    } else if (kind === 'disruption') {
      const s = pick(live(1));
      s.active = false;
      this.event = {
        ...base,
        title: 'Power disruption',
        description: 'A power node has gone dark. Restore it or conserve reserves.',
        target: s,
        options: [
          { label: 'Restore power node', cost: 15, effect: 'restore' },
          { label: 'Conserve reserves', cost: 0, effect: 'none' },
        ],
      };
    } else if (kind === 'thermal') {
      const s = pick(this.sources);
      const h = { x: s.x, y: s.y, r: 10, r0: 10, life: HAZARD_LIFE, cooled: false };
      this.hazards.push(h);
      this.event = {
        ...base,
        title: 'Thermal anomaly',
        description: 'A damaging hot zone has formed over a supply node.',
        target: h,
        options: [
          { label: 'Activate cooling', cost: 20, effect: 'cool' },
          { label: 'Allow adaptation', cost: 0, effect: 'none' },
        ],
      };
    } else {
      this.event = {
        ...base,
        title: 'Resource discovery',
        description: 'Surveyors found a site for a new supply node.',
        options: [
          { label: 'Organic deposit', cost: 12, effect: 'nutrient' },
          { label: 'Power deposit', cost: 12, effect: 'power' },
          { label: 'Save budget', cost: 0, effect: 'none' },
        ],
      };
    }
    this.event.fallback = this.event.options.findIndex((o) => o.cost === 0);
  }

  /** Apply option i of the current event. Returns false if unaffordable or invalid. */
  resolve(i, timedOut = false) {
    const ev = this.event;
    const o = ev?.options[i];
    if (!o || this.budget < o.cost) return false;
    this.budget -= o.cost;
    if (o.effect === 'restore') ev.target.active = true;
    else if (o.effect === 'cool') ev.target.cooled = true;
    else if (o.effect === 'nutrient' || o.effect === 'power') {
      this.sources.push({
        x: 8 + this.random() * (W - 16),
        y: 8 + this.random() * (H - 16),
        type: o.effect === 'power' ? 1 : 0,
        r: 8,
        active: true,
      });
    }
    this.log.push({ t: this.t, title: ev.title, choice: o.label, timedOut });
    this.event = null;
    return true;
  }

  finish() {
    const s = this.stats();
    const last = this.history.slice(-60);
    const avg = last.reduce((v, h) => v + h.coverage, 0) / Math.max(1, last.length);
    const first = last[0]?.population || 1;
    const checks = [
      ['Population ≥ 150', s.population >= 150],
      ['Health ≥ 60%', s.health >= 0.6],
      ['Diversity ≥ 0.15', s.diversity >= 0.15],
      ['Generation ≥ 5', s.gen >= 5],
      ['Stable final minute', s.population >= first * 0.8],
      ['Maintenance covered', avg >= 1],
    ];
    const score = Math.round(
      10000 *
        (0.3 * Math.min(1, s.population / 300) +
          0.2 * s.health +
          0.2 * Math.min(1, avg) +
          0.15 * s.diversity +
          0.1 * Math.min(1, s.population / first) +
          0.05 * (s.budget / 100)),
    );
    this.end = { win: checks.every((x) => x[1]), checks, score, reason: 'Session complete' };
  }
}
