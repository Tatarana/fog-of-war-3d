-- Esquema inicial do fog-of-war-3d (parte 1e), derivado do fog-of-war-cloud.
-- Banco próprio: nenhum dado do cloud vem para cá.
-- Convenções: ids TEXT gerados pela aplicação; datas INTEGER em milissegundos desde a época (UTC);
-- tokens de sessão guardados somente como hash SHA-256 em hexadecimal.

-- ---------- identidade e acesso ----------

CREATE TABLE usuarios (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL,
  nome          TEXT NOT NULL,
  avatar_url    TEXT,
  ativo         INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em     INTEGER NOT NULL,
  ultimo_login  INTEGER
);

-- Usuário identificado por (provedor, sub), não pelo e-mail. 'dev' só existe no ambiente local.
CREATE TABLE identidades (
  usuario_id      TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  provedor        TEXT NOT NULL CHECK (provedor IN ('google', 'apple', 'dev')),
  sub             TEXT NOT NULL,
  email_provedor  TEXT,
  criado_em       INTEGER NOT NULL,
  PRIMARY KEY (provedor, sub)
);
CREATE INDEX identidades_usuario ON identidades (usuario_id);

CREATE TABLE sessoes (
  id_hash     TEXT PRIMARY KEY,
  usuario_id  TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  criada_em   INTEGER NOT NULL,
  expira_em   INTEGER NOT NULL,
  ultimo_uso  INTEGER NOT NULL,
  user_agent  TEXT,
  revogada    INTEGER NOT NULL DEFAULT 0 CHECK (revogada IN (0, 1))
);
CREATE INDEX sessoes_usuario ON sessoes (usuario_id);
CREATE INDEX sessoes_expira ON sessoes (expira_em);

-- ---------- campanha ----------

CREATE TABLE campanhas (
  id         TEXT PRIMARY KEY,
  nome       TEXT NOT NULL,
  criado_em  INTEGER NOT NULL
);

CREATE TABLE membros (
  campanha_id  TEXT NOT NULL REFERENCES campanhas (id) ON DELETE CASCADE,
  usuario_id   TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  papel        TEXT NOT NULL CHECK (papel IN ('dono', 'mestre', 'jogador')),
  criado_em    INTEGER NOT NULL,
  PRIMARY KEY (campanha_id, usuario_id)
);
CREATE INDEX membros_usuario ON membros (usuario_id);

-- estado_json = o mapa inteiro no formato de motor/tipos.ts (paredes, portas, miniaturas...).
-- versao: controle otimista (UPDATE ... WHERE versao = ?). imagem_key é nula em mapa criado do zero.
CREATE TABLE mapas (
  id             TEXT PRIMARY KEY,
  campanha_id    TEXT NOT NULL REFERENCES campanhas (id) ON DELETE CASCADE,
  nome           TEXT NOT NULL,
  ordem          INTEGER NOT NULL DEFAULT 0,
  largura        INTEGER NOT NULL CHECK (largura > 0),
  altura         INTEGER NOT NULL CHECK (altura > 0),
  versao         INTEGER NOT NULL DEFAULT 1,
  estado_json    TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(estado_json)),
  imagem_key     TEXT,
  nevoa_key      TEXT,
  memoria_key    TEXT,
  atualizado_em  INTEGER NOT NULL
);
CREATE INDEX mapas_campanha ON mapas (campanha_id, ordem);

CREATE TABLE snapshots (
  id           TEXT PRIMARY KEY,
  mapa_id      TEXT NOT NULL REFERENCES mapas (id) ON DELETE CASCADE,
  versao       INTEGER NOT NULL,
  estado_json  TEXT NOT NULL CHECK (json_valid(estado_json)),
  nevoa_key    TEXT,
  memoria_key  TEXT,
  motivo       TEXT,
  criado_em    INTEGER NOT NULL
);
CREATE INDEX snapshots_mapa ON snapshots (mapa_id, criado_em);

-- ---------- auditoria ----------

CREATE TABLE eventos (
  id            TEXT PRIMARY KEY,
  campanha_id   TEXT REFERENCES campanhas (id) ON DELETE SET NULL,
  usuario_id    TEXT REFERENCES usuarios (id) ON DELETE SET NULL,
  tipo          TEXT NOT NULL,
  detalhe_json  TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detalhe_json)),
  criado_em     INTEGER NOT NULL
);
CREATE INDEX eventos_campanha ON eventos (campanha_id, criado_em);
