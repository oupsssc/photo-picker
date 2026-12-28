// Small helpers used by the other scripts.
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const many = (k, one, more = one + 's') => `${k} ${k === 1 ? one : more}`;

let sayTimer;
function say(text) {
  const m = $('msg');
  m.textContent = text;
  if (m.matches(':popover-open')) m.hidePopover();
  m.showPopover();                 // on top of any open dialog
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => m.hidePopover(), 4000);
}

// Wraps an event handler so that a failure is shown instead of lost.
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { console.error(e); say(e.message || 'Something went wrong.'); } };

// A button that needs a second click, for deleting and removing.
function twice(text, fn, again = 'Click again to delete') {
  const b = el('button', { type: 'button', textContent: text });
  let t = 0;
  b.onclick = guard(async () => {
    if (!t) { b.textContent = again; t = setTimeout(() => { t = 0; b.textContent = text; }, 3000); return; }
    clearTimeout(t); t = 0; b.disabled = true;
    try { await fn(); } finally { b.disabled = false; b.textContent = text; }
  });
  return b;
}

// Marks an area while it is being scrolled, so that its scrollbar shows only then.
const scrollTimers = new WeakMap();
document.addEventListener('scroll', e => {
  const area = e.target;
  if (!area.classList) return;
  area.classList.add('scrolling');
  clearTimeout(scrollTimers.get(area));
  scrollTimers.set(area, setTimeout(() => area.classList.remove('scrolling'), 800));
}, true);

// A button pressed with the mouse gives up the focus, or the next key press would draw a ring around it.
// Runs first (capture), so that a closing dialog does not hand the focus back to it either.
document.addEventListener('click', e => { if (e.detail && e.target.closest('button')) document.activeElement.blur(); }, true);
