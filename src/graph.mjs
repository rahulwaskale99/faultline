import { terminal } from './engine.mjs';
import { icon } from './icons.mjs';
const $ = (id) => document.getElementById(id);
const canvas = $('canvas'),
  world = $('world'),
  nodes = $('nodes'),
  svg = $('routes');
const colors = {
  source: 'blue',
  api: 'purple',
  worker: 'amber',
  router: 'cyan',
  database: 'amber',
  cache: 'pink',
  storage: 'green',
  sink: 'blue',
  service: 'purple',
};
const fmt = (n) => n.toLocaleString('en-US');
const clamp = (n, a, b) => Math.max(a, Math.min(n, b));
const pos = (n, mobile) => (mobile ? { x: n.y * 1.16, y: n.x * 0.55 } : { x: n.x, y: n.y });
const unpos = (n, mobile) => (mobile ? { x: n.y / 0.55, y: n.x / 1.16 } : n);
const delta = (v) => Math.round(v * 10) / 10;
export function graphUI(handlers) {
  let graph,
    mapping = new Map(),
    wires = [],
    session = '',
    mobile = false,
    zoom = 1,
    x = 0,
    y = 0,
    drag = null,
    base = 1;
  let active = new Map(),
    pinch;
  const shift = () => {
    world.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + zoom + ')';
    $('scale').textContent = Math.round(zoom * 100) + '%';
  };
  function fit() {
    if (!graph) return;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    mobile = w < 670 && h > 365;
    canvas.classList.toggle('vertical', mobile);
    const points = graph.nodes.map((n) => pos(n, mobile));
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const l = Math.min(...xs),
      r = Math.max(...xs),
      t = Math.min(...ys),
      b = Math.max(...ys);
    const roomX = w - (mobile ? 32 : Math.min(0.08 * w, 108)),
      roomY = h - (mobile ? 104 : 110);
    base = clamp(Math.min(roomX / (r - l + 182), roomY / (b - t + 106)), 0.045, 1.38);
    zoom = base;
    x = (w - (l + r) * zoom) / 2;
    y = (h - (t + b) * zoom) / 2 + 3;
    place();
    shift();
  }
  function place() {
    const points = {};
    for (const n of graph.nodes) {
      const p = (points[n.id] = pos(n, mobile));
      const btn = mapping.get(n.id);
      btn.style.left = p.x - 90 + 'px';
      btn.style.top = p.y - 52 + 'px';
    }
    for (const { a, b, el } of wires) {
      const p = points[a],
        q = points[b];
      const ax = p.x + (mobile ? 0 : 90),
        ay = p.y + (mobile ? 52 : 0);
      const bx = q.x - (mobile ? 0 : 90),
        by = q.y - (mobile ? 52 : 0);
      let d;
      if (mobile) {
        const s = Math.max(28, (by - ay) * 0.57);
        d =
          'M' + ax + ' ' + ay + ' C' + ax + ' ' + (ay + s) + ' ' + bx + ' ' + (by - s) + ' ' + bx + ' ' + by;
      } else {
        const s = Math.max(48, (bx - ax) * 0.55);
        d =
          'M' + ax + ' ' + ay + ' C' + (ax + s) + ' ' + ay + ' ' + (bx - s) + ' ' + by + ' ' + bx + ' ' + by;
      }
      el.querySelectorAll('path').forEach((path) => path.setAttribute('d', d));
    }
  }
  function construct() {
    mapping.clear();
    nodes.replaceChildren();
    svg.replaceChildren();
    for (const n of graph.nodes) {
      const btn = document.createElement('button');
      btn.className = 'node';
      btn.dataset.id = n.id;
      btn.type = 'button';
      btn.style.setProperty('--node', 'var(--' + colors[n.kind] + ')');
      btn.innerHTML =
        '<span class="node-top"><i>' +
        icon(n.kind) +
        '</i><b></b><i class="dot"></i></span><span class="node-meta"><span></span><span></span></span><span class="util"><span></span></span>';
      btn.onclick = (e) => {
        if (!e.detail) handlers.open(n.id);
      };
      nodes.append(btn);
      mapping.set(n.id, btn);
    }
    wires = graph.edges.map(([a, b]) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      el.innerHTML = '<path class="wire"></path><path class="packet"></path>';
      svg.append(el);
      return { a, b, el };
    });
  }
  function render(g, row, fresh = false) {
    const next = g.nodes.map((n) => n.id + ':' + n.kind).join('|') + JSON.stringify(g.edges);
    const redraw = session !== next;
    graph = g;
    if (redraw) {
      construct();
      session = next;
    }
    if (fresh || redraw) fit();
    else if (!drag) place();
    for (const n of g.nodes) {
      const el = mapping.get(n.id),
        s = row.nodes[n.id];
      const failed = s.down,
        slow = s.ms >= 450,
        hot = s.drop > 0 && s.in && !failed;
      const standby = !failed && !s.in;
      el.className = [
        'node',
        n.kind === 'source' ? 'first' : '',
        terminal(n.kind) ? 'last' : '',
        failed ? 'down' : hot ? 'hot' : standby ? 'sleep' : slow ? 'slow' : '',
      ]
        .join(' ')
        .trim();
      el.style.setProperty(
        '--link',
        'var(--' + (failed || hot ? 'red' : slow ? 'amber' : standby ? 'faint' : 'green') + ')',
      );
      el.querySelector('b').textContent = n.name;
      const status = failed ? 'Offline' : hot ? 'Saturated' : standby ? 'Standby' : slow ? 'Slow' : 'Healthy';
      el.title = n.name + ' · ' + status + ' · Click to inspect';
      el.setAttribute(
        'aria-label',
        n.name + ', ' + status + ', ' + fmt(s.in) + ' requests per second. Inspect service.',
      );
      const [one, two] = el.querySelectorAll('.node-meta span');
      const isSource = n.kind === 'source';
      one.textContent = failed ? 'Offline' : standby ? 'Standby' : fmt(s.output) + ' req/s';
      two.textContent =
        failed || hot
          ? fmt(s.drop) + ' lost'
          : standby
            ? '0 req/s'
            : isSource
              ? 'Live'
              : slow
                ? s.ms + ' ms'
                : Math.round(100 * s.load) + '%';
      if (isSource && !failed) two.textContent = 'Source';
      el.querySelector('.util span').style.width =
        (failed ? 100 : isSource ? Math.min(100, (s.in / g.rps) * 76) : Math.min(s.load * 100, 100)) + '%';
    }
    for (const { a, b, el } of wires) {
      const s = row.routes[a + '>' + b];
      const color = s.blocked
        ? 'red'
        : !s.rps
          ? 'faint'
          : row.nodes[b].ms >= 450 || row.nodes[b].drop
            ? 'amber'
            : 'green';
      el.style.setProperty('--link', 'var(--' + color + ')');
      el.style.setProperty('--pace', clamp(2.1 - s.rps / 1200, 0.65, 2) + 's');
      el.setAttribute('class', s.blocked ? 'blocked' : !s.active ? 'inactive' : !s.rps ? 'idle' : '');
    }
  }
  function scaleAt(f, px = canvas.clientWidth / 2, py = canvas.clientHeight / 2) {
    const next = clamp(zoom * f, Math.min(base, 0.32), 2.2);
    x = px - ((px - x) * next) / zoom;
    y = py - ((py - y) * next) / zoom;
    zoom = next;
    shift();
  }
  function point(e) {
    const b = canvas.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }
  function pinchState() {
    const [p, q] = active.values();
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, d: Math.max(1, Math.hypot(q.x - p.x, q.y - p.y)) };
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const p = point(e);
    active.set(e.pointerId, p);
    if (active.size > 1) {
      pinch = pinchState();
      drag = null;
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    const id = e.target.closest('.node')?.dataset.id;
    const n = graph.nodes.find((n) => n.id === id);
    drag = { ...p, id, n, ox: n ? n.x : x, oy: n ? n.y : y, moved: false };
  };
  canvas.onpointermove = (e) => {
    if (!active.has(e.pointerId)) return;
    const p = point(e);
    active.set(e.pointerId, p);
    if (active.size === 2 && pinch) {
      const q = pinchState();
      scaleAt(q.d / pinch.d, q.x, q.y);
      pinch = q;
      return;
    }
    if (!drag) return;
    const dx = p.x - drag.x,
      dy = p.y - drag.y;
    if (Math.hypot(dx, dy) < 4 && !drag.moved) return;
    drag.moved = true;
    if (drag.n) {
      if (handlers.readonly()) return;
      const d = unpos({ x: dx / zoom, y: dy / zoom }, mobile);
      drag.n.x = clamp(delta(drag.ox + d.x), -5000, 5000);
      drag.n.y = clamp(delta(drag.oy + d.y), -5000, 5000);
      place();
    } else {
      x = drag.ox + dx;
      y = drag.oy + dy;
      shift();
    }
  };
  function release(e, cancel) {
    active.delete(e.pointerId);
    if (active.size < 2) pinch = null;
    const prev = drag;
    drag = null;
    if (!prev?.id) return;
    if (!prev.moved && !cancel) handlers.open(prev.id);
    else if (prev.moved && !handlers.readonly()) handlers.moved();
  }
  canvas.onpointerup = (e) => release(e, false);
  canvas.onpointercancel = (e) => release(e, true);
  canvas.onwheel = (e) => {
    e.preventDefault();
    const p = point(e);
    scaleAt(Math.exp(-0.0012 * e.deltaY), p.x, p.y);
  };
  $('in').onclick = () => scaleAt(1.2);
  $('out').onclick = () => scaleAt(1 / 1.2);
  $('scale').onclick = () => scaleAt(1 / zoom);
  $('fit').onclick = fit;
  new ResizeObserver(fit).observe(canvas);
  return { render, fit };
}
