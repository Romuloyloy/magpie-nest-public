CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS library (
 id text PRIMARY KEY, service text NOT NULL, encoder text NOT NULL,
 payload jsonb NOT NULL, embedding vector(512) NOT NULL
);
CREATE TABLE IF NOT EXISTS incidents (
 id text PRIMARY KEY, payload jsonb NOT NULL, sequence bigint GENERATED ALWAYS AS IDENTITY
);
CREATE TABLE IF NOT EXISTS reports (
 id text PRIMARY KEY, incident text REFERENCES incidents(id), payload jsonb NOT NULL,
 reviewed boolean NOT NULL DEFAULT false, sequence bigint GENERATED ALWAYS AS IDENTITY
);
CREATE INDEX IF NOT EXISTS by_incident ON reports(incident,sequence DESC);
CREATE TABLE IF NOT EXISTS evaluation (
 model text, rag boolean, split text, results jsonb NOT NULL, PRIMARY KEY(model,rag,split)
);
