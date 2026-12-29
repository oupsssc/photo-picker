// One address for everything:
//   index.html                 the album you opened last (after signing in)
//   index.html#new             make an album
//   index.html#<token>         an album or a pick, for its owner and for anyone with the link
//   index.html#invite=<code>   sign up
const LIMIT = 300;               // photos per invited person, enforced in schema.sql
const db = SUPABASE_URL && window.supabase ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
const ok = ({ data, error }) => { if (error) throw error; return data; };
const file = path => `${SUPABASE_URL}/storage/v1/object/public/photos/${path}`;
let me = null, visit = 0;

const page = (...kids) => { Picker.close(); $('page').hidden = false; $('page').replaceChildren(...kids); $('page').scrollTop = 0; };
const heading = (title, ...nav) => { document.title = $('title').textContent = title; $('nav').replaceChildren(...nav); };
const big = t => el('p', { className: 'big', textContent: t });
const soft = t => el('p', { className: 'soft', textContent: t });
const field = (id, text, props) => el('label', { htmlFor: id, textContent: text }, el('input', { id, className: 'field', required: true, ...props }));
const go = hash => { if (location.hash === hash || (!hash && !location.hash)) route(); else if (hash) location.hash = hash; else { history.pushState(null, '', location.pathname); route(); } };

async function rpc(name, args) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw Error(body?.message || 'failed');
  return body;
}

