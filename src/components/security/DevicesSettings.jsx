import { useCallback, useEffect, useState } from "react";
import { FiMonitor, FiSmartphone, FiLogOut } from "react-icons/fi";
import Accordion from "../ui/Accordion";
import Modal from "../ui/Modal";
import * as sec from "../../lib/security";
import { formatLastSeen } from "../../lib/format";

/** Where you're logged in, with "sign out" per device or for all others. */
const DevicesSettings = ({ open, onToggle }) => {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(null); // session | "all"
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError("");
    sec
      .listSessions()
      .then(setList)
      .catch((e) => setError(e.message || "Couldn't load devices."));
  }, []);
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const signOut = async () => {
    setBusy(true);
    setError("");
    try {
      if (confirm === "all") await sec.signOutOtherDevices();
      else await sec.revokeSession(confirm.id);
      setConfirm(null);
      load();
    } catch (e) {
      setError(e.message || "Couldn't sign out that device.");
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  const others = (list ?? []).filter((s) => !s.is_current);

  return (
    <>
      <Accordion title="Devices" icon={FiMonitor} open={open} onToggle={onToggle}>
        <div className="pt-4 space-y-3 text-sm">
          <p className="text-ink-300">Where your account is logged in. Sign out anything you don&apos;t recognise.</p>
          {!list && !error && <p className="eyebrow">Loading…</p>}
          {list?.map((s) => {
            const d = sec.describeDevice(s.user_agent ?? "");
            const Icon = d.mobile ? FiSmartphone : FiMonitor;
            return (
              <div key={s.id} className="flex items-center gap-3 px-3 py-3 border border-white/10">
                <Icon size={20} className="shrink-0 text-ink-300" />
                <div className="flex-1 min-w-0">
                  <p className="text-white truncate">
                    {d.label}
                    {s.is_current && <span className="ml-2 px-2 py-0.5 rounded-full bg-white text-black text-[10px] font-semibold uppercase tracking-wider align-middle">This device</span>}
                  </p>
                  <p className="text-xs text-ink-400 truncate">
                    {s.is_current ? "Active now" : formatLastSeen(Date.parse(s.last_active)).replace(/^last seen /, "Active ")}
                    {s.ip && ` · IP ${s.ip}`}
                    {s.aal === "aal2" && " · 2-step ✓"}
                  </p>
                </div>
                {!s.is_current && (
                  <button onClick={() => setConfirm(s)} className="icon-btn w-9 h-9 border border-white/15" aria-label={`Sign out ${d.label}`} title="Sign out">
                    <FiLogOut size={15} />
                  </button>
                )}
              </div>
            );
          })}
          {others.length > 1 && (
            <button onClick={() => setConfirm("all")} className="btn-ghost w-full">Sign out all other devices</button>
          )}
          {error && <p className="text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
        </div>
      </Accordion>

      <Modal open={Boolean(confirm)} onClose={() => !busy && setConfirm(null)} title="Sign out device">
        <p className="text-sm text-ink-300 leading-relaxed">
          {confirm === "all"
            ? "Sign out every other device? They'll need your password (and recovery key) to get back in."
            : `Sign out ${confirm ? sec.describeDevice(confirm.user_agent ?? "").label : ""}? It's logged out within an hour at the latest, and its encryption keys are removed the next time it opens.`}
        </p>
        <div className="grid grid-cols-2 gap-3 mt-6">
          <button onClick={() => setConfirm(null)} className="btn-ghost" disabled={busy}>Cancel</button>
          <button onClick={signOut} className="btn-solid" disabled={busy}>{busy ? "Signing out…" : "Sign out"}</button>
        </div>
      </Modal>
    </>
  );
};

export default DevicesSettings;
