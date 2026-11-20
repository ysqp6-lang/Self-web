"""Regression for a one-pixel wheel snap at the incoming Fuji card.

Serve the site over HTTP and pass its URL. Use CHROME_PATH for a local Chromium.
The test reads projected positions after real draws and drives the normal page.
"""
import math
import os
import sys
from playwright.sync_api import sync_playwright


PROBE = """
  const project = m => {
    const v = new T.Vector3().setFromMatrixPosition(m).project(camera);
    return [(1+v.x)*vw/2,(1-v.y)*vh/2];
  };
  const draws=[];
  const render=composer.render.bind(composer);
  composer.render=(...args)=>{
    render(...args);
    draws.push({
      ms:performance.now(), orbitTime, scroll:y, flying:activeSwipes.size,
      pane:project(glassOrbits.find(p=>p.pane.type==='hybrid').mesh.matrixWorld),
      chip:project(parts[4].matrix), card:project(works[3].mesh.matrixWorld),
      k:project(liveLetters[0].matrixWorld)
    });
    if(draws.length>150)draws.shift();
  };
  window.motionCheck={draws, beforeFracture:Math.round(arrival*.36)};
"""


def check(browser, url):
    page = browser.new_page(viewport={"width": 900, "height": 900})
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    def instrument(route):
        response = route.fetch()
        source = response.text()
        marker = "  return dispose;"
        assert source.count(marker) == 1
        route.fulfill(response=response, body=source.replace(marker, PROBE + marker))

    page.route("**/orbit-gallery.js*", instrument)
    page.goto(url.rstrip("/") + "/?approach=-.362#fuji")
    page.wait_for_function("window.motionCheck?.draws.at(-1)?.orbitTime > 0")
    page.mouse.move(10, 125)
    page.evaluate("motionCheck.draws.splice(0)")
    page.mouse.wheel(0, 1)
    page.wait_for_function("motionCheck.draws.length>=4 && Math.abs(motionCheck.draws.at(-1).scroll-scrollY)<.15")
    frames = page.evaluate("motionCheck.draws.slice()")
    peak = max(math.dist(a["pane"], b["pane"]) for a, b in zip(frames, frames[1:]))
    assert peak < 15, f"Glass jumped {peak:.1f}px on a 1px wheel input"

    page.evaluate("motionCheck.draws.splice(0)")
    page.wait_for_function("motionCheck.draws.length>1 && motionCheck.draws.at(-1).orbitTime-motionCheck.draws[0].orbitTime > 1")
    first, last = page.evaluate("[motionCheck.draws[0],motionCheck.draws.at(-1)]")
    assert first["scroll"] == last["scroll"]
    for model in ("pane", "chip"):
        assert math.dist(first[model], last[model]) > 2, f"{model} did not orbit at rest"
    for model in ("card", "k"):
        assert math.dist(first[model], last[model]) < .02, f"{model} drifted with the glass"
    assert "卡片会拍开玻璃" not in page.locator("body").inner_text()
    page.evaluate("scrollTo({top:motionCheck.beforeFracture,behavior:'instant'})")
    page.wait_for_function("motionCheck.draws.at(-1).scroll===motionCheck.beforeFracture && !motionCheck.draws.at(-1).flying")
    before = page.evaluate("motionCheck.draws.at(-1)")
    page.wait_for_timeout(400)
    after = page.evaluate("motionCheck.draws.at(-1)")
    assert before == after, "Gallery kept animating before letters finished breaking"
    assert not errors, errors
    page.close()
    print(f"1px wheel step {peak:.2f}px. Released glass orbits independently. Pre-fracture scene sleeps.")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROME_PATH"),
            args=["--use-angle=metal","--ignore-gpu-blocklist"] if sys.platform=="darwin" else [])
        check(browser, sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:4173")
        browser.close()
