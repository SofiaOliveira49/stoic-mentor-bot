// =============================================================================
// scripts/ingest.ts
// =============================================================================
// One-off corpus ingestion. Run with `npm run ingest`.
//
// What it does:
//   1. Downloads the three Stoic source texts from Project Gutenberg (or reads
//      them from the local corpus/ directory if previously cached).
//   2. Strips Gutenberg's header/footer boilerplate.
//   3. Chunks each text into ~400-token pieces using LlamaIndex's SentenceSplitter.
//   4. Embeds each chunk via Gemini text embeddings.
//   5. Truncates the documents table, then bulk-inserts the new rows into
//      Supabase pgvector.
//
// Idempotent: running again wipes and re-inserts cleanly.
//
// To use your OWN corpus instead:
//   - Drop .txt files into ./corpus/
//   - Replace the SOURCES array below with your filenames + display names
//   - Re-run `npm run ingest`
// =============================================================================

// MUST be the first import — loads .env.local before any module that reads
// process.env. See scripts/env-loader.ts for the why.
import "./env-loader";

import fs from "node:fs/promises";
import path from "node:path";
import { SentenceSplitter } from "llamaindex";
import { supabaseAdmin } from "../src/lib/supabase";
import { embedBatch } from "../src/lib/embeddings";

const CORPUS_DIR = path.join(process.cwd(), "corpus");
const CHUNK_SIZE_TOKENS = 400;
const CHUNK_OVERLAP_TOKENS = 50;

// Pacing for Gemini free tier (gemini-embedding-001 = 30K input tokens/min).
// We stride-sample each book down to MAX_CHUNKS_PER_BOOK so the full ingest
// fits inside the rate window. EMBED_BATCH * CHUNK_SIZE_TOKENS sets per-request
// load; SLEEP_BETWEEN_BATCHES_MS spaces requests so total tokens/min stays
// well under the 30K cap.
//
// Math: 15 chunks/batch * 400 tokens = 6K tokens/req; 12s between batches
// = 5 batches/min = 30K tokens/min target — we add 2s safety, hence 14s.
const MAX_CHUNKS_PER_BOOK = 50;
const EMBED_BATCH = 15;
const SLEEP_BETWEEN_BATCHES_MS = 14_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Stride-sample so we get coverage across the whole book, not just the start.
function strideSample<T>(arr: T[], target: number): T[] {
  if (arr.length <= target) return arr;
  const stride = arr.length / target;
  return Array.from({ length: target }, (_, i) => arr[Math.floor(i * stride)]);
}

type Source = {
  name: string;
  author: string;
  file: string;
  url: string;
};

const SOURCES: Source[] = [
  {
    name: "Meditations",
    author: "Marcus Aurelius",
    file: "meditations.txt",
    url: "https://www.gutenberg.org/cache/epub/2680/pg2680.txt",
  },
  {
    name: "The Enchiridion",
    author: "Epictetus",
    file: "enchiridion.txt",
    url: "https://www.gutenberg.org/cache/epub/45109/pg45109.txt",
  },
  {
    name: "Moral Letters to Lucilius",
    author: "Seneca",
    file: "letters.txt",
    url: "https://www.gutenberg.org/cache/epub/56075/pg56075.txt",
  },
];

async function loadSource(src: Source): Promise<string> {
  const filepath = path.join(CORPUS_DIR, src.file);
  try {
    const cached = await fs.readFile(filepath, "utf8");
    console.log(`  [cached] ${src.file}`);
    return cached;
  } catch {
    // Not cached yet — download from Gutenberg.
    console.log(`  [download] ${src.url}`);
    const res = await fetch(src.url, {
      headers: { "User-Agent": "stoic-mentor-bot ingest script" },
    });
    if (!res.ok) {
      throw new Error(
        `Failed to download ${src.url}: ${res.status} ${res.statusText}`,
      );
    }
    const text = await res.text();
    await fs.mkdir(CORPUS_DIR, { recursive: true });
    await fs.writeFile(filepath, text, "utf8");
    return text;
  }
}

// Project Gutenberg wraps text in start/end markers that aren't part of the
// actual work. Strip them so they don't end up in the corpus.
function stripGutenbergBoilerplate(text: string): string {
  const startMatch = text.match(
    /\*\*\*\s*START OF (?:THE |THIS )?PROJECT GUTENBERG EBOOK[^*]*\*\*\*/i,
  );
  const endMatch = text.match(
    /\*\*\*\s*END OF (?:THE |THIS )?PROJECT GUTENBERG EBOOK[^*]*\*\*\*/i,
  );
  const start = startMatch ? (startMatch.index ?? 0) + startMatch[0].length : 0;
  const end = endMatch ? (endMatch.index ?? text.length) : text.length;
  return text.slice(start, end).trim();
}

async function clearDocuments() {
  console.log("Clearing existing documents...");
  // Supabase requires a filter on delete for safety. id >= 0 matches all.
  const { error } = await supabaseAdmin
    .from("documents")
    .delete()
    .gte("id", 0);
  if (error) {
    console.error("[supabase] full error:", error);
    if ((error as { cause?: unknown }).cause) {
      console.error("[supabase] cause:", (error as { cause?: unknown }).cause);
    }
    throw new Error(`Failed to clear documents: ${error.message}`);
  }
}

async function ingestSource(src: Source, splitter: SentenceSplitter) {
  const raw = await loadSource(src);
  const clean = stripGutenbergBoilerplate(raw);
  const allChunks = splitter.splitText(clean);
  const chunks = strideSample(allChunks, MAX_CHUNKS_PER_BOOK);
  console.log(
    `  ${src.name} (${src.author}): ${allChunks.length} chunks total, sampling ${chunks.length}`,
  );

  const sourceLabel = `${src.name} — ${src.author}`;
  let inserted = 0;

  for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
    const batch = chunks.slice(i, i + EMBED_BATCH);
    const embeddings = await embedBatch(batch);

    const rows = batch.map((content, j) => ({
      content,
      source: sourceLabel,
      chunk_index: i + j,
      embedding: embeddings[j],
    }));

    const { error } = await supabaseAdmin.from("documents").insert(rows);
    if (error) throw new Error(`Insert failed: ${error.message}`);

    inserted += rows.length;
    process.stdout.write(`    inserted ${inserted}/${chunks.length}\r`);

    if (i + EMBED_BATCH < chunks.length) {
      await sleep(SLEEP_BETWEEN_BATCHES_MS);
    }
  }
  console.log(`    inserted ${inserted}/${chunks.length}    `);
}

async function main() {
  console.log("Stoic corpus ingestion starting.\n");

  // Diagnostic: confirm env vars loaded. We print lengths only (never values).
  const urlLen = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().length;
  const srLen = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim().length;
  const geminiLen = (process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? "").trim().length;
  console.log(
    `[env] SUPABASE_URL len=${urlLen}  SERVICE_ROLE len=${srLen}  GEMINI len=${geminiLen}`,
  );
  const trimmedUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  console.log(`[env] SUPABASE_URL host=${trimmedUrl.replace(/^https?:\/\//, "").split("/")[0]}`);

  const splitter = new SentenceSplitter({
    chunkSize: CHUNK_SIZE_TOKENS,
    chunkOverlap: CHUNK_OVERLAP_TOKENS,
  });

  await clearDocuments();

  for (const src of SOURCES) {
    await ingestSource(src, splitter);
  }

  console.log("\nDone. The Stoic mentor is ready.");
}

main().catch((err) => {
  console.error("\nIngestion failed:");
  console.error(err);
  process.exit(1);
});