/* ---------- Which screen to show ---------- */
async function route() {
  const now = ++visit, stale = () => now !== visit;
  if ($('panel').open) $('panel').close();
  $('menu').hidePopover(); $('votes').hidePopover();
  $('home').hidden = true; heading('Photo picker'); here = null; Hearts.leave();
  if (!SUPABASE_URL || !SUPABASE_KEY) return page(big('Not connected yet'), soft('Add the Supabase URL and publishable key to config.js.'));
  page(soft('Loading'));
  try {
    const [, token] = location.hash.match(/^#([0-9a-f]{32})(?:\/|$)/) || [];
    const session = db ? (await db.auth.getSession()).data.session : null;
    if (stale()) return;
    if (token) return await openAlbum(token, session, stale);
    if (!db) return page(big('Could not load the page'), soft('Check your connection and reload.'));
    if (!session) return signedOut();
    me = ok(await db.rpc('me'));
    const invite = inviteCode();
    if (!me.member && invite && ok(await db.rpc('join_with', { p_invite: invite }))) me = ok(await db.rpc('me'));
    if (stale()) return;
    if (invite && me.member) history.replaceState(null, '', location.pathname);
    if (me.member) return await start(stale);
    heading('Photo picker', signOut());
    page(big('You need an invite'), soft(invite ? 'This invite link no longer works. Ask for a new one.' : 'Ask the person who runs this app for an invite link, and open it in this browser.'));
  } catch (e) {
    console.error(e);
    if (!stale()) page(big('Could not load this'), soft('Check your connection and reload.'));
  }
}
addEventListener('hashchange', route);
addEventListener('popstate', () => { if (!location.hash) route(); });

/* ---------- Sign in and sign up ---------- */
const inviteCode = () => (location.hash.match(/^#invite=([0-9a-f]{32})$/) || [])[1] || '';
const signOut = () => el('button', { className: 'soft', textContent: 'Sign out', onclick: guard(async () => { await db.auth.signOut(); go(''); }) });

const signInButton = () => el('button', { textContent: 'Sign in', onclick: () => signInPanel(false) });

// Signed out and no album in the address: the same screen, still empty.
function signedOut() {
  const invite = inviteCode();
  mine = [];
  heading('Photo picker', ...(invite ? [el('button', { textContent: 'Sign up', onclick: () => signInPanel(true) })] : []), signInButton());
  $('page').hidden = true;
  Picker.open({ token: '', n: 0, owner: false, photos: [], empty: invite ? 'Sign up to make your own albums.' : 'Sign in to see your albums.' });
  if (invite) signInPanel(true);
}

function signInPanel(fresh) {
  const button = el('button', { className: 'solid', textContent: fresh ? 'Create account' : 'Sign in' });
  const form = el('form', {}, field('email', 'Email', { type: 'email', autocomplete: 'username' }), field('password', 'Password', { type: 'password', minLength: fresh ? 8 : 1, autocomplete: fresh ? 'new-password' : 'current-password' }), button);
  form.onsubmit = guard(async e => {
    e.preventDefault(); button.disabled = true;
    try {
      const who = { email: $('email').value.trim(), password: $('password').value };
      const data = ok(fresh ? await db.auth.signUp(who) : await db.auth.signInWithPassword(who));
      if (data.session) await route(); else say('Check your email to confirm the account, then sign in.');
    } finally { button.disabled = false; }
  });
  panel(fresh ? 'Sign up' : 'Sign in',
    ...(fresh ? [soft('Make albums and share them. The person who runs this app can access uploaded photos.')] : []), form);
  $('email').focus();
}

/* ---------- Your albums ---------- */
const LAST = 'photo-picker:last';  // the album or pick opened last in this browser
const myAlbums = async () => ok(await db.from('albums').select('id,token,title').order('created_at', { ascending: false }));

// Opens the last album, or the newest one, or the form when there is none yet.
async function start(stale) {
  if (location.hash !== '#new') {
    let last; try { last = localStorage.getItem(LAST); } catch {}
    const [list, pick] = await Promise.all([myAlbums(), last ? db.from('picks').select('token').eq('token', last).maybeSingle().then(ok) : null]);
    if (stale()) return;
    mine = list;
    const a = pick || list.find(x => x.token === last) || list[0];
    if (a) { history.replaceState(null, '', '#' + a.token); return route(); }
  }
  newAlbum(stale);
}

// The list under the Albums button, with the picks of the open album below its name. Stars are kept in this browser.
const STARS = 'photo-picker:stars';
const stars = () => { try { return JSON.parse(localStorage.getItem(STARS)) || []; } catch { return []; } };
let mine = [];

function drawAlbums() {
  const starred = stars(), now = location.hash;
  const row = (hash, text, item, ...more) => {
    const b = el('button', { textContent: text, onclick: () => { $('menu').hidePopover(); if (now !== hash) go(hash); } });
    if (now === hash) b.setAttribute('aria-current', 'page');
    return listRow(item, b, ...more);
  };
  const star = a => {
    const on = starred.includes(a.id), b = el('button', { className: 'star', textContent: on ? '★' : '☆', ariaLabel: `Star ${a.title}`, ariaPressed: String(on) });
    b.dataset.id = a.id;
    b.onclick = e => {
      try { localStorage.setItem(STARS, JSON.stringify(on ? starred.filter(i => i !== a.id) : [...starred, a.id])); } catch {}
      drawAlbums();
      if (!e.detail) $('menu').querySelector(`[data-id="${a.id}"]`).focus();   // keyboard: the list was drawn again
    };
    return b;
  };
  const first = a => starred.includes(a.id) ? 0 : 1;
  const branch = (parent, depth) => here.picks.filter(p => p.parent_id === parent).flatMap(p => {
    const li = row('#' + p.token, p.title, { table: 'picks', id: p.id, title: p.title }, el('span', { className: 'num', textContent: p.photo_ids.length }));
    li.firstChild.style.paddingLeft = `${12 + 16 * Math.min(depth, 6)}px`;
    return [li, ...branch(p.id, depth + 1)];
  });
  $('menu').replaceChildren(...[...mine].sort((a, b) => first(a) - first(b)).flatMap(a => [row('#' + a.token, a.title, { table: 'albums', id: a.id, title: a.title }, star(a)), ...(a.id === here?.album.id ? branch(null, 1) : [])]), row('#new', 'Create new album'));
}
// A line of the Albums or Votes list. item: {table, id, title}, for lines that can be renamed or deleted.
function listRow(item, ...parts) {
  const li = el('li', { item }, ...parts);
  if (item) li.firstChild.after(el('button', { className: 'more', textContent: '⋯', ariaLabel: `Options for ${item.title}`, onclick: e => {
    const r = e.currentTarget.getBoundingClientRect();
    openActions(li, r.left, r.bottom - 6, !e.detail);
  } }));
  return li;
}
const place = (list, r) => { list.style.left = `${Math.max(8, Math.min(r.left - 12, document.documentElement.clientWidth - 228))}px`; list.style.top = `${r.bottom}px`; };
$('menu').addEventListener('beforetoggle', guard(async e => {
  if (e.target !== $('menu') || e.newState !== 'open') return;
  const now = visit;
  place($('menu'), $('home').getBoundingClientRect());
  drawAlbums();
  const a = here, [list, picks] = await Promise.all([myAlbums(), a && picksOf(a.album.id)]);
  if (now === visit && !busy()) { mine = list; if (a) a.picks = picks; drawAlbums(); }
}));

/* ---------- Rename and delete, from the Albums and Votes lists ---------- */
// Opened by a right click, by the "..." button, or on a phone by a long press.
const actions = $('actions'), busy = () => actions.matches(':popover-open') || !!$('menu').querySelector('.rename');
const closeActions = () => { if (actions.matches(':popover-open')) actions.hidePopover(); };

function openActions(li, x, y, keyboard) {
  const { table, id, title } = li.item;
  const put = () => {              // at the pointer, but within the page
    const { width, height } = actions.getBoundingClientRect(), page = document.documentElement;
    actions.style.left = `${Math.max(8, Math.min(x, page.clientWidth - width - 8))}px`;
    actions.style.top = `${Math.max(8, Math.min(y, page.clientHeight - height - 8))}px`;
  };
  closeActions();
  const icon = (name, path, onclick) => { const b = el('button', { ariaLabel: name, onclick }); b.innerHTML = `<svg viewBox="0 0 18 18"><path d="${path}"/></svg>`; return b; };
  const trash = icon('Delete', 'M3 5h12M7 5V3h4v2M4.5 5l.7 10h7.6l.7-10M7.5 8v4.5M10.5 8v4.5', () => {
    const sure = el('button', { className: 'sure', textContent: 'Delete?', onclick: guard(async e => {
      if (e.detail > 1) return;    // the second half of a double click on the icon
      sure.disabled = true;
      try { await (table === 'picks' ? deletePick : deleteVote)(id); } finally { sure.disabled = false; }
    }) });
    trash.replaceWith(sure); put(); sure.focus({ focusVisible: false });
  });
  const pencil = icon('Rename', 'M3 15l.8-3.4L12 3.4 14.6 6 6.4 14.2zM10.4 5l2.6 2.6', () => { closeActions(); renameRow(li); });
  actions.replaceChildren(el('li', {}, ...(table === 'responses' ? [] : [pencil]), ...(table === 'albums' ? [] : [trash])));
  actions.ariaLabel = title;
  li.append(actions);              // inside the list, so that using it does not close the list
  actions.showPopover();
  put();
  if (keyboard) actions.querySelector('button').focus();
}
const rowOf = e => { const li = !actions.contains(e.target) && e.target.closest('#menu > li, #votes > li'); return li?.item && !li.querySelector('.rename') ? li : null; };

let press = null, held = false;    // held: a long press opened the menu, so lifting the finger is not a click
const letGo = () => { clearTimeout(press?.t); press = null; };
for (const list of [$('menu'), $('votes')]) {
  list.addEventListener('contextmenu', e => {
    if (e.target.closest('.rename')) return;
    e.preventDefault();
    const li = rowOf(e);
    if (li && !held) openActions(li, e.clientX, e.clientY);
  });
  list.addEventListener('pointerdown', e => {
    held = false;
    const li = e.pointerType === 'touch' && rowOf(e);
    if (li) press = { x: e.clientX, y: e.clientY, t: setTimeout(() => { press = null; held = true; openActions(li, e.clientX, e.clientY); }, 450) };
  });
  list.addEventListener('pointermove', e => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) letGo(); });
  list.addEventListener('click', e => { if (held) { held = false; e.preventDefault(); e.stopPropagation(); } }, true);
  list.addEventListener('beforetoggle', e => { if (e.target === list && e.newState === 'closed') { letGo(); closeActions(); } });
}
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, letGo);
document.addEventListener('pointerdown', e => { if (!actions.contains(e.target)) closeActions(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && actions.matches(':popover-open')) { e.preventDefault(); closeActions(); } }, true);

