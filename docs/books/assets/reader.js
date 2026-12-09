(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const all = (selector, from = document) => Array.from(from.querySelectorAll(selector));
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  const artThemes = ['paper', 'white', 'night'];
  function read(key, fallback, store = 'localStorage') {
    try { return JSON.parse(window[store].getItem(key)) ?? fallback; } catch { return fallback; }
  }
  function write(key, value, store = 'localStorage') {
    try { window[store].setItem(key, JSON.stringify(value)); } catch { /* Reading works without storage. */ }
  }
  function theme(value) {
    root.dataset.theme = artThemes.includes(value) ? value : 'paper';
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--paper').trim();
  }
  function fmt(time) {
    const seconds = Math.max(0, Math.floor(time || 0));
    const minutes = Math.floor(seconds / 60);
    const pad = n => String(n).padStart(2, '0');
    return (minutes >= 60 ? Math.floor(minutes / 60) + ':' + pad(minutes % 60) : minutes) + ':' + pad(seconds % 60);
  }
  function setIcon(node, symbol) { node.querySelector('use').setAttribute('href', '#i-' + symbol); }
  const storagePrefix = 'elyms-tts:';
  const themeKey = storagePrefix + 'shelf:theme';
  if ($('catalog')) {
    const books = JSON.parse($('catalog').textContent).books;
    const toggle = $('shelf-theme');
    function refresh() {
      theme(read(themeKey, 'paper'));
      const night = root.dataset.theme === 'night';
      toggle.lastElementChild.textContent = night ? '日间' : '夜间';
      toggle.setAttribute('aria-label', night ? '切换日间外观' : '切换夜间外观');
      setIcon(toggle, night ? 'sun' : 'moon');
      for (const link of all('[data-open]')) {
        const book = books.find(b => b.id === link.dataset.open);
        const last = read(storagePrefix + book.id + ':last', null);
        const resumeHref = last && Object.hasOwn(book.chapterHrefs, last.chapter) ? book.chapterHrefs[last.chapter] : null;
        const label = resumeHref ? '继续阅读' : '开始阅读';
        link.href = resumeHref || book.href;
        link.querySelector('.open-label').firstChild.textContent = label + ' ';
        link.setAttribute('aria-label', label + '《' + book.title + '》');
        const subtitle = link.querySelector('.resume');
        subtitle.textContent = resumeHref ? '上次读到 ' + (last.title || book.title) : '';
        subtitle.hidden = !resumeHref;
      }
    }
    toggle.addEventListener('click', () => { write(themeKey, root.dataset.theme === 'night' ? 'paper' : 'night'); refresh(); });
    window.addEventListener('pageshow', refresh);
    refresh();
    return;
  }

  const data = JSON.parse($('page-data').textContent);
  const prefix = storagePrefix + data.book + ':';
  const old = read(prefix + data.chapter, {}) || {};
  const lineFollow = data.lineFollow === true;
  const preferences = read(prefix + 'ui', null);
  const ui = preferences && typeof preferences === 'object' && !Array.isArray(preferences) ? preferences : {};
  const small = matchMedia('(max-width: 600px)');
  const toolSheet = matchMedia('(max-width: 800px)');
  const reader = $('reader');
  const anchors = all('[data-anchor]', reader);
  const paras = data.paras.map(p => ({ ...p, node: $(p.id) })).filter(p => p.node);
  const byId = new Map(paras.map((p, i) => [p.id, i]));
  const audio = $('au');
  const player = $('player');
  const bar = $('bar');
  const playHere = $('play-here');
  const times = lineFollow ? paras.map(p => p.s) : paras.flatMap(p => p.subs.map(sub => sub[0]));
  let audioTime = clamp(recordingTime(old.t, old.audioRevision), 0, data.duration);
  let linePainter;
  let pendingTime = null;
  let returnAfterSeek = false;
  let rate = clamp(Number(read(prefix + 'rate', 1)) || 1, .5, 2);
  let autoNext = read(prefix + 'autonext', true) !== false;
  let following = ui.follow !== false;
  let detached = false, scrubbing = false, navigating = false;
  let active = null, activeSpan = null, dialogTrigger = null;
  let lastAnchor, expectedScroll = window.scrollY, scrollFrame, saveTimer, toastTimer;
  let chosenTheme = read(themeKey, ui.theme || 'paper');
  history.scrollRestoration = 'manual';

  function toast(message) {
    $('notice').textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('notice').textContent = ''; }, 3200);
  }
  function findLastIndex(list, predicate) {
    let low = 0, high = list.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (predicate(list[mid], mid)) low = mid + 1;
      else high = mid;
    }
    return low - 1;
  }
  function recordingTime(value, revision) {
    const time = Math.max(0, Number(value) || 0);
    if (!time || !data.previousTimeline || revision === data.audioRevision) return time;
    const index = findLastIndex(data.previousTimeline, item => item[0] <= time);
    return data.previousTimeline[index]?.[2] ?? 0;
  }
  const head = document.querySelector('.reader-head');
  function readLine() { return head.getBoundingClientRect().bottom + 20; }
  function locate() {
    const y = readLine();
    const index = Math.max(0, findLastIndex(anchors, node => node.getBoundingClientRect().top <= y));
    const node = anchors[index], rect = node.getBoundingClientRect();
    return { a: node.id, r: (y - rect.top) / (rect.height || 1), top: window.scrollY < 2 };
  }
  function moveTo(y) {
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
    expectedScroll = window.scrollY;
  }
  function restore(position) {
    const node = position?.a && $(position.a);
    if (!node) return false;
    const rect = node.getBoundingClientRect();
    moveTo(position.top ? 0 : window.scrollY + rect.top + (Number(position.r) || 0) * rect.height - readLine());
    lastAnchor = locate();
    return true;
  }
  function progress() {
    const extent = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    $('read-progress').textContent = '本章 ' + (extent ? Math.round(100 * clamp(window.scrollY / extent, 0, 1)) : 100) + '%';
  }
  function persist() {
    if (navigating) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    const position = { ...locate(), t: audioTime };
    if (data.audioRevision) position.audioRevision = data.audioRevision;
    write(prefix + data.chapter, position);
    if (!document.hidden) write(prefix + 'last', { book: data.book, chapter: data.chapter, title: data.title, t: audioTime });
  }
  function queueSave() { if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = 0; persist(); }, 600); }
  function setDetached(value) {
    detached = value;
    if (playHere) playHere.hidden = !value || !paras.length;
  }
  function trackScroll() {
    if (Math.abs(window.scrollY - expectedScroll) > 2 && player && !player.hidden && !document.querySelector('dialog[open]')) setDetached(true);
    expectedScroll = window.scrollY;
    lastAnchor = locate();
    progress();
    queueSave();
    scrollFrame = 0;
  }
  window.addEventListener('scroll', () => { if (!scrollFrame) scrollFrame = requestAnimationFrame(trackScroll); }, { passive: true });
  window.addEventListener('resize', () => {
    if (!ui.fs) applyUI();
    if (linePainter?.following()) linePainter.refresh();
    else if (lastAnchor) restore(lastAnchor);
    progress();
  });
  window.addEventListener('pageshow', e => { if (e.persisted) persist(); });
  window.addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

  function applyUI() {
    const size = clamp(Number(ui.fs) || (small.matches ? 18 : 19), 15, 28);
    const leading = clamp(Number(ui.lh) || 1.85, 1.4, 2.4);
    root.style.setProperty('--fs', size + 'px');
    root.style.setProperty('--lh', leading);
    theme(chosenTheme);
    $('size-value').textContent = size + ' px';
    $('size-down').disabled = size <= 15;
    $('size-up').disabled = size >= 28;
    for (const b of all('[data-leading]')) b.setAttribute('aria-pressed', Number(b.dataset.leading) === leading);
    for (const b of all('[data-paper]')) b.setAttribute('aria-pressed', b.dataset.paper === root.dataset.theme);
    if (audio) { $('follow').checked = following; $('auto-next').checked = autoNext; }
  }
  function updateType(change) {
    const position = locate();
    change();
    applyUI();
    restore(position);
    write(prefix + 'ui', ui);
  }
  for (const [name, delta] of [['size-down', -1], ['size-up', 1]]) {
    $(name).onclick = () => updateType(() => { ui.fs = parseInt(getComputedStyle(root).getPropertyValue('--fs'), 10) + delta; });
  }
  for (const b of all('[data-leading]')) b.onclick = () => updateType(() => { ui.lh = Number(b.dataset.leading); });
  for (const b of all('[data-paper]')) b.onclick = () => updateType(() => { chosenTheme = ui.theme = b.dataset.paper; write(themeKey, chosenTheme); });

  function tools(show) {
    $('tools').classList.toggle('open', show);
    $('mobile-menu').setAttribute('aria-expanded', show);
  }
  $('mobile-menu').onclick = () => { tools(!$('tools').classList.contains('open')); };
  function showDialog(dialog, trigger) {
    dialogTrigger = toolSheet.matches && trigger?.closest('#tools') ? $('mobile-menu') : trigger;
    if (audio && !audio.paused) setDetached(true);
    tools(false);
    dialog.showModal();
    if (dialog.id === 'toc-dialog') dialog.querySelector('[aria-current]').scrollIntoView({ block: 'center' });
  }
  for (const button of all('[data-dialog]')) button.onclick = () => {
    if (button.dataset.dialog === 'marks') renderMarks();
    showDialog($(button.dataset.dialog), button);
  };
  for (const dialog of all('dialog')) {
    dialog.querySelector('.dismiss').onclick = () => dialog.close();
    dialog.addEventListener('click', e => {
      if (e.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => {
      dialogTrigger?.focus({ preventScroll: true });
      linePainter?.refresh();
    });
  }
  const art = $('art'), artViewport = $('art-viewport'), artScale = $('art-scale');
  function zoomArt(zoom) {
    if (zoom) {
      const image = artViewport.querySelector('img');
      art.style.setProperty('--art-zoom-width', Math.max(image.naturalWidth, image.getBoundingClientRect().width * 2) + 'px');
    }
    art.dataset.zoomed = String(zoom);
    artScale.textContent = zoom ? '适应窗口' : '放大';
    artViewport.scrollTo(0, 0);
  }
  artScale.onclick = () => zoomArt(art.dataset.zoomed !== 'true');
  for (const image of all('figure img.illustration', reader)) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'zoom-image';
    button.setAttribute('aria-label', '放大插图 ' + image.alt);
    image.replaceWith(button); button.append(image);
    button.onclick = () => {
      const detail = artViewport.querySelector('img');
      detail.src = image.src; detail.alt = image.alt;
      art.querySelector('figcaption').textContent = image.closest('figure').querySelector('figcaption')?.textContent || image.alt;
      zoomArt(false);
      showDialog(art, button);
    };
  }
  reader.addEventListener('click', event => {
    const ref = event.target.closest('[data-note]');
    if (ref) {
      $('note').querySelector('.note-body').replaceChildren($('note-' + ref.dataset.note).content.cloneNode(true));
      showDialog($('note'), ref);
    } else if (!event.target.closest('button,a') && getSelection()?.isCollapsed) {
      const span = event.target.closest('.sg');
      const paragraph = lineFollow && paras[byId.get(event.target.closest('[data-anchor]')?.id)];
      if (player && !player.hidden && (paragraph || span)) {
        setDetached(false);
        seek(paragraph ? linePainter.timeAt(paragraph, event.clientY) : Number(span.dataset.t));
        play();
      } else if (toolSheet.matches) tools(!$('tools').classList.contains('open'));
    }
  });
  document.querySelector('.paper').addEventListener('click', e => {
    if (toolSheet.matches && e.target === e.currentTarget && getSelection()?.isCollapsed) tools(!$('tools').classList.contains('open'));
  });
  document.addEventListener('selectionchange', () => { if (audio && !audio.paused && !getSelection()?.isCollapsed) setDetached(true); });

  function paraAt(t) { return paras[Math.max(0, findLastIndex(paras, p => p.s <= t + .001))]; }
  function timeAtReadingPosition() {
    const id = locate().a;
    const paragraph = paras[byId.get(id)];
    if (paragraph) {
      if (lineFollow) return linePainter.timeAt(paragraph, readLine());
      const spans = paragraph.node.querySelectorAll('.sg');
      const index = Math.max(0, findLastIndex(spans, span => span.getBoundingClientRect().top <= readLine()));
      return paragraph.subs[index]?.[0] ?? paragraph.s;
    }
    const source = $(id);
    return (paras.find(p => source.compareDocumentPosition(p.node) & Node.DOCUMENT_POSITION_FOLLOWING) || paras.at(-1))?.s ?? 0;
  }
  function marks() { const value = read(prefix + 'marks', []); return Array.isArray(value) ? value : []; }
  function addMark() {
    const position = locate(), saved = marks();
    if (saved.some(m => m.c === data.chapter && m.a === position.a && Math.abs((m.r || 0) - position.r) < .05)) { toast('此处已有书签'); return; }
    const mark = { ...position, c: data.chapter, t: audioTime, x: $(position.a).textContent.trim().slice(0, 52) || '原书插图', ts: Date.now() };
    if (data.audioRevision) mark.audioRevision = data.audioRevision;
    saved.push(mark);
    write(prefix + 'marks', saved); renderMarks(); toast('已收藏当前位置');
  }
  function renderMarks() {
    const list = $('mark-list'); list.replaceChildren();
    const saved = marks();
    saved.forEach(m => {
      const chapter = data.toc.find(ch => ch.c === m.c);
      if (!chapter) return;
      const row = document.createElement('li'), open = document.createElement('a'), remove = document.createElement('button');
      open.className = 'mark-link';
      const params = new URLSearchParams();
      if (m.a) { params.set('anchor', m.a); params.set('r', Number(m.r) || 0); }
      else {
        params.set('time', Number(m.t) || 0);
        if (m.audioRevision) params.set('recording', m.audioRevision);
      }
      open.href = chapter.h + '?' + params;
      const name = document.createElement('small'); name.textContent = chapter.t;
      open.append(name, m.x || '朗读 ' + fmt(m.t));
      open.onclick = event => {
        if (m.c !== data.chapter) return;
        event.preventDefault(); $('marks').close();
        if (player && !player.hidden) setDetached(true);
        restore(m.a ? m : { a: paraAt(recordingTime(m.t, m.audioRevision))?.id }); persist();
      };
      remove.className = 'remove-mark'; remove.textContent = '移除'; remove.setAttribute('aria-label', '移除书签 ' + chapter.t);
      remove.onclick = () => { const fresh = marks(); const at = fresh.findIndex(x => x.ts === m.ts && x.c === m.c && x.t === m.t); if (at >= 0) fresh.splice(at, 1); write(prefix + 'marks', fresh); renderMarks(); $('add-mark').focus(); };
      row.append(open, remove); list.prepend(row);
    });
    if (!list.children.length) { const empty = document.createElement('li'); empty.className = 'empty-marks'; empty.textContent = '这本书还没有书签。'; list.append(empty); }
  }
  $('add-mark').onclick = addMark;

  function makeLinePainter() {
    const highlight = document.createElement('span');
    highlight.id = 'line-highlight';
    highlight.hidden = true;
    highlight.setAttribute('aria-hidden', 'true');
    reader.prepend(highlight);
    document.body.classList.add('line-audio');
    let layouts = new WeakMap();
    let visibleLine, visibleParagraph;
    let frame = 0;

    function layoutFor(paragraph) {
      const cached = layouts.get(paragraph.node);
      if (cached) return cached;
      const range = document.createRange();
      const walker = document.createTreeWalker(paragraph.node, NodeFilter.SHOW_TEXT, {
        acceptNode: text => text.parentElement.closest('a,button,template,script,style')
          ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
      });
      const top = paragraph.node.getBoundingClientRect().top;
      const nodes = [], fragments = [];
      let offset = 0;
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.length) continue;
        nodes.push({ node, offset });
        offset += node.length;
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width && rect.height) {
            fragments.push({ top: rect.top - top, bottom: rect.bottom - top, left: rect.left, right: rect.right });
          }
        }
      }
      const lines = [];
      for (const rect of fragments.sort((a, b) => a.top - b.top)) {
        const line = lines.at(-1);
        if (line && Math.min(line.bottom, rect.bottom) - rect.top > Math.min(line.bottom-line.top, rect.bottom-rect.top) / 2) {
          line.bottom = Math.max(line.bottom, rect.bottom);
          line.left = Math.min(line.left, rect.left);
          line.right = Math.max(line.right, rect.right);
        } else lines.push(rect);
      }
      const result = { range, nodes, lines, cues: new Map() };
      layouts.set(paragraph.node, result);
      return result;
    }
    const midpoint = line => (line.top + line.bottom) / 2;
    function nearLine(lines, y) {
      const before = findLastIndex(lines, line => midpoint(line) <= y);
      if (before < 0) return lines[0];
      const after = lines[before + 1];
      return after && midpoint(after) - y < y - midpoint(lines[before]) ? after : lines[before];
    }
    function lineForCue(paragraph, layout, index) {
      if (layout.cues.has(index)) return layout.cues.get(index);
      const [start, end] = paragraph.words[index];
      const { nodes, lines, range } = layout;
      const entry = nodes[findLastIndex(nodes, item => item.offset <= start)];
      if (!entry) return undefined;
      range.setStart(entry.node, start - entry.offset);
      range.setEnd(entry.node, Math.min(entry.node.length, end - entry.offset));
      const rect = Array.from(range.getClientRects()).find(box => box.width && box.height);
      const line = rect && nearLine(lines, midpoint(rect) - paragraph.node.getBoundingClientRect().top);
      layout.cues.set(index, line);
      return line;
    }
    function timeAt(paragraph, y) {
      if (!paragraph.words.length) return paragraph.s;
      const layout = layoutFor(paragraph);
      const target = nearLine(layout.lines, y - paragraph.node.getBoundingClientRect().top);
      if (!target) return paragraph.s;
      const before = findLastIndex(paragraph.words, (_, index) => lineForCue(paragraph, layout, index)?.top < target.top);
      return (paragraph.words[before + 1] ?? paragraph.words.at(-1))[2];
    }
    function isFollowing() { return !player.hidden && following && !detached; }
    function clear() {
      highlight.hidden = true;
      visibleLine = visibleParagraph = null;
      cancelAnimationFrame(frame);
      frame = 0;
    }
    function paint(time, force = false) {
      if (player.hidden) return;
      const at = Math.max(0, findLastIndex(paras, p => (p.words[0]?.[2] ?? p.s) <= time + .001));
      const paragraph = paras[at];
      if (!paragraph) return;
      const layout = layoutFor(paragraph);
      const index = Math.max(0, findLastIndex(paragraph.words, word => word[2] <= time + .001));
      const line = paragraph.words.length ? lineForCue(paragraph, layout, index) : layout.lines[0];
      if (!force && line === visibleLine && paragraph === visibleParagraph) return;
      if (!line && !layout.fallback) {
        const box = paragraph.node.getBoundingClientRect();
        layout.fallback = {top: 0, bottom: box.height, left: box.left, right: box.right};
      }
      const position = line || layout.fallback;
      visibleLine = line; visibleParagraph = paragraph;
      if (active !== paragraph.node) {
        active?.classList.remove('playing');
        active = paragraph.node;
        active.classList.add('playing');
      }
      const top = paragraph.node.getBoundingClientRect().top;
      const origin = reader.getBoundingClientRect();
      Object.assign(highlight.style, {
        top: `${top + position.top - origin.top}px`, left: `${position.left - origin.left}px`,
        width: `${position.right - position.left}px`, height: `${position.bottom - position.top}px`,
      });
      highlight.hidden = false;
      if (isFollowing() && !document.querySelector('dialog[open]')) {
        const center = (head.getBoundingClientRect().bottom + player.getBoundingClientRect().top) / 2;
        const delta = top + midpoint(position) - center;
        if (Math.abs(delta) > .75) moveTo(window.scrollY + delta);
      }
    }
    function refresh() {
      layouts = new WeakMap();
      paint(audioTime, true);
    }
    function tick() {
      frame = 0;
      if (audio.paused || player.hidden) return;
      if (!audio.seeking && audio.readyState >= 2) paint(audio.currentTime);
      frame = requestAnimationFrame(tick);
    }
    audio.addEventListener('playing', () => { if (!frame) frame = requestAnimationFrame(tick); });
    const layoutObserver = new ResizeObserver(refresh);
    layoutObserver.observe(reader);
    layoutObserver.observe(player);
    document.fonts?.ready.then(refresh);
    return { paint, timeAt, refresh, clear, following: isFollowing };
  }

  function focusAudio(force = false) {
    const node = activeSpan || active || (force && paraAt(audioTime)?.node);
    if (!node || document.querySelector('dialog[open]')) return;
    const box = node.getBoundingClientRect();
    const bottom = player.getBoundingClientRect().top;
    if (force || box.bottom < readLine() || box.top > bottom - 36) moveTo(window.scrollY + box.top - Math.max(readLine(), window.innerHeight * .25));
  }
  function paintAudio(forceLine = false) {
    if (!audio || player.hidden) return;
    if (lineFollow) linePainter.paint(audioTime, forceLine);
    else paintLegacyHighlight();
    if (!scrubbing) { bar.value = audioTime; displayTime(audioTime); }
  }
  function paintLegacyHighlight() {
    const p = paraAt(audioTime);
    const node = p && audioTime >= p.s - .002 && audioTime <= p.e + .002 ? p.node : null;
    const spanIndex = node ? Math.max(0, findLastIndex(p.subs, s => s[0] <= audioTime + .001)) : -1;
    const span = node?.querySelectorAll('.sg')[spanIndex] || null;
    if (node !== active) { active?.classList.remove('playing'); node?.classList.add('playing'); active = node; }
    if (span !== activeSpan) { activeSpan?.classList.remove('on'); span?.classList.add('on'); activeSpan = span; }
    if (!detached && !audio.paused) {
      if (following) focusAudio();
      else if (span) {
        const rect = span.getBoundingClientRect();
        if (rect.bottom < readLine() || rect.top > player.getBoundingClientRect().top) setDetached(true);
      }
    }
  }
  function setLineFollowing() {
    following = ui.follow = $('follow').checked = true;
    write(prefix + 'ui', ui);
  }
  function returnToAudio() {
    returnAfterSeek = false;
    if (audio.readyState >= 1) audioTime = audio.currentTime;
    setDetached(false);
    if (lineFollow) setLineFollowing();
    paintAudio(true);
    if (!lineFollow) focusAudio(true);
    queueSave();
  }
  function displayTime(t) {
    $('t-cur').textContent = fmt(t); $('t-rem').textContent = '−' + fmt(bar.max - t);
    bar.setAttribute('aria-valuetext', fmt(t) + '，本章 ' + fmt(Number(bar.max)));
  }
  function seek(value) {
    audioTime = clamp(value, 0, Number(bar.max));
    if (audio.readyState >= 1) { pendingTime = null; audio.currentTime = audioTime; }
    else pendingTime = audioTime;
    paintAudio(true); queueSave();
  }
  function play() { audio.play().catch(() => { toast(audio.error ? '音频暂时无法载入' : '请轻点播放继续听书'); }); }
  function setListening(enabled) {
    if (!lineFollow) { document.body.classList.toggle('listening', enabled); return; }
    const scroll = window.scrollY;
    const before = anchors[0].getBoundingClientRect().top + scroll;
    document.body.classList.toggle('listening', enabled);
    const after = anchors[0].getBoundingClientRect().top + window.scrollY;
    moveTo(scroll + after - before);
  }
  function openPlayer(t) {
    tools(false); player.hidden = false; setListening(true); $('listen').setAttribute('aria-pressed', 'true');
    if (!audio.hasAttribute('src') || audio.error) { audio.preload = 'metadata'; audio.src = data.audio; audio.load(); }
    seek(t); play();
  }
  function closePlayer() {
    returnAfterSeek = false;
    audio.pause(); player.hidden = true; setListening(false); $('listen').setAttribute('aria-pressed', 'false');
    linePainter?.clear();
    active?.classList.remove('playing'); activeSpan?.classList.remove('on'); active = activeSpan = null; setDetached(false);
    (toolSheet.matches ? $('mobile-menu') : $('listen')).focus({ preventScroll: true });
  }
  function step(direction) {
    const index = findLastIndex(times, t => t <= audioTime + .05);
    const target = times[clamp(index + direction, 0, times.length - 1)];
    if (target != null) { seek(target); if (!lineFollow && !detached) focusAudio(true); }
  }
  function installAudio() {
    bar.max = data.duration;
    audio.playbackRate = rate; $('btn-rate').textContent = rate + '×';
    $('listen').onclick = () => {
      if (!player.hidden) { tools(false); $('btn-play').focus(); return; }
      const t = audioTime || timeAtReadingPosition();
      const p = paraAt(t), box = p?.node.getBoundingClientRect();
      setDetached(!lineFollow && !!box && (box.bottom < readLine() || box.top > window.innerHeight - 80));
      openPlayer(t);
    };
    $('btn-play').onclick = () => { if (audio.paused) play(); else audio.pause(); };
    $('close-player').onclick = closePlayer;
    $('btn-prev').onclick = () => step(-1); $('btn-next').onclick = () => step(1);
    const returnAudio = $('return-audio');
    returnAudio.disabled = !paras.length;
    $('sync-actions').hidden = false;
    setDetached(false);
    returnAudio.onclick = () => {
      if (!audio.error && (pendingTime !== null || audio.seeking)) {
        returnAfterSeek = true;
        return;
      }
      returnToAudio();
    };
    playHere.onclick = () => { setDetached(false); seek(timeAtReadingPosition()); play(); };
    $('btn-rate').onclick = () => {
      const speeds = [.75, 1, 1.25, 1.5, 1.75, 2];
      rate = speeds[(speeds.indexOf(rate) + 1) % speeds.length];
      audio.playbackRate = rate; $('btn-rate').textContent = rate + '×'; write(prefix + 'rate', rate);
    };
    $('follow').onchange = e => {
      following = ui.follow = e.target.checked;
      if (lineFollow && following) { setDetached(false); paintAudio(true); }
      write(prefix + 'ui', ui);
    };
    $('auto-next').onchange = e => { autoNext = e.target.checked; write(prefix + 'autonext', autoNext); };
    bar.addEventListener('input', () => { scrubbing = true; displayTime(Number(bar.value)); });
    bar.addEventListener('change', () => { scrubbing = false; seek(Number(bar.value)); });
    bar.addEventListener('pointercancel', () => { scrubbing = false; paintAudio(); });
    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration)) bar.max = audio.duration;
      audio.playbackRate = rate; if (pendingTime !== null) seek(pendingTime);
      if (returnAfterSeek && !audio.seeking) returnToAudio();
    });
    audio.addEventListener('seeked', () => {
      if (returnAfterSeek && !audio.seeking) returnToAudio();
      else if (lineFollow && pendingTime === null) { audioTime = audio.currentTime; paintAudio(true); }
    });
    audio.addEventListener('timeupdate', () => { if (pendingTime === null && audio.readyState >= 1) audioTime = audio.currentTime; paintAudio(); queueSave(); });
    for (const name of ['play', 'pause']) audio.addEventListener(name, () => {
      $('btn-play').setAttribute('aria-label', audio.paused ? '播放' : '暂停'); setIcon($('btn-play'), audio.paused ? 'play' : 'pause');
      if (audio.paused && pendingTime === null && audio.readyState >= 1) {
        audioTime = audio.currentTime;
        if (lineFollow) paintAudio();
        persist();
      }
    });
    audio.addEventListener('error', () => {
      returnAfterSeek = false;
      toast('无法载入本章音频，请重新打开听书或刷新页面。');
    });
    audio.addEventListener('ended', () => {
      const next = data.toc[data.toc.findIndex(e => e.c === data.chapter) + 1];
      if (!autoNext || !next?.has) return;
      // An open note or an independent reading position belongs to the reader. Keep it in place.
      if (detached || document.querySelector('dialog[open]')) { toast('本章朗读结束'); return; }
      persist(); navigating = true;
      write(prefix + 'continue', next.c, 'sessionStorage'); location.assign(next.h);
    });
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('tools').classList.contains('open')) { tools(false); $('mobile-menu').focus(); }
    if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]') || e.target.closest('input,button,a,textarea,select,[contenteditable]')) return;
    if (e.key.toLowerCase() === 'b') addMark();
    if (!audio) return;
    if (e.code === 'Space') { e.preventDefault(); if (player.hidden) $('listen').click(); else $('btn-play').click(); }
    if (e.key.toLowerCase() === 'f') { $('follow').click(); toast(following ? '已开启跟随朗读' : '已关闭跟随朗读'); }
    if (!player.hidden && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); }
  });
  applyUI();
  if (lineFollow) linePainter = makeLinePainter();
  if (audio) installAudio();
  const params = new URLSearchParams(location.search);
  const hash = location.hash.slice(1);
  const nextAudio = read(prefix + 'continue', null, 'sessionStorage') === data.chapter && audio;
  const saved = old.a ? old : audioTime ? { a: paraAt(audioTime)?.id } : null;
  let destination = saved;
  if (nextAudio) destination = { a: anchors[0].id, top: true };
  else if (params.has('anchor')) destination = { a: params.get('anchor'), r: Number(params.get('r')) || 0 };
  else if (params.has('time')) destination = { a: paraAt(recordingTime(params.get('time'), params.get('recording')))?.id };
  else if (hash) destination = { a: hash };
  restore(destination);
  if (params.has('anchor') || params.has('time') || hash && $(hash)) {
    const clean = new URL(location.href);
    clean.hash = ''; clean.search = '';
    history.replaceState(null, '', clean.href);
  }
  lastAnchor = locate(); progress(); persist();
  if (nextAudio) { write(prefix + 'continue', null, 'sessionStorage'); openPlayer(0); }
})();
