# Stoic Mentor — Conversational AI MVP

A persona-driven conversational chatbot built as a reference implementation for clients evaluating modern RAG architectures. It answers user questions in the voice of a Stoic mentor, grounding its responses in passages retrieved from Marcus Aurelius's *Meditations*, Epictetus's *Enchiridion*, and Seneca's *Moral Letters to Lucilius*.

The persona, value set, and corpus are intentionally swappable in minutes — see [Repurposing](#repurposing-for-your-domain) below.

---

## What it does

- **Persona-bound chat** — replies as a Stoic mentor with explicit values (control / virtue / acceptance) and explicit refusal boundaries (no medical, legal, financial advice; no jailbreaks)
- **Retrieval-Augmented Generation** — every user message is embedded, used to fetch the top-5 most relevant passages from a pgvector store, and the passages are injected into the system prompt so the model can quote and cite them
- **Inline citations** — assistant replies carry retrieved-passage metadata that the UI renders as an expandable source list with similarity scores
- **Streaming responses** — token-by-token streaming via Vercel AI SDK
- **Mobile-responsive UI** — works on phone and desktop without breakage
- **No authentication** — anonymous chat as specified by MVP scope; defense-in-depth via per-IP rate limiting and Supabase Row-Level Security on the documents table

---

## Stack

| Layer | Choice | Why |
| ----- | ------ | --- |
| Framework | Next.js 16 (App Router) | Single deployable for frontend + API; no separate backend |
| LLM | Google Gemini Flash (`gemini-flash-latest`) | Free tier covers MVP; one-line swap to Claude (see below) |
| Embeddings | Gemini (`gemini-embedding-001`, 768-d) | Free tier; same provider as LLM = single key |
| AI orchestration | Vercel AI SDK v6 + `@ai-sdk/google` | Provider-agnostic, native streaming, useChat hook on client |
| RAG framework | LlamaIndex.TS `SentenceSplitter` | Token-aware chunking with overlap; brief specified LlamaIndex |
| Vector store + DB | Supabase Postgres + pgvector | "Unified platform, avoid custom backends" per brief |
| Styling | Tailwind v4 | Brief-compatible minimal styling |
| Hosting | Vercel (frontend + serverless API) | Brief-specified |

---

## Architecture

```
Browser (Next.js client, useChat)
      │  POST /api/chat  { messages: UIMessage[] }
      ▼
Next.js Route Handler (Node runtime, src/app/api/chat/route.ts)
  ├── per-IP rate limit (in-memory, 2s minimum gap)
  ├── extract last user message
  ├── embed query  ──────►  Gemini embedContent (RETRIEVAL_QUERY)
  ├── pgvector RPC  ─────►  Supabase: SELECT top-5 by cosine similarity
  ├── build system prompt with retrieved passages
  └── streamText  ───────►  Gemini Flash → SSE stream → client
                            (assistant message includes `sources` metadata)
```

### File layout

```
src/
├── app/
│   ├── api/chat/route.ts     POST handler: rate-limit → retrieve → stream
│   ├── page.tsx              Chat UI (Client Component, useChat hook)
│   └── layout.tsx            Root layout + metadata
└── lib/
    ├── persona.ts            System prompt — single source of truth for voice
    ├── rag.ts                retrieveContext() + formatContext()
    ├── embeddings.ts         embedQuery() + embedBatch() with task types
    ├── gemini.ts             LLM + embedding model configuration
    ├── supabase.ts           Server-only admin client (service-role)
    ├── rate-limit.ts         Per-IP request gate
    └── chat-types.ts         Shared StoicUIMessage type

scripts/
├── ingest.ts                 Corpus → chunks → embeddings → Supabase
└── env-loader.ts             .env.local loader (must be imported first)

supabase/
└── schema.sql                Run once in Supabase SQL Editor

corpus/                       Source texts (cached after first download)
```

---

## Local setup

### 1. Prerequisites
- Node 18.18+
- A free **Google AI Studio** key — https://aistudio.google.com/apikey
- A free **Supabase** project — https://supabase.com (Project URL, anon key, and service-role key, from Project Settings → API)

### 2. Install
```bash
git clone <repo>
cd stoic-mentor-bot
npm install
```

### 3. Database schema
Open [`supabase/schema.sql`](./supabase/schema.sql), copy it, paste into Supabase's SQL Editor, click **Run**. Verify the `documents` table exists in Table Editor.

### 4. Environment variables
```bash
cp .env.example .env.local
```
Open `.env.local` in your editor, paste in the four values, save. Tight against the `=` sign, no quotes, no trailing spaces.

### 5. Ingest the corpus
```bash
npm run ingest
```
This downloads three Project Gutenberg texts (~2 MB, cached to `corpus/`), chunks them, embeds in pgvector. Takes ~2-3 minutes on Gemini's free tier due to rate limits. Idempotent — re-running clears and re-inserts cleanly.

### 6. Run dev server
```bash
npm run dev
```
Open http://localhost:3000.

---

## Repurposing for your domain

The whole point of this codebase is that it's repurposable. Three things to change, ordered by likely need:

### A. Swap the persona / values / boundaries
Edit [`src/lib/persona.ts`](./src/lib/persona.ts). The file contains a single function, `buildSystemPrompt()`, which is the only place the bot's voice and rules live. Rewrite the markdown sections to fit your brand:
- Persona (voice, register, tone)
- Values (the principles the bot embodies)
- Response boundaries (what it refuses; how it redirects)

Save the file. Restart the dev server. The new persona is live. No other code changes required.

### B. Swap the corpus
Drop your own `.txt` or `.md` files into `corpus/`. Edit the `SOURCES` array at the top of [`scripts/ingest.ts`](./scripts/ingest.ts) — point each entry's `file` to your filename and set `url: ""` if you don't want to fetch from a remote URL. Then run `npm run ingest` again; the old corpus is cleared and the new corpus indexed.

### C. Swap the LLM (Gemini → Claude)
1. Get an Anthropic API key — https://console.anthropic.com
2. Add `ANTHROPIC_API_KEY=...` to `.env.local`
3. `npm i @ai-sdk/anthropic`
4. Edit [`src/lib/gemini.ts`](./src/lib/gemini.ts) and replace the chat model:
   ```ts
   import { createAnthropic } from "@ai-sdk/anthropic";
   const anthropic = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY?.trim() });
   export const chatModel = anthropic("claude-sonnet-4-5");
   ```
5. Keep the embedding model as Gemini (Anthropic doesn't offer embeddings) or swap to Voyage AI — note that Voyage uses different vector dimensions, so the `vector(768)` in `schema.sql` would need to match and the corpus would need re-embedding.

The `/api/chat` route doesn't change — it's provider-agnostic by design.

---

## Deployment (Vercel)

1. Push the repo to GitHub.
2. In Vercel, **New Project → Import** the repo. Framework auto-detected as Next.js.
3. Before clicking Deploy, expand **Environment Variables** and paste the same four values from `.env.local`:
   - `GOOGLE_GENERATIVE_AI_API_KEY`
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
4. Click **Deploy**. First build takes ~2 minutes.
5. Once deployed, visit the Vercel-assigned URL.

The chat route declares `maxDuration = 30` (seconds), which fits within Vercel Hobby plan's 60s ceiling.

---

## Security notes

- **`.env.local` is git-ignored.** Never commit it. Never paste keys into chat tools or screenshots.
- **`SUPABASE_SERVICE_ROLE_KEY` bypasses Row-Level Security.** It is only imported from server-side files (`src/lib/supabase.ts`) and never reaches the browser bundle. The `supabaseAdmin` client must not be imported from a Client Component.
- **Documents table has RLS enabled** with a public-read policy. Without write policies, only the service role (server) can insert/update — even if the anon key leaks, the corpus can't be poisoned.
- **Rate limiting is in-memory and per-instance.** On serverless this is per-function-instance, not global. Gemini's own 15 req/min limit on chat acts as a backstop. For production, replace `src/lib/rate-limit.ts` with Upstash Redis or Vercel KV.
- **If you expose a key**: rotate immediately. Supabase: Project Settings → API → roll JWT secret (regenerates both anon and service keys). Gemini: revoke + recreate at aistudio.google.com.

---

## Known limitations (MVP scope)

- **No auth, no chat history persistence.** Each browser session starts fresh.
- **In-memory rate limiter** — adequate for a demo, not a production-grade abuse defense.
- **Cold-start latency on Vercel free tier** — first request after idle can take 3-5 seconds. Subsequent requests are fast.
- **Corpus is stride-sampled** to ~50 chunks per book to fit Gemini free-tier embedding limits. Full corpus would need either a paid Gemini tier (still cheap) or a 10-15 minute slower ingest.

---

## License

- **This codebase**: MIT (or your preference — adjust before shipping).
- **The Stoic source texts** in `corpus/`: public domain (Project Gutenberg). See each file's Gutenberg header for translator attribution.
