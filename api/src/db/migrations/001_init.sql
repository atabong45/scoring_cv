-- Schéma initial du scoring CV / offre.
-- Principes : le texte intégral de l'offre est immuable ; les versions structurées s'ajoutent
-- sans jamais être réécrites ; chaque champ garde sa provenance ; tout est cloisonné par client.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------- Offres ----------

CREATE TABLE job_offer (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id          text NOT NULL CHECK (length(client_id) BETWEEN 1 AND 100),
  external_ref       text CHECK (external_ref IS NULL OR length(external_ref) <= 200),
  current_version_id uuid,
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archivee')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX job_offer_external_ref_uq ON job_offer (client_id, external_ref) WHERE external_ref IS NOT NULL;
CREATE INDEX job_offer_client_idx ON job_offer (client_id, created_at DESC);

-- Texte complet de l'offre, tel que reçu : la source de vérité, jamais modifiée.
CREATE TABLE job_offer_source (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id    uuid NOT NULL REFERENCES job_offer (id) ON DELETE CASCADE,
  client_id   text NOT NULL,
  full_text   text NOT NULL CHECK (length(full_text) BETWEEN 1 AND 200000),
  sha256      char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  language    text CHECK (language IN ('fr', 'en', 'und')),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, sha256)
);
CREATE INDEX job_offer_source_trgm ON job_offer_source USING gin (full_text gin_trgm_ops);

CREATE FUNCTION forbid_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'la table % est en ajout seul : modification interdite', TG_TABLE_NAME;
END $$;
CREATE TRIGGER job_offer_source_immutable BEFORE UPDATE ON job_offer_source FOR EACH ROW EXECUTE FUNCTION forbid_update();

-- Versions structurées de l'offre (ajout seul ; seul le statut peut évoluer).
CREATE TABLE job_offer_version (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id          uuid NOT NULL REFERENCES job_offer (id) ON DELETE CASCADE,
  source_id         uuid NOT NULL REFERENCES job_offer_source (id) ON DELETE CASCADE,
  version_no        integer NOT NULL CHECK (version_no >= 1),
  status            text NOT NULL CHECK (status IN ('proposee', 'revue', 'validee', 'a_revoir')),
  created_by        text NOT NULL CHECK (created_by IN ('extracteur', 'api', 'humain')),
  schema_version    text NOT NULL,
  extractor_version text NOT NULL,
  structured        jsonb NOT NULL CHECK (jsonb_typeof(structured) = 'object'),
  issues            jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(issues) = 'array'),
  -- Colonnes typées, copiées du JSON pour filtrer et contrôler en base.
  title             text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  seniority         text CHECK (seniority IN ('stage', 'junior', 'confirme', 'senior', 'lead', 'direction')),
  min_years         numeric(4, 1) CHECK (min_years BETWEEN 0 AND 50),
  max_years         numeric(4, 1) CHECK (max_years BETWEEN 0 AND 50),
  eqf_level         smallint CHECK (eqf_level BETWEEN 1 AND 8),
  city              text,
  country           char(2) CHECK (country ~ '^[A-Z]{2}$'),
  work_mode         text CHECK (work_mode IN ('sur_site', 'hybride', 'teletravail')),
  contract_type     text CHECK (contract_type IN ('CDI', 'CDD', 'stage', 'alternance', 'freelance', 'interim')),
  salary_min        numeric(14, 2) CHECK (salary_min >= 0),
  salary_max        numeric(14, 2),
  salary_currency   char(3) CHECK (salary_currency ~ '^[A-Z]{3}$'),
  closes_on         date,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (offer_id, version_no),
  CHECK (max_years IS NULL OR min_years IS NULL OR max_years >= min_years),
  CHECK (salary_max IS NULL OR salary_min IS NULL OR salary_max >= salary_min)
);
CREATE INDEX job_offer_version_offer_idx ON job_offer_version (offer_id, version_no DESC);

CREATE FUNCTION version_only_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') THEN
    RAISE EXCEPTION 'une version d''offre ne se modifie pas : créer une nouvelle version';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER job_offer_version_append_only BEFORE UPDATE ON job_offer_version FOR EACH ROW EXECUTE FUNCTION version_only_status();

ALTER TABLE job_offer ADD CONSTRAINT job_offer_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES job_offer_version (id) DEFERRABLE INITIALLY DEFERRED;

