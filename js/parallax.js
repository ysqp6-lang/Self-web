/* ============================================================
   parallax.js —— 视差滚动（全站共用，渐进增强）
   给元素写 data-speed，它就会随滚动以不同于页面的速度移动：
     data-speed="0.3"            位移 = 到视口中心的距离 × 0.3（元素在视口正中时为 0）
     data-origin="top"           改为 位移 = 页面滚动距离 × speed（页面在顶部时为 0，用于首屏）
     data-max="0.09"             位移上限，按元素自身高度的比例
   脚本只写一个 CSS 变量 --py，具体怎么用（translate、是否叠加缩放）由样式决定。
   开启「减少动态效果」时整个不运行。
   ============================================================ */
(function () {
    "use strict";

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    var items = [], vh = 0, queued = false;

    function measure() {
        vh = window.innerHeight;
        items = Array.prototype.map.call(document.querySelectorAll("[data-speed]"), function (el) {
            el.style.setProperty("--py", "0px");
            var r = el.getBoundingClientRect();
            return {
                el: el,
                speed: parseFloat(el.dataset.speed) || 0,
                fromTop: el.dataset.origin === "top",
                center: r.top + window.scrollY + r.height / 2,
                height: r.height,
                max: el.dataset.max ? parseFloat(el.dataset.max) * r.height : Infinity
            };
        });
        update();
    }

    function update() {
        queued = false;
        var y = window.scrollY;
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var d = it.fromTop ? y : y + vh / 2 - it.center;
            // 离视口很远的元素不用更新
            if (!it.fromTop && Math.abs(d) > vh + it.height) continue;
            var offset = Math.max(-it.max, Math.min(it.max, d * it.speed));
            it.el.style.setProperty("--py", offset.toFixed(1) + "px");
        }
    }

    function onScroll() {
        if (!queued) {
            queued = true;
            window.requestAnimationFrame(update);
        }
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", measure);
    window.addEventListener("load", measure);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
    measure();
})();