function renameRow(li) {
  const { title } = li.item, input = el('input', { className: 'rename', maxLength: 100, value: title, ariaLabel: 'Name' });
  let done = false;
  const save = guard(async stay => {
    const name = input.value.trim();
    if (done) return;
    if (!name || name === title) { done = true; return drawAlbums(); }
    done = true;
    try { await rename(li.item, name); drawAlbums(); }
    catch (e) {
      if (stay && input.isConnected) { done = false; input.select(); } else drawAlbums();
      throw e;
    }
  });
  input.onkeydown = e => {
    if (e.key === 'Enter') save(true);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done = true; drawAlbums(); }
  };
  input.onblur = () => save(false);
  input.style.marginLeft = li.firstChild.style.paddingLeft && `calc(${li.firstChild.style.paddingLeft} - 12px)`;
  li.replaceChildren(input);
  input.select();
}
async function rename({ table, id }, title) {
  const a = here;
  if (table === 'picks') {
    const picks = await picksOf(a.album.id), self = picks.find(p => p.id === id);
    if (self && taken(under(picks, self.parent_id).filter(p => p.id !== id), title)) throw Error(`There is already a pick named ${title} here.`);
  }
  ok(await db.from(table).update({ title }).eq('id', id));
  for (const x of [...mine, ...(a ? [a, a.album, ...a.above, ...a.picks] : [])]) if (x.id === id) x.title = title;
  if (a && a === here) showTitle(a);
}
async function deleteVote(id) {
  const a = here;
  ok(await db.from('responses').delete().eq('id', id));
  say('Vote deleted.');
  if (a !== here) return;
  setVotes(a, await votesOf(a));
  closeActions(); drawVotes();
}
async function deletePick(id) {
  const a = here, picks = await picksOf(a.album.id), self = picks.find(p => p.id === id);
  if (self) {
    // Picks made from this one move up, so a name already used there gets a number.
    const there = under(picks, self.parent_id).filter(p => p.id !== id);
    for (const p of under(picks, id)) {
      const title = taken(there, p.title) ? free(there, k => `${p.title.slice(0, 90)} (${k + 1})`) : p.title;
      if (title !== p.title) ok(await db.from('picks').update({ title }).eq('id', p.id));
      there.push({ title });
    }
    ok(await db.rpc('delete_pick', { p_id: id }));
  }
  say('Pick deleted.');
  if (a !== here) return;
  if (a.id === id) return go('#' + (a.above.at(-1) || a.album).token);
  if (a.above.some(p => p.id === id)) return route();
  a.picks = await picksOf(a.album.id);
  closeActions(); drawAlbums();
}

