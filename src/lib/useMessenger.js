import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./supabase";
import * as api from "./api";
import * as e2ee from "./e2ee";
import { getPlainBlob } from "./useFileUrl";
import { firstUrl } from "./linkPreview";
import { formatLastSeen, uuid } from "./format";
import { playMessagePing } from "./sounds";

const rowToChat = (r, myId) => ({
  id: r.chat_id,
  isGroup: r.is_group,
  title: r.title,
  role: r.my_role,
  ownerId: r.owner_id,
  memberIds: r.member_ids ?? [],
  userId: r.is_group ? null : r.other_id,
  pinned: r.pinned,
  muted: r.muted,
  privateMode: r.private_mode,
  blocked: r.blocked_by_me,
  unread: r.unread,
  lastMessageAt: Date.parse(r.last_message_at),
  lastMessage: r.last_message ? api.toUiMessage(r.last_message, myId) : null,
});

const rowToUser = (r) =>
  api.toUiUser({ id: r.other_id, name: r.other_name, username: r.other_username, avatar_url: r.other_avatar, last_seen: r.other_last_seen });

/**
 * Chats, messages, people, presence and live updates for the signed-in user.
 * Messages for a chat load the first time it is opened, then stay in sync over Realtime.
 */
export const useMessenger = (me) => {
  const myId = me?.id;
  const [chats, setChats] = useState([]);
  const [people, setPeople] = useState({}); // id -> user
  const [threads, setThreads] = useState({}); // chatId -> { items, loading, hasMore }
  const [quotes, setQuotes] = useState({}); // messageId -> message (originals of replies that aren't loaded)
  const [receipts, setReceipts] = useState({}); // chatId -> { userId: readAt (ms) }
  const [groupAvatars, setGroupAvatars] = useState({}); // chatId -> photo url
  const [online, setOnline] = useState(() => new Set());
  const [loadingChats, setLoadingChats] = useState(true);
  const [error, setError] = useState(null);
  const activeIdRef = useRef(null);
  const chatsRef = useRef(chats);
  chatsRef.current = chats;
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const threadsRef = useRef(threads);
  threadsRef.current = threads;

  // The server refuses to deliver (e.g. the other person blocked you). Say so neutrally —
  // like other messengers, don't reveal whether it was a block.
  const isRefused = (err) => err?.code === "42501" || /row-level security/i.test(err?.message ?? "");

  const fail = useCallback((err, fallback = "Something went wrong") => {
    console.error(err);
    setError(err?.message || fallback);
  }, []);

  const addPeople = useCallback((list) => {
    if (!list.length) return;
    setPeople((prev) => {
      const next = { ...prev };
      for (const u of list) if (u) next[u.id] = { ...next[u.id], ...u };
      return next;
    });
  }, []);

  /** Make sure we know these users (e.g. someone who calls us without a chat in the list). */
  const ensurePeople = useCallback(
    async (ids) => {
      const missing = [...new Set(ids)].filter((id) => id && !peopleRef.current[id]);
      if (!missing.length) return;
      try {
        addPeople((await api.fetchProfiles(missing)).map(api.toUiUser));
      } catch (e) {
        console.error(e);
      }
    },
    [addPeople],
  );

  // ---------------- chats ----------------
  const loadChats = useCallback(async () => {
    if (!myId) return;
    try {
      const rows = await api.fetchChats();
      setChats(rows.map((r) => rowToChat(r, myId)).filter((c) => c.isGroup || c.userId));
      addPeople(rows.filter((r) => r.other_id).map(rowToUser));
      api
        .fetchGroupAvatars(rows.filter((r) => r.is_group).map((r) => r.chat_id))
        .then(setGroupAvatars)
        .catch((e) => console.warn("group photos", e));
      api
        .fetchReadReceipts(rows.map((r) => r.chat_id))
        .then((list) => {
          const next = {};
          for (const r of list) (next[r.chat_id] ??= {})[r.user_id] = Date.parse(r.read_at);
          setReceipts(next);
        })
        .catch((e) => console.warn("receipts", e));
      ensurePeople(rows.flatMap((r) => r.member_ids ?? []).filter((id) => id !== myId));
    } catch (e) {
      fail(e, "Couldn't load chats");
    } finally {
      setLoadingChats(false);
    }
  }, [myId, addPeople, ensurePeople, fail]);

  useEffect(() => {
    loadChats();
  }, [loadChats]);

  /** Someone was active at `at` (ms): move their "last seen" forward (never back). */
  const bumpLastSeen = useCallback((userId, at) => {
    if (!userId || !at) return;
    setPeople((prev) => {
      const u = prev[userId];
      if (!u || u.showLastSeen === false || (u.lastSeen ?? 0) >= at) return prev; // respect "hide last seen"
      return { ...prev, [userId]: { ...u, lastSeen: at } };
    });
  }, []);

  const setReceipt = useCallback(
    (chatId, userId, readAt) => {
      const at = Date.parse(readAt);
      setReceipts((prev) => ({ ...prev, [chatId]: { ...prev[chatId], [userId]: at } }));
      if (userId !== myId) bumpLastSeen(userId, Math.min(at, Date.now())); // they just opened this chat
    },
    [myId, bumpLastSeen],
  );

  /** Mark the open chat as read — only when the app is actually on screen (counts as "seen"). */
  const markReadIfVisible = useCallback((chatId) => {
    if (chatId && document.visibilityState === "visible") api.markChatRead(chatId);
  }, []);

  const patchChat = (id, patch) => setChats((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  // ---------------- messages ----------------
  const upsertMessages = useCallback((chatId, msgs) => {
    setThreads((prev) => {
      const t = prev[chatId] ?? { items: [], loading: false, hasMore: true, loaded: false };
      const byId = new Map(t.items.map((m) => [m.id, m]));
      for (const m of msgs) {
        const old = byId.get(m.id);
        byId.set(m.id, old ? { ...old, ...m, localUrl: old.localUrl ?? m.localUrl, pending: m.pending ?? false } : m);
      }
      const items = [...byId.values()].sort((a, b) => a.timestamp - b.timestamp);
      return { ...prev, [chatId]: { ...t, items } };
    });
  }, []);

  const loadMessages = useCallback(
    async (chatId, { older = false } = {}) => {
      const t = threads[chatId];
      if (t?.loading || (older && !t?.hasMore) || (!older && t?.loaded)) return;
      setThreads((p) => ({ ...p, [chatId]: { items: [], hasMore: true, ...p[chatId], loading: true } }));
      try {
        const before = older && t?.items.length ? new Date(t.items[0].timestamp).toISOString() : undefined;
        const rows = await api.fetchMessages(chatId, before);
        upsertMessages(chatId, rows.map((r) => api.toUiMessage(r, myId)));
        setThreads((p) => ({
          ...p,
          [chatId]: { ...p[chatId], loading: false, loaded: true, hasMore: rows.length === api.PAGE_SIZE },
        }));
      } catch (e) {
        setThreads((p) => ({ ...p, [chatId]: { ...p[chatId], loading: false } }));
        fail(e, "Couldn't load messages");
      }
    },
    [threads, myId, upsertMessages, fail],
  );

  /**
   * Bring an already-loaded chat up to date (new messages + recent reactions).
   * Needed because phones drop the live connection in the background: anything sent meanwhile
   * would otherwise only show up after restarting the app.
   */
  const syncThread = useCallback(
    async (chatId) => {
      const t = threadsRef.current[chatId];
      if (!t?.loaded || t.loading) return;
      try {
        const rows = await api.fetchMessages(chatId); // newest page, with reactions
        const fresh = rows.map((r) => ({ ...api.toUiMessage(r, myId), pending: false }));
        const lastKnown = t.items.filter((m) => !m.pending && !m.failed).at(-1)?.timestamp ?? 0;
        if (fresh.length === api.PAGE_SIZE && fresh[0].timestamp > lastKnown) {
          // more than a page was missed: start this chat over from the newest page
          setThreads((p) => ({ ...p, [chatId]: { ...p[chatId], items: [...fresh, ...p[chatId].items.filter((m) => m.pending)], hasMore: true } }));
        } else {
          upsertMessages(chatId, fresh);
        }
        if (activeIdRef.current === chatId && fresh.some((m) => m.timestamp > lastKnown && !m.sentByMe)) {
          markReadIfVisible(chatId);
        }
      } catch (e) {
        console.warn("sync failed", e);
      }
    },
    [myId, upsertMessages, markReadIfVisible],
  );

  /** Full catch-up: chat list (unread counts) + every chat that's already open in memory. */
  const resync = useCallback(async () => {
    await loadChats();
    api
      .fetchLastSeen(Object.keys(peopleRef.current))
      .then((map) => Object.entries(map).forEach(([id, at]) => bumpLastSeen(id, at)))
      .catch(() => {});
    const ids = Object.keys(threadsRef.current);
    const active = activeIdRef.current;
    for (const id of [active, ...ids.filter((x) => x !== active)].filter(Boolean)) await syncThread(id);
    if (active) {
      patchChat(active, { unread: 0 });
      markReadIfVisible(active); // back on screen with this chat open -> it's seen now
    }
  }, [loadChats, syncThread, markReadIfVisible, bumpLastSeen]);

  const setActiveChat = useCallback(
    (chatId) => {
      activeIdRef.current = chatId;
      if (!chatId) return;
      if (threadsRef.current[chatId]?.loaded) syncThread(chatId); // reopened: fetch what's new
      else loadMessages(chatId);
      patchChat(chatId, { unread: 0 });
      markReadIfVisible(chatId);
    },
    [loadMessages, syncThread, markReadIfVisible],
  );

  // catch up whenever the app comes back to the foreground or the network returns,
  // and check the open chat regularly while the app is on screen (safety net)
  useEffect(() => {
    if (!myId) return;
    const onVisible = () => document.visibilityState === "visible" && resync();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", resync);
    window.addEventListener("focus", onVisible);
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      loadChats();
      if (activeIdRef.current) syncThread(activeIdRef.current);
    }, 30_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", resync);
      window.removeEventListener("focus", onVisible);
      clearInterval(t);
    };
  }, [myId, resync, loadChats, syncThread]);

  // ---------------- replies ----------------
  /** Load originals of replies that aren't in memory (e.g. older than the loaded page). */
  const requestedQuotes = useRef(new Set());
  const ensureQuotes = useCallback(async (chatId, ids) => {
    const items = threadsRef.current[chatId]?.items ?? [];
    const missing = [...new Set(ids)].filter(
      (id) => id && !items.some((m) => m.id === id) && !requestedQuotes.current.has(id),
    );
    if (!missing.length) return;
    missing.forEach((id) => requestedQuotes.current.add(id)); // never ask twice (originals may be deleted)
    try {
      const rows = await api.fetchMessagesByIds(missing);
      setQuotes((q) => ({ ...q, ...Object.fromEntries(rows.map((r) => [r.id, api.toUiMessage(r, myId)])) }));
    } catch (e) {
      console.warn(e);
    }
  }, [myId]);

  // ---------------- reactions ----------------
  const applyReaction = useCallback((chatId, messageId, userId, emoji) => {
    setThreads((prev) => {
      const t = prev[chatId];
      if (!t) return prev;
      const items = t.items.map((m) => {
        if (m.id !== messageId) return m;
        const reactions = { ...(m.reactions ?? {}) };
        if (emoji) reactions[userId] = emoji;
        else delete reactions[userId];
        return { ...m, reactions };
      });
      return { ...prev, [chatId]: { ...t, items } };
    });
  }, []);

  /** Tap an emoji: set it, or remove it if it's already my reaction. */
  const toggleReaction = useCallback(
    async (chatId, message, emoji) => {
      const before = message.reactions?.[myId] ?? null;
      const next = before === emoji ? null : emoji;
      applyReaction(chatId, message.id, myId, next);
      try {
        await api.setReaction(message.id, next);
      } catch (e) {
        applyReaction(chatId, message.id, myId, before);
        fail(e, "Couldn't react");
      }
    },
    [myId, applyReaction, fail],
  );

  // ---------------- sending ----------------
  const send = useCallback(
    async (chatId, draft, file) => {
      const id = uuid();
      const optimistic = { id, chatId, senderId: myId, sentByMe: true, timestamp: Date.now(), pending: true, ...draft };
      upsertMessages(chatId, [optimistic]);
      patchChat(chatId, { lastMessage: optimistic, lastMessageAt: optimistic.timestamp });
      try {
        // end-to-end encryption: everything readable goes into the encrypted payload
        const chat = chatsRef.current.find((c) => c.id === chatId);
        const { recipients, missing } = await e2ee.recipientsFor(chat?.memberIds ?? [myId]);
        if (missing.length && (!chat?.isGroup || recipients.length < 2)) {
          const names = missing.map((uid) => peopleRef.current[uid]?.name ?? "This person").join(", ");
          throw new Error(`${names} needs to open the latest version of OSNO once before you can send encrypted messages.`);
        }
        const payload = { t: draft.text ?? draft.caption ?? undefined, fn: draft.fileName, mt: draft.mimeType, d: draft.duration };
        if (draft.forwardedFrom) payload.fw = draft.forwardedFrom;
        if (draft.linkPreview) payload.lp = draft.linkPreview; // inside the encryption
        let filePath = null;
        if (file) {
          const sealedFile = await e2ee.encryptFile(file);
          filePath = await api.uploadChatFile(chatId, id, sealedFile.blob, "file.bin");
          payload.fk = sealedFile.fk;
          payload.fiv = sealedFile.fiv;
          payload.fv = sealedFile.fv;
        }
        const enc = await e2ee.sealMessage({ chatId, messageId: id, recipients, payload });
        const row = await api.insertMessage({
          id,
          chat_id: chatId,
          sender_id: myId,
          type: draft.type,
          body: null,
          file_path: filePath,
          file_name: null,
          file_size: null, // the stored (padded) file is all the server needs to know about
          mime_type: null,
          duration: null,
          reply_to: draft.replyTo ?? null,
          enc,
        });
        upsertMessages(chatId, [{ ...api.toUiMessage(row, myId), pending: false }]);
      } catch (e) {
        upsertMessages(chatId, [{ ...optimistic, pending: false, failed: true }]);
        const chat = chatsRef.current.find((c) => c.id === chatId);
        if (isRefused(e)) {
          fail(
            new Error(
              chat?.isGroup
                ? "Message not sent. You can't send messages in this chat right now."
                : "Message not delivered. This person isn't accepting messages from you.",
            ),
          );
        } else fail(e, "Message not sent");
      }
    },
    [myId, upsertMessages, fail],
  );

  const sendText = (chatId, text, replyTo, linkPreview) => send(chatId, { type: "text", text, replyTo, linkPreview });

  const sendAudio = (chatId, { blob, url, duration }, replyTo) => {
    const ext = (blob.type.split("/")[1] || "webm").split(";")[0];
    const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: blob.type || "audio/webm" });
    return send(chatId, { type: "audio", localUrl: url, duration, fileName: file.name, fileSize: file.size, mimeType: file.type, replyTo }, file);
  };

  const sendVideoNote = (chatId, { blob, url, duration }, replyTo) => {
    const ext = blob.type.includes("mp4") ? "mp4" : "webm";
    const file = new File([blob], `circle-${Date.now()}.${ext}`, { type: blob.type || `video/${ext}` });
    return send(chatId, { type: "video", localUrl: url, duration, fileName: file.name, fileSize: file.size, mimeType: file.type, replyTo }, file);
  };

  const sendFiles = (chatId, files, caption, replyTo) =>
    Promise.all(
      files.map((f, i) =>
        send(
          chatId,
          {
            type: f.type.startsWith("image/") ? "image" : "file",
            localUrl: URL.createObjectURL(f),
            fileName: f.name,
            fileSize: f.size,
            mimeType: f.type,
            caption: i === files.length - 1 && caption ? caption : undefined,
            replyTo: i === 0 ? replyTo : undefined,
          },
          f,
        ),
      ),
    );

  // ---------------- forwarding ----------------
  /**
   * Forward messages to other chats. Nothing is copied on the server: each message is decrypted
   * here and encrypted again for the target chat (files too: downloaded, re-encrypted with a new
   * key and uploaded into the target chat), so people in the target chat get no access to the
   * original chat. "Forwarded from" travels inside the encryption.
   */
  const MAX_FORWARD = 30;
  const forwardMessages = async (messages, chatIds, { showSender = true } = {}) => {
    const list = messages
      .filter((m) => m && !m.locked && !m.deleted && !m.pending && !m.failed && m.type !== "system")
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(0, MAX_FORWARD);
    const targets = [...new Set(chatIds)].slice(0, 10);
    if (!list.length || !targets.length) return;
    // files are prepared once, then sent to every target
    const files = new Map();
    for (const m of list) {
      if (m.type === "text") continue;
      try {
        const blob = await getPlainBlob(m);
        files.set(m.id, new File([blob], m.fileName || "file", { type: m.mimeType || blob.type }));
      } catch (e) {
        fail(e, "Couldn't forward a file");
      }
    }
    for (const chatId of targets) {
      for (const m of list) {
        const origin = m.forwardedFrom ?? { n: (m.sentByMe ? me?.name : peopleRef.current[m.senderId]?.name) ?? null };
        const file = files.get(m.id);
        if (m.type !== "text" && !file) continue;
        await send(
          chatId,
          {
            type: m.type,
            text: m.type === "text" ? m.text : undefined,
            caption: m.type === "text" ? undefined : m.caption,
            fileName: file?.name,
            fileSize: file?.size,
            mimeType: file?.type,
            duration: m.duration,
            localUrl: file ? URL.createObjectURL(file) : undefined,
            forwardedFrom: showSender ? origin : { n: null },
            linkPreview: m.linkPreview ?? undefined,
          },
          file,
        );
      }
    }
  };

  // ---------------- edit / delete / clear ----------------
  const patchLastMessage = (chatId, msg) =>
    setChats((list) => list.map((c) => (c.id === chatId && c.lastMessage?.id === msg.id ? { ...c, lastMessage: { ...c.lastMessage, ...msg } } : c)));

  const editMessage = async (chatId, message, text) => {
    const body = text.trim();
    if (message.type === "text" && !body) return;
    const patch = message.type === "text" ? { text: body } : { caption: body || undefined };
    const { id } = message;
    const original = threadsRef.current[chatId]?.items.find((m) => m.id === id);
    upsertMessages(chatId, [{ id, ...patch, editedAt: Date.now(), pending: false }]);
    patchLastMessage(chatId, { id, ...patch });
    try {
      const chat = chatsRef.current.find((c) => c.id === chatId);
      const { recipients } = await e2ee.recipientsFor(chat?.memberIds ?? [myId]);
      const src = original ?? message;
      const payload = { t: body || undefined, fn: src.fileName, mt: src.mimeType, d: src.duration, fk: src.fileKey, fiv: src.fileIv, fv: src.fileFormat };
      // keep the link preview only while the edited text still has the same link
      if (src.linkPreview?.u && firstUrl(body) === src.linkPreview.u) payload.lp = src.linkPreview;
      if (src.forwardedFrom) payload.fw = src.forwardedFrom;
      await api.editMessage(id, await e2ee.sealMessage({ chatId, messageId: id, recipients, payload }));
    } catch (e) {
      if (original) upsertMessages(chatId, [{ ...original, pending: false }]);
      fail(e, "Couldn't edit the message");
    }
  };

  const deleteMessages = async (chatId, ids) => {
    const originals = (threadsRef.current[chatId]?.items ?? []).filter((m) => ids.includes(m.id));
    upsertMessages(chatId, ids.map((id) => ({ id, deleted: true, pending: false })));
    setChats((list) =>
      list.map((c) => {
        if (c.id !== chatId || !ids.includes(c.lastMessage?.id)) return c;
        const prev = (threadsRef.current[chatId]?.items ?? []).filter((m) => !m.deleted && !ids.includes(m.id)).at(-1) ?? null;
        return { ...c, lastMessage: prev };
      }),
    );
    try {
      await api.deleteMessages(ids);
    } catch (e) {
      upsertMessages(chatId, originals.map((m) => ({ ...m, pending: false })));
      fail(e, "Couldn't delete the message");
    }
  };

  /** Drop what's shown for a chat up to `upTo` (ms) — after its history was cleared. */
  const dropHistory = useCallback((chatId, upTo) => {
    setThreads((prev) => {
      const t = prev[chatId];
      if (!t) return prev;
      return { ...prev, [chatId]: { ...t, items: t.items.filter((m) => m.pending || m.timestamp >= upTo), hasMore: false } };
    });
  }, []);

  const clearHistory = async (chatId, forEveryone = false) => {
    dropHistory(chatId, Date.now() + 1);
    patchChat(chatId, { lastMessage: null, unread: 0 });
    try {
      await api.clearHistory(chatId, forEveryone);
    } catch (e) {
      fail(e, "Couldn't clear the history");
    }
    await loadChats();
  };

  // ---------------- chat actions ----------------
  const startChatWith = useCallback(
    async (userId) => {
      try {
        const chatId = await api.getOrCreateDirectChat(userId);
        if (!chatsRef.current.some((c) => c.id === chatId)) await loadChats();
        return chatId;
      } catch (e) {
        fail(e, "Couldn't open chat");
        return null;
      }
    },
    [loadChats, fail],
  );

  const run = (fn, msg) => fn().catch((e) => fail(e, msg));

  const togglePin = (chat) => {
    patchChat(chat.id, { pinned: !chat.pinned });
    run(() => api.setPinned(chat.id, myId, !chat.pinned), "Couldn't pin chat");
  };
  const setPrivate = (chat, value) => {
    patchChat(chat.id, { privateMode: value });
    run(() => api.setPrivateMode(chat.id, value), "Couldn't change private mode");
  };
  const toggleBlock = (chat) => {
    patchChat(chat.id, { blocked: !chat.blocked });
    run(() => (chat.blocked ? api.unblockUser(myId, chat.userId) : api.blockUser(myId, chat.userId)), "Couldn't update block");
  };
  const toggleMute = (chat) => {
    patchChat(chat.id, { muted: !chat.muted });
    run(() => api.setMuted(chat.id, myId, !chat.muted), "Couldn't change notifications");
  };

  // ---------- groups ----------
  const createGroup = async (title, memberIds) => {
    try {
      const chatId = await api.createGroup(title, memberIds);
      await loadChats();
      return chatId;
    } catch (e) {
      fail(e, "Couldn't create the group");
      return null;
    }
  };
  const addMembers = async (chatId, ids) => {
    await api.addGroupMembers(chatId, ids); // errors shown by the caller
    await loadChats();
  };
  const removeMember = (chatId, userId) =>
    run(async () => {
      await api.removeGroupMember(chatId, userId);
      await loadChats();
    }, "Couldn't remove member");
  const renameGroup = async (chatId, title) => {
    await api.renameGroup(chatId, title);
    patchChat(chatId, { title });
  };
  const leaveGroup = async (chatId) => {
    setChats((list) => list.filter((c) => c.id !== chatId));
    await run(() => api.leaveGroup(chatId), "Couldn't leave the group");
  };

  const deleteChat = async (chatId) => {
    setChats((list) => list.filter((c) => c.id !== chatId));
    setThreads((prev) => {
      const next = { ...prev };
      delete next[chatId];
      return next;
    });
    await run(() => api.clearChat(chatId), "Couldn't delete chat");
  };

  // ---------------- realtime: messages, reactions, chat settings ----------------
  const subscribedOnce = useRef(false);
  useEffect(() => {
    if (!myId) return;
    const channel = supabase
      .channel(`db-${myId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, async ({ new: raw }) => {
        const row = await e2ee.openRow(raw);
        const msg = api.toUiMessage(row, myId);
        const known = chatsRef.current.some((c) => c.id === row.chat_id);
        if (!known) return void loadChats(); // new conversation / added to a group
        upsertMessages(row.chat_id, [{ ...msg, pending: false }]);
        if (msg.type === "system") {
          loadChats(); // members or title changed
          if (msg.text === "cleared the chat history") dropHistory(row.chat_id, msg.timestamp);
        }
        else ensurePeople([row.sender_id]);
        const counts = !msg.sentByMe && msg.type !== "system";
        // soft ping while the app is on screen (when it's closed, push notifications take over)
        const chatMuted = chatsRef.current.find((c) => c.id === row.chat_id)?.muted;
        if (counts && !chatMuted && document.visibilityState === "visible") playMessagePing();
        const isActive = activeIdRef.current === row.chat_id;
        setChats((list) =>
          list.map((c) =>
            c.id === row.chat_id
              ? { ...c, lastMessage: msg, lastMessageAt: msg.timestamp, unread: counts && !isActive ? c.unread + 1 : c.unread }
              : c,
          ),
        );
        if (isActive && !msg.sentByMe) markReadIfVisible(row.chat_id);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, async ({ new: raw }) => {
        const row = await e2ee.openRow(raw);
        // edited or deleted message
        const msg = api.toUiMessage(row, myId);
        delete msg.reactions;
        const chatId = row.chat_id;
        if (threadsRef.current[chatId]?.items.some((m) => m.id === row.id)) upsertMessages(chatId, [{ ...msg, pending: false }]);
        setQuotes((q) => (q[row.id] ? { ...q, [row.id]: msg } : q));
        const chat = chatsRef.current.find((c) => c.id === chatId);
        if (chat?.lastMessage?.id === row.id) {
          if (msg.deleted) loadChats(); // show the message before it in the list
          else patchLastMessage(chatId, msg);
        } else if (msg.deleted && !msg.sentByMe && chat?.unread) loadChats(); // fix the unread count
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chats" }, ({ new: row }) => {
        patchChat(row.id, { privateMode: row.private_mode });
        if ("avatar_url" in row) setGroupAvatars((g) => ({ ...g, [row.id]: row.avatar_url }));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "read_receipts" }, ({ new: r }) => {
        if (r?.chat_id && r.read_at) setReceipt(r.chat_id, r.user_id, r.read_at);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, ({ new: r }) => {
        if (r?.message_id) applyReaction(r.chat_id, r.message_id, r.user_id, r.emoji);
      })
      .subscribe((status) => {
        // the connection came back after dropping (phone slept, network switched): fetch what we missed
        if (status === "SUBSCRIBED") {
          if (subscribedOnce.current) resync();
          subscribedOnce.current = true;
        }
      });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [myId, loadChats, upsertMessages, ensurePeople, applyReaction, resync, setReceipt, markReadIfVisible, dropHistory]);

  // ---------------- presence: who is online ----------------
  // "Online" = the app is on screen. Each person announces themselves on their own private channel
  // ("presence:<id>"); only people who share a chat with them may listen (server rules), and nobody
  // can see people who hide their last seen. Leaving the screen updates "last seen".
  const hidePresence = me?.showLastSeen === false;
  useEffect(() => {
    if (!myId) return;
    const channel = supabase.channel(`presence:${myId}`, { config: { private: true, presence: { key: myId } } });
    let subscribed = false;
    const announce = () => {
      if (!subscribed) return;
      if (!hidePresence && document.visibilityState === "visible") channel.track({ at: Date.now() });
      else channel.untrack();
    };
    channel.subscribe((status) => {
      subscribed = status === "SUBSCRIBED";
      announce();
    });

    const touch = () => !hidePresence && api.touchLastSeen(myId);
    if (document.visibilityState === "visible") touch();
    const t = setInterval(() => document.visibilityState === "visible" && touch(), 60_000);
    const onVisibility = () => {
      touch();
      announce();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", touch);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", touch);
      supabase.removeChannel(channel);
    };
  }, [myId, hidePresence]);

  // listen to the people I share chats with (max 80)
  const contactKey = useMemo(
    () => [...new Set(chats.flatMap((c) => c.memberIds ?? []))].filter((id) => id && id !== myId).sort().slice(0, 80).join(","),
    [chats, myId],
  );
  useEffect(() => {
    if (!myId || !contactKey) return;
    const onlineNow = new Set();
    const channels = contactKey.split(",").map((id) => {
      const ch = supabase.channel(`presence:${id}`, { config: { private: true } });
      ch.on("presence", { event: "sync" }, () => {
        const isOn = Object.keys(ch.presenceState()).length > 0;
        const was = onlineNow.has(id);
        if (isOn) onlineNow.add(id);
        else onlineNow.delete(id);
        if (isOn || was) bumpLastSeen(id, Date.now()); // online now / just went offline
        if (isOn !== was) setOnline(new Set(onlineNow));
      }).subscribe();
      return ch;
    });
    return () => {
      channels.forEach((ch) => supabase.removeChannel(ch));
      setOnline(new Set());
    };
  }, [myId, contactKey, bumpLastSeen]);

  // people with a live status string
  const users = useMemo(() => {
    const out = {};
    for (const [id, u] of Object.entries(people)) {
      const isOnline = online.has(id);
      out[id] = { ...u, online: isOnline, status: isOnline ? "online" : formatLastSeen(u.lastSeen) };
    }
    return out;
  }, [people, online]);

  // chats in the shape the UI components use
  const uiChats = useMemo(
    () =>
      chats.map((c) => {
        const t = threads[c.id];
        // read receipts of everyone else in the chat
        const others = Object.entries(receipts[c.id] ?? {})
          .filter(([uid]) => uid !== myId)
          .map(([, at]) => at);
        const withSeen = (m) => {
          if (!m?.sentByMe || m.pending || m.failed) return m;
          const seenBy = others.filter((at) => at >= m.timestamp).length;
          return seenBy === (m.seenBy ?? 0) && Boolean(seenBy) === Boolean(m.read) ? m : { ...m, seenBy, read: seenBy > 0 };
        };
        const items = (t?.loaded ? t.items : c.lastMessage ? [c.lastMessage] : []).filter((m) => !m.deleted);
        return {
          ...c,
          avatar: c.isGroup ? groupAvatars[c.id] ?? null : undefined,
          lastMessage: c.lastMessage?.deleted ? null : withSeen(c.lastMessage),
          messages: items.map(withSeen),
          loadingMessages: Boolean(t?.loading),
          hasMore: t?.hasMore ?? false,
        };
      }),
    [chats, threads, receipts, myId, groupAvatars],
  );

  // total unread messages in non-muted chats (for the app icon badge)
  const unreadMessages = useMemo(() => chats.reduce((n, c) => n + (c.muted ? 0 : c.unread || 0), 0), [chats]);

  return {
    chats: uiChats,
    unreadMessages,
    quotes,
    ensureQuotes,
    toggleReaction,
    resync,
    users,
    addPeople,
    ensurePeople,
    loadingChats,
    error,
    clearError: () => setError(null),
    fail,
    setActiveChat,
    loadOlder: (chatId) => loadMessages(chatId, { older: true }),
    sendText,
    sendAudio,
    sendFiles,
    sendVideoNote,
    editMessage,
    deleteMessages,
    forwardMessages,
    clearHistory,
    setGroupPhoto: async (chatId, file) => {
      const url = await api.setGroupAvatar(chatId, file, groupAvatars[chatId]);
      setGroupAvatars((g) => ({ ...g, [chatId]: url }));
    },
    removeGroupPhoto: async (chatId) => {
      await api.removeGroupAvatar(chatId, groupAvatars[chatId]);
      setGroupAvatars((g) => ({ ...g, [chatId]: null }));
    },
    startChatWith,
    togglePin,
    setPrivate,
    toggleBlock,
    toggleMute,
    deleteChat,
    createGroup,
    addMembers,
    removeMember,
    renameGroup,
    leaveGroup,
    reload: loadChats,
  };
};
