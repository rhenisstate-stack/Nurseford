"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  LogIn,
  MessageCircleMore,
  RefreshCw,
  Send,
  UserPlus,
} from "lucide-react";
import { useCurrentSystemUser } from "@/lib/hooks/users/account/current/useCurrentSystemUser";
import ImpelModal from "@/app/(web)/auth/modals/Impel";
import LoginModal from "@/app/(web)/auth/modals/Login";
import RegisterModal from "@/app/(web)/auth/modals/Register";

type CommunityCategory = "question" | "answer" | "discussion";

interface CommunityMessage {
  id: string;
  clientId: string;
  author: string;
  text: string;
  category: CommunityCategory;
  createdAt: string;
}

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
  const { user, authenticated, loading: authLoading } = useCurrentSystemUser();
  const clientIdRef = useRef<string>(
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `community-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const endRef = useRef<HTMLDivElement>(null);

  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [author, setAuthor] = useState("");
  const [text, setText] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authModalStep, setAuthModalStep] = useState<"impel" | "login" | "register" | null>(null);

  const loadMessages = useCallback(async () => {
    if (!authenticated) return;
    try {
      const res = await fetch("/api/community/messages", { cache: "no-store" });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        detail?: string;
        data?: { items?: CommunityMessage[] };
      } | null;

      if (!res.ok || payload?.success === false) {
        const detail = payload?.detail ? ` (${payload.detail})` : "";
        throw new Error((payload?.error || "Unable to load messages.") + detail);
      }

      const items = Array.isArray(payload?.data?.items) ? payload.data.items : [];
      setMessages(items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load community messages.");
    } finally {
      setIsLoading(false);
    }
  }, [authenticated]);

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
    if (authLoading) return;
    if (!authenticated) {
      setIsLoading(false);
      setMessages([]);
      return;
    }
    setIsLoading(true);
    void loadMessages();
    const timer = window.setInterval(() => {
      void loadMessages();
    }, 7000);
    return () => window.clearInterval(timer);
  }, [authLoading, authenticated, loadMessages]);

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

    if (!authenticated) {
      setAuthModalStep("impel");
      return;
    }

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
          category: "discussion",
          clientId: clientIdRef.current,
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        detail?: string;
        data?: { item?: CommunityMessage };
      } | null;

      if (!res.ok || payload?.success === false) {
        const detail = payload?.detail ? ` (${payload.detail})` : "";
        throw new Error((payload?.error || "Unable to send message.") + detail);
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
    <>
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl shadow-slate-200/60 dark:border-slate-800 dark:bg-[#111827] dark:shadow-none">
        <header className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white sm:px-6">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15">
            <MessageCircleMore className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-bold sm:text-lg">PubNurse Community</h1>
            <p className="text-[11px] text-emerald-100 sm:text-xs">
              Chat with the community. Ask, answer, and discuss together.
            </p>
          </div>
          {authenticated && (
            <button
              type="button"
              onClick={() => void loadMessages()}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20"
              aria-label="Refresh community messages"
              title="Refresh messages"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            </button>
          )}
        </header>

        {!authenticated && !authLoading ? (
          <div className="flex min-h-[420px] flex-col items-center justify-center bg-[#f6f3ee] px-6 py-10 text-center dark:bg-slate-900/40">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200">
              <MessageCircleMore className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
              Join the PubNurse Community
            </h2>
            <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-slate-300">
              Log in or create an account to view and send community messages.
            </p>
            <div className="mt-6 flex w-full max-w-sm flex-col gap-3">
              <button
                type="button"
                onClick={() => setAuthModalStep("login")}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0A2540] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#081B2E]"
              >
                <LogIn className="h-4 w-4 text-teal-400" />
                Login to continue
              </button>
              <button
                type="button"
                onClick={() => setAuthModalStep("register")}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-teal-600/30 bg-teal-50 px-4 py-3 text-sm font-bold text-teal-800 transition hover:bg-teal-100 dark:border-teal-500/40 dark:bg-teal-950/30 dark:text-teal-300 dark:hover:bg-teal-950/50"
              >
                <UserPlus className="h-4 w-4" />
                Register
              </button>
            </div>
          </div>
        ) : (
          <>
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
              {isLoading || authLoading ? (
                <div className="flex h-full items-center justify-center text-sm font-semibold text-slate-600">
                  Loading community messages...
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/80 text-emerald-700 shadow-sm">
                    <MessageCircleMore className="h-5 w-5" />
                  </span>
                  <p className="text-sm font-bold text-slate-800">
                    No messages yet
                  </p>
                  <p className="max-w-xs text-xs text-slate-600">
                    Start the conversation. Say hi or ask a question.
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
                        const mine =
                          (message.clientId && message.clientId === clientIdRef.current) ||
                          (author.trim() &&
                            message.author.trim().toLowerCase() === author.trim().toLowerCase());

                        return (
                          <div
                            key={message.id}
                            className={`flex ${mine ? "justify-end" : "justify-start"}`}
                          >
                            <div
                              className={`max-w-[85%] rounded-xl px-3 py-2 shadow-sm sm:max-w-[70%] ${
                                mine
                                  ? "rounded-br-none bg-[#dcf8c6] text-slate-900"
                                  : "rounded-bl-none bg-white text-slate-900"
                              }`}
                            >
                              {!mine && (
                                <p className="mb-0.5 truncate text-[11px] font-bold text-emerald-800">
                                  {message.author || "Community Member"}
                                </p>
                              )}
                              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                                {message.text}
                              </p>
                              <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                                <span>{formatTime(message.createdAt)}</span>
                                {mine && <span aria-hidden>✓✓</span>}
                              </div>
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
                disabled={isSending || !text.trim()}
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
          </>
        )}
      </section>

      <ImpelModal
        isOpen={authModalStep === "impel"}
        onClose={() => setAuthModalStep(null)}
        onChooseLogin={() => setAuthModalStep("login")}
        onChooseRegister={() => setAuthModalStep("register")}
      />
      <LoginModal
        isOpen={authModalStep === "login"}
        onClose={() => setAuthModalStep(null)}
        onSwitchToRegister={() => setAuthModalStep("register")}
        redirectPath="/community"
      />
      <RegisterModal
        isOpen={authModalStep === "register"}
        onClose={() => setAuthModalStep(null)}
        onSwitchToLogin={() => setAuthModalStep("login")}
      />
    </>
  );
}
