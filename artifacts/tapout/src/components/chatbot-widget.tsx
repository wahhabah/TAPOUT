import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp, Check, MessageCircle, RotateCcw, Sparkles, X } from "lucide-react";
import { useGetLatestChatConversation, useSendChatbotMessage } from "@workspace/api-client-react";
import type { ChatMessage } from "@workspace/api-client-react";
import { useLanguage } from "@/lib/i18n";
import { useUser } from "@/lib/supabase-auth";

type ChatLine = ChatMessage & { id: number };

const suggestions = [
  "Help me find sneakers",
  "How does TAPOUT work?",
  "Show me clothing stores",
];

export function ChatbotWidget() {
  const { t, language } = useLanguage();
  const { user, isLoaded } = useUser();
  const sendMessage = useSendChatbotMessage();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatLine[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [requestError, setRequestError] = useState<"generic" | "quota" | "history" | null>(null);
  const [retryMessages, setRetryMessages] = useState<ChatMessage[] | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messageId = useRef(0);
  const previousAccountId = useRef<string | null | undefined>(undefined);
  const accountId = user && !user.isAnonymous ? user.id : null;
  const latestConversation = useGetLatestChatConversation({
    query: { enabled: open && isLoaded && Boolean(accountId) },
  });
  const isArabic = language === "ar";

  useEffect(() => {
    if (previousAccountId.current !== undefined && previousAccountId.current !== accountId) {
      setMessages([]);
      setConversationId(null);
      setRequestError(null);
      setRetryMessages(null);
      setHistoryLoaded(false);
    }
    previousAccountId.current = accountId;
  }, [accountId]);

  useEffect(() => {
    if (!open || !isLoaded || !accountId) {
      if (open && isLoaded && !accountId) setHistoryLoaded(true);
      return;
    }
    if (!latestConversation.isSuccess || historyLoaded) return;
    const saved = latestConversation.data;
    setConversationId(saved.conversationId);
    setMessages(saved.messages.map((message) => ({
      id: ++messageId.current,
      role: message.role,
      content: message.content,
    })));
    setHistoryLoaded(true);
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }));
  }, [open, isLoaded, accountId, latestConversation.isSuccess, latestConversation.data, historyLoaded]);

  useEffect(() => {
    if (open && accountId && latestConversation.isError && !historyLoaded) {
      setRequestError("history");
    }
  }, [open, accountId, latestConversation.isError, historyLoaded]);

  const requestReply = async (conversation: ChatMessage[]) => {
    setRequestError(null);
    setRetryMessages(conversation);
    try {
      const response = await sendMessage.mutateAsync({
        data: { messages: conversation.slice(-16), conversationId },
      });
      setConversationId(response.conversationId);
      setMessages((current) => [...current, { id: ++messageId.current, role: "assistant", content: response.reply }]);
      setRetryMessages(null);
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }));
    } catch (error) {
      const apiError = error as { status?: unknown; data?: unknown };
      const payload = apiError.data && typeof apiError.data === "object"
        ? (apiError.data as { error?: unknown })
        : undefined;
      const message = typeof payload?.error === "string" ? payload.error : "";
      setRequestError(
        apiError.status === 429 && /quota|usage limit/i.test(message)
          ? "quota"
          : "generic",
      );
    }
  };

  const submitMessage = (event?: FormEvent, suggested?: string) => {
    event?.preventDefault();
    const content = (suggested ?? draft).trim();
    if (!content || sendMessage.isPending || (accountId && !historyLoaded)) return;
    const userMessage: ChatLine = { id: ++messageId.current, role: "user", content };
    const next = [...messages, userMessage];
    setMessages(next);
    setDraft("");
    void requestReply(next.map(({ role, content: text }) => ({ role, content: text })));
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }));
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitMessage();
    }
  };

  const resetConversation = () => {
    setMessages([]);
    setDraft("");
    setRequestError(null);
    setRetryMessages(null);
    setConversationId(null);
    setHistoryLoaded(true);
  };

  return (
    <div
      className={`fixed z-[60] flex flex-col items-end ${isArabic ? "left-4 sm:left-6" : "right-4 sm:right-6"} bottom-[calc(5.5rem+env(safe-area-inset-bottom))] sm:bottom-6`}
      dir={isArabic ? "rtl" : "ltr"}
      data-testid="chatbot-widget"
    >
      {open && (
        <section
          aria-label={t("TAPOUT shopping assistant")}
          className="mb-3 flex h-[min(590px,calc(100dvh-8.5rem))] w-[calc(100vw-2rem)] max-w-[390px] flex-col overflow-hidden rounded-[26px] border border-border bg-card text-card-foreground shadow-[0_22px_70px_rgba(16,43,74,.22)] sm:h-[570px] sm:w-[390px] chatbot-arrive"
          data-testid="panel-chatbot"
        >
          <header className="relative shrink-0 overflow-hidden bg-[#102b4a] px-5 pb-4 pt-5 text-white dark:bg-[#0b1f36]">
            <div className="absolute -right-7 -top-12 size-36 rounded-full border border-cyan-300/20" />
            <div className="absolute -right-1 -top-6 size-24 rounded-full border border-cyan-300/15" />
            <div className="relative flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-cyan-300 text-[#102b4a]">
                  <Sparkles size={18} strokeWidth={2.2} />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-cyan-200">TAPOUT / {t("Assistant")}</p>
                  <h2 className="mt-0.5 text-base font-extrabold tracking-tight">{t("Your shopping sidekick")}</h2>
                  <p className="mt-1 flex items-center gap-1.5 text-[11px] text-blue-100/75">
                    <span className="size-1.5 rounded-full bg-cyan-300" />
                    {t("Here to help you find your next favorite")}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {messages.length > 0 && (
                  <button type="button" onClick={resetConversation} aria-label={t("Start a new chat")} title={t("Start a new chat")} className="grid size-8 place-items-center rounded-full text-blue-100/80 transition hover:bg-white/10 hover:text-white" data-testid="button-chat-reset">
                    <RotateCcw size={15} />
                  </button>
                )}
                <button type="button" onClick={() => setOpen(false)} aria-label={t("Close chat")} className="grid size-8 place-items-center rounded-full text-blue-100/80 transition hover:bg-white/10 hover:text-white" data-testid="button-chat-close">
                  <X size={17} />
                </button>
              </div>
            </div>
          </header>

          <div ref={scrollRef} className="scrollbar-none flex-1 space-y-4 overflow-y-auto bg-background/60 px-4 py-5 sm:px-5" aria-live="polite" data-testid="list-chat-messages">
            {messages.length === 0 ? (
              <div className="chatbot-welcome">
                <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-cyan-300/40 bg-cyan-50 px-2.5 py-1 text-[10px] font-bold text-[#116779] dark:bg-cyan-950/50 dark:text-cyan-200">
                  <span className="size-1.5 rounded-full bg-cyan-500" />
                  {t("SHOPPING, MADE SIMPLE")}
                </div>
                <h3 className="max-w-[250px] text-[23px] font-extrabold leading-[1.15] tracking-[-.04em]">{t("What are you looking for today?")}</h3>
                <p className="mt-2 max-w-[270px] text-xs leading-5 text-muted-foreground">{t("Ask about stores, styles, or how shopping with TAPOUT works.")}</p>
                <div className="mt-5 space-y-2">
                  {suggestions.map((suggestion, index) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => submitMessage(undefined, suggestion)}
                      disabled={sendMessage.isPending || Boolean(accountId && !historyLoaded)}
                      className="flex w-full items-center justify-between rounded-xl border border-border bg-card px-3.5 py-3 text-start text-xs font-semibold transition hover:border-primary/40 hover:bg-primary/[.04] disabled:opacity-50"
                      data-testid={`button-chat-suggestion-${index + 1}`}
                    >
                      <span>{t(suggestion)}</span>
                      <ArrowUp className={`size-3.5 text-primary ${isArabic ? "-rotate-45" : "rotate-45"}`} />
                    </button>
                  ))}
                </div>
                {accountId && !historyLoaded && !latestConversation.isError && <p className="mt-3 text-[11px] text-muted-foreground">{t("Loading your saved conversation…")}</p>}
                {requestError === "history" && <div className="mt-4 rounded-xl border border-destructive/20 bg-destructive/[.06] p-3" role="alert">
                  <p className="text-xs leading-5 text-foreground">{t("Could not load your saved conversation.")}</p>
                  <button type="button" onClick={() => { setRequestError(null); void latestConversation.refetch(); }} className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-primary" data-testid="button-chat-history-retry"><RotateCcw size={12}/>{t("Try again")}</button>
                </div>}
              </div>
            ) : (
              <>
                <div className="flex justify-center">
                  <span className="rounded-full bg-muted px-3 py-1 text-[10px] font-semibold text-muted-foreground" data-testid="text-chat-session-note">{accountId ? t("Saved to your account") : t("A fresh conversation")}</span>
                </div>
                {messages.map((message) => (
                  <div key={message.id} className={`flex ${message.role === "user" ? "justify-start" : "justify-end"}`} data-testid={`message-chat-${message.id}`}>
                    {message.role === "assistant" && <span className="me-2 mt-1 grid size-7 shrink-0 place-items-center rounded-[10px] bg-[#102b4a] text-cyan-200 dark:bg-[#16395d]"><Sparkles size={13} /></span>}
                    <p className={`max-w-[82%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-[13px] leading-[1.6] ${message.role === "user" ? "rounded-ee-md bg-primary text-primary-foreground" : "rounded-es-md border border-border bg-card text-card-foreground"}`} data-testid={`text-chat-content-${message.id}`}>{message.content}</p>
                    {message.role === "user" && <span className="ms-2 mt-1 grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[9px] font-extrabold text-secondary-foreground">{t("You")}</span>}
                  </div>
                ))}
                {sendMessage.isPending && (
                  <div className="flex justify-end" data-testid="status-chat-loading">
                    <div className="me-2 mt-1 grid size-7 shrink-0 place-items-center rounded-[10px] bg-[#102b4a] text-cyan-200 dark:bg-[#16395d]"><Sparkles size={13} /></div>
                    <div className="flex items-center gap-1.5 rounded-2xl rounded-es-md border border-border bg-card px-4 py-3" aria-label={t("Assistant is typing")}>
                      <span className="chatbot-dot" /><span className="chatbot-dot chatbot-dot-delay" /><span className="chatbot-dot chatbot-dot-last" />
                    </div>
                  </div>
                )}
                {requestError && (
                  <div className="ms-auto max-w-[90%] rounded-xl border border-destructive/20 bg-destructive/[.06] p-3" role="alert" data-testid="status-chat-error">
                    <p className="text-xs leading-5 text-foreground">{t(requestError === "quota" ? "Gemini usage quota reached. Check your key’s usage or billing, then try again." : "That message didn’t go through. Please try again.")}</p>
                    <button type="button" onClick={() => retryMessages && void requestReply(retryMessages)} disabled={sendMessage.isPending} className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-primary" data-testid="button-chat-retry">
                      <RotateCcw size={12} />{t("Try again")}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          <form onSubmit={(event) => submitMessage(event)} className="shrink-0 border-t border-border bg-card px-3 pb-3 pt-3 sm:px-4" data-testid="form-chat-message">
            <div className="flex items-end gap-2 rounded-2xl border border-border bg-background p-2 transition focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
              <label className="sr-only" htmlFor="tapout-chat-input">{t("Write your message")}</label>
              <textarea
                id="tapout-chat-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value.slice(0, 1200))}
                onKeyDown={onInputKeyDown}
                placeholder={t("Ask me anything about shopping…")}
                rows={1}
                maxLength={1200}
                disabled={sendMessage.isPending || Boolean(accountId && !historyLoaded)}
                className="max-h-24 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[13px] leading-5 outline-none placeholder:text-muted-foreground/70 disabled:opacity-60"
                data-testid="input-chat-message"
              />
              <button
                type="submit"
                aria-label={t("Send message")}
                disabled={!draft.trim() || sendMessage.isPending || Boolean(accountId && !historyLoaded)}
                className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                data-testid="button-chat-send"
              >
                {sendMessage.isPending ? <span className="size-4 animate-pulse rounded-full bg-current" /> : <ArrowUp size={17} />}
              </button>
            </div>
            <p className="mt-2 text-center text-[9px] leading-4 text-muted-foreground/80" data-testid="text-chat-disclaimer">{t("Shopping help for every TAPOUT guest. No sign-in needed.")}</p>
          </form>
        </section>
      )}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? t("Close chat") : t("Chat with TAPOUT")}
        aria-expanded={open}
        className={`group relative grid size-[58px] place-items-center rounded-[20px] bg-[#102b4a] text-white shadow-[0_12px_30px_rgba(16,43,74,.24)] transition duration-200 hover:-translate-y-1 hover:bg-[#16395d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary dark:bg-[#12304e] ${open ? "rotate-0" : ""}`}
        data-testid="button-chat-launcher"
      >
        <span className="absolute inset-0 rounded-[20px] border border-white/10" />
        {open ? <X size={21} /> : <MessageCircle size={22} strokeWidth={1.9} />}
        {!open && <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full border-2 border-background bg-cyan-300 text-[#102b4a]" data-testid="status-chat-online"><Check size={9} strokeWidth={3} /></span>}
        <span className={`pointer-events-none absolute ${isArabic ? "right-[calc(100%+10px)]" : "left-[calc(100%+10px)]"} whitespace-nowrap rounded-lg bg-[#102b4a] px-2.5 py-1.5 text-[10px] font-bold text-white opacity-0 shadow-md transition group-hover:opacity-100 group-focus-visible:opacity-100`}>
          {t("Need a hand?")}
        </span>
      </button>
    </div>
  );
}

export default ChatbotWidget;
