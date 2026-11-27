// SWARM UI: rendering, HUD and input. All simulation logic lives in simulation.mjs.
import { Simulation, W, H, DT, DURATION, EVENT_WINDOW, GENES, defaults } from './simulation.mjs';

const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SCORE_KEY = 'swarm-scores';
const COLORS = {
  organic: '#5ef2c0',
  mech: '#7fb2ff',
  hybrid: '#9fe6dc',
  nutrient: '#ffc566',
  power: '#b892ff',
  heat: '#ff5d6c',
  repro: '#b892ff',
};

const CONTROL_INFO = {
  nutrients: ['Nutrient supply', 'Output of organic feed nodes'],
  power: ['Electrical energy', 'Output of power nodes'],
  mutation: ['Mutation pressure', 'Chance and size of gene changes'],
  cohesion: ['Swarm cohesion', 'How strongly cooperators flock'],
  repair: ['Repair priority', 'Energy spent healing damage'],
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const ui = {
  sim: new Simulation('preview'),
  running: false,
  paused: false,
  speed: 1,
  selected: null,
  acc: 0,
  last: performance.now(),
  lastHud: 0,
  shownEvent: null,
  logSeen: 0,
  finished: false,
  dpr: 1,
};

// ---------------------------------------------------------------------------
// Canvas setup
// ---------------------------------------------------------------------------
const canvas = $('world');
const ctx = canvas.getContext('2d');
const fieldCanvas = document.createElement('canvas');
fieldCanvas.width = W;
fieldCanvas.height = H;
const fctx = fieldCanvas.getContext('2d');
const fieldImage = fctx.createImageData(W, H);
const trail = document.createElement('canvas');
const tctx = trail.getContext('2d');
const historyCanvas = $('history');
const hctx = historyCanvas.getContext('2d');

function makeGlow(color) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, color + 'cc');
  grad.addColorStop(0.35, color + '44');
  grad.addColorStop(1, color + '00');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}
const glow = { organic: makeGlow(COLORS.organic), mech: makeGlow(COLORS.mech), hybrid: makeGlow(COLORS.hybrid) };

function resize() {
  ui.dpr = Math.min(2, window.devicePixelRatio || 1);
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(r.width * ui.dpr));
  canvas.height = Math.max(1, Math.round(r.height * ui.dpr));
  trail.width = canvas.width;
  trail.height = canvas.height;
  const hr = historyCanvas.getBoundingClientRect();
  historyCanvas.width = Math.max(1, Math.round(hr.width * ui.dpr));
  historyCanvas.height = Math.max(1, Math.round(hr.height * ui.dpr));
  drawHistory();
}
new ResizeObserver(resize).observe(canvas);
new ResizeObserver(resize).observe(historyCanvas);

