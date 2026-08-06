-- pgvector must exist before a vector column can be created. `prisma migrate
-- diff` does not emit this, so it is hand-written: without it the whole
-- migration fails on a fresh database.
CREATE EXTENSION IF NOT EXISTS vector;

-- AlterTable
ALTER TABLE "Candidate" ADD COLUMN     "embeddedAt" TIMESTAMP(3),
ADD COLUMN     "embedding" vector(768),
ADD COLUMN     "embeddingModel" TEXT;

-- Approximate-nearest-neighbour index for cosine distance (the `<=>` operator).
-- Not a performance necessity at a few hundred rows; created now because the
-- index needs to exist before the table is large, and building it is free today.
CREATE INDEX "Candidate_embedding_hnsw_idx"
    ON "Candidate" USING hnsw ("embedding" vector_cosine_ops);
