const DB_NAME = 'mcb-vehicle-status-db';
const DB_VERSION = 2;
const STORE = 'vehicles';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      let store;
      if (!db.objectStoreNames.contains(STORE)) {
        store = db.createObjectStore(STORE, { keyPath: 'id' });
      } else {
        store = req.transaction.objectStore(STORE);
      }

      // indexes (safe re-create)
      const idxs = ['plate','owner','regoExpiry','wofExpiry','updatedAt','regoHold'];
      for (const name of idxs) {
        if (!store.indexNames.contains(name)) {
          store.createIndex(name, name, { unique:false });
        }
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(db, mode='readonly') {
  return db.transaction(STORE, mode).objectStore(STORE);
}

export async function getAllVehicles() {
  const db = await openDB();
  return await new Promise((resolve, reject) => {
    const req = tx(db).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function upsertVehicle(vehicle) {
  const db = await openDB();
  return await new Promise((resolve, reject) => {
    const req = tx(db, 'readwrite').put(vehicle);
    req.onsuccess = () => resolve(vehicle);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteVehicle(id) {
  const db = await openDB();
  return await new Promise((resolve, reject) => {
    const req = tx(db, 'readwrite').delete(id);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

export async function clearAll() {
  const db = await openDB();
  return await new Promise((resolve, reject) => {
    const req = tx(db, 'readwrite').clear();
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}
