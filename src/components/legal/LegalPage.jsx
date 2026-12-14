import { Link } from "react-router-dom";
import { FiArrowLeft } from "react-icons/fi";
import { LogoMark, Wordmark } from "../ui/Logo";
import { LEGAL } from "../../lib/legal";

export const H = ({ children }) => <h2 className="mt-10 mb-3 font-display uppercase tracking-wider text-xl text-white">{children}</h2>;
export const P = ({ children }) => <p className="mt-3 leading-relaxed text-ink-200">{children}</p>;
export const UL = ({ items }) => (
  <ul className="mt-3 space-y-2 list-disc pl-5 text-ink-200 leading-relaxed marker:text-ink-400">
    {items.map((it, i) => (
      <li key={i}>{it}</li>
    ))}
  </ul>
);
export const B = ({ children }) => <span className="text-white font-semibold">{children}</span>;
export const Mail = ({ to }) => (
  <a href={`mailto:${to}`} className="text-white underline underline-offset-2 decoration-white/30 hover:decoration-white break-all">
    {to}
  </a>
);

/** Shared layout for the public Privacy Policy and Terms pages. */
const LegalPage = ({ title, children }) => (
  <div className="h-full bg-space overflow-y-auto">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 sm:px-10 pt-safe h-[calc(4.5rem+env(safe-area-inset-top))] border-b border-white/10 bg-black/80 backdrop-blur-xl">
      <Link to="/" className="flex items-center gap-3" aria-label="OSNO home">
        <LogoMark className="w-7" />
        <Wordmark className="text-base" />
      </Link>
      <nav className="flex items-center gap-5 text-sm">
        <Link to="/privacy" className="text-ink-300 hover:text-white">Privacy</Link>
        <Link to="/terms" className="text-ink-300 hover:text-white">Terms</Link>
      </nav>
    </header>
    <main className="max-w-3xl mx-auto px-5 sm:px-10 py-10 pb-24 text-[15px]">
      <Link to="/" className="inline-flex items-center gap-2 text-sm text-ink-400 hover:text-white">
        <FiArrowLeft size={14} /> Back to {LEGAL.appName}
      </Link>
      <h1 className="mt-6 font-display font-bold uppercase tracking-wide text-white text-4xl sm:text-5xl">{title}</h1>
      <p className="mt-3 eyebrow">Effective {LEGAL.effectiveDate}</p>
      {children}
      <p className="mt-14 pt-6 border-t border-white/10 text-sm text-ink-400">
        {LEGAL.operator} · {LEGAL.address} · <Mail to={LEGAL.contactEmail} />
      </p>
    </main>
  </div>
);

export default LegalPage;
