/**
 * OSNO end-to-end encryption — cryptographic core (no storage, no network).
 *
 * Only the browser's built-in WebCrypto is used (audited, constant-time implementations):
 *   - P-256 ECDH        key agreement (per message: a fresh ephemeral key for every message)
 *   - HKDF-SHA-256      key derivation
 *   - AES-256-GCM       authenticated encryption of content, files and wrapped keys
 *   - P-256 ECDSA       signatures, so a message can't be forged or altered by the server
 *
 * Envelope (v1) for one message:
 *   content key K (random 256 bit) encrypts { text, file key, file name, ... } with AES-GCM,
 *   bound to chat id + message id + sender id (AAD), so ciphertext can't be moved elsewhere.
 *   K is wrapped once per recipient (and for the sender's own key) with
 *   AES-GCM(HKDF(ECDH(ephemeral, recipient))).
 *   Everything is signed with the sender's identity key.
 *
 * Post-quantum (hybrid): recipients that have an ML-KEM-768 key (NIST FIPS 203) get their wrap key
 * from HKDF(ECDH secret ‖ ML-KEM secret), so an attacker must break BOTH — today's computers can't
 * break ECDH, future quantum computers can't break ML-KEM. The ML-KEM public key is signed by the
 * identity's ECDSA key, so it's bound to the same fingerprint / security code.
 */

import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const VERSION = 1;
const P256 = { name: "ECDH", namedCurve: "P-256" };
const P256_SIGN = { name: "ECDSA", namedCurve: "P-256" };
const SIGN_ALG = { name: "ECDSA", hash: "SHA-256" };

// ---------- bytes ----------
export const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export const b64 = (bytes) => {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
};
export const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

// ---------- identity keys ----------

/** New identity: an ECDH key (to receive) + an ECDSA key (to sign). Extractable, for the backup. */
export const generateIdentity = async () => {
  const [ecdh, ecdsa] = await Promise.all([
    subtle.generateKey(P256, true, ["deriveBits"]),
    subtle.generateKey(P256_SIGN, true, ["sign", "verify"]),
  ]);
  const encPub = b64(await subtle.exportKey("raw", ecdh.publicKey));
  const sigPub = b64(await subtle.exportKey("raw", ecdsa.publicKey));
  const fp = await fingerprint(encPub, sigPub);
  return {
    encPriv: ecdh.privateKey,
    sigPriv: ecdsa.privateKey,
    encPub,
    sigPub,
    fp,
    ...(await newKemKeys(ecdsa.privateKey, fp)),
  };
};

// ---------- post-quantum key (ML-KEM-768) ----------
const kemStatement = (fp, kemPub) => enc.encode(`osno/v1/kem|${fp}|${kemPub}`);

/** New ML-KEM-768 key pair, signed by the identity's signing key. */
export const newKemKeys = async (sigPriv, fp) => {
  const { publicKey, secretKey } = ml_kem768.keygen(randomBytes(64));
  const kemPub = b64(publicKey);
  const kemSig = b64(await subtle.sign(SIGN_ALG, sigPriv, kemStatement(fp, kemPub)));
  return { kemPub, kemSec: secretKey, kemSig };
};

/** Is this ML-KEM key really signed by the owner of these identity keys? */
export const verifyKemKey = async (sigPub, fp, kemPub, kemSig) => {
  try {
    if (!kemPub || !kemSig || unb64(kemPub).length !== 1184) return false;
    return await subtle.verify(SIGN_ALG, await importSigPub(sigPub), unb64(kemSig), kemStatement(fp, kemPub));
  } catch {
    return false;
  }
};

/** Fingerprint of a public identity (hex SHA-256 of both public keys). */
export const fingerprint = async (encPub, sigPub) =>
  hex(await subtle.digest("SHA-256", concat(enc.encode("osno/v1/id"), unb64(encPub), unb64(sigPub))));

/** Short key id carried in envelopes. */
export const keyId = (fp) => fp.slice(0, 16);

