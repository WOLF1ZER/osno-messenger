import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { enabledProviders } from "../../lib/security";

const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);

const AppleIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M16.37 12.78c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.47.83-.72 0-1.82-.81-3-.79-1.54.02-2.96.9-3.75 2.27-1.6 2.78-.41 6.89 1.15 9.14.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.78.74 2.99.72 1.24-.02 2.02-1.12 2.77-2.23.88-1.27 1.24-2.51 1.26-2.57-.03-.01-2.4-.92-2.42-3.67zM14.1 6.03c.63-.77 1.06-1.83.94-2.89-.91.04-2.02.61-2.67 1.37-.58.67-1.1 1.76-.96 2.8 1.02.08 2.06-.52 2.69-1.28z" />
  </svg>
);

/** "Continue with Google / Apple". Providers are switched on in Supabase (see OSNO guide). */
const SocialLogin = ({ onError }) => {
  const [busy, setBusy] = useState(null);
  const [enabled, setEnabled] = useState(null); // { google, apple } as switched on in Supabase

  useEffect(() => {
    enabledProviders().then(setEnabled);
  }, []);

  const go = async (provider) => {
    setBusy(provider);
    onError?.("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin, ...(provider === "google" && { queryParams: { prompt: "select_account" } }) },
    });
    if (error) {
      setBusy(null);
      onError?.(/not enabled|unsupported provider/i.test(error.message) ? `Sign-in with ${provider === "google" ? "Google" : "Apple"} isn't set up yet.` : error.message);
    }
  };

  if (!enabled || (!enabled.google && !enabled.apple)) return null;

  return (
    <div className="mt-6">
      <div className="flex items-center gap-4 mb-5">
        <span className="divider flex-1" />
        <span className="eyebrow">or</span>
        <span className="divider flex-1" />
      </div>
      <div className="grid gap-3">
        {enabled.google && <button type="button" onClick={() => go("google")} disabled={Boolean(busy)} className="btn-ghost w-full h-12 normal-case tracking-normal text-[14px] text-white">
          <GoogleIcon /> {busy === "google" ? "Opening Google…" : "Continue with Google"}
        </button>}
        {enabled.apple && <button type="button" onClick={() => go("apple")} disabled={Boolean(busy)} className="btn-ghost w-full h-12 normal-case tracking-normal text-[14px] text-white">
          <AppleIcon /> {busy === "apple" ? "Opening Apple…" : "Continue with Apple"}
        </button>}
      </div>
    </div>
  );
};

export default SocialLogin;