function newAlbum(stale) {
  let chosen = [];
  heading('New album', signOut()); $('home').hidden = false;
  const drop = dropBox(f => {
    const id = x => [x.name, x.size, x.lastModified].join('|'), have = new Set(chosen.map(id));
    chosen = [...chosen, ...f.filter(x => !have.has(id(x)))];
    drop.note.textContent = `${many(chosen.length, 'photo')} ready`;
  });
  const button = el('button', { className: 'solid', textContent: 'Create album' });
  const form = el('form', {}, field('name', 'Title', { maxLength: 100 }), field('n', 'How many to select', { type: 'number', min: 1, max: 999, value: 10 }), drop.box, button);
  form.onsubmit = guard(async e => {
    e.preventDefault();
    if (!chosen.length) return say('Add some photos first.');
    button.disabled = drop.choose.disabled = true;
    try {
      const title = $('name').value.trim();
      const a = ok(await db.from('albums').insert({ title, n: +$('n').value }).select('id,token').single());
      button.textContent = `Uploading 0 of ${chosen.length}`;
      await upload(a.id, chosen, 0, k => button.textContent = `Uploading ${k} of ${chosen.length}`);
      if (stale()) say(`${title} is ready. Open it under Albums.`); else go('#' + a.token);
    } finally { button.disabled = drop.choose.disabled = false; button.textContent = 'Create album'; }
  });
  page(...(me.admin ? [] : [soft(`${me.used} of ${LIMIT} photos used`)]), form);
}

