import {
  clone,
  compare,
  preset,
  themes,
  validate,
  simulate,
  fresh,
  primaryPair,
  targets,
  terminal,
  kinds,
} from './engine.mjs';
import { mountIcons, icon } from './icons.mjs';
import { graphUI } from './graph.mjs';
import { fmt, pct, clock, paintMetrics, drawPlot, cursor } from './plots.mjs';

const $ = (id) => document.getElementById(id);
const safe = (value) => String(value).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const root = document.documentElement,
  modal = $('modal'),
  panel = $('panel');
const local = {
  get(k) {
    try {
      return localStorage.getItem('faultline/' + k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('faultline/' + k, v);
    } catch {}
  },
};
let drill = null,
  archive = null;
let g,
  state,
  t = 0,
  hist = [],
  events = [],
  speed = 1,
  paused = false,
  old = null,
  linking = null,
  logOpen = false;
let tipTimer,
  modalKind = '',
  lastTick = 0,
  hovering = null;
const find = (id, config = g) => config.nodes.find((n) => n.id === id);
const routeNames = (graph, pair) =>
  pair ? [find(pair.primary, graph)?.name, find(pair.standby, graph)?.name] : [];
const pairName = (id, base) => find(id)?.name || base;
const short = (s) => (s.length <= 18 ? s : s.slice(0, 16) + '…');

const viewing = () => (old === null ? hist.at(-1) : hist[old]);
const locked = () => old !== null;
const openSide = (v) => {
  $('sidebar').classList.toggle('open', v);
  $('veil').hidden = !v;
};
const graph = graphUI({
  open: nodeClick,
  moved: () => {
    save();
    snapshot(false);
  },
  readonly: locked,
});
const url = 'https://rahulwaskale99.github.io/faultline/';
function toast(value) {
  $('toast').textContent = value;
  $('toast').hidden = false;
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => ($('toast').hidden = true), 3200);
}
function save() {
  if (drill) return;
  local.set('config', JSON.stringify(g));
}
function event(text, type = 'purple') {
  events.push({ t, text, type });
  if (events.length > 150) events.shift();
  $('logCount').textContent = events.length;
  if (logOpen) paintEvents();
}
function paintEvents() {
  $('events').innerHTML = [...events]
    .reverse()
    .map(
      (e) =>
        '<button class="event" data-at="' +
        e.t +
        '" ' +
        (e.t < (hist[0]?.t ?? 0) ? 'disabled' : '') +
        '><time>' +
        clock(e.t) +
        '</time><i class="dot" style="color:var(--' +
        e.type +
        ')"></i>' +
        safe(e.text) +
        '<span>' +
        (e.t >= (hist[0]?.t ?? 0) ? 'View' : '') +
        '</span></button>',
    )
    .join('');
}
function setLog(open) {
  logOpen = open;
  $('legend').hidden = open;
  $('history').hidden = open;
  $('events').hidden = !open;
  $('logTab').setAttribute('aria-pressed', open);
  $('timelineTab').setAttribute('aria-pressed', !open);
  $('rangeText').textContent = open ? 'Session log' : 'Last 90s';
  if (open) paintEvents();
  else chart();
}
function theme(value) {
  root.dataset.theme = value;
  $('theme').innerHTML = icon(value === 'dark' ? 'sun' : 'moon');
  document.querySelector('meta[name="theme-color"]').content = value === 'dark' ? '#101217' : '#ffffff';
}
function init(config, message = 'Simulation started') {
  g = validate(config);
  state = fresh();
  t = 0;
  hist = [];
  events = [];
  old = null;
  linking = null;
  paused = false;
  lastTick = performance.now();
  for (let j = -89; j <= 0; j++) hist.push({ t: j, g: clone(g), state: fresh(), row: simulate(g, state, j) });
  event(message + ' · ' + g.name, 'green');
  showPrompt();
  setLog(false);
  render(true);
}
function reportTransitions(last, next) {
  for (const [k, r] of Object.entries(next.routes)) {
    if (!r.rps || last?.routes[k]?.rps || !last?.routes[k]) continue;
    const a = find(r.a);
    if (a?.mode === 'priority' && r.b !== targets(g, a.id)[0])
      event('Traffic switched to ' + find(r.b).name, 'green');
  }
  if (next.failed && !last.failed) event('Request loss detected · ' + fmt(next.failed) + ' req/s', 'red');
  if (!next.failed && last.failed) event('All incoming requests served', 'green');
}
function snapshot(advance = false) {
  const prior = hist.at(-1)?.row;
  const item = { t, g: clone(g), state: clone(state), row: simulate(g, state, t) };
  if (advance) {
    hist.push(item);
    if (hist.length > 90) hist.shift();
  } else hist[hist.length - 1] = item;
  if (prior) reportTransitions(prior, item.row);
}
function step() {
  if (drill) {
    const last = hist.at(-1).row;
    drill.lost += last.failed;
    drill.seconds++;
  }
  t++;
  if (state.spikeUntil === t) event('Traffic spike ended', 'green');
  snapshot(true);
  render();
  if (drill && missions[drill.index].goal(hist.at(-1).row)) finishStage();
}
function loop(now) {
  if (!paused && !locked() && !modal.open && !linking && !document.hidden) {
    if (now - lastTick >= 1000 / speed) {
      lastTick = now;
      step();
    }
  } else lastTick = now;
  requestAnimationFrame(loop);
}
function chart() {
  if (logOpen) return;
  drawPlot(
    $('plot'),
    hist.map((h) => h.row),
  );
  $('seek').value = old ?? hist.length - 1;
  cursor(hist, hovering ?? old, hovering !== null);
}
function button(id, text, on, disabled = false, k = null) {
  const b = $(id);
  b.querySelector('span').textContent = text;
  b.classList.toggle('on', on);
  b.disabled = disabled || locked();
  if (k !== null) b.querySelector('kbd').textContent = k;
  b.title = text;
}
function instruments(item) {
  const { g: config, state: s, t: at } = item;
  const pair = primaryPair(config);
  const db = pair?.primary ?? config.nodes.find((n) => terminal(n.kind))?.id;
  const api = config.nodes.find((n) => n.kind === 'api' || n.kind === 'worker' || n.kind === 'cache');
  const [primary, standby] = routeNames(config, pair);
  const standard = config.template === 'checkout' && primary === 'Primary DB';
  const isDown = db && s.down[db] != null;
  const dbc = db ? short(find(db, config).name) : 'destination';
  button(
    'primaryFault',
    isDown ? 'Restore ' + dbc : standard ? 'Fail primary DB' : 'Fail ' + dbc,
    !!isDown,
    !db,
  );
  const apiOff = api && s.down[api.id] != null;
  const target = api?.name === 'Checkout A' ? 'API server' : short(api?.name ?? 'service');
  button('apiFault', (apiOff ? 'Start ' : 'Stop ') + target, !!apiOff, !api);
  button(
    'spike',
    s.spikeUntil != null && s.spikeUntil > at ? 'End traffic spike' : 'Traffic spike',
    s.spikeUntil != null && s.spikeUntil > at,
    false,
    s.spikeUntil != null && s.spikeUntil > at ? s.spikeUntil - at + 's' : '3×',
  );
  button('lag', s.latency[db] ? 'Remove latency' : 'Add latency', !!s.latency[db], !db, '+500');
  $('delay').value = config.delay;
  $('auto').checked = config.auto;
  for (const id of ['delay', 'auto']) $(id).disabled = locked() || !pair;
  for (const id of ['rps', 'number', 'loadOptions', 'add']) $(id).disabled = locked();
  const promoted = pair && s.promoted[pair.router] === pair.standby;
  const usingReplica = pair && item.row.routes[pair.router + '>' + pair.standby].active;
  const promote = $('promote');
  promote.disabled =
    locked() || !pair || (promoted ? isDown : s.down[pair.standby] != null) || (!promoted && usingReplica);
  promote.classList.toggle('on', !!(isDown || promoted));
  let text = 'Promote replica';
  if (!pair) text = 'No standby route';
  else if (promoted) text = isDown ? 'Replica serving' : 'Return to primary';
  else if (usingReplica) text = 'Replica serving';
  else if (standby !== 'Replica DB') text = 'Switch to backup';
  promote.innerHTML = icon('route') + text;
  const rescue = $('rescue');
  rescue.hidden = !!(
    drill ||
    promote.disabled ||
    !isDown ||
    !item.row.routes[pair.router + '>' + pair.primary]?.rps
  );
  if (!rescue.hidden) {
    const remaining = config.delay - (at - s.down[db]);
    $('waiting').textContent = config.auto
      ? 'Auto-failover in ' + remaining + 's'
      : short(primary) + ' offline';
    $('switchNow').textContent = config.auto ? 'Switch now' : text;
  }
  if (document.activeElement !== $('number')) $('number').value = config.rps;
  $('number').style.width = String($('number').value).length + 0.25 + 'ch';
  $('rps').max = config.rps > 5000 ? 10000 : 5000;
  $('ceiling').textContent = $('rps').max === '5000' ? '5k' : '10k';
  $('rps').value = config.rps;
  $('rps').style.setProperty('--fill', (config.rps / Number($('rps').max)) * 100 + '%');
  $('compare').disabled = !pair || !!drill;
  $('compare').title = pair
    ? 'Compare failover strategies'
    : 'Add a priority route with two destinations to compare';
}
function transport() {
  const stop = paused || locked() || !!linking || modal.open;
  $('timer').textContent = clock(viewing().t);
  $('running').textContent = locked() ? 'Replay' : stop ? 'Paused' : 'Live';
  $('running').parentElement.style.color = locked()
    ? 'var(--purple)'
    : stop
      ? 'var(--muted)'
      : 'var(--green)';
  $('pause').innerHTML = icon(stop ? 'play' : 'pause');
  $('pause').title = locked() ? 'Go live' : paused ? 'Resume (Space)' : 'Pause (Space)';
  $('pause').setAttribute('aria-label', $('pause').title);
  $('speed').textContent = speed + '×';
  root.classList.toggle('stopped', stop);
}
function render(fit = false) {
  const item = viewing(),
    { row } = item;
  let text = 'Healthy',
    cl = '';
  const pair = primaryPair(item.g);
  const down = Object.values(row.nodes).some((n) => n.down);
  if (row.failed === row.input) {
    text = 'Outage';
    cl = 'error';
  } else if (row.failed > 0) {
    text = 'Degraded';
    cl = 'error';
  } else if (row.p95 > 450) {
    text = 'Slow';
    cl = 'warn';
  } else if (pair && row.routes[pair.router + '>' + pair.standby].active) {
    text = 'On backup';
    cl = down ? 'warn' : '';
  } else if (down) {
    text = 'At risk';
    cl = 'warn';
  }
  $('health').className = 'status ' + cl;
  $('health').innerHTML = '<i class="dot"></i>' + text;
  $('project').textContent = item.g.name;
  transport();
  instruments(item);
  trainingUI();
  paintMetrics(hist, old ?? hist.length - 1);
  graph.render(item.g, row, fit);
  chart();
  if (logOpen) paintEvents();
}
function change(fn, msg, type = 'purple', persist = false) {
  if (locked()) return;
  fn();
  if (msg) event(msg, type);
  snapshot();
  if (persist) save();
  render();
}
function showPrompt() {
  const p = $('prompt');
  p.hidden = !locked() && !linking;
  if (locked()) {
    p.innerHTML =
      '<span>Replay · ' +
      clock(hist[old].t) +
      '</span><button class="outline" id="returnLive">Go live</button><button class="primary" id="branch">' +
      icon('branch') +
      'Branch here</button>';
    $('returnLive').onclick = goLive;
    $('branch').onclick = fork;
  } else if (linking) {
    p.innerHTML =
      '<span>Connect ' +
      safe(short(find(linking).name)) +
      ' to…</span><button class="outline" id="cancelLink">Cancel</button>';
    $('cancelLink').onclick = cancelLink;
  } else p.replaceChildren();
}
function cancelLink() {
  linking = null;
  showPrompt();
  transport();
}
function rewind(idx) {
  if (drill) return;
  hovering = null;
  if (!hist[idx]) return;
  linking = null;
  old = idx;
  showPrompt();
  render(true);
}
function goLive() {
  old = null;
  hovering = null;
  showPrompt();
  render(true);
}
function fork() {
  const frame = viewing();
  if (!locked()) return;
  g = clone(frame.g);
  state = clone(frame.state);
  t = frame.t;
  events = events.filter((e) => e.t <= t);
  hist = hist.slice(0, old + 1);
  for (let j = hist.length; j < 90; j++) {
    const k = hist[0].t - 1;
    hist.unshift({ t: k, g: clone(g), state: fresh(), row: simulate(g, fresh(), k) });
  }
  old = null;
  hovering = null;
  paused = true;
  save();
  event('Branched from ' + clock(t));
  showPrompt();
  render(true);
  toast('Branch paused. Apply a change, then press play.');
}
function toggleNode(id) {
  if (drill && id === ['main', 'b', 'main'][drill.index]) {
    toast('This fault stays active for the drill. Try another route.');
    return;
  }
  const was = state.down[id] != null;
  change(
    () => {
      if (was) delete state.down[id];
      else state.down[id] = t;
    },
    find(id).name + (was ? ' restored' : ' taken offline'),
    was ? 'green' : 'red',
  );
  openSide(false);
}
function faultTarget() {
  return primaryPair(g)?.primary ?? g.nodes.find((n) => terminal(n.kind))?.id;
}
function handleConnect(source, dest) {
  const tmp = clone(g);
  tmp.edges.push([source, dest]);
  try {
    const checked = validate(tmp);
    const name = find(source).name + ' → ' + find(dest).name;
    cancelLink();
    change(() => (g = checked), 'Connected ' + name, 'purple', true);
  } catch (e) {
    toast(e.message);
  }
}
function nodeClick(id) {
  if (linking) handleConnect(linking, id);
  else inspector(id);
}
function controlEvents() {
  $('drill').onclick = drillInfo;
  $('mission').onclick = drillInfo;
  $('controls').onclick = () => openSide(true);
  $('closeSide').onclick = $('veil').onclick = () => openSide(false);
  $('pause').onclick = () => {
    if (locked()) {
      goLive();
      return;
    }
    if (linking) {
      cancelLink();
      return;
    }
    paused = !paused;
    transport();
  };
  $('reset').onclick = () => {
    if (drill) {
      drillInfo();
      return;
    }
    init(g, 'Simulation reset');
    toast('Run restarted · topology kept');
  };
  $('speed').onclick = () => {
    speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
    transport();
  };
  $('theme').onclick = () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    local.set('theme', next);
    theme(next);
  };
  $('spike').onclick = () => {
    const on = state.spikeUntil != null && state.spikeUntil > t;
    change(
      () => {
        state.spikeUntil = on ? null : t + 15;
      },
      on ? 'Traffic spike canceled' : '3× traffic for 15 seconds',
      on ? 'green' : 'amber',
    );
    openSide(false);
  };
  $('primaryFault').onclick = () => toggleNode(faultTarget());
  $('apiFault').onclick = () =>
    toggleNode(g.nodes.find((n) => ['api', 'worker', 'cache'].includes(n.kind)).id);
  $('lag').onclick = () => {
    const id = faultTarget(),
      was = state.latency[id];
    change(
      () => {
        if (was) delete state.latency[id];
        else state.latency[id] = 500;
      },
      pairName(id, 'Database') + (was ? ' · latency restored' : ' · added 500 ms'),
      was ? 'green' : 'amber',
    );
    openSide(false);
  };
  $('auto').onchange = () =>
    change(
      () => (g.auto = $('auto').checked),
      'Auto-failover ' + ($('auto').checked ? 'enabled' : 'disabled'),
      'purple',
      true,
    );
  $('delay').innerHTML = Array.from(
    { length: 30 },
    (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + ' s</option>',
  ).join('');
  $('delay').onchange = () =>
    change(
      () => (g.delay = +$('delay').value),
      'Detection window set to ' + $('delay').value + ' s',
      'purple',
      true,
    );
  $('rescue').onclick = () => $('promote').click();
  $('promote').onclick = () => {
    const p = primaryPair(g);
    if (!p) return;
    const revert = state.promoted[p.router] === p.standby;
    change(
      () => {
        if (revert) delete state.promoted[p.router];
        else state.promoted[p.router] = p.standby;
      },
      revert ? 'Returned to primary' : 'Promoted ' + find(p.standby).name,
      'green',
    );
    openSide(false);
  };
  const update = (v) =>
    change(
      () => {
        g.rps = Math.max(1, Math.min(10000, Math.round(+v) || 1));
      },
      null,
      'purple',
      true,
    );
  $('number').oninput = (e) => (e.target.style.width = Math.min(6, e.target.value.length + 1) + 'ch');
  $('number').onchange = () => {
    update($('number').value);
    $('number').value = g.rps;
    event('Traffic target · ' + fmt(g.rps) + ' req/s');
  };
  $('number').onkeydown = (e) => {
    if (e.key === 'Enter') e.target.blur();
  };
  $('rps').oninput = (e) => update(e.target.value);
  $('rps').onchange = () => event('Traffic target · ' + fmt(g.rps) + ' req/s');
  $('timelineTab').onclick = () => setLog(false);
  $('logTab').onclick = () => setLog(true);
  $('events').onclick = (e) => {
    const el = e.target.closest('.event');
    if (el) {
      setLog(false);
      rewind(hist.findIndex((v) => v.t === +el.dataset.at));
    }
  };
  const seek = $('seek');
  seek.oninput = () => rewind(+seek.value);
  const spot = (e) => {
    const r = seek.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(hist.length - 1, Math.round(((e.clientX - r.left) / r.width) * (hist.length - 1))),
    );
  };
  seek.onpointermove = (e) => {
    hovering = spot(e);
    cursor(hist, hovering, true);
  };
  seek.onpointerleave = () => {
    hovering = null;
    cursor(hist, old, false);
  };
  seek.onclick = (e) => {
    if (e.detail) rewind(spot(e));
  };
  new ResizeObserver(chart).observe($('plot'));
  $('about').onclick = $('brand').onclick = about;
  $('loadOptions').onclick = loadOptions;
  $('share').onclick = share;
  $('add').onclick = addNode;
  $('scenarios').onclick = scenarios;
  $('compare').onclick = comparePanel;
  $('dismiss').onclick = () => modal.close();
  modal.onclick = (e) => {
    const b = modal.getBoundingClientRect();
    if (
      e.target === modal &&
      (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
    )
      modal.close();
  };
  modal.onclose = () => {
    if (!modal.open) {
      if (modalKind === 'finish') exitDrill();
      modalKind = '';
      transport();
    }
  };
  window.addEventListener('keydown', (e) => {
    if (modal.open || e.ctrlKey || e.altKey || e.metaKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName))
      return;
    const action = {
      Digit1: 'primaryFault',
      Digit2: 'apiFault',
      Digit3: 'spike',
      Digit4: 'lag',
      Digit0: 'fit',
      KeyC: 'compare',
      KeyN: 'add',
      KeyP: 'promote',
      KeyR: 'reset',
      Slash: 'about',
    }[e.code];
    if (e.key === 'Escape') {
      openSide(false);
      if (linking) cancelLink();
      if (locked()) goLive();
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) $('pause').click();
    }
    if (action && !e.repeat) {
      e.preventDefault();
      $(action).click();
    }
  });
}
function boot() {
  mountIcons();
  theme(local.get('theme') === 'light' ? 'light' : 'dark');
  let config = preset();
  try {
    if (location.hash.startsWith('#lab=')) config = decodeLink(location.hash.slice(5));
    else if (local.get('config')) config = validate(JSON.parse(local.get('config')));
  } catch {
    toast('Could not read the scenario. Opened the default checkout.');
  }
  controlEvents();
  init(config);
  const view = new URLSearchParams(location.search).get('view');
  if (view === 'drill') drillInfo();
  if (view === 'compare' && primaryPair(config)) comparePanel();
  requestAnimationFrame(loop);
}