/** Re-import private keys as NON-extractable for storage on the device. */
export const lockPrivateKeys = async ({ encPriv, sigPriv }) => {
  const [e, s] = await Promise.all([subtle.exportKey("pkcs8", encPriv), subtle.exportKey("pkcs8", sigPriv)]);
  return importPrivateKeys(b64(e), b64(s), false);
};

const importPrivateKeys = async (encPkcs8, sigPkcs8, extractable) => {
  const [encPriv, sigPriv] = await Promise.all([
    subtle.importKey("pkcs8", unb64(encPkcs8), P256, extractable, ["deriveBits"]),
    subtle.importKey("pkcs8", unb64(sigPkcs8), P256_SIGN, extractable, ["sign"]),
  ]);
  return { encPriv, sigPriv };
};

const importEncPub = (raw) => subtle.importKey("raw", unb64(raw), P256, false, []);
const importSigPub = (raw) => subtle.importKey("raw", unb64(raw), P256_SIGN, false, ["verify"]);

// ---------- recovery key & encrypted key backup ----------
const B32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I confusion

/** 160-bit random recovery key, shown as XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX */
export const newRecoveryKey = () => {
  const bytes = randomBytes(20);
  let bits = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  const chars = bits.match(/.{5}/g).map((x) => B32[parseInt(x, 2)]).join("");
  return chars.match(/.{4}/g).join("-");
};

export const normalizeRecoveryKey = (input) =>
  String(input ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

const recoveryBytes = (key) => {
  const chars = normalizeRecoveryKey(key);
  if (chars.length !== 32 || [...chars].some((c) => !B32.includes(c))) throw new Error("That recovery key isn't valid.");
  const bits = [...chars].map((c) => B32.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Uint8Array.from(bits.match(/.{8}/g), (x) => parseInt(x, 2));
};

const hkdfAesKey = async (secret, salt, info, usages) => {
  const base = await subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode(info) }, base, { name: "AES-GCM", length: 256 }, false, usages);
};

/** Encrypt the identity's private keys with the recovery key (this blob is stored on the server). */
export const sealBackup = async (identity, recoveryKey, userId) => {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await hkdfAesKey(recoveryBytes(recoveryKey), salt, "osno/v1/backup", ["encrypt"]);
  const [e, s] = await Promise.all([subtle.exportKey("pkcs8", identity.encPriv), subtle.exportKey("pkcs8", identity.sigPriv)]);
  const plain = enc.encode(
    JSON.stringify({
      e: b64(e),
      s: b64(s),
      ep: identity.encPub,
      sp: identity.sigPub,
      ...(identity.kemSec && { k: b64(identity.kemSec), kp: identity.kemPub, ks: identity.kemSig }),
    }),
  );
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(`osno/v1/backup|${userId}`) }, key, plain);
  return { v: VERSION, salt: b64(salt), iv: b64(iv), ct: b64(ct), fp: identity.fp };
};

/** Open the backup with the recovery key -> identity with NON-extractable private keys. */
export const openBackup = async (backup, recoveryKey, userId, { extractable = false } = {}) => {
  const key = await hkdfAesKey(recoveryBytes(recoveryKey), unb64(backup.salt), "osno/v1/backup", ["decrypt"]);
  let plain;
  try {
    plain = await subtle.decrypt(
      { name: "AES-GCM", iv: unb64(backup.iv), additionalData: enc.encode(`osno/v1/backup|${userId}`) },
      key,
      unb64(backup.ct),
    );
  } catch {
    throw new Error("That recovery key doesn't match this account.");
  }
  const { e, s, ep, sp, k, kp, ks } = JSON.parse(dec.decode(plain));
  const priv = await importPrivateKeys(e, s, extractable);
  return { ...priv, encPub: ep, sigPub: sp, fp: await fingerprint(ep, sp), ...(k && { kemSec: unb64(k), kemPub: kp, kemSig: ks }) };
};

// ---------- size padding (hides how long a message / file really is) ----------

