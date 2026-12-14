"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  MessageCircleMore,
  RefreshCw,
  Reply,
  Send,
  Sparkles,
} from "lucide-react";
import { useCurrentSystemUser } from "@/lib/hooks/users/account/current/useCurrentSystemUser";

type CommunityCategory = "question" | "answer" | "discussion";

interface CommunityMessage {
  id: string;
  clientId: string;
  author: string;
  text: string;
  category: CommunityCategory;
  createdAt: string;
}

const CATEGORY_OPTIONS: Array<{
  value: CommunityCategory;
  label: string;
  className: string;
}> = [
  {
    value: "question",
    label: "Question",
    className: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200",
  },
  {
    value: "answer",
    label: "Answer",
    className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200",
  },
  {
    value: "discussion",
    label: "Discussion",
    className: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200",
  },
];

const categoryMeta = (value: CommunityCategory) =>
  CATEGORY_OPTIONS.find((option) => option.value === value) ?? CATEGORY_OPTIONS[2];

const formatDay = (value: string) =>
  new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

const formatTime = (value: string) =>
  new Date(value).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

export default function CommunityChat() {
  const { user } = useCurrentSystemUser();
  const clientIdRef = useRef<string>(
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `community-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const endRef = useRef<HTMLDivElement>(null);

  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [author, setAuthor] = useState("");
  const [text, setText] = useState("");
  const [category, setCategory] = useState<CommunityCategory>("discussion");
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMessages = useCallback(async () => {
    try {
      const res = await fetch("/api/community/messages", { cache: "no-store" });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        data?: { items?: CommunityMessage[] };
      } | null;

      if (!res.ok || payload?.success === false) {
        throw new Error(payload?.error || "Unable to load community messages.");
      }

      const items = Array.isArray(payload?.data?.items) ? payload.data.items : [];
      setMessages(items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load community messages.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const sessionName =
      typeof user?.userName === "string" && user.userName.trim()
        ? user.userName.trim()
        : typeof user?.email === "string" && user.email.trim()
        ? user.email.trim()
        : "";

    if (sessionName) setAuthor((current) => current || sessionName);
  }, [user?.userName, user?.email]);

  useEffect(() => {
    loadMessages();
    const timer = window.setInterval(loadMessages, 7000);
    return () => window.clearInterval(timer);
  }, [loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  const groupedMessages = useMemo(() => {
    const groups: Array<{ day: string; items: CommunityMessage[] }> = [];
    for (const message of messages) {
      const day = formatDay(message.createdAt);
      const last = groups[groups.length - 1];
      if (last?.day === day) last.items.push(message);
      else groups.push({ day, items: [message] });
    }
    return groups;
  }, [messages]);

  const sendMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanText = text.trim();
    const cleanAuthor = author.trim();

    if (!cleanAuthor) {
      setError("Enter a display name before posting.");
      return;
    }
    if (!cleanText) {
      setError("Write a message before sending.");
      return;
    }

    setIsSending(true);
    setError(null);

    try {
      const res = await fetch("/api/community/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          author: cleanAuthor,
          text: cleanText,
          category,
          clientId: clientIdRef.current,
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        data?: { item?: CommunityMessage };
      } | null;

      if (!res.ok || payload?.success === false) {
        throw new Error(payload?.error || "Unable to send message.");
      }

      const item = payload?.data?.item;
      if (item) {
        setMessages((current) =>
          current.some((existing) => existing.id === item.id)
            ? current
            : [...current, item]
        );
      }
      setText("");
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send message.");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl shadow-slate-200/60 dark:border-slate-800 dark:bg-[#111827] dark:shadow-none">
      <header className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white sm:px-6">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15">
          <MessageCircleMore className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-base font-bold sm:text-lg">PubNurse Community</h1>
          <p className="text-[11px] text-emerald-100 sm:text-xs">
            Ask, answer, and discuss nursing exam prep with the community
          </p>
        </div>
        <button
          type="button"
          onClick={loadMessages}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20"
          aria-label="Refresh community messages"
          title="Refresh messages"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
        </button>
      </header>

      <div className="flex flex-col gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60 sm:flex-row sm:items-center sm:px-6">
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          Chatting as
          <input
            value={author}
            onChange={(event) => setAuthor(event.target.value)}
            maxLength={60}
            placeholder="Your display name"
            className="w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </label>
        <span className="hidden h-4 w-px bg-slate-300 dark:bg-slate-700 sm:block" />
        <div className="flex flex-wrap gap-1.5">
          {CATEGORY_OPTIONS.map((option) => {
            const active = category === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setCategory(option.value)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? option.className
                    : "bg-slate-200 text-slate-600 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200 sm:mx-6">
          {error}
        </div>
      )}

      <div
        className="h-[52vh] min-h-[360px] overflow-y-auto px-3 py-4 sm:px-6"
        style={{
          backgroundColor: "#e5ded8",
          backgroundImage:
            "radial-gradient(circle at 12% 18%, rgba(255,255,255,0.45) 0, transparent 22%), radial-gradient(circle at 84% 72%, rgba(7,94,84,0.10) 0, transparent 24%)",
        }}
      >
        {isLoading ? (
          <div className="flex h-full items-center justify-center text-sm font-semibold text-slate-600">
            Loading community messages...
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/80 text-emerald-700 shadow-sm">
              <Sparkles className="h-5 w-5" />
            </span>
            <p className="text-sm font-bold text-slate-800">
              No community messages yet
            </p>
            <p className="max-w-xs text-xs text-slate-600">
              Start the conversation with a question, answer, or discussion.
            </p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-4xl flex-col gap-3">
            {groupedMessages.map((group) => (
              <div key={group.day} className="flex flex-col gap-2">
                <div className="mx-auto rounded-full bg-[#f0f2f5] px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-600 shadow-sm">
                  {group.day}
                </div>

                {group.items.map((message) => {
                  const mine = message.clientId === clientIdRef.current;
                  const meta = categoryMeta(message.category);

                  return (
                    <div
                      key={message.id}
                      className={`flex ${mine ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`group relative max-w-[85%] rounded-xl px-3 py-2 shadow-sm sm:max-w-[70%] ${
                          mine
                            ? "rounded-br-none bg-[#dcf8c6] text-slate-900"
                            : "rounded-bl-none bg-white text-slate-900"
                        }`}
                      >
                        <div className="mb-1 flex items-center gap-2">
                          <span className="truncate text-[11px] font-bold text-emerald-800">
                            {message.author}
                          </span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                          {message.text}
                        </p>
                        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                          <span>{formatTime(message.createdAt)}</span>
                          {mine && <span aria-hidden>✓✓</span>}
                        </div>
                        {!mine && (
                          <button
                            type="button"
                            onClick={() => {
                              setText((current) =>
                                `@${message.author} ${current}`.trimStart()
                              );
                            }}
                            className="absolute -right-8 top-1/2 hidden -translate-y-1/2 rounded-full bg-white p-1.5 text-slate-500 shadow-sm transition hover:text-emerald-700 group-hover:block"
                            aria-label={`Reply to ${message.author}`}
                            title="Reply"
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <form
        onSubmit={sendMessage}
        className="flex items-end gap-2 bg-slate-50 px-3 py-3 dark:bg-slate-900/70 sm:px-6"
      >
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void sendMessage(event);
            }
          }}
          rows={1}
          maxLength={2000}
          placeholder="Type a message..."
          className="max-h-32 min-h-10 flex-1 resize-y rounded-2xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={isSending || !text.trim() || !author.trim()}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#075e54] text-white transition hover:bg-[#0b7668] disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Send message"
        >
          {isSending ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </button>
      </form>

      {messages.length > 0 && (
        <button
          type="button"
          onClick={() => endRef.current?.scrollIntoView({ behavior: "smooth" })}
          className="mx-auto mb-3 flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200"
        >
          <ArrowDown className="h-3 w-3" />
          Jump to latest
        </button>
      )}
    </section>
  );
}
