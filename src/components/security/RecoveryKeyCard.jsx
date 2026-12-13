import { useState } from "react";
import { FiCopy, FiCheck, FiDownload, FiShield } from "react-icons/fi";

/** Shows a freshly created recovery key ONCE: copy / save, confirm, continue. */
const RecoveryKeyCard = ({ recoveryKey, onDone, title = "Your recovery key" }) => {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the key is still visible */
    }
  };

  const download = () => {
    const text = `OSNO recovery key\n\n${recoveryKey}\n\nKeep it private. You need it to read your encrypted messages on a new device or after logging out.\n`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "osno-recovery-key.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="w-full max-w-md glass-strong p-6 sm:p-8 animate-fade-up">
      <span className="w-12 h-12 rounded-full bg-white text-black grid place-items-center">
        <FiShield size={22} />
      </span>
      <h1 className="mt-5 font-display uppercase tracking-wider text-2xl text-white">{title}</h1>
      <p className="mt-2 text-sm text-ink-300 leading-relaxed">
        Your messages are end-to-end encrypted: only you and the people you talk to can read them — not even OSNO.
        Save this key somewhere safe (a password manager is ideal). You&apos;ll need it to read your messages on a new
        device or after logging out. <span className="text-white">Nobody can recover it for you.</span>
      </p>

      <p
        className="mt-5 px-4 py-4 border border-white/20 bg-black/40 font-mono text-[15px] sm:text-base tracking-wider text-white text-center break-all select-all"
        aria-label="Recovery key"
      >
        {recoveryKey}
      </p>
      <div className="grid grid-cols-2 gap-3 mt-3">
        <button onClick={copy} className="btn-ghost w-full">
          {copied ? <FiCheck size={15} /> : <FiCopy size={15} />} {copied ? "Copied" : "Copy"}
        </button>
        <button onClick={download} className="btn-ghost w-full">
          <FiDownload size={15} /> Save file
        </button>
      </div>

      <label className="mt-5 flex items-start gap-3 text-sm text-ink-200 cursor-pointer">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 w-4 h-4 accent-white" />
        I saved my recovery key in a safe place.
      </label>
      <button onClick={onDone} disabled={!saved} className="btn-solid w-full mt-5">
        Continue
      </button>
    </div>
  );
};

export default RecoveryKeyCard;
