import { supabaseAdmin } from "./supabase";
import { embedQuery } from "./embeddings";

export interface RetrievedChunk {
  id: number;
  content: string;
  source: string;
  similarity: number;
}

// Embed the user's question and pull the top-K most similar chunks from
// Supabase pgvector. Calls the match_documents RPC defined in schema.sql.
export async function retrieveContext(
  query: string,
  topK: number = 5,
): Promise<RetrievedChunk[]> {
  const queryEmbedding = await embedQuery(query);

  const { data, error } = await supabaseAdmin.rpc("match_documents", {
    query_embedding: queryEmbedding,
    match_count: topK,
  });

  if (error) throw new Error(`Vector search failed: ${error.message}`);
  return (data as RetrievedChunk[]) ?? [];
}

// Render retrieved chunks into a string suitable for stuffing into the system
// prompt. Each chunk gets a [1], [2], ... marker so the model can cite by index.
export function formatContext(chunks: RetrievedChunk[]): string {
  if (chunks.length === 0) return "(no relevant passages found)";
  return chunks
    .map((c, i) => `[${i + 1}] From ${c.source}:\n${c.content}`)
    .join("\n\n---\n\n");
}
