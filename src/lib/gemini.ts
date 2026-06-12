import { createGoogleGenerativeAI } from "@ai-sdk/google";

// Trim the env value before passing — leading/trailing whitespace in .env
// files is a common gotcha that produces "API key not valid" errors.
const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();

if (!apiKey) {
  throw new Error(
    "Missing GOOGLE_GENERATIVE_AI_API_KEY. Get a free key at https://aistudio.google.com/apikey and add it to .env.local.",
  );
}

const google = createGoogleGenerativeAI({ apiKey });

// Chat model used to generate responses.
// `gemini-flash-latest` is a stable alias to the current flagship Flash model,
// free-tier (15 req/min, 1500 req/day), and fast enough for a chat UI.
//
// To swap to Claude: `npm i @ai-sdk/anthropic`, replace this file with
//   import { createAnthropic } from "@ai-sdk/anthropic";
//   const anthropic = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
//   export const chatModel = anthropic("claude-sonnet-4-5");
// The /api/chat route doesn't need any other changes.
export const chatModel = google("gemini-flash-latest");

// Embedding model used to vectorize both documents (at ingest) and queries
// (at retrieval). `gemini-embedding-001` is the only current free-tier option
// (text-embedding-004 was retired from v1beta). Its native output is 3072-d,
// so we ask for 768-d via outputDimensionality in lib/embeddings.ts to match
// the `vector(768)` column in supabase/schema.sql.
//
// Free-tier limits (as of 2026): 100 RPM, 30K input tokens/min, 1000 RPD.
// scripts/ingest.ts is paced to respect these.
//
// IMPORTANT: If you swap to a different embedding model, the dimension MUST
// match the schema. Re-embedding the whole corpus is required for any change.
export const embeddingModel = google.embedding("gemini-embedding-001");

// Output dimension. Must equal the vector(N) in schema.sql.
export const EMBEDDING_DIM = 768;
