"""Record the StepAround demo video locally.

Usage (serve the project folder first, e.g. python -m http.server 8765):
    python tools/record_demo.py http://127.0.0.1:8765/ OUT_DIR

Steps:
1. Synthesises each narration line with the Windows speech engine (System.Speech,
   en-US voice) into OUT_DIR/voice/NN.wav. Pass --silent to skip narration.
2. Drives the app with Playwright, one segment per narration line, with on-screen
   captions, recording a 1280x720 silent video.
3. Builds narration.wav aligned to the video timeline (Python's wave module).
4. Muxes video + narration inside the browser with MediaRecorder into demo.webm.
Nothing is uploaded anywhere.
"""
import base64
import json
import subprocess
import sys
import time
import wave
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "http://127.0.0.1:8765/"
OUT = Path(sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith("--") else "demo-out").resolve()
SILENT = "--silent" in sys.argv
RATE = 22050

# (narration, minimum seconds, action name)
SEGMENTS = [
    ("Hi! We are a College slash University division team at Cosmo Hacks 2026, and this is StepAround.", 6, "title"),
    ("When a campus elevator is out, students who rely on step-free routes have one short passing period to find another way. Signs tell you what is closed, not how else to reach the fourth floor of the next building.", 5, "intro"),
    ("All the data here is a fictional example campus. I start on floor 3 of Maple Hall and need to reach floor 4 of the Science Center, with a ten minute passing period.", 4, "trip"),
    ("With every elevator running, the usual step-free route takes about four minutes.", 3, "allrun"),
    ("Now the Science Center's main elevator is out. StepAround re-routes over two level bridges and the east wing elevator. It shows the extra time, and that the trip still fits.", 4, "scmain"),
    ("The section view draws the same route, with the closed elevator shaft marked in red. The numbered written steps are the main output, so they work with a screen reader.", 4, "map"),
    ("If the east wing elevator is out too, there is no step-free way to floor 4. Instead of guessing, StepAround says so clearly, names which repair would reopen the route, and shows the closest floor I can still reach.", 5, "blocked"),
    ("It also drafts an editable message to my instructor asking for an alternative. Nothing is sent. I copy it into my own email.", 4, "note"),
    ("Everyone moves at a different pace. If I set a slower pace and a longer elevator wait, StepAround warns me the detour no longer fits the passing period.", 5, "pace"),
    ("Everything works from the keyboard. Space toggles a closure, Alt S swaps the trip, Alt R jumps to the route. The trip lives in the link, so a scenario can be shared.", 5, "keyboard"),
    ("On a phone the layout becomes one column, and the section view scrolls sideways instead of shrinking.", 4, "mobile"),
    ("Under the hood, floors, doors, ramps, bridges and elevator rides form a graph. Dijkstra's algorithm finds the fastest route with no stairs and no closed elevators, and re-runs once per closed elevator to explain a blocked trip. It all runs in the browser.", 5, "how"),
    ("The times are estimates from example assumptions, not promises, and it is not an evacuation tool. A real campus would plug in its own accessibility map and outage feed. Thanks for watching StepAround.", 5, "close"),
]

TITLE_HTML = """<html><body style="margin:0;height:100vh;display:grid;place-items:center;background:#15192b;color:#fff;font-family:system-ui,Segoe UI,sans-serif">
<div style="text-align:center"><div style="display:inline-grid;place-items:center;width:96px;height:96px;border-radius:18px;background:#ffcf3a;color:#15192b;font-size:64px;font-weight:800">&#8635;</div>
<h1 style="font-size:64px;margin:24px 0 8px">StepAround</h1>
<p style="font-size:28px;margin:0;color:#d9dcea">Step-free detours when a campus elevator is out</p>
<p style="font-size:26px;margin:28px 0 0;padding:10px 22px;border:3px solid #ffcf3a;border-radius:999px;display:inline-block">College/University division &middot; Cosmo Hacks 2026</p>
<p style="font-size:18px;margin:22px 0 0;color:#aab">Demo uses a fictional example campus</p></div></body></html>"""

