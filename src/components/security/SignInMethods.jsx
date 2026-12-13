import { useCallback, useEffect, useState } from "react";
import { FiKey, FiMail, FiCheck } from "react-icons/fi";
import Accordion from "../ui/Accordion";
import * as sec from "../../lib/security";

const NAMES = { email: "Email & password", google: "Google", apple: "Apple" };

/** Which ways you can sign in: email, Google, Apple — connect or disconnect them. */
const SignInMethods = ({ open, onToggle }) => {
  const [identities, setIdentities] = useState(null);
  const [providers, setProviders] = useState({ google: false, apple: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null);

  const load = useCallback(() => {
    sec.listIdentities().then(setIdentities).catch((e) => setError(e.message));
    sec.enabledProviders().then(setProviders);
  }, []);
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const has = (p) => identities?.find((i) => i.provider === p);
  const rows = ["email", ...["google", "apple"].filter((p) => providers[p] || has(p))];

  const connect = async (p) => {
    setBusy(p);
    setError("");
    try {
      await sec.linkProvider(p); // leaves the page for Google / Apple
    } catch (e) {
      setError(e.message);
      setBusy(null);
    }
  };
  const disconnect = async (identity) => {
    setBusy(identity.provider);
    setError("");
    try {
      await sec.unlinkIdentity(identity);
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Accordion title="Sign-in methods" icon={FiKey} open={open} onToggle={onToggle}>
      <div className="pt-4 space-y-3 text-sm">
        {!identities && !error && <p className="eyebrow">Loading…</p>}
        {identities &&
          rows.map((p) => {
            const id = has(p);
            return (
              <div key={p} className="flex items-center gap-3 px-3 py-3 border border-white/10">
                <FiMail size={18} className="shrink-0 text-ink-300" />
                <div className="flex-1 min-w-0">
                  <p className="text-white">{NAMES[p]}</p>
                  <p className="text-xs text-ink-400 truncate">{id ? id.identity_data?.email ?? "Connected" : "Not connected"}</p>
                </div>
                {id ? (
                  identities.length > 1 && p !== "email" ? (
                    <button onClick={() => disconnect(id)} disabled={Boolean(busy)} className="btn-ghost h-9 px-3">
                      {busy === p ? "…" : "Disconnect"}
                    </button>
                  ) : (
                    <FiCheck size={16} className="text-white" />
                  )
                ) : p !== "email" ? (
                  <button onClick={() => connect(p)} disabled={Boolean(busy)} className="btn-ghost h-9 px-3">
                    {busy === p ? "Opening…" : "Connect"}
                  </button>
                ) : null}
              </div>
            );
          })}
        {error && <p className="text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
      </div>
    </Accordion>
  );
};

export default SignInMethods;
