import { useCallback, useEffect, useState } from "react";
import { FiKey, FiLogOut, FiAlertTriangle } from "react-icons/fi";
import { LogoMark } from "../ui/Logo";
import RecoveryKeyCard from "./RecoveryKeyCard";
import { useAuth } from "../../lib/AuthContext";
import * as e2ee from "../../lib/e2ee";

const Screen = ({ children }) => (
  <div className="h-full bg-space overflow-y-auto">
    <div className="min-h-full grid place-items-center px-4 py-10 pt-safe pb-safe">{children}</div>
  </div>
);

/**
 * Holds the app until end-to-end encryption is ready on this device:
 *  - first start: keys are created and the recovery key is shown once
 *  - known account on a new device / after logout: unlock with the recovery key
 */
const EncryptionGate = ({ children }) => {
  const { user, signOut } = useAuth();
  const userId = user?.id;
  const [state, setState] = useState({ status: "loading" });
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);

  const init = useCallback(async () => {
    if (!userId) return;
    setState({ status: "loading" });
    try {
      setState(await e2ee.initEncryption(userId));
    } catch (e) {
      console.error(e);
      setState({ status: "error", message: e.message });
    }
  }, [userId]);
  useEffect(() => {
    init();
  }, [init]);

  const unlock = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await e2ee.restoreWithRecoveryKey(userId, input);
      setInput("");
      setState({ status: "ready" });
    } catch (err) {
      setError(err.message || "Couldn't unlock.");
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true);
    setError("");
    try {
      const recoveryKey = await e2ee.resetKeys(userId);
      setConfirmReset(false);
      setState({ status: "ready", recoveryKey });
    } catch (err) {
      setError(err.message || "Couldn't reset keys.");
    } finally {
      setBusy(false);
    }
  };

  if (state.status === "ready" && !state.recoveryKey) return children;

  if (state.status === "ready" && state.recoveryKey) {
    return (
      <Screen>
        <RecoveryKeyCard recoveryKey={state.recoveryKey} onDone={() => setState({ status: "ready" })} />
      </Screen>
    );
  }

  if (state.status === "loading") {
    return (
      <div className="h-full bg-space grid place-items-center">
        <div className="flex flex-col items-center gap-4">
          <LogoMark className="w-14 animate-pulse" />
          <p className="eyebrow">Securing your messages…</p>
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <Screen>
        <div className="w-full max-w-md glass-strong p-6 sm:p-8 text-center">
          <FiAlertTriangle size={28} className="mx-auto text-white" />
          <p className="mt-4 text-white">Couldn&apos;t set up encryption.</p>
          <p className="mt-2 text-sm text-ink-400 break-words">{state.message}</p>
          <div className="grid grid-cols-2 gap-3 mt-6">
            <button onClick={signOut} className="btn-ghost w-full">Log out</button>
            <button onClick={init} className="btn-solid w-full">Try again</button>
          </div>
        </div>
      </Screen>
    );
  }

  // needs-restore
  return (
    <Screen>
      <div className="w-full max-w-md glass-strong p-6 sm:p-8 animate-fade-up">
        {confirmReset ? (
          <>
            <span className="w-12 h-12 rounded-full bg-white text-black grid place-items-center">
              <FiAlertTriangle size={22} />
            </span>
            <h1 className="mt-5 font-display uppercase tracking-wider text-2xl text-white">Reset encryption keys?</h1>
            <p className="mt-2 text-sm text-ink-300 leading-relaxed">
              You&apos;ll get new keys and a new recovery key. Your <span className="text-white">earlier encrypted messages
              can&apos;t be read</span> on this device, and your contacts will see that your security code changed.
              Only do this if your recovery key is lost.
            </p>
            {error && <p className="mt-4 text-sm text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
            <div className="grid grid-cols-2 gap-3 mt-6">
              <button onClick={() => setConfirmReset(false)} className="btn-ghost w-full" disabled={busy}>Cancel</button>
              <button onClick={reset} className="btn-solid w-full" disabled={busy}>{busy ? "Resetting…" : "Reset keys"}</button>
            </div>
          </>
        ) : (
          <form onSubmit={unlock}>
            <span className="w-12 h-12 rounded-full bg-white text-black grid place-items-center">
              <FiKey size={22} />
            </span>
            <h1 className="mt-5 font-display uppercase tracking-wider text-2xl text-white">Unlock your messages</h1>
            <p className="mt-2 text-sm text-ink-300 leading-relaxed">
              Your messages are end-to-end encrypted. Enter your recovery key to read them on this device.
            </p>
            <input
              autoFocus
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setError("");
              }}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-label="Recovery key"
              className="field mt-5 font-mono tracking-wider"
            />
            {error && <p className="mt-3 text-sm text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
            <button type="submit" className="btn-solid w-full mt-5" disabled={busy || input.replace(/[^a-z0-9]/gi, "").length < 32}>
              {busy ? "Unlocking…" : "Unlock"}
            </button>
            <div className="flex items-center justify-between gap-3 mt-5 text-sm">
              <button type="button" onClick={() => setConfirmReset(true)} className="text-ink-400 hover:text-white underline-offset-4 hover:underline">
                I lost my recovery key
              </button>
              <button type="button" onClick={signOut} className="flex items-center gap-1.5 text-ink-400 hover:text-white">
                <FiLogOut size={14} /> Log out
              </button>
            </div>
          </form>
        )}
      </div>
    </Screen>
  );
};

export default EncryptionGate;
