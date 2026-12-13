import { useState } from "react";
import { FiLock, FiAlertTriangle } from "react-icons/fi";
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

  const reset = async () => {
    setBusy(true);
    setError("");
    try {
      setNewKey(await e2ee.resetKeys(userId));
      setConfirm(false);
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
          <div>
            <p className="eyebrow mb-1.5">Your key fingerprint</p>
            <p className="font-mono text-[13px] tracking-wider text-white break-all">{groups(e2ee.myFingerprint())}</p>
          </div>
          <p className="text-xs text-ink-400 leading-relaxed">
            Lost your recovery key? Create a new one while you&apos;re still signed in here. Your keys change, so contacts
            will see that your security code changed.
          </p>
          <button onClick={() => setConfirm(true)} className="btn-ghost w-full">New recovery key</button>
        </div>
      </Accordion>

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
