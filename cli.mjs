#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { compare, preset, validate, themes } from './src/engine.mjs';

const usage = `Faultline  /  simulated recovery comparison

node cli.mjs [--file graph.json | --scenario checkout] [options]

  --compare                      Run a matched pair of recovery policies (default)
  --scenario checkout|stream|search
  --file PATH                    Use a scenario exported by the app
  --rps N                        Override the target incoming rate (1–10000)
  --constant                     Disable the traffic variation
  --seconds N                    Duration in seconds (60)
  --fail-at N                    First failed second (12)
  --restore-at N                 First healthy second after repair (38)
  --manual-after N               Promote after N seconds (default waits for repair)
  --delay N                      Automatic detection window, 1–30 seconds
  --max-failed N                 Exit 1 if automatic losses exceed this budget
  --json                         Machine-readable results, including each second

No network requests are made. Only a local model is evaluated.`;

function main() {
  const strings = [
    'scenario',
    'file',
    'seconds',
    'fail-at',
    'restore-at',
    'delay',
    'manual-after',
    'rps',
    'max-failed',
  ];
  const bools = ['constant', 'json', 'compare', 'help'];
  const options = Object.fromEntries([
    ...strings.map((k) => [k, { type: 'string' }]),
    ...bools.map((k) => [k, { type: 'boolean' }]),
  ]);
  const { values: v } = parseArgs({ options });
  if (v.help) {
    console.log(usage);
    return;
  }
  if (v.scenario && v.file) throw Error('Choose either --scenario or --file.');
  const name = v.scenario ?? 'checkout';
  if (!Object.hasOwn(themes, name)) throw Error('Unknown scenario. Choose checkout, stream or search.');
  const g = v.file ? validate(JSON.parse(readFileSync(v.file, 'utf8'))) : preset(name);
  const num = (key, d) => {
    if (v[key] === undefined) return d;
    const n = Number(v[key]);
    if (!/^\d+$/.test(v[key]) || !Number.isSafeInteger(n)) throw Error('Expected an integer for --' + key);
    return n;
  };
  g.rps = num('rps', g.rps);
  g.delay = num('delay', g.delay);
  if (v.constant) g.variation = false;
  const report = compare(g, {
    seconds: num('seconds', 60),
    start: num('fail-at', 12),
    restore: num('restore-at', 38),
    manualAfter: num('manual-after', null),
  });
  const budget = num('max-failed', null);
  const passed = budget === null ? null : report.automatic.failed <= budget;
  if (v.json) console.log(JSON.stringify({ config: g, ...report, budget, passed }, null, 2));
  else {
    console.log('\n  FAULTLINE   /   ' + g.name.replace(/[\x00-\x1f\x7f]/g, '') + '   /   Simulation');
    console.log(
      '  ' +
        report.seconds +
        's run · ' +
        report.manual.total +
        ' requests · primary offline [' +
        report.start +
        ', ' +
        report.restore +
        ')s\n',
    );
    const line = (name, r) =>
      console.log(
        '  ' +
          name.padEnd(29) +
          String(r.failed).padStart(9) +
          ' failed   ' +
          r.availability.toFixed(2) +
          '% success',
      );
    line(
      report.manualAfter === null ? 'Manual (wait for repair)' : 'Manual (+' + report.manualAfter + 's)',
      report.manual,
    );
    line('Automatic (+' + report.delay + 's)', report.automatic);
    console.log(
      '\n  Automatic recovery resulted in ' +
        Math.abs(report.saved) +
        (report.saved >= 0 ? ' fewer' : ' more') +
        ' failed requests.',
    );
    if (passed !== null)
      console.log('  ' + (passed ? 'PASS' : 'FAIL') + ' · automatic loss budget ' + budget);
  }
  if (passed === false) process.exitCode = 1;
}
try {
  main();
} catch (e) {
  console.error('Faultline · ' + e.message);
  process.exitCode = 2;
}
