import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { preset, validate, fresh, compare, simulate, loadAt, themes } from '../src/engine.mjs';

function checkout() {
  const g = preset();
  g.variation = false;
  return g;
}
test('pre-roll has no unrequested traffic surge', () => {
  const g = checkout();
  for (let t = -90; t < 0; t++) assert.equal(loadAt(g, fresh(), t), 1200);
});
test('healthy checkout splits evenly, with a cold standby route', () => {
  const r = simulate(checkout(), fresh(), 0);
  assert.equal(r.input, 1200);
  assert.equal(r.success, 1200);
  assert.equal(r.nodes.a.in, 600);
  assert.equal(r.nodes.backup.in, 0);
  assert.equal(r.routes['router>backup'].active, false);
  assert.ok(r.p95 > 0);
});
test('a failed database never succeeds before its detection deadline', () => {
  const g = checkout(),
    s = fresh();
  g.auto = true;
  s.down.main = 0;
  assert.equal(simulate(g, s, 3).failed, 1200);
  assert.equal(simulate(g, s, 3).p95, null);
  assert.equal(simulate(g, s, 4).success, 1200);
  assert.equal(simulate(g, s, 4).nodes.backup.in, 1200);
  delete s.down.main;
  assert.equal(simulate(g, s, 5).nodes.main.in, 1200);
});
test('manual promotion is sticky across repairs and a failed fallback is skipped', () => {
  const g = checkout(),
    s = fresh();
  s.promoted.router = 'backup';
  assert.equal(simulate(g, s, 0).nodes.backup.in, 1200);
  s.down.backup = 0;
  assert.equal(simulate(g, s, 2).nodes.main.in, 1200);
  s.down.main = 1;
  assert.equal(simulate(g, s, 8).success, 0);
});
test('drains load away from failed API and drops excess at its sibling', () => {
  const s = fresh();
  s.down.b = 0;
  const r = simulate(checkout(), s, 0);
  assert.equal(r.nodes.a.drop, 300);
  assert.equal(r.failed, 300);
  assert.equal(r.rate, 75);
});
test('a burst lasts exactly 15 ticks', () => {
  const g = checkout(),
    s = fresh();
  s.spikeUntil = 15;
  for (let t = 0; t < 15; t++) assert.equal(simulate(g, s, t).input, 3600);
  assert.equal(simulate(g, s, 15).input, 1200);
});
test('latency injection changes the tail, not the throughput', () => {
  const g = checkout(),
    s = fresh(),
    base = simulate(g, s, 0);
  s.latency.main = 500;
  const lag = simulate(g, s, 0);
  assert.equal(lag.success, base.success);
  assert.ok(lag.p95 > base.p95 + 490);
});
test('capacity loss at a downstream node is accounted for only once', () => {
  const g = checkout();
  g.rps = 6000;
  g.nodes.find((n) => n.id === 'main').cap = 100;
  const r = simulate(g, fresh(), 0);
  assert.equal(r.success, 100);
  assert.equal(r.failed, 5900);
});
test('a dead end cannot silently accept orders', () => {
  const g = checkout();
  g.edges = [];
  assert.equal(simulate(g, fresh(), 0).failed, g.rps);
});
test('the editor rejects cycles, repeated routes and out-of-range configs', () => {
  for (const invalid of [
    [['a', 'router']],
    [['router', 'a']],
    [['main', 'backup']],
    [['b', 'in']],
    [['b', 'b']],
    [['nope', 'main']],
  ]) {
    const g = preset();
    g.edges.push(...invalid);
    assert.throws(() => validate(g));
  }
  assert.throws(() => validate({ ...preset(), rps: NaN }));
  const g = preset();
  g.nodes[1].id = '__proto__';
  assert.throws(() => validate(g));
});
test('policy comparison has identical demand per tick and exact loss counts', () => {
  const result = compare(checkout());
  assert.equal(result.manual.failed, 31200);
  assert.equal(result.automatic.failed, 4800);
  assert.equal(result.saved, 26400);
  assert.equal(result.automatic.degraded, 4);
  assert.deepEqual(
    result.manual.series.map((r) => r.input),
    result.automatic.series.map((r) => r.input),
  );
  assert.equal(compare(checkout(), { manualAfter: 1 }).saved, -3600);
  assert.equal(compare(checkout(), { manualAfter: 4 }).saved, 0);
  assert.equal(compare(preset()).saved, 26342);
});
test('all presets conserve requests across outages, route choices and peak demand', () => {
  for (const id of Object.keys(themes)) {
    const g = validate(preset(id));
    g.auto = true;
    for (let mask = 0; mask < 64; mask++) {
      const s = fresh();
      g.nodes.forEach((n, i) => {
        if (mask & (1 << i)) s.down[n.id] = 0;
      });
      for (const rps of [1, 733, 1211, 5208, 9999])
        for (const t of [0, 5]) {
          g.rps = rps;
          const r = simulate(g, s, t);
          assert.equal(r.input, r.failed + r.success);
          assert.ok(r.rate >= 0 && r.rate <= 100);
          for (const n of g.nodes) {
            const v = r.nodes[n.id];
            assert.equal(v.in, v.output + v.drop);
            if (n.kind !== 'source') assert.ok(v.output <= n.cap);
          }
        }
    }
  }
});
test('CLI exposes result budgets and distinguishes an invalid command', () => {
  const run = (...args) => spawnSync(process.execPath, ['cli.mjs', ...args], { encoding: 'utf8' });
  const good = run('--constant', '--json', '--max-failed', '4800');
  assert.equal(good.status, 0);
  assert.equal(JSON.parse(good.stdout).passed, true);
  assert.equal(run('--constant', '--max-failed', '4799').status, 1);
  assert.equal(run('--delay', '90').status, 2);
});
