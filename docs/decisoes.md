# Decisões do projeto

**Status:** arquitetura aprovada em 17/12/2026.

## Tomadas

| #   | Data       | Decisão                                                                                                                                   | Consequência                                                                                                           |
| --- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | 16/12/2026 | Projeto novo e dedicado ao 3D, com repositório próprio                                                                                    | O `fog-of-war-cloud` serve de fonte para o que for útil e segue separado                                               |
| 2   | 16/12/2026 | O 3D é o modo principal                                                                                                                   | O 2D vem depois, como opção para mapas que não funcionarem bem em 3D                                                   |
| 3   | 16/12/2026 | Telas e jogadores recebem **só as paredes já descobertas**                                                                                | Ver a regra abaixo                                                                                                     |
| 4   | 16/12/2026 | O PC roda o **Modo DM**; uma TV no HDMI do mesmo PC mostra a **visão player**. Um notebook também poderá mostrar a visão player           | A TV é uma segunda janela, sem rede                                                                                    |
| 5   | 16/12/2026 | Vista **isométrica, estilo Diablo**, com o mestre controlando a câmera                                                                    |                                                                                                                        |
| 6   | 16/12/2026 | Primeira versão: abrir um mapa, mover miniaturas, abrir portas e revelar a névoa na TV                                                    | Etapa 1 da arquitetura                                                                                                 |
| 7   | 16/12/2026 | Peças **estilizadas**, como miniaturas de mesa                                                                                            | Kits com licença CC0                                                                                                   |
| 8   | 16/12/2026 | Futuro: foto de uma miniatura real vira o avatar no jogo                                                                                  | O formato do mapa já prevê modelo próprio por miniatura                                                                |
| 9   | 16/12/2026 | O mestre **escolhe** entre paredes da frente rebaixadas e transparentes                                                                   | As duas formas entram na etapa 1; rebaixadas é o padrão proposto                                                       |
| 10  | 16/12/2026 | Ordem das etapas aprovada                                                                                                                 | Substituída pela decisão 11                                                                                            |
| 11  | 17/12/2026 | Sem export do DungeonFog: `.df2vtt` vai para o backlog. Foco na importação de imagens 2D e nas ferramentas do mestre para ajustar e criar | Leitura de imagens sobe para a etapa 2. Nova ordem aprovada em 17/12/2026                                              |
| 12  | 17/12/2026 | Nada instalado no PC do mestre: tudo no navegador. Mapas e campanhas salvos **na nuvem desde a etapa 1**, com login                       | Login e mapas na nuvem portados do cloud para a etapa 1, com cópia local. Worker, D1 e R2 próprios, sem dados do cloud |
| 13  | 17/12/2026 | Notebook de jogador só na etapa 4, conectado pela Cloudflare. Arquitetura aprovada                                                        | Primeira sessão só com o PC do mestre e a TV no HDMI                                                                   |
| 14  | 17/12/2026 | Etapa 1 dividida em cinco partes testáveis (1a a 1e). Código liberado: etapa 0 e depois 1a, em sequência                                  | Ver §7 da arquitetura                                                                                                  |
| 15  | 17/12/2026 | Login Google: **reaproveitar os clientes OAuth do `fog-of-war-cloud`** (dev e prod), acrescentando os endereços de retorno do projeto 3D  | Mesma lista de usuários de teste e mesmo segredo nos dois apps. Parte 1e dividida em 1e-1 (local) e 1e-2 (produção)    |

### Regra da decisão 3

- O filtro roda na máquina do mestre, antes do envio.
- O que ainda não foi descoberto não sai, nem como peça oculta, contagem ou coordenada.
- A textura do chão segue o mesmo recorte.
- Criaturas escondidas, notas ocultas e textos de sala também nunca saem, como no `fog-of-war-cloud`.

## Em aberto

- Placa de vídeo do PC do mestre (o usuário não sabe); mínimo e ideal estimados na arquitetura.
- 2 ou 3 imagens de mapa reais para testar a leitura.

## Restrição

A campanha reservada à migração às cegas (item B-1 do `fog-of-war-cloud`) nunca entra neste projeto: nem em testes, nem em exemplos, nem em capturas de tela.
