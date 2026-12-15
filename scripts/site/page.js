(() => {
  const DATA = JSON.parse(document.getElementById('data').textContent);
  const LANGS = Object.keys(DATA.ui);
  const articles = Object.fromEntries([...document.querySelectorAll('main > article')].map((a) => [a.dataset.lang, a]));
  const tocList = document.querySelector('.toc ol');
  let lang = 'en';

  // ---- language: ?lang=, then the last choice, then the browser's
  function preferred() {
    const asked = new URLSearchParams(location.search).get('lang');
    if (LANGS.includes(asked)) return asked;
    try { const kept = localStorage.getItem('lang'); if (LANGS.includes(kept)) return kept; } catch {}
    const nav = (navigator.language || 'en').toLowerCase();
    return nav.startsWith('zh') ? 'zh' : nav.startsWith('ja') ? 'ja' : 'en';
  }

  const headings = (l) => [...articles[l].querySelectorAll('h1, h2, h3')];

  /** where the reader is: the heading above the top of the window, and how far into its section */
  function place() {
    const hs = headings(lang), y = 80;
    let i = 0;
    while (i + 1 < hs.length && hs[i + 1].getBoundingClientRect().top <= y) i++;
    const top = hs[i].getBoundingClientRect().top;
    const end = i + 1 < hs.length ? hs[i + 1].getBoundingClientRect().top : articles[lang].getBoundingClientRect().bottom;
    return { i, into: Math.min(1, Math.max(0, (y - top) / Math.max(1, end - top))) };
  }

  function show(next, keepPlace) {
    const at = keepPlace ? place() : null;
    for (const l of LANGS) {
      articles[l].hidden = l !== next;
      // only the language on show has ids: two languages can have the same heading
      for (const h of articles[l].querySelectorAll('[data-id]')) { if (l === next) h.id = h.dataset.id; else h.removeAttribute('id'); }
    }
    lang = next;
    document.documentElement.lang = articles[lang].lang;
    document.title = DATA.titles[lang];
    for (const a of document.querySelectorAll('.langs a')) a.setAttribute('aria-current', String(a.dataset.lang === lang));
    for (const el of document.querySelectorAll('[data-ui]')) el.textContent = DATA.ui[lang][el.dataset.ui];
    try { localStorage.setItem('lang', lang); } catch {}
    buildToc();
    drawCharts();
    drawShots();
    if (at) {
      // the three reports have the same headings in the same order (tests/docs.test.ts), so the place carries over
      const hs = headings(lang), top = hs[at.i].getBoundingClientRect().top;
      const end = at.i + 1 < hs.length ? hs[at.i + 1].getBoundingClientRect().top : articles[lang].getBoundingClientRect().bottom;
      scrollBy(0, top + at.into * (end - top) - 80);
    }
    drawDiagrams();
    document.dispatchEvent(new CustomEvent('fs:lang', { detail: lang }));
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-lang]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (a.dataset.lang === lang) return;
    history.replaceState(null, '', `?lang=${a.dataset.lang}${location.hash}`);
    show(a.dataset.lang, true);
  });

  // ---- contents, following the reading
  let spy;
  function buildToc() {
    tocList.replaceChildren(...[...articles[lang].querySelectorAll('h2, h3')].map((h) => {
      const li = document.createElement('li'), a = document.createElement('a');
      if (h.tagName === 'H3') li.className = 'sub';
      a.href = `#${h.id}`; a.textContent = h.textContent;
      li.append(a);
      return li;
    }));
    const links = [...tocList.querySelectorAll('a')], hs = [...articles[lang].querySelectorAll('h2, h3')];
    spy = () => {
      let i = -1;
      while (i + 1 < hs.length && hs[i + 1].getBoundingClientRect().top <= 90) i++;
      links.forEach((a, k) => a.setAttribute('aria-current', String(k === i)));
    };
    spy();
  }
  let waiting = false;
  addEventListener('scroll', () => { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; spy?.(); }); }, { passive: true });
  tocList.addEventListener('click', (e) => { if (e.target.closest('a') && matchMedia('(max-width: 69.99rem)').matches) document.querySelector('.toc details').open = false; });
  if (matchMedia('(max-width: 69.99rem)').matches) document.querySelector('.toc details').open = false;

  // ---- the flow chart (Mermaid is large: fetched only when a diagram is on the page on show)
  let mermaidReady;
  function drawDiagrams() {
    const nodes = [...articles[lang].querySelectorAll('pre.mermaid:not([data-processed])')];
    if (!nodes.length) return;
    mermaidReady ??= new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'mermaid.min.js'; s.onload = ok; s.onerror = fail;
      document.head.append(s);
    }).then(() => window.mermaid.initialize({ startOnLoad: false, theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'neutral', securityLevel: 'strict', flowchart: { useMaxWidth: false } }));
    mermaidReady.then(() => window.mermaid.run({ nodes })).catch(() => {});
  }

  // ---- the held-out results as a chart: one row an episode, one dot an objective
  const SERIES = [['frameseeker', 'fs', 's1'], ['liu', 'liu', 's2'], ['thirds', 'thirds', 's3']];
  let metric = 'top5';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const tip = document.querySelector('.tip');

  function rowsOf() {
    const ui = DATA.ui[lang], eps = DATA.heldout.episodes;
    const rows = eps.map((e) => ({
      label: e.title[lang], sub: `${e.studio[lang]} · ${e.shots} ${ui.shots}`,
      values: SERIES.map(([k]) => metric === 'top5'
        ? { x: (100 * e.top5[k]) / e.shots, text: `${e.top5[k]} / ${e.shots} (${Math.round((100 * e.top5[k]) / e.shots)}%)` }
        : { x: e.median[k], text: `${e.median[k]}%` }),
    }));
    if (metric === 'top5') {
      const n = eps.reduce((s, e) => s + e.shots, 0);
      rows.push({
        total: true, label: ui.all, sub: `${n} ${ui.shots}`,
        values: SERIES.map(([k]) => { const v = eps.reduce((s, e) => s + e.top5[k], 0); return { x: (100 * v) / n, text: `${v} / ${n} (${Math.round((100 * v) / n)}%)` }; }),
      });
    }
    return rows;
  }

  function drawCharts() {
    const ui = DATA.ui[lang], chance = metric === 'top5' ? 5 : 50;
    for (const box of articles[lang].querySelectorAll('[data-chart="heldout"]')) {
      const head = el('div', 'head'), seg = el('div', 'seg');
      seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', ui.metric);
      for (const m of ['top5', 'median']) {
        const b = el('button', '', ui[m]);
        b.type = 'button'; b.setAttribute('aria-pressed', String(m === metric));
        b.onclick = () => { if (metric !== m) { metric = m; update(box); } };
        b.dataset.metric = m;
        seg.append(b);
      }
      const legend = el('div', 'legend');
      for (const [, name, cls] of SERIES) { const k = el('span', 'key'); k.append(el('span', `dot ${cls}`), el('span', '', ui[name])); legend.append(k); }
      head.append(seg, legend);
      const rows = el('div', 'rows');
      box.replaceChildren(el('h4', '', ui.chartTitle), el('p', 'note'), head, rows);
      update(box, true);
    }

    function update(box, fresh) {
      const ui = DATA.ui[lang], chance = metric === 'top5' ? 5 : 50;
      box.querySelector('.note').textContent = ui[`${metric}Note`];
      for (const b of box.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', String(b.dataset.metric === metric));
      const rows = box.querySelector('.rows'), data = rowsOf();
      // the rows are kept between the two measures so the dots move; the totals row exists for one of them only
      const keep = !fresh && rows.querySelectorAll('.row:not(.total)').length === data.filter((r) => !r.total).length;
      if (!keep) rows.replaceChildren();
      rows.querySelector('.row.total')?.remove();
      rows.querySelector('.axis')?.remove();
      data.forEach((r, i) => {
        let row = keep && !r.total ? rows.querySelectorAll('.row')[i] : null;
        if (!row) {
          row = el('div', `row${r.total ? ' total' : ''}`);
          const track = el('div', 'track');
          track.tabIndex = 0;
          track.append(el('span', 'mark'), ...SERIES.map(([, , cls]) => el('span', `dot ${cls}`)));
          row.append(el('div', 'label', r.label), track);
          rows.append(row);
          const say = (x, y) => {
            const d = row._data, u = DATA.ui[lang];
            tip.replaceChildren(el('b', '', d.label), el('div', '', d.sub), ...SERIES.map(([, name, cls], k) => { const line = el('div', 'key'); line.append(el('span', `dot ${cls}`), el('span', '', u[name]), el('span', 'v', d.values[k].text)); return line; }));
            tip.hidden = false;
            const w = tip.offsetWidth, h = tip.offsetHeight;
            tip.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, x + 14))}px`;
            tip.style.top = `${y + h + 22 > innerHeight ? y - h - 12 : y + 16}px`;
          };
          row.addEventListener('pointermove', (e) => say(e.clientX, e.clientY));
          row.addEventListener('pointerleave', () => { tip.hidden = true; });
          track.addEventListener('focus', () => { const b = track.getBoundingClientRect(); say(b.left + b.width / 2, b.bottom - 8); });
          track.addEventListener('blur', () => { tip.hidden = true; });
        }
        row._data = r;
        row.querySelector('.label').textContent = r.label;
        row.querySelector('.label').title = r.label;
        const track = row.querySelector('.track');
        track.setAttribute('aria-label', `${r.label}: ${SERIES.map(([, name], k) => `${ui[name]} ${r.values[k].text}`).join(', ')}`);
        track.querySelector('.mark').style.left = `${chance}%`;
        // drawn last to first, so the first series is on top where dots meet
        // dots that would sit on each other are set one above the other
        const dots = [...track.querySelectorAll('.dot')];
        dots.forEach((d, k) => {
          const group = r.values.map((v, j) => j).filter((j) => Math.abs(r.values[j].x - r.values[k].x) < 1.5);
          d.style.left = `${r.values[k].x}%`;
          d.style.top = `calc(50% + ${(group.indexOf(k) - (group.length - 1) / 2) * 9}px)`;
          d.style.zIndex = String(SERIES.length - k);
        });
      });
      const axis = el('div', 'axis');
      for (const t of [0, 25, 50, 75, 100]) { if (Math.abs(t - chance) < 10) continue; const s = el('span', t === 100 ? 'end' : '', `${t}%`); s.style.left = `${t}%`; axis.append(s); }
      const c = el('span', 'chance', `${chance}% ${ui.chance}`); c.style.left = `${chance}%`;
      axis.append(c);
      rows.append(axis);
    }
  }

  // ---- every held-out shot: one dot a shot at its percentile, one row an episode
  let objective = 'frameseeker', kind = 'all';
  const KINDS = ['all', 'emotion', 'scale', 'action'];
  const clock = (frame) => { const t = frame * 10; return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  const pct = (x) => (x == null ? '–' : `${x}%`);
  // most shots are above 90%, so that tenth of the scale takes STRETCH of the width (the axis says so)
  const KNEE = 90, STRETCH = 45;
  const across = (p) => (p <= KNEE ? (p / KNEE) * (100 - STRETCH) : 100 - STRETCH + ((p - KNEE) / (100 - KNEE)) * STRETCH);

  function drawShots() {
    for (const box of articles[lang].querySelectorAll('[data-chart="shots"]')) {
      const ui = DATA.ui[lang];
      const seg = (label, options, get, set) => {
        const g = el('div', 'seg');
        g.setAttribute('role', 'group'); g.setAttribute('aria-label', label);
        for (const [value, text, cls] of options) {
          const b = el('button');
          b.type = 'button';
          if (cls) b.append(el('span', `dot ${cls}`));
          b.append(text);
          b.setAttribute('aria-pressed', String(get() === value));
          b.onclick = () => { set(value); for (const o of g.children) o.setAttribute('aria-pressed', String(o === b)); place(box, true); };
          g.append(b);
        }
        return g;
      };
      const head = el('div', 'head');
      head.append(
        seg(ui.objective, SERIES.map(([k, name, cls]) => [k, ui[name], cls]), () => objective, (v) => { objective = v; }),
        seg(ui.kind, KINDS.map((k) => [k, ui[`kind_${k}`]]), () => kind, (v) => { kind = v; }),
      );
      const rows = el('div', 'rows shots');
      for (const e of DATA.heldout.episodes) {
        const row = el('div', 'row'), track = el('div', 'track'), count = el('div', 'count');
        row.append(el('div', 'label', e.title[lang]), track, count);
        row.firstChild.title = e.title[lang];
        track.style.setProperty('--knee', `${across(KNEE)}%`);
        track.style.setProperty('--zone-w', `${100 - across(95)}%`);
        track.append(el('span', 'knee'), el('span', 'none', ui.notKept));
        for (const s of e.results) {
          const d = el('span', 'dot');
          d.tabIndex = 0;
          const say = (x, y) => {
            const u = DATA.ui[lang];
            tip.replaceChildren(el('b', '', `${e.title[lang]} · ${clock(s.frame)}`), el('div', '', u[`kind_${s.intent}`] ?? ''),
              ...SERIES.map(([k, name, cls]) => { const line = el('div', 'key'); line.append(el('span', `dot ${cls}`), el('span', '', u[name]), el('span', 'v', pct(s[k]))); return line; }));
            tip.hidden = false;
            const w = tip.offsetWidth, h = tip.offsetHeight;
            tip.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, x + 14))}px`;
            tip.style.top = `${y + h + 22 > innerHeight ? y - h - 12 : y + 16}px`;
          };
          d.addEventListener('pointermove', (ev) => say(ev.clientX, ev.clientY));
          d.addEventListener('pointerleave', () => { tip.hidden = true; });
          d.addEventListener('focus', () => { const b = d.getBoundingClientRect(); say(b.left, b.bottom); });
          d.addEventListener('blur', () => { tip.hidden = true; });
          d._shot = s;
          track.append(d);
        }
        row._episode = e;
        rows.append(row);
      }
      const axis = el('div', 'axis');
      for (const t of [0, 30, 60, 90, 95, 100]) { const sp = el('span', t === 100 ? 'end' : '', `${t}%`); sp.style.left = `${across(t)}%`; axis.append(sp); }
      rows.append(axis);
      box.replaceChildren(el('h4', '', ui.shotsTitle), el('p', 'note', ui.shotsNote), head, rows);
      place(box, false);
      if (!box._watched) { box._watched = true; new ResizeObserver(() => { if (box.isConnected && !box.closest('[hidden]')) place(box, false); }).observe(box); }
    }

    /** the dots of every row at their percentile; those that would overlap are stacked away from the middle */
    function place(box, moving) {
      const SIZE = 9;
      box.querySelector('.rows').classList.toggle('still', !moving);
      const cls = SERIES.find(([k]) => k === objective)[2];
      for (const row of box.querySelectorAll('.row')) {
        const track = row.querySelector('.track'), width = track.clientWidth, e = row._episode;
        const dots = [...track.querySelectorAll('.dot')];
        const known = dots.filter((d) => d._shot[objective] != null);
        track.classList.toggle('empty', !known.length);
        const placed = [];
        for (const d of [...known].sort((a, b) => a._shot[objective] - b._shot[objective])) {
          const x = (across(d._shot[objective]) / 100) * width;
          let level = 0;
          // levels 0, 1, -1, 2, -2, …: the first one free at this x
          for (let n = 0; ; n++) { level = n === 0 ? 0 : n % 2 ? (n + 1) / 2 : -n / 2; if (!placed.some((q) => q.level === level && Math.abs(q.x - x) < SIZE)) break; }
          placed.push({ x, level });
          d.className = `dot ${cls}`;
          d.style.left = `${across(d._shot[objective])}%`;
          d.style.top = `calc(50% + ${level * SIZE}px)`;
          d.style.opacity = kind === 'all' || d._shot.intent === kind ? '' : '0.13';
          d.hidden = false;
        }
        for (const d of dots) if (!known.includes(d)) d.hidden = true;
        const counted = known.filter((d) => kind === 'all' || d._shot.intent === kind);
        row.querySelector('.count').textContent = known.length ? `${counted.filter((d) => d._shot[objective] >= 95).length} / ${counted.length}` : '';
      }
    }
  }

  show(preferred(), false);
  if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
})();