const kindOf = (a) => (a.genes[7] > 0.6 ? 'mech' : a.genes[7] < 0.4 ? 'organic' : 'hybrid');

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function render(now) {
  const sim = ui.sim;
  const cw = canvas.width;
  const ch = canvas.height;
  const sx = cw / W;
  const sy = ch / H;
  const k = cw / 960; // size scale relative to the original 960px canvas
  const time = reduceMotion ? 0 : now / 1000;

  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#03070a';
  ctx.fillRect(0, 0, cw, ch);

  // Resource fields: one ImageData write, upscaled with smoothing for a soft glow.
  const d = fieldImage.data;
  for (let i = 0; i < W * H; i++) {
    const n = sim.n[i];
    const e = sim.e[i];
    const p = sim.p[i];
    const o = i * 4;
    d[o] = Math.min(255, n * 70 + e * 70 + p * 150);
    d[o + 1] = Math.min(255, n * 190 + e * 60 + p * 110);
    d[o + 2] = Math.min(255, n * 120 + e * 230 + p * 40);
    d[o + 3] = Math.min(140, (n + e + p * 0.7) * 80);
  }
  fctx.putImageData(fieldImage, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(fieldCanvas, 0, 0, cw, ch);
  ctx.globalCompositeOperation = 'source-over';

  // Dot grid.
  ctx.fillStyle = 'rgba(140, 200, 220, 0.12)';
  const dot = Math.max(1, 1.2 * k);
  for (let y = 4; y < H; y += 8)
    for (let x = 4; x < W; x += 8) ctx.fillRect(x * sx - dot / 2, y * sy - dot / 2, dot, dot);

  // Supply nodes.
  for (const s of sim.sources) {
    const x = s.x * sx;
    const y = s.y * sy;
    const r = s.r * sx;
    const color = s.type ? COLORS.power : COLORS.nutrient;
    ctx.save();
    ctx.translate(x, y);
    if (s.active) {
      const pulse = 0.85 + 0.15 * Math.sin(time * 2 + x);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, color + '55');
      g.addColorStop(1, color + '00');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.rotate(time * (s.type ? -0.4 : 0.3));
      ctx.setLineDash([6 * k, 6 * k]);
      ctx.strokeStyle = color + 'aa';
    } else {
      ctx.setLineDash([2 * k, 7 * k]);
      ctx.strokeStyle = 'rgba(160,170,180,0.35)';
    }
    ctx.lineWidth = 1.2 * k;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = s.active ? color : 'rgba(160,170,180,0.5)';
    if (s.active) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 12 * k;
    }
    const c = 4 * k;
    ctx.fillRect(-c, -c, c * 2, c * 2);
    ctx.restore();
    if (!s.active) {
      ctx.strokeStyle = COLORS.heat + (Math.sin(time * 6) > 0 || reduceMotion ? 'cc' : '55');
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      ctx.moveTo(x - 6 * k, y - 6 * k);
      ctx.lineTo(x + 6 * k, y + 6 * k);
      ctx.moveTo(x + 6 * k, y - 6 * k);
      ctx.lineTo(x - 6 * k, y + 6 * k);
      ctx.stroke();
    }
  }

  // Thermal zones with a remaining-life arc.
  for (const h of sim.hazards) {
    const x = h.x * sx;
    const y = h.y * sy;
    const r = Math.max(0.1, h.r * sx);
    const pulse = 1 + 0.04 * Math.sin(time * 4);
    const color = h.cooled ? COLORS.mech : COLORS.heat;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * pulse);
    g.addColorStop(0, color + '55');
    g.addColorStop(0.7, color + '22');
    g.addColorStop(1, color + '00');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = color + '99';
    ctx.lineWidth = 1.5 * k;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3 * k;
    ctx.beginPath();
    ctx.arc(x, y, r + 5 * k, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, h.life / 150));
    ctx.stroke();
  }

  // Motion trails, faded each frame.
  tctx.globalCompositeOperation = 'destination-out';
  tctx.fillStyle = `rgba(0,0,0,${reduceMotion ? 1 : 0.16})`;
  tctx.fillRect(0, 0, cw, ch);
  tctx.globalCompositeOperation = 'source-over';
  const td = 1.6 * k;
  for (const a of sim.agents) {
    tctx.fillStyle = COLORS[kindOf(a)] + '55';
    tctx.fillRect(a.x * sx - td / 2, a.y * sy - td / 2, td, td);
  }
  ctx.drawImage(trail, 0, 0);

  // Organism glow (additive), then bodies.
  ctx.globalCompositeOperation = 'lighter';
  for (const a of sim.agents) {
    const size = (18 + a.energy * 0.14) * k;
    ctx.globalAlpha = 0.25 + a.health * 0.45;
    ctx.drawImage(glow[kindOf(a)], a.x * sx - size / 2, a.y * sy - size / 2, size, size);
  }
  ctx.globalCompositeOperation = 'source-over';

  const selected = sim.agents.find((a) => a.id === ui.selected);
  for (const a of sim.agents) {
    const color = COLORS[kindOf(a)];
    ctx.save();
    ctx.translate(a.x * sx, a.y * sy);
    ctx.rotate(a.angle);
    ctx.scale(k * 1.35, k * 1.35);
    ctx.globalAlpha = 0.45 + a.health * 0.55;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.1;
    const wiggle = reduceMotion ? 0 : Math.sin(time * 14 + a.id) * 0.8;
    ctx.beginPath();
    for (const j of [-1, 1]) {
      ctx.moveTo(-2, 0);
      ctx.lineTo(-5, j * (4 + wiggle));
      ctx.moveTo(2, 0);
      ctx.lineTo(4, j * (4 - wiggle));
    }
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, 4 + a.genes[2] * 2, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#03110d';
    ctx.fillRect(1.5, -0.8, 1.6, 1.6);
    ctx.restore();
    if (a.flash > 0) {
      const t = 1 - a.flash / 1.5;
      ctx.strokeStyle = COLORS.repro;
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 1.5 * k;
      ctx.beginPath();
      ctx.arc(a.x * sx, a.y * sy, (4 + t * 14) * k, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // Selection: lineage link and targeting brackets.
  if (selected) {
    const x = selected.x * sx;
    const y = selected.y * sy;
    const parent = sim.agents.find((a) => a.id === selected.parent);
    if (parent) {
      ctx.setLineDash([3 * k, 4 * k]);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1 * k;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(parent.x * sx, parent.y * sy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.arc(parent.x * sx, parent.y * sy, 7 * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const child of sim.agents) {
      if (child.parent !== selected.id) continue;
      ctx.strokeStyle = 'rgba(184,146,255,0.4)';
      ctx.lineWidth = 1 * k;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(child.x * sx, child.y * sy);
      ctx.stroke();
    }
    const r = (13 + (reduceMotion ? 0 : Math.sin(time * 5) * 1.5)) * k;
    const l = 5 * k;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5 * k;
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 8 * k;
    ctx.beginPath();
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      ctx.moveTo(x + dx * r, y + dy * (r - l));
      ctx.lineTo(x + dx * r, y + dy * r);
      ctx.lineTo(x + dx * (r - l), y + dy * r);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
const controlsEl = $('controls');
for (const [key, value] of Object.entries(defaults)) {
  const [label, help] = CONTROL_INFO[key];
  const el = document.createElement('label');
  el.className = 'control';
  el.title = help;
  const name = document.createElement('span');
  name.textContent = label;
  const out = document.createElement('output');
  out.textContent = value + '%';
  const input = document.createElement('input');
  Object.assign(input, { type: 'range', min: 0, max: 100, value });
  input.setAttribute('aria-label', `${label}: ${help}`);
  input.style.setProperty('--pct', value + '%');
  input.addEventListener('input', () => {
    ui.sim.controls[key] = +input.value;
    out.textContent = input.value + '%';
    input.style.setProperty('--pct', input.value + '%');
    updateBudget();
  });
  el.append(name, out, input);
  controlsEl.append(el);
}

const METRICS = [
  { key: 'population', label: 'Population', color: COLORS.organic, fmt: (v) => v },
  { key: 'gen', label: 'Generation', color: COLORS.power, fmt: (v) => v },
  { key: 'health', label: 'Health', color: COLORS.organic, fmt: (v) => Math.round(v * 100) + '%' },
  { key: 'energy', label: 'Energy', color: COLORS.nutrient, fmt: (v) => Math.round(v) + '%' },
  { key: 'diversity', label: 'Diversity', color: COLORS.mech, fmt: (v) => v.toFixed(2) },
  { key: 'mechanical', label: 'Mechanical', color: COLORS.mech, fmt: (v) => Math.round(v * 100) + '%' },
];
const metricsEl = $('metrics');
const metricNodes = METRICS.map((m) => {
  const box = document.createElement('div');
  box.className = 'metric';
  box.innerHTML = `<small>${m.label}</small><strong>—</strong><svg viewBox="0 0 100 22" preserveAspectRatio="none" aria-hidden="true"><polyline stroke="${m.color}" points=""/></svg>`;
  metricsEl.append(box);
  return { m, value: box.querySelector('strong'), line: box.querySelector('polyline') };
});
const extraMetric = document.createElement('div');
extraMetric.className = 'metric';
extraMetric.style.gridColumn = '1 / -1';
extraMetric.innerHTML = '<small>Births · Deaths</small><strong>—</strong>';
metricsEl.append(extraMetric);

function sparkline(values) {
  if (values.length < 2) return '';
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi - lo < 1e-6) {
    hi += 1;
    lo -= 1;
  }
  return values
    .map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(1)},${(20 - ((v - lo) / (hi - lo)) * 18).toFixed(1)}`)
    .join(' ');
}

function updateBudget() {
  const sim = ui.sim;
  const c = sim.controls;
  const demand = (c.nutrients + c.power + c.repair) / 100;
  $('budget-val').textContent = Math.floor(sim.budget);
  $('budget-bar').style.width = sim.budget + '%';
  const level = demand > 1.6 ? 'High' : demand > 1.1 ? 'Moderate' : 'Low';
  $('demand-val').textContent = `${level} · ${demand.toFixed(2)}×`;
}

function objectives(sim, s) {
  const hist = sim.history;
  const lastMin = hist.slice(-60);
  const coverage = lastMin.reduce((v, h) => v + h.coverage, 0) / Math.max(1, lastMin.length);
  const ref = lastMin[0]?.population || s.population || 1;
  return [
    ['Population ≥ 150', s.population >= 150, s.population],
    ['Health ≥ 60%', s.health >= 0.6, Math.round(s.health * 100) + '%'],
    ['Diversity ≥ 0.15', s.diversity >= 0.15, s.diversity.toFixed(2)],
    ['Generation ≥ 5', s.gen >= 5, s.gen],
    ['Stable final minute', s.population >= ref * 0.8, Math.round((s.population / ref) * 100) + '%'],
    ['Maintenance covered', coverage >= 1, coverage.toFixed(2) + '×'],
  ];
}

function renderChecks(list, el, final = false) {
  el.replaceChildren(
    ...list.map(([label, ok, value]) => {
      const li = document.createElement('li');
      li.className = ok ? 'ok' : final ? 'fail' : '';
      const a = document.createElement('span');
      a.textContent = label;
      const b = document.createElement('span');
      b.textContent = value ?? (ok ? 'met' : 'missed');
      li.append(a, b);
      return li;
    }),
  );
}

function drawHistory() {
  const sim = ui.sim;
  const cw = historyCanvas.width;
  const ch = historyCanvas.height;
  const dpr = ui.dpr;
  hctx.clearRect(0, 0, cw, ch);
  const peak = Math.max(200, ...sim.history.map((h) => h.population));
  const top = Math.ceil(peak / 100) * 100;
  const X = (t) => (t / DURATION) * cw;
  const Y = (v) => ch - 4 * dpr - (v / top) * (ch - 12 * dpr);

  // Goal line.
  hctx.setLineDash([4 * dpr, 4 * dpr]);
  hctx.strokeStyle = 'rgba(255,197,102,0.5)';
  hctx.lineWidth = dpr;
  hctx.beginPath();
  hctx.moveTo(0, Y(150));
  hctx.lineTo(cw, Y(150));
  hctx.stroke();
  hctx.setLineDash([]);
  hctx.fillStyle = 'rgba(255,197,102,0.7)';
  hctx.font = `${10 * dpr}px ui-monospace, monospace`;
  hctx.fillText('goal 150', 4 * dpr, Y(150) - 4 * dpr);

  // Decision markers.
  for (const l of sim.log) {
    hctx.fillStyle = l.timedOut ? 'rgba(255,93,108,0.6)' : 'rgba(184,146,255,0.6)';
    hctx.fillRect(X(l.t), 0, dpr, ch);
  }

  if (sim.history.length > 1) {
    const grad = hctx.createLinearGradient(0, 0, 0, ch);
    grad.addColorStop(0, 'rgba(94,242,192,0.35)');
    grad.addColorStop(1, 'rgba(94,242,192,0)');
    hctx.beginPath();
    hctx.moveTo(X(sim.history[0].t), ch);
    for (const h of sim.history) hctx.lineTo(X(h.t), Y(h.population));
    hctx.lineTo(X(sim.history.at(-1).t), ch);
    hctx.fillStyle = grad;
    hctx.fill();
    hctx.beginPath();
    sim.history.forEach((h, i) => (i ? hctx.lineTo(X(h.t), Y(h.population)) : hctx.moveTo(X(h.t), Y(h.population))));
    hctx.strokeStyle = COLORS.organic;
    hctx.lineWidth = 1.5 * dpr;
    hctx.stroke();
  }
}

function radarSVG(genes, mean) {
  const R = 70;
  const cx = 110;
  const cy = 102;
  const pt = (v, i) => {
    const th = -Math.PI / 2 + (i * Math.PI * 2) / genes.length;
    return [cx + Math.cos(th) * R * v, cy + Math.sin(th) * R * v];
  };
  const poly = (vals) =>
    vals
      .map((v, i) =>
        pt(v, i)
          .map((n) => n.toFixed(1))
          .join(','),
      )
      .join(' ');
  let rings = '';
  for (const f of [0.25, 0.5, 0.75, 1])
    rings += `<polygon points="${poly(genes.map(() => f))}" fill="none" stroke="rgba(255,255,255,0.07)"/>`;
  let axes = '';
  GENES.forEach((name, i) => {
    const [x, y] = pt(1, i);
    const [lx, ly] = pt(1.28, i);
    const anchor = Math.abs(lx - cx) < 4 ? 'middle' : lx > cx ? 'start' : 'end';
    axes += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.06)"/>`;
    axes += `<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="${anchor}">${name.slice(0, 5)}</text>`;
  });
  return `<svg class="radar" viewBox="0 0 220 206" role="img" aria-label="Genome radar chart">${rings}${axes}
    <polygon points="${poly(mean)}" fill="none" stroke="${COLORS.mech}" stroke-dasharray="3 3" stroke-width="1.2"/>
    <polygon points="${poly(genes)}" fill="rgba(94,242,192,0.18)" stroke="${COLORS.organic}" stroke-width="1.6"/>
  </svg>`;
}

function updateInspector(stats) {
  const el = $('inspect');
  const a = ui.sim.agents.find((x) => x.id === ui.selected);
  if (!a) {
    if (ui.selected !== null) ui.selected = null;
    if (!el.querySelector('.empty'))
      el.innerHTML = '<p class="empty">Click an organism, or press <kbd>N</kbd>, to inspect its inherited traits.</p>';
    return;
  }
  const kind = kindOf(a);
  const living = ui.sim.agents.filter((x) => x.parent === a.id).length;
  el.innerHTML = `
    <div class="inspect-head"><strong>#${a.id} · ${kind}</strong><span class="chip" data-state="${a.state}">${a.state}</span></div>
    <div class="inspect-meta"><span>Gen ${a.gen}</span><span>Age ${Math.round(a.age)}s</span><span>Parent ${a.parent ? '#' + a.parent : '—'}</span><span>Offspring ${living}</span></div>
    <div class="vitals">
      <div class="vital health"><span>Health</span><div class="bar"><i style="width:${(a.health * 100).toFixed(0)}%"></i></div><span>${Math.round(a.health * 100)}%</span></div>
      <div class="vital"><span>Energy</span><div class="bar"><i style="width:${a.energy.toFixed(0)}%"></i></div><span>${Math.round(a.energy)}</span></div>
    </div>
    ${radarSVG(a.genes, stats.genes)}
    <div class="radar-legend"><span><i style="background:${COLORS.organic}"></i>Organism</span><span><i style="background:${COLORS.mech}"></i>Colony mean</span></div>`;
}

function updateHud() {
  const sim = ui.sim;
  const s = sim.stats();
  const remaining = ui.running || ui.finished ? Math.max(0, Math.ceil(DURATION - sim.t)) : DURATION;
  $('clock').textContent =
    `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
  const ring = $('clock-ring');
  ring.style.strokeDashoffset = (119.4 * (1 - remaining / DURATION)).toFixed(1);
  ring.style.stroke = remaining < 30 ? COLORS.heat : remaining < 120 ? COLORS.nutrient : COLORS.organic;

  const hist = sim.history.slice(-120);
  for (const n of metricNodes) {
    n.value.textContent = n.m.fmt(s[n.m.key]);
    n.line.setAttribute('points', sparkline(hist.map((h) => h[n.m.key])));
  }
  extraMetric.querySelector('strong').textContent = `${s.births} · ${s.deaths}`;
  updateBudget();
  renderChecks(objectives(sim, s), $('objectives'));
  drawHistory();
  updateInspector(s);
  renderLog();
}

// ---------------------------------------------------------------------------
// Events, toasts and status
// ---------------------------------------------------------------------------
const eventEl = $('event');

function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  $('toasts').append(t);
  setTimeout(() => t.remove(), 4200);
}

function choose(i) {
  const sim = ui.sim;
  if (!ui.running || ui.paused || !sim.event) return;
  if (!sim.resolve(i)) toast('Not enough budget for that option');
  syncEvent();
  updateHud();
}

function syncEvent() {
  const sim = ui.sim;
  const ev = ui.running ? sim.event : null;
  if ((ev?.id ?? null) !== ui.shownEvent) {
    ui.shownEvent = ev?.id ?? null;
    eventEl.hidden = !ev;
    if (ev) {
      eventEl.dataset.kind = ev.kind;
      $('event-kind').textContent = ev.kind === 'discovery' ? 'Opportunity' : 'Alert';
      $('event-title').textContent = ev.title;
      $('event-desc').textContent = ev.description;
      $('event-options').replaceChildren(
        ...ev.options.map((o, i) => {
          const b = document.createElement('button');
          b.className = 'option';
          b.type = 'button';
          b.dataset.cost = o.cost;
          const key = document.createElement('kbd');
          key.textContent = i + 1;
          const label = document.createElement('span');
          label.textContent = o.label;
          const cost = document.createElement('span');
          cost.className = 'cost' + (o.cost ? '' : ' free');
          cost.textContent = o.cost ? `−${o.cost} budget` : 'free';
          b.append(key, label, cost);
          b.addEventListener('click', () => choose(i));
          return b;
        }),
      );
    }
  }
  if (ev) {
    const left = Math.max(0, ev.expires - sim.t);
    $('event-bar').style.transform = `scaleX(${left / EVENT_WINDOW})`;
    $('event-timer').textContent = `${Math.ceil(left)}s · then free option`;
    for (const b of $('event-options').children) b.disabled = ui.paused || sim.budget < +b.dataset.cost;
  }
  // Announce decisions made by the timeout.
  while (ui.running && ui.logSeen < sim.log.length) {
    const l = sim.log[ui.logSeen++];
    toast(l.timedOut ? `⏱ ${l.title}: no response, “${l.choice}” applied` : `✓ ${l.title}: ${l.choice}`);
  }
}

function renderLog() {
  const log = ui.running || ui.finished ? ui.sim.log : [];
  const el = $('log');
  if (el.childElementCount === Math.max(1, log.length) && (log.length || el.querySelector('.empty'))) return;
  if (!log.length) {
    el.innerHTML = '<li class="empty">No events yet. The first arrives around 0:45.</li>';
    return;
  }
  el.replaceChildren(
    ...log
      .slice()
      .reverse()
      .map((l) => {
        const li = document.createElement('li');
        li.className = l.timedOut ? 'auto' : '';
        const t = document.createElement('time');
        t.textContent = `${Math.floor(l.t / 60)}:${String(Math.floor(l.t % 60)).padStart(2, '0')}`;
        const title = document.createElement('strong');
        title.textContent = l.title;
        const choice = document.createElement('span');
        choice.textContent = l.timedOut ? `No response → ${l.choice}` : l.choice;
        li.append(t, title, choice);
        return li;
      }),
  );
}

function setStatus(state, label) {
  const el = $('status');
  el.dataset.state = state;
  el.textContent = label;
}

// ---------------------------------------------------------------------------
// Runs, scores and overlays
// ---------------------------------------------------------------------------
const WORDS_A = [
  'amber',
  'cobalt',
  'feral',
  'glass',
  'ion',
  'lumen',
  'moss',
  'neon',
  'quartz',
  'rust',
  'tidal',
  'void',
];
const WORDS_B = [
  'reef',
  'hive',
  'drift',
  'bloom',
  'spore',
  'lattice',
  'swarm',
  'grid',
  'tide',
  'colony',
  'mesh',
  'core',
];
const randomSeed = () =>
  `${WORDS_A[(Math.random() * WORDS_A.length) | 0]}-${WORDS_B[(Math.random() * WORDS_B.length) | 0]}-${(Math.random() * 100) | 0}`;

function loadScores() {
  try {
    const list = JSON.parse(localStorage.getItem(SCORE_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => x && typeof x.score === 'number') : [];
  } catch {
    return [];
  }
}

function saveScore(entry) {
  try {
    const list = loadScores();
    list.push(entry);
    localStorage.setItem(SCORE_KEY, JSON.stringify(list.slice(-50)));
  } catch {
    /* storage unavailable (private mode etc.) */
  }
}

function renderLeaderboard() {
  const el = $('leaderboard');
  const top = loadScores()
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  if (!top.length) {
    el.replaceChildren();
    return;
  }
  const h = document.createElement('h3');
  h.textContent = 'Best runs on this device';
  const ol = document.createElement('ol');
  top.forEach((r, i) => {
    const li = document.createElement('li');
    const rank = document.createElement('span');
    rank.textContent = i + 1;
    const seed = document.createElement('button');
    seed.type = 'button';
    seed.textContent = String(r.seed);
    seed.title = 'Use this seed';
    seed.addEventListener('click', () => {
      $('seed').value = r.seed;
      $('seed').focus();
    });
    const score = document.createElement('span');
    score.textContent = r.score;
    const res = document.createElement('span');
    res.className = r.win ? 'win' : '';
    res.textContent = r.win ? '✓ won' : '✗';
    li.append(rank, seed, score, res);
    ol.append(li);
  });
  el.replaceChildren(h, ol);
}

function showOverlay(id) {
  for (const o of ['intro', 'result', 'help']) $(o).hidden = o !== id;
  const focus = id && $(id).querySelector('input, .primary');
  if (focus) setTimeout(() => focus.focus(), 30);
}

function start(seed) {
  const controls = { ...ui.sim.controls };
  ui.sim = new Simulation(seed);
  ui.sim.controls = controls;
  Object.assign(ui, {
    running: true,
    paused: false,
    finished: false,
    selected: null,
    acc: 0,
    shownEvent: null,
    logSeen: 0,
  });
  tctx.clearRect(0, 0, trail.width, trail.height);
  $('seed').value = seed;
  showOverlay(null);
  $('pause').disabled = false;
  setPauseIcon();
  setStatus('live', 'Live');
  syncEvent();
  updateHud();
  canvas.focus();
}

function finishRun() {
  const sim = ui.sim;
  ui.finished = true;
  ui.running = false;
  syncEvent();
  $('pause').disabled = true;
  const end = sim.end;
  setStatus(end.win ? 'victory' : 'defeat', end.win ? 'Victory' : 'Defeat');
  const best = loadScores()
    .filter((x) => String(x.seed) === String(sim.seed))
    .reduce((m, x) => Math.max(m, x.score), -1);
  saveScore({ seed: sim.seed, score: end.score, win: end.win, reason: end.reason, date: Date.now() });
  $('result-eyebrow').textContent = `Seed ${sim.seed} · ${end.reason}`;
  $('result-title').textContent = end.win
    ? 'Colony established.'
    : end.reason === 'Extinction'
      ? 'The colony is gone.'
      : 'Experiment failed.';
  $('result-score').textContent = end.score;
  $('result-best').textContent =
    best < 0 ? 'First run on this seed' : end.score > best ? `New best (was ${best})` : `Best ${best}`;
  renderChecks(end.checks.length ? end.checks : [['Colony survived', false]], $('result-checks'), true);
  const s = sim.stats();
  const decided = sim.log.filter((l) => !l.timedOut).length;
  $('result-summary').textContent =
    `${s.births} births and ${s.deaths} deaths across ${s.gen} generations. You answered ${decided} of ${sim.log.length} events in time.`;
  showOverlay('result');
}

function newPreview() {
  const controls = { ...ui.sim.controls };
  ui.sim = new Simulation('preview-' + Math.random());
  ui.sim.controls = controls;
  ui.finished = false;
  tctx.clearRect(0, 0, trail.width, trail.height);
}

function setPauseIcon() {
  const b = $('pause');
  b.firstElementChild.textContent = ui.paused ? '▶' : '❚❚';
  b.setAttribute('aria-label', ui.paused ? 'Resume (Space)' : 'Pause (Space)');
}

function togglePause() {
  if (!ui.running) return;
  ui.paused = !ui.paused;
  ui.acc = 0;
  setPauseIcon();
  setStatus(ui.paused ? 'paused' : 'live', ui.paused ? 'Paused' : 'Live');
  syncEvent();
}

function setSpeed(v) {
  ui.speed = v;
  for (const b of document.querySelectorAll('[data-speed]'))
    b.setAttribute('aria-pressed', String(+b.dataset.speed === v));
}

function cycleSelection(dir) {
  const ids = ui.sim.agents.map((a) => a.id).sort((a, b) => a - b);
  if (!ids.length) return;
  const cur = ids.indexOf(ui.selected);
  ui.selected = ids[(cur + dir + ids.length) % ids.length] ?? ids[0];
  if (cur < 0) ui.selected = dir > 0 ? ids[0] : ids.at(-1);
  updateInspector(ui.sim.stats());
}

function restart() {
  if (ui.running && !confirm('Restart this experiment with the same seed?')) return;
  start(String(ui.sim.seed).startsWith('preview') ? randomSeed() : ui.sim.seed);
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
$('start-form').addEventListener('submit', (e) => {
  e.preventDefault();
  start($('seed').value.trim() || randomSeed());
});
$('replay').addEventListener('click', () => start(ui.sim.seed));
$('new-run').addEventListener('click', () => {
  $('seed').value = '';
  renderLeaderboard();
  newPreview();
  showOverlay('intro');
  setStatus('standby', 'Standby');
});
$('pause').addEventListener('click', togglePause);
$('help-btn').addEventListener('click', () => {
  ui.helpReturn = $('intro').hidden ? ($('result').hidden ? null : 'result') : 'intro';
  if (ui.running && !ui.paused) togglePause();
  showOverlay('help');
});
$('help').addEventListener('click', (e) => {
  if (e.target === $('help') || e.target.hasAttribute('data-close')) showOverlay(ui.helpReturn ?? null);
});
for (const b of document.querySelectorAll('[data-speed]'))
  b.addEventListener('click', () => setSpeed(+b.dataset.speed));

canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * W;
  const y = ((e.clientY - r.top) / r.height) * H;
  let best = 2.5;
  ui.selected = null;
  for (const a of ui.sim.agents) {
    const d = Math.hypot(a.x - x, a.y - y);
    if (d < best) {
      best = d;
      ui.selected = a.id;
    }
  }
  updateInspector(ui.sim.stats());
});

document.addEventListener('keydown', (e) => {
  const typing = e.target instanceof HTMLInputElement && e.target.type !== 'range';
  if (e.key === 'Escape') {
    if (!$('help').hidden) showOverlay(ui.helpReturn ?? null);
    else ui.selected = null;
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  const modal = !$('intro').hidden || !$('result').hidden || !$('help').hidden;
  if (e.key === '?') {
    $('help-btn').click();
    return;
  }
  if (modal) return;
  const key = e.key.toLowerCase();
  if (key === ' ' && e.target.tagName !== 'BUTTON') {
    e.preventDefault();
    togglePause();
  } else if (['1', '2', '3'].includes(key)) choose(+key - 1);
  else if (key === 's') setSpeed(ui.speed === 4 ? 1 : ui.speed * 2);
  else if (key === 'n') cycleSelection(1);
  else if (key === 'p') cycleSelection(-1);
  else if (key === 'r') restart();
});

document.addEventListener('visibilitychange', () => {
  ui.last = performance.now();
  ui.acc = 0;
});

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
function frame(now) {
  const delta = Math.min(0.25, (now - ui.last) / 1000);
  ui.last = now;
  const sim = ui.sim;
  const attract = !ui.running && !ui.finished; // ambient preview behind the intro
  if (!document.hidden && ((ui.running && !ui.paused) || attract)) {
    ui.acc += delta * (attract ? 1 : ui.speed);
    let steps = 0;
    while (ui.acc >= DT && !sim.end && steps < 40) {
      sim.step();
      ui.acc -= DT;
      steps++;
    }
    if (attract && sim.end) newPreview();
  }
  render(now);
  if (ui.running) syncEvent();
  if (now - ui.lastHud > 250) {
    updateHud();
    ui.lastHud = now;
  }
  if (ui.running && sim.end && !ui.finished) finishRun();
  requestAnimationFrame(frame);
}

renderLeaderboard();
resize();
updateHud();
showOverlay('intro');
requestAnimationFrame(frame);
