import { useEffect, useState } from "react";
import { FiCheckCircle, FiShield } from "react-icons/fi";
import * as e2ee from "../../lib/e2ee";

/**
 * Security code for a 1:1 chat. Both people see the same 60 digits; comparing them
 * (in person or on a video call) proves nobody is secretly in the middle.
 */
const SafetyNumber = ({ userId, name }) => {
  const [code, setCode] = useState(null);
  const [state, setState] = useState(null); // checkContact result

  useEffect(() => {
    let alive = true;
    (async () => {
      const r = await e2ee.checkContact(userId);
      const c = r.status === "none" ? null : await e2ee.safetyNumberWith(userId);
      if (alive) {
        setState(r);
        setCode(c);
      }
    })().catch((e) => console.warn(e));
    return () => {
      alive = false;
    };
  }, [userId]);

  if (!state) return <p className="pt-4 eyebrow">Loading…</p>;
  if (state.status === "none") {
    return <p className="pt-4 text-sm text-ink-300">{name} hasn&apos;t set up encryption yet.</p>;
  }

  const setVerified = async (verified) => {
    await e2ee.trustContact(userId, state.fp, verified);
    setState((s) => ({ ...s, status: "same", verified }));
  };

  return (
    <div className="pt-4 space-y-4">
      <p className="text-sm text-ink-300 leading-relaxed">
        Messages with {name} are end-to-end encrypted. To make sure, compare this code with the one on {name}&apos;s phone
        (in person or on a video call). If they match, mark it as verified.
      </p>
      <div className="grid grid-cols-4 gap-x-3 gap-y-2 font-mono text-[15px] tracking-wider text-white text-center py-3 border border-white/15 bg-black/30" aria-label="Security code">
        {code?.map((g, i) => <span key={i}>{g}</span>)}
      </div>
      {state.status === "changed" && (
        <p className="text-sm text-white border border-white/25 px-3 py-2">
          This code changed since you last chatted ({name} has a new device or new keys).
        </p>
      )}
      {state.verified && state.status !== "changed" ? (
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm text-white">
            <FiCheckCircle size={16} /> Verified
          </span>
          <button onClick={() => setVerified(false)} className="text-xs uppercase tracking-wider text-ink-400 hover:text-white">
            Clear
          </button>
        </div>
      ) : (
        <button onClick={() => setVerified(true)} className="btn-ghost w-full">
          <FiShield size={15} /> Mark as verified
        </button>
      )}
    </div>
  );
};

export default SafetyNumber;
