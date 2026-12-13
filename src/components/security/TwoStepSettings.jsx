import { useEffect, useState } from "react";
import { FiSmartphone, FiCheckCircle, FiCopy, FiCheck } from "react-icons/fi";
import Accordion from "../ui/Accordion";
import Modal from "../ui/Modal";
import CodeInput from "./CodeInput";
import * as sec from "../../lib/security";

/** Turn two-step login (authenticator app) on or off. */
const TwoStepSettings = ({ open, onToggle }) => {
  const [status, setStatus] = useState(null); // { enabled, factor }
  const [setup, setSetup] = useState(null); // { factorId, qr, secret }
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmOff, setConfirmOff] = useState(false);
  const [copied, setCopied] = useState(false);

  const refresh = () => sec.twoStepStatus().then(setStatus).catch((e) => setError(e.message));
  useEffect(() => {
    if (open && !status) refresh();
  }, [open, status]);

  const begin = async () => {
    setBusy(true);
    setError("");
    try {
      setSetup(await sec.startTwoStep());
      setCode("");
    } catch (e) {
      setError(e.message || "Couldn't start setup.");
    } finally {
      setBusy(false);
    }
  };

  const finish = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await sec.verifyCode(setup.factorId, code);
      setSetup(null);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    setError("");
    try {
      await sec.disableTwoStep(status.factor.id);
      setConfirmOff(false);
      await refresh();
    } catch (e) {
      setError(/aal2|assurance/i.test(e.message) ? "Log out and in again with your code, then try again." : e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Accordion title="Two-step login" icon={FiSmartphone} open={open} onToggle={onToggle}>
        <div className="pt-4 space-y-4 text-sm">
          <p className="text-ink-300 leading-relaxed">
            After your password (or Google / Apple), OSNO also asks for a code from an authenticator app
            (Google Authenticator, 1Password, Authy…). Someone who learns your password still can&apos;t get in.
          </p>
          {!status ? (
            <p className="eyebrow">Loading…</p>
          ) : status.enabled ? (
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-white">
                <FiCheckCircle size={16} /> On
              </span>
              <button onClick={() => setConfirmOff(true)} className="btn-ghost h-9">Turn off</button>
            </div>
          ) : (
            <button onClick={begin} disabled={busy} className="btn-solid w-full">
              {busy ? "Starting…" : "Turn on"}
            </button>
          )}
          {error && !setup && !confirmOff && <p className="text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
        </div>
      </Accordion>

      <Modal open={Boolean(setup)} onClose={() => !busy && setSetup(null)} title="Set up two-step login" className="max-w-md">
        {setup && (
          <form onSubmit={finish} className="space-y-4">
            <p className="text-sm text-ink-300">1. Scan this with your authenticator app:</p>
            <div className="grid place-items-center">
              <img src={setup.qr} alt="QR code for your authenticator app" className="w-48 h-48 bg-[#ffffff] p-2" />
            </div>
            <div className="text-xs text-ink-400">
              Can&apos;t scan? Enter this key:
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(setup.secret).then(() => setCopied(true))}
                className="mt-1 w-full flex items-center justify-between gap-2 px-3 py-2 border border-white/15 font-mono text-[13px] text-white break-all text-left"
              >
                {setup.secret} {copied ? <FiCheck size={14} className="shrink-0" /> : <FiCopy size={14} className="shrink-0" />}
              </button>
            </div>
            <p className="text-sm text-ink-300">2. Type the 6-digit code it shows:</p>
            <CodeInput value={code} onChange={setCode} />
            {error && <p className="text-sm text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
            <div className="grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setSetup(null)} className="btn-ghost" disabled={busy}>Cancel</button>
              <button type="submit" className="btn-solid" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Turn on"}</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={confirmOff} onClose={() => !busy && setConfirmOff(false)} title="Turn off two-step login">
        <p className="text-sm text-ink-300 leading-relaxed">Your account will be protected by your password only.</p>
        {error && <p className="mt-4 text-sm text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
        <div className="grid grid-cols-2 gap-3 mt-6">
          <button onClick={() => setConfirmOff(false)} className="btn-ghost" disabled={busy}>Cancel</button>
          <button onClick={turnOff} className="btn-solid" disabled={busy}>{busy ? "Turning off…" : "Turn off"}</button>
        </div>
      </Modal>
    </>
  );
};

export default TwoStepSettings;
