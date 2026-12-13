import { useState } from "react";
import { FiSun, FiMoon, FiMonitor } from "react-icons/fi";
import Accordion from "../ui/Accordion";
import { getThemePref, setThemePref } from "../../lib/theme";

const OPTIONS = [
  { id: "dark", label: "Dark", icon: FiMoon },
  { id: "light", label: "Light", icon: FiSun },
  { id: "system", label: "System", icon: FiMonitor },
];

/** Light / dark / follow the device. */
const AppearanceSettings = ({ open, onToggle }) => {
  const [pref, setPref] = useState(getThemePref);
  return (
    <Accordion title="Appearance" icon={FiSun} open={open} onToggle={onToggle}>
      <div className="pt-4">
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
          {OPTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="radio"
              aria-checked={pref === id}
              onClick={() => {
                setPref(id);
                setThemePref(id);
              }}
              className={`h-20 flex flex-col items-center justify-center gap-2 border text-xs font-semibold uppercase tracking-wider transition-colors ${
                pref === id ? "bg-white text-black border-white" : "border-white/15 text-ink-300 hover:border-white/40 hover:text-white"
              }`}
            >
              <Icon size={18} /> {label}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-ink-400">Dark is the default. System follows your phone or computer setting. Calls always use the dark screen.</p>
      </div>
    </Accordion>
  );
};

export default AppearanceSettings;