async function copy(text, done) { try { await navigator.clipboard.writeText(text); say(done); } catch { say(text); } }

/* ---------- One album, or a pick made from it ---------- */
// The level on screen, for its owner: {table, id, token, title, n, open, photos, album, picks: every pick of the album, above: the picks it came from,
// votes: [{id, name, ids}], shown: ids of the votes turned on in the Votes list}
let here = null;

async function findOwn(token) {
  const one = table => db.from(table).select('*').eq('token', token).maybeSingle();
  const [album, pick] = (await Promise.all([one('albums'), one('picks')])).map(ok);
  if (album) return { album, pick: null };
  return pick && { album: ok(await db.from('albums').select('*').eq('id', pick.album_id).single()), pick };
}
const picksOf = async id => ok(await db.from('picks').select('id,parent_id,token,title,photo_ids').eq('album_id', id).order('created_at'));

async function openAlbum(token, session, stale) {
  const own = session ? await findOwn(token) : null;
  if (stale()) return;
  if (own) return openOwn(own, stale);
  const a = await rpc('open_album', { p_token: token });
  if (stale()) return;
  if (session) $('home').hidden = false;
  if (!a) return page(big('This link is not active'), soft('Ask the person who sent it.'));
  heading(a.title, session ? signOut() : signInButton());
  if (!a.photos.length) return page(soft('There are no photos here yet.'));
  $('page').hidden = true;
  Picker.open({ token, n: a.n, owner: false, photos: a.photos.map((p, i) => ({ id: p.id, name: `Photo ${i + 1}`, src: file(p.thumb), full: file(p.path) })),
    send: (name, ids) => rpc('send_picks', { p_token: token, p_response: voteId(token), p_name: name, p_photos: ids }),
    ...hearts });
  Hearts.join(token, Picker.heart);
}

const hearts = db ? { heart: Hearts.send, live: Hearts.joined } : {};