CAPTION_JS = """
(() => {
  if (window.__cap) return;
  const box = document.createElement('div');
  box.id = '__cap';
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);max-width:88%;background:rgba(21,25,43,.92);color:#fff;font:600 20px/1.35 system-ui,Segoe UI,sans-serif;padding:10px 18px;border-radius:10px;z-index:99999;text-align:center;pointer-events:none';
  const add = () => document.body && document.body.appendChild(box);
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
  window.__cap = (t) => { box.textContent = t; box.style.display = t ? 'block' : 'none'; };
})();
"""


def synth(lines, folder):
    folder.mkdir(parents=True, exist_ok=True)
    jobs = [{"text": t, "path": str(folder / f"{i:02d}.wav")} for i, t in enumerate(lines)]
    spec = folder / "lines.json"
    spec.write_text(json.dumps(jobs), encoding="utf8")
    ps = (
        "Add-Type -AssemblyName System.Speech;"
        "$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;"
        "$v=$s.GetInstalledVoices()|?{$_.VoiceInfo.Culture.Name -eq 'en-US'}|select -First 1;"
        "if(-not $v){throw 'no en-US voice'};$s.SelectVoice($v.VoiceInfo.Name);$s.Rate=0;"
        f"$fmt=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo({RATE},16,1);"
        f"foreach($j in (Get-Content -Raw -Encoding UTF8 '{spec}'|ConvertFrom-Json))"
        "{$s.SetOutputToWaveFile($j.path,$fmt);$s.Speak($j.text)};$s.SetOutputToNull()"
    )
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)
    out = []
    for j in jobs:
        with wave.open(j["path"]) as w:
            out.append(w.getnframes() / w.getframerate())
    return out


def act(page, name, mobile_cb):
    sel = page.select_option
    if name == "title":
        page.set_content(TITLE_HTML)
    elif name == "intro":
        page.goto(BASE + "#from=MH:3&to=SC:4&out=&period=10&speed=1&wait=45")
    elif name == "trip":
        page.focus("#from-b"); time.sleep(0.6)
        page.focus("#from-f"); time.sleep(0.6)
        page.focus("#to-b"); time.sleep(0.6)
        page.focus("#to-f"); time.sleep(0.6)
        page.focus("#period")
    elif name == "allrun":
        page.locator("#result").scroll_into_view_if_needed()
        page.focus("#result")
    elif name == "scmain":
        page.focus("#scenario"); time.sleep(0.8)
        sel("#scenario", "sc-main")
    elif name == "map":
        page.locator(".section-map").scroll_into_view_if_needed()
    elif name == "blocked":
        page.evaluate("window.scrollTo(0,0)")
        page.locator("#outages input[value='SC-E2']").focus(); time.sleep(0.8)
        page.keyboard.press("Space")
        time.sleep(1.5)
        page.locator("#alert").scroll_into_view_if_needed()
    elif name == "note":
        page.locator("#note-text").scroll_into_view_if_needed()
        page.click("#copy-note")
    elif name == "pace":
        page.goto(BASE + "#from=MH:4&to=AR:3&out=LB-E1&period=10&speed=1&wait=45")
        page.click(".assume summary"); time.sleep(0.6)
        page.fill("#speed", "0.4"); page.dispatch_event("#speed", "change"); time.sleep(1.2)
        page.fill("#wait", "120"); page.dispatch_event("#wait", "change")
    elif name == "keyboard":
        page.goto(BASE + "#from=MH:3&to=SC:4&out=SC-E1&period=10&speed=1&wait=45")
        page.locator("#outages input[value='SC-E2']").focus(); time.sleep(0.6)
        page.keyboard.press("Space"); time.sleep(1.6)
        page.keyboard.press("Space"); time.sleep(1.2)
        page.keyboard.press("Alt+s"); time.sleep(1.6)
        page.keyboard.press("Alt+s"); time.sleep(1.0)
        page.keyboard.press("Alt+r")
    elif name == "mobile":
        mobile_cb(True)
        page.goto(BASE + "#from=MH:3&to=SC:4&out=SC-E1,SC-E2&period=10&speed=1&wait=45")
        time.sleep(1.5)
        page.mouse.wheel(0, 700)
    elif name == "how":
        mobile_cb(False)
        page.goto(BASE + "#from=MH:3&to=SC:4&out=SC-E1&period=10&speed=1&wait=45")
        page.locator(".section-map").scroll_into_view_if_needed()
    elif name == "close":
        page.evaluate("window.scrollTo(0,0)")


