import { useState } from "react";
import { FiEyeOff } from "react-icons/fi";
import Accordion from "../ui/Accordion";
import Toggle from "../ui/Toggle";
import { previewsEnabled, setPreviewsEnabled } from "../../lib/linkPreview";

/** Who learns what about you: online status / last seen, read receipts. */
const PrivacySettings = ({ me, open, onToggle, onChange }) => {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  const [previews, setPreviews] = useState(previewsEnabled);

  const set = async (key, value) => {
    setBusy(key);
    setError("");
    try {
      await onChange({ [key]: value });
    } catch (e) {
      setError(e.message || "Couldn't save.");
    } finally {
      setBusy(null);
    }
  };

  const row = "flex items-start justify-between gap-4 py-3 border-b border-white/10 last:border-0";
  return (
    <Accordion title="Privacy" icon={FiEyeOff} open={open} onToggle={onToggle}>
      <div className="pt-2 text-sm">
        <div className={row}>
          <div>
            <p className="text-white">Show online status &amp; last seen</p>
            <p className="text-xs text-ink-400 mt-1">
              Only people you share a chat with can ever see it. When off, everyone sees &ldquo;last seen recently&rdquo; and the server
              doesn&apos;t keep your real last-seen time.
            </p>
          </div>
          <Toggle checked={me.showLastSeen} onChange={(v) => busy || set("show_last_seen", v)} label="Show online status and last seen" />
        </div>
        <div className={row}>
          <div>
            <p className="text-white">Read receipts</p>
            <p className="text-xs text-ink-400 mt-1">When off, others don&apos;t see &ldquo;Seen&rdquo; when you read their messages.</p>
          </div>
          <Toggle checked={me.readReceipts} onChange={(v) => busy || set("read_receipts", v)} label="Read receipts" />
        </div>
        <div className={row}>
          <div>
            <p className="text-white">Link previews</p>
            <p className="text-xs text-ink-400 mt-1">
              Shows a card for links you send. OSNO&apos;s server fetches the page once for you (and keeps nothing); the preview is
              sent encrypted, so the people you write to never contact the website. Turn off to never send links to the server.
            </p>
          </div>
          <Toggle
            checked={previews}
            onChange={(v) => {
              setPreviews(v);
              setPreviewsEnabled(v);
            }}
            label="Link previews"
          />
        </div>
        {error && <p className="mt-3 text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
      </div>
    </Accordion>
  );
};

export default PrivacySettings;
