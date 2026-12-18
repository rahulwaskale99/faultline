<p align="center"><a href="https://github.com/rahulwaskale99"><img src="https://raw.githubusercontent.com/rahulwaskale99/rahulwaskale99/main/gallery/signature.svg" width="145" alt="waskel_ji"></a><br><sub>faultline &nbsp; · &nbsp; <a href="https://rahulwaskale99.github.io/stressframe/?guide=faultline">Quick start &amp; optional AI help</a></sub></p>

# Faultline

**Your checkout gets 1,200 requests a second. The primary database just went offline. What do you do first?**

[Open Faultline](https://rahulwaskale99.github.io/faultline/) · [Run the on-call drill](https://rahulwaskale99.github.io/faultline/?view=drill) · [Compare recovery](https://rahulwaskale99.github.io/faultline/?view=compare) · [Animated demo](#watch-an-incident) · [CLI](#run-the-same-model-in-a-terminal)

## About

Faultline is an interactive system design simulator by [**waskel_ji**](https://github.com/rahulwaskale99). Build a service graph, take a node offline, then rewind the last 90 seconds to try another recovery. The simulation runs entirely in your browser, including when you open the standalone HTML offline.

[![Faultline workbench with two API servers, a database proxy and a standby replica. The timeline shows three earlier incidents.](media/workbench.png)](https://rahulwaskale99.github.io/faultline/)

[Full-size workbench](media/workbench.png) · [Primary outage](media/outage.png) · [Recovery comparison](media/recovery.png) · [Light theme](media/light.png) · [Phone layout](media/mobile.png)

## Watch an incident

[![Animated recording of a primary database outage, traffic moving to the replica, and the results of two recovery policies.](media/demo.gif)](https://rahulwaskale99.github.io/faultline/?view=drill)

1. Open **Checkout service** and press **1** to fail the primary database. Follow the red route to see where requests are lost.
2. Press **P** to promote the replica. Check which database receives traffic and how much capacity remains.
3. Click the timeline before the failure and choose **Branch here**. Turn on **Auto-failover**, press **1** again, then press **Space** to resume.
4. Press **C** to compare two policies with identical demand. Try a five-second manual response against eight-second automatic detection.

On a phone, tap the sliders in the upper-left corner for workload, faults and recovery.

## What changes when detection takes four seconds?

The default comparison runs two 60-second simulations. Both start clean and receive the same 72,121 modeled requests. The primary goes offline at second 12 and returns at second 38.

| Policy | Failed requests | Success | Seconds with loss |
| --- | ---: | ---: | ---: |
| Wait for repair | 31,177 | 56.77% | 26 |
| Switch automatically after 4 seconds | 4,835 | 93.30% | 4 |

That is **26,342 fewer failed requests** in this scenario. Try lowering the replica capacity or shortening the manual response time to see when the advantage disappears.

| Primary outage | Recovery comparison |
| --- | --- |
| [![A failed route to the primary and the promote replica action](media/outage.png)](media/outage.png) | [![Loss curves and success rates for both policies](media/recovery.png)](media/recovery.png) |

<details>
<summary>See the media pipeline on desktop and mobile</summary>

[![Light theme with traffic redirected to the west storage bucket](media/light.png)](media/light.png)

<img src="media/mobile.png" width="300" alt="The same media pipeline laid out vertically on a phone">

</details>

## Try your own architecture

- **Edit the graph.** Start with checkout, a media pipeline, a search cluster or an empty graph. Drag nodes to position them. Select a node to change capacity, base latency, routing or connections.
- **Change demand.** Set a traffic target, disable variation for repeatable constant load, stop a server, triple the load for 15 seconds or inject 500 ms of latency.
- **Trace an incident.** Inspect a node to see incoming, forwarded and dropped traffic. Open **Events** to jump to an event still in the replay window. Branching from a second discards the later part of that run.
- **Practice on call.** Three short incidents test failover, capacity and latency. The drill counts simulated seconds and lost requests. Dialogs pause the clock. Exit to restore your workspace.
- **Share a scenario.** Use **Share** to copy a link, save JSON, export 90 samples of metrics as CSV or download a Markdown incident report. Use the architecture menu to import a saved JSON scenario.

The browser saves the graph and workload locally when you edit them. Share links encode that configuration in the URL fragment and open a clean run. Anyone who has the link can read it. Keep private service names and credentials out of shared scenarios.

## Run the same model in a terminal

Open [index.html](index.html) from a local checkout, or use Node.js 20+ for the CLI. The CLI and engine tests need no installed packages.

```sh
git clone https://github.com/rahulwaskale99/faultline.git
cd faultline
node cli.mjs --compare
node cli.mjs --scenario stream --manual-after 5 --delay 8
node cli.mjs --file faultline.json --max-failed 5000 --json > result.json
node cli.mjs --help
```

The file example uses **Share → Save scenario**. The CLI exits with `0` for success, `1` if the automatic policy exceeds the failure budget and `2` for an invalid command or configuration. The [repository checks](.github/workflows/checks.yml) use a 5,000-request budget for the sample checkout.

## How the model works

[The engine](src/engine.mjs) advances in one-second windows. One traffic source feeds a directed acyclic graph with up to 18 nodes and 42 routes. Each request ends at a destination or is counted as lost exactly once.

- **Split routes** distribute integer requests evenly among online targets. **Priority routes** use the first target until a manual promotion or automatic switch. The sidebar and comparison use the first priority node with at least two targets.
- **Capacity** limits how much a node can forward each second. Excess requests drop immediately. A nonterminal node without an outgoing route drops all its input.
- **Latency** increases with utilization. At a merge, incoming path times are weighted by request count. Estimated p95 uses three synthetic bands over successful traffic. An outage with no successes has no p95.
- **Replay** includes a healthy initial workload history. Changing multiple controls while paused edits the same second. Comparison runs start from the selected graph and exclude active faults.

Use the results for design discussions and incident practice. Faultline never sends traffic to your services. Queues, retries, replication consistency and real network timing are outside this model.

## Development

```sh
node --test
npm ci
npm run build
npm run test:browser
npm run dev
```

The build bundles JavaScript, CSS, [Lucide](https://lucide.dev/) icons, Inter and JetBrains Mono into one HTML file with third-party license notices. The development command rebuilds on source changes. Refresh the file in a browser to see edits.

The browser suite uses Playwright Core with installed Chrome. Set `BROWSER_CHANNEL` to select another installed Chromium channel. `node tools/screenshots.mjs` captures the screenshots above from the built app. Add `--frames` to capture the frames for the animation.

| Shortcut | Action |
| --- | --- |
| Space | Pause or resume |
| 1 / 2 / 3 / 4 | Toggle primary outage, server outage, traffic spike or extra latency |
| P / C | Promote or return to primary / compare recovery |
| N / 0 | Add a node / fit the graph |
| R / Esc | Restart the simulation / leave replay or cancel a connection |
| / | Open help |
