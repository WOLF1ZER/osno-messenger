import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalE2EEKeyProvider, Room, RoomEvent, Track, isE2EESupported } from "livekit-client";
import E2EEWorker from "livekit-client/e2ee-worker?worker";
import { openCallKey } from "./e2ee";
import { VoiceProcessor, getVoicePreset, saveVoicePreset } from "./voice";
import { LIVEKIT_URL } from "./supabase";
import { getLivekitToken } from "./api";

// Sharing the screen: desktop browsers only (phones' browsers can't capture the screen).
const canShareScreen = () =>
  typeof navigator !== "undefined" &&
  Boolean(navigator.mediaDevices?.getDisplayMedia) &&
  !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Snapshot of one person in the room, for rendering a tile. */
const snapshot = (p, isLocal, speakers) => {
  const cam = p.getTrackPublication(Track.Source.Camera);
  const mic = p.getTrackPublication(Track.Source.Microphone);
  const screen = p.getTrackPublication(Track.Source.ScreenShare);
  return {
    id: p.identity,
    name: p.name || p.identity,
    isLocal,
    videoTrack: cam?.track && !cam.isMuted ? cam.track : null,
    screenTrack: screen?.track && !screen.isMuted ? screen.track : null,
    encrypted: Boolean(p.isEncrypted),
    micOn: Boolean(mic?.track) && !mic.isMuted,
    speaking: speakers.has(p.identity),
  };
};

/**
 * Joins the LiveKit room for a call (1:1 or group) and keeps a list of participants
 * with their video tracks. Remote audio is played through hidden <audio> elements.
 * `enabled` = true once we should be in the room (caller: immediately; others: after joining).
 */
