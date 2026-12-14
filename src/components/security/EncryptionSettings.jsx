import { useState } from "react";
import { FiLock, FiAlertTriangle, FiCheckCircle, FiShield } from "react-icons/fi";
import Accordion from "../ui/Accordion";
import Modal from "../ui/Modal";
import RecoveryKeyCard from "./RecoveryKeyCard";
import * as e2ee from "../../lib/e2ee";

const groups = (fp) => (fp ? fp.slice(0, 32).match(/.{4}/g).join(" ") : "—");

/** Profile section: what's protected, this device's key, and getting a new recovery key. */
const EncryptionSettings = ({ userId, open, onToggle }) => {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [newKey, setNewKey] = useState(null);
  const [pq, setPq] = useState(e2ee.hasPostQuantum());
  const [pqOpen, setPqOpen] = useState(false);
  const [pqKey, setPqKey] = useState("");

  const turnOnPq = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await e2ee.enablePostQuantum(userId, pqKey);
      setPq(true);
      setPqOpen(false);
      setPqKey("");
    } catch (err) {
      setError(err.message || "Couldn't turn on post-quantum protection.");
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true);
    setError("");
    try {
      setNewKey(await e2ee.resetKeys(userId));
      setConfirm(false);
      setPq(e2ee.hasPostQuantum()); // new keys always include it
    } catch (e) {
      setError(e.message || "Couldn't create new keys.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Accordion title="Encryption" icon={FiLock} open={open} onToggle={onToggle}>
        <div className="pt-4 space-y-4 text-sm">
          <p className="text-ink-300 leading-relaxed">
            Messages, photos, files, voice messages and video circles are <span className="text-white">end-to-end encrypted</span>.
            They are locked on your device and only the people in the chat can unlock them — OSNO&apos;s servers only store locked data.
          </p>
          <div className="flex items-start gap-3 border border-white/15 px-3 py-3">
            <FiShield size={18} className="shrink-0 mt-0.5 text-white" />
            <div className="flex-1 min-w-0">
              <p className="text-white flex items-center gap-2">
                Post-quantum protection
                {pq && (
                  <span className="flex items-center gap-1 text-xs text-ink-300">
                    <FiCheckCircle size={12} /> On
                  </span>
                )}
              </p>
              <p className="mt-1 text-xs text-ink-400 leading-relaxed">
                {pq
                  ? "Messages to you are locked with two methods at once (classic + ML-KEM-768), so even future quantum computers can't open recordings of them."
                  : "Adds a second, quantum-safe lock (ML-KEM-768) to messages sent to you, against data recorded today and attacked by quantum computers later. Needs your recovery key once."}
              </p>
              {!pq && (
                <button onClick={() => setPqOpen(true)} className="btn-solid h-9 mt-3 px-4">
                  Turn on
                </button>
              )}
            </div>
          </div>
          <div>
            <p className="eyebrow mb-1.5">Key fingerprint (ID only)</p>
            <p className="font-mono text-[13px] tracking-wider text-ink-300 break-all">{groups(e2ee.myFingerprint())}</p>
            <p className="mt-2 text-xs text-ink-400 leading-relaxed">
              This only identifies your keys, like a serial number. It is <span className="text-white">not your recovery key</span> and
              can&apos;t unlock anything.
            </p>
          </div>
          <div className="border border-white/15 px-3 py-3">
            <p className="text-white">Your recovery key</p>
            <p className="mt-1 text-xs text-ink-400 leading-relaxed">
              It looks like <span className="font-mono text-ink-200 whitespace-nowrap">K7Q4-PM2X-…</span> (8 groups of 4) and was shown only
              once, when encryption was set up. You need it to unlock your messages on a new device. OSNO doesn&apos;t store it, so it
              can&apos;t be shown again.
            </p>
            <p className="mt-2 text-xs text-ink-400 leading-relaxed">
              Didn&apos;t save it? Create a new one here, while you&apos;re signed in. This device keeps reading all your messages; a new
              device unlocked with the new key reads messages from now on. Contacts will see that your security code changed.
            </p>
          </div>
          <button onClick={() => setConfirm(true)} className="btn-ghost w-full">Create a new recovery key</button>
        </div>
      </Accordion>

      <Modal open={pqOpen} onClose={() => !busy && setPqOpen(false)} title="Post-quantum protection">
        <form onSubmit={turnOnPq}>
          <p className="text-sm text-ink-300 leading-relaxed">
            Enter your recovery key. It&apos;s needed once, so the new quantum-safe key is also saved in your encrypted backup. Your
            security code doesn&apos;t change.
          </p>
          <input
            autoFocus
            value={pqKey}
            onChange={(e) => {
              setPqKey(e.target.value);
              setError("");
            }}
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            autoComplete="off"
            spellCheck={false}
            aria-label="Recovery key"
            className="field mt-4 font-mono tracking-wider"
          />
          {error && <p className="mt-3 text-sm text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
          <p className="mt-3 text-xs text-ink-400">Don&apos;t have it? &ldquo;Create a new recovery key&rdquo; below also turns this on.</p>
          <div className="grid grid-cols-2 gap-3 mt-5">
            <button type="button" onClick={() => setPqOpen(false)} className="btn-ghost" disabled={busy}>Cancel</button>
            <button type="submit" className="btn-solid" disabled={busy || pqKey.replace(/[^a-z0-9]/gi, "").length < 32}>
              {busy ? "Turning on…" : "Turn on"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={confirm} onClose={() => !busy && setConfirm(false)} title="New recovery key">
        <div className="flex gap-3">
          <FiAlertTriangle size={18} className="shrink-0 mt-0.5 text-white" />
          <p className="text-sm text-ink-300 leading-relaxed">
            You&apos;ll get new encryption keys and a new recovery key; the old one stops working. This device can still read
            your earlier messages, but a new device restored with the new key can&apos;t.
          </p>
        </div>
        {error && <p className="mt-4 text-sm text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
        <div className="grid grid-cols-2 gap-3 mt-6">
          <button onClick={() => setConfirm(false)} className="btn-ghost" disabled={busy}>Cancel</button>
          <button onClick={reset} className="btn-solid" disabled={busy}>{busy ? "Creating…" : "Create"}</button>
        </div>
      </Modal>

      {newKey && (
        <div className="fixed inset-0 z-[160] bg-black/80 backdrop-blur-sm overflow-y-auto">
          <div className="min-h-full grid place-items-center p-4">
            <RecoveryKeyCard recoveryKey={newKey} title="Your new recovery key" onDone={() => setNewKey(null)} />
          </div>
        </div>
      )}
    </>
  );
};

export default EncryptionSettings;
