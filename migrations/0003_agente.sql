-- Etapa 6: agente de IA monta o mapa pelas ferramentas do Fog (MCP).
-- Tokens pessoais do agente: guardados só como hash SHA-256; o agente age como o usuário que criou o token.
CREATE TABLE tokens_agente (
  id          TEXT PRIMARY KEY,
  usuario_id  TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  nome        TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  criado_em   INTEGER NOT NULL,
  ultimo_uso  INTEGER,
  revogado    INTEGER NOT NULL DEFAULT 0 CHECK (revogado IN (0, 1))
);
CREATE INDEX tokens_agente_usuario ON tokens_agente (usuario_id);

-- Projeto de IA: um mapa que nasceu de uma imagem 2D e que o agente pode editar. O código curto é o que o
-- mestre passa ao agente.
CREATE TABLE projetos_ia (
  codigo       TEXT PRIMARY KEY,
  campanha_id  TEXT NOT NULL REFERENCES campanhas (id) ON DELETE CASCADE,
  mapa_id      TEXT NOT NULL UNIQUE REFERENCES mapas (id) ON DELETE CASCADE,
  criado_por   TEXT REFERENCES usuarios (id) ON DELETE SET NULL,
  criado_em    INTEGER NOT NULL
);
CREATE INDEX projetos_ia_campanha ON projetos_ia (campanha_id);
