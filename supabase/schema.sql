-- =============================================================================
-- stoic-mentor-bot — Supabase schema
-- =============================================================================
-- Run this file ONCE in your Supabase project's SQL Editor.
-- It sets up the vector store, the documents table, and the similarity-search
-- RPC that the /api/chat route calls during retrieval.
-- =============================================================================

-- 1. Enable the pgvector extension.
--    This adds the `vector` column type and similarity operators (<=>, <->, etc.).
create extension if not exists vector;

-- 2. Documents table — one row per text chunk.
--    `embedding` holds the 768-d vector from Gemini's text-embedding-004 model.
--    If you swap to a different embedding model later (e.g. Voyage AI for Claude),
--    the dimension must match the new model and you'll need to re-embed all rows.
create table if not exists documents (
  id           bigserial primary key,
  content      text        not null,
  source       text        not null,  -- e.g. "Meditations - Book IV"
  chunk_index  int         not null,  -- ordering within source for context
  embedding    vector(768),
  created_at   timestamptz default now()
);

-- 3. HNSW index for fast approximate-nearest-neighbor search.
--    `vector_cosine_ops` matches the cosine-distance operator used in match_documents.
--    HNSW beats IVFFlat on recall and is fine for corpora up to ~1M rows.
create index if not exists documents_embedding_idx
  on documents using hnsw (embedding vector_cosine_ops);

-- 4. RPC function the server calls to retrieve top-K most similar chunks.
--    Returns similarity in [0, 1] where 1 = identical (cosine sim, not distance).
create or replace function match_documents (
  query_embedding vector(768),
  match_count     int default 5
)
returns table (
  id         bigint,
  content    text,
  source     text,
  similarity float
)
language sql stable
as $$
  select
    documents.id,
    documents.content,
    documents.source,
    1 - (documents.embedding <=> query_embedding) as similarity
  from documents
  order by documents.embedding <=> query_embedding
  limit match_count;
$$;

-- 5. Row-Level Security.
--    The documents are public-domain Stoic texts, so we allow public SELECT.
--    No INSERT/UPDATE/DELETE policy is defined — only the service-role key
--    (used server-side during ingest) can write. This is defense-in-depth:
--    even if the anon key leaks, no one can poison the corpus.
alter table documents enable row level security;

drop policy if exists "documents are publicly readable" on documents;
create policy "documents are publicly readable"
  on documents for select
  to anon, authenticated
  using (true);
