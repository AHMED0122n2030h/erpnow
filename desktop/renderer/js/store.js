/* ERPNOW offline edition — local store.
   Every record lives in IndexedDB first. The network is never in the write path. */
(function () {
  const DB = 'erpnow-offline', VER = 1;
  let dbp = null, seq = 0;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, VER);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('rec')) db.createObjectStore('rec', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      try { out = fn(s); } catch (e) { rej(e); return; }
      t.oncomplete = () => res(out && typeof out === 'object' && 'result' in out && !Array.isArray(out) ? out.result : out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }

  const stamp = () => Date.now() * 1000 + (seq = (seq + 1) % 1000);

  const Store = {
    ready: () => open(),

    async meta(k, v) {
      if (v === undefined) {
        const row = await tx('meta', 'readonly', s => s.get(k));
        return row ? row.v : undefined;
      }
      await tx('meta', 'readwrite', s => s.put({ k, v }));
      return v;
    },

    async all(col) {
      const rows = await tx('rec', 'readonly', s => s.getAll());
      return rows.filter(r => r.col === col && !r.deleted).map(r => r.data);
    },

    async record(col, id) {
      return tx('rec', 'readonly', s => s.get(col + '/' + id));
    },

    // rev is a per-record counter, not a clock: a device with a wrong clock
    // cannot outrank a newer edit. u is kept only to show when it happened.
    async put(col, id, data, opts) {
      const key = col + '/' + id;
      const prev = await this.record(col, id);
      const rev = ((prev && prev.rev) || 0) + 1;
      const rec = {
        key, col, id, rev,
        u: (opts && opts.u) || Date.now(),
        sv: (prev && prev.sv) || 0,
        dirty: opts && opts.dirty === false ? 0 : 1,
        deleted: 0, data
      };
      await tx('rec', 'readwrite', s => s.put(rec));
      return rec;
    },

    async remove(col, id) {
      const key = col + '/' + id;
      const prev = await this.record(col, id);
      await tx('rec', 'readwrite', s => s.put({
        key, col, id, rev: ((prev && prev.rev) || 0) + 1, u: Date.now(), sv: (prev && prev.sv) || 0,
        dirty: 1, deleted: 1, data: prev ? prev.data : null
      }));
    },

    async dirty() {
      const rows = await tx('rec', 'readonly', s => s.getAll());
      return rows.filter(r => r.dirty === 1);
    },

    async dirtyCount() {
      return (await this.dirty()).length;
    },

    // Newer revision wins. Equal revisions are settled by the server's arrival
    // order (sv), never by a device clock.
    async applyRemote(remote) {
      const key = remote.col + '/' + remote.id;
      const prev = await tx('rec', 'readonly', s => s.get(key));
      if (prev) {
        const prevRev = prev.rev || 0, nextRev = remote.rev || 0;
        if (nextRev < prevRev) return false;
        if (nextRev === prevRev && (remote.sv || 0) <= (prev.sv || 0)) return false;
      }
      await tx('rec', 'readwrite', s => s.put({
        key, col: remote.col, id: remote.id, rev: remote.rev || 0, u: remote.u || 0, sv: remote.sv || 0,
        dirty: 0, deleted: remote.deleted ? 1 : 0, data: remote.data
      }));
      return true;
    },

    async markClean(recs) {
      const db = await open();
      await new Promise((res, rej) => {
        const t = db.transaction('rec', 'readwrite');
        const s = t.objectStore('rec');
        for (const r of recs) {
          const g = s.get(r.key);
          g.onsuccess = () => {
            const cur = g.result;
            if (cur && cur.rev === r.rev) { cur.dirty = 0; s.put(cur); }
          };
        }
        t.oncomplete = res; t.onerror = () => rej(t.error);
      });
    },

    async counts() {
      const rows = await tx('rec', 'readonly', s => s.getAll());
      const by = {};
      let dirty = 0;
      for (const r of rows) {
        if (r.deleted) continue;
        by[r.col] = (by[r.col] || 0) + 1;
        if (r.dirty) dirty++;
      }
      return { by, dirty, total: rows.length };
    },

    async wipe() {
      await tx('rec', 'readwrite', s => s.clear());
      await tx('meta', 'readwrite', s => s.clear());
    }
  };

  window.ERPNOW_STORE = Store;
})();
