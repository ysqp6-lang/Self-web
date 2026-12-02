/* ============================================================
   smooth-wheel.js —— 分格鼠标滚轮的平滑滚动（首页）
   触控板本身是连续的，保持浏览器原生滚动。带格的鼠标滚轮一格一跳，
   靠滚动位置驱动的展厅就会跟着一顿一顿。这里只接管能确认是「分格滚轮」的输入：
   把每一格累加到目标位置，再让页面平滑地追上去，连续拨动时就是一段连贯的滑行。
   认不出来的输入一律交还给浏览器；开启「减少动态效果」时不运行。
   ============================================================ */
(function () {
    "use strict";

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    var MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    var MIN_STEP = 80;        // 一格至少走这么多像素（macOS 慢拨一格只有 4px）
    var EASE = 0.13;          // 追上目标的时间常数（秒）
    var LINE = 40;            // 按「行」报告位移时，一行折算的像素
    var NAV_KEYS = { " ": 1, PageUp: 1, PageDown: 1, Home: 1, End: 1, ArrowUp: 1, ArrowDown: 1, Tab: 1 };

    var target = 0, position = 0, applied = NaN, raf = 0, last = 0;
    var fineAt = -1e9, notchAt = -1e9, inSpin = false;

    /** 这一下是不是分格滚轮拨出来的 */
    function isNotch(event, now) {
        // 按行或按页报告位移的只有滚轮（Firefox）
        if (event.deltaMode !== 0) { inSpin = true; notchAt = now; return true; }
        var dy = Math.abs(event.deltaY);
        // 触控板的起步和惯性尾巴都是细碎的小位移，滚轮最小的一格也有 4px
        if (dy < 4) { fineAt = now; inSpin = false; return false; }
        if (now - fineAt < 1000) return false;
        var sure;
        if (MAC) {
            // macOS 上滚轮的位移是「行数 × 40px」，行数是 16.16 定点数：
            // 本身不是整数，乘回去却正好是整数。触控板报告的是整数像素。
            var lines = dy * 65536 / 40;
            sure = dy % 1 !== 0 && Math.abs(lines - Math.round(lines)) < 1e-4;
        } else {
            // Windows / Linux：一格是 120 的整数倍，位移不小于 50px
            var legacy = Math.abs(event.wheelDeltaY || 0);
            sure = legacy >= 120 && legacy % 120 === 0 && dy >= 50;
        }
        // 一次连续拨动里偶尔会夹着认不出来的一格，跟着前面的走
        if (sure || (inSpin && now - notchAt < 400)) { inSpin = true; notchAt = now; return true; }
        inSpin = false;
        return false;
    }

    function stop() {
        if (raf) window.cancelAnimationFrame(raf);
        raf = 0;
        applied = NaN;
    }

    function glide(now) {
        raf = 0;
        // 页面被别的东西挪动了（滚动条、锚点跳转、作品卡获得焦点）：让位
        if (Math.abs(window.scrollY - applied) > 2) { applied = NaN; return; }
        var dt = Math.min(.05, Math.max(.001, (now - last) / 1000));
        last = now;
        position += (target - position) * (1 - Math.exp(-dt / EASE));
        if (Math.abs(target - position) < .4) position = target;
        window.scrollTo({ top: position, behavior: "instant" });
        applied = window.scrollY;
        if (position !== target) raf = window.requestAnimationFrame(glide);
        else applied = NaN;
    }

    window.addEventListener("wheel", function (event) {
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
        var now = window.performance.now();
        if (!isNotch(event, now)) { stop(); return; }

        var px = event.deltaMode === 1 ? event.deltaY * LINE
            : event.deltaMode === 2 ? event.deltaY * window.innerHeight * .9
            : event.deltaY;
        var step = (px < 0 ? -1 : 1) * Math.max(Math.abs(px), MIN_STEP);
        var gliding = raf !== 0 && Math.abs(window.scrollY - applied) <= 2;
        if (!gliding) { stop(); position = target = window.scrollY; }
        var limit = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        var next = Math.min(limit, Math.max(0, target + step));
        // 已经到头了：交给浏览器（比如 macOS 的回弹）
        if (next === target && !gliding) return;
        event.preventDefault();
        target = next;
        if (!raf) {
            last = now;
            applied = window.scrollY;
            raf = window.requestAnimationFrame(glide);
        }
    }, { passive: false });

    // 换了别的滚动方式就停下，不和它抢
    window.addEventListener("keydown", function (event) { if (NAV_KEYS[event.key]) stop(); }, { passive: true });
    window.addEventListener("pointerdown", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
})();
