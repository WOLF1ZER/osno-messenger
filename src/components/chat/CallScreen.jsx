import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { FiMic, FiMicOff, FiVolume2, FiPhoneOff, FiPhone, FiVideo, FiVideoOff, FiUsers, FiMessageSquare, FiRefreshCw, FiSmartphone, FiMaximize2, FiMonitor, FiXCircle, FiLock, FiSliders, FiCheck } from "react-icons/fi";
import { playEndTone, startRingback, startRingtone, unlockAudio } from "../../lib/sounds";
import Avatar from "../ui/Avatar";
import DisplayName from "../ui/DisplayName";
import { useLiveKitRoom } from "../../lib/useLiveKitRoom";
import { useWakeLock } from "../../lib/wakeLock";
import { formatDuration } from "../../lib/format";
import { VOICE_PRESETS, presetById } from "../../lib/voice";

const T = "[@media(min-height:700px)]:"; // roomier spacing on taller screens

const Control = ({ active, onClick, label, children }) => (
  <div className="flex flex-col items-center gap-3">
    <button
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full grid place-items-center border transition-all duration-300 ${
        active ? "bg-white text-black border-white" : "border-white/25 text-white hover:border-white bg-white/5 backdrop-blur-md"
      }`}
    >
      {children}
    </button>
    <span className="eyebrow">{label}</span>
  </div>
);

const RoundAction = ({ onClick, label, filled, children }) => (
  <div className="flex flex-col items-center gap-3">
    <button
      onClick={onClick}
      aria-label={label}
      className={`w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full grid place-items-center transition-transform hover:scale-105 active:scale-95 ${
        filled ? "bg-white text-black" : "border-2 border-white text-white bg-white/5 backdrop-blur-md"
      }`}
    >
      {children}
    </button>
    <span className="eyebrow text-white">{label}</span>
  </div>
);

/** A LiveKit video track rendered into a <video>. */
const VideoView = ({ track, mirror, className = "" }) => {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!track || !el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted className={`${className} ${mirror ? "-scale-x-100" : ""}`} />;
};

/** One person in a group call grid. */
const Tile = ({ p, profile, mirror, away }) => (
  <div
    className={`relative overflow-hidden rounded-2xl bg-white/[0.04] border transition-colors duration-200 grid place-items-center min-h-0 ${
      p.speaking ? "border-white shadow-[0_0_0_2px_rgba(255,255,255,0.6)]" : "border-white/10"
    }`}
  >
    {p.videoTrack ? (
      <VideoView track={p.videoTrack} mirror={mirror} className="absolute inset-0 w-full h-full object-cover" />
    ) : (
      <div className="pb-6">
        <Avatar name={profile?.name ?? p.name} src={profile?.avatar} size="md" className="sm:hidden" />
        <Avatar name={profile?.name ?? p.name} src={profile?.avatar} size="lg" className="hidden sm:block" />
      </div>
    )}
    <div className="absolute left-2 bottom-2 right-2 flex items-center gap-2">
      <span className="max-w-full truncate px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-[12px] text-white">
        {p.isLocal ? "You" : profile?.name ?? p.name}
      </span>
      {!p.micOn && (
        <span className="w-6 h-6 shrink-0 grid place-items-center rounded-full bg-black/60 text-white">
          <FiMicOff size={12} />
        </span>
      )}
      {away && <span className="shrink-0 px-2 py-1 rounded-full bg-white text-black text-[11px] font-semibold">Away</span>}
    </div>
  </div>
);

const gridClass = (n) =>
  n <= 1 ? "grid-cols-1" : n === 2 ? "grid-cols-1 sm:grid-cols-2" : n <= 4 ? "grid-cols-2" : "grid-cols-2 lg:grid-cols-3";

/**
 * Full-screen call UI: incoming ring, outgoing ring and the live call.
 * 1:1 calls show the other person full screen; group calls show a grid of everyone (max 5).
 */
/** Slim bar shown at the top of the app while the call is minimized (tap to go back to the call). */
const MiniCallBar = ({ title, status, micOn, onToggleMic, onExpand, onHangUp }) => (
  <div className="flex items-center gap-2 h-12 pl-4 pr-2 bg-white text-black animate-fade-up">
    <button onClick={onExpand} className="flex-1 min-w-0 flex items-center gap-2 text-left h-full" aria-label="Back to the call">
      <span className="relative flex w-2.5 h-2.5 shrink-0">
        <span className="absolute inset-0 rounded-full bg-black animate-ping opacity-60" />
        <span className="relative w-2.5 h-2.5 rounded-full bg-black" />
      </span>
      <span className="text-sm font-semibold truncate">{title}</span>
      <span className="text-sm tabular-nums text-black/60 shrink-0">{status}</span>
      <FiMaximize2 size={14} className="shrink-0 text-black/50" />
    </button>
    <button onClick={onToggleMic} aria-label={micOn ? "Mute" : "Unmute"} className="w-9 h-9 rounded-full grid place-items-center hover:bg-black/10">
      {micOn ? <FiMic size={17} /> : <FiMicOff size={17} />}
    </button>
    <button onClick={onHangUp} aria-label="End call" className="w-9 h-9 rounded-full grid place-items-center bg-black text-white">
      <FiPhoneOff size={16} />
    </button>
  </div>
);

const CallScreen = ({ call, title, avatarUser, people, onAccept, onDecline, onHangUp, onOpenChat }) => {
  const [minimized, setMinimized] = useState(false);
  const [voiceMenu, setVoiceMenu] = useState(false);
  const incomingRinging = call.direction === "incoming" && call.status === "ringing";
  const inRoom = call.direction === "outgoing" || call.status === "active";
  const lk = useLiveKitRoom({
    callId: call.id,
    enabled: inRoom,
    video: call.video,
    chatId: call.chatId,
    callerId: call.callerId,
    keyEnvelope: call.e2ee,
  });
  useWakeLock(true); // keep the screen on (no dimming / auto-lock) for the whole call
  const live = lk.peerJoined;

  const [startedAt, setStartedAt] = useState(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (live && !startedAt) setStartedAt(call.answeredAt ?? Date.now());
  }, [live, startedAt, call.answeredAt]);
  useEffect(() => {
    if (!startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && (incomingRinging ? onDecline() : onHangUp());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [incomingRinging, onDecline, onHangUp]);

  // ringtone (incoming) / ringback (outgoing, until someone picks up)
  const outgoingRinging = call.direction === "outgoing" && !live;
  useEffect(() => {
    if (incomingRinging) return startRingtone();
    if (outgoingRinging) return startRingback();
  }, [incomingRinging, outgoingRinging]);
  useEffect(() => () => playEndTone(), []); // short tone when the call screen closes

  const accept = () => {
    unlockAudio(); // this tap lets the browser play the other person's voice
    onAccept();
  };

  const caller = people[call.peerId];
  const statusText = incomingRinging
    ? call.isGroup
      ? `${caller?.name ?? "Someone"} is calling the group`
      : call.video ? "Incoming video call" : "Incoming call"
    : lk.state === "error"
      ? "Connection problem"
      : !live
        ? call.direction === "outgoing" && call.status === "ringing"
          ? call.isGroup ? "Calling the group…" : "Calling…"
          : "Connecting…"
        : formatDuration((now - (startedAt ?? now)) / 1000);

  // "Chat" button: keep talking, shrink the call to a bar, open its chat
  const openChat = () => {
    setMinimized(true);
    onOpenChat?.(call.chatId);
  };
  const barSlot = typeof document !== "undefined" ? document.getElementById("call-bar-slot") : null;

  // people whose phone paused the app (iPhone) — their sound is paused until they come back
  const awayNames = [...lk.awayPeers].map((id) => people[id]?.name?.split(" ")[0] ?? "Someone");
  const awayText = awayNames.length
    ? `${awayNames.join(", ")} stepped away — sound paused`
    : null;

  // someone else is sharing their screen -> it becomes the big picture
  const sharer = lk.remotes.find((p) => p.screenTrack) ?? null;
  const stageRef = useRef(null);
  const showGrid = call.isGroup && inRoom && lk.state === "connected" && live && !sharer;
  const remote = lk.remotes[0];
  const showRemoteVideo = !call.isGroup && Boolean(remote?.videoTrack) && !sharer;
  const compactHeader = showGrid || showRemoteVideo || Boolean(sharer);

  return (
    <>
    {minimized && barSlot &&
      createPortal(
        <MiniCallBar
          title={title}
          status={awayNames.length ? `${statusText} · ${awayNames.join(", ")} away` : statusText}
          micOn={lk.micOn}
          onToggleMic={lk.toggleMic}
          onExpand={() => setMinimized(false)}
          onHangUp={onHangUp}
        />,
        barSlot,
      )}
    <motion.div
      data-theme="dark"
      className={`fixed top-0 inset-x-0 h-[var(--screen-height,100dvh)] z-[200] bg-space text-ink-100 flex flex-col overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] ${
        minimized ? "invisible pointer-events-none" : ""
      }`}
      aria-hidden={minimized || undefined}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-label={`Call with ${title}`}
    >
      {/* remote voices play here (visually hidden, but not display:none) */}
      <div ref={lk.audioContainerRef} className="sr-only" aria-hidden="true" />

      {/* 1:1: other person's video fills the screen */}
      {showRemoteVideo && (
        <>
          <VideoView track={remote.videoTrack} className="absolute inset-0 w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/80 pointer-events-none" />
        </>
      )}
      {!showRemoteVideo && <div className="absolute inset-0 bg-grid opacity-60 pointer-events-none" />}

      {/* 1:1: my camera, picture-in-picture (mirrored only for the front camera) */}
      {!call.isGroup && lk.local?.videoTrack && (
        <VideoView
          track={lk.local.videoTrack}
          mirror={lk.facing === "user"}
          className="absolute top-[calc(env(safe-area-inset-top)+4.5rem)] right-4 z-10 w-28 sm:w-44 aspect-[3/4] object-cover rounded-2xl border border-white/20 shadow-2xl"
        />
      )}

      {/* top bar: open the chat during the call / flip camera */}
      {!incomingRinging && (
        <div className="absolute top-[calc(env(safe-area-inset-top)+0.75rem)] inset-x-3 z-20 flex items-center justify-between pointer-events-none">
          <button
            onClick={openChat}
            className="pointer-events-auto h-10 pl-3 pr-4 rounded-full flex items-center gap-2 bg-black/40 backdrop-blur-md border border-white/15 text-white text-sm"
            aria-label="Open chat during the call"
          >
            <FiMessageSquare size={16} /> Chat
          </button>
          <div className="pointer-events-auto relative ml-auto mr-2">
            {inRoom && (
              <button
                onClick={() => setVoiceMenu((v) => !v)}
                className={`h-10 pl-3 pr-4 rounded-full flex items-center gap-2 backdrop-blur-md border text-sm ${
                  lk.voice !== "off" ? "bg-white text-black border-white" : "bg-black/40 border-white/15 text-white"
                }`}
                aria-label="Voice changer"
                aria-expanded={voiceMenu}
              >
                <FiSliders size={15} /> {lk.voice === "off" ? "Voice" : presetById(lk.voice).label}
              </button>
            )}
            {voiceMenu && (
              <div role="menu" className="absolute right-0 top-12 w-60 glass-strong rounded-2xl p-1.5 animate-fade-up">
                <p className="px-3 pt-2 pb-1 eyebrow">Voice changer</p>
                {VOICE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    role="menuitemradio"
                    aria-checked={lk.voice === p.id}
                    onClick={() => {
                      lk.setVoice(p.id);
                      setVoiceMenu(false);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left hover:bg-white/10"
                  >
                    <span>
                      <span className="block text-sm text-white">{p.label}</span>
                      <span className="block text-[11px] text-ink-400">{p.hint}</span>
                    </span>
                    {lk.voice === p.id && <FiCheck size={15} className="shrink-0 text-white" />}
                  </button>
                ))}
                <p className="px-3 pt-1 pb-2 text-[11px] text-ink-400">Changed on your device before encryption.</p>
              </div>
            )}
          </div>
          {lk.camOn && lk.canFlip && (
            <button
              onClick={lk.flipCamera}
              className="pointer-events-auto w-10 h-10 rounded-full grid place-items-center bg-black/40 backdrop-blur-md border border-white/15 text-white"
              aria-label={lk.facing === "user" ? "Switch to back camera" : "Switch to front camera"}
              title="Switch camera"
            >
              <FiRefreshCw size={16} />
            </button>
          )}
        </div>
      )}

      {/* header / ringing view */}
      <div
        className={`relative flex flex-col items-center px-6 text-center ${
          compactHeader ? "shrink-0 pt-16 pb-4" : `flex-1 min-h-0 py-6 justify-center overflow-hidden`
        }`}
      >
        <p className={`eyebrow ${compactHeader ? "mb-2" : `mb-6 ${T}mb-10`} flex items-center gap-2`}>
          {call.isGroup && <FiUsers size={12} />}
          {call.isGroup ? "Group" : "OSNO"} {call.video ? "video" : "voice"}
          {showGrid && ` · ${lk.participants.length} in call`}
        </p>
        {inRoom && lk.encrypted && (
          <p className="-mt-1 mb-2 flex items-center gap-1.5 text-[11px] text-ink-300" title="Audio, video and screen are encrypted on your devices; the call server can't see or hear them.">
            <FiLock size={11} /> End-to-end encrypted
            {lk.remotes.some((p) => !p.encrypted) && live && <span className="text-white"> · waiting for everyone&apos;s encryption…</span>}
          </p>
        )}
        {!compactHeader && (
          <div className="relative grid place-items-center">
            {!live &&
              [0, 0.8, 1.6].map((d) => (
                <span
                  key={d}
                  className={`absolute w-28 h-28 ${T}w-36 ${T}h-36 rounded-full border border-white/30 animate-ring`}
                  style={{ animationDelay: `${d}s` }}
                />
              ))}
            <Avatar name={title} src={avatarUser?.avatar} size="xl" group={call.isGroup} className={`${T}hidden`} />
            <Avatar name={title} src={avatarUser?.avatar} size="2xl" group={call.isGroup} className={`hidden ${T}block`} />
          </div>
        )}
        <DisplayName
          as="h1"
          name={title}
          size={compactHeader ? "md" : "lg"}
          className={`max-w-3xl ${compactHeader ? "" : `mt-6 ${T}mt-10`}`}
        />
        <p className={`${compactHeader ? "mt-1" : `mt-3 ${T}mt-4`} font-display text-lg ${T}text-xl tracking-widest2 tabular-nums text-ink-300`}>
          {statusText}
        </p>
        {lk.error && <p className="mt-4 max-w-sm text-sm text-ink-200 border border-white/20 px-4 py-2">{lk.error}</p>}
        {inRoom && awayText && (
          <p className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-black text-sm font-semibold animate-fade-up">
            <FiMicOff size={14} /> {awayText}
          </p>
        )}
        {inRoom && lk.resumedNotice && (
          <p className="mt-4 max-w-sm px-4 py-2 rounded-full bg-white/10 border border-white/20 text-sm text-white animate-fade-up">
            Your mic was paused while OSNO was in the background
          </p>
        )}
        {inRoom && lk.isIOS && !awayText && !lk.resumedNotice && (
          <p className="mt-3 max-w-xs text-[12px] leading-snug text-ink-400">
            Keep OSNO open — on iPhone, leaving the app pauses your mic
          </p>
        )}
        {inRoom && lk.audioBlocked && (
          <button
            onClick={() => {
              unlockAudio();
              lk.enableAudio();
            }}
            className="mt-5 inline-flex items-center gap-2 h-11 px-5 rounded-full bg-white text-black font-display uppercase tracking-wider2 text-[12px] font-semibold animate-pulse"
          >
            <FiVolume2 size={16} /> Tap to turn on sound
          </button>
        )}
      </div>

      {/* I'm sharing my screen */}
      {lk.screenOn && (
        <div className="relative z-20 mx-auto mb-3 flex items-center gap-3 px-4 py-2 rounded-full bg-white text-black text-sm font-semibold animate-fade-up">
          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" /> You&apos;re sharing your screen
          <button onClick={lk.toggleScreen} className="flex items-center gap-1 underline underline-offset-2">
            <FiXCircle size={14} /> Stop
          </button>
        </div>
      )}

      {/* someone else's screen */}
      {sharer && (
        <div ref={stageRef} className="relative flex-1 min-h-0 mx-3 sm:mx-6 rounded-2xl overflow-hidden bg-[#000] border border-white/10">
          <VideoView track={sharer.screenTrack} className="absolute inset-0 w-full h-full object-contain" />
          <div className="absolute left-3 top-3 right-3 flex items-center justify-between gap-2">
            <span className="max-w-full truncate px-3 py-1 rounded-full bg-black/60 backdrop-blur-md text-[12px] text-white flex items-center gap-1.5">
              <FiMonitor size={12} /> {people[sharer.id]?.name ?? sharer.name} is sharing their screen
            </span>
            <button
              onClick={() => (document.fullscreenElement ? document.exitFullscreen() : stageRef.current?.requestFullscreen?.())}
              className="w-9 h-9 shrink-0 grid place-items-center rounded-full bg-black/60 text-white"
              aria-label="Full screen"
              title="Full screen"
            >
              <FiMaximize2 size={15} />
            </button>
          </div>
        </div>
      )}

      {/* group grid */}
      {showGrid && (
        <div className={`relative flex-1 min-h-0 grid ${gridClass(lk.participants.length)} auto-rows-fr gap-2 sm:gap-3 px-3 sm:px-6`}>
          {lk.participants.map((p) => (
            <Tile key={p.id} p={p} profile={people[p.id]} mirror={p.isLocal && lk.facing === "user"} away={lk.awayPeers.has(p.id)} />
          ))}
        </div>
      )}
      {!sharer && (showRemoteVideo || (showGrid === false && compactHeader)) && <div className="flex-1" />}

      {/* controls */}
      <div className={`relative shrink-0 pt-4 pb-8 ${T}pb-14 flex items-start justify-center gap-4 sm:gap-10`}>
        {incomingRinging ? (
          <>
            <RoundAction onClick={onDecline} label="Decline">
              <FiPhoneOff size={26} />
            </RoundAction>
            <RoundAction onClick={accept} label={call.isGroup ? "Join" : "Accept"} filled>
              {call.video ? <FiVideo size={26} /> : <FiPhone size={26} />}
            </RoundAction>
          </>
        ) : (
          <>
            <Control active={!lk.micOn} onClick={lk.toggleMic} label={lk.micOn ? "Mute" : "Unmute"}>
              {lk.micOn ? <FiMic size={22} /> : <FiMicOff size={22} />}
            </Control>
            <Control
              active={call.video && !lk.camOn}
              onClick={lk.toggleCam}
              label={lk.camOn ? "Camera" : call.video ? "Cam off" : "Video"}
            >
              {lk.camOn || !call.video ? <FiVideo size={22} /> : <FiVideoOff size={22} />}
            </Control>
            <RoundAction onClick={onHangUp} label={call.isGroup ? "Leave" : "End"} filled>
              <FiPhoneOff size={26} />
            </RoundAction>
            {lk.canShareScreen && inRoom && (
              <Control active={lk.screenOn} onClick={lk.toggleScreen} label={lk.screenOn ? "Stop share" : "Share"}>
                <FiMonitor size={22} />
              </Control>
            )}
            <Control active={lk.output === "speaker"} onClick={lk.toggleOutput} label={lk.output === "speaker" ? "Speaker" : "Phone"}>
              {lk.output === "speaker" ? <FiVolume2 size={22} /> : <FiSmartphone size={22} />}
            </Control>
          </>
        )}
      </div>
    </motion.div>
    </>
  );
};

export default CallScreen;