export const useLiveKitRoom = ({ callId, enabled, video, chatId, callerId, keyEnvelope }) => {
  const roomRef = useRef(null);
  const audioContainerRef = useRef(null);
  const [state, setState] = useState("idle"); // idle | connecting | connected | error
  const [participants, setParticipants] = useState([]); // local first, then remotes
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(video);
  const [screenOn, setScreenOn] = useState(false);
  const [encrypted, setEncrypted] = useState(false); // end-to-end encryption is on for this call
  // voice changer: applied to my microphone on this device, before encryption
  const [voice, setVoiceState] = useState(getVoicePreset);
  const voiceRef = useRef(voice);
  const voiceCtxRef = useRef(null);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [error, setError] = useState(null);
  const [audioBlocked, setAudioBlocked] = useState(false); // browser autoplay policy blocked call sound
  const speakerOnRef = useRef(true);
  // where the other person's voice plays: "speaker" (loud) or "ear" (earpiece / quiet, for holding to the ear)
  const [output, setOutput] = useState(video ? "speaker" : "ear");
  const outputRef = useRef(output);
  const [facing, setFacing] = useState("user"); // front ("user") or back ("environment") camera
  const facingRef = useRef("user");
  const [canFlip, setCanFlip] = useState(false);
  // iPhone/iPad pause the mic of web apps in the background:
  const [awayPeers, setAwayPeers] = useState(() => new Set()); // people who left the app (their sound is paused)
  const [resumedNotice, setResumedNotice] = useState(false); // "your mic was paused while you were away"
  const micOnRef = useRef(true);
  const camOnRef = useRef(video);

  useEffect(() => {
    if (!enabled || !callId) return;
    if (!LIVEKIT_URL) {
      setState("error");
      setError("VITE_LIVEKIT_URL is not set — add it to .env.local.");
      return;
    }
    let cancelled = false;
    let speakers = new Set();
    const container = audioContainerRef.current;
    // End-to-end encryption: audio, video and screen are encrypted on this device with the call's
    // key (which only the chat members can unlock); the call server only relays scrambled frames.
    const supportsE2EE = isE2EESupported();
    const keyProvider = supportsE2EE ? new ExternalE2EEKeyProvider() : null;
    const worker = supportsE2EE ? new E2EEWorker() : null;
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      ...(keyProvider && { e2ee: { keyProvider, worker } }),
    });
    roomRef.current = room;

    const refresh = () => {
      if (cancelled) return;
      setParticipants([
        snapshot(room.localParticipant, true, speakers),
        ...[...room.remoteParticipants.values()].map((p) => snapshot(p, false, speakers)),
      ]);
    };

    room
      .on(RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) {
          // play the other person's voice through an <audio> element
          const el = track.attach();
          el.autoplay = true;
          el.setAttribute("playsinline", "");
          el.muted = !speakerOnRef.current;
          (audioContainerRef.current ?? document.body).appendChild(el);
          applyOutput(outputRef.current, [el]);
          // phones/Safari block sound that wasn't started by a tap -> ask the user to tap
          el.play?.().catch(() => !cancelled && setAudioBlocked(true));
        }
        refresh();
      })
      .on(RoomEvent.TrackUnsubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) track.detach().forEach((el) => el.remove());
        refresh();
      })
      .on(RoomEvent.TrackMuted, refresh)
      .on(RoomEvent.TrackUnmuted, refresh)
      .on(RoomEvent.LocalTrackPublished, refresh)
      .on(RoomEvent.LocalTrackPublished, (pub) => {
        // the mic can be restarted (e.g. after the app was in the background): keep the voice effect on it
        if (pub?.source === Track.Source.Microphone && voiceRef.current !== "off") applyVoiceRef.current?.(voiceRef.current);
      })
      .on(RoomEvent.LocalTrackUnpublished, (pub) => {
        // stopped from the browser's own "Stop sharing" bar
        if (pub?.source === Track.Source.ScreenShare && !cancelled) setScreenOn(false);
        refresh();
      })
      .on(RoomEvent.ParticipantConnected, refresh)
      .on(RoomEvent.ParticipantDisconnected, refresh)
      .on(RoomEvent.ActiveSpeakersChanged, (list) => {
        speakers = new Set(list.map((p) => p.identity));
        refresh();
      })
      .on(RoomEvent.AudioPlaybackStatusChanged, () => !cancelled && setAudioBlocked(!room.canPlaybackAudio))
      .on(RoomEvent.DataReceived, (payload, participant) => {
        // "away" / "back" signals from people whose phone paused the app
        try {
          const msg = JSON.parse(new TextDecoder().decode(payload));
          if (!participant?.identity || !["away", "back"].includes(msg.t)) return;
          setAwayPeers((prev) => {
            const next = new Set(prev);
            if (msg.t === "away") next.add(participant.identity);
            else next.delete(participant.identity);
            return next;
          });
        } catch {
          /* not ours */
        }
      })
      .on(RoomEvent.ParticipantDisconnected, (p) =>
        setAwayPeers((prev) => {
          if (!prev.has(p.identity)) return prev;
          const next = new Set(prev);
          next.delete(p.identity);
          return next;
        }),
      )
      .on(RoomEvent.EncryptionError, (err) => {
        console.warn("call encryption", err);
        if (!cancelled) setError("Someone's audio or video couldn't be decrypted. They may need to rejoin the call.");
      })
      .on(RoomEvent.ParticipantEncryptionStatusChanged, refresh)
      .on(RoomEvent.Disconnected, () => !cancelled && setState("idle"));

    (async () => {
      try {
        setState("connecting");
        if (!keyProvider) {
          throw new Error("This browser can't make end-to-end encrypted calls. Please update it, or use Chrome, Safari or Firefox.");
        }
        const key = await openCallKey({ envelope: keyEnvelope, chatId, callId, callerId });
        await keyProvider.setKey(key);
        await room.setE2EEEnabled(true);
        if (!cancelled) setEncrypted(true);
        const { token } = await getLivekitToken(callId);
        if (cancelled) return;
        await room.connect(LIVEKIT_URL, token);
        if (cancelled) return room.disconnect();
        // unlock playback of remote audio (works when the browser still counts the user's tap)
        await room.startAudio().catch(() => {});
        if (!cancelled) setAudioBlocked(!room.canPlaybackAudio);
        applyOutput(outputRef.current);
        await room.localParticipant.setMicrophoneEnabled(true);
        if (voiceRef.current !== "off") await applyVoiceRef.current?.(voiceRef.current);
        if (video) await room.localParticipant.setCameraEnabled(true, { facingMode: "user" });
        detectCameras();
        setState("connected");
        refresh();
      } catch (e) {
        console.error(e);
        if (!cancelled) {
          setState("error");
          setError(e.name === "NotAllowedError" ? "Microphone / camera permission was denied." : e.message || "Couldn't connect the call.");
        }
      }
    })();

    return () => {
      cancelled = true;
      Promise.resolve(room.disconnect()).finally(() => worker?.terminate());
      roomRef.current = null;
      setEncrypted(false);
      container?.querySelectorAll("audio").forEach((a) => a.remove());
    };
    // applyOutput / detectCameras are stable callbacks (no deps) defined below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callId, enabled, video, chatId, callerId, keyEnvelope]);

  /**
   * iPhone/iPad: leaving the app pauses web-app microphones. Tell the others ("stepped away"),
   * and when we're back restart sound + mic (+ camera) automatically.
   */
  useEffect(() => {
    if (state !== "connected" || !isIOS()) return;
    let hiddenAt = 0;
    const send = (t) =>
      roomRef.current?.localParticipant
        .publishData(new TextEncoder().encode(JSON.stringify({ t })), { reliable: true, topic: "presence" })
        .catch(() => {});
    const recover = async () => {
      const room = roomRef.current;
      if (!room) return;
      await room.startAudio().catch(() => {});
      setAudioBlocked(!room.canPlaybackAudio);
      const lp = room.localParticipant;
      const dead = (pub) => !pub?.track || pub.track.mediaStreamTrack?.readyState === "ended";
      try {
        if (micOnRef.current && dead(lp.getTrackPublication(Track.Source.Microphone))) {
          await lp.setMicrophoneEnabled(false);
          await lp.setMicrophoneEnabled(true);
        }
        if (camOnRef.current && dead(lp.getTrackPublication(Track.Source.Camera))) {
          await lp.setCameraEnabled(false);
          await lp.setCameraEnabled(true, { facingMode: facingRef.current });
        }
      } catch (e) {
        console.warn("recover failed", e);
      }
    };
    const onChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        send("away");
      } else if (hiddenAt) {
        const away = Date.now() - hiddenAt;
        hiddenAt = 0;
        send("back");
        recover();
        if (away > 1500) {
          setResumedNotice(true);
          setTimeout(() => setResumedNotice(false), 6000);
        }
      }
    };
    document.addEventListener("visibilitychange", onChange);
    window.addEventListener("pagehide", onChange);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
      window.removeEventListener("pagehide", onChange);
    };
  }, [state]);

  /** Is there more than one camera (front + back)? Labels are only known after permission. */
  const detectCameras = useCallback(async () => {
    try {
      const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
      setCanFlip(cams.length > 1 || window.matchMedia?.("(pointer: coarse)").matches);
    } catch {
      setCanFlip(false);
    }
  }, []);

  /**
   * Route the other person's voice to the loudspeaker or the earpiece.
   * Browsers expose this differently, so we use what's available:
   *  - iPhone/iPad (Safari 16.4+): the Audio Session API ("play-and-record" = phone-call style routing)
   *  - Android / desktop Chrome: an "earpiece"/"receiver" output via setSinkId, if the browser lists one
   *  - otherwise: play it much quieter in "ear" mode, so it's comfortable when held to the ear
   */
  const applyOutput = useCallback(async (mode, els) => {
    const audios = els ?? [...(audioContainerRef.current?.querySelectorAll("audio") ?? [])];
    let routed = false;
    try {
      if (navigator.audioSession) {
        navigator.audioSession.type = mode === "ear" ? "play-and-record" : "auto";
        routed = mode === "ear";
      }
    } catch {
      /* not supported */
    }
    try {
      const canSink = audios.length && typeof audios[0].setSinkId === "function";
      if (canSink) {
        const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput");
        const pick =
          mode === "ear"
            ? outs.find((d) => /earpiece|receiver|handset|phone/i.test(d.label))
            : outs.find((d) => /speaker/i.test(d.label)) ?? outs.find((d) => d.deviceId === "default");
        if (pick) {
          await Promise.all(audios.map((a) => a.setSinkId(pick.deviceId).catch(() => {})));
          if (mode === "ear" && /earpiece|receiver|handset|phone/i.test(pick.label)) routed = true;
        }
      }
    } catch {
      /* not supported */
    }
    // no real earpiece routing available -> quieter playback (iOS ignores volume, but routes above)
    audios.forEach((a) => (a.volume = mode === "ear" && !routed ? 0.3 : 1));
  }, []);

  const toggleOutput = useCallback(() => {
    const next = outputRef.current === "ear" ? "speaker" : "ear";
    outputRef.current = next;
    setOutput(next);
    applyOutput(next);
  }, [applyOutput]);

  /** Switch between the front and back camera. */
  const flipCamera = useCallback(async () => {
    const next = facing === "user" ? "environment" : "user";
    const lp = roomRef.current?.localParticipant;
    const track = lp?.getTrackPublication(Track.Source.Camera)?.videoTrack;
    try {
      if (track) await track.restartTrack({ facingMode: next });
      setFacing(next);
      facingRef.current = next;
    } catch (e) {
      setError(e.message || "Couldn't switch camera");
    }
  }, [facing]);

  /** Called from the "Tap to turn on sound" button (a real tap, so the browser allows playback). */
  const enableAudio = useCallback(async () => {
    const room = roomRef.current;
    try {
      await room?.startAudio();
      await Promise.all(
        [...(audioContainerRef.current?.querySelectorAll("audio") ?? [])].map((a) => a.play().catch(() => {})),
      );
      setAudioBlocked(room ? !room.canPlaybackAudio : false);
    } catch (e) {
      console.warn("enableAudio failed", e);
    }
  }, []);

  const toggleMic = useCallback(async () => {
    const next = !micOn;
    setMicOn(next);
    micOnRef.current = next;
    await roomRef.current?.localParticipant.setMicrophoneEnabled(next);
  }, [micOn]);

  const toggleCam = useCallback(async () => {
    const next = !camOn;
    setCamOn(next);
    camOnRef.current = next;
    try {
      await roomRef.current?.localParticipant.setCameraEnabled(next, { facingMode: facing });
      if (next) detectCameras();
    } catch (e) {
      setCamOn(!next);
      setError(e.name === "NotAllowedError" ? "Camera permission was denied." : e.message);
    }
  }, [camOn, facing, detectCameras]);

  /** Put the voice effect on (or take it off) my microphone track. */
  // Browsers (iPhone above all) only let audio processing run after a tap. The effect is only put on
  // the mic once its audio engine really runs — otherwise the others would hear silence. Until then
  // the normal voice is sent and the call screen asks for a tap.
  const [voiceNeedsTap, setVoiceNeedsTap] = useState(false);
  const pendingVoiceRef = useRef(null);

  const voiceContext = () => {
    if (!voiceCtxRef.current || voiceCtxRef.current.state === "closed") {
      voiceCtxRef.current = new AudioContext();
      // the phone may pause it later (calls, background): fall back to the normal voice, never silence
      voiceCtxRef.current.onstatechange = () => {
        const ctx = voiceCtxRef.current;
        if (!ctx || ctx.state === "running" || ctx.state === "closed") return;
        ctx.resume().catch(() => {});
        setTimeout(async () => {
          if (ctx.state === "running" || voiceRef.current === "off") return;
          const track = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
          if (track?.processor) await track.stopProcessor().catch(() => {});
          pendingVoiceRef.current = voiceRef.current;
          setVoiceNeedsTap(true);
        }, 600);
      };
    }
    return voiceCtxRef.current;
  };

  const applyVoice = useCallback(async (presetId) => {
    const track = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
    if (!track?.setProcessor) return;
    try {
      if (presetId === "off") {
        pendingVoiceRef.current = null;
        setVoiceNeedsTap(false);
        if (track.getProcessor?.() || track.processor) await track.stopProcessor();
        return;
      }
      const ctx = voiceContext();
      if (ctx.state !== "running") await ctx.resume().catch(() => {});
      if (ctx.state !== "running") {
        pendingVoiceRef.current = presetId; // normal voice until the next tap
        setVoiceNeedsTap(true);
        return;
      }
      if (track.processor?.name === "osno-voice" && track.processor.preset?.id === presetId && track.processor.ctx === ctx) {
        setVoiceNeedsTap(false);
        return; // already on
      }
      await track.setAudioContext(ctx);
      await track.setProcessor(new VoiceProcessor(presetId));
      pendingVoiceRef.current = null;
      setVoiceNeedsTap(false);
    } catch (e) {
      console.warn("voice changer", e);
      setError("The voice changer couldn't start on this device, so your normal voice is used.");
    }
    // voiceContext only touches refs / setters
     
  }, []);
  const applyVoiceRef = useRef(applyVoice);
  applyVoiceRef.current = applyVoice;

  // the next tap anywhere (or coming back to the app) turns a waiting voice effect on
  useEffect(() => {
    if (!voiceNeedsTap) return;
    const retry = () => {
      const id = pendingVoiceRef.current;
      if (!id) return;
      voiceContext().resume().catch(() => {}); // must start inside the tap
      applyVoiceRef.current(id);
    };
    const onVisible = () => document.visibilityState === "visible" && retry();
    window.addEventListener("pointerdown", retry, true);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pointerdown", retry, true);
      document.removeEventListener("visibilitychange", onVisible);
    };
     
  }, [voiceNeedsTap]);

  const setVoice = useCallback(
    async (presetId) => {
      voiceRef.current = presetId;
      setVoiceState(presetId);
      saveVoicePreset(presetId);
      if (presetId !== "off") voiceContext().resume().catch(() => {}); // inside the tap that chose it
      await applyVoice(presetId);
    },
     
    [applyVoice],
  );
  useEffect(() => () => voiceCtxRef.current?.close().catch(() => {}), []);

  /** Share this computer's screen (or a window / tab) with everyone in the call. One person at a time. */
  const toggleScreen = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !screenOn;
    if (next && [...room.remoteParticipants.values()].some((p) => p.getTrackPublication(Track.Source.ScreenShare)?.track)) {
      setError("Someone else is already sharing their screen.");
      return;
    }
    try {
      await room.localParticipant.setScreenShareEnabled(next, {
        audio: false, // never capture computer sound by accident
        selfBrowserSurface: "exclude", // don't offer the OSNO tab itself
        surfaceSwitching: "include",
        systemAudio: "exclude",
      });
      setScreenOn(next);
      setError(null);
    } catch (e) {
      setScreenOn(false);
      if (e.name !== "NotAllowedError") setError(e.message || "Couldn't share the screen.");
    }
  }, [screenOn]);

  const toggleSpeaker = useCallback(() => {
    const next = !speakerOn;
    setSpeakerOn(next);
    speakerOnRef.current = next;
    audioContainerRef.current?.querySelectorAll("audio").forEach((a) => (a.muted = !next));
  }, [speakerOn]);

  const remotes = participants.filter((p) => !p.isLocal);
  const local = participants.find((p) => p.isLocal) ?? null;

  return {
    state, error, participants, remotes, local,
    peerJoined: remotes.length > 0,
    micOn, camOn, speakerOn, audioBlocked, output, facing, canFlip,
    screenOn, canShareScreen: canShareScreen(), toggleScreen, encrypted, voice, setVoice, voiceNeedsTap,
    toggleMic, toggleCam, toggleSpeaker, toggleOutput, flipCamera, enableAudio,
    awayPeers, resumedNotice, isIOS: isIOS(),
    audioContainerRef,
  };
};
