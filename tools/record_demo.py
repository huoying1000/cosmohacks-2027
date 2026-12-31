"""Capture a timed walkthrough from isolated, offline Playwright screen frames.

Run python -B tools/record_demo.py from project. Requires Windows en-US speech,
Playwright, Chromium or Edge, and FFmpeg with libx264. Media stays outside project.
"""
import json
import os
import shutil
import subprocess
import sys
import wave
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
from e2e import launch, local_page, SMALL

BASE = "http://127.0.0.1:8765/"
OUT = ROOT.parent / "submission" / "video"
BUILD = OUT / "capture-v2"
RATE = 22050
FPS = 25
SIZE = {"width":1920, "height":1080}

SEGMENTS = [
    ("title", "StepAround is competing in the College/University division at Cosmo Hacks 2026."),
    ("question", "An elevator just broke. Can I still get to class, and which repair would help most?"),
    ("trip", "On this fictional campus, I have ten minutes to get from Maple Hall to the fourth floor of Science."),
    ("compare", "The main elevator is out. My usual four minute, ten second trip now takes six minutes and forty seconds."),
    ("map", "The blue line follows two bridges to the east wing. We exclude stairs and closed elevators before running Dijkstra’s algorithm."),
    ("blocked", "Now I close the second Science elevator with the space bar. The fourth floor is cut off."),
    ("closest", "I can still reach floor three. Reopening either elevator would restore access to my destination."),
    ("note", "I can edit a message requesting remote access or a room change. Nothing is sent automatically."),
    ("day", "But what about the whole morning? Day Schedule checks all four transfers against their own passing periods."),
    ("repair", "Both closures block three trips. Fixing the main elevator gets all three back on time. The other saves only one deadline."),
    ("single", "With just the main elevator down, two transfers run late. Restoring it saves seven and a half minutes across the day."),
    ("inspect", "I can inspect a late transfer on the same map, this time with just five minutes between classes."),
    ("audit", "Campus Audit starts fresh. It tests each elevator failure against all three hundred and six ordered floor pairs."),
    ("rank", "Losing the Maple Hall elevator disconnects sixty six pairs. Losing the Science main elevator makes thirty six newly late."),
    ("simulate", "Facilities can copy a ranked brief, or reproduce the impact of a single failure on the map."),
    ("json", "Campus Data exports an editable template. Buildings, floors, lifts and paths are plain JSON."),
    ("invalid", "This path points to a missing floor. Validation flags the exact link and keeps the current campus intact."),
    ("import", "Here is a valid two building example, loaded locally without any drawing coordinates."),
    ("custom", "The section draws itself. A ramp completes this route, and the audit now covers twelve pairs."),
    ("keyboard", "Keyboard shortcuts switch tools, swap endpoints and focus the route. The controls also fit a narrow phone."),
    ("mobile", "At three hundred and seventy five pixels, the written directions and the same warnings remain available."),
    ("end", "These are synthetic examples, with no live feeds or student interviews. Check local conditions before relying on any route.")
]

