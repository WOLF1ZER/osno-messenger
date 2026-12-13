import { useEffect, useState } from "react";
import { FiCheck } from "react-icons/fi";
import Modal from "../ui/Modal";

/**
 * "Clear chat history?" — Cancel / Clear. The chat stays in the list, only the messages go.
 * everyoneLabel: text of the "also for ..." option, or null when you may only clear it for yourself.
 */
const ClearHistoryModal = ({ open, onClose, onConfirm, chatName, everyoneLabel }) => {
  const [forEveryone, setForEveryone] = useState(false);
  useEffect(() => {
    if (open) setForEveryone(false);
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title="Clear history">
      <p className="text-sm text-ink-300 leading-relaxed">
        Delete all messages in <span className="text-white [overflow-wrap:anywhere]">{chatName}</span>? The chat stays in your list.
        This can&apos;t be undone.
      </p>
      {everyoneLabel && (
        <button
          type="button"
          role="checkbox"
          aria-checked={forEveryone}
          onClick={() => setForEveryone((v) => !v)}
          className="mt-5 w-full flex items-center gap-3 text-left text-sm text-white"
        >
          <span
            className={`w-5 h-5 shrink-0 grid place-items-center border transition-colors ${
              forEveryone ? "bg-white border-white text-black" : "border-white/30"
            }`}
          >
            {forEveryone && <FiCheck size={14} strokeWidth={3} />}
          </span>
          <span className="[overflow-wrap:anywhere]">{everyoneLabel}</span>
        </button>
      )}
      <div className="grid grid-cols-2 gap-3 mt-6">
        <button onClick={onClose} className="btn-ghost">Cancel</button>
        <button
          onClick={() => {
            onClose();
            onConfirm(forEveryone);
          }}
          className="btn-solid"
        >
          Clear
        </button>
      </div>
    </Modal>
  );
};

export default ClearHistoryModal;
