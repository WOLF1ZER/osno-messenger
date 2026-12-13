import { FiExternalLink, FiX } from "react-icons/fi";
import { safePreview, splitLinks } from "../../lib/linkPreview";

/** Text with clickable http(s) links (no HTML is ever injected). */
export const LinkifiedText = ({ text, mine }) =>
  splitLinks(text).map((part, i) =>
    part.href ? (
      <a
        key={i}
        href={part.href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className={`underline underline-offset-2 break-all ${mine ? "decoration-black/40" : "decoration-white/40"} hover:decoration-current`}
        onClick={(e) => e.stopPropagation()}
      >
        {part.text}
      </a>
    ) : (
      <span key={i}>{part.text}</span>
    ),
  );

/** Card under a message (or above the message box while writing). The real domain is always shown. */
const LinkPreview = ({ preview, mine = false, onRemove, loading = false, compact = false }) => {
  const p = loading ? null : safePreview(preview);
  if (!p && !loading) return null;
  const box = mine ? "bg-black/[0.06] border-black/15" : "bg-white/[0.05] border-white/10";
  const muted = mine ? "text-black/55" : "text-ink-400";

  const body = loading ? (
    <div className="flex items-center gap-3 p-3">
      <div className="w-12 h-12 rounded-lg bg-white/10 animate-pulse shrink-0" />
      <div className="flex-1 space-y-2">
        <div className="h-3 w-2/3 rounded bg-white/10 animate-pulse" />
        <div className="h-3 w-1/3 rounded bg-white/10 animate-pulse" />
      </div>
    </div>
  ) : (
    <>
      {p.image && !compact && <img src={p.image} alt="" className="w-full max-h-48 object-cover" loading="lazy" />}
      <div className="flex items-start gap-3 p-3">
        {p.image && compact && <img src={p.image} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />}
        <div className="min-w-0 flex-1">
          <p className={`flex items-center gap-1 text-[11px] uppercase tracking-wider font-semibold ${muted}`}>
            <FiExternalLink size={10} className="shrink-0" /> <span className="truncate">{p.host}</span>
          </p>
          {p.title && <p className="mt-0.5 text-[14px] font-semibold leading-snug line-clamp-2 [overflow-wrap:anywhere]">{p.title}</p>}
          {p.description && <p className={`mt-0.5 text-[13px] leading-snug line-clamp-2 [overflow-wrap:anywhere] ${muted}`}>{p.description}</p>}
        </div>
      </div>
    </>
  );

  if (onRemove) {
    return (
      <div className={`relative overflow-hidden rounded-2xl border ${box}`}>
        {body}
        <button onClick={onRemove} className="absolute top-2 right-2 icon-btn w-7 h-7 bg-black/50 text-white" aria-label="Remove link preview">
          <FiX size={14} />
        </button>
      </div>
    );
  }
  return (
    <a
      href={p.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      onClick={(e) => e.stopPropagation()}
      className={`mt-2 block overflow-hidden rounded-xl border ${box} hover:opacity-90 transition-opacity`}
      title={p.url}
    >
      {body}
    </a>
  );
};

export default LinkPreview;
