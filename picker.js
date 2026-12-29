// The screen for selecting photos: all of them on the left, copies of the selected ones on the right.
const Picker = (() => {
  const photos = new Map();        // id -> {id, name, src, full, el: tile on the left, copy: tile on the right}, in album order
  let selected = [], n = 0, key = '', send = null, owner = false, empty = '', saveGoal = null, suggest = null, vote = null, sendHeart = null, live = null;
  let order = [], label = '';      // ids as shown on the left, and what they are sorted by

  const recall = () => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
  const remember = () => { try { localStorage.setItem(key, JSON.stringify({ ...recall(), picked: selected, ...(owner ? {} : { name: $('who').value }) })); } catch {} };

  function status() {
    const c = selected.length;
    $('got').textContent = c; $('want').textContent = n;
    if (document.activeElement !== $('goal')) showGoal(n);
    $('left').textContent = !n ? empty : c > n ? `${c - n} too many` : c === n ? 'All selected' : `${n - c} to go`;
    $('rest').textContent = many(photos.size, 'photo') + (label && ` · ${label}`);
    $('clear').disabled = !c;
    $('sendBtn').disabled = $('voteBtn').disabled = !n || c !== n;
    if (c !== n) askName(false);
    $('pool').querySelectorAll('.slot').forEach(e => e.remove());
    for (let i = c; i < Math.min(n, c + 60); i++) $('pool').append(el('div', { className: 'slot' }));
  }
  // The owner names a pick when saving it: the first press shows the field, the second one saves.
  function askName(on) {
    if (!owner) return;
    $('who').hidden = !on; $('voteBtn').hidden = on || !vote; $('heartBtn').hidden = on || !sendHeart;
    $('sendBtn').textContent = on ? 'Save' : 'Save pick';
    if (on) { $('who').value = suggest(); $('who').select(); }
  }
  $('who').onkeydown = e => { if (owner && e.key === 'Escape') askName(false); };

  // The owner changes how many to select by typing over the number.
  const showGoal = v => { $('goal').value = v; $('goal').style.width = `${Math.max(1, String(v).length)}ch`; };
  $('goal').onfocus = () => $('goal').select();
  $('goal').oninput = () => showGoal($('goal').value.replace(/\D/g, ''));
  $('goal').onkeydown = e => {
    if (e.key === 'Escape') showGoal(n);
    if (e.key === 'Escape' || e.key === 'Enter') $('goal').blur();
  };
  $('goal').onblur = guard(async () => {
    const typed = +$('goal').value, old = n, album = key, v = Math.min(typed, photos.size) || n;
    showGoal(v);
    if (typed > photos.size) say(`There are only ${photos.size} photos.`);
    if (v === old) return;
    n = v; status();
    try { await saveGoal(v); }
    catch (e) { if (album === key) { n = old; status(); } throw e; }
  });

  function tile(p) {
    const t = el('figure', { className: 'tile' });
    t.dataset.id = p.id;
    t.innerHTML = '<button class="pick"><img alt="" draggable="false" loading="lazy"></button><button class="zoom" aria-label="View larger"><svg viewBox="0 0 18 18"><circle cx="7.5" cy="7.5" r="5"/><path d="m11.5 11.5 5 5"/></svg></button>';
    const im = t.querySelector('img');
    im.onload = () => t.style.setProperty('--r', im.naturalWidth / im.naturalHeight);
    im.src = p.src;
    return t;
  }
  // Marks the photo on the left and adds or removes its copy on the right.
  function mark(p) {
    const on = selected.includes(p.id);
    p.el.classList.toggle('on', on);
    p.el.firstChild.setAttribute('aria-pressed', on);
    if (on && !p.copy) {
      p.copy = tile(p);
      p.copy.style.setProperty('--r', p.el.style.getPropertyValue('--r') || 2 / 3);   // right shape at once
      p.copy.firstChild.setAttribute('aria-label', `Remove ${p.name}`);
      $('pool').insertBefore(p.copy, $('pool').querySelector('.slot'));
    } else if (!on && p.copy) { p.copy.remove(); p.copy = null; }
  }
  // Motion: a selected photo pops into its place, a removed one shrinks away.
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  function popIn(p) {
    p.copy.animate([{ transform: 'scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'ease-out' });
    for (const pseudoElement of ['::before', '::after']) p.el.firstChild.animate([{ scale: 0 }, { scale: 1.2, offset: .7 }, { scale: 1 }], { duration: 220, easing: 'ease-out', pseudoElement });
  }
  function shrinkAway(p, box) {      // the real copy is already gone, so this is a picture of it
    const im = el('img', { className: 'gone', src: p.src, alt: '' });
    Object.assign(im.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    document.body.append(im);
    im.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(.8)', opacity: 0 }], { duration: 160, easing: 'ease-in' }).onfinish = () => im.remove();
  }

  // Photos slide to their new places when the order changes. Only those in sight move, and from no farther than just outside the panel,
  // so that a photo from the end of a long album does not race past.
  let slides = [];
  function slide(reorder) {
    const box = $('grid').getBoundingClientRect(), all = [...photos.values()], places = () => all.map(p => p.el.getBoundingClientRect());
    const still = calm.matches || $('view').open || !box.height, from = still || places();   // places on the way, if the last slide is not over
    slides.forEach(a => a.cancel()); slides = [];
    reorder();
    if (still) return;
    const to = places(), seen = r => r.bottom > box.top && r.top < box.bottom;
    const near = r => Math.max(box.top - r.height, Math.min(r.top, box.bottom));
    all.forEach((p, i) => {
      const a = from[i], b = to[i];
      if (!seen(a) && !seen(b) || Math.hypot(a.left - b.left, a.top - b.top) < 1) return;
      const zIndex = p.voters ? 1 : 0;   // photos with votes pass over the others
      slides.push(p.el.animate([{ transform: `translate(${a.left - b.left}px,${near(a) - b.top}px)`, zIndex }, { transform: `translate(0,${near(b) - b.top}px)`, zIndex }],
        { duration: 320, easing: 'cubic-bezier(.3,0,.1,1)' }));
    });
  }

  function move(id, want = !selected.includes(id), motion = true) {
    if (want === selected.includes(id)) return true;
    if (want && selected.length >= n) { say(`You already have ${n}. Remove one first.`); return false; }
    selected = want ? [...selected, id] : selected.filter(x => x !== id);
    const p = photos.get(id);
    motion &&= !calm.matches && !$('view').open;
    const box = !want && p.copy.getBoundingClientRect();
    mark(p); status(); remember();
    p.copy?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (motion && want) popIn(p);
    if (motion && box) shrinkAway(p, box);
    return true;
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
      if (ok && z && z !== d.home) move(d.id, z === $('to'), false);
      justDragged = true; setTimeout(() => justDragged = false, 50);
    }
    d = null;
  }
  document.addEventListener('pointerdown', e => {
    const t = e.target.closest('.tile');
    if (!t || e.button || d || hearting) return;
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
  let last = null;                 // the previous click, to tell a double click
  document.addEventListener('click', e => {
    if (justDragged || $('view').open) return;
    if (hearting && e.target.closest('.pick')) { last = null; return tap(e.target.closest('.tile'), e.target.closest('.tile').dataset.id, e); }
    // The first click has already selected or removed the photo, so a double click undoes that and opens it.
    if (last && e.detail && e.timeStamp - last.time < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 8) {
      const { id, before, side } = last;
      last = null; restore(before);
      return view(id, side);
    }
    last = null;
    const t = e.target.closest('.tile');
    if (!t) return;
    if (e.target.closest('.zoom')) return view(t.dataset.id, t.parentElement);
    if (e.detail) last = { id: t.dataset.id, before: selected, side: t.parentElement, time: e.timeStamp, x: e.clientX, y: e.clientY };
    const next = t.parentElement === $('pool') && t.nextElementSibling;
    if (move(t.dataset.id) && !e.detail && next) next.querySelector('.pick')?.focus();   // keyboard: the removed copy had the focus
  });
  function restore(before) {
    if (before === selected) return;
    const all = new Set([...selected, ...before]);
    selected = before;
    all.forEach(i => mark(photos.get(i)));
    for (const i of selected) $('pool').insertBefore(photos.get(i).copy, $('pool').querySelector('.slot'));   // same order as before
    status(); remember();
  }

  /* ---------- Larger view ---------- */
  let cur, tour = [], side;      // the photo shown, the ids to step through, and the panel it was opened from
  const at = k => photos.get(tour[(tour.indexOf(cur) + k + tour.length) % tour.length]);
  // Opened from Selected, it stays within the photos selected at that moment, so a removed one can be selected again.
  function view(id, panel) {
    side = panel;
    tour = side === $('pool') ? [...selected] : order;
    enlarge(id);
  }
  function enlarge(id) {
    cur = id;
    const p = photos.get(id), on = selected.includes(id);
    if ($('big').getAttribute('src') !== p.full) $('big').src = p.full;
    $('big').alt = p.name;
    $('view').classList.toggle('on', on);
    $('view').classList.toggle('named', !!label);   // keeps room for the names, so that the photo does not jump between steps
    $('names').hidden = !p.voters;
    $('names').replaceChildren(...(p.voters || []).map(v => el('li', { textContent: v })));
    $('names').scrollTop = 0;
    $('toggle').textContent = on ? 'Remove' : 'Select';
    if (!$('view').open) { if ($('msg').matches(':popover-open')) $('msg').hidePopover(); $('view').showModal(); $('view').focus(); }
    for (const k of [1, -1]) new Image().src = at(k).full;   // so that the neighbors open at once
  }
  // The names start at the top of the photo and take up to its height.
  const beside = new ResizeObserver(() => Object.assign($('names').style, { marginTop: `${$('big').offsetTop - $('shot').offsetTop}px`, maxHeight: `${$('big').offsetHeight}px` }));
  beside.observe($('big')); beside.observe($('shot'));
  const step = k => enlarge(at(k).id);
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('toggle').onclick = () => { if (move(cur)) enlarge(cur); };
  $('view').onclick = e => {
    if (hearting && e.target === $('big')) return tap($('big'), cur, e);
    if (!e.target.closest('button,img,#names')) return $('view').close();
    if (e.detail) $('view').focus();   // keep the focus ring for people who tab to the buttons
  };
  $('view').onclose = () => { $('big').removeAttribute('src'); const p = photos.get(cur); (side === $('pool') ? p?.copy : p?.el)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
  document.addEventListener('keydown', e => {
    if (!$('view').open) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); $('view').focus(); step(e.key === 'ArrowLeft' ? -1 : 1); }
    if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); if (!e.repeat) $('toggle').click(); }
  });

  /* ---------- Hearts ---------- */
  // While the heart button is on, clicking a photo sends a heart instead of selecting it.
  let hearting = false;
  function heartMode(on) {
    hearting = on;
    $('heartBtn').ariaPressed = String(on);
    $('pick').classList.toggle('hearting', on); $('view').classList.toggle('hearting', on);
  }
  $('heartBtn').onclick = () => {
    heartMode(!hearting);
    if (hearting && !live()) say('Not connected right now, so only you will see your hearts.');
  };
  function tap(target, id, e) {
    const r = target.getBoundingClientRect();
    const [x, y] = e.detail ? [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] : [.5, .5];   // keyboard: the middle
    float(r.left + x * r.width, r.top + y * r.height);
    sendHeart(id, x, y);
  }
  // One glossy heart in a random color, swaying up from this point of the window.
  const colors = [['#ff9dba', '#ff3b6b', '#d3124c'], ['#ff9a8f', '#ff3a3a', '#c20f2f'], ['#ffb3ec', '#f743b8', '#b8148a'], ['#e0b0ff', '#a855f7', '#6d28d9'], ['#ffd9a8', '#ff8a5c', '#f0466a']];
  $('shades').innerHTML = colors.map((c, i) => `<radialGradient id="shade${i}" cx=".35" cy=".25" r=".9">${c.map((k, j) => `<stop offset="${j / 2}" stop-color="${k}"/>`).join('')}</radialGradient>`).join('');
  function float(x, y) {
    if (document.querySelectorAll('.heart').length >= 40) return;
    const h = $('heartBtn').firstElementChild.cloneNode(true), size = 40 + Math.random() * 10, way = Math.random() < .5 ? -1 : 1, sway = way * (15 + Math.random() * 8);
    h.setAttribute('class', 'heart');
    h.firstElementChild.setAttribute('fill', `url(#shade${Math.floor(Math.random() * colors.length)})`);
    h.insertAdjacentHTML('beforeend', '<path class="shine" d="M5.6 9.2c.1-1.9 1.3-3 2.9-3.1"/>');
    Object.assign(h.style, { left: `${x - size / 2}px`, top: `${y - size / 2}px`, width: `${size}px`, height: `${size}px` });
    ($('view').open ? $('view') : document.body).append(h);
    const at = (dx, dy, more, opacity, offset) => ({ transform: `translate(${dx * sway}px,${dy}px) ${more}`, opacity, offset });
    h.animate(calm.matches ? [{ opacity: .8 }, { opacity: 0 }] : [
      at(0, 0, 'scale(0)', .8, 0),
      at(.3, -14, 'scale(1.25)', .8, .12),
      at(.6, -30, 'scale(1)', .8, .2),
      at(1, -74, `rotate(${sway * .7}deg)`, .8, .45),
      at(-.8, -131, `rotate(${-sway * .7}deg)`, .8, .74),
      at(.3, -175, 'scale(.8)', 0, 1)], { duration: 1200 }).onfinish = () => h.remove();
  }
  // The edge of Photos that is nearer to the photo glows for a second. More hearts keep it glowing.
  function glow(edge) {
    const g = $(edge), [now] = g.getAnimations();
    if (edge === 'above') g.style.top = `${$('grid').offsetTop}px`;
    if (now) { now.currentTime = Math.min(now.currentTime, 300); return; }
    g.animate([{ opacity: 0 }, { opacity: 1, offset: .25 }, { opacity: 1, offset: .5 }, { opacity: 0 }], { duration: 1200 });
  }
  // A heart from someone else, at x and y (0 to 1) on the photo.
  function heart(id, x, y) {
    const p = photos.get(id), part = v => v >= 0 && v <= 1 ? v : .5;
    if (!p || document.hidden) return;
    const open = $('view').open, r = (open ? $('big') : p.el).getBoundingClientRect(), box = $('grid').getBoundingClientRect();
    const left = r.left + part(x) * r.width, top = r.top + part(y) * r.height;
    if (open) { if (cur === id) float(left, top); return; }
    if (r.bottom < box.top + 24) return glow('above');
    if (r.top > box.bottom - 24) return glow('below');
    float(left, Math.max(box.top + 12, Math.min(top, box.bottom - 12)));
  }

  /* ---------- Clear, save, vote ---------- */
  $('clear').onclick = () => { const old = selected; selected = []; old.forEach(i => mark(photos.get(i))); status(); remember(); };
  $('who').onchange = remember;
  $('send').onsubmit = async e => {
    e.preventDefault();
    if (selected.length !== n) return;
    if (owner && $('who').hidden) return askName(true);
    const name = $('who').value.trim(), album = key;
    if (!name) return say(owner ? 'Add a name first.' : 'Add your name first.');
    const b = $('sendBtn'), text = b.textContent;
    b.disabled = true; b.textContent = owner ? 'Saving' : 'Sending';
    try { remember(); await send(name, selected); if (album === key) askName(false); say(owner ? `Saved. ${name} is under Albums.` : 'Voted. You can change your selection and vote again.'); }
    catch (err) {
      if (err.message === 'name_taken') $('who').select();
      say({ name_taken: `There is already a pick named ${name} here. Choose another name.`,
        album_closed: 'This link is closed now, so your vote was not sent.',
        bad_picks: 'The album has changed. Reload the page and check your selection.',
        album_full: 'No more votes can be added here.' }[err.message] || `${owner ? 'Not saved' : 'Your vote was not sent'}. Check your connection and try again.`);
    }
    if (album !== key) return;
    b.textContent = owner && $('who').hidden ? 'Save pick' : text; status();
  };

  // The owner votes with this button. Guests vote with the form, which has their name.
  $('voteBtn').onclick = async () => {
    const b = $('voteBtn'), album = key;
    b.disabled = true;
    try { await vote(selected); say('Voted. Voting again replaces your vote.'); }
    catch (err) {
      say({ album_closed: 'The link is closed. Reopen it under Share to vote.', bad_picks: 'The album has changed. Reload the page and check your selection.',
        album_full: 'No more votes can be added here.' }[err.message] || 'Your vote was not sent. Check your connection and try again.');
    }
    if (album === key) status();
  };

  function close() {
    drop(false); heartMode(false);
    if ($('view').open) $('view').close();
    photos.clear(); selected = []; order = []; label = '';
    $('grid').replaceChildren(); $('pool').replaceChildren();
    $('pick').hidden = true;
  }
  // album: {token, n, photos: [{id, name, src, full}], owner, saveGoal?(n), suggest?(): name for a new pick, empty?: text without photos,
  //   send(name, ids): saves the owner's pick or sends the guest's vote, vote?(ids): sends the owner's vote,
  //   heart?(id, x, y): sends a heart, live(): whether others get it now}
  function open(album) {
    close();
    ({ owner, send, saveGoal, suggest, vote, heart: sendHeart, live, empty = 'Add photos under Settings.' } = album);
    $('send').hidden = !album.photos.length;
    $('want').hidden = owner && !!album.photos.length;
    $('goal').hidden = !$('want').hidden;
    n = Math.min(album.n, album.photos.length);
    key = 'photo-picker:' + album.token;
    const old = recall(), ids = new Set(album.photos.map(p => p.id));
    selected = (old.picked || []).filter(i => ids.has(i));
    $('who').value = owner ? '' : old.name || ''; $('who').hidden = owner;
    $('who').placeholder = $('who').ariaLabel = owner ? 'Name' : 'Your name';
    $('who').maxLength = owner ? 100 : 60; $('who').autocomplete = owner ? 'off' : 'name';
    $('voteBtn').hidden = !vote; $('heartBtn').hidden = !sendHeart;
    $('sendBtn').textContent = owner ? 'Save pick' : 'Vote';
    for (const a of album.photos) {
      const p = { ...a, copy: null };
      p.el = tile(p);
      p.el.firstChild.setAttribute('aria-label', p.name);
      p.el.firstChild.setAttribute('aria-pressed', false);
      photos.set(p.id, p);
    }
    order = [...photos.keys()];
    $('grid').append(...order.map(i => photos.get(i).el));
    for (const i of selected) mark(photos.get(i));
    $('pick').hidden = false;
    status();
  }
  // Puts the photos in this order. voters: photo id -> names; the photo shows how many. label: what the order is, next to the number of photos. top: scroll to the start.
  function arrange(ids, voters, text, top) {
    order = ids; label = text;
    for (const p of photos.values()) {
      p.voters = voters.get(p.id);
      const old = p.el.querySelector('.tally'), tally = p.voters && el('span', { className: 'tally', textContent: p.voters.length });
      old?.remove();
      if (tally) p.el.append(tally);
      if (tally && tally.textContent !== old?.textContent && !calm.matches) tally.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 160, fill: 'backwards' });
      p.el.firstChild.setAttribute('aria-label', p.voters ? `${p.name}, ${many(p.voters.length, 'vote')}: ${p.voters.join(', ')}` : p.name);
    }
    slide(() => { $('grid').append(...order.map(i => photos.get(i).el)); if (top) $('grid').scrollTop = 0; });
    status();
  }
  return { open, close, arrange, heart, selected: () => [...selected] };
})();