/** Message payloads: 256 bytes minimum, then powers of two up to 4 KB, then 4 KB steps. */
export const paddedMessageSize = (n) => (n <= 256 ? 256 : n <= 4096 ? 2 ** Math.ceil(Math.log2(n)) : Math.ceil(n / 4096) * 4096);
/** Files: powers of two (min 1 KB) up to 1 MB, then 1 MB steps. */
export const paddedFileSize = (n) => (n <= 1024 ? 1024 : n <= 1 << 20 ? 2 ** Math.ceil(Math.log2(n)) : Math.ceil(n / (1 << 20)) * (1 << 20));

// JSON allows trailing spaces, so padded payloads still parse as-is
const padJson = (payload) => {
  const bytes = enc.encode(JSON.stringify(payload));
  const out = new Uint8Array(paddedMessageSize(bytes.length)).fill(0x20);
  out.set(bytes);
  return out;
};

// ---------- message envelopes ----------
const aadFor = ({ chatId, messageId, senderId }) => enc.encode(`osno/v1/msg|${chatId}|${messageId}|${senderId}`);

const toSign = (ctx, e) =>
  enc.encode(
    [
      "osno/v1/sig",
      ctx.chatId,
      ctx.messageId,
      ctx.senderId,
      e.sk,
      e.iv,
      e.ct,
      e.epk,
      ...Object.keys(e.k)
        .sort()
        .map((uid) => `${uid}:${e.k[uid].kid}:${e.k[uid].iv}:${e.k[uid].w}${e.k[uid].kc ? `:${e.k[uid].kc}` : ""}`),
    ].join("|"),
  );

const wrapKeyFor = async (ephPriv, recipientEncPub, messageId, userId, epk, usage, kemSecret) => {
  const ecdh = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: await importEncPub(recipientEncPub) }, ephPriv, 256));
  if (!kemSecret) return hkdfAesKey(ecdh, enc.encode(messageId), `osno/v1/wrap|${userId}|${epk}`, [usage]);
  // hybrid: both secrets go into the key derivation
  const combined = concat(ecdh, kemSecret);
  const key = await hkdfAesKey(combined, enc.encode(messageId), `osno/v2/hybrid-wrap|${userId}|${epk}`, [usage]);
  ecdh.fill(0);
  combined.fill(0);
  return key;
};

/**
 * Encrypt `payload` (any JSON) for `recipients` = [{ userId, encPub, fp }] (include yourself).
 * ctx = { chatId, messageId, senderId }, sender = { sigPriv, fp }.
 */
export const seal = async (payload, recipients, ctx, sender) => {
  const aad = aadFor(ctx);
  const cek = randomBytes(32);
  const iv = randomBytes(12);
  const contentKey = await subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, contentKey, padJson(payload));

  const eph = await subtle.generateKey(P256, true, ["deriveBits"]);
  const epk = b64(await subtle.exportKey("raw", eph.publicKey));
  const k = {};
  for (const r of recipients) {
    const wiv = randomBytes(12);
    let kem = null;
    if (r.kemPub) kem = ml_kem768.encapsulate(unb64(r.kemPub)); // post-quantum part
    const wk = await wrapKeyFor(eph.privateKey, r.encPub, ctx.messageId, r.userId, epk, "encrypt", kem?.sharedSecret);
    const w = await subtle.encrypt({ name: "AES-GCM", iv: wiv, additionalData: aad }, wk, cek);
    k[r.userId] = { kid: keyId(r.fp), iv: b64(wiv), w: b64(w), ...(kem && { kc: b64(kem.cipherText) }) };
    kem?.sharedSecret.fill(0);
  }
  cek.fill(0);

  const envelope = { v: VERSION, sk: keyId(sender.fp), iv: b64(iv), ct: b64(ct), epk, k };
  const sig = await subtle.sign(SIGN_ALG, sender.sigPriv, toSign(ctx, envelope));
  return { ...envelope, sig: b64(sig) };
};

export class DecryptError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // "not-for-me" | "bad-signature" | "unknown-sender-key" | "corrupt"
  }
}

