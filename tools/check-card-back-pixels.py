"""Check rendered incoming card backs at desktop and phone sizes.

Serve the repository over HTTP first. Run with Playwright for Python and its
Chromium installed, or set CHROME_PATH to an existing Chromium executable.
"""
import os
import sys
from playwright.sync_api import sync_playwright

# This readback is injected only into the test browser. The first pass is the
# production frame. A controlled pass retains only solids entirely behind the
# card in world depth, so a sheet in front can legitimately refract the card.
PROBE = r"""
  const qaMat=new T.MeshBasicMaterial({color:0xff00ff}),qaEye=new T.Vector3(),qaAxis=new T.Vector3();
  const ctxGL=gl.getContext();
  const qaRead=()=>{const w=ctxGL.drawingBufferWidth,h=ctxGL.drawingBufferHeight,a=new Uint8Array(w*h*4);ctxGL.readPixels(0,0,w,h,ctxGL.RGBA,ctxGL.UNSIGNED_BYTE,a);return a;};
  const bounds=new T.Box3(),cardBounds=new T.Box3(),matrix=new T.Matrix4();
  window.qaCardCount=works.length;
  window.qaBackReady=(idx,off,back=true)=>{
    const s=first+(idx+off)*beat;
    if(s<1)return null;
    frame(s);
    const work=works[idx],mesh=work.mesh;if(!mesh.visible)return null;
    const facing=qaAxis.setFromMatrixColumn(mesh.matrixWorld,2).normalize().dot(qaEye.copy(camera.position).sub(mesh.position).normalize());
    if(back ? facing>0 : facing<=0)return null;
    const full=qaRead();
    const stock=mesh.userData.stockGeometry;
    if(!stock.boundingBox)stock.computeBoundingBox();
    cardBounds.copy(stock.boundingBox).applyMatrix4(mesh.matrixWorld);
    const isBehind=object=>{
      object.updateWorldMatrix(true,true);
      bounds.setFromObject(object,true);
      return bounds.max.z<cardBounds.min.z-.005;
    };
    const layers=glassOrbits.map(p=>p.mesh).filter(isBehind);
    const weights=shards.material.uniforms.uPieceGlass.value,original=weights.slice();
    for(const part of parts){
      matrix.multiplyMatrices(shards.matrixWorld,part.matrix);
      if(bounds.copy(part.cutBounds).applyMatrix4(matrix).max.z>=cardBounds.min.z-.005)weights[part.id]=-1;
    }
    composer.render(scene,camera,[...layers,shards],0,true,bg);
    const behind=qaRead();weights.set(original);
    const renderBase=()=>composer.render(scene,camera,[],0,true,bg);
    renderBase();const base=qaRead();
    const mats=mesh.children.map(m=>m.material);mesh.children.forEach(m=>m.material=qaMat);
    renderBase();const tag=qaRead();mesh.children.forEach((m,j)=>m.material=mats[j]);
    const w=ctxGL.drawingBufferWidth,h=ctxGL.drawingBufferHeight,tagged=i=>tag[i]>248&&tag[i+1]<5&&tag[i+2]>248;
    let pixels=0,bad=0,foreground=0;
    for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
      const i=4*(y*w+x);if(!tagged(i)||!tagged(i-4*w)||!tagged(i+4*w)||!tagged(i-4)||!tagged(i+4))continue;
      pixels++;
      if(Math.max(Math.abs(behind[i]-base[i]),Math.abs(behind[i+1]-base[i+1]),Math.abs(behind[i+2]-base[i+2]))>6)bad++;
      if(Math.max(Math.abs(full[i]-base[i]),Math.abs(full[i+1]-base[i+1]),Math.abs(full[i+2]-base[i+2]))>6)foreground++;
    }
    return pixels>20?[idx+1,off,Math.round(s),pixels,bad,foreground]:null;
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
    failures = [r for r in rows if r[4] > 0]
    assert not failures, f"Glass located behind the card changed its pixels at {width}x{height}: {failures}"
    assert any(r and r[-1] > 20 for r in rows + fronts), "Expected to see a foreground sheet refract a rotating card"
    print(f"{width}x{height}: {len(rows)} visible card backs checked")


if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/"
    with sync_playwright() as playwright:
        args = ["--use-angle=metal", "--ignore-gpu-blocklist"] if sys.platform == "darwin" else []
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROME_PATH"), args=args)
        for viewport in [(1100, 730), (390, 844)]:
            check(browser, url, *viewport)
        browser.close()