def launch(p, **kw):
    for extra in ({}, {"channel": "msedge"}, {"channel": "chrome"}):
        try:
            return p.chromium.launch(**kw, **extra)
        except Exception:
            continue
    raise RuntimeError("No Chromium-based browser available")


def build_narration(paths, starts, total, dest):
    frames = bytearray(int(total * RATE) * 2)
    for path, start in zip(paths, starts):
        with wave.open(str(path)) as w:
            data = w.readframes(w.getnframes())
        off = int(start * RATE) * 2
        frames[off:off + len(data)] = data[: max(0, len(frames) - off)]
    with wave.open(str(dest), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(bytes(frames))


MUX_JS = """async ([videoUrl, audioUrl]) => {
  const v = document.createElement('video');
  v.src = videoUrl; v.muted = true; v.playsInline = true;
  document.body.appendChild(v);
  await new Promise(r => v.addEventListener('loadedmetadata', r, { once: true }));
  const ctx = new AudioContext();
  const dest = ctx.createMediaStreamDestination();
  let a = null;
  if (audioUrl) {
    const buf = await (await fetch(audioUrl)).arrayBuffer();
    const audio = await ctx.decodeAudioData(buf);
    a = ctx.createBufferSource(); a.buffer = audio; a.connect(dest);
  }
  const stream = new MediaStream([...v.captureStream().getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 2500000 });
  const chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const done = new Promise(r => rec.onstop = r);
  rec.start(1000);
  await ctx.resume();
  if (a) a.start();
  await v.play();
  await new Promise(r => v.addEventListener('ended', r, { once: true }));
  rec.stop(); await done;
  const blob = new Blob(chunks, { type: 'video/webm' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}"""


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    lines = [s[0] for s in SEGMENTS]
    voice = [] if SILENT else synth(lines, OUT / "voice")
    raw_dir = OUT / "raw"
    with sync_playwright() as p:
        browser = launch(p)
        ctx = browser.new_context(viewport={"width": 1280, "height": 720}, record_video_dir=str(raw_dir), record_video_size={"width": 1280, "height": 720})
        ctx.add_init_script(CAPTION_JS)
        page = ctx.new_page()
        t0 = time.monotonic()

        def mobile(on):
            page.set_viewport_size({"width": 390, "height": 720} if on else {"width": 1280, "height": 720})

        starts = []
        for i, (text, min_s, name) in enumerate(SEGMENTS):
            seg_start = time.monotonic()
            starts.append(seg_start - t0 + 0.15)
            act(page, name, mobile)
            page.evaluate(CAPTION_JS)
            page.evaluate("t => window.__cap(t)", text)
            length = max(min_s, (voice[i] + 0.7) if voice else min_s + 2)
            remaining = length - (time.monotonic() - seg_start)
            if remaining > 0:
                time.sleep(remaining)
        total = time.monotonic() - t0 + 0.5
        time.sleep(0.5)
        video_path = page.video.path()
        ctx.close()
        silent = OUT / "demo-silent.webm"
        Path(video_path).replace(silent)

        narration = None
        if voice:
            narration = OUT / "narration.wav"
            build_narration([OUT / "voice" / f"{i:02d}.wav" for i in range(len(lines))], starts, total, narration)

        # Mux in a browser page served from OUT via a tiny local route.
        mux = launch(p, args=["--autoplay-policy=no-user-gesture-required"])
        mpage = mux.new_page()
        files = {"/v.webm": (silent, "video/webm")}
        if narration:
            files["/a.wav"] = (narration, "audio/wav")
        mpage.route("http://mux.local/**", lambda r: r.fulfill(
            status=200, path=str(files[r.request.url[len("http://mux.local"):]][0]), headers={"content-type": files[r.request.url[len("http://mux.local"):]][1]})
            if r.request.url[len("http://mux.local"):] in files else r.fulfill(status=200, body="<html><body></body></html>", content_type="text/html"))
        mpage.goto("http://mux.local/")
        b64 = mpage.evaluate(MUX_JS, ["http://mux.local/v.webm", "http://mux.local/a.wav" if narration else None])
        (OUT / "demo.webm").write_bytes(base64.b64decode(b64))
        mux.close()
        browser.close()
    print(json.dumps({"seconds": round(total, 1), "segments": len(SEGMENTS), "out": str(OUT / "demo.webm")}))


if __name__ == "__main__":
    main()
