import { useRef, useState } from "react";
import { FiSliders, FiMic, FiPlay, FiSquare, FiCheck } from "react-icons/fi";
import Accordion from "../ui/Accordion";
import { VOICE_PRESETS, getVoicePreset, playSample, recordSample, saveVoicePreset } from "../../lib/voice";

/** Profile section: choose a voice for calls and hear how it sounds. */
const VoiceSettings = ({ open, onToggle }) => {
  const [preset, setPreset] = useState(getVoicePreset);
  const [sample, setSample] = useState(null);
  const [state, setState] = useState("idle"); // idle | recording | playing
  const [error, setError] = useState("");
  const stopRef = useRef(null);

  const choose = (id) => {
    setPreset(id);
    saveVoicePreset(id);
  };

  const record = async () => {
    setError("");
    setState("recording");
    try {
      setSample(await recordSample(3));
    } catch (e) {
      setError(e.name === "NotAllowedError" ? "Microphone access was denied." : "Couldn't record.");
    } finally {
      setState("idle");
    }
  };

  const play = async () => {
    if (state === "playing") {
      stopRef.current?.();
      setState("idle");
      return;
    }
    setError("");
    try {
      setState("playing");
      stopRef.current = await playSample(sample, preset, () => setState("idle"));
    } catch {
      setState("idle");
      setError("Couldn't play the sample in this browser.");
    }
  };

  return (
    <Accordion title="Voice changer" icon={FiSliders} open={open} onToggle={onToggle}>
      <div className="pt-4 space-y-4 text-sm">
        <p className="text-ink-300 leading-relaxed">
          Change how you sound in calls. The effect is applied on your device <span className="text-white">before</span> the call is
          encrypted, so nobody receives your real voice. You can also switch it during a call (&ldquo;Voice&rdquo; at the top).
        </p>
        <div role="radiogroup" aria-label="Voice" className="grid gap-2">
          {VOICE_PRESETS.map((p) => (
            <button
              key={p.id}
              role="radio"
              aria-checked={preset === p.id}
              onClick={() => choose(p.id)}
              className={`flex items-center justify-between gap-3 px-4 py-3 border text-left transition-colors ${
                preset === p.id ? "border-white bg-white/[0.06]" : "border-white/10 hover:border-white/30"
              }`}
            >
              <span>
                <span className="block text-white">{p.label}</span>
                <span className="block text-xs text-ink-400">{p.hint}</span>
              </span>
              {preset === p.id && <FiCheck size={16} className="shrink-0 text-white" />}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button onClick={record} disabled={state !== "idle"} className="btn-ghost w-full">
            <FiMic size={15} /> {state === "recording" ? "Recording 3 s…" : sample ? "Record again" : "Record 3 s"}
          </button>
          <button onClick={play} disabled={!sample || state === "recording"} className="btn-solid w-full">
            {state === "playing" ? <FiSquare size={13} /> : <FiPlay size={14} />} {state === "playing" ? "Stop" : "Hear it"}
          </button>
        </div>
        {error && <p className="text-ink-200 border border-white/20 px-3 py-2">{error}</p>}
        <p className="text-xs text-ink-400 leading-relaxed">
          Note: a voice effect makes you harder to recognise by sound, but it isn&apos;t complete anonymity — the way you speak and what you
          say can still give you away.
        </p>
      </div>
    </Accordion>
  );
};

export default VoiceSettings;
