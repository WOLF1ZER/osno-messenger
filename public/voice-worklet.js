/* OSNO voice changer worklet — see src/lib/voice/index.js */
// OSNO voice changer: runs inside the browser's audio thread (low latency, ~20 ms).
// Pitch shifting with two crossfaded read heads on a delay line, plus an optional
// ring modulator for robot-like voices.

class OsnoVoice extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "pitch", defaultValue: 1, minValue: 0.5, maxValue: 2, automationRate: "k-rate" },
      { name: "ringFreq", defaultValue: 0, minValue: 0, maxValue: 500, automationRate: "k-rate" },
      { name: "ringMix", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" },
    ];
  }

  constructor() {
    super();
    this.win = Math.round(sampleRate * 0.04); // 40 ms grain
    this.buf = new Float32Array(this.win * 4);
    this.w = 0;
    this.phase = 0;
    this.ringPhase = 0;
  }

  read(delay) {
    const n = this.buf.length;
    let pos = this.w - delay;
    while (pos < 0) pos += n;
    const i = Math.floor(pos);
    const f = pos - i;
    return this.buf[i % n] * (1 - f) + this.buf[(i + 1) % n] * f;
  }

  process(inputs, outputs, params) {
    const input = inputs[0]?.[0];
    const output = outputs[0];
    if (!output?.[0]) return true;
    const out = output[0];
    if (!input) {
      out.fill(0);
      return true;
    }
    const pitch = params.pitch[0];
    const ringFreq = params.ringFreq[0];
    const ringMix = params.ringMix[0];
    const n = this.buf.length;
    const step = (1 - pitch) / this.win;
    const ringStep = (2 * Math.PI * ringFreq) / sampleRate;

    for (let i = 0; i < input.length; i++) {
      this.buf[this.w] = input[i];
      let y = input[i];
      if (pitch !== 1) {
        this.phase += step;
        this.phase -= Math.floor(this.phase); // keep in [0, 1)
        const p2 = (this.phase + 0.5) % 1;
        // triangle crossfade: the two heads never both jump at once
        const g1 = 1 - Math.abs(2 * this.phase - 1);
        const g2 = 1 - Math.abs(2 * p2 - 1);
        y = this.read(this.phase * this.win + 1) * g1 + this.read(p2 * this.win + 1) * g2;
      }
      if (ringMix > 0) {
        this.ringPhase += ringStep;
        if (this.ringPhase > 2 * Math.PI) this.ringPhase -= 2 * Math.PI;
        y = y * (1 - ringMix) + y * Math.sin(this.ringPhase) * ringMix * 1.6;
      }
      out[i] = y;
      this.w = (this.w + 1) % n;
    }
    for (let c = 1; c < output.length; c++) output[c].set(out);
    return true;
  }
}

registerProcessor("osno-voice", OsnoVoice);
