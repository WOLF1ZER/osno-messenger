import { useEffect, useMemo, useState } from "react";
import { FiSearch, FiCheck, FiCornerUpRight, FiLock } from "react-icons/fi";
import Modal from "../ui/Modal";
import Avatar from "../ui/Avatar";
import Toggle from "../ui/Toggle";

const MAX_TARGETS = 10;

/**
 * Choose where to forward: tick one or more chats, optionally hide who wrote the original.
 * chats: [{ id, name, avatar, isGroup, blocked }]
 */
const ForwardPicker = ({ open, count, chats, onClose, onForward }) => {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState([]);
  const [showSender, setShowSender] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setPicked([]);
    setShowSender(true);
    setBusy(false);
  }, [open]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return chats.filter((c) => !c.blocked && (!q || c.name.toLowerCase().includes(q)));
  }, [chats, query]);

  const toggle = (id) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_TARGETS ? p : [...p, id]));

  const go = async () => {
    setBusy(true);
    try {
      await onForward(picked, { showSender });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={() => !busy && onClose()} title="Forward" className="max-w-md !p-0 !pt-6 h-[min(640px,85vh)] flex flex-col [&>div:first-child]:px-6">
      <div className="px-5 pb-3 shrink-0">
        <p className="text-sm text-ink-300 flex items-center gap-2">
          <FiCornerUpRight size={14} /> {count === 1 ? "1 message" : `${count} messages`}
        </p>
        <label className="mt-3 flex items-center gap-2 field h-11">
          <FiSearch size={16} className="text-ink-400 shrink-0" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats" className="flex-1 min-w-0 bg-transparent outline-none" aria-label="Search chats" />
        </label>
      </div>

      <ul className="flex-1 min-h-0 overflow-y-auto px-3" role="listbox" aria-multiselectable="true" aria-label="Chats">
        {list.map((c) => {
          const on = picked.includes(c.id);
          return (
            <li key={c.id}>
              <button
                role="option"
                aria-selected={on}
                onClick={() => toggle(c.id)}
                className={`w-full flex items-center gap-3 px-2 py-2.5 rounded-xl text-left transition-colors ${on ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"}`}
              >
                <Avatar name={c.name} src={c.avatar} size="sm" group={c.isGroup} />
                <span className="flex-1 min-w-0 truncate text-white">{c.name}</span>
                <span className={`w-6 h-6 shrink-0 rounded-full grid place-items-center border transition-colors ${on ? "bg-white border-white text-black" : "border-white/30"}`}>
                  {on && <FiCheck size={14} strokeWidth={3} />}
                </span>
              </button>
            </li>
          );
        })}
        {!list.length && <li className="p-6 text-center eyebrow">No chats</li>}
      </ul>

      <div className="shrink-0 p-5 border-t border-white/10 space-y-4">
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-ink-200">Show who wrote it</span>
          <Toggle checked={showSender} onChange={() => setShowSender((v) => !v)} label="Show who wrote it" />
        </div>
        <p className="flex items-start gap-2 text-xs text-ink-400">
          <FiLock size={12} className="shrink-0 mt-0.5" /> Forwarded messages are encrypted again for each chat — the server never links them to the original.
        </p>
        <button onClick={go} disabled={!picked.length || busy} className="btn-solid w-full">
          {busy ? "Forwarding…" : picked.length > 1 ? `Forward to ${picked.length} chats` : "Forward"}
        </button>
      </div>
    </Modal>
  );
};

export default ForwardPicker;
