/**
 * OSNO end-to-end encryption — key management + message sealing / opening.
 *
 * - Each account has an identity (ECDH + ECDSA key pair). Private keys live only on the
 *   user's devices (non-extractable) and, encrypted with the user's recovery key, on the server.
 * - Public keys are published in `user_keys`; anyone in a chat encrypts for every member.
 * - Contacts' keys are pinned on first use; a change is shown to the user ("security code changed").
 * - Post-quantum: each identity also has an ML-KEM-768 key (signed by its ECDSA key). Messages to
 *   such users are wrapped with ECDH + ML-KEM together. Once a contact was seen with an ML-KEM key,
 *   sending to them without it is refused (no silent downgrade by the server).
 */
import * as C from "./crypto";
import * as KS from "./keystore";
import { supabase } from "../supabase";

let me = null; // { userId, current: identity, all: [identity, ...older] }

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

// ---------------- public keys of other people ----------------
const keyCache = new Map(); // userId -> { at, current, byKid: Map(kid -> key) }
const KEY_TTL = 60_000;

/** Public keys for these users (verified against their fingerprints). */
export const getKeys = async (userIds, { force = false } = {}) => {
  const ids = [...new Set(userIds)].filter(Boolean);
  const stale = ids.filter((id) => force || !keyCache.has(id) || Date.now() - keyCache.get(id).at > KEY_TTL);
  if (stale.length) {
    const rows = must(
      await supabase.from("user_keys").select("user_id, fp, enc_pub, sig_pub, kem_pub, kem_sig, is_current").in("user_id", stale),
    );
    const fresh = new Map(stale.map((id) => [id, { at: Date.now(), current: null, byKid: new Map() }]));
    for (const r of rows) {
      // never trust the server's fingerprint: recompute it from the keys
      if ((await C.fingerprint(r.enc_pub, r.sig_pub)) !== r.fp) continue;
      // the post-quantum key only counts if the identity itself signed it
      const kemPub = r.kem_pub && (await C.verifyKemKey(r.sig_pub, r.fp, r.kem_pub, r.kem_sig)) ? r.kem_pub : null;
      const key = { userId: r.user_id, fp: r.fp, encPub: r.enc_pub, sigPub: r.sig_pub, kemPub };
      const entry = fresh.get(r.user_id);
      entry.byKid.set(C.keyId(r.fp), key);
      if (r.is_current) entry.current = key;
    }
    fresh.forEach((v, k) => keyCache.set(k, v));
  }
  return Object.fromEntries(ids.map((id) => [id, keyCache.get(id)]));
};

const senderSigKey = async (userId, kid) => {
  let entry = (await getKeys([userId]))[userId];
  if (!entry?.byKid.has(kid)) entry = (await getKeys([userId], { force: true }))[userId]; // they may have just reset
  return entry?.byKid.get(kid)?.sigPub ?? null;
};

// ---------------- my identity ----------------
const publish = async (userId, identity, recoveryKey) => {
  const backup = await C.sealBackup(identity, recoveryKey, userId);
  must(
    await supabase.rpc("publish_identity", {
      p_fp: identity.fp,
      p_enc_pub: identity.encPub,
      p_sig_pub: identity.sigPub,
      p_backup: backup,
      p_kem_pub: identity.kemPub ?? null,
      p_kem_sig: identity.kemSig ?? null,
    }),
  );
};

// on the device the ML-KEM secret is kept encrypted with a device-only key (see keystore)
const toStored = async (id) => {
  const { kemSec, ...rest } = id;
  return kemSec ? { ...rest, kemSealed: await KS.sealLocal(kemSec) } : rest;
};
const hydrate = async (stored) => {
  if (!stored?.kemSealed) return stored;
  const { kemSealed, ...rest } = stored;
  try {
    return { ...rest, kemSec: await KS.openLocal(kemSealed) };
  } catch {
    return rest; // device key gone: this device can't use the post-quantum key
  }
};

/** Save a (non-extractable) identity as this device's current one; older ones are kept for old messages. */
const storeIdentity = async (userId, identity) => {
  const saved = await KS.loadIdentity(userId);
  const olderStored = saved ? [saved.current, ...(saved.older ?? [])].filter((k) => k && k.fp !== identity.fp).slice(0, 10) : [];
  await KS.saveIdentity(userId, { current: await toStored(identity), older: olderStored });
  me = { userId, current: identity, all: [identity, ...(await Promise.all(olderStored.map(hydrate)))] };
  keyCache.delete(userId);
};

const storeLocally = async (userId, identity) =>
  storeIdentity(userId, {
    ...(await C.lockPrivateKeys(identity)),
    encPub: identity.encPub,
    sigPub: identity.sigPub,
    fp: identity.fp,
    ...(identity.kemSec && { kemPub: identity.kemPub, kemSig: identity.kemSig, kemSec: identity.kemSec }),
  });

