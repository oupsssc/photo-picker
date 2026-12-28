// One address for everything:
//   index.html                 the album you opened last (after signing in)
//   index.html#new             make an album
//   index.html#<token>         an album, for its owner and for anyone with the link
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
  $('menu').hidePopover();
  $('home').hidden = true; heading('Photo picker');
  if (!SUPABASE_URL || !SUPABASE_KEY) return page(big('Not connected yet'), soft('Add the Supabase URL and publishable key to config.js.'));
  page(soft('Loading'));
  try {
    const token = (location.hash.match(/^#([0-9a-f]{32})$/) || [])[1];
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

// Signed out and no album in the address: the picking screen, still empty.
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
const LAST = 'photo-picker:last';  // the album opened last in this browser
const myAlbums = async () => ok(await db.from('albums').select('id,token,title').order('created_at', { ascending: false }));

// Opens the last album, or the newest one, or the form when there is none yet.
async function start(stale) {
  if (location.hash !== '#new') {
    const list = await myAlbums();
    if (stale()) return;
    mine = list;
    let last; try { last = localStorage.getItem(LAST); } catch {}
    const a = list.find(x => x.token === last) || list[0];
    if (a) { history.replaceState(null, '', '#' + a.token); return route(); }
  }
  newAlbum(stale);
}

// The list under the Albums button. Stars are kept in this browser.
const STARS = 'photo-picker:stars';
const stars = () => { try { return JSON.parse(localStorage.getItem(STARS)) || []; } catch { return []; } };
let mine = [];

function drawAlbums() {
  const starred = stars(), here = location.hash;
  const row = (hash, text, ...more) => {
    const b = el('button', { textContent: text, onclick: () => { $('menu').hidePopover(); if (here !== hash) go(hash); } });
    if (here === hash) b.setAttribute('aria-current', 'page');
    return el('li', {}, b, ...more);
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
  $('menu').replaceChildren(...[...mine].sort((a, b) => first(a) - first(b)).map(a => row('#' + a.token, a.title, star(a))), row('#new', 'Create new album'));
}
$('menu').addEventListener('beforetoggle', guard(async e => {
  if (e.newState !== 'open') return;
  const r = $('home').getBoundingClientRect(), now = visit;
  $('menu').style.left = `${r.left - 12}px`; $('menu').style.top = `${r.bottom}px`;
  drawAlbums();
  const list = await myAlbums();
  if (now === visit) { mine = list; drawAlbums(); }
}));

function newAlbum(stale) {
  let chosen = [];
  heading('New album', signOut()); $('home').hidden = false;
  const drop = dropBox(f => {
    const id = x => [x.name, x.size, x.lastModified].join('|'), have = new Set(chosen.map(id));
    chosen = [...chosen, ...f.filter(x => !have.has(id(x)))];
    drop.note.textContent = `${many(chosen.length, 'photo')} ready`;
  });
  const button = el('button', { className: 'solid', textContent: 'Create album' });
  const form = el('form', {}, field('name', 'Title', { maxLength: 100 }), field('n', 'How many to pick', { type: 'number', min: 1, max: 999, value: 10 }), drop.box, button);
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

/* ---------- One album ---------- */
async function openAlbum(token, session, stale) {
  const own = session ? ok(await db.from('albums').select('*').eq('token', token).maybeSingle()) : null;
  if (own) {
    const rows = [];
    for (;;) {                     // the server hands over at most 1000 rows at a time
      const part = ok(await db.from('photos').select('id,name,path,thumb,position').eq('album_id', own.id).order('position').order('id').range(rows.length, rows.length + 999));
      rows.push(...part);
      if (part.length < 1000) break;
    }
    const replies = ok(await db.from('responses').select('*').eq('album_id', own.id));
    if (stale()) return;
    own.photos = rows;
    try { localStorage.setItem(LAST, token); } catch {}
    if (!mine.length) myAlbums().then(l => { mine = l; drawAlbums(); }).catch(() => {});  // ready before the list is opened
    const count = el('button', { textContent: '', onclick: guard(() => repliesPanel(own, count)) });
    own.countReplies = k => count.textContent = k ? `Replies (${k})` : 'Replies';
    own.countReplies(replies.length);
    heading(own.title, el('button', { textContent: 'Share', onclick: () => sharePanel(own) }), count, el('button', { textContent: 'Settings', onclick: () => settingsPanel(own) }), signOut());
    $('home').hidden = false; $('page').hidden = true;
    // The owner's own picks use the album id, so they can be loaded on any device.
    return Picker.open({ token, n: own.n, owner: true, saved: replies.find(r => r.id === own.id)?.photo_ids,
      photos: rows.map(p => ({ id: p.id, name: p.name, src: file(p.thumb), full: file(p.path) })),
      send: async (name, ids) => {
        await rpc('send_picks', { p_token: token, p_response: own.id, p_name: name, p_photos: ids });
        own.countReplies(ok(await db.from('responses').select('id').eq('album_id', own.id)).length);
      } });
  }
  const a = await rpc('open_album', { p_token: token });
  if (stale()) return;
  if (session) $('home').hidden = false;
  if (!a) return page(big('This link is not active'), soft('Ask the person who sent it.'));
  heading(a.title, session ? signOut() : signInButton());
  if (!a.photos.length) return page(soft('There are no photos here yet.'));
  $('page').hidden = true;
  Picker.open({ token, n: a.n, owner: false, photos: a.photos.map((p, i) => ({ id: p.id, name: `Photo ${i + 1}`, src: file(p.thumb), full: file(p.path) })),
    send: (name, ids) => rpc('send_picks', { p_token: token, p_response: replyId(token), p_name: name, p_photos: ids }) });
}
// A random id kept in this browser lets the same person change their picks later.
function replyId(token) {
  const key = 'photo-picker:' + token;
  let old = {}; try { old = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  if (!old.response) { old.response = crypto.randomUUID(); try { localStorage.setItem(key, JSON.stringify(old)); } catch {} }
  return old.response;
}

/* ---------- Owner menu ---------- */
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
  panel('Share', soft(a.open ? 'Anyone with this link can see the photos and pick.' : 'The link is closed. Only you can open this album.'),
    el('input', { className: 'field', readOnly: true, value: url, ariaLabel: 'Album link' }),
    el('div', { className: 'row' }, el('button', { className: 'solid', textContent: 'Copy link', onclick: () => copy(url, 'Link copied.') }),
      el('button', { textContent: a.open ? 'Close link' : 'Reopen link', onclick: guard(async () => { ok(await db.from('albums').update({ open: !a.open }).eq('id', a.id)); a.open = !a.open; sharePanel(a); }) })),
    ...(local ? [soft('This address works only on this computer until the app is online.')] : []));
}

async function repliesPanel(a) {
  const list = ok(await db.from('responses').select('*').eq('album_id', a.id).order('updated_at', { ascending: false }));
  a.countReplies(list.length);
  const byId = new Map(a.photos.map(p => [p.id, p]));
  panel('Replies', ...(list.length ? [] : [soft('No replies yet.')]), ...list.map(r => el('div', { className: 'reply' },
    el('div', { className: 'row' }, el('b', { textContent: r.id === a.id ? 'You' : r.name }), el('span', { className: 'soft', textContent: new Date(r.updated_at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' }) }),
      twice('Delete', async () => { ok(await db.from('responses').delete().eq('id', r.id)); await repliesPanel(a); })),
    el('div', { className: 'thumbs' }, ...r.photo_ids.map(i => byId.get(i)).filter(Boolean).map(p => el('img', { loading: 'lazy', src: file(p.thumb), alt: p.name, title: p.name }))))));
}

function settingsPanel(a) {
  const n = el('input', { id: 'howmany', className: 'field', type: 'number', inputMode: 'numeric', min: 1, max: 999, value: a.n });
  n.onchange = guard(async () => {
    const v = Math.min(999, Math.max(1, Math.round(+n.value) || a.n));
    n.value = v; ok(await db.from('albums').update({ n: v }).eq('id', a.id));
    a.n = v; Picker.setN(v); say(`Now picking ${v}.`);
  });
  const more = dropBox(guard(async fs => {
    const now = visit;
    more.choose.disabled = true;
    try { await upload(a.id, fs, (a.photos.at(-1)?.position ?? -1) + 1, k => more.note.textContent = `Uploading ${k} of ${fs.length}`); } finally { more.choose.disabled = false; }
    if (now === visit) route();
  }));
  panel('Settings', el('label', { htmlFor: 'howmany', textContent: 'How many to pick' }, n), el('h3', { textContent: 'Add photos' }), more.box, el('h3', { textContent: 'Delete' }),
    soft('Deletes the album, its photos and all replies.'),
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
