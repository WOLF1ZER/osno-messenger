// Voice changer for calls: presets, the LiveKit audio processor, and a "test my voice" preview.
// The voice is changed on THIS device before encryption, so the other side (and the server)
// never receives the real voice.
// Served as a plain file from OSNO itself (public/voice-worklet.js): the security policy
// only allows scripts from our own origin, never inlined "data:" scripts.
const workletUrl = "/voice-worklet.js";

export const VOICE_PRESETS = [
  { id: "off", label: "Off", hint: "Your normal voice" },
  { id: "deep", label: "Deep", hint: "Lower voice", pitch: 0.78 },
  { id: "high", label: "High", hint: "Higher voice", pitch: 1.35 },
  { id: "robot", label: "Robot", hint: "Metallic robot voice", pitch: 1, ringFreq: 55, ringMix: 1 },
  { id: "anonymous", label: "Anonymous", hint: "Strongly disguised: lower, thinner and slightly metallic", pitch: 0.84, ringFreq: 28, ringMix: 0.3, band: [280, 3200] },
];

const KEY = "osno:voice";
export const getVoicePreset = () => {
  try {
    const v = localStorage.getItem(KEY);
    return VOICE_PRESETS.some((p) => p.id === v) ? v : "off";
  } catch {
    return "off";
  }
};
export const saveVoicePreset = (id) => {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private mode */
  }
};
export const presetById = (id) => VOICE_PRESETS.find((p) => p.id === id) ?? VOICE_PRESETS[0];

const loaded = new WeakSet();
const ensureWorklet = async (ctx) => {
  if (loaded.has(ctx)) return;
  await ctx.audioWorklet.addModule(workletUrl);
  loaded.add(ctx);
};

/** Build the effect chain in `ctx`: input -> [band filter] -> worklet -> output. */
const buildChain = async (ctx, preset) => {
  await ensureWorklet(ctx);
  const node = new AudioWorkletNode(ctx, "osno-voice", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
  const set = (p) => {
    node.parameters.get("pitch").value = p.pitch ?? 1;
    node.parameters.get("ringFreq").value = p.ringFreq ?? 0;
    node.parameters.get("ringMix").value = p.ringMix ?? 0;
  };
  set(preset);
  const nodes = [];
  if (preset.band) {
    const hp = new BiquadFilterNode(ctx, { type: "highpass", frequency: preset.band[0] });
    const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: preset.band[1] });
    nodes.push(hp, lp);
  }
  nodes.push(node);
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return { first: nodes[0], last: node, nodes, set };
};

/** LiveKit audio TrackProcessor that replaces the microphone track with the changed voice. */
export class VoiceProcessor {
  constructor(presetId) {
    this.name = "osno-voice";
    this.preset = presetById(presetId);
  }

  async init({ track, audioContext }) {
    this.ctx = audioContext;
    if (this.ctx.state !== "running") await this.ctx.resume().catch(() => {});
    if (this.ctx.state !== "running") throw new Error("audio engine not running"); // never send silence
    this.source = this.ctx.createMediaStreamSource(new MediaStream([track]));
    this.chain = await buildChain(this.ctx, this.preset);
    this.dest = this.ctx.createMediaStreamDestination();
    this.source.connect(this.chain.first);
    this.chain.last.connect(this.dest);
    this.processedTrack = this.dest.stream.getAudioTracks()[0];
  }

  async restart(opts) {
    await this.destroy();
    await this.init(opts);
  }

  async destroy() {
    try {
      this.source?.disconnect();
      this.chain?.nodes.forEach((n) => n.disconnect());
      this.dest?.disconnect();
    } catch {
      /* already gone */
    }
  }
}

/**
 * Preview: record a few seconds of your voice, then hear it back with the effect.
 * (Recording first avoids feedback squeal from speakers.)
 */
export const recordSample = async (seconds = 3) => {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  try {
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((res) => (rec.onstop = res));
    rec.start();
    await new Promise((r) => setTimeout(r, seconds * 1000));
    rec.stop();
    await done;
    return new Blob(chunks, { type: rec.mimeType || "audio/webm" });
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
};

/** Play a recorded sample through a preset. Returns a stop() function. */
export const playSample = async (blob, presetId, onEnd) => {
  const ctx = new AudioContext();
  const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const chain = await buildChain(ctx, presetById(presetId));
  src.connect(chain.first);
  chain.last.connect(ctx.destination);
  src.onended = () => {
    ctx.close().catch(() => {});
    onEnd?.();
  };
  src.start();
  return () => {
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
  };
};

/** For tests / diagnostics: run a buffer through a preset offline. */
export const renderOffline = async (samples, sampleRate, presetId) => {
  const ctx = new OfflineAudioContext(1, samples.length, sampleRate);
  const buf = ctx.createBuffer(1, samples.length, sampleRate);
  buf.copyToChannel(samples, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const chain = await buildChain(ctx, presetById(presetId));
  src.connect(chain.first);
  chain.last.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0);
};
