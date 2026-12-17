-- Retrouver vite une analyse déjà faite pour le même fichier (même client).
CREATE INDEX IF NOT EXISTS document_client_sha_idx ON document (client_id, sha256);
