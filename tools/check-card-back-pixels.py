"""Check rendered incoming card backs at desktop and phone sizes.

Serve the repository over HTTP first. Run with Playwright for Python and its
Chromium installed, or set CHROME_PATH to an existing Chromium executable.
"""
import os
import sys
from playwright.sync_api import sync_playwright

# This readback is injected only into the test browser. The first pass is the
# production frame, the second removes all glass, and the third tags the card
# to identify its visible pixels with the normal opaque-scene depth test.
PROBE = r"""
  const qaMat=new T.MeshBasicMaterial({color:0xff00ff}),qaEye=new T.Vector3(),qaAxis=new T.Vector3();
  const ctxGL=gl.getContext();
  const qaRead=()=>{const w=ctxGL.drawingBufferWidth,h=ctxGL.drawingBufferHeight,a=new Uint8Array(w*h*4);ctxGL.readPixels(0,0,w,h,ctxGL.RGBA,ctxGL.UNSIGNED_BYTE,a);return a;};
  window.qaCardCount=works.length;
  window.qaBackReady=(idx,off,back=true)=>{
    const s=first+(idx+off)*beat;
    if(s<1)return null;
    frame(s);
    const work=works[idx],mesh=work.mesh;if(!mesh.visible)return null;
    const facing=qaAxis.setFromMatrixColumn(mesh.matrixWorld,2).normalize().dot(qaEye.copy(camera.position).sub(mesh.position).normalize());
    if(back ? facing>0 : facing<=0)return null;
    const actual=qaRead();
    const renderBase=()=>composer.render(scene,camera,[],0,true,bg);
    renderBase();const base=qaRead();
    const mats=mesh.children.map(m=>m.material);mesh.children.forEach(m=>m.material=qaMat);
    renderBase();const tag=qaRead();mesh.children.forEach((m,j)=>m.material=mats[j]);
    const w=ctxGL.drawingBufferWidth,h=ctxGL.drawingBufferHeight,tagged=i=>tag[i]>248&&tag[i+1]<5&&tag[i+2]>248;
    let pixels=0,bad=0;
    for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
      const i=4*(y*w+x);if(!tagged(i)||!tagged(i-4*w)||!tagged(i+4*w)||!tagged(i-4)||!tagged(i+4))continue;
      pixels++;
      if(Math.max(Math.abs(actual[i]-base[i]),Math.abs(actual[i+1]-base[i+1]),Math.abs(actual[i+2]-base[i+2]))>6)bad++;
    }
    return pixels>20?[idx+1,off,Math.round(s),pixels,bad]:null;
  };
"""
OFFSETS = [-1.85, -1.55, -1.25, -1.10, -.94, -.82, -.70, -.58, -.499, -.47]


def check(browser, url, width, height):
    page = browser.new_page(viewport={"width": width, "height": height},
                            has_touch=width < 700, device_scale_factor=1)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    def instrument(route):
        response = route.fetch()
        source = response.text()
        marker = "  return dispose;"
        assert source.count(marker) == 1, "Gallery fixture needs updating"
        route.fulfill(response=response, body=source.replace(marker, PROBE + marker))

    page.route("**/orbit-gallery.js*", instrument)
    page.goto(url)
    page.wait_for_function("!!window.qaBackReady")
    rows, fronts = [], []
    count = page.evaluate('qaCardCount')
    for index in range(count):
        for offset in OFFSETS:
            row = page.evaluate("args => qaBackReady(...args)", [index, offset])
            if row:
                rows.append(row)
        fronts.append(page.evaluate('i => qaBackReady(i, -.33, false)', index))
    page.close()
    assert not errors, errors
    assert {r[0] for r in rows} == set(range(1, count + 1)), "Missing visible card backs"
    failures = [r for r in rows if r[-1] > 0]
    assert not failures, f"Glass inside card back at {width}x{height}: {failures}"
    assert any(r and r[-1] > 20 for r in fronts), "Expected foreground glass over the artwork as the card turns"
    print(f"{width}x{height}: {len(rows)} visible card backs checked")


if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/"
    with sync_playwright() as playwright:
        args = ["--use-angle=metal", "--ignore-gpu-blocklist"] if sys.platform == "darwin" else []
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROME_PATH"), args=args)
        for viewport in [(1100, 730), (390, 844)]:
            check(browser, url, *viewport)
        browser.close()