async function openOwn({ album, pick }, stale) {
  const all = [];
  for (;;) {                       // the server hands over at most 1000 rows at a time
    const part = ok(await db.from('photos').select('id,name,path,thumb,position').eq('album_id', album.id).order('position').order('id').range(all.length, all.length + 999));
    all.push(...part);
    if (part.length < 1000) break;
  }
  const picks = await picksOf(album.id);
  const only = pick && new Set(pick.photo_ids), above = [];
  for (let p = pick; p = picks.find(x => x.id === p?.parent_id);) above.unshift(p);
  const a = { ...(pick || album), table: pick ? 'picks' : 'albums', album, picks, above, photos: only ? all.filter(p => only.has(p.id)) : all, shown: new Set() };
  a.votes = await votesOf(a);
  if (stale()) return;
  here = a;
  try { localStorage.setItem(LAST, a.token); } catch {}
  if (!mine.length) myAlbums().then(l => { mine = l; drawAlbums(); }).catch(() => {});  // ready before the list is opened
  heading('', ...menuOf(a), signOut());
  showTitle(a);
  $('home').hidden = false; $('page').hidden = true;
  Picker.open({ token: a.token, n: a.n, owner: true, photos: a.photos.map(p => ({ id: p.id, name: p.name, src: file(p.thumb), full: file(p.path) })),
    empty: pick ? 'These photos were deleted.' : undefined,
    saveGoal: v => change(a, { n: v }),
    suggest: () => newName(a),
    send: (title, ids) => savePick(a, title, ids),
    // The owner's vote has the id of its album or pick, so there is one for each, on any device.
    vote: async ids => {
      await rpc('send_picks', { p_token: a.token, p_response: a.id, p_name: 'Me', p_photos: ids });
      setVotes(a, await votesOf(a));
    },
    ...hearts });
  Hearts.join(a.token, Picker.heart);
}
// The votes for this level: the owner's own, then the newest first (table "responses"), without photos that are gone.
async function votesOf(a) {
  const all = db.from('responses').select('id,name,photo_ids').eq('album_id', a.album.id);
  const list = ok(await (a.table === 'picks' ? all.eq('pick_id', a.id) : all.is('pick_id', null)).order('updated_at', { ascending: false }));
  list.sort((x, y) => (y.id === a.id) - (x.id === a.id));
  return list.map(r => { const sent = new Set(r.photo_ids); return { id: r.id, name: r.name, ids: a.photos.map(p => p.id).filter(i => sent.has(i)) }; });
}
// Puts the votes that are turned on into Photos: most voted first, then album order, with the number on the photo. Never stored.
function showVotes(a, top = false) {
  const on = a.votes.filter(v => a.shown.has(v.id)), voters = new Map();   // photo id -> names
  for (const v of on) for (const i of v.ids) voters.set(i, [...(voters.get(i) || []), v.name]);
  const count = p => voters.get(p.id)?.length || 0;
  Picker.arrange([...a.photos].sort((x, y) => count(y) - count(x)).map(p => p.id), voters,
    !on.length ? '' : on.length === 1 ? on[0].name : allOn(a) ? 'All votes' : many(on.length, 'vote'), top);
}
const allOn = a => a.votes.length > 0 && a.shown.size === a.votes.length;
// Takes in a fresh list. While all votes are on, new ones are on too.
function setVotes(a, list) {
  const all = allOn(a), before = JSON.stringify([a.votes.filter(v => a.shown.has(v.id))]);
  a.votes = list;
  a.shown = new Set(list.map(v => v.id).filter(i => all || a.shown.has(i)));
  a.countVotes();
  if (before !== JSON.stringify([list.filter(v => a.shown.has(v.id))])) showVotes(a);
}
const change = async (a, values) => { ok(await db.from(a.table).update(values).eq('id', a.id)); Object.assign(a, values); };

// "Kiki > First cut": the names before the last one are links back.
function showTitle(a) {
  const before = a.table === 'picks' ? [a.album, ...a.above] : [];
  document.title = a.title;
  $('title').replaceChildren(...before.flatMap(x => [el('a', { href: '#' + x.token, textContent: x.title }), el('i', { textContent: '›' })]), a.title);
}

// Names are unique among picks with the same parent, whatever the case. The same name may be used elsewhere.
const taken = (list, title) => list.some(p => p.title.toLowerCase() === title.toLowerCase());
const under = (picks, parent) => picks.filter(p => p.parent_id === parent);
const free = (list, make) => { let k = 1; while (taken(list, make(k))) k++; return make(k); };
const parentFor = a => a.table === 'picks' ? a.id : null;       // the parent of a pick saved from this level
const newName = a => free(under(a.picks, parentFor(a)), k => `Pick ${k}`);

