-- Dados FICTÍCIOS para o ambiente local. Nunca coloque campanhas reais aqui, muito menos a campanha
-- reservada à migração às cegas (B-1 do fog-of-war-cloud).
-- Datas fixas (01/01/2026 00:00 UTC = 1767225600000) para o seed ser reprodutível.

INSERT INTO usuarios (id, email, nome, criado_em) VALUES
  ('u-dono',    'dono@dev.local',    'Dona de Teste',    1767225600000),
  ('u-mestre',  'mestre@dev.local',  'Mestre de Teste',  1767225600000),
  ('u-jogador', 'jogador@dev.local', 'Jogador de Teste', 1767225600000);

INSERT INTO identidades (usuario_id, provedor, sub, email_provedor, criado_em) VALUES
  ('u-dono',    'dev', 'dono',    'dono@dev.local',    1767225600000),
  ('u-mestre',  'dev', 'mestre',  'mestre@dev.local',  1767225600000),
  ('u-jogador', 'dev', 'jogador', 'jogador@dev.local', 1767225600000);

INSERT INTO campanhas (id, nome, criado_em) VALUES
  ('c-teste', 'Campanha de Teste', 1767225600000);

INSERT INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES
  ('c-teste', 'u-dono',    'dono',    1767225600000),
  ('c-teste', 'u-mestre',  'mestre',  1767225600000),
  ('c-teste', 'u-jogador', 'jogador', 1767225600000);
