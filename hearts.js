// Hearts sent live to everyone looking at the same album or pick (Supabase Realtime Broadcast). Never stored.
const Hearts = (() => {
  let room = null, joined = false, leaving = null, queue = [], timer = 0;

  function leave() {
    clearTimeout(timer); timer = 0; queue = []; joined = false;
    if (room) leaving = db.removeChannel(room).catch(() => {});
    room = null;
  }
  // token: the share token, so only people with the link can join. show(id, x, y): draws a heart that someone else sent.
  async function join(token, show) {
    leave();
    if (!db) return;
    const now = visit;
    await leaving;                 // the same room cannot be entered again before it is left
    if (now !== visit) return;
    const mine = room = db.channel('hearts:' + token, { config: { broadcast: { self: false } } });
    mine.on('broadcast', { event: 'hearts' }, ({ payload }) => {
      const list = Array.isArray(payload?.list) ? payload.list.slice(0, 20) : [];   // anyone with the link can send anything
      list.forEach((h, i) => setTimeout(() => { if (room === mine && Array.isArray(h)) show(String(h[0]), +h[1], +h[2]); }, i * 70));
    }).subscribe(status => { if (room === mine) joined = status === 'SUBSCRIBED'; });
  }
  // The first heart goes out at once; quick taps after it travel together, to stay within the free plan's message limit.
  function send(id, x, y) {
    if (!joined) return;
    if (queue.length < 20) queue.push([id, +x.toFixed(2), +y.toFixed(2)]);
    if (!timer) flush();
  }
  function flush() {
    timer = 0;
    if (!queue.length) return;
    room.send({ type: 'broadcast', event: 'hearts', payload: { list: queue } });
    queue = [];
    timer = setTimeout(flush, 300);
  }
  return { join, leave, send, joined: () => joined };
})();
