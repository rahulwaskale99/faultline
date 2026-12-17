import { icon } from './icons.mjs';
const $ = (id) => document.getElementById(id);
export const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
export const pct = (n) => (n === 100 || n === 0 ? String(n) : n.toFixed(2));
export const clock = (t) =>
  (t < 0 ? '−' : '') +
  [Math.floor(Math.abs(t) / 60), Math.abs(t) % 60].map((n) => String(n).padStart(2, '0')).join(':');
const metrics = [
  ['Throughput', 'activity', 'green', 'success', 'req/s'],
  ['Success rate', 'check', 'blue', 'rate', '%'],
  ['P95 latency', 'timer', 'purple', 'p95', 'ms'],
  ['Failed requests', 'warning', 'red', 'failed', 'req/s'],
];
function spark(values, c, id) {
  const l = Math.min(...values),
    r = Math.max(...values),
    diff = Math.max(1, r - l);
  let points = values.map((v, i) => [
    (i * 100) / (values.length - 1),
    l === r ? 20 : 26 - ((v - l) * 21) / diff,
  ]);
  let line = 'M0 ' + points[0][1];
  for (let j = 1; j < points.length; j++) {
    const [p, q] = points[j - 1],
      [x, y] = points[j],
      k = (p + x) / 2;
    line += ' C' + k + ' ' + q + ' ' + k + ' ' + y + ' ' + x + ' ' + y;
  }
  return (
    '<defs><linearGradient id="grad' +
    id +
    '" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--' +
    c +
    ')" stop-opacity=".22"/><stop offset="1" stop-color="var(--' +
    c +
    ')" stop-opacity=".015"/></linearGradient></defs><path d="' +
    line +
    ' V31H0Z" fill="url(#grad' +
    id +
    ')"/><path d="' +
    line +
    '" fill="none" stroke="var(--' +
    c +
    ')" stroke-width="1.75" vector-effect="non-scaling-stroke" stroke-linecap="round"/>'
  );
}
$('metrics').innerHTML = metrics
  .map(
    ([title, i, c]) =>
      '<div class="metric" style="--ink:var(--' +
      c +
      ')"><div class="metric-label">' +
      icon(i) +
      title +
      '</div><div class="stat"><strong></strong><svg aria-hidden="true" viewBox="0 0 100 31" preserveAspectRatio="none"></svg></div></div>',
  )
  .join('');
export function paintMetrics(history, idx) {
  const row = history[idx].row;
  metrics.forEach(([, , color, key, unit], j) => {
    const el = $('metrics').children[j],
      label = el.querySelector('strong'),
      v = row[key];
    label.innerHTML =
      v === null ? '—' : key === 'rate' ? pct(v) + '%' : fmt(v) + '<small>' + unit + '</small>';
    label.style.color =
      (key === 'failed' && v) || (key === 'rate' && v < 99)
        ? 'var(--red)'
        : key === 'p95' && v >= 450
          ? 'var(--amber)'
          : '';
    const values = history.slice(Math.max(0, idx - 23), idx + 1).map((h) => h.row[key] ?? 0);
    while (values.length < 24) values.unshift(values[0]);
    el.querySelector('.stat svg').innerHTML = spark(values, color, j);
  });
}
const txt = (x, y, value, anchor = 'start') =>
  '<text x="' +
  x +
  '" y="' +
  y +
  '" text-anchor="' +
  anchor +
  '" style="font:10.5px Jet,monospace;fill:var(--muted)">' +
  value +
  '</text>';
function area(data, key, fnX, fnY, color, id) {
  const path = data.map((s, i) => (i ? 'L' : 'M') + fnX(i) + ' ' + fnY(s[key])).join(' ');
  return (
    '<defs><linearGradient id="' +
    id +
    '" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--' +
    color +
    ')" stop-opacity=".24"/><stop offset="1" stop-color="var(--' +
    color +
    ')" stop-opacity=".025"/></linearGradient></defs><path fill="url(#' +
    id +
    ')" d="' +
    path +
    ' L' +
    fnX(data.length - 1) +
    ' ' +
    fnY(0) +
    ' H' +
    fnX(0) +
    'Z"/><path d="' +
    path +
    '" stroke="var(--' +
    color +
    ')" stroke-linejoin="round" stroke-width="1.8" fill="none"/>'
  );
}
export function drawPlot(host, rows, compare = false) {
  const w = host.clientWidth,
    h = host.clientHeight;
  if (!w || !h || !rows.length) return;
  const peak = Math.max(...rows.map((r) => Math.max(r.success, r.failed)), 10);
  const step = 10 ** Math.floor(Math.log10(peak) - 0.001);
  const max = (Math.ceil((peak * 1.03) / (step / 2)) * step) / 2;
  const x = (i) => 44 + ((w - 49) * i) / (rows.length - 1),
    y = (n) => h - 21 - ((h - 31) * n) / max;
  let str = '';
  for (let i = 0; i <= 2; i++) {
    const val = (max * i) / 2,
      py = y(val);
    str +=
      txt(35, py + 3.5, val >= 1000 ? fmt(val / 1000) + 'k' : fmt(val), 'end') +
      '<path d="M44 ' +
      py +
      'H' +
      w +
      '" fill="none" stroke="var(--edge)" stroke-dasharray="3 4"/>';
  }
  const ticks = w < 550 ? 3 : 6;
  for (let i = 0; i <= ticks; i++) {
    const ix = Math.round(((rows.length - 1) * i) / ticks),
      s = rows[ix];
    str += txt(
      x(ix),
      h - 3,
      compare ? '+' + s.t + 's' : i === ticks ? 'Now' : s.t - rows.at(-1).t + 's',
      i === ticks ? 'end' : i ? 'middle' : 'start',
    );
  }
  str += area(rows, 'success', x, y, 'green', compare ? 'cf1' : 'tl1');
  str += area(rows, 'failed', x, y, 'red', compare ? 'cf2' : 'tl2');
  host.innerHTML =
    '<svg width="100%" height="100%" role="img" aria-label="' +
    (compare ? 'Failed requests per second under each policy' : 'Successful and failed requests per second') +
    '">' +
    str +
    '</svg>';
}
export function cursor(history, index, inspect) {
  const h = $('hover'),
    c = $('cursor');
  if (index == null) {
    h.hidden = c.hidden = true;
    return;
  }
  const w = $('plot').clientWidth,
    r = history[index]?.row;
  if (!r) return;
  const x = 44 + ((w - 49) * index) / (history.length - 1);
  c.hidden = false;
  c.style.left = x + 'px';
  h.hidden = !inspect;
  if (inspect) {
    h.innerHTML =
      '<b>' +
      clock(r.t) +
      '</b> · ' +
      fmt(r.input) +
      ' req/s<br><span class="green">' +
      fmt(r.success) +
      ' ok</span> / <span class="red">' +
      fmt(r.failed) +
      ' lost</span>';
    h.style.left = Math.max(0, Math.min(w - h.offsetWidth, x > w / 2 ? x - h.offsetWidth - 9 : x + 9)) + 'px';
  }
}
