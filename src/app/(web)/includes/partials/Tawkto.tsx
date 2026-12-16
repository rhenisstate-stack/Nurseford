'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Headset,
  LogIn,
  MessageCircleMore,
  RefreshCw,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import { useCurrentSystemUser } from '@/lib/hooks/users/account/current/useCurrentSystemUser';
import {
  fetchRelativeSupportMessages,
  supportService,
  type SupportMessageItem,
} from '@/lib/services/auth/supportService';
import LoginModal from '@/app/(web)/auth/modals/Login';
import RegisterModal from '@/app/(web)/auth/modals/Register';

type ChatMessage = {
  id: string;
  from: 'user' | 'support';
  text: string;
  createdAt: string;
};

const CHAT_CATEGORY = 'Website Chat';
const POLL_MS = 7000;

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isChatTicket(item: SupportMessageItem) {
  const category = (item.category || '').trim().toLowerCase();
  const title = (item.title || '').trim().toLowerCase();
  return (
    category === CHAT_CATEGORY.toLowerCase() ||
    title.startsWith('website chat') ||
    title.startsWith('website chat message')
  );
}

// Every sent message is a support ticket in the backend. A reply is the
// ticket's `response` field, written by support — nothing is invented here.
function toChatMessages(items: SupportMessageItem[]): ChatMessage[] {
  const result: ChatMessage[] = [];

  for (const item of items.filter(isChatTicket)) {
    const ticketId = String(item.guidId || item.id || `${item.createdAt}-${result.length}`);
    const question = (item.message || '').trim();
    const reply = (item.response || '').trim();

    if (question) {
      result.push({
        id: `${ticketId}-question`,
        from: 'user',
        text: question,
        createdAt: item.createdAt,
      });
    }

    if (reply) {
      result.push({
        id: `${ticketId}-response`,
        from: 'support',
        text: reply,
        createdAt: item.respondedAt || item.updatedAt || item.createdAt,
      });
    }
  }

  return result.sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

export default function Tawkto() {
  const { user, authenticated, loading: authLoading } = useCurrentSystemUser();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authModalStep, setAuthModalStep] = useState<'login' | 'register' | null>(null);
  const [lastSeenAt, setLastSeenAt] = useState(() => new Date(0).toISOString());
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const loadMessages = useCallback(
    async (silent = false) => {
      if (!authenticated) return;
      if (!silent) setIsLoading(true);

      try {
        const result = await fetchRelativeSupportMessages({ dynamicItems: 100 });
        if (result?.error || result?.success === false) {
          throw new Error(result.error ?? result.message ?? 'Unable to load messages.');
        }

        const data = result?.data as
          | SupportMessageItem[]
          | { items?: SupportMessageItem[] }
          | undefined;
        const items = Array.isArray(data)
          ? data
          : Array.isArray(data?.items)
          ? data.items
          : [];

        setMessages(toChatMessages(items));
        setError(null);
      } catch (err) {
        if (!silent) {
          setMessages([]);
          setError(err instanceof Error ? err.message : 'Unable to load messages.');
        }
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [authenticated]
  );

  useEffect(() => {
    if (authLoading) return;
    if (!authenticated) {
      setMessages([]);
      setIsLoading(false);
      return;
    }

    void loadMessages();
    const timer = window.setInterval(() => void loadMessages(true), POLL_MS);
    const onFocus = () => void loadMessages(true);
    window.addEventListener('focus', onFocus);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [authLoading, authenticated, loadMessages]);

  useEffect(() => {
    if (!isOpen) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    inputRef.current?.focus();
  }, [isOpen, messages.length]);

  useEffect(() => {
    if (isOpen) setLastSeenAt(new Date().toISOString());
  }, [isOpen, messages.length]);

  const hasUnread =
    !isOpen &&
    messages.some(
      (message) =>
        message.from === 'support' &&
        new Date(message.createdAt).getTime() > new Date(lastSeenAt).getTime()
    );

  const sendMessage = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const cleanText = text.trim();
    if (!cleanText || isSending) return;
    if (!authenticated || !user) {
      setAuthModalStep('login');
      return;
    }

    const displayName =
      (typeof user.userName === 'string' && user.userName.trim()) ||
      (typeof user.email === 'string' && user.email.trim()) ||
      'Website Visitor';
    const phone =
      user.phoneNumber ||
      user.phones?.find((entry) => entry.isPrimary)?.phoneNumber ||
      '';

    setIsSending(true);
    setError(null);

    try {
      const result = await supportService('SupportMessage', 'Store', {
        userGuidId: user.guidId,
        email: user.email || '',
        phone,
        category: CHAT_CATEGORY,
        priority: 'Normal',
        title: `${CHAT_CATEGORY} — ${displayName}`,
        message: cleanText,
        source: 'website_chat_widget',
      });

      if (result?.error || result?.success === false) {
        throw new Error(result.error ?? result.message ?? 'Unable to send message.');
      }

      setText('');
      await loadMessages(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message. Please try again.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed bottom-6 right-6 z-50">
      {isOpen && (
        <div
          className="absolute bottom-16 right-0 flex w-[calc(100vw-2rem)] max-w-[360px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700"
          style={{ height: 'min(520px, calc(100vh - 8rem))' }}
        >
          {/* Header */}
          <div className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15">
              <MessageCircleMore className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold leading-tight">Support</p>
              <p className="text-[11px] text-emerald-100">
                {authLoading
                  ? 'Connecting...'
                  : authenticated
                  ? 'We usually reply soon'
                  : 'Log in to chat with support'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20"
              aria-label="Close chat"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {!authLoading && !authenticated ? (
            <div className="flex flex-1 flex-col items-center justify-center bg-[#e5ded8] px-6 py-10 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-emerald-700 shadow-sm">
                <Headset className="h-7 w-7" />
              </div>
              <h2 className="mt-4 text-base font-bold text-slate-900">Chat with support</h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                Log in or create an account to send messages and receive replies here.
              </p>
              <div className="mt-5 flex w-full flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setAuthModalStep('login')}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#075e54] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#0b7668]"
                >
                  <LogIn className="h-4 w-4" />
                  Login to continue
                </button>
                <button
                  type="button"
                  onClick={() => setAuthModalStep('register')}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-600/30 bg-white px-4 py-2.5 text-sm font-bold text-emerald-800 transition hover:bg-emerald-50"
                >
                  <UserPlus className="h-4 w-4" />
                  Register
                </button>
              </div>
            </div>
          ) : (
            <>
              {error && (
                <div className="bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {error}
                </div>
              )}

              <div
                className="flex-1 overflow-y-auto px-3 py-4"
                style={{
                  backgroundColor: '#e5ded8',
                  backgroundImage:
                    'radial-gradient(circle at 12% 18%, rgba(255,255,255,0.45) 0, transparent 22%), radial-gradient(circle at 84% 72%, rgba(7,94,84,0.10) 0, transparent 24%)',
                }}
              >
                {isLoading || authLoading ? (
                  <div className="flex h-full items-center justify-center text-sm font-semibold text-slate-600">
                    Loading your conversation...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/80 text-emerald-700 shadow-sm">
                      <MessageCircleMore className="h-5 w-5" />
                    </span>
                    <p className="text-sm font-bold text-slate-800">No messages yet</p>
                    <p className="max-w-[15rem] text-xs text-slate-600">
                      Send a message below to start a conversation with our support team.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {messages.map((message) => {
                      const mine = message.from === 'user';
                      return (
                        <div
                          key={message.id}
                          className={`flex ${mine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-xl px-3 py-2 shadow-sm ${
                              mine
                                ? 'rounded-br-none bg-[#dcf8c6] text-slate-900'
                                : 'rounded-bl-none bg-white text-slate-900'
                            }`}
                          >
                            {!mine && (
                              <p className="mb-0.5 text-[11px] font-bold text-emerald-800">
                                Support
                              </p>
                            )}
                            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                              {message.text}
                            </p>
                            <div className="mt-1 flex items-center justify-end text-[10px] text-slate-500">
                              <span>{formatTime(message.createdAt)}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={endRef} />
                  </div>
                )}
              </div>

              <form
                onSubmit={sendMessage}
                className="flex items-end gap-2 border-t border-slate-200 bg-slate-50 px-3 py-3 dark:border-slate-700 dark:bg-slate-900/70"
              >
                <textarea
                  ref={inputRef}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                  rows={1}
                  maxLength={2000}
                  placeholder="Type a message..."
                  className="max-h-28 min-h-10 flex-1 resize-y rounded-2xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
            </>
          )}
        </div>
      )}

      {/* Teal launcher button */}
      <button
        type="button"
        onClick={() => setIsOpen((value) => !value)}
        aria-label="Support Chat"
        title="Support Chat"
        className="group flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-r from-teal-600 via-teal-700 to-sky-700 text-white shadow-xl transition-all duration-200 hover:scale-105 hover:from-teal-500 hover:to-sky-600 hover:shadow-2xl focus:outline-none focus:ring-4 focus:ring-teal-300 active:scale-95 cursor-pointer"
      >
        <span className="absolute -top-0.5 -right-0.5 flex h-3.5 w-3.5">
          {(hasUnread || !authenticated) && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          )}
          <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500 dark:border-slate-900" />
        </span>

        {isOpen ? (
          <X className="h-6 w-6 stroke-[2.5] transition-transform duration-200 group-hover:rotate-90" />
        ) : (
          <Headset className="h-6 w-6 stroke-[2.2] transition-transform duration-200 group-hover:scale-110" />
        )}

        {!isOpen && (
          <span className="pointer-events-none absolute right-16 top-1/2 hidden -translate-y-1/2 whitespace-nowrap rounded-xl border border-slate-700 bg-slate-900/95 px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-xl transition-opacity duration-200 group-hover:opacity-100 sm:block">
            Support Chat
          </span>
        )}
      </button>

      <LoginModal
        isOpen={authModalStep === 'login'}
        onClose={() => setAuthModalStep(null)}
        onSwitchToRegister={() => setAuthModalStep('register')}
        redirectPath="/"
      />
      <RegisterModal
        isOpen={authModalStep === 'register'}
        onClose={() => setAuthModalStep(null)}
        onSwitchToLogin={() => setAuthModalStep('login')}
      />
    </div>
  );
}
