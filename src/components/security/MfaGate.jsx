import { useCallback, useEffect, useState } from "react";
import { FiSmartphone, FiLogOut } from "react-icons/fi";
import { LogoMark } from "../ui/Logo";
import CodeInput from "./CodeInput";
import { useAuth } from "../../lib/AuthContext";
import * as sec from "../../lib/security";

/** If two-step login is on, ask for the authenticator code before anything else. */
const MfaGate = ({ children }) => {
  const { user, signOut } = useAuth();
  const [factorId, setFactorId] = useState(undefined); // undefined = checking, null = not needed
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const check = useCallback(() => {
    setFactorId(undefined);
    // fail closed: if the check itself fails, don't let the app open
    sec.pendingSecondStep().then(setFactorId).catch(() => setFactorId("error"));
  }, []);
  useEffect(() => {
    if (user?.id) check();
  }, [user?.id, check]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await sec.verifyCode(factorId, code);
      setFactorId(null);
    } catch (err) {
      setError(err.message);
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  if (factorId === null) return children;
  if (factorId === "error") {
    return (
      <div className="h-full bg-space grid place-items-center px-4">
        <div className="w-full max-w-sm glass-strong p-6 text-center">
          <p className="text-white">Couldn&apos;t check your login.</p>
          <p className="mt-2 text-sm text-ink-400">Check your connection and try again.</p>
          <div className="grid grid-cols-2 gap-3 mt-6">
            <button onClick={signOut} className="btn-ghost w-full">Log out</button>
            <button onClick={check} className="btn-solid w-full">Try again</button>
          </div>
        </div>
      </div>
    );
  }
  if (factorId === undefined) {
    return (
      <div className="h-full bg-space grid place-items-center">
        <LogoMark className="w-14 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="h-full bg-space overflow-y-auto">
      <div className="min-h-full grid place-items-center px-4 py-10 pt-safe pb-safe">
        <form onSubmit={submit} className="w-full max-w-sm glass-strong p-6 sm:p-8 animate-fade-up">
          <span className="w-12 h-12 rounded-full bg-white text-black grid place-items-center">
            <FiSmartphone size={22} />
          </span>
          <h1 className="mt-5 font-display uppercase tracking-wider text-2xl text-white">Two-step login</h1>
          <p className="mt-2 text-sm text-ink-300">Enter the 6-digit code from your authenticator app.</p>
          <div className="mt-5">
            <CodeInput value={code} onChange={setCode} />
          </div>
          {error && <p className="mt-3 text-sm text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
          <button type="submit" className="btn-solid w-full mt-5" disabled={busy || code.length !== 6}>
            {busy ? "Checking…" : "Continue"}
          </button>
          <button type="button" onClick={signOut} className="mt-5 mx-auto flex items-center gap-1.5 text-sm text-ink-400 hover:text-white">
            <FiLogOut size={14} /> Use another account
          </button>
        </form>
      </div>
    </div>
  );
};

export default MfaGate;
