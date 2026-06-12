"use client";

import { useChat } from "@ai-sdk/react";
import { useEffect, useRef, useState } from "react";
import type { StoicUIMessage } from "@/lib/chat-types";

const EXAMPLE_PROMPTS = [
  "I'm anxious about losing my job. How do I think about this?",
  "Why do I get angry at things outside my control?",
  "What did Marcus Aurelius say about death?",
];

export default function Page() {
  const { messages, sendMessage, status, error, clearError } =
    useChat<StoicUIMessage>();
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const isBusy = status === "submitted" || status === "streaming";

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || isBusy) return;
    sendMessage({ text: trimmed });
    setInput("");
  }

  return (
    <div className="flex h-dvh w-full flex-col bg-stone-50">
      <header className="border-b border-stone-200 bg-white px-4 py-3">
        <div className="mx-auto max-w-2xl">
          <h1 className="font-serif text-xl font-semibold text-stone-900">
            Stoic Mentor
          </h1>
          <p className="text-xs text-stone-500">
            Reflective conversation grounded in Marcus Aurelius, Epictetus, Seneca.
          </p>
        </div>
      </header>

      <main
        ref={scrollRef}
        className="flex-1 overflow-y-auto"
        aria-live="polite"
      >
        <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6">
          {messages.length === 0 ? (
            <EmptyState onPick={submit} />
          ) : (
            messages.map((m) => <MessageBubble key={m.id} message={m} />)
          )}
          {isBusy && messages.at(-1)?.role === "user" ? (
            <div className="text-sm italic text-stone-500">Thinking…</div>
          ) : null}
        </div>
      </main>

      {error ? (
        <div className="mx-auto w-full max-w-2xl px-4 pb-2">
          <div className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            <span>{error.message || "Something went wrong."}</span>
            <button
              onClick={clearError}
              className="text-xs underline underline-offset-2"
            >
              dismiss
            </button>
          </div>
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
        className="border-t border-stone-200 bg-white px-4 py-3"
      >
        <div className="mx-auto flex max-w-2xl items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(input);
              }
            }}
            rows={1}
            placeholder="Speak your mind…"
            disabled={isBusy}
            className="max-h-40 min-h-[40px] flex-1 resize-none rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-400 focus:outline-none focus:ring-1 focus:ring-stone-400 disabled:bg-stone-100"
          />
          <button
            type="submit"
            disabled={isBusy || !input.trim()}
            className="h-10 shrink-0 rounded-lg bg-stone-900 px-4 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-40"
          >
            Send
          </button>
        </div>
      </form>
    </div>
  );
}

function EmptyState({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="flex flex-col items-center gap-6 pt-12 text-center">
      <div className="space-y-2">
        <p className="font-serif text-2xl text-stone-900">
          &ldquo;You have power over your mind — not outside events. Realize this,
          and you will find strength.&rdquo;
        </p>
        <p className="text-sm text-stone-500">— Marcus Aurelius</p>
      </div>
      <div className="w-full space-y-2">
        <p className="text-xs uppercase tracking-wide text-stone-400">
          Or start with one of these
        </p>
        {EXAMPLE_PROMPTS.map((p) => (
          <button
            key={p}
            onClick={() => onPick(p)}
            className="block w-full rounded-md border border-stone-200 bg-white px-4 py-2 text-left text-sm text-stone-700 transition hover:border-stone-400 hover:bg-stone-50"
          >
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}

function MessageBubble({ message }: { message: StoicUIMessage }) {
  const isUser = message.role === "user";
  const text = (message.parts ?? [])
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("");
  const sources = message.metadata?.sources ?? [];

  return (
    <div className={isUser ? "flex justify-end" : "flex justify-start"}>
      <div className="max-w-[85%] space-y-2">
        <div
          className={
            isUser
              ? "rounded-2xl rounded-br-sm bg-stone-900 px-4 py-2 text-sm text-stone-50"
              : "rounded-2xl rounded-bl-sm bg-white px-4 py-3 text-sm text-stone-800 border border-stone-200 whitespace-pre-wrap leading-relaxed"
          }
        >
          {text || (isUser ? "" : "…")}
        </div>
        {!isUser && sources.length > 0 ? (
          <Citations sources={sources} />
        ) : null}
      </div>
    </div>
  );
}

function Citations({
  sources,
}: {
  sources: NonNullable<StoicUIMessage["metadata"]>["sources"];
}) {
  const [open, setOpen] = useState(false);
  if (!sources || sources.length === 0) return null;
  return (
    <details
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      className="text-xs"
    >
      <summary className="cursor-pointer list-none text-stone-400 hover:text-stone-600">
        {open ? "Hide" : "Show"} {sources.length} retrieved passage
        {sources.length === 1 ? "" : "s"}
      </summary>
      <ol className="mt-2 space-y-2 pl-1">
        {sources.map((s, i) => (
          <li key={s.id} className="border-l-2 border-stone-200 pl-3">
            <div className="text-[11px] uppercase tracking-wide text-stone-400">
              [{i + 1}] {s.source} · sim {(s.similarity * 100).toFixed(0)}%
            </div>
            <div className="mt-0.5 text-stone-600 line-clamp-3">{s.content}</div>
          </li>
        ))}
      </ol>
    </details>
  );
}
