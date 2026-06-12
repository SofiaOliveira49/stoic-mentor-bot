import { streamText, convertToModelMessages, type UIMessage } from "ai";
import { z } from "zod";
import { chatModel } from "@/lib/gemini";
import { retrieveContext, formatContext, type RetrievedChunk } from "@/lib/rag";
import { buildSystemPrompt } from "@/lib/persona";
import { checkRateLimit } from "@/lib/rate-limit";
import type { StoicUIMessage } from "@/lib/chat-types";

export const runtime = "nodejs";
export const maxDuration = 30; // seconds; default on Vercel Hobby is 10

const RequestSchema = z.object({
  messages: z.array(z.any()).min(1).max(50),
});

function getClientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

function extractText(message: UIMessage): string {
  return (message.parts ?? [])
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ")
    .trim();
}

export async function POST(req: Request) {
  // Rate limiting (per-IP, in-memory; see lib/rate-limit.ts for limitations).
  const ip = getClientIp(req);
  const limit = checkRateLimit(ip);
  if (!limit.ok) {
    return Response.json(
      { error: "Please wait a moment before sending another message." },
      { status: 429, headers: { "retry-after": "2" } },
    );
  }

  // Parse + validate body.
  let parsed;
  try {
    parsed = RequestSchema.parse(await req.json());
  } catch {
    return Response.json({ error: "Bad request body" }, { status: 400 });
  }
  const messages = parsed.messages as StoicUIMessage[];

  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  if (!lastUser) {
    return Response.json({ error: "No user message found" }, { status: 400 });
  }
  const userText = extractText(lastUser);
  if (!userText) {
    return Response.json({ error: "Empty user message" }, { status: 400 });
  }

  // Retrieve relevant Stoic passages for this question. Soft-fail: if the
  // vector store is unreachable, we still respond — just without citations.
  let chunks: RetrievedChunk[] = [];
  try {
    chunks = await retrieveContext(userText, 5);
  } catch (err) {
    console.error("[chat] RAG retrieval failed:", err);
  }

  const system = buildSystemPrompt(formatContext(chunks));

  const modelMessages = await convertToModelMessages(messages);

  const result = streamText({
    model: chatModel,
    system,
    messages: modelMessages,
    onError({ error }) {
      console.error("[chat] streamText error:", error);
    },
  });

  return result.toUIMessageStreamResponse<StoicUIMessage>({
    // Attach retrieved sources as metadata on the assistant message so the UI
    // can render citation chips. Sent once, on the message-start event.
    messageMetadata: ({ part }) =>
      part.type === "start" ? { sources: chunks } : undefined,
    onError: (err) => {
      console.error("[chat] stream onError:", err);
      return "Something went wrong. Please try again.";
    },
  });
}
