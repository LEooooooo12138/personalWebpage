"use client";

import "@/app/lab.css";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { type Language, messages } from "@/lib/i18n";
import { postInteraction } from "@/lib/post-interaction";
import type { GuestNote } from "@/types/portfolio";

type AgentReply = { answer: string; source: string };

export function LabPage({ serverLang: lang }: { serverLang: Language }) {
  const m = messages[lang];

  const [agentQuestion, setAgentQuestion] = useState("");
  const [agentReply, setAgentReply] = useState<AgentReply | null>(null);

  const askAgent = async () => {
    const question = agentQuestion.trim();
    if (!question) return;
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, lang }),
    });
    if (!response.ok) return;
    setAgentReply((await response.json()) as AgentReply);
  };

  return (
    <section className="lab-page" id="connect">
      <div className="lab-header reveal" data-reveal>
        <h2>Let&apos;s <span className="it">talk</span></h2>
      </div>

      <div className="lab-grid reveal-stagger" data-reveal>
        <div className="lab-col">
          <h3>{m.lab.chatTitle}</h3>
          <p className="lab-hint">{m.lab.chatHint}</p>
          <div className="lab-input-group">
            <input className="lab-input" value={agentQuestion} onChange={(e) => setAgentQuestion(e.target.value)} placeholder={m.lab.chatInput} />
            <button className="lab-btn" onClick={askAgent}>{m.lab.ask}</button>
          </div>
          {agentReply && (
            <div style={{ marginTop: "1rem" }}>
              <p>{agentReply.answer}</p>
              <p className="lab-hint" style={{ marginTop: "0.3rem" }}>{agentReply.source}</p>
            </div>
          )}
        </div>

        <Guestbook lang={lang} />
      </div>
    </section>
  );
}

type GuestbookPage = { items: GuestNote[]; nextCursor: string | null };
type Submission = { author: string; message: string; requestId: string };

const guestbookText = {
  en: {
    hint: "I read every message.",
    loadError: "Could not load messages.",
    sendError: "Your message could not be confirmed. You can retry.",
    refresh: "Refresh",
    more: "Load more",
    loading: "Loading…",
    sending: "Sending…",
    retry: "Retry",
  },
  zh: {
    hint: "每一条留言我都会看。",
    loadError: "留言加载失败。",
    sendError: "暂时无法确认留言是否送达，请重试。",
    refresh: "刷新",
    more: "加载更多",
    loading: "加载中…",
    sending: "发送中…",
    retry: "重试",
  },
};

function Guestbook({ lang }: { lang: Language }) {
  const labels = messages[lang].lab;
  const text = guestbookText[lang];
  const [page, setPage] = useState<GuestbookPage>({ items: [], nextCursor: null });
  const [request, setRequest] = useState<{ cursor: string | null }>({ cursor: null });
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [posted, setPosted] = useState<GuestNote[]>([]);
  const [author, setAuthor] = useState("");
  const [message, setMessage] = useState("");
  const [sendState, setSendState] = useState<"idle" | "sending" | "error">("idle");
  const draft = useRef<Submission | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      setLoadState("error");
    }, 10_000);
    const params = new URLSearchParams({ limit: "20" });
    if (request.cursor) params.set("cursor", request.cursor);
    async function load() {
      try {
        const response = await fetch(`/api/guestbook?${params}`, {
          signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error("Guestbook unavailable");
        const result: GuestbookPage = await response.json();
        if (!Array.isArray(result.items)) throw new Error("Invalid guestbook");
        if (controller.signal.aborted) return;
        setPage((previous) => request.cursor
          ? { items: [...previous.items, ...result.items], nextCursor: result.nextCursor }
          : result);
        const received = new Set(result.items.map((note) => note.id));
        setPosted((pending) => pending.filter((note) => !received.has(note.id)));
        setLoadState("ready");
      } catch {
        if (!controller.signal.aborted) setLoadState("error");
      } finally {
        clearTimeout(timer);
      }
    }
    void load();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  function requestPage(cursor: string | null) {
    setLoadState("loading");
    setRequest({ cursor });
  }

  async function submitNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!message.trim() || sendState === "sending") return;
    setSendState("sending");
    try {
      // A failed submission may already have committed. Reuse its ID for an unchanged draft.
      if (draft.current?.author !== author || draft.current.message !== message) {
        draft.current = { author, message, requestId: crypto.randomUUID() };
      }
      const note = await postInteraction<GuestNote>("/api/guestbook", draft.current);
      if (!note.id) throw new Error("Invalid message");
      setPosted((previous) => [note, ...previous]);
      draft.current = null;
      setMessage("");
      setSendState("idle");
    } catch {
      setSendState("error");
    }
  }

  // A slower page response must neither erase a new submission nor show it twice.
  const notes = new Map([...posted, ...page.items].map((note) => [note.id, note]));
  const sending = sendState === "sending";
  const loading = loadState === "loading";

  return (
    <div className="lab-col">
      <div className="guestbook-header">
        <h3>{labels.wallTitle}</h3>
        <button type="button" className="guestbook-action" onClick={() => requestPage(null)} disabled={loading}>
          {text.refresh}
        </button>
      </div>
      <p className="lab-hint">{text.hint}</p>
      <form onSubmit={submitNote} onChange={() => setSendState("idle")}>
        <div className="lab-input-group">
          <input className="lab-input" value={author} onChange={(e) => setAuthor(e.target.value)}
            placeholder={labels.name} aria-label={labels.name} maxLength={24} disabled={sending} />
        </div>
        <div className="lab-input-group">
          <input className="lab-input" value={message} onChange={(e) => setMessage(e.target.value)}
            placeholder={labels.message} aria-label={labels.message} maxLength={160} disabled={sending} />
          <button className="lab-btn" type="submit" disabled={sending || !message.trim()}>
            {sending ? text.sending : sendState === "error" ? text.retry : labels.send}
          </button>
        </div>
      </form>
      {sendState === "error" && <p className="lab-error" role="alert">{text.sendError}</p>}
      <div className="guestbook-notes" aria-busy={loading}>
        {[...notes.values()].map((note) => (
          <div key={note.id} className="guest-note">
            <div className="author">{note.author}</div>
            <div className="msg">{note.message}</div>
            <time className="time" dateTime={note.createdAt}>{new Date(note.createdAt).toLocaleString()}</time>
          </div>
        ))}
      </div>
      {loading && <p className="lab-hint" role="status">{text.loading}</p>}
      {loadState === "error" && (
        <p className="lab-error" role="alert">
          {text.loadError}{" "}
          <button className="guestbook-action" type="button" onClick={() => requestPage(request.cursor)}>
            {text.retry}
          </button>
        </p>
      )}
      {loadState === "ready" && page.nextCursor && (
        <button type="button" className="guestbook-action guestbook-more" onClick={() => requestPage(page.nextCursor)}>
          {text.more}
        </button>
      )}
    </div>
  );
}