async function savePick(a, title, ids) {
  a.picks = await picksOf(a.album.id);       // fresh, in case another tab saved one
  if (taken(under(a.picks, parentFor(a)), title)) throw Error('name_taken');
  ok(await db.from('picks').insert({ album_id: a.album.id, parent_id: parentFor(a), title, photo_ids: ids, n: Math.min(10, ids.length) }));
  a.picks = await picksOf(a.album.id);
}
// A random id kept in this browser lets the same guest change their vote later.
function voteId(token) {
  const key = 'photo-picker:' + token;
  let old = {}; try { old = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  if (!old.response) { old.response = crypto.randomUUID(); try { localStorage.setItem(key, JSON.stringify(old)); } catch {} }
  return old.response;
}

/* ---------- Owner menu ---------- */
function menuOf(a) {
  const count = el('button', { id: 'votesButton', popoverTargetElement: $('votes') });
  a.countVotes = () => count.textContent = a.votes.length ? `Votes (${a.votes.length > 99 ? '99+' : a.votes.length})` : 'Votes';
  a.countVotes();
  return [el('button', { textContent: 'Share', onclick: () => sharePanel(a) }), count, el('button', { textContent: 'Settings', onclick: () => settingsPanel(a) })];
}

// The list under the Votes button. A name shows only that person's vote, a checkbox adds or removes one.
function drawVotes() {
  const a = here, turn = ids => { a.shown = new Set(ids); marks(); showVotes(a, true); };
  const all = el('button', { textContent: 'All votes', onclick: () => turn(allOn(a) ? [] : a.votes.map(v => v.id)) });
  const rows = a.votes.map(v => {
    const box = el('input', { type: 'checkbox', ariaLabel: `Show ${v.name}`, onchange: () => turn(box.checked ? [...a.shown, v.id] : [...a.shown].filter(i => i !== v.id)) });
    return { v, box, li: listRow({ table: 'responses', id: v.id, title: v.name },
      el('button', { textContent: v.name, onclick: () => turn(a.shown.size === 1 && a.shown.has(v.id) ? [] : [v.id]) }), el('label', { className: 'check' }, box)) };
  });
  const marks = () => { all.ariaPressed = String(allOn(a)); for (const { v, box } of rows) box.checked = a.shown.has(v.id); };
  marks();
  $('votes').replaceChildren(...(rows.length ? [listRow(null, all, el('span', { className: 'num', textContent: new Set(a.votes.flatMap(v => v.ids)).size })), ...rows.map(r => r.li)]
    : [el('li', { className: 'none', textContent: 'No votes yet' })]));
}
$('votes').addEventListener('beforetoggle', guard(async e => {
  if (e.target !== $('votes') || e.newState !== 'open') return;
  const a = here;
  place($('votes'), $('votesButton').getBoundingClientRect());
  drawVotes();
  const list = await votesOf(a);
  if (a === here && !busy()) { setVotes(a, list); drawVotes(); }
}));

function panel(title, ...kids) {
  $('panelTitle').textContent = title;
  $('panelBody').replaceChildren(...kids);
  if (!$('panel').open) $('panel').showModal();
}
$('panelClose').onclick = () => $('panel').close();
$('panel').onclick = e => { if (e.target === $('panel')) $('panel').close(); };

function sharePanel(a) {
  const url = location.href.split('#')[0] + '#' + a.token;
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  panel('Share', soft(!a.open ? 'The link is closed. Only you can open this.'
    : a.table === 'picks' ? `Anyone with this link can see these ${many(a.photos.length, 'photo')} and vote. The rest of the album stays private.` : 'Anyone with this link can see the photos and vote.'),
    el('input', { className: 'field', readOnly: true, value: url, ariaLabel: 'Link' }),
    el('div', { className: 'row' }, el('button', { className: 'solid', textContent: 'Copy link', onclick: () => copy(url, 'Link copied.') }),
      el('button', { textContent: a.open ? 'Close link' : 'Reopen link', onclick: guard(async () => { await change(a, { open: !a.open }); sharePanel(a); }) })),
    ...(local ? [soft('This address works only on this computer until the app is online.')] : []));
}

function settingsPanel(a) {
  if (a.table === 'picks') {
    const out = Picker.selected(), left = a.photos.filter(p => !out.includes(p.id));
    return panel('Settings', el('h3', { textContent: 'Remove photos' }),
      ...(out.length && left.length ? [soft('They stay in the album and in other picks.'),
        twice(`Remove ${many(out.length, 'selected photo')}`, async () => { await change(a, { photo_ids: left.map(p => p.id), n: Math.min(a.n, left.length) }); route(); }, 'Click again to remove')]
        : [soft(out.length ? 'A pick needs at least one photo, so not all of them can be removed.' : 'Select the photos to remove first.')]));
  }
  const more = dropBox(guard(async fs => {
    const now = visit;
    more.choose.disabled = true;
    try { await upload(a.id, fs, (a.photos.at(-1)?.position ?? -1) + 1, k => more.note.textContent = `Uploading ${k} of ${fs.length}`); } finally { more.choose.disabled = false; }
    if (now === visit) route();
  }));
  panel('Settings', el('h3', { textContent: 'Add photos' }), more.box, el('h3', { textContent: 'Delete' }),
    soft('Deletes the album, its photos, picks and votes.'),
    twice('Delete album', async () => {
      // Files first: if this fails, the album is still here to try again.
      const paths = a.photos.flatMap(p => [p.path, p.thumb]);
      for (let i = 0; i < paths.length; i += 100) ok(await db.storage.from('photos').remove(paths.slice(i, i + 100)));
      ok(await db.from('albums').delete().eq('id', a.id));
      go(''); say('Album deleted.');
    }));
}

/* ---------- Adding photos: shrink, drop metadata such as location, upload ---------- */
function dropBox(onFiles) {
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true }), choose = el('button', { type: 'button', className: 'solid', textContent: 'Upload photos' });
  const note = soft(''), box = el('div', { className: 'drop' }, el('strong', { textContent: 'Drop files here' }), note, choose, input);
  choose.onclick = () => input.click();
  input.onchange = () => { const f = [...input.files]; input.value = ''; if (f.length) onFiles(f); };
  box.ondragover = () => box.classList.add('over');
  box.ondragleave = e => { if (!box.contains(e.relatedTarget)) box.classList.remove('over'); };
  box.ondrop = guard(async e => {
    e.preventDefault(); box.classList.remove('over');
    if (choose.disabled) return;
    const f = await droppedImages(e.dataTransfer);
    if (f.length) await onFiles(f); else say('No photos found there.');
  });
  return { box, note, choose };
}
for (const t of ['dragover', 'drop']) addEventListener(t, e => e.preventDefault());   // a missed drop must not leave the page

