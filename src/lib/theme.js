// Appearance: "dark" (default), "light", or "system" (follow the phone / computer).
import { useEffect, useState } from "react";

const KEY = "osno:theme";
const listeners = new Set();

export const getThemePref = () => {
  try {
    return localStorage.getItem(KEY) || "dark";
  } catch {
    return "dark";
  }
};

const systemLight = () => window.matchMedia?.("(prefers-color-scheme: light)").matches;
export const resolveTheme = (pref = getThemePref()) => (pref === "light" || (pref === "system" && systemLight()) ? "light" : "dark");

export const applyTheme = () => {
  const theme = resolveTheme();
  document.documentElement.setAttribute("data-theme", theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#000000" : "#f6f6f7");
  document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.setAttribute("content", theme === "dark" ? "black" : "default");
  listeners.forEach((fn) => fn(theme));
};

export const setThemePref = (pref) => {
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    /* private mode */
  }
  applyTheme();
};

// follow the system setting live
window.matchMedia?.("(prefers-color-scheme: light)").addEventListener?.("change", () => getThemePref() === "system" && applyTheme());

/** Current resolved theme ("light" | "dark"), re-rendering on change. */
export const useResolvedTheme = () => {
  const [theme, setTheme] = useState(resolveTheme);
  useEffect(() => {
    listeners.add(setTheme);
    return () => listeners.delete(setTheme);
  }, []);
  return theme;
};
