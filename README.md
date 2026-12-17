# Fog of War 3D

Mesa de RPG com masmorras em 3D. O mestre conduz pelo computador dele, e uma TV ou o notebook de um jogador mostra só o que o grupo já descobriu.

**Status:** etapa 0 e parte 1a prontas: abrir uma imagem de mapa, alinhar o grid e ver o mapa em 3D, na vista isométrica ou de cima. O mapa ainda fica só na memória do navegador.

## Como rodar

Precisa do Node 24 ou mais novo.

```
npm install
npm run dev
```

Abra http://localhost:5180. Sem imagem à mão, use **Mapa de exemplo**.

| Atalho          | Ação                          |
| --------------- | ----------------------------- |
| Arrastar        | Mover o mapa                  |
| Roda do mouse   | Zoom                          |
| Q / E           | Girar 90°                     |
| T               | Alternar isométrica e de cima |
| A               | Alinhar o grid                |
| G               | Mostrar ou esconder o grid    |
| F               | Enquadrar o mapa              |
| Ctrl+Z / Ctrl+Y | Desfazer e refazer            |

Verificações: `npm test`, `npm run lint`, `npm run typecheck` e `npm run build`.

## Documentos

- [Arquitetura](docs/arquitetura.md): câmera, formato do mapa, o que a visão player recebe, tecnologia, etapas e requisitos do PC.
- [Decisões](docs/decisoes.md): o que já foi decidido e o que está em aberto.

## Origem

O projeto aproveita partes do `fog-of-war-cloud`, principalmente o motor de visão, mas é independente dele.
