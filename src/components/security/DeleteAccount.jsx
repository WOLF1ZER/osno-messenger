import { useState } from "react";
import { FiAlertTriangle, FiTrash2 } from "react-icons/fi";
import Modal from "../ui/Modal";

/** "Delete account" — permanent; asks the user to type DELETE. */
const DeleteAccount = ({ onDelete }) => {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const close = () => {
    if (busy) return;
    setOpen(false);
    setTyped("");
    setError("");
  };

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      await onDelete();
    } catch (e) {
      setError(e.message || "Couldn't delete the account.");
      setBusy(false);
    }
  };

  return (
    <>
      <button onClick={() => setOpen(true)} className="mx-auto mt-4 flex items-center gap-2 text-sm text-ink-400 hover:text-white">
        <FiTrash2 size={14} /> Delete account
      </button>

      <Modal open={open} onClose={close} title="Delete account" className="max-w-md">
        <div className="flex gap-3">
          <FiAlertTriangle size={18} className="shrink-0 mt-0.5 text-white" />
          <div className="text-sm text-ink-300 leading-relaxed">
            <p className="text-white font-semibold">This can&apos;t be undone.</p>
            <ul className="mt-2 space-y-1.5 list-disc pl-4 marker:text-ink-500">
              <li>Your profile, username and photo are deleted.</li>
              <li>Your one-to-one chats are deleted for both people, including files.</li>
              <li>You leave your groups; messages and files you sent there are deleted. If you created a group, the longest-standing member takes over.</li>
              <li>Your encryption keys, devices, call history and settings are deleted.</li>
            </ul>
          </div>
        </div>
        <label className="block mt-5">
          <span className="eyebrow">Type DELETE to confirm</span>
          <input
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setError("");
            }}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="field mt-2 font-mono tracking-widest"
            aria-label="Type DELETE to confirm"
          />
        </label>
        {error && <p className="mt-3 text-sm text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
        <div className="grid grid-cols-2 gap-3 mt-6">
          <button onClick={close} className="btn-ghost" disabled={busy}>Cancel</button>
          <button onClick={confirm} className="btn-solid" disabled={busy || typed.trim() !== "DELETE"}>
            {busy ? "Deleting…" : "Delete forever"}
          </button>
        </div>
      </Modal>
    </>
  );
};

export default DeleteAccount;
