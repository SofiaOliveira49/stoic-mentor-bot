import { embed, embedMany } from "ai";
import { embeddingModel, EMBEDDING_DIM } from "./gemini";

// Gemini supports asymmetric embeddings: documents and queries get embedded
// into compatible-but-not-identical spaces, which improves retrieval quality.
// We use RETRIEVAL_DOCUMENT at ingest and RETRIEVAL_QUERY at query time.

// Embed a single user query. Called by /api/chat on every request.
export async function embedQuery(text: string): Promise<number[]> {
  const { embedding } = await embed({
    model: embeddingModel,
    value: text,
    providerOptions: {
      google: {
        taskType: "RETRIEVAL_QUERY",
        outputDimensionality: EMBEDDING_DIM,
      },
    },
  });
  return embedding;
}

// Embed many document chunks in one call. Used only at ingest time.
export async function embedBatch(texts: string[]): Promise<number[][]> {
  const { embeddings } = await embedMany({
    model: embeddingModel,
    values: texts,
    providerOptions: {
      google: {
        taskType: "RETRIEVAL_DOCUMENT",
        outputDimensionality: EMBEDDING_DIM,
      },
    },
  });
  return embeddings;
}
