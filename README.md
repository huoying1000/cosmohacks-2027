# StepAround

**When a campus elevator is out, find the step-free way to your next class, or find out clearly that there isn't one.**

Built for Cosmo Hacks 2026 (College/University division), theme: student and community life.

> All campus data in this project is **synthetic**. "Example Campus" (Maple Hall, Willow Student Union, Cedar Science Center, Birch Library and Aspen Arts Building) is invented. Times are estimates from adjustable assumptions. StepAround is **not** a safety or evacuation tool and makes no promise that any real route is open.

## The problem

Many students rely on elevators, ramps and level bridges to get between classes: wheelchair users, students on crutches, students with heart or lung conditions, anyone carrying heavy equipment. When one elevator is closed for repair, the usual route can break. Signs usually say *what* is closed, not *how else* to get to the fourth floor of the next building within a 10-minute passing period. A paper map shows doors and stairs but not today's closures.

## What it does

1. **Pick a trip.** Choose a start and destination building and floor, plus your passing period.
2. **Mark what's out.** Tick the elevators that are closed (or pick a quick scenario).
3. **Get a step-free detour.** StepAround finds the fastest route that uses no stairs and avoids every closed elevator. It shows:
   - written, numbered directions (the primary output, readable by screen readers),
   - the usual route time vs. today's time and the extra minutes,
   - whether the trip fits the passing period, with a warning when it is tight,
   - a side-view section map of the campus with the route drawn on it.
4. **Get a clear "no" when there is no way through.** If no step-free route exists, StepAround says so in a red alert instead of guessing. It then:
   - names which closed elevator(s) would reopen a route if restored,
   - shows the **closest point you can still reach** step-free in the destination building and how to get there,
   - drafts an editable message to your instructor asking for an alternative (copy only; nothing is sent).

Other details:

- **Adjustable assumptions:** your travel pace (m/s) and the expected elevator wait. Defaults are example numbers, not measurements.
- **Shareable state:** the trip and closures are kept in the URL hash, so a link reproduces a scenario. Nothing is sent to a server.
- **Keyboard and narrow screens:** every control is a native form element; `Alt+S` swaps start and destination, `Alt+R` jumps to the route; there is a skip link and visible focus outlines; the layout collapses to one column on phones and the section map scrolls sideways instead of shrinking.
- Respects `prefers-reduced-motion` and Windows high-contrast (`forced-colors`).

## How it works

- `src/campus-data.js` describes the synthetic campus: buildings and floor counts, elevators (which floors they serve and how far they are from the main corridor), doors, outdoor paths, a switchback ramp, hill steps, and skybridges.
- `src/router.js` turns that into a graph. Nodes are building floors and outdoor junctions. Edges are doors, paths, ramps, bridges, stairs (generated per building) and elevator rides (one edge per pair of served floors).
  - Edge cost in seconds = `meters / pace` plus, for elevators, `wait + 5 s per floor`.
  - Step-free mode drops every edge with steps and every edge of a closed elevator, then runs Dijkstra.
  - The route is compared with the same search when nothing is closed, to report the extra time and whether it's a detour.
  - If the destination is unreachable, it re-runs the search once per closed elevator with only that one restored to find which repair would reopen the route, and picks the reachable floor of the destination building closest to the target floor.
- `src/app.js` renders the form, the directions, the alerts and an SVG section view. It has no framework and no build step.

## Run it

No install or accounts needed (free demo mode is the only mode).

```bash
cd project
python -m http.server 8080
# open http://localhost:8080
```

Any static file server works. Opening `index.html` straight from disk will not work because browsers block ES modules on `file://`.

## Tests

```bash
cd project
node --test tests/*.test.mjs          # routing logic, Node 18+
python -m http.server 8765 &          # then, in another shell:
python tests/e2e.py http://127.0.0.1:8765/
```

`tests/e2e.py` uses Playwright for Python (Chromium, or an installed Edge or Chrome). It checks the detour path, the "no step-free route" alert and closest point, keyboard toggling and the `Alt+S` / `Alt+R` shortcuts, URL restore, invalid URL fallback, the "tight" warning, and that a 375 px wide screen has no horizontal page scroll.

Measured on our machine during development: 10/10 unit tests and the full browser script passed (Windows 11, Node 24, Python 3.14, Playwright with Microsoft Edge).

## Demo video

`tools/record_demo.py` reproduces the demo video: it synthesizes each narration line with the Windows en-US voice, drives the app with Playwright with on-screen captions, and combines picture and narration in the browser with `MediaRecorder` into one WebM file. It needs Windows, Playwright for Python and Playwright's ffmpeg component (`python -m playwright install ffmpeg`); `--silent` skips the narration.

```bash
python tools/record_demo.py http://127.0.0.1:8765/ demo-out
```

## Limitations

- The campus, distances and times are invented. A real deployment would need a campus's own accessibility map and a live outage feed from facilities; neither is included or assumed.
- Each floor is one node, so it ignores distances inside a floor apart from the walk to each elevator.
- It does not model door widths, slopes, surface conditions, weather, crowding, or building opening hours.
- Pace and elevator wait are single numbers you set; real waits vary.

## AI Usage

This project was built with an AI coding assistant, **Claude (Anthropic, model Claude Opus 5.5)**, working in our local repository during the hackathon window. Our team set the problem and the requirements (step-free rerouting after an elevator outage, keyboard and narrow-screen support, synthetic data only, a clear message when no route exists). Claude wrote the synthetic campus data (`src/campus-data.js`), the routing code (`src/router.js`), the UI (`index.html`, `styles.css`, `src/app.js`), the tests (`tests/`), the demo recording script (`tools/record_demo.py`) and this README. The demo narration is a synthesized Windows en-US voice (Microsoft Zira), not a team member. Verification was done with the unit and browser tests described above plus screenshots. No AI service is called by the app at runtime.

## Sources and credits

- No third-party code, libraries, fonts, images or datasets are bundled. The app uses only browser built-ins.
- Dijkstra's shortest-path algorithm (E. W. Dijkstra, 1959) is implemented from the textbook description.
- The demo video narration uses the Microsoft Zira en-US voice built into Windows (System.Speech), generated locally by `tools/record_demo.py`.
- Testing and demo recording use [Playwright](https://playwright.dev/) for Python (Apache-2.0), installed separately and not shipped with the app.
- Campus data is synthetic and written for this project.

## License

MIT, see `LICENSE` at the repository root.
