import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MdOutlineKeyboardArrowLeft } from "react-icons/md";
import { FiPhone, FiInfo, FiClock, FiVideo, FiUsers, FiArrowDown, FiLock, FiAlertTriangle, FiX, FiCopy, FiTrash2, FiCornerUpRight, FiCheck } from "react-icons/fi";
import Avatar from "../ui/Avatar";
import MessageBubble from "./MessageBubble";
import Composer from "./Composer";
import AudioRecorder from "./AudioRecorder";
import VideoNoteRecorder from "./VideoNoteRecorder";
import FileSender from "./FileSender";
import MessageActions from "./MessageActions";
import ForwardPicker from "./ForwardPicker";
import Modal from "../ui/Modal";
import { formatDayLabel, isNewDay } from "../../lib/format";
import * as e2ee from "../../lib/e2ee";

/** Unified chat window (replaces the duplicated Inbox / InboxMobile). */
const Conversation = ({
  chat, user, users, myId, quotes, onNeedQuotes, onReact, ongoingCall, onJoinCall, onBack, onShowInfo, onCall,
  onSendText, onSendAudio, onSendVideoNote, onSendFiles, onUnblock, onLoadOlder, onEditMessage, onDeleteMessage,
  onDeleteMessages, forwardTargets, onForward,
}) => {
  // selecting messages with ticks (forward / copy / delete several)
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState([]); // message ids, in tap order
  const [forwarding, setForwarding] = useState(null); // messages being forwarded
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [copiedSel, setCopiedSel] = useState(false);
  const [editing, setEditing] = useState(null); // my message being edited
  const [recorder, setRecorder] = useState(null); // null | { mode: "audio" | "video", autoStart }
  const [filesOpen, setFilesOpen] = useState(false);
  const [replyTo, setReplyTo] = useState(null); // message being replied to
  const [actionsFor, setActionsFor] = useState(null); // message whose menu is open
  const [highlighted, setHighlighted] = useState(null);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const scrollRef = useRef(null);

  // The list is a bottom-anchored (column-reverse) scroller: it opens at the newest message
  // instantly, stays there when images load or new messages arrive, and older pages are
  // added above without moving what you're looking at.
  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
  }, []);
  useLayoutEffect(() => scrollToBottom(), [chat.id, scrollToBottom]);

  // my own new message -> always show it
  const last = chat.messages.at(-1);
  useEffect(() => {
    if (last?.sentByMe && last.pending) scrollToBottom(true);
  }, [last?.id, last?.sentByMe, last?.pending, scrollToBottom]);

  const onScroll = (e) => setAwayFromBottom(e.currentTarget.scrollTop < -400);

  // load originals of replies that aren't on screen
  const byId = new Map(chat.messages.map((m) => [m.id, m]));
  const missingQuotes = chat.messages.filter((m) => m.replyTo && !byId.has(m.replyTo) && !quotes?.[m.replyTo]).map((m) => m.replyTo);
  const missingKey = missingQuotes.join(",");
  useEffect(() => {
    if (missingKey) onNeedQuotes?.(missingKey.split(","));
  }, [missingKey, onNeedQuotes]);
  const findMessage = (id) => byId.get(id) ?? quotes?.[id];
  const nameOf = (m) => (!m ? undefined : m.sentByMe ? "You" : users?.[m.senderId]?.name ?? (chat.isGroup ? "Member" : user.name));

  const jumpTo = (id) => {
    const el = scrollRef.current?.querySelector(`[data-mid="${id}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlighted(id);
    setTimeout(() => setHighlighted((h) => (h === id ? null : h)), 1600);
  };

  useEffect(() => {
    setEditing(null);
    setSelecting(false);
    setSelected([]);
  }, [chat.id]);
  const stopSelecting = useCallback(() => {
    setSelecting(false);
    setSelected([]);
  }, []);
  useEffect(() => {
    if (!selecting) return;
    const onKey = (e) => e.key === "Escape" && stopSelecting();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting, stopSelecting]);
  const toggleSelect = (m) => {
    if (m.type === "system" || m.pending || m.failed) return;
    setSelected((ids) => {
      const next = ids.includes(m.id) ? ids.filter((x) => x !== m.id) : ids.length >= 50 ? ids : [...ids, m.id];
      if (!next.length) setSelecting(false);
      return next;
    });
  };
  const startSelecting = (m) => {
    setReplyTo(null);
    setEditing(null);
    setSelecting(true);
    setSelected(m ? [m.id] : []);
  };
  // forwarding is off in private-mode chats (those messages are meant to disappear)
  const canForward = (m) => m && !chat.privateMode && !m.locked && !m.pending && !m.failed && m.type !== "system";

  // encryption status of the people in this chat
  const [security, setSecurity] = useState(null); // { kind: "changed" | "none" | "group-missing", ... }
  const memberKey = chat.memberIds.join(",");
  useEffect(() => {
    let alive = true;
    setSecurity(null);
    (async () => {
      try {
        if (!chat.isGroup) {
          const r = await e2ee.checkContact(chat.userId);
          if (!alive) return;
          if (r.status === "changed") setSecurity({ kind: "changed", fp: r.fp });
          else if (r.status === "none") setSecurity({ kind: "none" });
        } else {
          const { missing } = await e2ee.recipientsFor(memberKey.split(","));
          if (alive && missing.length) setSecurity({ kind: "group-missing", ids: missing });
        }
      } catch (e) {
        console.warn("security check", e);
      }
    })();
    return () => {
      alive = false;
    };
  }, [chat.id, chat.isGroup, chat.userId, memberKey]);
  const canEdit = (m) => m?.sentByMe && !m.locked && !m.pending && !m.failed && ["text", "image", "file"].includes(m.type);
  const canDelete = (m) => m && !m.pending && m.type !== "system" && (m.sentByMe || (chat.isGroup && chat.role === "owner"));
  const selectedMsgs = chat.messages.filter((m) => selected.includes(m.id));
  const selCopyText = selectedMsgs.map((m) => m.text ?? m.caption).filter(Boolean).join("\n\n");
  const selCanDelete = selectedMsgs.length > 0 && selectedMsgs.every(canDelete);
  const selCanForward = selectedMsgs.length > 0 && selectedMsgs.every(canForward);

  const startReply = (m) => {
    setEditing(null);
    setReplyTo(m);
    navigator.vibrate?.(10);
  };
  const takeReply = () => {
    const id = replyTo?.id;
    setReplyTo(null);
    return id;
  };

  return (
    <div className="flex flex-col h-full min-h-0 relative">
      {/* Header */}
      {selecting ? (
        <header className="shrink-0 flex items-center justify-between gap-3 px-2 sm:px-5 pt-safe h-[calc(72px+env(safe-area-inset-top))] border-b border-white/10 bg-black/90 backdrop-blur-xl z-10">
          <div className="flex items-center gap-2 min-w-0">
            <button onClick={stopSelecting} className="icon-btn" aria-label="Cancel selection">
              <FiX size={22} />
            </button>
            <h2 className="font-display uppercase tracking-wider font-semibold text-white text-lg">{selected.length} selected</h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(selCopyText);
                  setCopiedSel(true);
                  setTimeout(() => setCopiedSel(false), 1200);
                } catch {
                  /* clipboard blocked */
                }
              }}
              disabled={!selCopyText}
              className="icon-btn disabled:opacity-30"
              aria-label="Copy text"
              title="Copy text"
            >
              {copiedSel ? <FiCheck size={19} /> : <FiCopy size={19} />}
            </button>
            <button onClick={() => setConfirmBulkDelete(true)} disabled={!selCanDelete} className="icon-btn disabled:opacity-30" aria-label="Delete" title={selCanDelete ? "Delete" : "You can only delete your own messages"}>
              <FiTrash2 size={19} />
            </button>
            <button
              onClick={() => setForwarding(selectedMsgs)}
              disabled={!selCanForward}
              className="icon-btn disabled:opacity-30"
              aria-label="Forward"
              title={chat.privateMode ? "Forwarding is off in private mode" : "Forward"}
            >
              <FiCornerUpRight size={20} />
            </button>
          </div>
        </header>
      ) : (
        <header className="shrink-0 flex items-center justify-between gap-3 px-2 sm:px-5 pt-safe h-[calc(72px+env(safe-area-inset-top))] border-b border-white/10 bg-black/90 backdrop-blur-xl z-10">
          <div className="flex items-center gap-1 min-w-0">
            <button onClick={onBack} className="icon-btn md:hidden" aria-label="Back to chats">
              <MdOutlineKeyboardArrowLeft size={28} />
            </button>
            <button onClick={onShowInfo} className="flex items-center gap-3 min-w-0 text-left rounded-full pr-3 hover:bg-white/[0.04] transition-colors">
              <Avatar name={user.name} src={user.avatar} online={user.online} group={chat.isGroup} />
              <div className="min-w-0">
                <h2 className="font-display uppercase tracking-wider font-semibold text-white text-lg leading-tight truncate">
                  {user.name}
                </h2>
                <p className="text-xs text-ink-400 truncate">{chat.blocked ? "Blocked" : user.status}</p>
              </div>
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => onCall(false)} className="icon-btn" aria-label="Voice call" title="Voice call" disabled={chat.blocked}>
              <FiPhone size={19} />
            </button>
            <button onClick={() => onCall(true)} className="icon-btn" aria-label="Video call" title="Video call" disabled={chat.blocked}>
              <FiVideo size={19} />
            </button>
            <button onClick={onShowInfo} className="icon-btn" aria-label="Chat info" title="Chat info">
              <FiInfo size={19} />
            </button>
          </div>
        </header>
      )}

      {/* A group call is going on in this chat */}
      {ongoingCall && (
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-2.5 bg-white text-black z-10">
          <span className="flex items-center gap-2 text-sm font-semibold min-w-0">
            <span className="relative flex w-2.5 h-2.5 shrink-0">
              <span className="absolute inset-0 rounded-full bg-black animate-ping opacity-60" />
              <span className="relative w-2.5 h-2.5 rounded-full bg-black" />
            </span>
            <span className="truncate">
              {ongoingCall.video ? "Video" : "Voice"} call in progress · {ongoingCall.inCall.length} joined
            </span>
          </span>
          <button onClick={() => onJoinCall(ongoingCall)} className="h-8 px-4 rounded-full bg-black text-white text-xs font-display uppercase tracking-wider2 font-semibold shrink-0">
            Join
          </button>
        </div>
      )}

      {/* Encryption warnings */}
      {security && (
        <div className="shrink-0 flex items-start gap-3 px-4 sm:px-6 py-2.5 border-b border-white/10 bg-white/[0.04] text-sm z-10">
          <FiAlertTriangle size={16} className="shrink-0 mt-0.5 text-white" />
          <p className="flex-1 min-w-0 text-ink-200 [overflow-wrap:anywhere]">
            {security.kind === "changed" && <>{user.name}&apos;s security code changed — a new device or new keys. Verify it if you weren&apos;t expecting this.</>}
            {security.kind === "none" && <>{user.name} hasn&apos;t set up encryption yet. Messages can be sent once they open the latest version of OSNO.</>}
            {security.kind === "group-missing" && (
              <>
                {security.ids.map((id) => users?.[id]?.name ?? "A member").join(", ")} {security.ids.length > 1 ? "haven't" : "hasn't"} set up
                encryption yet and won&apos;t be able to read new messages.
              </>
            )}
          </p>
          {security.kind === "changed" && (
            <div className="flex gap-2 shrink-0">
              <button onClick={onShowInfo} className="h-8 px-3 rounded-full border border-white/25 text-xs font-semibold uppercase tracking-wider text-white">
                Verify
              </button>
              <button
                onClick={() => {
                  e2ee.trustContact(chat.userId, security.fp, false);
                  setSecurity(null);
                }}
                className="h-8 px-3 rounded-full bg-white text-black text-xs font-semibold uppercase tracking-wider"
              >
                OK
              </button>
            </div>
          )}
        </div>
      )}

      {/* Messages (bottom-anchored) */}
      <div className="relative flex-1 min-h-0">
      <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-y-auto flex flex-col-reverse px-3 sm:px-6 bg-grid">
      <div className="shrink-0 min-h-full flex flex-col pb-6">
        {chat.privateMode && (
          <div className="flex justify-center pt-4">
            <span className="flex items-center gap-2 glass px-4 py-2 eyebrow text-ink-200">
              <FiClock size={12} /> Messages disappear after 24 hours
            </span>
          </div>
        )}
        {!chat.hasMore && (
          <div className="flex justify-center pt-4">
            <span className="max-w-sm text-center flex items-start gap-2 px-4 py-2 rounded-2xl bg-white/[0.05] border border-white/10 text-xs text-ink-300">
              <FiLock size={12} className="shrink-0 mt-0.5" />
              Messages are end-to-end encrypted. No one outside this chat, not even OSNO, can read them.
            </span>
          </div>
        )}
        {chat.hasMore && chat.messages.length > 0 && (
          <div className="flex justify-center pt-4">
            <button onClick={onLoadOlder} disabled={chat.loadingMessages} className="btn-ghost h-9">
              {chat.loadingMessages ? "Loading…" : "Load earlier messages"}
            </button>
          </div>
        )}
        {chat.messages.length === 0 && chat.loadingMessages && (
          <div className="flex-1 grid place-items-center eyebrow">Loading…</div>
        )}
        {chat.messages.length === 0 && !chat.loadingMessages && (
          <div className="flex-1 grid place-items-center text-center">
            <div>
              <p className="eyebrow mb-2">{chat.isGroup ? "New group" : "New conversation"}</p>
              <p className="font-display uppercase tracking-wider text-2xl text-white [overflow-wrap:anywhere]">
                {chat.isGroup ? <><FiUsers className="inline -mt-1 mr-2" size={20} />Say hello to the group</> : `Say hello to ${user.name.split(" ")[0]}`}
              </p>
            </div>
          </div>
        )}
        {chat.messages.map((m, i) => {
          const prev = chat.messages[i - 1];
          const newDay = isNewDay(prev, m);
          const grouped =
            !newDay && prev && prev.type !== "system" && prev.senderId === m.senderId && m.timestamp - prev.timestamp < 5 * 60_000;
          const senderName = chat.isGroup || m.type === "system" ? users?.[m.senderId]?.name : undefined;
          return (
            <div key={m.id}>
              {newDay && (
                <div className="flex items-center gap-4 my-6">
                  <span className="divider flex-1" />
                  <span className="eyebrow">{formatDayLabel(m.timestamp)}</span>
                  <span className="divider flex-1" />
                </div>
              )}
              <MessageBubble
                message={m}
                grouped={grouped}
                senderName={senderName}
                myId={myId}
                quote={m.replyTo ? findMessage(m.replyTo) : undefined}
                quoteName={m.replyTo ? nameOf(findMessage(m.replyTo)) : undefined}
                highlighted={highlighted === m.id}
                onReply={startReply}
                onReact={onReact}
                onOpenActions={setActionsFor}
                onJumpTo={jumpTo}
                selectable={selecting}
                selected={selected.includes(m.id)}
                onToggleSelect={toggleSelect}
              />
              {/* "Seen" under my latest message once the other person (or someone in the group) opened the chat */}
              {i === chat.messages.length - 1 && m.sentByMe && m.read && (
                <p className="text-right pr-1 mt-1 text-[11px] text-ink-400 animate-fade-up">
                  {chat.isGroup ? `Seen by ${m.seenBy}` : "Seen"}
                </p>
              )}
            </div>
          );
        })}
      </div>
      </div>

        {/* back to the newest message */}
        {awayFromBottom && (
          <button
            onClick={() => scrollToBottom(true)}
            aria-label="Go to newest message"
            className="absolute right-4 bottom-4 w-11 h-11 rounded-full glass-strong grid place-items-center text-white shadow-xl animate-fade-up"
          >
            <FiArrowDown size={18} />
            {chat.unread > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-white text-black text-[10px] font-bold grid place-items-center">
                {chat.unread}
              </span>
            )}
          </button>
        )}
      </div>

      {selecting ? (
        <div className="shrink-0 px-5 py-3 pb-safe border-t border-white/10 bg-black/60 backdrop-blur-xl text-center text-sm text-ink-300">
          Tap messages to select them
        </div>
      ) : chat.blocked ? (
        <div className="shrink-0 px-5 py-4 pb-safe border-t border-white/10 bg-black/60 backdrop-blur-xl flex items-center justify-between gap-4">
          <p className="text-sm text-ink-300">You blocked this user.</p>
          <button onClick={onUnblock} className="btn-ghost h-9">Unblock</button>
        </div>
      ) : (
        <Composer
          key={chat.id}
          replyTo={replyTo ? { name: nameOf(replyTo), preview: replyTo } : null}
          onCancelReply={() => setReplyTo(null)}
          editing={editing ? { id: editing.id, type: editing.type, text: editing.text ?? editing.caption ?? "", preview: editing } : null}
          onSaveEdit={(text) => {
            const m = editing;
            setEditing(null);
            if (m) onEditMessage?.(m, text);
          }}
          onCancelEdit={() => setEditing(null)}
          onSendText={(text, preview) => onSendText(text, takeReply(), preview)}
          onAttach={() => setFilesOpen(true)}
          onRecord={(mode, opts) => setRecorder({ mode, autoStart: !!opts?.autoStart })}
        />
      )}

      <AudioRecorder
        open={recorder?.mode === "audio"}
        autoStart={recorder?.autoStart}
        onClose={() => setRecorder(null)}
        onSend={(audio) => onSendAudio(audio, takeReply())}
      />
      <VideoNoteRecorder
        open={recorder?.mode === "video"}
        autoStart={recorder?.autoStart}
        onClose={() => setRecorder(null)}
        onSend={(video) => onSendVideoNote?.(video, takeReply())}
      />
      <ForwardPicker
        open={Boolean(forwarding)}
        count={forwarding?.length ?? 0}
        chats={forwardTargets ?? []}
        onClose={() => setForwarding(null)}
        onForward={async (chatIds, opts) => {
          const msgs = forwarding;
          stopSelecting();
          await onForward?.(msgs, chatIds, opts);
        }}
      />
      <Modal open={confirmBulkDelete} onClose={() => setConfirmBulkDelete(false)} title="Delete messages">
        <p className="text-sm text-ink-300 leading-relaxed">
          Delete {selected.length === 1 ? "this message" : `${selected.length} messages`} for everyone in this chat?
        </p>
        <div className="grid grid-cols-2 gap-3 mt-6">
          <button onClick={() => setConfirmBulkDelete(false)} className="btn-ghost">Cancel</button>
          <button
            onClick={() => {
              setConfirmBulkDelete(false);
              onDeleteMessages?.(selectedMsgs.filter(canDelete).map((m) => m.id));
              stopSelecting();
            }}
            className="btn-solid"
          >
            <FiTrash2 size={15} /> Delete
          </button>
        </div>
      </Modal>
      <FileSender open={filesOpen} onClose={() => setFilesOpen(false)} onSend={(files, caption) => onSendFiles(files, caption, takeReply())} />
      <MessageActions
        message={actionsFor}
        myReaction={actionsFor?.reactions?.[myId]}
        onReact={(e) => onReact(actionsFor, e)}
        onReply={() => startReply(actionsFor)}
        onClose={() => setActionsFor(null)}
        canEdit={canEdit(actionsFor)}
        canDelete={canDelete(actionsFor)}
        deleteNote={
          actionsFor && !actionsFor.sentByMe
            ? "As the group creator you can delete it for everyone."
            : chat.isGroup
              ? "It will be deleted for everyone in the group."
              : `It will be deleted for you and ${user.name}.`
        }
        onEdit={() => {
          setReplyTo(null);
          setEditing(actionsFor);
        }}
        canForward={canForward(actionsFor)}
        onForward={() => setForwarding([actionsFor])}
        onSelect={() => startSelecting(actionsFor)}
        onDelete={() => {
          const m = actionsFor;
          if (editing?.id === m.id) setEditing(null);
          onDeleteMessage?.(m);
        }}
      />
    </div>
  );
};

export default Conversation;
