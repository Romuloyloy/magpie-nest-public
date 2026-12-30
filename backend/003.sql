CREATE TABLE IF NOT EXISTS imported_categories (
 id text PRIMARY KEY, normalized_name text UNIQUE NOT NULL, document jsonb NOT NULL,
 sequence bigint GENERATED ALWAYS AS IDENTITY
);