def synth(lines, folder):
    folder.mkdir(parents=True, exist_ok=True)
    jobs = [{"text": t, "path": str(folder / f"{i:02d}.wav")} for i, t in enumerate(lines)]
    spec = folder / "lines.json"
    spec.write_text(json.dumps(jobs), encoding="utf8")
    ps = (
        "Add-Type -AssemblyName System.Speech;"
        "$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;"
        "$v=$s.GetInstalledVoices()|?{$_.VoiceInfo.Culture.Name -eq 'en-US'}|select -First 1;"
        "if(-not $v){throw 'no en-US voice'};$s.SelectVoice($v.VoiceInfo.Name);$s.Rate=1;"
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


def build_narration(paths, starts, total, dest):
    frames = bytearray(int(total * RATE) * 2)
    for path, start in zip(paths, starts):
        with wave.open(str(path)) as w:
            data = w.readframes(w.getnframes())
        off = int(start * RATE) * 2
        assert off + len(data) <= len(frames)
        frames[off:off + len(data)] = data
    with wave.open(str(dest), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(bytes(frames))



STAGE = """<!doctype html><meta charset="utf-8">
<style>
*{box-sizing:border-box}
body{margin:0;background:#15192b;color:white;font-family:Segoe UI,Arial,sans-serif}
main{height:920px;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative}
iframe{border:0;background:#fff;position:absolute;top:0;left:0;transform-origin:top left;
width:1500px;height:719px;transform:scale(1.28)}
.mobile iframe{left:242px;top:20px;width:375px;height:785px;transform:scale(1.12);
outline:5px solid #ffcf3a;border-radius:18px}
#keys{display:none;position:absolute;left:820px;line-height:1.8;font-size:41px}
.mobile #keys{display:block}
b{color:#ffcf3a}
#card{background:#15192b;position:absolute;inset:0;padding:130px 175px;
font-size:48px;line-height:1.45;background-image:radial-gradient(#2b314a 2px,transparent 2px);background-size:32px 32px}
h1{font-size:148px;letter-spacing:-6px;margin:30px 0 8px;line-height:1.25}
h2{font-size:70px;line-height:1.2;max-width:1450px}
small{font-size:29px;letter-spacing:5px;text-transform:uppercase;font-weight:700;color:#ffcf3a}
footer{height:160px;padding:0 82px;display:flex;align-items:center;gap:40px;
background:#0b1020;border-top:7px solid #ffcf3a}
#count{font-size:29px;flex:none;font-weight:700;color:#ffcf3a}
#caption{font-weight:600;font-size:38px;line-height:1.35}
</style>
<main><iframe title="StepAround"></iframe>
<div id="keys"><small>375 px viewport</small><h2>Keyboard access</h2>
<b>Alt + 1–4</b> &nbsp; Switch tools<br><b>Alt + S</b> &nbsp; Swap endpoints<br>
<b>Alt + R</b> &nbsp; Focus route<br><b>Space</b> &nbsp; Toggle outage</div>
<div id="card"><small>Cosmo Hacks 2026 &nbsp; / &nbsp; College/University division</small>
<h1><b>↻</b> StepAround</h1>Step-free campus detours when elevators go out
<p><b>01</b> Trip &nbsp; → &nbsp; <b>02</b> Day &nbsp; → &nbsp; <b>03</b> Campus &nbsp; → &nbsp; <b>04</b> Data</p></div></main>
<footer><div id="count"></div><div id="caption"></div></footer>"""


def capture(page, lengths):
    page.set_content(STAGE)
    f = page.frames[1]
    f.goto(BASE)
    f.wait_for_selector("#status .badge")
    page.set_default_timeout(5000)
    key = page.keyboard.press
    click = lambda sel: f.locator(sel).click()
    def top():
        f.evaluate("window.scrollTo(0,0)")
    def view(sel, offset=25):
        f.evaluate("([sel,n])=>scrollTo(0,scrollY+document.querySelector(sel).getBoundingClientRect().top-n)",[sel,offset])
    def focus(sel):
        f.locator(sel).focus()
    def select_sample():
        f.set_input_files("#file", {"name":"north-south.json","mimeType":"application/json",
                                    "buffer":json.dumps(SMALL,indent=2).encode()})
        f.wait_for_function("document.querySelector('#editor').value.includes('North & South')")
    timeline, starts = [], []
    clock = 0
    for i,(name,text) in enumerate(SEGMENTS):
        page.locator("#count").evaluate("(el,v)=>el.textContent=v",f"{i+1:02d} / {len(SEGMENTS)}")
        page.locator("#caption").evaluate("(el,v)=>el.textContent=v",text)
        assert page.locator("#caption").bounding_box()["height"] <= 143
        length = round((lengths[i]+0.52)*FPS)
        starts.append(clock/FPS+0.16)
        def snap(fraction=0):
            path = BUILD / f"frame-{len(timeline):03d}.png"
            page.screenshot(path=path,animations="disabled")
            timeline.append((clock+round(fraction*length),path.name))
        def glide(sel,offset=25):
            initial = f.evaluate("scrollY")
            view(sel,offset)
            final = f.evaluate("scrollY")
            for tick in range(14):
                t = tick/14
                f.evaluate("y=>scrollTo(0,y)",initial+(final-initial)*t*t*(3-2*t))
                snap(tick/length)
            view(sel,offset)
        if name == "question":
            page.locator("#card").evaluate("""el=>el.innerHTML='<small>Between classes · Example Campus</small><h2>10 minutes to class.<br>One elevator just went out.</h2><b>Can I make it?</b><br>Which repair gets my day back on track?'""")
        elif name == "trip":
            page.locator("#card").evaluate("el=>el.hidden=true")
            focus("#to-f")
        elif name == "compare":
            focus('#outages input[value="SC-E1"]')
            glide("#result",100)
        elif name == "map":
            glide("#compare",14)
        elif name == "blocked":
            focus('#outages input[value="SC-E2"]')
            view("#result",55)
            snap()
            key("Space")
            assert "No step-free" in f.text_content("#status")
            snap(.24)
            clock += length
            continue
        elif name == "closest":
            glide("#alert",14)
        elif name == "note":
            glide("#next")
            focus("#note-text")
        elif name == "day":
            key("Alt+2")
            top()
        elif name == "repair":
            glide("#day-summary",65)
            assert "3 more on time" in f.text_content("#repair")
        elif name == "single":
            f.select_option("#scenario","sc-main")
            view("#day-summary",50)
            assert "7 min 30 s" in f.text_content("#repair")
        elif name == "inspect":
            focus("[data-inspect='0']")
            snap()
            key("Enter")
            view("#result",75)
            assert "tight" in f.text_content("#status")
            snap(.28)
            clock += length
            continue
        elif name == "audit":
            key("Alt+3")
            top()
        elif name == "rank":
            glide("#risk",10)
            assert "36 newly late" in f.text_content("#risk")
        elif name == "simulate":
            focus('[data-copy="brief"]')
            view("#risk",130)
            snap()
            click('[data-simulate="0"]')
            view("#result",80)
            snap(.48)
            clock += length
            continue
        elif name == "json":
            key("Alt+4")
            top()
            with page.expect_download():
                click("#download")
            focus("#download")
        elif name == "invalid":
            bad = dict(SMALL, links=[dict(SMALL["links"][0],a="N:9")])
            f.fill("#editor",json.dumps(bad,indent=2))
            click("#apply")
            assert "N:9" in f.text_content("#issues")
            f.locator("#editor").evaluate("e=>e.scrollTop=e.scrollHeight")
            view("#editor",80)
        elif name == "import":
            select_sample()
            view("#pick",60)
            snap()
            click("#apply")
            top()
            snap(.42)
            clock += length
            continue
        elif name == "custom":
            key("Alt+1")
            view("#result",20)
            snap()
            key("Alt+3")
            top()
            assert "12" in f.text_content("#audit-summary")
            snap(.6)
            clock += length
            continue
        elif name == "keyboard":
            key("Alt+4")
            click("#reset")
            key("Alt+1")
            top()
            snap()
            key("Alt+s")
            snap(.33)
            key("Alt+r")
            view("#result",30)
            snap(.65)
            clock += length
            continue
        elif name == "mobile":
            page.locator("main").evaluate("e=>e.className='mobile'")
            key("Alt+s")
            click("#settings")
            f.select_option("#scenario","sc-both")
            click("#settings")
            assert f.evaluate("innerWidth===375 && document.documentElement.scrollWidth<=375")
            top()
            snap()
            view("#result",15)
            snap(.36)
            view("#steps-lead",25)
            snap(.7)
            clock += length
            continue
        elif name == "end":
            page.locator("#card").evaluate("""el=>{el.hidden=false;el.innerHTML='<small>StepAround · Cosmo Hacks 2026</small><h2>Plan the detour.<br>Prioritize the repair.</h2><b>Synthetic data · No live status</b><br>Verify access with campus staff.<p style="font-size:27px">AI-assisted development · Windows synthesized narration</p>'}""")
        # The final held frame follows any captured scroll frames.
        snap(14/length if timeline and timeline[-1][0]>=clock else 0)
        clock += length
    return timeline,starts,clock


def main():
    ffmpeg = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("Set FFMPEG to a local FFmpeg executable")
    voice = BUILD/"voice"
    lines = [text.replace("College/University","College slash University") for _,text in SEGMENTS]
    durations = synth(lines,voice)
    errors = []
    with sync_playwright() as p:
        browser = launch(p)
        page = local_page(browser,errors,base=BASE,viewport=SIZE)
        timeline,starts,total = capture(page,durations)
        browser.close()
    assert not errors,errors
    assert 130 <= total/FPS <= 170, total/FPS
    narration = BUILD/"narration.wav"
    build_narration([voice/f"{i:02d}.wav" for i in range(len(lines))],starts,total/FPS,narration)
    manifest = BUILD/"frames.ffconcat"
    with manifest.open("w",encoding="ascii") as out:
        out.write("ffconcat version 1.0\n")
        for (start,path),(stop,_) in zip(timeline,timeline[1:]+[(total,None)]):
            assert stop > start
            out.write(f"file '{path}'\nduration {(stop-start)/FPS:.3f}\n")
        out.write(f"file '{timeline[-1][1]}'\n")
    print("Captured",len(timeline),"screens.",total/FPS,"seconds.",flush=True)
    subprocess.run([ffmpeg,"-y","-loglevel","error","-f","concat","-safe","0","-i",str(manifest),
                    "-i",str(narration),"-vf","fps=25,format=yuv420p","-c:v","libx264",
                    "-threads","6","-preset","veryfast","-crf","15","-c:a","aac","-b:a","128k",
                    "-ar","48000","-t",str(total/FPS),"-movflags","+faststart",
                    str(OUT/"StepAround-demo.mp4")], check=True)


if __name__ == "__main__":
    main()
