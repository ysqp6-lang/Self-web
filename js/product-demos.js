(() => {
    const demo = document.querySelector('[data-product]');
    if (!demo) return;

    function mountStudio() {
        const picker = demo.querySelector('input[type="color"]');
        const slider = demo.querySelector('input[type="range"]');
        const swatches = [...demo.querySelectorAll('[data-color]')];
        const faces = new Map();
        const radios = [...demo.querySelectorAll('[name="facet"]')];
        for (const radio of radios) {
            const gradient = demo.querySelector('#light-' + radio.value);
            faces.set(radio.value, {
                tones: [...gradient.querySelectorAll('[data-tone]')],
                light: gradient.querySelector('[data-light]'),
            });
        }
        function face() {
            return faces.get(demo.querySelector('[name="facet"]:checked').value);
        }
        function syncControls() {
            const { tones, light } = face();
            picker.value = tones[0].getAttribute('stop-color');
            slider.value = Math.round(Number(light.getAttribute('offset')) * 100);
            demo.querySelector('[data-hex]').textContent = picker.value.toUpperCase();
            const percent = slider.value + '%';
            slider.setAttribute('aria-valuetext', percent);
            demo.querySelector('[data-light-value]').textContent = percent;
            for (const swatch of swatches) {
                swatch.setAttribute('aria-pressed', String(swatch.dataset.color === picker.value));
            }
        }
        function setColor(color) {
            for (const stop of face().tones) stop.setAttribute('stop-color', color);
            syncControls();
        }
        for (const radio of radios) radio.addEventListener('change', syncControls);
        for (const swatch of swatches) swatch.addEventListener('click', () => setColor(swatch.dataset.color));
        picker.addEventListener('input', () => setColor(picker.value));
        slider.addEventListener('input', () => {
            const { tones, light } = face();
            const pos = Number(slider.value) / 100;
            light.setAttribute('offset', pos);
            tones[0].setAttribute('offset', pos - .18);
            tones[1].setAttribute('offset', pos + .15);
            syncControls();
        });
        syncControls();
        demo.querySelector('[data-controls]').hidden = false;
    }

    function mountRemote() {
        const links = [...demo.querySelectorAll('[data-thread]')];
        const threads = [...demo.querySelectorAll('[data-chat]')];
        const form = demo.querySelector('form');
        const input = form.querySelector('input');
        const drafts = new Map();
        let active;

        function selectThread(id) {
            const selected = threads.find(thread => thread.id === id);
            if (!selected || selected === active) return;
            if (active) drafts.set(active.id, input.value);
            active = selected;
            input.value = drafts.get(id) || '';
            demo.querySelector('[data-chat-status]').textContent = '';
            for (const thread of threads) thread.hidden = thread !== selected;
            for (const link of links) {
                if (link.dataset.thread === id) link.setAttribute('aria-current', 'true');
                else link.removeAttribute('aria-current');
            }
        }
        for (const link of links) {
            link.addEventListener('click', event => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                selectThread(link.dataset.thread);
            });
        }
        selectThread(threads.some(thread => '#' + thread.id === location.hash) ? location.hash.slice(1) : threads[0].id);
        window.addEventListener('hashchange', () => selectThread(location.hash.slice(1)));
        form.addEventListener('submit', event => {
            event.preventDefault();
            const value = input.value.trim();
            if (!value) {
                input.focus();
                return;
            }
            const stream = active.querySelector('.chat-stream');
            const message = document.createElement('p');
            message.className = 'message mine';
            const sender = document.createElement('span');
            sender.textContent = '我';
            message.append(sender, document.createTextNode(value));
            stream.append(message);
            stream.scrollTop = stream.scrollHeight;
            input.value = '';
            demo.querySelector('[data-chat-status]').textContent = '已写入当前示例会话。';
        });
        form.hidden = false;
    }

    function mountNotes() {
        const questions = [...demo.querySelectorAll('.question-list a')];
        const entries = [...demo.querySelectorAll('.transcript li')];
        const marker = document.createElement('button');
        marker.type = 'button';
        marker.className = 'note-mark';
        const marked = new Set();
        let active;
        function syncMarker() {
            const saved = marked.has(active.id);
            marker.setAttribute('aria-pressed', String(saved));
            marker.textContent = saved ? '已标记 · 取消' : '标记这段';
        }
        function selectEntry(id, focus = false) {
            const selected = entries.find(entry => entry.id === id);
            if (!selected) return;
            active = selected;
            for (const entry of entries) entry.toggleAttribute('data-active', entry === selected);
            for (const link of questions) {
                if (link.hash === '#' + id) link.setAttribute('aria-current', 'true');
                else link.removeAttribute('aria-current');
            }
            selected.append(marker);
            syncMarker();
            if (focus) {
                selected.focus({ preventScroll: true });
                selected.scrollIntoView({ block: 'nearest' });
            }
        }
        marker.addEventListener('click', () => {
            if (marked.has(active.id)) marked.delete(active.id);
            else marked.add(active.id);
            questions.find(link => link.hash === '#' + active.id).toggleAttribute('data-marked', marked.has(active.id));
            syncMarker();
        });
        for (const link of questions) {
            link.addEventListener('click', event => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                selectEntry(link.hash.slice(1), true);
            });
        }
        selectEntry(entries.some(entry => '#' + entry.id === location.hash) ? location.hash.slice(1) : entries[0].id);
        window.addEventListener('hashchange', () => selectEntry(location.hash.slice(1)));
    }

    if (demo.dataset.product === 'studio') mountStudio();
    if (demo.dataset.product === 'remote') mountRemote();
    if (demo.dataset.product === 'notes') mountNotes();
    demo.dataset.ready = '';
})();
