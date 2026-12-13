// Account security: devices (sessions), two-step login (authenticator app), sign-in methods.
import { supabase } from "./supabase";

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

// ---------- devices ----------

/** "Chrome · Windows", "Safari · iPhone", "OSNO app · Android" … from a user agent string. */
export const describeDevice = (ua = "") => {
  const os = /iPhone/i.test(ua)
    ? "iPhone"
    : /iPad/i.test(ua)
      ? "iPad"
      : /Android/i.test(ua)
        ? "Android"
        : /Windows/i.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/i.test(ua)
            ? "Mac"
            : /CrOS/i.test(ua)
              ? "ChromeOS"
              : /Linux/i.test(ua)
                ? "Linux"
                : "Unknown device";
  const app = /OSNO\//.test(ua)
    ? "OSNO app"
    : /Edg\//.test(ua)
      ? "Edge"
      : /OPR\/|Opera/.test(ua)
        ? "Opera"
        : /Firefox|FxiOS/.test(ua)
          ? "Firefox"
          : /SamsungBrowser/.test(ua)
            ? "Samsung Internet"
            : /Chrome|CriOS/.test(ua)
              ? "Chrome"
              : /Safari/.test(ua)
                ? "Safari"
                : "Browser";
  const mobile = /iPhone|iPad|Android|Mobile/i.test(ua);
  return { app, os, mobile, label: `${app} · ${os}` };
};

export const listSessions = async () => must(await supabase.rpc("my_sessions"));
export const revokeSession = async (id) => must(await supabase.rpc("revoke_session", { p_session: id }));
export const signOutOtherDevices = async () => {
  const { error } = await supabase.auth.signOut({ scope: "others" });
  if (error) throw error;
};

// ---------- two-step login (TOTP) ----------

/** { enabled, factor } — the verified authenticator-app factor, if any. */
export const twoStepStatus = async () => {
  const data = must(await supabase.auth.mfa.listFactors());
  const factor = (data.totp ?? []).find((f) => f.status === "verified") ?? null;
  return { enabled: Boolean(factor), factor, unverified: (data.all ?? []).filter((f) => f.status !== "verified") };
};

/** Start turning it on: returns { factorId, qr (data URL), secret }. */
export const startTwoStep = async () => {
  const { unverified } = await twoStepStatus();
  for (const f of unverified) await supabase.auth.mfa.unenroll({ factorId: f.id }); // leftovers of an earlier try
  const data = must(await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `OSNO ${new Date().toISOString().slice(0, 16)}` }));
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
};

/** Check a 6-digit code for a factor (finishes turning it on, or completes a login). */
export const verifyCode = async (factorId, code) => {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, "") });
  if (error) throw new Error(/invalid|expired/i.test(error.message) ? "That code isn't right. Try the current one." : error.message);
};

export const disableTwoStep = async (factorId) => must(await supabase.auth.mfa.unenroll({ factorId }));

/** Does this login still need the second step? -> factorId or null */
export const pendingSecondStep = async () => {
  const data = must(await supabase.auth.mfa.getAuthenticatorAssuranceLevel());
  if (!data) return null;
  if (data.nextLevel !== "aal2" || data.currentLevel === "aal2") return null;
  const { factor } = await twoStepStatus();
  return factor?.id ?? null;
};

// ---------- sign-in methods (email, Google, Apple) ----------

export const enabledProviders = async () => {
  try {
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
    });
    const s = res.ok ? await res.json() : null;
    return { google: Boolean(s?.external?.google), apple: Boolean(s?.external?.apple) };
  } catch {
    return { google: false, apple: false };
  }
};

export const listIdentities = async () => must(await supabase.auth.getUserIdentities()).identities ?? [];

export const linkProvider = async (provider) => {
  const { error } = await supabase.auth.linkIdentity({ provider, options: { redirectTo: window.location.origin } });
  if (error) {
    throw new Error(/manual linking/i.test(error.message) ? "Linking accounts isn't switched on in Supabase yet (Auth → Settings → Allow manual linking)." : error.message);
  }
};

export const unlinkIdentity = async (identity) => must(await supabase.auth.unlinkIdentity(identity));
