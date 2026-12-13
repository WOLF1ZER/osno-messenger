/** 6-digit code from an authenticator app. */
const CodeInput = ({ value, onChange, autoFocus = true, label = "6-digit code" }) => (
  <input
    autoFocus={autoFocus}
    inputMode="numeric"
    autoComplete="one-time-code"
    pattern="[0-9]*"
    maxLength={7}
    value={value}
    onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
    placeholder="000000"
    aria-label={label}
    className="field text-center font-mono text-2xl tracking-[0.5em]"
  />
);

export default CodeInput;
