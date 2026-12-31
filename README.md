# StepAround

**Can I get to the fourth floor before class if the main elevator is down? Which repair would save the most transfers today?**

StepAround is a static, step-free campus route planner for Cosmo Hacks 2026, College/University division. It connects a student's next trip to a day of classes and a campus-wide elevator failure analysis.

All buildings, schedules, routes, distances and estimates supplied here are synthetic. No students were interviewed and no real school map was used. Check posted signs and campus staff guidance. **Do not use this model for safety or evacuation decisions.**

## Run locally

From the folder containing `index.html`, run

```sh
python -m http.server 8080 --bind 127.0.0.1
```

Open `http://127.0.0.1:8080/`. A local HTTP origin lets the browser load ES modules. The app needs no build, package install, API key, account, remote asset or external runtime service.

## A three-minute walkthrough

1. **Single Trip** starts at Maple Hall 3 with ten minutes to reach Cedar Science Center 4. With the main Science elevator closed, the trip rises from 4 min 10 s to 6 min 40 s. Follow the bridges and east-wing lift on the side view or read the numbered steps. Select **Both Science elevators out**. Floor 3 is still reachable. The planner identifies the repairs that would restore floor 4 and drafts a request for accommodations.
2. **Day Schedule** checks two to six editable transfers, each with its own time budget. Try **STEM morning**. With both Science lifts out, three transfers are blocked. Fixing the main lift makes all three timely. Fixing the east-wing lift alone makes just one timely. With only the main lift out, two transfers are late and the detours total 7 min 30 s. Inspect any transfer on the map or edit the daily notice.
3. **Campus Audit** models each elevator independently against all elevators running. Set the passing period to five minutes. A Maple Hall outage disconnects 66 ordered floor pairs. A Science main outage leaves all pairs connected but pushes 36 past the deadline. **Simulate outage** replaces current outages with the chosen one and opens an affected trip if one exists. Copy the text brief to review priorities with facilities.
4. **Campus Data (JSON)** downloads the current campus as a template, reads a local file with FileReader or accepts pasted text. Apply validates before replacing the graph and resetting trip and schedule. Errors leave the loaded campus intact. Reset or reload to return to the synthetic example.

Outages, travel pace and wait time are shared. A trip's passing period is also used by the audit. Each schedule transfer keeps its own period. Copy buttons only copy text and offer manual selection if the browser blocks clipboard access. Nothing is sent. Edit drafts after choosing assumptions as recalculation can regenerate them.

### Keyboard and sharing

- Tab through native controls. Space toggles an outage. On narrow screens expand **Outages & assumptions** first.
- Use arrow keys, Home or End on the tab list, or Alt+1 through Alt+4 for a tool. Alt+S swaps trip endpoints. Alt+R focuses the result. Some browser or OS shortcuts may take precedence.
- Route steps, status text and warning announcements supplement the SVG and risk colors. Enlarge the map and use the focusable scroll area for detail. Reduced motion and forced colors are supported.
- The example trip, outages and assumptions are in the URL fragment. Invalid floor IDs fall back to defaults. Schedules, drafts and imported data are session-only and excluded from sharing. Export the graph before leaving if you need it again.

## How the model works

| File | Responsibility |
| --- | --- |
| `src/campus-data.js` | Five invented buildings, 18 floors, five lifts, four outdoor nodes, four scenarios and two sample schedules |
| `src/campus-schema.js` | Pure JSON parsing, validation, reference checks, default expansion, deterministic section layout and export |
| `src/router.js` | Undirected weighted graph, Dijkstra searches, written directions, schedule comparisons and N−1 analysis |
| `src/app.js` | Shared state, fragment parsing, controls, tabs, editable notes, local import/export and SVG rendering |
| `index.html` and `styles.css` | Native forms, live regions, high-contrast signage, responsive map and risk lists |
| `tests/` and `tools/record_demo.py` | Development-only checks and local English walkthrough capture |

Each floor and outdoor junction is a node. An elevator connects each pair of served floors. Its ride cost includes two corridor walks, one wait and five seconds per floor. Walking cost in seconds is metres divided by pace in metres per second. Searches exclude stairs, non-step-free edges and closed lifts. The baseline uses the same pace and wait with all elevators open. A trip exactly at its deadline fits. Displayed seconds are rounded after comparison.

**Unreachable trips** distinguish a closure from a missing baseline route. The closest point minimizes floor-number distance within the destination building, breaking ties toward the lower floor. It is a possible meeting point only. When no floor in that building is reachable, the planner says so or omits the fallback.

**Best Repair for Your Day** temporarily restores each closed lift while retaining the others. Rank by additional on-time transfers, then restored transfers, then time saved on trips reachable both ways. Restored and newly timely counts can overlap. No duration is invented for an unreachable trip.

**Campus Audit** computes one shortest-path tree per origin for the baseline and each independent failure. With 18 floors, the example has 18 × 17 = 306 ordered pairs. Outdoor junctions are intermediate nodes. The risk bar measures lost plus slower pairs as a share of baseline-reachable pairs. Newly late pairs are a subset of detours. Mean and maximum extra seconds use only slower, still-reachable pairs.