async function shrink(im, side) {
  const k = Math.min(1, side / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
  return new Promise((yes, no) => c.toBlob(b => b ? yes(b) : no(Error('image')), 'image/jpeg', .82));
}
async function uploadOne(uid, albumId, f, position) {
  const src = URL.createObjectURL(f), im = new Image(), bucket = db.storage.from('photos');
  const base = `${uid}/${crypto.randomUUID()}/${crypto.randomUUID()}`, path = base + '.jpg', thumb = base + '-s.jpg';
  try {
    im.src = src; await im.decode();
    const opt = { contentType: 'image/jpeg', cacheControl: '31536000' };
    ok(await bucket.upload(path, await shrink(im, 1600), opt));
    ok(await bucket.upload(thumb, await shrink(im, 480), opt));
    ok(await db.from('photos').insert({ album_id: albumId, name: f.name, path, thumb, position }));
  } catch (e) { await bucket.remove([path, thumb]).catch(() => {}); throw e; }
  finally { URL.revokeObjectURL(src); }
}
async function upload(albumId, files, start, progress) {
  let done = 0, full = false;
  const failed = [], uid = ok(await db.auth.getSession()).session.user.id;
  me = ok(await db.rpc('me'));
  if (!me.admin && me.used + files.length > LIMIT) { full = true; files = files.slice(0, Math.max(0, LIMIT - me.used)); }
  const jobs = files.map((f, i) => [f, start + i]);
  const leave = e => e.preventDefault();
  addEventListener('beforeunload', leave);
  await Promise.all([0, 1, 2].map(async () => {
    for (let j; j = jobs.shift();) {
      try { await uploadOne(uid, albumId, ...j); } catch (e) { console.error(e); failed.push(j[0].name); }
      progress(++done);
    }
  }));
  removeEventListener('beforeunload', leave);
  if (full) say(`You can keep up to ${LIMIT} photos, so only the first ${files.length} were added.`);
  else if (failed.length) say(`${many(failed.length, 'photo')} could not be added: ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ' and more' : ''}`);
}

route();