// Configuration and export panels use the same validated graph as the CLI.
function show(kind, kicker, title, html) {
  openSide(false);
  $('toast').hidden = true;
  $('problem').hidden = true;
  modalKind = kind;
  modal.dataset.kind = kind;
  $('kicker').textContent = kicker;
  $('heading').textContent = title;
  panel.innerHTML = html;
  mountIcons(panel);
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  transport();
}
function error(msg) {
  $('problem').hidden = false;
  $('problem').textContent = msg;
  modal.scrollTop = modal.scrollHeight;
}
function about() {
  show(
    'about',
    'Faultline  /  waskel_ji',
    'System design playground',
    '<p>Experiment with one-second traffic windows in a local model. Nothing connects to your infrastructure.</p>' +
      '<div class="info"><b>Try an outage</b><p>Fail the primary and watch the failed request count. Promote the replica to restore service. Compare runs both recovery policies against the same traffic.</p></div>' +
      '<div class="info"><b>Edit or rewind</b><p>Drag a node to move it. Click it to change capacity, add routes or take it offline. Select an earlier second on the timeline, then branch there to try another decision.</p></div>' +
      '<div class="info"><b>Model assumptions</b><p>Split routes share load equally among online targets. Priority routes use the first target until promoted or failed over. Capacity limits shed excess traffic immediately. The latency estimate uses three synthetic bands for successful requests only.</p></div>' +
      '<div class="shortcuts">' +
      [
        ['Space', 'Play / pause'],
        ['1 – 4', 'Inject a fault'],
        ['P', 'Promote'],
        ['0', 'Fit graph'],
        ['N', 'Add node'],
        ['C', 'Compare'],
      ]
        .map(([k, n]) => '<span><kbd>' + k + '</kbd>' + n + '</span>')
        .join('') +
      '</div>' +
      '<div class="buttons"><a class="outline" href="https://github.com/rahulwaskale99/faultline#about" target="_blank" rel="noopener" data-i="github">About & screenshots</a><button id="gotIt" class="primary">Got it</button></div>',
  );
  $('gotIt').onclick = () => modal.close();
}
function loadOptions() {
  show(
    'load',
    'Workload',
    'Traffic pattern',
    '<p>Set a base rate and optional deterministic variation. A traffic spike triples this rate for 15 simulated seconds.</p><label class="field">Requests per second<input type="number" id="desired" value="' +
      g.rps +
      '" min="1" max="10000"></label><label class="line">Natural variation (up to ±5.2%)<input class="switch" type="checkbox" id="variation" ' +
      (g.variation ? 'checked' : '') +
      '></label><div class="buttons"><button class="primary" id="setLoad">Apply traffic</button></div>',
  );
  $('setLoad').onclick = () => {
    const next = { ...g, rps: +$('desired').value, variation: $('variation').checked };
    applyGraph(next, 'Traffic configuration updated');
  };
}
function scenarios() {
  const items = Object.entries(themes)
    .map(
      ([id, s]) =>
        '<button class="choice" id="choose-' +
        id +
        '"><i class="tile-icon" data-i="' +
        id +
        '"></i><span><b>' +
        s.title +
        '</b><small>' +
        s.subtitle +
        ' · ' +
        fmt(s.traffic) +
        ' req/s</small></span>' +
        icon('right') +
        '</button>',
    )
    .join('');
  show(
    'scenarios',
    'Scenario library',
    'Choose an architecture',
    '<p>A new scenario replaces the current workspace and clears its timeline. Save your graph with Share first if you need it later.</p>' +
      items +
      '<div class="buttons"><button id="rename" class="outline" data-i="edit">Rename</button><button class="outline" id="import" data-i="upload">Import JSON</button><button id="new" class="primary" data-i="plus">Empty graph</button></div>',
  );
  for (const id of Object.keys(themes)) $('choose-' + id).onclick = () => replaceGraph(preset(id));
  $('new').onclick = () => {
    const n = preset();
    replaceGraph({ ...n, name: 'New system', template: 'custom', nodes: [n.nodes[0]], edges: [] });
  };
  $('rename').onclick = () => {
    show(
      'rename',
      'Workspace',
      'Rename architecture',
      '<label class="field">Name<input id="renameInput" value="' +
        safe(g.name) +
        '" maxlength="48"></label><div class="buttons"><button class="primary" id="renameOk">Save</button></div>',
    );
    $('renameOk').onclick = () =>
      applyGraph({ ...g, name: $('renameInput').value.trim() }, 'Architecture renamed');
  };
  $('import').onclick = () => $('importFile').click();
}
function replaceGraph(next) {
  modal.close();
  init(next);
  save();
  if (location.hash)
    try {
      history.replaceState(null, '', location.href.split('#')[0]);
    } catch {}
}
function applyGraph(next, message) {
  if (locked()) {
    error('Go live or branch before making changes.');
    return;
  }
  try {
    next = validate(next);
    modal.close();
    change(
      () => {
        g = next;
        for (const id of Object.keys(state.down)) if (!find(id)) delete state.down[id];
        for (const id of Object.keys(state.latency)) if (!find(id)) delete state.latency[id];
        for (const [a, b] of Object.entries(state.promoted))
          if (find(a)?.mode !== 'priority' || targets(g, a)[1] !== b) delete state.promoted[a];
      },
      message,
      'purple',
      true,
    );
    return true;
  } catch (e) {
    error(e.message);
  }
}
$('importFile').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    if (file.size > 90000) throw Error('Choose a smaller Faultline JSON scenario.');
    const next = validate(JSON.parse(await file.text()));
    replaceGraph(next);
  } catch (e) {
    error('Import failed. ' + e.message);
  } finally {
    $('importFile').value = '';
  }
};
function addNode() {
  const list = g.nodes.filter((n) => !terminal(n.kind));
  show(
    'node',
    'Topology editor',
    'Add node',
    '<label class="field">Type<select id="kind">' +
      Object.entries(kinds)
        .slice(1)
        .map(([k, v]) => '<option value="' + k + '">' + v + '</option>')
        .join('') +
      '</select></label>' +
      '<label class="field">Name<input id="nodeName" maxlength="24" placeholder="Service name"></label>' +
      '<div class="fields"><label class="field">Capacity · req/s<input type="number" min="1" id="cap" value="900"></label><label class="field">Base latency · ms<input type="number" min="0" id="ms" value="12"></label></div>' +
      '<label class="field">Receive traffic from<select id="from"><option value="">Connect later</option>' +
      list.map((n) => '<option value="' + n.id + '">' + safe(n.name) + '</option>').join('') +
      '</select></label>' +
      '<label class="field" id="nextLabel">Forward traffic to<select id="to"><option value="">Connect later</option>' +
      g.nodes
        .filter((n) => n.kind !== 'source')
        .map((n) => '<option value="' + n.id + '">' + safe(n.name) + '</option>')
        .join('') +
      '</select></label>' +
      '<p>Non-terminal nodes need an outgoing route to serve requests. Connect more routes by selecting a node.</p><div class="buttons"><button class="primary" id="makeNode" data-i="plus">Add node</button></div>',
  );
  $('kind').onchange = () => ($('nextLabel').hidden = terminal($('kind').value));
  $('makeNode').onclick = () => {
    const next = clone(g),
      kind = $('kind').value,
      from = $('from').value,
      to = terminal(kind) ? '' : $('to').value;
    let i = 1;
    while (find('n' + i)) i++;
    const id = 'n' + i;
    const name = $('nodeName').value.trim() || kinds[kind] + ' ' + i;
    let x = from ? find(from).x + 267 : to ? find(to).x - 267 : 373,
      y = from ? find(from).y : to ? find(to).y : 224;
    if (from && to) x = (find(from).x + find(to).x) / 2;
    while (g.nodes.some((n) => Math.abs(x - n.x) < 200 && Math.abs(y - n.y) < 136)) y += 160;
    next.nodes.push({ name, kind, id, x, y, cap: +$('cap').value, ms: +$('ms').value, mode: 'split' });
    if (from) next.edges.push([from, id]);
    if (to) next.edges.push([id, to]);
    applyGraph(next, 'Added ' + name);
  };
}
function inspector(id) {
  const item = viewing(),
    node = find(id, item.g);
  if (!node) return;
  const s = item.row.nodes[id],
    out = targets(item.g, id),
    source = node.kind === 'source',
    readonly = locked();
  const paths = out
    .map(
      (b, j) =>
        '<div class="path-row"><span>' +
        icon('arrow') +
        safe(find(b, item.g).name) +
        '</span><small>' +
        fmt(item.row.routes[id + '>' + b].rps) +
        ' req/s</small>' +
        (readonly
          ? ''
          : '<button data-remove="' +
            b +
            '" title="Remove route" aria-label="Remove route" class="micro" data-i="unplug"></button>') +
        '</div>',
    )
    .join('');
  show(
    'node',
    kinds[node.kind] + ' / ' + (readonly ? 'Replay' : 'Inspector'),
    node.name,
    '<div class="inspect">' +
      [
        ['Incoming', s.in],
        ['Forwarded', s.output],
        ['Dropped', s.drop],
      ]
        .map(([k, v]) => '<div><small>' + k + ' / s</small><strong>' + fmt(v) + '</strong></div>')
        .join('') +
      '</div>' +
      (readonly
        ? '<p>Replay is read-only. Branch from this second to edit the topology.</p>'
        : '<label class="field">Node name<input id="nodeName" value="' +
          safe(node.name) +
          '" maxlength="28"></label>' +
          (!source
            ? '<div class="fields"><label class="field">Capacity · req/s<input type="number" min="1" id="cap" value="' +
              node.cap +
              '"></label><label class="field">Base latency · ms<input type="number" min="0" id="ms" value="' +
              node.ms +
              '"></label></div>'
            : '') +
          (!terminal(node.kind)
            ? '<label class="field">Routing policy<select id="policy"><option value="split">Split equally across online targets</option><option value="priority">Priority · first route preferred</option></select></label>'
            : '')) +
      (!terminal(node.kind)
        ? '<div class="routes"><div class="line"><b>Outgoing routes</b>' +
          (!readonly ? '<button class="subtle" data-i="link" id="connect">Connect</button>' : '') +
          '</div>' +
          (paths || '<p>No outgoing routes. All requests will be dropped.</p>') +
          '</div>'
        : '') +
      (readonly
        ? ''
        : '<div class="buttons">' +
          (!source
            ? '<button class="icon red" id="delete" data-i="trash" aria-label="Delete node" title="Delete node"></button>'
            : '') +
          '<button class="outline ' +
          (s.down ? 'heal' : 'danger') +
          '" id="switchNode" data-i="power">' +
          (s.down ? 'Restore' : 'Take offline') +
          '</button><button class="primary" id="update">Save changes</button></div>'),
  );
  if (readonly) return;
  if ($('policy')) $('policy').value = node.mode;
  const edits = () => {
    const copy = clone(g),
      n = find(id, copy);
    n.name = $('nodeName').value.trim();
    if (!source) {
      n.cap = +$('cap').value;
      n.ms = +$('ms').value;
    }
    if ($('policy')) n.mode = $('policy').value;
    return copy;
  };
  $('update').onclick = () => applyGraph(edits(), 'Updated ' + node.name);
  $('switchNode').onclick = () => {
    modal.close();
    toggleNode(id);
  };
  if (drill) {
    panel
      .querySelectorAll('[data-remove],#connect,#policy,#switchNode,#nodeName,#ms')
      .forEach((el) => (el.disabled = true));
  }
  if ($('connect'))
    $('connect').onclick = () => {
      if (!applyGraph(edits(), 'Editing routes from ' + node.name)) return;
      linking = id;
      showPrompt();
      transport();
    };
  panel.querySelectorAll('[data-remove]').forEach(
    (b) =>
      (b.onclick = () => {
        const next = edits();
        next.edges = next.edges.filter(([a, v]) => a !== id || v !== b.dataset.remove);
        applyGraph(next, 'Disconnected ' + node.name + ' → ' + find(b.dataset.remove).name);
      }),
  );
  if (drill && $('delete')) $('delete').hidden = true;
  if ($('delete'))
    $('delete').onclick = () => {
      if (!$('delete').dataset.confirm) {
        $('delete').dataset.confirm = '1';
        $('delete').textContent = 'Delete?';
        $('delete').style.width = 'auto';
        return;
      }
      const next = clone(g);
      next.nodes = next.nodes.filter((n) => n.id !== id);
      next.edges = next.edges.filter((e) => !e.includes(id));
      applyGraph(next, 'Removed ' + node.name);
    };
}
function download(name, body, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([typeof body === 'string' ? body : JSON.stringify(body, null, 2)], { type }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function encodeLink(c) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(c))))
    .replaceAll('/', '_')
    .replaceAll('+', '-')
    .replaceAll('=', '');
}
function decodeLink(s) {
  if (s.length > 25000) throw Error('Link too long');
  return validate(
    JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(s.replaceAll('_', '/').replaceAll('-', '+')), (ch) => ch.charCodeAt(0)),
      ),
    ),
  );
}
function share() {
  const item = viewing(),
    config = item.g;
  show(
    'share',
    'Share & export',
    'Take your simulation with you',
    '<p>The link contains your architecture and workload. It opens a clean run. Anyone with the link can read your configuration.</p>' +
      '<div class="linkrow"><input id="url" readonly aria-label="Share link"><button class="primary" id="copy" data-i="copy">Copy</button></div>' +
      '<button class="choice" id="json"><i data-i="file"></i><span><b>Save scenario</b><small>JSON · re-open in the app or CLI</small></span>' +
      icon('download') +
      '</button>' +
      '<button class="choice" id="csv"><i data-i="chart"></i><span><b>Download metrics</b><small>CSV · most recent 90 ticks</small></span>' +
      icon('download') +
      '</button>' +
      '<button class="choice" id="incident"><i data-i="report"></i><span><b>Incident report</b><small>Markdown · snapshot and session log</small></span>' +
      icon('download') +
      '</button>' +
      '<p>Scenario imports are in the architecture menu at the top.</p>',
  );
  $('url').value = url + '#lab=' + encodeLink(config);
  $('url').onclick = (e) => e.target.select();
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('url').value);
      $('copy').textContent = 'Copied';
    } catch {
      $('url').select();
      error('Copy the highlighted link.');
    }
  };
  $('json').onclick = () => download('faultline.json', config);
  $('csv').onclick = () =>
    download(
      'faultline-metrics.csv',
      [
        'second,input,success,failed,success_pct,p95_ms',
        ...hist.map(({ row: r }) =>
          [r.t, r.input, r.success, r.failed, r.rate.toFixed(4), r.p95 ?? ''].join(','),
        ),
      ].join('\n'),
      'text/csv',
    );
  $('incident').onclick = () => {
    const clean = (s) => s.replace(/[<>\[\]*#_\n\r]/g, ' ');
    const r = item.row;
    const log = events.filter((e) => e.t <= r.t);
    const body = [
      '# ' + clean(config.name) + ' — simulation report',
      '',
      'Generated by Faultline. These are model estimates.',
      '',
      '## Snapshot at ' + clock(r.t),
      '',
      '- Incoming requests per second  ' + r.input,
      '- Successful  ' + r.success,
      '- Failed  ' + r.failed,
      '- Estimated p95  ' + (r.p95 === null ? 'n/a' : r.p95 + ' ms'),
      '- Auto-failover  ' + (config.auto ? 'on' : 'off') + ' (' + config.delay + ' s)',
      '',
      '## Session log',
      '',
      ...log.map((e) => '- ' + clock(e.t) + '  ' + clean(e.text)),
      '',
      '## Nodes',
      '',
      ...config.nodes.map(
        (n) =>
          '- ' +
          clean(n.name) +
          ' — ' +
          (r.nodes[n.id].down ? 'offline' : r.nodes[n.id].output + ' req/s') +
          ', ' +
          r.nodes[n.id].drop +
          ' dropped',
      ),
      '',
      '[Open a clean scenario](' + url + '#lab=' + encodeLink(config) + ')',
    ].join('\n');
    download('incident.md', body, 'text/markdown');
  };
}
function comparePanel() {
  const config = clone(viewing().g),
    pair = primaryPair(config);
  if (!pair) return;
  const [a, b] = routeNames(config, pair);
  show(
    'compare',
    'Recovery lab  /  60 seconds',
    'Compare recovery',
    '<p>Fail <b>' +
      safe(a) +
      '</b> from second 12 to 38. Both runs start healthy at the same base load. Traffic can switch to <b>' +
      safe(b) +
      '</b>. Current live faults are excluded.</p>' +
      '<div class="fields"><label class="field">Manual response<select id="manual"><option value="-1">Wait for repair</option><option value="5">Switch after 5 s</option><option value="10">Switch after 10 s</option><option value="20">Switch after 20 s</option></select></label>' +
      '<label class="field">Automatic detection<select id="autopause">' +
      Array.from(
        { length: 30 },
        (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + ' seconds</option>',
      ).join('') +
      '</select></label></div>' +
      '<div class="result" id="saved" aria-live="polite"></div><div class="results" id="stats"></div>' +
      '<div class="line chart-label">Failed requests per second</div><div id="policyPlot"></div>' +
      '<div class="buttons"><button class="outline" id="saveReport" data-i="download">Report</button><button class="primary" id="applyAuto" data-i="shield">Enable auto-failover</button></div>',
  );
  $('autopause').value = config.delay;
  let report;
  function refresh() {
    config.delay = +$('autopause').value;
    const m = +$('manual').value;
    report = compare(config, { manualAfter: m < 0 ? null : m });
    const { saved, manual, automatic } = report;
    $('saved').className = 'result ' + (saved < 0 ? 'loss' : saved === 0 ? 'tie' : '');
    $('saved').innerHTML =
      '<b>' +
      fmt(Math.abs(saved)) +
      '</b> ' +
      (saved < 0
        ? 'more failures with automatic routing'
        : saved === 0
          ? 'difference in failed requests'
          : 'fewer failed requests with automatic routing');
    $('stats').innerHTML = [manual, automatic]
      .map(
        (run, j) =>
          '<div><span><i class="dot ' +
          (j ? 'green' : 'red') +
          '"></i>' +
          (j ? 'Automatic' : 'Manual') +
          '</span><b>' +
          fmt(run.failed) +
          ' failed</b><small>' +
          run.availability.toFixed(2) +
          '% success · ' +
          run.degraded +
          's with loss</small></div>',
      )
      .join('');
    drawPlot(
      $('policyPlot'),
      manual.series.map((r, i) => ({ t: i, failed: r.failed, success: automatic.series[i].failed })),
      true,
    );
    $('applyAuto').disabled = locked();
  }
  $('manual').onchange = $('autopause').onchange = refresh;
  $('saveReport').onclick = () => download('faultline-comparison.json', { config, ...report });
  $('applyAuto').onclick = () => {
    modal.close();
    change(
      () => {
        g.auto = true;
        g.delay = config.delay;
      },
      'Automatic recovery enabled · ' + config.delay + ' s',
      'green',
      true,
    );
    toast('Live auto-failover enabled');
  };
  refresh();
}

const missions = [
  {
    title: 'Primary outage',
    desc: 'The primary is offline. Route all 1,200 req/s through the standby.',
    short: 'Send 1,200 req/s to the replica',
    hint: 'Use Promote replica under Recovery, or press P.',
    rps: 1200,
    fail: 'main',
    goal: (r) => r.nodes.backup.output === 1200 && !r.failed,
  },
  {
    title: 'One server left',
    desc: 'Checkout B is offline. Scale Checkout A to handle all 1,200 req/s.',
    short: 'Scale Checkout A to 1,200 req/s',
    hint: 'Open Checkout A on the graph and raise its capacity to at least 1,200.',
    rps: 1200,
    fail: 'b',
    goal: (r) => !r.failed && r.nodes.a.output === 1200,
  },
  {
    title: 'Latency emergency',
    desc: 'The primary is 500 ms slower. Serve 1,800 req/s via the replica with p95 under 250 ms.',
    short: 'Replica · 1,800 req/s · p95 < 250 ms',
    hint: 'Raise the replica capacity to 1,800 or higher, then promote it. The primary remains slow.',
    rps: 1800,
    goal: (r) => !r.failed && r.nodes.backup.output === 1800 && r.p95 < 250,
  },
];
function trainingUI() {
  root.classList.toggle('training', !!drill);
  $('mission').hidden = !drill;
  for (const id of ['scenarios', 'speed', 'seek', 'drill']) $(id).disabled = !!drill;
  if (!drill) return;
  const m = missions[drill.index];
  $('mission').innerHTML =
    '<b>' +
    icon('activity') +
    ' ' +
    (drill.index + 1) +
    '/3</b><span>' +
    m.short +
    '</span><small>' +
    fmt(drill.lost) +
    ' lost</small>' +
    icon('help');
  for (const id of [
    'number',
    'rps',
    'loadOptions',
    'primaryFault',
    'apiFault',
    'spike',
    'lag',
    'auto',
    'delay',
    'add',
  ])
    $(id).disabled = true;
}
function drillInfo() {
  if (!drill) {
    show(
      'drill',
      'Training  /  checkout',
      'On-call drill',
      '<p>Resolve three simulated incidents. Each round starts with a fresh checkout. Your current workspace and history return when you exit.</p>' +
        missions
          .map(
            (m, i) =>
              '<div class="info"><b>0' + (i + 1) + ' &nbsp; ' + m.title + '</b><p>' + m.desc + '</p></div>',
          )
          .join('') +
        '<p>Score by simulated seconds and failed requests. The clock pauses in dialogs. Click the objective for a hint.</p>' +
        '<div class="buttons"><button id="startDrill" class="primary" data-i="play">Start drill</button></div>',
    );
    $('startDrill').onclick = () => {
      archive = { g, state, t, hist, events, paused, old, speed, logOpen };
      drill = { index: 0, lost: 0, seconds: 0 };
      beginStage();
    };
  } else {
    const m = missions[drill.index];
    show(
      'drill',
      'Incident ' + (drill.index + 1) + ' of 3',
      m.title,
      '<p>' +
        m.desc +
        '</p><div class="info"><b>Hint</b><p>' +
        m.hint +
        '</p></div><div class="buttons"><button id="quit" class="outline">Exit drill</button><button id="resume" class="primary">Continue</button></div>',
    );
    $('quit').onclick = exitDrill;
    $('resume').onclick = () => modal.close();
  }
}
function beginStage() {
  modalKind = '';
  modal.close();
  const m = missions[drill.index];
  speed = 1;
  const config = preset();
  config.variation = false;
  config.rps = m.rps;
  init(config, 'On-call drill');
  if (m.fail) state.down[m.fail] = 0;
  else state.latency.main = 500;
  event(m.title, 'red');
  snapshot();
  render();
}
function finishStage() {
  const m = missions[drill.index],
    last = drill.index === 2;

  paused = true;
  show(
    'finish',
    'On-call drill  /  ' + (drill.index + 1) + ' of 3',
    last ? 'All incidents resolved' : m.title + ' resolved',
    '<div class="result"><b>' +
      t +
      's</b> to restore service this round</div>' +
      '<div class="results"><div><span>Total time</span><b>' +
      drill.seconds +
      ' s</b></div><div><span>Total failed requests</span><b>' +
      fmt(drill.lost) +
      '</b></div></div>' +
      '<p>Counted over whole simulated seconds. Open inspectors and paused time do not add to the total.</p>' +
      (!last
        ? '<div class="info"><b>Next · ' +
          missions[drill.index + 1].title +
          '</b><p>' +
          missions[drill.index + 1].desc +
          '</p></div>'
        : '') +
      '<div class="buttons"><button class="outline" id="quit">Back to workspace</button><button class="primary" id="nextStage">' +
      (last ? 'Play again' : 'Next incident') +
      '</button></div>',
  );
  $('quit').onclick = exitDrill;
  $('nextStage').onclick = () => {
    if (last) drill = { index: 0, lost: 0, seconds: 0 };
    else drill.index++;
    beginStage();
  };
}
function exitDrill() {
  if (!archive) return;
  const a = archive;
  drill = null;
  archive = null;
  modalKind = '';
  modal.close();
  g = a.g;
  state = a.state;
  t = a.t;
  hist = a.hist;
  events = a.events;
  paused = a.paused;
  old = a.old;
  speed = a.speed;
  $('logCount').textContent = events.length;
  setLog(a.logOpen);
  showPrompt();
  render(true);
}

boot();