-- Exigences d'une version, une ligne par exigence, avec provenance.
CREATE TABLE offer_requirement (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id    uuid NOT NULL REFERENCES job_offer_version (id) ON DELETE CASCADE,
  key           text NOT NULL CHECK (length(key) BETWEEN 1 AND 120),
  type          text NOT NULL CHECK (type IN ('competence', 'experience', 'formation', 'langue', 'localisation', 'autre')),
  label         text NOT NULL CHECK (length(label) BETWEEN 1 AND 500),
  concept_id    text,
  alternatives  text[],
  importance    text NOT NULL CHECK (importance IN ('obligatoire', 'souhaitee')),
  eliminatory   boolean NOT NULL DEFAULT false,
  weight        numeric(6, 2) NOT NULL CHECK (weight > 0 AND weight <= 100),
  min_years     numeric(4, 1) CHECK (min_years BETWEEN 0 AND 50),
  cefr          text CHECK (cefr IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  language_code text CHECK (language_code ~ '^[a-z]{2}$'),
  eqf_level     smallint CHECK (eqf_level BETWEEN 1 AND 8),
  field         text,
  provenance    jsonb NOT NULL CHECK (jsonb_typeof(provenance) = 'object' AND provenance ? 'method' AND provenance ? 'confidence'),
  UNIQUE (version_id, key),
  CHECK (type <> 'competence' OR concept_id IS NOT NULL OR provenance->>'method' IN ('humain', 'fourni')),
  CHECK (type <> 'langue' OR (language_code IS NOT NULL AND cefr IS NOT NULL)),
  CHECK (type <> 'formation' OR eqf_level IS NOT NULL)
);
CREATE INDEX offer_requirement_concept_idx ON offer_requirement (concept_id);

-- Corrections humaines : rejouées après une nouvelle extraction.
CREATE TABLE offer_correction (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id        uuid NOT NULL REFERENCES job_offer (id) ON DELETE CASCADE,
  base_version_id uuid NOT NULL REFERENCES job_offer_version (id) ON DELETE CASCADE,
  new_version_id  uuid NOT NULL REFERENCES job_offer_version (id) ON DELETE CASCADE,
  author          text NOT NULL,
  patch           jsonb NOT NULL CHECK (jsonb_typeof(patch) = 'object'),
  reason          text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER offer_correction_immutable BEFORE UPDATE ON offer_correction FOR EACH ROW EXECUTE FUNCTION forbid_update();

-- ---------- Candidats et CV ----------

CREATE TABLE candidate (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    text NOT NULL,
  external_ref text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX candidate_external_ref_uq ON candidate (client_id, external_ref) WHERE external_ref IS NOT NULL;

CREATE TABLE document (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    text NOT NULL,
  candidate_id uuid NOT NULL REFERENCES candidate (id) ON DELETE CASCADE,
  filename     text,
  mime         text NOT NULL,
  format       text NOT NULL CHECK (format IN ('pdf', 'text')),
  size_bytes   integer NOT NULL CHECK (size_bytes > 0),
  sha256       char(64) NOT NULL,
  storage_path text NOT NULL,
  status       text NOT NULL DEFAULT 'recu' CHECK (status IN ('recu', 'en_cours', 'analyse', 'illisible', 'erreur')),
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX document_status_idx ON document (status) WHERE status IN ('recu', 'en_cours');
CREATE INDEX document_client_idx ON document (client_id, created_at DESC);

CREATE TABLE cv_extraction (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id       uuid NOT NULL REFERENCES document (id) ON DELETE CASCADE,
  extractor_version text NOT NULL,
  reader_version    text NOT NULL,
  profile           jsonb NOT NULL,
  masked_text       text NOT NULL,
  quality           jsonb NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cv_extraction_document_idx ON cv_extraction (document_id, created_at DESC);

-- ---------- Rapprochements ----------

CREATE TABLE match_run (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        text NOT NULL,
  offer_version_id uuid NOT NULL REFERENCES job_offer_version (id) ON DELETE CASCADE,
  status           text NOT NULL DEFAULT 'en_attente' CHECK (status IN ('en_attente', 'en_cours', 'termine', 'erreur')),
  document_ids     uuid[] NOT NULL,
  total            integer NOT NULL CHECK (total >= 0),
  done             integer NOT NULL DEFAULT 0 CHECK (done >= 0),
  created_at       timestamptz NOT NULL DEFAULT now(),
  finished_at      timestamptz
);

CREATE TABLE match (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        text NOT NULL,
  run_id           uuid REFERENCES match_run (id) ON DELETE CASCADE,
  offer_version_id uuid NOT NULL REFERENCES job_offer_version (id) ON DELETE CASCADE,
  document_id      uuid NOT NULL REFERENCES document (id) ON DELETE CASCADE,
  cv_extraction_id uuid REFERENCES cv_extraction (id) ON DELETE CASCADE,
  status           text NOT NULL CHECK (status IN ('ok', 'non_eligible', 'illisible', 'erreur')),
  score            numeric(4, 1) CHECK (score BETWEEN 0 AND 100),
  confidence       numeric(3, 2) CHECK (confidence BETWEEN 0 AND 1),
  config_version   text NOT NULL,
  result           jsonb NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX match_run_idx ON match (run_id, score DESC NULLS LAST);
CREATE INDEX match_document_idx ON match (document_id);

CREATE TABLE match_feedback (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id   uuid NOT NULL REFERENCES match (id) ON DELETE CASCADE,
  client_id  text NOT NULL,
  decision   text NOT NULL CHECK (decision IN ('retenu', 'ecarte', 'entretien', 'embauche', 'autre')),
  rating     smallint CHECK (rating BETWEEN 1 AND 5),
  comment    text CHECK (comment IS NULL OR length(comment) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
