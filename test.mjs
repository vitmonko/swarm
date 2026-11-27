// Run with: node test.mjs   (add --balance for the slower balance check)
import assert from 'node:assert/strict';
import { Simulation, DT, EVENT_WINDOW, HAZARD_LIFE } from './simulation.mjs';

const test = (name, fn) => {
  fn();
  console.log('✓', name);
};

/** Step until an event of the wanted kind appears (forcing kinds via makeEvent). */
function eventOf(sim, kind) {
  for (let tries = 0; tries < 200; tries++) {
    sim.event = null;
    Simulation.prototype.makeEvent.call(sim);
    if (sim.event.kind === kind) return sim.event;
    // undo side effects of unwanted events
    for (const s of sim.sources) s.active = true;
    sim.hazards = [];
  }
  throw new Error('event kind never produced: ' + kind);
}

test('determinism and invariants', () => {
  const a = new Simulation('test');
  const b = new Simulation('test');
  assert.equal(a.agents.length, 30);
  assert.deepEqual(a.agents, b.agents);
  for (let i = 0; i < 1200; i++) {
    a.step();
    b.step();
    if (a.event) {
      a.resolve(a.event.fallback);
      b.resolve(b.event.fallback);
    }
  }
  assert.deepEqual(a.stats(), b.stats());
  assert.deepEqual(a.agents, b.agents);
  for (const x of a.agents) {
    assert(x.genes.every((g) => g >= 0 && g <= 1));
    assert(x.energy >= 0 && x.energy <= 100);
    assert(x.health >= 0 && x.health <= 1);
  }
  assert(a.n.every((x) => x >= 0));
  assert(a.e.every((x) => x >= 0));
  const child = a.spawn(a.agents[0]);
  assert(child.genes.every((g) => g >= 0 && g <= 1));
});

test('balanced start: five nutrient and five power nodes', () => {
  for (const seed of ['a', 'b', 'c']) {
    const s = new Simulation(seed);
    assert.equal(s.sources.filter((x) => x.type === 0).length, 5);
    assert.equal(s.sources.filter((x) => x.type === 1).length, 5);
  }
});

test('extinction ends the run as a loss', () => {
  const s = new Simulation('extinct');
  s.agents = [];
  s.step(DT);
  assert.equal(s.end.win, false);
});

test('an unanswered event times out and does not block later events', () => {
  const s = new Simulation('timeout');
  while (!s.event) s.step();
  const first = s.event.id;
  const deadline = s.event.expires;
  while (s.t < deadline + DT) s.step();
  assert.notEqual(s.event?.id, first, 'first event should have auto-resolved');
  assert.equal(s.log.at(-1).timedOut, true);
  const until = s.t + 90;
  while (s.t < until && (!s.event || s.event.id === first)) s.step();
  assert(s.event && s.event.id > first, 'a later event should still arrive');
  assert(EVENT_WINDOW > 0);
});

test('shortage and disruption always take a working node offline', () => {
  for (const [kind, type] of [
    ['shortage', 0],
    ['disruption', 1],
  ]) {
    const s = new Simulation('fail-' + kind);
    const before = s.sources.filter((x) => x.type === type && x.active).length;
    const ev = eventOf(s, kind);
    assert.equal(ev.target.type, type);
    assert.equal(s.sources.filter((x) => x.type === type && x.active).length, before - 1);
    s.resolve(0); // pay to restore
    assert.equal(ev.target.active, true);
  }
});

test('the last working node of a kind is never failed', () => {
  const s = new Simulation('last');
  for (const x of s.sources) if (x.type === 0) x.active = false;
  s.sources.find((x) => x.type === 0).active = true;
  for (let i = 0; i < 100; i++) {
    s.event = null;
    s.makeEvent();
    assert.notEqual(s.event.kind, 'shortage');
    s.hazards = [];
    for (const x of s.sources) if (x.type === 1) x.active = true;
  }
});

test('thermal zones expire, and cooling burns them out faster', () => {
  const s = new Simulation('heat');
  s.makeEvent = () => {}; // isolate hazards from new events
  const ev = eventOf(s, 'thermal');
  assert.equal(s.hazards.length, 1);
  s.resolve(0); // cool it
  for (let t = 0; t < HAZARD_LIFE / 4; t += DT) s.step();
  assert.equal(s.hazards.length, 0, 'cooled zone should be gone');
  const s2 = new Simulation('heat2');
  s2.makeEvent = () => {};
  eventOf(s2, 'thermal');
  s2.resolve(s2.event.fallback);
  for (let t = 0; t < HAZARD_LIFE / 2; t += DT) s2.step();
  assert.equal(s2.hazards.length, 1, 'uncooled zone persists for a while');
  for (let t = 0; t < HAZARD_LIFE; t += DT) s2.step();
  assert.equal(s2.hazards.length, 0, 'uncooled zone eventually expires');
  assert(ev);
});

if (process.argv.includes('--balance')) {
  const play = (seed, policy, controls = {}) => {
    const s = new Simulation(seed);
    Object.assign(s.controls, controls);
    while (!s.end) {
      s.step();
      if (s.event) {
        let i = s.event.fallback;
        if (policy === 'invest') {
          const j = s.event.options.findIndex((o) => o.cost > 0 && o.cost <= s.budget);
          if (j >= 0) i = j;
        }
        s.resolve(i);
      }
    }
    return s.end;
  };
  test('balance: idling rarely wins and active play clearly beats it', () => {
    const seeds = Array.from({ length: 8 }, (_, i) => 'seed' + i);
    const idle = seeds.map((s) => play(s, 'idle'));
    const active = seeds.map((s) => play(s, 'invest', { mutation: 35, repair: 20 }));
    const wins = (r) => r.filter((x) => x.win).length;
    const avg = (r) => r.reduce((v, x) => v + x.score, 0) / r.length;
    console.log(`  idle ${wins(idle)}/8 avg ${avg(idle) | 0} · active ${wins(active)}/8 avg ${avg(active) | 0}`);
    assert(wins(idle) <= 2, 'hands-off play should rarely win');
    assert(wins(active) >= wins(idle) + 2, 'active play should win clearly more often');
    assert(avg(active) > avg(idle) + 500, 'active play should score clearly higher');
  });
}

console.log('All tests passed');
