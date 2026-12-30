CREATE TABLE IF NOT EXISTS registered_models (
 id text PRIMARY KEY,
 tag text NOT NULL UNIQUE,
 digest text NOT NULL UNIQUE,
 policy text NOT NULL,
 sequence bigint GENERATED ALWAYS AS IDENTITY
);
