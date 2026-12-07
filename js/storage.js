/* Сохранение прогресса в браузере.
 * Основное хранилище — IndexedDB (база «stall-to-chain», хранилище «saves», ключ «current»):
 * журнал может содержать десятки тысяч операций, а localStorage ограничен ~5 МБ.
 * Если IndexedDB недоступна (например, приватный режим), используется localStorage. */
(function () {
  const Shop = (window.Shop = window.Shop || {});
  const DB = 'stall-to-chain';
  const STORE = 'saves';
  const KEY = 'current';

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('no indexedDB'));
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function tx(mode, fn) {
    return openDb().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => { db.close(); resolve(req && req.result); };
      t.onerror = () => { db.close(); reject(t.error); };
    }));
  }

  Shop.Storage = {
    backend: 'indexedDB',
    async load() {
      try {
        const s = await tx('readonly', (st) => st.get(KEY));
        if (s) return s;
      } catch (e) {
        this.backend = 'localStorage';
      }
      try {
        const raw = localStorage.getItem(Shop.SAVE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) { return null; }
    },
    async save(state) {
      if (this.backend === 'indexedDB') {
        try { await tx('readwrite', (st) => st.put(state, KEY)); return; } catch (e) { this.backend = 'localStorage'; }
      }
      try { localStorage.setItem(Shop.SAVE_KEY, JSON.stringify(state)); } catch (e) { console.warn('Не удалось сохранить', e); }
    },
    async clear() {
      try { await tx('readwrite', (st) => st.delete(KEY)); } catch (e) { /* ignore */ }
      try { localStorage.removeItem(Shop.SAVE_KEY); } catch (e) { /* ignore */ }
    },
  };
})();