Ranking uses disconnections, newly late pairs and mean detour in descending order, then elevator ID. Severity is critical for lost access, high for new delays, moderate for other detours and low for no increase. The representative example prioritizes lost access on a formerly short trip, then the largest newly late detour, then the largest remaining detour. These are model scenarios, with no measured student traffic or repair costs.

## Import a small campus

Paste this synthetic graph into the editor. Two floors in North Hall connect by lift. South Hall has a ramp. Coordinates are optional.

```json
{
  "name": "North & South · local example",
  "buildings": [
    {"id":"N","name":"North Hall","floors":2},
    {"id":"S","name":"South Hall","floors":2}
  ],
  "elevators": [
    {"id":"N1","building":"N","name":"North lift","floors":[1,2],"corridor":8}
  ],
  "outdoor": [],
  "links": [
    {"a":"N:1","b":"S:1","kind":"path","meters":42,"stepFree":true},
    {"a":"S:1","b":"S:2","kind":"ramp","meters":28,"stepFree":true}
  ],
  "defaults": {"from":"N:2","to":"S:2"}
}
```

- Supply the four arrays above. IDs are unique per collection, using 1–40 letters, digits, hyphens or underscores. Reserve `OUT` and `custom`. Outdoor IDs use `OUT:` followed by an ID. Give buildings, lifts and junctions names. A building has 1–30 floors numbered from 1.
- Each lift names a building and at least two distinct valid floors. `corridor` is the nonnegative one-way approach in metres. A link joins distinct existing nodes. Its kind is `entrance`, `path`, `ramp`, `stairs` or `skybridge`. Use nonnegative `meters`, an optional `label` and a boolean `stepFree`. Omitted accessibility flags default to true except for stairs, which always require false if specified. Check every flag before use.
- Optional `defaults` include building-floor `from` and `to`, `periodMin` (1–60), `speed` (0.2–2), `wait` (0–600) and closed elevator IDs in `out`. Optional `scenarios` contain `id`, `name` and `out`. Optional `sampleSchedules` contain `id`, `name` and 2–6 `legs` with `label`, `from`, `to` and `periodMin`. Download the example for full objects.
- Omit building `x`, `w`, `base`, lift `shaft` and junction `x`, `y` for generated positions. An incomplete building layout triggers reflow. Floor spacing is 58 units. The viewport is derived. Drawings are schematic.
- Limits keep local analysis bounded to 1 MiB, 40 buildings, 160 total floors, 30 elevators, 80 outdoor nodes, 800 links, 50 scenarios and 20 sample schedules. Unknown fields, duplicate IDs, invalid types, broken references or inconsistent stair flags produce errors. Disconnected graphs are valid inputs.

## Verification

Run from the app root with Node.js and Python Playwright plus a locally installed headless Chromium or Edge.

```sh
node --test tests/*.test.mjs
python -B tests/e2e.py http://127.0.0.1:8765/ ../submission/evidence
```

The second command fulfills loopback requests from local files in an offline browser context. No server is needed for this test. Omit the last argument to skip screenshots.

Local run on 2026-12-22 with Node 24 and headless Edge via Playwright passed **38/38 Node tests and one complete browser flow**. Coverage includes all ordered floor pairs under baseline and individual failures, monotonicity, repair ordering, invalid imports, deterministic layout, URL recovery, keyboard navigation, both simulation paths, copy payloads using a test clipboard, import/reset and an enlarged map. All 52 viewport/tool checks passed at 13 widths from 375 to 1440 px. No console or page errors were observed. These checks do not establish accessibility conformance or real-world usability.

## Reproduce the walkthrough

On Windows with an installed en-US System.Speech voice and FFmpeg on PATH, run `python -B tools/record_demo.py`. This replaces `../submission/video/StepAround-demo.mp4`. Archive any prior output first. The recorder drives the real app in isolated Playwright, captures interface states and scroll frames, and times the English caption strip and synthesized narration to the captured sequence. FFmpeg encodes a 1920×1080, 25 fps H.264/AAC MP4. Development tools and media are excluded from the runtime.

## Limitations

No live elevator status, verified campus coverage, opening hours, slope limits, door widths, congestion or weather model. A path tagged step-free may still be inaccessible to an individual. Daily transfers are evaluated independently without propagating earlier delays. The audit tests one failure at a time and weights floor pairs equally. Real use would require a verified map, facilities input and accessibility testing with students.

## AI Usage

The team set the problem and requirements. Anthropic Claude Opus 5.5 assisted with the original example graph, routing, UI, tests, recorder and documentation. Gemini/Antigravity coordinated v2 planning and review criteria. OpenAI Codex/GPT implemented the v2 extensions, expanded and ran tests, prepared screenshots, recorded and checked the new walkthrough and updated the materials. Windows System.Speech supplies the synthesized en-US narration. No AI service runs in the app.

## Credits and license

Dijkstra's shortest-path algorithm (E. W. Dijkstra, 1959) is implemented locally. Playwright for Python (Apache-2.0), Node's test runner, Python, Microsoft System.Speech and FFmpeg are development tools. No third-party code, fonts, photos or datasets are bundled with the app. MIT license.
