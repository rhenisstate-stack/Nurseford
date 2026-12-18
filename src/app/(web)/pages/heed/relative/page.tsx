// src/app/(web)/pages/heed/relative/page.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCheck, Clock, Headset, Inbox, Mail, RefreshCw, Search, Send, Star } from "lucide-react";
import { useCurrentSystemUser } from "@/lib/hooks/users/account/current/useCurrentSystemUser";
import { useRelativeHeedMessage } from "@/lib/hooks/users/heed/relative/useRelativeHeedMessage";
import { HEED_STATUS_EVENT, useUpdateHeedMessageStatus } from "@/lib/hooks/users/heed/status/useUpdateHeedMessageStatus";
import { submitSupportIssue, type ClientReadStatus } from "@/lib/services/auth/supportService";
import { timeAgo } from "../partials/heedFormat";

type Filter = "All" | ClientReadStatus;

type SupportPreset = {
  label: string;
  topic: string;
  template: string;
};

const FILTERS: { key: Filter; label: string; icon: React.ReactNode }[] = [
  { key: "All", label: "All", icon: <Inbox className="h-3.5 w-3.5" /> },
  { key: "Unread", label: "Unread", icon: <Mail className="h-3.5 w-3.5" /> },
  { key: "Later", label: "Later", icon: <Clock className="h-3.5 w-3.5" /> },
  { key: "Starred", label: "Starred", icon: <Star className="h-3.5 w-3.5" /> },
];

const PRESETS: SupportPreset[] = [
  { label: "Exam or Technical Issue", topic: "Exam or Technical Issue", template: "Hi support, I'm running into a technical issue with an exam or practice test: " },
  { label: "Unable To Access Account", topic: "Unable To Access Account", template: "Hi support, I'm having trouble accessing my PubNurse account. Here is what happens when I try to log in: " },
  { label: "Payment / Billing Issue", topic: "Payment / Billing Issue", template: "Hi support, I have a question about a payment or billing issue: " },
  { label: "Account Recovery Problem", topic: "Account Recovery Problem", template: "Hi support, I need help recovering my account. The issue I'm facing is: " },
  { label: "Something Else", topic: "General Inquiry", template: "" },
];

const DEFAULT_COMPOSER_PLACEHOLDER = "Type your message...";
const SOMETHING_ELSE_PLACEHOLDER = "Describe what you need help with, and our support team will get back to you...";
const MIN_LENGTH = 10;

function StatusBadge({ status }: { status?: string | null }) {
  const classes =
    status === "Resolved"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60"
      : status === "Responded"
      ? "bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60"
      : "bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60";
  return (
    <span className={`whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${classes}`}>
      {status || "Open"}
    </span>
  );
}

