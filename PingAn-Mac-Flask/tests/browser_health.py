"""Optional end-to-end test. Run separately with Playwright and Chromium installed."""
import os
from pathlib import Path
import sys
import tempfile
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "vendor")]
from app import create_app
from werkzeug.serving import make_server, WSGIRequestHandler


class Quiet(WSGIRequestHandler):
    def log_request(self, *args):
        pass


# The photo supplied with the demo is animated ONLY inside this test browser.
# 1.2 Hz is a synthetic input frequency. This test cannot establish clinical accuracy.
MOCK = """
async () => {
  const image = new Image();
  image.src = '/api/elder/sample';
  await image.decode();
  window.mode = 'deny';
  navigator.mediaDevices.getUserMedia = async () => {
    if (mode === 'deny') throw new DOMException('Denied','NotAllowedError');
    const c = document.createElement('canvas');
    c.width = c.height = 224;
    const ctx = c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,85,170,480,480,0,0,224,224);
    const raw = ctx.getImageData(0,0,224,224), out = ctx.createImageData(224,224);
    const tr = window.track = c.captureStream(25).getVideoTracks()[0];
    const tick = setInterval(()=>{
      if (tr.readyState === 'ended') { clearInterval(tick); return; }
      if (mode === 'blank') { ctx.clearRect(0,0,224,224); return; }
      if (mode === 'two') {
        ctx.clearRect(0,0,224,224);
        for (const x of [0,112]) ctx.drawImage(image,85,170,480,480,x,55,112,112);
        return;
      }
      const v = mode==='still' ? 0 : 4*Math.sin(performance.now()*.002*Math.PI*1.2);
      out.data.set(raw.data);
      for (let i=1; i<out.data.length; i+=4) out.data[i]+=v;
      ctx.putImageData(out,0,0);
    },40);
    return new MediaStream([tr]);
  };
}
"""


def check(browser, url):
    page = browser.new_page(viewport={"width": 410, "height": 800})
    page.set_default_timeout(6000)
    errors, writes = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    assert page.request.post(url + "/api/demo/trial", data={"day": 7}).ok
    page.goto(url + "/elder")
    page.on("request", lambda r: writes.append(r.url) if r.method != "GET" else None)

    def act(key):
        page.locator(f'[data-act="{key}"]').click()

    def stopped():
        assert page.evaluate("track.readyState") == "ended"

    act("go:E09")
    act("health-example")
    page.locator(".hc-box").wait_for()
    assert not page.locator("#hc-bpm").count()
    page.evaluate(MOCK)
    act("health-start")
    page.locator("[role=alert]").wait_for()
    assert "相机权限" in page.locator("#hc").inner_text()
    for mode, message in [("blank", "正对镜头"), ("two", "只让一人")]:
        page.evaluate(f"mode='{mode}'")
        act("health-start")
        page.wait_for_function("msg=>document.querySelector('#hc-status')?.innerText.includes(msg)", arg=message)
        act("health-cancel")
        stopped()

    page.evaluate("mode='pulse'")
    act("health-start")
    page.locator("#hc-bpm").wait_for(timeout=31000)
    assert abs(int(page.locator("#hc-bpm").inner_text()) - 72) <= 2
    stopped()
    page.get_by_role("button", name="完成并清除结果").click()
    assert not page.locator("#hc-bpm").count()
    act("go:E09")
    page.evaluate("mode='still'")
    act("health-start")
    page.locator("[role=alert]").wait_for(timeout=31000)
    assert "未能提取" in page.locator("#hc").inner_text()
    stopped()
    assert not writes and not errors, (writes, errors)
    print("PASS: sample, denied permission, no face, multiple faces, 72 bpm, still frame, privacy")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
        with make_server("127.0.0.1", 0, create_app(folder), threaded=True, request_handler=Quiet) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                with pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH")) as browser:
                    check(browser, f"http://127.0.0.1:{server.server_port}")
            finally:
                server.shutdown()
