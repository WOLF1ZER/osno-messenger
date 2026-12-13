/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      // Monochrome palette as CSS variables, so the light theme can flip it (see src/index.css).
      colors: {
        white: "rgb(var(--c-white) / <alpha-value>)",
        black: "rgb(var(--c-black) / <alpha-value>)",
        ink: Object.fromEntries(
          [950, 900, 850, 800, 700, 600, 500, 400, 300, 200, 100].map((n) => [n, `rgb(var(--ink-${n}) / <alpha-value>)`]),
        ),
      },
      fontFamily: {
        sans: ['"Barlow"', "system-ui", "sans-serif"],
        display: ['"Barlow Condensed"', '"Barlow"', "sans-serif"],
      },
      letterSpacing: {
        wider2: "0.18em",
        widest2: "0.32em",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: 0, transform: "translateY(8px)" },
          "100%": { opacity: 1, transform: "translateY(0)" },
        },
        ring: {
          "0%": { transform: "scale(1)", opacity: 0.5 },
          "100%": { transform: "scale(2.2)", opacity: 0 },
        },
        pop: {
          "0%": { transform: "scale(0.4) rotate(-30deg)", opacity: 0 },
          "100%": { transform: "scale(1) rotate(0)", opacity: 1 },
        },
        bar: {
          "0%,100%": { transform: "scaleY(0.35)" },
          "50%": { transform: "scaleY(1)" },
        },
      },
      animation: {
        "fade-up": "fade-up .35s ease-out both",
        ring: "ring 2.4s cubic-bezier(.2,.6,.4,1) infinite",
        bar: "bar 1s ease-in-out infinite",
        pop: "pop .22s cubic-bezier(.2,.8,.3,1.2) both",
      },
    },
  },
  plugins: [],
};