/** New keys + a new recovery key (first start, or "reset"). Returns the recovery key to show ONCE. */
const createIdentity = async (userId) => {
  const identity = await C.generateIdentity(); // includes the post-quantum key
  const recoveryKey = C.newRecoveryKey();
  await publish(userId, identity, recoveryKey);
  await storeLocally(userId, identity);
  return recoveryKey;
};

/**
 * Prepare encryption for this signed-in user on this device.
 * -> { status: "ready", recoveryKey? }  (recoveryKey only when it was just created)
 * -> { status: "needs-restore" }        (account has keys, this device doesn't: enter recovery key)
 */
export const initEncryption = async (userId) => {
  me = null;
  const [saved, server] = await Promise.all([
    KS.loadIdentity(userId),
    supabase.from("user_keys").select("fp, kem_pub").eq("user_id", userId).eq("is_current", true).maybeSingle().then(must),
  ]);
  if (saved?.current && server?.fp === saved.current.fp) {
    const current = await hydrate(saved.current);
    // post-quantum protection was turned on from another device: this one needs the updated backup
    if (server.kem_pub && !current.kemSec) return { status: "needs-restore", hasOlderLocal: true };
    me = { userId, current, all: [current, ...(await Promise.all((saved.older ?? []).map(hydrate)))] };
    return { status: "ready" };
  }
  if (server?.fp) return { status: "needs-restore", hasOlderLocal: Boolean(saved?.current) };
  return { status: "ready", recoveryKey: await createIdentity(userId) }; // first time ever
};

/** Unlock this device with the recovery key. */
export const restoreWithRecoveryKey = async (userId, recoveryKey) => {
  const row = must(await supabase.from("key_backups").select("fp, backup").eq("user_id", userId).maybeSingle());
  if (!row) throw new Error("No key backup was found for this account.");
  const identity = await C.openBackup(row.backup, recoveryKey, userId); // non-extractable, incl. post-quantum key
  await storeIdentity(userId, identity);
};

/** Is post-quantum protection on for my account (on this device)? */
export const hasPostQuantum = () => Boolean(me?.current.kemSec);

/**
 * Turn on post-quantum protection for an existing account (keys made before it existed).
 * Needs the recovery key, because the encrypted backup must also contain the new key.
 * Fingerprint and security codes stay the same.
 */
export const enablePostQuantum = async (userId, recoveryKey) => {
  if (!me) throw new Error("Encryption isn't unlocked on this device.");
  if (me.current.kemSec) return;
  const row = must(await supabase.from("key_backups").select("fp, backup").eq("user_id", userId).maybeSingle());
  if (!row) throw new Error("No key backup was found for this account.");
  const backupIdentity = await C.openBackup(row.backup, recoveryKey, userId, { extractable: true });
  if (backupIdentity.fp !== me.current.fp) {
    throw new Error("This recovery key belongs to older keys. Create a new recovery key instead (it includes post-quantum protection).");
  }
  const kem = backupIdentity.kemSec
    ? { kemPub: backupIdentity.kemPub, kemSec: backupIdentity.kemSec, kemSig: backupIdentity.kemSig }
    : await C.newKemKeys(me.current.sigPriv, me.current.fp);
  const backup = await C.sealBackup({ ...backupIdentity, ...kem }, recoveryKey, userId);
  must(
    await supabase.rpc("publish_kem_key", { p_fp: me.current.fp, p_kem_pub: kem.kemPub, p_kem_sig: kem.kemSig, p_backup: backup }),
  );
  await storeIdentity(userId, { ...me.current, ...kem });
};

/** Lost the recovery key: new keys. Messages encrypted to the old keys can't be read on new devices. */
export const resetKeys = (userId) => createIdentity(userId);

/** Sign-out: remove the keys from this device. */
export const forgetDevice = async (userId) => {
  me = null;
  decrypted.clear();
  await KS.removeIdentity(userId).catch(() => {});
};

export const isReady = () => Boolean(me);
export const myFingerprint = () => me?.current.fp ?? null;

// ---------------- messages ----------------

/**
 * Who in this chat can receive encrypted messages. -> { recipients, missing: [userId] }
 */
export const recipientsFor = async (memberIds) => {
  if (!me) throw new Error("Encryption isn't unlocked on this device.");
  const keys = await getKeys(memberIds.filter((id) => id !== me.userId));
  const recipients = [{ userId: me.userId, encPub: me.current.encPub, fp: me.current.fp, kemPub: me.current.kemSec ? me.current.kemPub : null }];
  const missing = [];
  for (const id of memberIds) {
    if (id === me.userId) continue;
    const k = keys[id]?.current;
    if (!k) {
      missing.push(id);
      continue;
    }
    // no silent downgrade: if this contact had a post-quantum key before (same keys), it must still be there
    const pin = await KS.loadPin(me.userId, id);
    if (pin && pin.fp === k.fp) {
      if (pin.pq && !k.kemPub) throw new Error("Security check failed: a contact's post-quantum key is missing. Sending was stopped — try again later.");
      if (!pin.pq && k.kemPub) await KS.savePin(me.userId, id, { ...pin, pq: true });
    }
    recipients.push(k);
  }
  return { recipients, missing };
};