/**
 * Open an envelope addressed to `me` = { userId, encPriv, fp }.
 * senderSigPub: the sender's public signing key with id envelope.sk (looked up by the caller).
 */
export const open = async (envelope, ctx, me, senderSigPub) => {
  if (!envelope || envelope.v !== VERSION) throw new DecryptError("corrupt", "Unsupported message format");
  if (!senderSigPub) throw new DecryptError("unknown-sender-key", "Unknown sender key");
  const ok = await subtle.verify(SIGN_ALG, await importSigPub(senderSigPub), unb64(envelope.sig), toSign(ctx, envelope));
  if (!ok) throw new DecryptError("bad-signature", "Signature check failed");

  const mine = envelope.k?.[me.userId];
  if (!mine || mine.kid !== keyId(me.fp)) throw new DecryptError("not-for-me", "Not encrypted for this key");
  const aad = aadFor(ctx);
  try {
    // ECDH is symmetric: my private key + the sender's ephemeral public key give the same secret
    let kemSecret;
    if (mine.kc) {
      if (!me.kemSec) throw new DecryptError("not-for-me", "Post-quantum key missing on this device");
      kemSecret = ml_kem768.decapsulate(unb64(mine.kc), me.kemSec);
    }
    const key = await wrapKeyFor(me.encPriv, envelope.epk, ctx.messageId, me.userId, envelope.epk, "decrypt", kemSecret);
    kemSecret?.fill(0);
    const cek = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: unb64(mine.iv), additionalData: aad }, key, unb64(mine.w)));
    const contentKey = await subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
    cek.fill(0);
    const plain = await subtle.decrypt({ name: "AES-GCM", iv: unb64(envelope.iv), additionalData: aad }, contentKey, unb64(envelope.ct));
    return JSON.parse(dec.decode(plain));
  } catch (e) {
    if (e instanceof DecryptError) throw e;
    throw new DecryptError("corrupt", "Couldn't decrypt");
  }
};

// ---------- files ----------

/**
 * Encrypt file bytes with a fresh key. Format 2: [8-byte real length][file][zero padding], so the
 * stored size only shows a rough size class. Returns the ciphertext blob + key material for the payload.
 */
export const encryptFile = async (blob) => {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const k = await subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const data = new Uint8Array(await blob.arrayBuffer());
  const framed = new Uint8Array(paddedFileSize(data.length + 8));
  new DataView(framed.buffer).setBigUint64(0, BigInt(data.length));
  framed.set(data, 8);
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode("osno/v2/file") }, k, framed);
  return { blob: new Blob([ct], { type: "application/octet-stream" }), fk: b64(key), fiv: b64(iv), fv: 2 };
};

export const decryptFile = async (bytes, fk, fiv, type = "application/octet-stream", fv = 1) => {
  const k = await subtle.importKey("raw", unb64(fk), "AES-GCM", false, ["decrypt"]);
  const aad = enc.encode(fv === 2 ? "osno/v2/file" : "osno/v1/file");
  const plain = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: unb64(fiv), additionalData: aad }, k, bytes));
  if (fv !== 2) return new Blob([plain], { type });
  const len = Number(new DataView(plain.buffer).getBigUint64(0));
  if (len > plain.length - 8) throw new Error("Corrupt file");
  return new Blob([plain.subarray(8, 8 + len)], { type });
};

// ---------- safety numbers ----------

/** 60-digit code both people see identically; compare it in person / on a call to rule out a man-in-the-middle. */
export const safetyNumber = async (fpA, fpB) => {
  const [x, y] = [fpA, fpB].sort();
  const digest = new Uint8Array(await subtle.digest("SHA-512", enc.encode(`osno/v1/safety|${x}|${y}`)));
  const groups = [];
  for (let i = 0; i < 12; i++) {
    const n = ((digest[i * 5] << 24) | (digest[i * 5 + 1] << 16) | (digest[i * 5 + 2] << 8) | digest[i * 5 + 3]) >>> 0;
    groups.push(String(n % 100000).padStart(5, "0"));
  }
  return groups;
};