export default function RelativeHeedMessagesPage() {
  const { user } = useCurrentSystemUser();
  const [statusFilter, setStatusFilter] = useState<Filter>("All");
  const [searchInput, setSearchInput] = useState("");

  const [selectedTopic, setSelectedTopic] = useState<string>(PRESETS[0].topic);
  const [composerText, setComposerText] = useState("");
  const [composerPlaceholder, setComposerPlaceholder] = useState(DEFAULT_COMPOSER_PLACEHOLDER);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [sendSuccess, setSendSuccess] = useState("");
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);

  const { messages, setMessageSearch, isLoading, error, refetch } = useRelativeHeedMessage({
    items: 100,
    clientStatus: statusFilter === "All" ? null : statusFilter,
    pollMs: 7000,
  });
  const { updateStatus, isUpdating } = useUpdateHeedMessageStatus();

  useEffect(() => {
    const t = setTimeout(() => {
      setMessageSearch(searchInput.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput, setMessageSearch]);

  useEffect(() => {
    if (!sendSuccess) return;
    const t = setTimeout(() => setSendSuccess(""), 4000);
    return () => clearTimeout(t);
  }, [sendSuccess]);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [composerText]);

  const unreadIds = useMemo(
    () => messages.filter((m) => m.clientReadStatus === "Unread" || !m.isRead).map((m) => m.guidId).filter(Boolean),
    [messages]
  );

  const thread = useMemo(() => {
    return [...messages].sort((a, b) => {
      const at = new Date(a.createdAt || a.updatedAt || (a as any).respondedAt || 0).getTime();
      const bt = new Date(b.createdAt || b.updatedAt || (b as any).respondedAt || 0).getTime();
      return at - bt;
    });
  }, [messages]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: "end" });
  }, [thread.length, sendSuccess]);

  const applyStatus = async (ids: string[], status: ClientReadStatus) => {
    if (!ids.length) return;
    await updateStatus(ids, status);
    refetch();
  };

  const handleSendNewConversation = async () => {
    setSendError("");
    setSendSuccess("");

    const clean = composerText.trim();
    if (clean.length < MIN_LENGTH) {
      setSendError(`Write at least ${MIN_LENGTH} characters (${clean.length}/${MIN_LENGTH})`);
      return;
    }

    const rawPhone = user?.phoneNumber || "";
    const userPhone = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : "+" + rawPhone.replace(/\D/g, "")) : "";
    const email = user?.email || "";
    if (!email || !userPhone) {
      setSendError("Your account email and phone number are required to contact support.");
      return;
    }

    const category = selectedTopic || "General Inquiry";
    try {
      setIsSending(true);
      const result = await submitSupportIssue({
        ...(user?.guidId ? { userGuidId: user.guidId } : {}),
        email,
        phone: userPhone,
        category,
        message: clean,
      });

      if (result?.error || result?.success === false) {
        throw new Error(result?.error ?? result?.message ?? "Failed to send message.");
      }

      setComposerText("");
      setSelectedTopic("");
      setComposerPlaceholder(DEFAULT_COMPOSER_PLACEHOLDER);
      setSendSuccess("Message sent to PubNurse Support ✅");
      window.dispatchEvent(new CustomEvent(HEED_STATUS_EVENT));
      await refetch();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setIsSending(false);
    }
  };

  const handlePresetClick = (preset: SupportPreset) => {
    setSelectedTopic(preset.topic);
    setComposerText(preset.template);
    setComposerPlaceholder(preset.label === "Something Else" ? SOMETHING_ELSE_PLACEHOLDER : DEFAULT_COMPOSER_PLACEHOLDER);
    setSendError("");
    requestAnimationFrame(() => {
      const el = areaRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
      el.focus();
      const end = el.value.length;
      el.setSelectionRange(end, end);
    });
  };

  const onComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isSending) handleSendNewConversation();
    }
  };

  return (
    <main className="min-h-screen bg-[var(--content-bg)] px-4 pb-14 pt-24 text-[var(--text-color)]">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-6 text-center shadow-xs">
          <div className="inline-flex items-center gap-2 mb-2">
            <span className="w-6 h-[2px] bg-teal-600/70 dark:bg-teal-400/70" />
            <span className="font-mono text-xs font-bold tracking-widest uppercase text-teal-700 dark:text-teal-300">
              STUDENT SUPPORT &amp; COMMUNICATIONS
            </span>
            <span className="w-6 h-[2px] bg-teal-600/70 dark:bg-teal-400/70" />
          </div>
          <h1 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-navy dark:text-white mb-1.5">
            Support Inbox
          </h1>
          {unreadIds.length > 0 ? (
            <div className="mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-blue-50 dark:bg-blue-900/40 border border-blue-200/80 dark:border-blue-800 px-3.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300">
              <span className="h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400 animate-pulse" />
              {unreadIds.length} new repl{unreadIds.length === 1 ? "y" : "ies"}
            </div>
          ) : (
            <div className="mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/60 px-3.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              All caught up
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#1E293B] shadow-xs">
          <div className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-[#16233B] px-4 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-800/80 p-0.5">
                {FILTERS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setStatusFilter(f.key)}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                      statusFilter === f.key
                        ? "bg-white dark:bg-[#1E293B] text-navy dark:text-white shadow-2xs"
                        : "text-navy/60 dark:text-white/60 hover:text-navy dark:hover:text-white"
                    }`}
                  >
                    {f.icon}
                    <span>{f.label}</span>
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                {unreadIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => applyStatus(unreadIds, "Read")}
                    disabled={isUpdating}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-navy/80 dark:text-white/80 shadow-2xs transition hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    <CheckCheck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Mark all read</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => refetch()}
                  disabled={isLoading}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-navy/70 dark:text-white/70 shadow-2xs transition hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  title="Refresh messages"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-navy/40 dark:text-white/40" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search conversations..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] pl-9 pr-3 py-2 text-sm text-navy dark:text-white placeholder:text-navy/40 dark:placeholder:text-white/40 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition"
              />
            </div>
          </div>

          <div className="min-h-[320px] max-h-[60vh] overflow-y-auto p-4 space-y-3 scrollbar-thin bg-slate-50/70 dark:bg-[#0F172A]">
            {error && <div className="rounded-xl border border-red-500/30 bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-600 dark:text-red-300">{error}</div>}

            {isLoading && messages.length === 0 && (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex animate-pulse items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-white/5">
                    <div className="h-10 w-10 rounded-xl bg-slate-200 dark:bg-slate-700" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-1/3 rounded bg-slate-200 dark:bg-slate-700" />
                      <div className="h-2.5 w-2/3 rounded bg-slate-200 dark:bg-slate-700" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!isLoading && thread.length === 0 && !error && (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-12 text-center bg-white dark:bg-[#16233B] shadow-2xs">
                <Inbox className="h-8 w-8 text-navy/40 dark:text-white/40" />
                <p className="text-sm font-bold text-navy dark:text-white">{statusFilter === "All" ? "No messages yet" : `No ${statusFilter.toLowerCase()} messages`}</p>
                <p className="text-xs text-navy/55 dark:text-white/50">Send a message below and our team will get back to you.</p>
              </div>
            )}

            {thread.map((m) => {
              const isUnread = m.clientReadStatus === "Unread" || !m.isRead;
              const topic = (m.category || "").trim();
              const body = (m.message || "").trim();
              const showTopic = !!topic && topic.toLowerCase() !== body.toLowerCase();
              return (
                <div key={m.guidId || m.id} className="space-y-2">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-blue-600 text-white px-3.5 py-2.5 shadow-2xs">
                      <div className="flex items-center gap-2 mb-1">
                        {showTopic && <span className="text-[9px] font-bold uppercase tracking-wide text-blue-100/90">{topic}</span>}
                        {isUnread && <span className="h-1.5 w-1.5 rounded-full bg-white/90" />}
                      </div>
                      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{m.message}</p>
                      <div className="mt-1.5 flex items-center justify-end gap-2 text-[10px] text-blue-100/80">
                        <span>{timeAgo(m.createdAt || m.updatedAt)}</span>
                        <StatusBadge status={m.status} />
                      </div>
                    </div>
                  </div>

                  {m.response ? (
                    <div className="flex justify-start">
                      <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#16233B] px-3.5 py-2.5 shadow-2xs">
                        <div className="flex items-center gap-2 mb-1">
                          <div className="flex h-5 w-5 items-center justify-center rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
                            <Headset className="h-3 w-3" />
                          </div>
                          <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">PubNurse Support</span>
                        </div>
                        <p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-navy/85 dark:text-white/85">{m.response}</p>
                        <div className="mt-1 text-[10px] text-navy/45 dark:text-white/40">{timeAgo((m as any).respondedAt ?? m.updatedAt ?? m.createdAt)}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex justify-start">
                      <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 px-3 py-2">
                        <p className="text-[11px] text-navy/55 dark:text-white/50">Waiting for support response...</p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={threadEndRef} />
          </div>

          <div className="border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#16233B] p-4 space-y-2.5 shrink-0">
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handlePresetClick(preset)}
                  className={`rounded-md px-2.5 py-1 text-[10px] font-semibold transition cursor-pointer active:scale-[0.98] ${
                    selectedTopic === preset.topic
                      ? "bg-blue-600 text-white shadow-2xs hover:bg-blue-700"
                      : "bg-slate-100 dark:bg-slate-800 text-navy/70 dark:text-white/70 hover:bg-slate-200 dark:hover:bg-slate-700 active:bg-slate-300 dark:active:bg-slate-600"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex items-end gap-2">
              <textarea
                ref={areaRef}
                rows={2}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={onComposerKeyDown}
                placeholder={composerPlaceholder}
                className="flex-1 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/60 px-3 py-2.5 text-sm outline-none transition focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-1 focus:ring-blue-500/20 text-navy dark:text-white placeholder:text-navy/40 dark:placeholder:text-white/40"
              />
              <button
                type="button"
                onClick={handleSendNewConversation}
                disabled={isSending || composerText.trim().length === 0}
                aria-label="Send"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-2xs transition active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                <Send className={`h-4 w-4 ${isSending ? "animate-pulse" : ""}`} />
              </button>
            </div>

            <div className="flex items-center justify-between px-1 text-[10px]">
              <span className="text-navy/45 dark:text-white/40">Enter to send · Shift+Enter for newline</span>
              {sendError ? <span className="font-semibold text-red-500">{sendError}</span> : sendSuccess ? <span className="font-semibold text-emerald-600 dark:text-emerald-400">{sendSuccess}</span> : <span className="text-navy/45 dark:text-white/40">{composerText.trim().length} chars</span>}
            </div>
          </div>

          <div className="px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-[#16233B] flex items-center justify-between gap-2 text-xs">
            <span className="text-[11px] font-medium text-navy/55 dark:text-white/50">{messages.length} conversation{messages.length === 1 ? "" : "s"}</span>
            <span className="text-[11px] text-navy/45 dark:text-white/40">Messages and replies refresh automatically</span>
          </div>
        </div>
      </div>
    </main>
  );
}