/** Encrypt a message payload for its chat. */
export const sealMessage = async ({ chatId, messageId, recipients, payload }) =>
  C.seal(payload, recipients, { chatId, messageId, senderId: me.userId }, { sigPriv: me.current.sigPriv, fp: me.current.fp });

const decrypted = new Map(); // `${id}:${sig}` -> payload | { error }

/**
 * Decrypt a messages row in place of its readable fields. Rows without `enc` (older, from
 * before encryption) are returned unchanged.
 */
export const openRow = async (row) => {
  if (!row?.enc) return row;
  const cacheKey = `${row.id}:${row.enc.sig}`;
  let result = decrypted.get(cacheKey);
  if (!result) {
    try {
      if (!me) throw new C.DecryptError("locked", "Locked");
      const kid = row.enc.k?.[me.userId]?.kid;
      const mine = me.all.find((k) => C.keyId(k.fp) === kid);
      if (!mine) throw new C.DecryptError("not-for-me", "Not encrypted for this device's key");
      const sigPub = row.sender_id === me.userId && C.keyId(me.current.fp) === row.enc.sk
        ? me.current.sigPub
        : await senderSigKey(row.sender_id, row.enc.sk);
      result = await C.open(row.enc, { chatId: row.chat_id, messageId: row.id, senderId: row.sender_id }, { userId: me.userId, ...mine }, sigPub);
    } catch (e) {
      result = { error: e.code ?? "corrupt" };
      if (result.error === "locked") return { ...row, _e2ee: "locked" }; // don't cache: may unlock later
    }
    decrypted.set(cacheKey, result);
    if (decrypted.size > 5000) decrypted.delete(decrypted.keys().next().value);
  }
  if (result.error) return { ...row, body: null, _e2ee: result.error };
  return {
    ...row,
    body: result.t ?? null,
    file_name: result.fn ?? row.file_name,
    mime_type: result.mt ?? row.mime_type,
    duration: result.d ?? row.duration,
    _fk: result.fk,
    _fiv: result.fiv,
    _fv: result.fv ?? 1, // file format (2 = size-padded)
    _fw: result.fw ?? null,
    _lp: result.lp ?? null, // link preview made by the sender (inside the encryption) // "forwarded from" (inside the encryption, so the server can't see it)
    _e2ee: "ok",
  };
};

export const openRows = (rows) => Promise.all((rows ?? []).map(openRow));

// ---------------- calls ----------------

/**
 * New call: a random 256-bit media key, locked for every chat member (like a message) and signed
 * by the caller. The envelope is stored with the call; the call server never sees the key.
 * -> { envelope, missing: [userId] }
 */
export const sealCallKey = async ({ chatId, callId, memberIds }) => {
  const { recipients, missing } = await recipientsFor(memberIds);
  const key = C.randomBytes(32);
  const envelope = await sealMessage({ chatId, messageId: callId, recipients, payload: { purpose: "call", ck: C.b64(key) } });
  return { envelope, key: key.buffer, missing };
};

/** Unlock a call's media key (verifies it was really sent by the caller). -> ArrayBuffer */
export const openCallKey = async ({ envelope, chatId, callId, callerId }) => {
  if (!envelope) throw new Error("This call isn't encrypted.");
  const row = await openRow({ id: callId, chat_id: chatId, sender_id: callerId, enc: envelope });
  if (row._e2ee !== "ok") throw new Error("Couldn't unlock this call's encryption key on this device.");
  const payload = decrypted.get(`${callId}:${envelope.sig}`);
  if (payload?.purpose !== "call" || !payload.ck) throw new Error("Invalid call key.");
  return C.unb64(payload.ck).buffer;
};

export const { encryptFile, decryptFile } = C;

// ---------------- verifying contacts ----------------

/**
 * Trust-on-first-use check for a contact's key.
 * -> { status: "none" | "new" | "same" | "changed", fp, verified }
 */
export const checkContact = async (userId) => {
  if (!me) return { status: "none" };
  const key = (await getKeys([userId], { force: true }))[userId]?.current;
  if (!key) return { status: "none" };
  const pin = await KS.loadPin(me.userId, userId);
  if (!pin) {
    await KS.savePin(me.userId, userId, { fp: key.fp, verified: false, pq: Boolean(key.kemPub) });
    return { status: "new", fp: key.fp, verified: false };
  }
  if (pin.fp === key.fp) return { status: "same", fp: key.fp, verified: Boolean(pin.verified) };
  return { status: "changed", fp: key.fp, verified: false };
};

/** Accept a contact's current key (after a change), optionally as verified. */
export const trustContact = async (userId, fp, verified = false) => {
  if (!me) return;
  const key = (await getKeys([userId]))[userId]?.current;
  await KS.savePin(me.userId, userId, { fp, verified, pq: Boolean(key && key.fp === fp && key.kemPub) });
};

export const safetyNumberWith = async (userId) => {
  if (!me) return null;
  const key = (await getKeys([userId]))[userId]?.current;
  return key ? C.safetyNumber(me.current.fp, key.fp) : null;
};
