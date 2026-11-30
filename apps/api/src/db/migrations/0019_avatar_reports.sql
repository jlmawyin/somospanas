-- Somos Panas NAP-S10: reportes y diagnósticos de la conversación de la avatar.
-- Aditiva; depende de 0001–0018 y no las modifica. No guarda IP ni user agent completo.
-- El payload es el cuerpo ya validado; la retención la aplica la ruta al insertar.

CREATE TABLE avatar_reports (
  id          bigserial PRIMARY KEY,
  ref         text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  kind        text NOT NULL,
  visitor     text NULL,
  page        text NOT NULL,
  lang        text NOT NULL,
  agent       text NULL,
  payload     jsonb NOT NULL,
  CONSTRAINT avatar_reports_ref_format
    CHECK (ref ~ '^[A-Z0-9]{6}$'),
  CONSTRAINT avatar_reports_kind
    CHECK (kind IN ('diagnostic', 'report')),
  CONSTRAINT avatar_reports_visitor
    CHECK (visitor IS NULL OR visitor IN ('public', 'creator', 'guest')),
  CONSTRAINT avatar_reports_lang
    CHECK (lang IN ('es', 'en')),
  CONSTRAINT avatar_reports_page
    CHECK (page LIKE '/%' AND char_length(page) <= 100),
  CONSTRAINT avatar_reports_agent
    CHECK (agent IS NULL OR char_length(agent) <= 40),
  CONSTRAINT avatar_reports_payload_object
    CHECK (jsonb_typeof(payload) = 'object')
);

CREATE INDEX avatar_reports_created_at_idx ON avatar_reports (created_at);
