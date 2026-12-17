// Faultline models aggregate requests in one-second windows. Pure functions only.
// No hosts, credentials, connections, or clock access are part of this model.
export const kinds = {
  source: 'Traffic source',
  api: 'API server',
  router: 'Router',
  database: 'Database',
  worker: 'Worker',
  cache: 'Cache',
  storage: 'Object store',
  service: 'Service',
  sink: 'Destination',
};
export const terminal = (kind) => ['database', 'storage', 'sink'].includes(kind);
export const themes = {
  checkout: {
    title: 'Checkout service',
    subtitle: 'Two APIs and a hot standby',
    traffic: 1200,
    parts: [
      ['Traffic', 'source', 0, 0],
      ['Checkout A', 'api', 900, 12],
      ['Checkout B', 'api', 900, 14],
      ['DB proxy', 'router', 2800, 3],
      ['Primary DB', 'database', 2000, 17],
      ['Replica DB', 'database', 1500, 23],
    ],
  },
  stream: {
    title: 'Media pipeline',
    subtitle: 'Parallel workers and storage',
    traffic: 680,
    parts: [
      ['Uploads', 'source', 0, 0],
      ['Encoder 1', 'worker', 520, 47],
      ['Encoder 2', 'worker', 520, 55],
      ['Distributor', 'router', 1200, 8],
      ['East bucket', 'storage', 980, 27],
      ['West bucket', 'storage', 770, 39],
    ],
  },
  search: {
    title: 'Search cluster',
    subtitle: 'Cache layer and index failover',
    traffic: 2600,
    parts: [
      ['Queries', 'source', 0, 0],
      ['Cache A', 'cache', 1800, 3],
      ['Cache B', 'cache', 1800, 4],
      ['Search API', 'api', 3400, 9],
      ['Index 01', 'sink', 3700, 13],
      ['Index 02', 'sink', 2700, 21],
    ],
  },
};
export const clone = (x) => JSON.parse(JSON.stringify(x));
const initialXY = [
  [106, 224],
  [373, 114],
  [373, 334],
  [640, 224],
  [907, 114],
  [907, 334],
];
export function preset(id = 'checkout') {
  const item = themes[id];
  if (!item) throw Error('Unknown scenario');
  const ids = ['in', 'a', 'b', 'router', 'main', 'backup'];
  return {
    version: 1,
    name: item.title,
    template: id,
    rps: item.traffic,
    variation: true,
    auto: false,
    delay: 4,
    nodes: item.parts.map(([name, kind, cap, ms], j) => ({
      id: ids[j],
      name,
      kind,
      cap,
      ms,
      x: initialXY[j][0],
      y: initialXY[j][1],
      mode: j === 3 ? 'priority' : 'split',
    })),
    edges: [
      ['in', 'a'],
      ['in', 'b'],
      ['a', 'router'],
      ['b', 'router'],
      ['router', 'main'],
      ['router', 'backup'],
    ],
  };
}
const check = (ok, message) => {
  if (!ok) throw Error(message);
};
const isNum = (v, a, b) => Number.isFinite(v) && v >= a && v <= b;
const int = (v, a, b) => Number.isInteger(v) && isNum(v, a, b);
const label = (v) => typeof v === 'string' && v.trim() && v.length <= 48;
function topology(g) {
  const out = new Map(g.nodes.map((n) => [n.id, []])),
    indegree = new Map(g.nodes.map((n) => [n.id, 0]));
  for (const [a, b] of g.edges) {
    out.get(a).push(b);
    indegree.set(b, indegree.get(b) + 1);
  }
  const order = g.nodes.filter((n) => !indegree.get(n.id)).map((n) => n.id);
  for (let i = 0; i < order.length; i++) {
    for (const b of out.get(order[i])) {
      indegree.set(b, indegree.get(b) - 1);
      if (!indegree.get(b)) order.push(b);
    }
  }
  check(g.nodes.length === order.length, 'Loops are not supported. Connect downstream nodes only.');
  return { order, out };
}
// Only persist known configuration fields. Event history and transient failures stay in the tab.
export function validate(raw) {
  check(raw?.version === 1 && label(raw.name), 'Expected a Faultline v1 scenario.');
  check(
    int(raw.rps, 1, 10000) && int(raw.delay, 1, 30),
    'Use 1–10,000 requests/s and a delay of 1–30 seconds.',
  );
  check(
    Array.isArray(raw.nodes) &&
      int(raw.nodes.length, 1, 18) &&
      Array.isArray(raw.edges) &&
      raw.edges.length <= 42,
    'Use 1–18 nodes and at most 42 routes.',
  );
  const ids = new Set();
  const nodes = raw.nodes.map((n) => {
    check(
      n &&
        typeof n.id === 'string' &&
        /^[a-z][a-z0-9_-]{0,18}$/.test(n.id) &&
        !ids.has(n.id) &&
        !(n.id in Object.prototype),
      'Each node needs a unique short ID.',
    );
    ids.add(n.id);
    check(
      label(n.name) && typeof n.kind === 'string' && Object.hasOwn(kinds, n.kind),
      'A node name or type is invalid.',
    );
    check(isNum(n.x, -5000, 5000) && isNum(n.y, -5000, 5000), 'Invalid node coordinates.');
    check(
      int(n.cap, n.kind === 'source' ? 0 : 1, 100000) && int(n.ms, 0, 30000),
      'Check capacity and latency values.',
    );
    check(['priority', 'split'].includes(n.mode), 'Invalid routing mode.');
    const { id, name, kind, cap, ms, x, y, mode } = n;
    return { id, name, kind, cap, ms, x, y, mode };
  });
  check(nodes.filter((n) => n.kind === 'source').length === 1, 'Choose exactly one traffic source.');
  const seen = new Set();
  const edges = raw.edges.map((e) => {
    check(Array.isArray(e) && e.length === 2 && ids.has(e[0]) && ids.has(e[1]), 'Invalid route.');
    const [a, b] = e,
      from = nodes.find((n) => n.id === a),
      to = nodes.find((n) => n.id === b);
    check(a !== b && !seen.has(a + '>' + b), 'Choose two distinct nodes without an existing route.');
    check(
      !terminal(from.kind) && to.kind !== 'source',
      'Sources only send traffic. Destinations only receive traffic.',
    );
    seen.add(a + '>' + b);
    return [a, b];
  });
  const graph = {
    version: 1,
    name: raw.name,
    template:
      typeof raw.template === 'string' && Object.hasOwn(themes, raw.template) ? raw.template : 'custom',
    rps: raw.rps,
    variation: !!raw.variation,
    auto: !!raw.auto,
    delay: raw.delay,
    nodes,
    edges,
  };
  topology(graph);
  return graph;
}
export function fresh() {
  return { down: {}, latency: {}, promoted: {}, spikeUntil: null };
}
export const targets = (g, id) => g.edges.filter((e) => e[0] === id).map((e) => e[1]);
export function primaryPair(g) {
  const r = g.nodes.find((n) => n.mode === 'priority' && targets(g, n.id).length > 1);
  if (!r) return null;
  const [primary, standby] = targets(g, r.id);
  return { router: r.id, primary, standby };
}
export function loadAt(g, state, t) {
  const v = g.variation
    ? 1 + 0.029 * Math.sin(t * 0.491) + 0.014 * Math.sin(t * 1.811) + 0.009 * Math.cos(t * 2.33)
    : 1;
  return Math.max(1, Math.round(g.rps * v * (state.spikeUntil != null && state.spikeUntil > t ? 3 : 1)));
}
export function destinations(graph, state, t, id, mode) {
  const all = targets(graph, id);
  if (!all.length) return [];
  const alive = (k) => state.down[k] == null;
  if (mode === 'split') {
    const available = all.filter(alive);
    return available.length ? available : all;
  }
  const selected = state.promoted[id];
  if (selected && all.includes(selected) && alive(selected)) return [selected];
  if (graph.auto && !alive(all[0]) && t - state.down[all[0]] >= graph.delay) {
    return [all.find(alive) ?? all[0]];
  }
  return [all[0]];
}
export function simulate(g, state, t) {
  const { order } = topology(g);
  const input = loadAt(g, state, t),
    nodes = {},
    routes = {},
    latencies = [];
  let success = 0,
    failed = 0;
  for (const n of g.nodes) {
    nodes[n.id] = {
      id: n.id,
      in: n.kind === 'source' ? input : 0,
      output: 0,
      drop: 0,
      ms: 0,
      load: 0,
      down: state.down[n.id] != null,
      cost: 0,
    };
  }
  for (const [a, b] of g.edges) routes[a + '>' + b] = { a, b, rps: 0, active: false, blocked: false };
  for (const id of order) {
    const node = g.nodes.find((n) => n.id === id),
      row = nodes[id];
    const capacity = node.kind === 'source' ? Infinity : node.cap;
    const dest = destinations(g, state, t, id, node.mode);
    const inputCount = row.in;
    const pass = row.down || (!dest.length && !terminal(node.kind)) ? 0 : Math.min(inputCount, capacity);
    row.load = inputCount / capacity;
    row.output = pass;
    row.drop = inputCount - pass;
    failed += row.drop;
    row.ms = pass
      ? Math.round(node.ms * (1 + Math.min(1, row.load) ** 3 * 1.9) + (state.latency[id] || 0))
      : 0;
    // Aggregating weighted incoming latency at joins keeps cost linear in the number of routes.
    const cumulative = (inputCount ? row.cost / inputCount : 0) + row.ms;
    if (terminal(node.kind) && pass) {
      success += pass;
      latencies.push(
        [cumulative, pass * 0.7],
        [cumulative * 1.35, pass * 0.24],
        [cumulative * 1.82, pass * 0.06],
      );
    }
    dest.forEach((next, i) => {
      const rps = Math.floor(pass / dest.length) + (i < pass % dest.length ? 1 : 0);
      nodes[next].in += rps;
      nodes[next].cost += rps * cumulative;
      const route = routes[id + '>' + next];
      route.active = true;
      route.rps = rps;
      route.blocked = row.down || nodes[next].down;
    });
  }
  latencies.sort((a, b) => a[0] - b[0]);
  let sum = 0,
    p95 = null;
  for (const [ms, num] of latencies) {
    sum += num;
    if (sum >= success * 0.95) {
      p95 = Math.round(ms);
      break;
    }
  }
  return { t, input, success, failed, rate: (success / input) * 100, p95, nodes, routes };
}
export function compare(graph, { start = 12, restore = 38, seconds = 60, manualAfter = null } = {}) {
  const g = validate(graph),
    pair = primaryPair(g);
  check(pair, 'Choose priority routing with at least two outgoing routes to compare recovery.');
  check(
    int(seconds, 2, 3600) && int(start, 0, seconds - 1) && int(restore, start + 1, seconds),
    'Set valid failure and restore times.',
  );
  check(manualAfter === null || int(manualAfter, 0, seconds), 'Invalid response delay.');
  function run(auto) {
    const s = fresh(),
      series = [];
    const scenario = { ...g, auto };
    let total = 0,
      failed = 0,
      degraded = 0;
    for (let t = 0; t < seconds; t++) {
      if (t === start) s.down[pair.primary] = t;
      if (!auto && manualAfter !== null && t === start + manualAfter && t < restore)
        s.promoted[pair.router] = pair.standby;
      if (t === restore) {
        delete s.down[pair.primary];
        delete s.promoted[pair.router];
      }
      const row = simulate(scenario, s, t);
      total += row.input;
      failed += row.failed;
      if (row.failed > 0) degraded++;
      series.push({ t, input: row.input, success: row.success, failed: row.failed, p95: row.p95 });
    }
    return {
      total,
      failed,
      success: total - failed,
      degraded,
      availability: 100 * (1 - failed / total),
      series,
    };
  }
  const manual = run(false),
    automatic = run(true);
  return {
    name: g.name,
    start,
    restore,
    seconds,
    manualAfter,
    delay: g.delay,
    pair,
    manual,
    automatic,
    saved: manual.failed - automatic.failed,
  };
}
