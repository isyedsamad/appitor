"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCheck,
  Clock,
  ExternalLink,
  Lock,
  Loader2,
  MessageSquare,
  MessageSquareOff,
  RefreshCw,
  Search,
  SearchX,
  Send,
  ShieldAlert,
  User,
  X,
  Link2,
  LayoutGrid,
} from "lucide-react";
import secureAxios from "@/lib/secureAxios";
import { useSchool } from "@/context/SchoolContext";
import ChatQuickTemplateModal from "@/components/school/communication/ChatQuickTemplateModal";
import { toast } from "react-toastify";

const SHOW_DEMO_CHATS = false;
const WINDOW_MS = 24 * 60 * 60 * 1000;
const WA_DOODLE_BG = `url("data:image/svg+xml,%3Csvg width='160' height='160' viewBox='0 0 160 160' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%2394a3b8' stroke-width='1.3' stroke-linecap='round' stroke-linejoin='round' opacity='0.15'%3E%3Cpath d='M18 24h20a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H26l-6 5v-5h-2a4 4 0 0 1-4-4V28a4 4 0 0 1 4-4z'/%3E%3Ccircle cx='78' cy='28' r='10'/%3E%3Cpath d='M78 23v5l3 3'/%3E%3Cpath d='M124 18l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z'/%3E%3Crect x='20' y='74' width='22' height='16' rx='3'/%3E%3Cpath d='M20 77l11 7 11-7'/%3E%3Cpath d='M72 86c0-7 14-7 14 0v6H72v-6zm5 6a2 2 0 0 0 4 0'/%3E%3Cpath d='M122 72h16v18l-8-4-8 4V72z'/%3E%3Ccircle cx='30' cy='132' r='9'/%3E%3Cpath d='M27 132l2 2 4-4'/%3E%3Cpath d='M72 126h18v14H72zM81 126v14'/%3E%3Cpath d='M125 124c4-4 11-4 15 0s4 11 0 15-11 4-15 0-4-11 0-15z'/%3E%3Cpath d='M130 132h5m-2.5-2.5v5'/%3E%3C/g%3E%3C/svg%3E")`;

function formatChatTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return "";
  const now = new Date();
  const isToday = dt.toDateString() === now.toDateString();
  if (isToday) {
    return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

function getWindowStatus(lastInboundAt) {
  if (!lastInboundAt) return { active: false, label: "No inbound message" };
  const msLeft = WINDOW_MS - (Date.now() - new Date(lastInboundAt).getTime());
  if (msLeft <= 0) return { active: false, label: "24h Window Expired" };
  const hrs = Math.floor(msLeft / (60 * 60 * 1000));
  const mins = Math.floor((msLeft % (60 * 60 * 1000)) / (60 * 1000));
  return {
    active: true,
    label: hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left`,
  };
}

export default function WhatsAppChatTab({ branch, editable = false, onUnreadCleared }) {
  const { classData, schoolUser } = useSchool();
  const [chats, setChats] = useState([]);
  const [demoMessagesByPhone, setDemoMessagesByPhone] = useState({});
  const [loadingChats, setLoadingChats] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedChat, setSelectedChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const containerRef = useRef(null);
  const messagesScrollRef = useRef(null);

  const scrollOuterToChatTop = () => {
    containerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const scrollToBottom = () => {
    setTimeout(() => {
      const el = messagesScrollRef.current;
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      }
    }, 50);
  };

  const getClassName = id => (id ? (classData?.find(c => c.id === id)?.name || id) : "");
  const getSectionName = (cid, sid) => (cid && sid ? (classData?.find(c => c.id === cid)?.sections?.find(s => s.id === sid)?.name || sid) : "");
  const getClassLabel = (cid, sid) => {
    const cName = getClassName(cid);
    const sName = getSectionName(cid, sid);
    if (!cName) return "";
    return sName ? `${cName} - ${sName}` : cName;
  };

  const fetchChats = async (cursor = null) => {
    if (!branch) return;
    if (cursor) setLoadingMore(true);
    else setLoadingChats(true);
    try {
      const qs = new URLSearchParams({ branch, limit: "15" });
      if (cursor) qs.set("cursor", cursor);
      const [res, demoJson] = await Promise.all([
        secureAxios.get(`/api/school/communication/whatsapp/chats?${qs.toString()}`),
        !cursor && SHOW_DEMO_CHATS
          ? fetch("/demo/whatsapp-chats.json").then(r => (r.ok ? r.json() : null)).catch(() => null)
          : Promise.resolve(null),
      ]);
      const realList = res.data.chats || [];
      let mergedList = realList;
      if (!cursor && demoJson?.chats?.length) {
        const now = Date.now();
        const demoChats = demoJson.chats.map(dc => {
          const ts = new Date(now + (dc.offsetMinutes || 0) * 60000).toISOString();
          return { ...dc, lastMessageAt: ts, lastInboundAt: ts };
        });
        const msgMap = {};
        Object.entries(demoJson.messagesByPhone || {}).forEach(([ph, arr]) => {
          msgMap[ph] = arr.map(m => ({
            ...m,
            createdAt: new Date(now + (m.offsetMinutes || 0) * 60000).toISOString(),
          }));
        });
        setDemoMessagesByPhone(msgMap);
        const existingPhones = new Set(realList.map(c => c.phone));
        mergedList = [...realList, ...demoChats.filter(d => !existingPhones.has(d.phone))];
      }
      setChats(prev => (cursor ? [...prev, ...realList] : mergedList));
      setHasMore(Boolean(res.data.hasMore));
      setNextCursor(res.data.nextCursor || null);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load WhatsApp chats");
    } finally {
      setLoadingChats(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (branch) {
      setSelectedChat(null);
      setMessages([]);
      fetchChats(null);
    }
  }, [branch]);

  const openChat = async (chat) => {
    scrollOuterToChatTop();
    if (chat.isDemo) {
      setSelectedChat({ ...chat, unreadCount: 0 });
      setMessages(demoMessagesByPhone[chat.phone] || []);
      setChats(prev => prev.map(c => (c.phone === chat.phone ? { ...c, unreadCount: 0 } : c)));
      scrollToBottom();
      return;
    }
    setSelectedChat(chat);
    setLoadingMessages(true);
    try {
      const res = await secureAxios.get(
        `/api/school/communication/whatsapp/chats?branch=${encodeURIComponent(branch)}&phone=${encodeURIComponent(chat.phone)}&limit=25`
      );
      setSelectedChat(res.data.chat);
      setMessages(res.data.messages || []);
      setChats(prev => prev.map(c => (c.phone === chat.phone ? { ...c, unreadCount: 0 } : c)));
      if ((chat.unreadCount || 0) > 0 && onUnreadCleared) {
        onUnreadCleared();
      }
      scrollToBottom();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load messages");
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!selectedChat || !replyText.trim() || sending) return;
    if (selectedChat.isDemo) {
      const newMsg = {
        id: `demo-${Date.now()}`,
        direction: "out",
        type: "text",
        text: replyText.trim(),
        sentBy: { name: "Demo Admin" },
        createdAt: new Date().toISOString(),
      };
      setMessages(prev => [...prev, newMsg]);
      setDemoMessagesByPhone(prev => ({
        ...prev,
        [selectedChat.phone]: [...(prev[selectedChat.phone] || []), newMsg],
      }));
      setChats(prev =>
        prev.map(c =>
          c.phone === selectedChat.phone
            ? { ...c, lastMessage: newMsg.text, lastDirection: "out", lastMessageAt: newMsg.createdAt, unreadCount: 0 }
            : c
        )
      );
      setReplyText("");
      scrollToBottom();
      return;
    }
    setSending(true);
    try {
      const res = await secureAxios.post("/api/school/communication/whatsapp/chats", {
        branch,
        phone: selectedChat.phone,
        text: replyText.trim(),
      });
      const newMsg = res.data.message;
      setMessages(prev => [...prev, newMsg]);
      setChats(prev =>
        prev.map(c =>
          c.phone === selectedChat.phone
            ? { ...c, lastMessage: newMsg.text, lastDirection: "out", lastMessageAt: newMsg.createdAt, unreadCount: 0 }
            : c
        )
      );
      setReplyText("");
      scrollToBottom();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to send reply");
    } finally {
      setSending(false);
    }
  };

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter(c =>
      (c.studentName || "").toLowerCase().includes(q) ||
      (c.contactName || "").toLowerCase().includes(q) ||
      (c.appId || "").toLowerCase().includes(q) ||
      (c.phone || "").toLowerCase().includes(q)
    );
  }, [chats, searchQuery]);

  const winStatus = getWindowStatus(selectedChat?.lastInboundAt);
  const activeClassLabel = selectedChat ? getClassLabel(selectedChat.className, selectedChat.section) : "";

  return (
    <div ref={containerRef} className="scroll-mt-4 bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden shadow-none grid grid-cols-1 md:grid-cols-12 h-[640px]">
      <div className={`md:col-span-5 lg:col-span-4 border-r border-(--border) flex flex-col h-full min-h-0 overflow-hidden ${selectedChat ? "hidden md:flex" : "flex"}`}>
        <div className="py-3 px-5 border-b border-(--border) bg-(--bg) space-y-1.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {/* <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> */}
              <h3 className="text-sm font-semibold text-(--text)">Whatsapp Chats</h3>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-sm bg-emerald-500/10 text-emerald-700 border border-emerald-700/30">
                {chats.length == 0 ? 0 : chats.length.toString().padStart(2, '0')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => fetchChats(null)}
              disabled={loadingChats}
              className="p-1.5 rounded-md border border-(--border) bg-(--bg-card) text-(--text-muted) hover:text-(--text) transition cursor-pointer"
              title="Refresh Chats"
            >
              <RefreshCw size={14} className={loadingChats ? "animate-spin" : ""} />
            </button>
          </div>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)" />
            <input
              type="text"
              className="input w-full h-9 pl-8 font-medium pr-8 text-xs"
              placeholder="Search student, App ID or phone..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-(--text-muted) hover:text-(--text) cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-(--border)">
          {loadingChats ? (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center text-(--text-muted) gap-2.5">
              <Loader2 size={24} className="animate-spin text-emerald-600" />
              <p className="text-xs font-medium">Loading recent chats...</p>
            </div>
          ) : chats.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center">
              <div className="w-12 h-12 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 flex items-center justify-center mb-3">
                <MessageSquareOff size={22} />
              </div>
              <p className="text-sm font-semibold text-(--text)">No Incoming Chats Yet</p>
              <p className="text-xs font-medium text-(--text-muted) mt-1 max-w-xs">
                When a parent replies to your WhatsApp message, the conversation will appear here.
              </p>
            </div>
          ) : filteredChats.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center">
              <div className="w-12 h-12 rounded-lg bg-(--bg) border border-(--border) text-(--text-muted) flex items-center justify-center mb-3">
                <SearchX size={22} />
              </div>
              <p className="text-sm font-semibold text-(--text)">No Matching Chats</p>
              <p className="text-xs font-medium text-(--text-muted) mt-1">
                Try another student name, App ID, or mobile number.
              </p>
            </div>
          ) : (
            <>
              {filteredChats.map(c => {
                const isSelected = selectedChat?.phone === c.phone;
                const displayName = c.studentName || c.contactName || `+${c.phone}`;
                const chatClassLabel = getClassLabel(c.className, c.section);
                const win = getWindowStatus(c.lastInboundAt);
                const initials = displayName
                  .split(" ")
                  .slice(0, 2)
                  .map(w => w[0])
                  .join("")
                  .toUpperCase() || "WA";
                return (
                  <button
                    key={c.phone}
                    type="button"
                    onClick={() => openChat(c)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-none flex items-start gap-3 transition cursor-pointer ${isSelected ? "bg-emerald-500/10" : "hover:bg-(--bg)"
                      }`}
                  >
                    <div className={`w-8.5 h-8.5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${win.active ? "bg-emerald-600 text-white" : "bg-(--bg) border border-(--border) text-(--text-muted)"
                      }`}>
                      {initials}
                    </div>
                    <div className="flex-1 min-w-0 space-y-0">
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="font-semibold text-xs text-(--text) capitalize truncate">{displayName}</span>
                          {c.appId && (
                            <span className="text-[10px] font-mono font-semibold px-1.5 py-0 rounded bg-(--primary-soft) text-(--primary) shrink-0">
                              {c.appId}
                            </span>
                          )}
                          {chatClassLabel && (
                            <span className="text-[10px] font-semibold px-1.5 py-0 rounded bg-emerald-500/10 text-emerald-700 shrink-0">
                              {chatClassLabel}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-(--text-muted) font-medium shrink-0">
                          {formatChatTime(c.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] text-(--text-muted) font-medium truncate">
                          {c.lastDirection === "out" ? `You: ${c.lastMessage || ""}` : (c.lastMessage || "")}
                        </p>
                        {Number(c.unreadCount || 0) > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            {c.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
              {hasMore && !searchQuery && (
                <div className="p-3 text-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => fetchChats(nextCursor)}
                    className="btn-outline text-xs py-1.5 px-4 flex items-center gap-1.5 mx-auto cursor-pointer"
                  >
                    {loadingMore && <Loader2 size={12} className="animate-spin" />}
                    Load Older Chats
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div
        className={`md:col-span-7 lg:col-span-8 flex flex-col h-full min-h-0 overflow-hidden bg-(--wa-chat-bg) relative ${selectedChat ? "flex" : "hidden md:flex"}`}
        style={{ backgroundImage: WA_DOODLE_BG, backgroundSize: "160px 160px" }}
      >
        {!selectedChat ? (
          <div className="h-full flex items-center justify-center p-6">
            <div className="w-full max-w-md rounded-2xl bg-(--bg-card) backdrop-blur-sm p-7 shadow-none text-center flex flex-col items-center">
              <div className="text-emerald-700 flex items-center justify-center mb-3.5">
                <MessageSquare size={42} strokeWidth={1.75} />
              </div>
              <h3 className="text-base font-semibold text-(--text)">WhatsApp Chat Inbox</h3>
              <p className="text-xs font-medium text-(--text-muted) mt-1">
                Select a parent conversation on the left to view student details, read incoming messages, and reply free within the 24-hour customer window.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold">
                <span className="px-3 py-1.5 rounded-full bg-(--bg-card) border border-emerald-500/25 text-emerald-700 flex items-center gap-1.5 shadow-xs">
                  <Clock size={12} /> 24h Free Replies
                </span>
                <span className="px-3 py-1.5 rounded-full bg-(--bg-card) border border-emerald-500/25 text-emerald-700 flex items-center gap-1.5 shadow-xs">
                  <User size={12} /> Student Auto-Match
                </span>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="px-4 py-3 border-b border-(--border) bg-(--bg-card) flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedChat(null)}
                  className="md:hidden p-1.5 rounded-lg border border-(--border) text-(--text-muted)"
                >
                  <ArrowLeft size={16} />
                </button>
                <div className="w-9 h-9 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <User size={16} />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-sm text-(--text) capitalize truncate">
                      {selectedChat.studentName || selectedChat.contactName || `+${selectedChat.phone}`}
                    </span>
                    {selectedChat.appId && (
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-(--primary-soft) text-(--primary)">
                        {selectedChat.appId}
                      </span>
                    )}
                    {activeClassLabel && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700">
                        Class {activeClassLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-medium text-(--text-muted)">
                    +{selectedChat.phone}
                    {selectedChat.studentName && selectedChat.contactName ? ` · WA: ${selectedChat.contactName}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border flex items-center gap-1 ${winStatus.active
                  ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
                  : "bg-amber-500/10 text-amber-700 border-amber-500/20"
                  }`}>
                  <Clock size={12} /> {winStatus.label}
                </span>
                <button
                  type="button"
                  onClick={() => openChat(selectedChat)}
                  disabled={loadingMessages}
                  className="p-1.5 rounded-lg border border-(--border) text-(--text-muted) hover:text-(--text) cursor-pointer"
                  title="Refresh Messages"
                >
                  <RefreshCw size={14} className={loadingMessages ? "animate-spin" : ""} />
                </button>
                {selectedChat.studentId && schoolUser?.schoolId && (
                  <Link
                    href={`/school/${schoolUser.schoolId}/students/${selectedChat.studentId}`}
                    className="px-2.5 py-1.5 rounded-lg border border-(--border) bg-(--bg) hover:bg-(--primary-soft) hover:text-(--primary) hover:border-(--primary)/30 text-xs font-semibold text-(--text) flex items-center gap-1 transition"
                    title="View Student Profile"
                  >
                    <Link2 size={13} /> View Profile
                  </Link>
                )}
              </div>
            </div>

            <div ref={messagesScrollRef} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5">
              {loadingMessages ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-(--text-muted)">
                  <Loader2 size={22} className="animate-spin text-emerald-600" />
                  <p className="text-xs font-medium">Loading messages...</p>
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-(--text-muted)">
                  <p className="text-xs font-medium">No messages found in this conversation.</p>
                </div>
              ) : (
                messages.map(m => {
                  const isOut = m.direction === "out";
                  return (
                    <div key={m.id} className={`flex ${isOut ? "justify-end" : "justify-start"}`}>
                      <div
                        className={`max-w-[80%] sm:max-w-[70%] px-3.5 py-2 rounded-lg text-xs shadow-xs space-y-0 ${isOut
                          ? "bg-(--wa-bubble-out-bg) text-(--wa-bubble-out-text) rounded-br-xs"
                          : "bg-(--wa-bubble-in-bg) text-(--text) rounded-bl-xs"
                          }`}
                      >
                        <p className="whitespace-pre-line font-medium leading-relaxed break-words">{m.text}</p>
                        <div className={`flex items-center font-medium justify-end gap-1 text-[10px] ${isOut ? "opacity-75" : "text-(--text-muted)"}`}>
                          {isOut && m.sentBy?.name && <span>{m.sentBy.name} ·</span>}
                          <span>{formatChatTime(m.createdAt)}</span>
                          {isOut && <CheckCheck size={12} className="text-sky-600" />}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-(--border) bg-(--bg-card) space-y-2 shrink-0">
              {!editable ? (
                <div className="flex items-center justify-center gap-2 py-2 text-xs text-(--text-muted) font-medium">
                  <ShieldAlert size={14} /> You do not have permission to reply to WhatsApp messages.
                </div>
              ) : (
                <>
                  {!winStatus.active && (
                    <div className="flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 text-xs font-semibold">
                      <Lock size={14} className="shrink-0" />
                      24-hour reply window expired - You can reply once the parent sends a new message.
                    </div>
                  )}
                  <form onSubmit={handleSendReply} className="flex items-center gap-2">
                    <input
                      type="text"
                      className="input font-medium flex-1 h-10 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                      placeholder={winStatus.active ? "Type message to send..." : "24-hour reply window expired"}
                      value={replyText}
                      onChange={e => setReplyText(e.target.value)}
                      disabled={sending || !winStatus.active}
                    />
                    <button
                      type="submit"
                      disabled={sending || !winStatus.active || !replyText.trim()}
                      className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                    >
                      {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                      Send
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!selectedChat?.studentId && !selectedChat?.appId) {
                          toast.info("This conversation is not linked to a student profile");
                          return;
                        }
                        setShowTemplateModal(true);
                      }}
                      title={(selectedChat?.studentId || selectedChat?.appId) ? "Send Official WhatsApp Alert (Attendance, Fee, Receipt, Result)" : "Link student profile to send alerts"}
                      className={`h-10 px-3.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 shrink-0 transition cursor-pointer ${(selectedChat?.studentId || selectedChat?.appId)
                        ? "bg-(--primary) text-white hover:bg-(--primary)/80 hover:text-white"
                        : "bg-(--bg) border-(--border) text-(--text-muted) opacity-60"
                        }`}
                    >
                      <LayoutGrid size={14} />
                      <span className="hidden sm:inline">Quick Alert</span>
                    </button>
                  </form>
                </>
              )}
            </div>
          </>
        )}
      </div>
      <ChatQuickTemplateModal
        open={showTemplateModal}
        onClose={() => setShowTemplateModal(false)}
        chat={selectedChat}
        classLabel={activeClassLabel}
        onTemplateSent={(msgText) => {
          const newMsg = {
            id: `tpl-${Date.now()}`,
            direction: "out",
            type: "template",
            text: msgText,
            sentBy: { name: schoolUser?.name || "Staff" },
            createdAt: new Date().toISOString(),
          };
          setMessages(prev => [...prev, newMsg]);
          setChats(prev =>
            prev.map(c =>
              c.phone === selectedChat?.phone
                ? { ...c, lastMessage: msgText, lastDirection: "out", lastMessageAt: newMsg.createdAt, unreadCount: 0 }
                : c
            )
          );
          scrollToBottom();
        }}
      />
    </div>
  );
}
