-- Etapa 4: notebooks de jogador (telas pareadas por código), portado do fog-of-war-cloud.
-- O token da tela só é guardado como hash SHA-256.

CREATE TABLE telas (
  id             TEXT PRIMARY KEY,
  campanha_id    TEXT NOT NULL REFERENCES campanhas (id) ON DELETE CASCADE,
  nome           TEXT NOT NULL,
  token_hash     TEXT NOT NULL UNIQUE,
  criado_por     TEXT REFERENCES usuarios (id) ON DELETE SET NULL,
  criado_em      INTEGER NOT NULL,
  ultimo_acesso  INTEGER,
  revogada       INTEGER NOT NULL DEFAULT 0 CHECK (revogada IN (0, 1))
);
CREATE INDEX telas_campanha ON telas (campanha_id);

-- Código de 6 dígitos mostrado no notebook enquanto espera o mestre (10 minutos).
CREATE TABLE pareamentos (
  codigo      TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL,
  criado_em   INTEGER NOT NULL,
  expira_em   INTEGER NOT NULL
);
CREATE INDEX pareamentos_expira ON pareamentos (expira_em);
