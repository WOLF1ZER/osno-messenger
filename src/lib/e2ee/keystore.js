/**
 * Device key storage (IndexedDB). Private keys are stored as NON-extractable CryptoKeys:
 * the app can use them, but no script can read their bytes out.
 * Falls back to memory when IndexedDB isn't available (e.g. some private windows).
 */
const DB = "osno-e2ee";
const STORES = ["identity", "pins"];
const memory = { identity: new Map(), pins: new Map() };

let dbPromise = null;
const openDb = () => {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => STORES.forEach((s) => req.result.objectStoreNames.contains(s) || req.result.createObjectStore(s));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
};

const run = async (store, mode, fn) => {
  const db = await openDb();
  if (!db) return fn(null)?.result;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

const get = (store, key) => run(store, "readonly", (s) => (s ? s.get(key) : { result: memory[store].get(key) }));
const put = (store, key, value) =>
  run(store, "readwrite", (s) => {
    if (s) return s.put(value, key);
    memory[store].set(key, value);
  });
const del = (store, key) =>
  run(store, "readwrite", (s) => {
    if (s) return s.delete(key);
    memory[store].delete(key);
  });

// identity: { encPriv, sigPriv (CryptoKey), encPub, sigPub, fp }
export const loadIdentity = (userId) => get("identity", userId);
export const saveIdentity = (userId, identity) => put("identity", userId, identity);
export const removeIdentity = (userId) => del("identity", userId);

// pins (trust on first use): per contact { fp, verified }
const pinKey = (me, other) => `${me}:${other}`;
export const loadPin = (me, other) => get("pins", pinKey(me, other));
export const savePin = (me, other, pin) => put("pins", pinKey(me, other), pin);

// ---------- secrets that WebCrypto can't hold as keys (the ML-KEM secret) ----------
// They are stored encrypted with a NON-extractable AES key that never leaves this device,
// so a copy of the browser's storage alone doesn't reveal them.
const DEVICE_KEY = "__device-key";
const deviceKey = async () => {
  let key = await get("identity", DEVICE_KEY);
  if (!key) {
    key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await put("identity", DEVICE_KEY, key);
  }
  return key;
};

export const sealLocal = async (bytes) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode("osno/local") }, await deviceKey(), bytes);
  return { iv, ct: new Uint8Array(ct) };
};

export const openLocal = async (sealed) =>
  new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.iv, additionalData: new TextEncoder().encode("osno/local") }, await deviceKey(), sealed.ct),
  );
