# Fog of War 3D

Mesa de RPG com masmorras em 3D. O mestre conduz pelo computador dele, e uma TV ou o notebook de um jogador mostra só o que o grupo já descobriu.

**Status:** etapa 0 e partes 1a a 1d prontas, e a 1e-1 (nuvem no ambiente local): entrar, escolher a campanha, abrir e criar mapas, traçar paredes, portas e janelas, colocar miniaturas, abrir a névoa e mostrar na TV só o que foi descoberto. Tudo é salvo sozinho na nuvem, com cópia neste aparelho para funcionar sem internet. Falta a 1e-2: pôr o site no ar ([deploy](docs/deploy.md)).

## Como rodar

Precisa do Node 24 ou mais novo.

Na primeira vez:

```
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate
npm run db:seed
```

Depois, sempre:

```
npm run dev
```

Abra http://localhost:5180 e entre como um dos usuários de teste (o banco local só tem dados fictícios). Sem imagem à mão, use **Mapa de exemplo**. `npm run db:reset` apaga o banco local e recomeça.

| Atalho                               | Ação                                                           |
| ------------------------------------ | -------------------------------------------------------------- |
| Arrastar                             | Mover o mapa                                                   |
| Roda do mouse                        | Zoom                                                           |
| Q / E                                | Girar 90°                                                      |
| T                                    | Alternar isométrica e de cima                                  |
| A                                    | Alinhar o grid                                                 |
| G                                    | Mostrar ou esconder o grid                                     |
| F                                    | Enquadrar o mapa                                               |
| Ctrl+Z / Ctrl+Y                      | Desfazer e refazer                                             |
| V / W / R / D / M / N                | Ferramentas Selecionar, Parede, Sala, Porta, Miniatura e Névoa |
| Shift + arrastar (Névoa)             | Cobrir de novo                                                 |
| Enter, clique duplo ou botão direito | Terminar a parede                                              |
| Alt (segurando)                      | Soltar o ímã                                                   |
| O                                    | Abrir ou fechar a porta selecionada                            |
| Delete                               | Apagar a seleção                                               |
| Clique duplo numa parede             | Dividir a parede                                               |

Verificações: `npm test`, `npm run lint`, `npm run typecheck` e `npm run build`.

## Documentos

- [Arquitetura](docs/arquitetura.md): câmera, formato do mapa, o que a visão player recebe, tecnologia, etapas e requisitos do PC.
- [Decisões](docs/decisoes.md): o que já foi decidido e o que está em aberto.
- [Deploy](docs/deploy.md): passos para pôr o site no ar.

## Origem

O projeto aproveita partes do `fog-of-war-cloud`, principalmente o motor de visão, mas é independente dele.
