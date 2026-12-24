-- Projeto de IA criado pelo próprio agente (MCP): guarda o que falta até o mapa existir. O agente reserva o
-- código, envia a imagem por um endereço temporário e a página de preparo (aberta no navegador remoto) acha o
-- grid e gera os trechos. Os dois tokens são guardados só como hash SHA-256 e vencem em minutos.
CREATE TABLE preparos (
  codigo          TEXT PRIMARY KEY,
  usuario_id      TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  campanha_id     TEXT NOT NULL REFERENCES campanhas (id) ON DELETE CASCADE,
  mapa_id         TEXT NOT NULL UNIQUE,
  nome            TEXT NOT NULL,
  estado          TEXT NOT NULL DEFAULT 'sem_imagem'
                  CHECK (estado IN ('sem_imagem', 'com_imagem', 'sem_grid', 'pronto')),
  envio_hash      TEXT UNIQUE,
  envio_expira    INTEGER,
  imagem_key      TEXT,
  pagina_hash     TEXT UNIQUE,
  pagina_expira   INTEGER,
  -- Grid pedido pelo agente (JSON), ou NULL para a página achar sozinha.
  pedido_json     TEXT,
  -- Última resposta da página (JSON).
  resultado_json  TEXT,
  criado_em       INTEGER NOT NULL
);
CREATE INDEX preparos_usuario ON preparos (usuario_id);
