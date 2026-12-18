# Fog of War 3D

Mesa de RPG com masmorras em 3D. O mestre conduz pelo computador dele, e uma TV ou o notebook de um jogador mostra só o que o grupo já descobriu.

**Status:** etapa 0 e partes 1a a 1d prontas: abrir uma imagem de mapa, alinhar o grid, traçar paredes, portas e janelas, colocar miniaturas e ver a névoa se abrir, tudo em 3D. **Abrir janela da TV** abre a visão player, que recebe só o que foi descoberto; arraste-a para a TV e clique nela para tela cheia. O mapa ainda fica só na memória do navegador.

## Como rodar

Precisa do Node 24 ou mais novo.

```
npm install
npm run dev
```

Abra http://localhost:5180. Sem imagem à mão, use **Mapa de exemplo**.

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

## Origem

O projeto aproveita partes do `fog-of-war-cloud`, principalmente o motor de visão, mas é independente dele.
