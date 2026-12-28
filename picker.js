// The picking screen: all photos on the left, selected ones on the right.
const Picker = (() => {
  const photos = new Map();        // id -> {id, name, src, full, seq, el}
  let picked = [], n = 0, key = '', send = null, owner = false, empty = '';

  const recall = () => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
  const remember = () => { try { localStorage.setItem(key, JSON.stringify({ ...recall(), picked, name: $('who').value })); } catch {} };

  function status() {
    const c = picked.length;
    $('count').textContent = `${c} / ${n}`;
    $('left').textContent = !n ? empty : c > n ? `${c - n} too many` : c === n ? 'All picked' : `${n - c} to go`;
    $('rest').textContent = many(photos.size - c, 'photo');
    $('clear').disabled = !c;
    $('sendBtn').disabled = !n || c !== n;
    $('pool').querySelectorAll('.slot').forEach(e => e.remove());
    for (let i = c; i < Math.min(n, c + 60); i++) $('pool').append(el('div', { className: 'slot' }));
  }
  function place(p) {
    if (picked.includes(p.id)) return $('pool').insertBefore(p.el, $('pool').querySelector('.slot'));
    const grid = $('grid'), last = grid.lastElementChild;
    let after = null;
    if (last && photos.get(last.dataset.id).seq > p.seq) for (const e of grid.children) if (photos.get(e.dataset.id).seq > p.seq) { after = e; break; }
    grid.insertBefore(p.el, after);
  }
  const label = p => p.el.firstChild.setAttribute('aria-label', `${p.name}, ${picked.includes(p.id) ? 'Remove' : 'Select'}`);
  function move(id, want = !picked.includes(id)) {
    if (want === picked.includes(id)) return true;
    if (want && picked.length >= n) { say(`You already have ${n}. Remove one first.`); return false; }
    picked = want ? [...picked, id] : picked.filter(x => x !== id);
    const p = photos.get(id);
    place(p); status(); remember(); label(p);
    if (want) p.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }
  function show(p) {
    p.el = el('figure', { className: 'tile' });
    p.el.dataset.id = p.id;
    p.el.innerHTML = '<button class="pick"><img alt="" draggable="false" loading="lazy"></button><button class="zoom" aria-label="View larger"><svg viewBox="0 0 18 18"><circle cx="7.5" cy="7.5" r="5"/><path d="m11.5 11.5 5 5"/></svg></button>';
    const im = p.el.querySelector('img');
    im.onload = () => p.el.style.setProperty('--r', im.naturalWidth / im.naturalHeight);
    im.src = p.src;
    photos.set(p.id, p); label(p); place(p);
  }

  // Row height (--h) near the size in style.css (--row) at which portrait photos fill a row exactly.
  // Without this, full rows would stretch and a short last row would look smaller.
  const fit = new ResizeObserver(list => {
    for (const { target, contentRect: { width } } of list) {
      const css = getComputedStyle(target), gap = parseFloat(css.columnGap), row = parseFloat(css.getPropertyValue('--row'));
      if (!width) continue;
      const across = Math.max(1, Math.floor((width + gap) / (row * 2 / 3 + gap)));
      target.style.setProperty('--h', `${((width - gap * (across - 1)) / across - .1) * 1.5}px`);
    }
  });
  fit.observe($('grid')); fit.observe($('pool'));

  /* ---------- Click and drag (mouse: at once, touch: long press) ---------- */
  let d = null, justDragged = false;
  const zone = (x, y) => document.elementFromPoint(x, y)?.closest('#from,#to');
  function lift() {
    d.on = true; d.el.classList.add('lift');
    d.ghost = el('img', { id: 'ghost', src: photos.get(d.id).src });
    document.body.append(d.ghost); follow();
  }
  function follow() {
    d.ghost.style.transform = `translate(${d.x}px,${d.y}px) translate(-50%,-50%) rotate(3deg)`;
    const z = zone(d.x, d.y);
    for (const i of ['from', 'to']) $(i).classList.toggle('over', z === $(i) && z !== d.home);
  }
  function drop(ok) {
    if (!d) return;
    clearTimeout(d.t);
    if (d.on) {
      const z = zone(d.x, d.y);
      d.ghost.remove(); d.el.classList.remove('lift');
      $('from').classList.remove('over'); $('to').classList.remove('over');
      if (ok && z && z !== d.home) move(d.id, z === $('to'));
      justDragged = true; setTimeout(() => justDragged = false, 50);
    }
    d = null;
  }
  document.addEventListener('pointerdown', e => {
    const t = e.target.closest('.tile');
    if (!t || e.button || d) return;
    d = { el: t, id: t.dataset.id, home: t.closest('#from,#to'), x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, pid: e.pointerId, touch: e.pointerType === 'touch' };
    if (d.touch) d.t = setTimeout(lift, 280);
  });
  document.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.pid) return;
    d.x = e.clientX; d.y = e.clientY;
    if (d.on) follow();
    else if (Math.hypot(d.x - d.x0, d.y - d.y0) > 7) { if (d.touch) { clearTimeout(d.t); d = null; } else lift(); }
  });
  document.addEventListener('pointerup', e => { if (d && e.pointerId === d.pid) drop(true); });
  document.addEventListener('pointercancel', e => { if (d && e.pointerId === d.pid) drop(false); });
  document.addEventListener('touchmove', e => { if (d?.on) e.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', e => { if (d?.touch) e.preventDefault(); });
  document.addEventListener('click', e => {
    const t = e.target.closest('.tile');
    if (!t || justDragged) return;
    if (e.target.closest('.zoom')) return enlarge(t.dataset.id);
    const next = t.nextElementSibling;
    if (move(t.dataset.id) && !e.detail) next?.querySelector('.pick')?.focus();
  });

  /* ---------- Larger view ---------- */
  let cur;
  function enlarge(id) {
    cur = id;
    const p = photos.get(id);
    $('big').src = p.full; $('big').alt = p.name;
    $('toggle').textContent = picked.includes(id) ? 'Remove' : 'Select';
    if (!$('view').open) $('view').showModal();
  }
  const step = k => { const a = [...photos.values()].sort((x, y) => x.seq - y.seq).map(p => p.id); enlarge(a[(a.indexOf(cur) + k + a.length) % a.length]); };
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('close').onclick = () => $('view').close();
  $('toggle').onclick = () => { if (move(cur)) enlarge(cur); };
  $('view').onkeydown = e => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); };

  /* ---------- Clear and send ---------- */
  $('clear').onclick = () => { const old = picked; picked = []; old.forEach(i => { place(photos.get(i)); label(photos.get(i)); }); status(); remember(); };
  $('who').onchange = remember;
  $('send').onsubmit = async e => {
    e.preventDefault();
    const name = owner ? 'Me' : $('who').value.trim();
    if (!name) return say('Add your name first.');
    if (picked.length !== n) return;
    const b = $('sendBtn'), text = b.textContent;
    b.disabled = true; b.textContent = owner ? 'Saving' : 'Sending';
    try { remember(); await send(name, picked); say(owner ? 'Saved. You can find them under Replies.' : 'Sent. You can change your picks and send again.'); }
    catch (err) {
      say({ album_closed: owner ? 'The link is closed. Reopen it under Share to save your picks.' : 'This album is closed now, so your picks were not sent.',
        bad_picks: 'The album has changed. Reload the page and check your picks.',
        album_full: 'This album cannot take more replies.' }[err.message] || 'Not sent. Check your connection and try again.');
    }
    b.textContent = text; status();
  };

  function close() {
    drop(false);
    if ($('view').open) $('view').close();
    photos.clear(); picked = [];
    $('grid').replaceChildren(); $('pool').replaceChildren();
    $('pick').hidden = true;
  }
  // album: {token, n, photos: [{id, name, src, full}], saved?: ids, owner, empty?: text without photos, send(name, ids)}
  function open(album) {
    close();
    ({ owner, send, empty = 'Add photos under Settings.' } = album);
    $('send').hidden = !album.photos.length;
    n = Math.min(album.n, album.photos.length);
    key = 'photo-picker:' + album.token;
    const old = recall(), ids = new Set(album.photos.map(p => p.id));
    picked = (old.picked || album.saved || []).filter(i => ids.has(i));
    $('who').value = old.name || ''; $('who').hidden = owner;
    $('sendBtn').textContent = owner ? 'Save picks' : 'Send picks';
    const rows = new Map(album.photos.map((p, i) => [p.id, { ...p, seq: i }]));
    for (const i of picked) show(rows.get(i));
    for (const p of rows.values()) if (!photos.has(p.id)) show(p);
    $('pick').hidden = false;
    status();
  }
  return { open, close, setN(v) { n = Math.min(v, photos.size); status(); } };
})();
