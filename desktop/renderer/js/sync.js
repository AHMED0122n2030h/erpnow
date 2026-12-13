/* ERPNOW offline edition — sync engine.
   Writes go to IndexedDB and are queued (dirty). The engine pushes the queue when
   the network is there and pulls what other devices wrote. Last-write-wins per
   record on a revision counter (rev), ties settled by the server's arrival order. */
(function () {
  const Store = window.ERPNOW_STORE;
  const CFG = window.ERPNOW_CONFIG;

  // Empty = this machine's own hub (127.0.0.1). A LAN hub is just a URL in the
  // branding profile, so the single-machine case never depends on the network.
  const base = () => (((window.ERPNOW_BRANDING && window.ERPNOW_BRANDING.relayUrl) || CFG.relayUrl || '')).replace(/\/$/, '');

  const transport = {
    async push(device, records) {
      const res = await fetch(base() + '/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device, records }),
        cache: 'no-store'
      });
      if (!res.ok) throw new Error('push ' + res.status);
      return res.json();
    },
    async pull(device, since) {
      const res = await fetch(base() + '/api/pull?device=' + encodeURIComponent(device) + '&since=' + since, { cache: 'no-store' });
      if (!res.ok) throw new Error('pull ' + res.status);
      return res.json();
    }
  };

  const listeners = new Set();
  const state = {
    online: navigator.onLine,
    syncing: false,
    pending: 0,
    lastSyncAt: null,
    lastError: null,
    pushed: 0,
    pulled: 0,
    device: null,
    serverSeen: false
  };
  let timer = null;

  function emit() { listeners.forEach(fn => { try { fn(state); } catch (e) { console.error(e); } }); }

  async function refreshPending() {
    state.pending = await Store.dirtyCount();
    emit();
  }

  async function push() {
    const recs = await Store.dirty();
    if (!recs.length) return 0;
    const payload = recs.map(r => ({ col: r.col, id: r.id, rev: r.rev || 0, u: r.u, deleted: r.deleted ? 1 : 0, data: r.data }));
    const out = await transport.push(state.device, payload);
    await Store.markClean(recs);
    state.pushed += out.applied || 0;
    return out.applied || 0;
  }

  // Pull is ordered by the server's own arrival counter (sv), so it does not
  // depend on any device clock either.
  async function pull() {
    const since = (await Store.meta('lastSv')) || 0;
    const out = await transport.pull(state.device, since);
    let applied = 0;
    for (const rec of out.records || []) {
      if (await Store.applyRemote(rec)) applied++;
    }
    if (out.sv) await Store.meta('lastSv', out.sv);
    state.pulled += applied;
    state.serverSeen = true;
    return applied;
  }

  async function tick() {
    if (state.syncing) return;
    state.syncing = true; emit();
    try {
      if (!navigator.onLine) throw new Error('offline');
      await push();
      await pull();
      state.lastSyncAt = new Date();
      state.lastError = null;
      state.online = true;
    } catch (e) {
      state.lastError = String(e.message || e);
      if (/offline|Failed to fetch|NetworkError|load failed/i.test(state.lastError)) state.online = false;
    } finally {
      state.syncing = false;
      await refreshPending();
    }
  }

  const Sync = {
    state,
    onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async start() {
      state.device = (await Store.meta('deviceId')) || null;
      if (!state.device) {
        state.device = 'dev-' + Math.random().toString(36).slice(2, 8);
        await Store.meta('deviceId', state.device);
      }
      await refreshPending();
      window.addEventListener('online', () => { state.online = true; emit(); tick(); });
      window.addEventListener('offline', () => { state.online = false; emit(); });
      await tick();
      clearInterval(timer);
      timer = setInterval(tick, CFG.syncIntervalMs || 5000);
      return state.device;
    },
    stop() { clearInterval(timer); },
    tick,
    async flush() { await tick(); return state; }
  };

  window.ERPNOW_SYNC = Sync;
})();
