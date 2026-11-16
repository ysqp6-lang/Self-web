/* ============================================================
   home.js —— 首页封面的涡流像素化（渐进增强）
   封面本身是普通的 <h1> + <img>，没有脚本也完整可见。
   脚本把「底色 + Kysoul 字 + 照片」按页面上的实际位置画进一张纹理，
   用 WebGL 画布盖住封面；指针移动时周围的像素格被推开、打碎，停下后复原并停帧。
   只在「有鼠标 + 未开启减少动态效果 + WebGL 可用」时启用。
   着色器思路与 js/showcase.js 的涡流一致，强度更高，并按封面宽高比修正了格子。
   ============================================================ */
(function () {
    "use strict";

    var stage = document.querySelector("[data-vortex]");
    var img = stage && stage.querySelector("img");
    var title = stage && stage.querySelector("h1");
    if (!img || !title || !window.WebGLRenderingContext) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    var ROWS = 22;            // 竖向格子数（横向按宽高比换算，保持方格）
    var STRENGTH = 1.5;       // 位移强度
    var RANGE = 0.55;         // 影响半径（以封面高度为 1）
    var MOSAIC = 26;          // 指针速度到「打碎成像素块」的换算
    var EASE_ACTIVE = 0.075, EASE_IDLE = 0.04, DPR_CAP = 2;

    var VS = "attribute vec2 a_pos; varying vec2 v_uv;" +
        "void main(){ v_uv = a_pos * .5 + .5; gl_Position = vec4(a_pos, 0., 1.); }";
    var FS = "precision mediump float; varying vec2 v_uv; uniform sampler2D u_tex;" +
        "uniform vec2 u_mouse; uniform vec2 u_prev; uniform vec2 u_grid; uniform float u_aspect;" +
        "void main(){" +
        "  vec2 cell = floor(v_uv * u_grid) / u_grid + .5 / u_grid;" +
        "  vec2 d = cell - u_mouse; d.x *= u_aspect;" +
        "  float s = 1. - smoothstep(0., " + RANGE.toFixed(2) + ", length(d));" +
        "  vec2 dir = u_mouse - u_prev;" +
        "  vec2 push = s * dir * " + STRENGTH.toFixed(2) + ";" +
        // 移动得越快，格子里的像素越向格心塌缩，画面被打成马赛克
        "  float m = s * clamp(length(dir * vec2(u_aspect, 1.)) * " + MOSAIC.toFixed(1) + ", 0., 1.);" +
        "  vec2 uv = mix(v_uv, cell, m) + push;" +
        "  gl_FragColor = texture2D(u_tex, clamp(uv, 0., 1.));" +
        "}";

    function compile(gl, type, src) {
        var sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
        return sh;
    }

    function init() {
        var canvas = document.createElement("canvas");
        canvas.setAttribute("aria-hidden", "true");
        var gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
        if (!gl) return;

        var prog = gl.createProgram();
        gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
        gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
        gl.useProgram(prog);

        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        var aPos = gl.getAttribLocation(prog, "a_pos");
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

        var u = {
            mouse: gl.getUniformLocation(prog, "u_mouse"),
            prev: gl.getUniformLocation(prog, "u_prev"),
            grid: gl.getUniformLocation(prog, "u_grid"),
            aspect: gl.getUniformLocation(prog, "u_aspect")
        };

        var source = document.createElement("canvas");   // 整个封面的合成图
        var layer = document.createElement("canvas");    // 照片先按 cover 裁切到单独一层
        // 照片另开一个不带 srcset 的 Image：这样 naturalWidth 就是真实像素，
        // 不同浏览器对「带 srcset 的 <img> 传给 drawImage 时源坐标用哪种尺寸」处理不一致。
        var photo = new Image();
        var mouse = { x: .5, y: .5 }, target = { x: .5, y: .5 }, prev = { x: .5, y: .5 };
        var ease = EASE_IDLE, raf = 0, ready = false, failed = false;

        function loadPhoto() {
            var src = img.currentSrc || img.src;
            if (!src || photo.src === src) return;
            photo.onload = paint;
            photo.src = src;
        }

        /** 把封面按页面上的实际布局画进纹理：底色 → 照片 → 反色的字 */
        function paint() {
            var box = stage.getBoundingClientRect();
            if (failed || !box.width || !box.height || !photo.complete || !photo.naturalWidth) return;
            // 画布只在页面顶部接管封面：滚动之后字和照片各走各的视差，交还给 DOM
            if (window.scrollY > 1) return;
            var dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
            var W = canvas.width = source.width = Math.round(box.width * dpr);
            var H = canvas.height = source.height = Math.round(box.height * dpr);
            var ctx = source.getContext("2d");

            ctx.globalCompositeOperation = "source-over";
            ctx.fillStyle = getComputedStyle(stage).backgroundColor;
            ctx.fillRect(0, 0, W, H);

            // 照片：与 <img> 的 object-fit: cover / object-position 完全一致的裁切
            var r = img.getBoundingClientRect();
            var dw = Math.round(r.width * dpr), dh = Math.round(r.height * dpr);
            var pos = getComputedStyle(img).objectPosition.split(" ");
            var scale = Math.max(dw / photo.naturalWidth, dh / photo.naturalHeight);
            var sw = dw / scale, sh = dh / scale;
            layer.width = dw; layer.height = dh;
            var lc = layer.getContext("2d");
            lc.drawImage(photo,
                (photo.naturalWidth - sw) * parseFloat(pos[0]) / 100,
                (photo.naturalHeight - sh) * parseFloat(pos[1]) / 100, sw, sh,
                0, 0, dw, dh);
            ctx.drawImage(layer, Math.round((r.left - box.left) * dpr), Math.round((r.top - box.top) * dpr));

            // 字：按 CSS 行内排版的规则算出基线位置，和 <h1> 对齐
            var cs = getComputedStyle(title);
            var t = title.getBoundingClientRect();
            ctx.font = cs.fontWeight + " " + parseFloat(cs.fontSize) * dpr + "px " + cs.fontFamily;
            ctx.textAlign = "left";
            ctx.textBaseline = "alphabetic";
            var metrics = ctx.measureText("Kysoul");
            var ascent = metrics.fontBoundingBoxAscent || parseFloat(cs.fontSize) * dpr * .8;
            var descent = metrics.fontBoundingBoxDescent || parseFloat(cs.fontSize) * dpr * .2;
            var lineH = parseFloat(cs.lineHeight) * dpr;
            var top = (t.top - box.top + parseFloat(cs.paddingTop)) * dpr;
            ctx.globalCompositeOperation = "difference";
            ctx.fillStyle = "#fff";
            // <h1> 里的 K 单独包了一层（js/orbit.js 要让它脱离出去）。
            // 按 DOM 里的每一段分别量位置、分别画，字距就和页面上完全一致。
            var baseline = top + (lineH - ascent - descent) / 2 + ascent;
            var range = document.createRange();
            Array.prototype.forEach.call(title.childNodes, function (node) {
                var text = node.textContent;
                if (!text.trim()) return;
                range.selectNodeContents(node);
                ctx.fillText(text, (range.getBoundingClientRect().left - box.left) * dpr, baseline);
            });

            gl.viewport(0, 0, W, H);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
            gl.uniform2f(u.grid, Math.round(ROWS * W / H), ROWS);
            gl.uniform1f(u.aspect, W / H);
            draw();
            stage.classList.add("is-live");
            if (!ready) {
                ready = true;
                var hint = document.querySelector("[data-vortex-hint]");
                if (hint) hint.hidden = false;
                intro();
            }
        }

        function draw() {
            gl.uniform2f(u.mouse, mouse.x, 1 - mouse.y);
            gl.uniform2f(u.prev, prev.x, 1 - prev.y);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }

        function tick() {
            prev.x = mouse.x; prev.y = mouse.y;
            mouse.x += (target.x - mouse.x) * ease;
            mouse.y += (target.y - mouse.y) * ease;
            draw();
            if (Math.abs(target.x - mouse.x) < 1e-4 && Math.abs(target.y - mouse.y) < 1e-4) {
                prev.x = mouse.x = target.x; prev.y = mouse.y = target.y;
                draw();
                raf = 0;
                return;
            }
            raf = requestAnimationFrame(tick);
        }

        function schedule() {
            if (!raf && ready && !failed && !document.hidden && window.scrollY <= 1) raf = requestAnimationFrame(tick);
        }

        /** 开场扫一遍：不用等访客把指针移上来，就能看出封面是活的 */
        function intro() {
            if (window.scrollY > stage.offsetTop + stage.offsetHeight / 2) return;
            prev.x = mouse.x = .08; prev.y = mouse.y = .3;
            target.x = .92; target.y = .42;
            ease = EASE_IDLE;
            schedule();
        }

        function point(event) {
            var box = stage.getBoundingClientRect();
            return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
        }

        stage.appendChild(canvas);
        new ResizeObserver(paint).observe(stage);
        img.addEventListener("load", loadPhoto);
        loadPhoto();

        stage.addEventListener("pointerenter", function (event) {
            var p = point(event);
            mouse.x = target.x = prev.x = p.x;
            mouse.y = target.y = prev.y = p.y;
            ease = EASE_ACTIVE;
        }, { passive: true });

        stage.addEventListener("pointermove", function (event) {
            var p = point(event);
            target.x = p.x; target.y = p.y;
            ease = EASE_ACTIVE;
            schedule();
        }, { passive: true });

        stage.addEventListener("pointerleave", function () {
            ease = EASE_IDLE;
            schedule();
        }, { passive: true });

        var resume = 0;
        function takeOver() {
            if (window.scrollY > 1) return;
            if (stage.classList.contains("k-out")) { resume = setTimeout(takeOver, 60); return; }
            paint();
        }
        window.addEventListener("scroll", function () {
            clearTimeout(resume);
            if (window.scrollY > 1) {
                stage.classList.remove("is-live");
                if (raf) { cancelAnimationFrame(raf); raf = 0; }
                prev.x = mouse.x = target.x; prev.y = mouse.y = target.y;
            } else {
                // 回到顶部：等视差位移归零、立体的 K 也飘回原位之后，按当前布局重画一次再接管
                resume = setTimeout(takeOver, 80);
            }
        }, { passive: true });

        canvas.addEventListener("webglcontextlost", function () {
            failed = true;
            if (raf) cancelAnimationFrame(raf);
            stage.classList.remove("is-live");
        });

        document.addEventListener("visibilitychange", function () {
            if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0; }
            else schedule();
        });
    }

    function boot() {
        try { init(); } catch (err) { console.warn(err); }
    }

    // 等字体与图片都就绪再接管：纹理里的字要用 Blanquotey 量尺寸，否则会和 <h1> 对不上
    var fonts = document.fonts && document.fonts.load
        ? document.fonts.load('400 100px "Blanquotey"').catch(function () {})
        : Promise.resolve();
    fonts.then(function () {
        if (document.readyState === "complete") boot();
        else window.addEventListener("load", boot, { once: true });
    });
})();
