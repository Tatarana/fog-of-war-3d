# Fog of War 3D: arquitetura

**Status:** aprovada em 17/12/2026.

Decisões já tomadas: [decisoes.md](decisoes.md).

## 1. Resumo

**Nada é instalado.** Tudo roda no navegador (Chrome ou Edge), a partir de um site na Cloudflare. A masmorra é desenhada pela placa de vídeo do próprio computador, sem streaming de vídeo.

Neste documento, **PC do mestre** é o computador que roda o Modo DM, seja de mesa ou portátil. **Notebook de jogador** é um segundo computador, separado, que só mostra a visão player.

- Mapas e campanhas ficam salvos na nuvem, com login. O PC do mestre mantém uma cópia local, calcula a visão e decide o que os jogadores podem ver.
- A TV no HDMI é uma **segunda janela no mesmo PC**. Ela não precisa de rede.
- O notebook de jogador mostra a mesma visão e recebe os mesmos dados pela rede.
- A janela da TV e o notebook usam **a mesma página e as mesmas mensagens**. Só muda o transporte.

```
 PC do mestre
 ┌─────────────────────────────────────────────────────────┐
 │ Modo DM (/mestre)                                       │
 │  mapa completo ─▶ motor de visão ─▶ filtro ─▶ pacote    │
 │                                               │    │    │
 │                             canal entre janelas    │    │
 │                                               ▼    │    │
 │ Visão player (/jogador) ──HDMI──▶ TV               │    │
 └────────────────────────────────────────────────────┼────┘
                                                      ▼
                                  sala ao vivo ──▶ notebook (/jogador)
```

A janela da TV recebe só o pacote filtrado, mesmo estando no PC do mestre. Assim há um único caminho para testar e o notebook não exige uma segunda versão.

## 2. Câmera e imagem

- **Isométrica, estilo Diablo:** projeção ortográfica, inclinação fixa, zoom e arraste. O giro é em passos de 90°.
- **O mestre controla a câmera da TV.** Ele tem a própria câmera e três opções para a TV: enviar o enquadramento atual, espelhar a dele ou seguir o grupo.
- **Paredes da frente:** numa vista isométrica, elas tapam o interior da sala. O mestre escolhe entre **rebaixadas** (padrão) e **transparentes**, e pode trocar durante a sessão. A escolha vale também para a visão player. São cortadas as paredes que ficam entre a câmera e o centro da tela, e as que ficam logo à frente de uma miniatura (para ela não sumir num corredor estreito).
- **Área não descoberta:** vazio escuro, sem contorno. Área lembrada: peças esmaecidas, sem criaturas.
- **Editar paredes:** o mestre alterna para uma vista de cima, mais precisa para traçar sobre a imagem.

## 3. Formato do mapa

Coordenadas em **quadrados do grid** (1 = 5 pés), não em pixels. Trocar a imagem por outra de maior resolução não desloca nada.

| Elemento        | Campos principais                                                                                           |
| --------------- | ----------------------------------------------------------------------------------------------------------- |
| Mapa            | versão do formato, nome, tamanho, tema, imagem do piso e alinhamento com o grid                             |
| Parede          | ponto A, ponto B (diagonais valem), altura, material                                                        |
| Porta           | ponto A, ponto B (num vão da parede), tipo (madeira, ferro, grade ou janela), aberta, trancada, **secreta** |
| Peça            | modelo, posição, giro, escala, se bloqueia visão                                                            |
| Luz             | posição, altura, alcance, cor, acesa                                                                        |
| Miniatura       | nome, tamanho, posição, tocha, infravisão, **aparência**                                                    |
| Nota            | tipo, posição, texto, revelada                                                                              |
| Névoa e memória | máscaras em imagem, como no `fog-of-war-cloud`                                                              |

- Altura, material e aparência têm padrão. Um mapa recém-importado já abre em 3D.
- Todo elemento tem um campo de **andar**, sempre 0 por enquanto, para não quebrar o formato no futuro.

### Aparência da miniatura

Três tipos, para que a foto de miniatura real entre depois sem mudar o formato:

1. **Peão ou modelo do kit:** primeira versão.
2. **Foto recortada em pé**, como um display de papelão: barata e sem IA 3D.
3. **Modelo 3D próprio (glTF):** é onde entra a miniatura real fotografada (§8).

## 4. O que a visão player recebe

O pacote começa com uma fotografia completa do que é visível e segue com as mudanças: peças novas, portas, miniaturas, luzes, máscara de visão, recortes do piso e câmera.

Regras do filtro, além das da decisão 3:

| Risco                                         | Regra                                                        |
| --------------------------------------------- | ------------------------------------------------------------ |
| Parede longa revela o tamanho da sala vizinha | Paredes são cortadas em trechos, e só saem os trechos vistos |
| Porta secreta                                 | Sai como parede comum até o mestre revelar                   |
| Luz de sala não descoberta                    | Não é enviada, nem o brilho dela                             |
| Numeração das peças revela quantas faltam     | Identificadores aleatórios                                   |
| Limites da câmera revelam o tamanho do mapa   | A visão player não recebe o tamanho total                    |
| Imagem do piso com salas escondidas           | Só saem os recortes descobertos; a imagem inteira, nunca     |

**Teste obrigatório:** um mapa de teste com segredos espalhados gera pacotes em várias situações, e o teste falha se qualquer segredo aparecer (`tests/motor/filtro.test.ts`).

Como ficou na parte 1d:

- O filtro (`motor/filtro.ts`) usa a pergunta "este ponto está descoberto?", respondida pela camada de cobertura.
- Paredes saem em trechos de até 0,25 quadrado além do visto. Trechos alinhados que se encostam viram um só, para a porta secreta não deixar emenda.
- Criaturas visíveis vão **sem nome**; jogadores vão com nome. Trancada, secreta, sangue frio e notas nunca saem.
- Identificadores são resumos do original com um sal da sessão.
- A imagem do piso e as máscaras vão recortadas na caixa da área descoberta, com o coberto apagado.
- A cena filtrada vai inteira a cada mudança: é pequena (alguns KB em JSON), inclusive pela rede. O que pesa são as imagens: pela rede, as máscaras vão comprimidas e o piso só vai quando muda (etapa 4).
- O teste achou um vazamento real: um raio mirado na junção exata entre porta e parede escapava pela fresta, por arredondamento. Corrigido em `motor/geometria.ts`. A geometria veio do `fog-of-war-cloud`, que provavelmente tem o mesmo problema.

## 5. Tecnologia

| Parte             | Escolha                                                                                                             | Motivo                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Linguagem e build | TypeScript + Vite + Vitest                                                                                          | Iguais ao `fog-of-war-cloud`; o porte é direto                            |
| 3D                | Three.js                                                                                                            | Maduro, roda no navegador, lê glTF                                        |
| Interface         | Sem framework, como no cloud                                                                                        | Pouca interface; a cena é o centro                                        |
| Armazenamento     | Nuvem desde a etapa 1: D1 para dados, R2 para imagens e modelos. Cópia local em IndexedDB com fila de sincronização | Troca de computador sem perder nada; a sessão continua se a internet cair |
| Login             | Google, portado do cloud, na etapa 1                                                                                | Já funciona em produção no cloud                                          |
| PC → TV           | Segunda janela + `BroadcastChannel`                                                                                 | Sem rede nem servidor                                                     |
| PC → notebook     | Sala ao vivo na Cloudflare, portada do cloud                                                                        | Já existe, com pareamento e controle de acesso                            |

### Nuvem própria

O projeto tem Worker, D1 e R2 próprios, separados dos do `fog-of-war-cloud`. O código de login, campanhas e mapas na nuvem é portado, mas os dados não se misturam. Assim, a campanha reservada à migração às cegas nunca aparece aqui.

A mesma regra do cloud vale aqui: só ambiente local e produção.

### Desenho no servidor (descartado)

Desenhar a masmorra num servidor e mandar vídeo dispensaria uma boa placa no PC, mas piora a imagem, atrasa cada clique, custa por hora de servidor com placa de vídeo e trava a TV quando a internet oscila.

### Alternativa para o notebook: rede local

Dispensa internet, mas o navegador não consegue ser servidor. Exigiria um programa nosso, um pequeno servidor a desenvolver e instalar no PC do mestre, e liberar o acesso no firewall do Windows. O notebook só abriria um endereço no navegador. Recomendo a Cloudflare; a rede local só vale a pena se a mesa costuma ficar sem internet.

### Desempenho

O PC desenha **duas cenas ao mesmo tempo**, a do mestre e a da TV. Por isso:

- peças repetidas são desenhadas em lote;
- só as luzes mais próximas do enquadramento projetam sombra;
- há níveis de qualidade separados para a janela do mestre e a da TV;
- a cena só é redesenhada quando algo muda, com as chamas em ritmo reduzido.

### PC do mestre: mínimo e ideal

Estimativas, a confirmar com medição na etapa 1.

|                    | Mínimo                                                | Ideal                                             |
| ------------------ | ----------------------------------------------------- | ------------------------------------------------- |
| Placa de vídeo     | Integrada recente: Intel Iris Xe ou AMD Radeon Vega 8 | Dedicada com 6 GB: GTX 1660, RTX 3050 ou superior |
| Processador        | 4 núcleos, de 2018 em diante                          | 6 núcleos ou mais                                 |
| Memória            | 8 GB                                                  | 16 GB                                             |
| TV                 | 1080p                                                 | 1080p; para 4K nativo, RTX 3060 ou superior       |
| Resultado esperado | 30 quadros por segundo, poucas sombras                | 60 quadros por segundo na TV, tochas com sombra   |

Nos dois casos: saída HDMI livre, Windows 10 ou 11 e Chrome ou Edge atualizado.

## 6. O que reaproveitar do fog-of-war-cloud

| Origem                                     | Linhas | Uso                | Observação                                                                                          |
| ------------------------------------------ | ------ | ------------------ | --------------------------------------------------------------------------------------------------- |
| `motor/geometria.ts`                       | 150    | Como está          | Polígono de visão e linha de visão; a visão continua calculada em planta                            |
| `motor/cena.ts`                            | 201    | Adaptado na 1c     | Luz, infravisão e criaturas escondidas, em quadrados. As regras das notas entram com as notas       |
| `motor/camadas.ts`                         | 267    | Adaptado na 1c     | Desenha em quadrados; ganhou a camada de visão atual, para a área lembrada aparecer esmaecida       |
| `motor/deteccao.ts`                        | 144    | Adaptar            | Detector atual, limitado a linhas retas; base de comparação para o novo                             |
| `motor/desfazer.ts`                        | 73     | Adaptar            | Novo formato do mapa                                                                                |
| `motor/selecao.ts`                         | 146    | Reescrever         | Pressupõe tela 2D; em 3D o clique vira um raio na cena                                              |
| `motor/tipos.ts`                           | 107    | Reescrever         | Substituído pelo formato do §3                                                                      |
| `client/editor/*`                          | —      | Reescrever         | Desenho e ponteiro são 2D; servem de referência de funções                                          |
| `worker/mesa.ts`, `ao-vivo.ts`, `telas.ts` | 650    | Adaptado na 4      | Sala, pareamento e reconexão; sem link aberto nem imagens pela API (vão dentro das mensagens)       |
| `shared/protocolo.ts`                      | 93     | Reescrever         | Passa de imagem coberta para peças descobertas                                                      |
| Login, sessões, campanhas, mapas na nuvem  | —      | Adaptar na etapa 1 | Inclui cache local e fila de sincronização                                                          |
| `motor/arquivo-nevoa.ts`                   | 154    | Portado (leitura)  | Vira `shared/arquivo-nevoa.ts`, para importar mapas do fog-of-war 2D (ver "Mapas do fog-of-war 2D") |

Os testes do motor são portados junto com cada arquivo.

## 7. Etapas

| Etapa                      | Entrega                                                                                                                                                                  | Pronta quando                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| **0. Base**                | Projeto, testes, formato do mapa e geometria da visão portada                                                                                                            | Os testes portados passam                                      |
| **1. Primeira sessão**     | Login, mapas salvos na nuvem, abrir imagem, alinhar o grid, traçar paredes e portas à mão, vista isométrica, mover miniaturas, abrir portas, revelar névoa, janela da TV | Uma sessão curta roda inteira com a TV no HDMI                 |
| **2. Leitura de imagens**  | Sugestão automática de paredes e portas, revisada pelo mestre                                                                                                            | Nas imagens de exemplo, revisar é mais rápido que traçar à mão |
| **3. Criar e detalhar**    | Mapa do zero, sem imagem; peças estilizadas, temas, tochas com sombra                                                                                                    | O mestre cria uma sala nova e troca o tema sem refazer o mapa  |
| **4. Notebook de jogador** | Sala ao vivo e pareamento. **Feita**                                                                                                                                     | TV e notebook mostram a mesma cena                             |
| **5. Miniatura real**      | Foto vira avatar (versão simples). **Feita**                                                                                                                             | Uma miniatura fotografada é reconhecível na mesa               |
| **6. Agente de IA (MVP)**  | O agente de IA do mestre monta o mapa 3D a partir de uma imagem 2D, pelas ferramentas do Fog (MCP). **Feita** (ver §11)                                                  | O mapa sai fiel à imagem e um comentário do mestre é aplicado  |

A etapa 1 já inclui a luz básica, a câmera e o filtro de segurança. Ela é entregue em partes, cada uma testável no navegador:

| Parte | O que dá para testar                                                                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1a    | Abrir uma imagem, alinhar o grid e ver o mapa na vista isométrica, com zoom, arraste e giro. **Feita**                                            |
| 1b    | Traçar paredes e portas e vê-las subir em 3D na hora. **Feita**                                                                                   |
| 1c    | Colocar e mover miniaturas e ver a névoa se abrir conforme a visão delas. Aqui entram as regras de cena e as camadas de névoa do cloud. **Feita** |
| 1d    | Abrir a janela da TV, que só mostra o que foi descoberto. **Feita**                                                                               |
| 1e    | Login e mapas salvos na nuvem, já no endereço de produção. **Feita** (no ar desde 19/12/2026)                                                     |

De 1a a 1d, tudo roda só no computador local; a 1e coloca o site no ar.

A etapa 2 também vai em partes, cada uma testável no navegador:

| Parte | O que dá para testar                                                                                               |
| ----- | ------------------------------------------------------------------------------------------------------------------ |
| 2a    | Abrir uma imagem e ver o grid já alinhado sozinho, com botão para detectar de novo. **Feita**                      |
| 2b    | Clicar num trecho de piso e num de parede e ver a imagem separada nas duas classes                                 |
| 2c    | Ver as paredes sugeridas pela borda do piso, encaixadas no grid                                                    |
| 2d    | Revisar as sugestões (aceitar ou descartar, uma por uma ou em grupo), portas sugeridas e pincel de piso. **Feita** |

A etapa 3 também vai em partes:

| Parte | O que dá para testar                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 3a    | Criar um mapa em branco, pintar o piso (pincel ou ferramenta Sala), levantar as paredes pela borda e mudar o tamanho. **Feita**      |
| 3b    | Trocar o tema (masmorra, taverna, caverna): muda o piso desenhado e a cor das paredes, sem refazer o mapa; a TV acompanha. **Feita** |
| 3c    | Colocar, mover, girar e escalar peças (móveis e objetos) do catálogo; as que bloqueiam a visão cortam a visão e a luz. **Feita**     |
| 3d    | Tochas e luzes com sombra em 3D. **Feita**                                                                                           |

O catálogo (`motor/pecas.ts`) tem 17 modelos, de mesa e baú a estante, coluna e estátua, cada um com base (retângulo ou círculo), medidas e se bloqueia a visão. A base serve para clicar, para encaixar no grid (a peça fica no meio do bloco de quadrados que ocupa) e, nas que bloqueiam, para cortar a visão e a luz como uma parede em volta. Em 3D (`dm/pecas3d.ts`), cada modelo é montado com formas simples, sob a mesma névoa das paredes; a TV recebe só as peças com algum ponto descoberto, sem a regra de visão. Modelos detalhados podem substituir as formas depois, sem mudar o mapa.

As luzes (`motor/luzes.ts`) vêm de um catálogo de cinco tipos (tocha na parede, lampião, vela, fogueira ou braseiro, luz mágica), cada um com alcance, altura da chama e cor; o mestre pode mudar tudo em cada luz e acendê-la ou apagá-la. A regra do que os jogadores enxergam não mudou: continua na camada de escuridão, que corta a luz nas paredes e nas peças que bloqueiam. Em 3D (`dm/luzes3d.ts`), cada tocha de miniatura e cada luz fixa acesa vira uma luz pontual na cor dela, e as primeiras fazem sombra de paredes, peças e miniaturas (as tochas das miniaturas primeiro, depois as luzes fixas mais perto do centro da tela). Quantas fazem sombra é um ajuste da máquina do mestre ("Sombras das luzes": nenhuma, 2, 4 ou 6), que vale também para a TV. Com luz acesa, o ambiente escurece e o piso passa a receber luz e sombra; perto da chama manda a luz 3D, e a camada de escuridão corta o que fica fora do alcance e garante um mínimo para o que já foi visto. O mestre nunca fica no escuro: o que a luz não alcança aparece a 60% na tela dele.

### Notebook de jogador (etapa 4)

O notebook abre `/jogador.html?rede`, a mesma página da TV, e recebe as mesmas mensagens pela sala ao vivo da campanha (`worker/mesa.ts`, 1 Durable Object por campanha):

1. **Pareamento** (`worker/telas.ts`): o notebook guarda um token aleatório no navegador e mostra um código de 6 dígitos, válido por 10 minutos. O mestre digita o código no painel "Notebooks de jogador" e dá um nome. O banco guarda só o hash do token; o token nunca vai na URL (no WebSocket, vai no subprotocolo).
2. **Sala:** o mestre conecta pela sessão ao abrir um mapa da campanha; os notebooks, pelo token. A sala só repassa o que o mestre manda, sem abrir nem guardar: tudo já sai filtrado do PC dele. Quem só assiste e insiste em mandar mensagens é desconectado. Quando um notebook entra, a sala pede ao mestre que mande tudo de novo.
3. **No fio** (`shared/ao-vivo.ts`): cena, câmera e fim vão em JSON; as imagens, em binário, com as três máscaras comprimidas (deflate) e o piso só quando muda. A câmera sai no máximo 20 vezes por segundo.
4. **Reconexão:** os dois lados reconectam sozinhos, com espera crescente até 15 s. Desconectar o notebook no painel corta o envio na hora; o notebook tira o mapa da tela e volta a mostrar um código novo.

No ambiente local, o aviso de desconexão chega ao notebook uns 10 s depois (o proxy do servidor de desenvolvimento segura o fechamento); o envio para na hora. O link aberto do cloud (qualquer aparelho com o link) não foi portado.

No mapa em branco, o piso fica no próprio mapa como um mapa de bits (um bit por quadrado, `pisoDesenhado`) e vira, na hora, uma imagem no estilo do tema. Assim a mesa, a névoa, o salvamento e a TV tratam o mapa em branco como um mapa de imagem.

### Ferramentas do mestre

O mestre ajusta e cria na vista de cima e confere o resultado em 3D a qualquer momento.

| Ferramenta         | O que faz                                                                                                             | Etapa |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- | ----- |
| Alinhar grid       | Dois cliques nos cantos de um quadrado, com ajuste fino de tamanho e deslocamento                                     | 1     |
| Parede             | Reta, sequência de pontos ou retângulo de sala. Os pontos grudam no grid e nas paredes vizinhas; diagonais são livres | 1     |
| Porta e janela     | Um clique sobre a parede; tipo, trancada e secreta no painel                                                          | 1     |
| Editar             | Selecionar, mover pontos, dividir, juntar e apagar paredes                                                            | 1     |
| Desfazer e refazer | Vale para todas as ferramentas                                                                                        | 1     |
| Revisar sugestões  | Aceitar ou descartar uma por uma ou em grupo; as duvidosas aparecem destacadas                                        | 2     |
| Pincel de piso     | Pinta ou apaga área de piso; as paredes são recalculadas pela borda                                                   | 2     |
| Mapa do zero       | Grid em branco, salas por retângulo ou pincel, piso de peças do tema                                                  | 3     |
| Peças              | Colocar, girar e escalar móveis e objetos do catálogo                                                                 | 3     |

### Leitura de imagens

Roda no navegador do mestre, sem serviço externo. A imagem não sai do PC.

1. **Grid:** acha o espaçamento pelas linhas que se repetem; o mestre confirma ou ajusta. Feito na 2a: perfis de variação de brilho por coluna e por linha, comprimidos por logaritmo (para as linhas finas não sumirem perto das paredes grossas) e sem o padrão de 8 px dos blocos JPEG; a autocorrelação acha o lado, e a soma dos harmônicos de Fourier o refina e dá a origem com fração de pixel.
2. **Piso e parede:** o mestre clica num trecho de piso e num de parede, como exemplo. O computador separa a imagem nessas duas classes pela cor e pela textura. Feito na 2b: a imagem é lida em células de 1/4 de quadrado, já alinhadas ao grid; cada clique vira um modelo (média e variância da cor e da textura), cada célula fica com o modelo mais parecido, e pontos isolados são limpos sem comer os cantos das salas.
3. **Paredes:** a borda do piso vira paredes, simplificadas e encaixadas no grid. Curvas viram trechos retos curtos. Feito na 2c: a máscara é contornada (salas que só se tocam pela quina ficam separadas), simplificada por Douglas–Peucker (0,3 quadrado), as pontas a até 0,3 quadrado de um cruzamento grudam no grid, e paredes de salas vizinhas na mesma linha viram uma só.
4. **Portas:** aberturas estreitas na parede e desenhos típicos de porta viram sugestões de baixa confiança, sempre para revisar. Feito na 2d, só pelas aberturas: duas pontas de parede na mesma linha, a até 2 quadrados, com piso dos dois lados. Desenhos de porta (sem abertura no piso) ainda não são reconhecidos.

**Colunas e estátuas** (`motor/leitura/colunas.ts`): antes, a separação de piso as tomava por pedaços de parede, o contorno da sala entortava até elas e as pontas viravam portas falsas. Agora elas são achadas na imagem pelo formato: em cada direção a partir de um centro, a borda é onde o brilho mais sobe (escuro dentro, claro fora); num disco (estátua escura ou coluna clara de contorno escuro) essa borda fica à mesma distância em quase toda a volta e é forte até nas direções mais fracas, o que pedras de parede, entulho e cantos de rocha não têm. A área delas volta a ser piso antes de traçar as paredes, portas encostadas nelas são descartadas, e elas aparecem em lilás como sugestões de peça Coluna (cilíndrica, ocupa o lugar e bloqueia a visão), que o mestre aceita ou descarta. No mapa real em que foi calibrado (39 colunas e estátuas), acha cerca de 3 em 4, com poucos falsos. **Lava e água** pintadas (laranja e azul vivos) contam como piso na leitura, para não ganharem parede em volta.

Na revisão (2d), paredes curtas, fora do grid ou de grupos pequenos (um móvel, uma mancha) aparecem em laranja como duvidosas; um clique descarta ou recupera uma sugestão, e Shift+clique vale para o grupo de paredes ligadas. O pincel pinta ou apaga piso onde a separação errou, e as sugestões acompanham na hora.

Ao abrir uma imagem nova, com o grid achado, a leitura já roda sozinha: os exemplos de piso e de parede são escolhidos por Otsu sobre o brilho das células (a classe que domina a borda da imagem é o resto) e as sugestões aparecem para revisar. Se a imagem não se divide bem em dois tons, o mestre marca os exemplos à mão.

A etapa 2 fica pronta de verdade quando, nas imagens reais do mestre, revisar for mais rápido que traçar à mão; até agora ela foi medida só no mapa de exemplo.

O detector atual do `fog-of-war-cloud` só acha linhas escuras retas e serve de base de comparação. Se a leitura não for boa o bastante nas imagens reais, um modelo de IA de visão entra como decisão à parte, porque provavelmente exigiria enviar a imagem para fora.

### Mapas do fog-of-war 2D

Um mapa do fog-of-war 2D (cloud ou v1) vira mapa 3D de três jeitos:

- **Do fog-of-war**, na lista de mapas: o mestre escolhe um mapa da conta dele no cloud e o servidor do 3D o traz, sem download nem upload. O Worker do cloud expõe a porta interna `Importacao` (um `WorkerEntrypoint`, sem rota HTTP pública), que o 3D chama pelo service binding `FOW` (`src/worker/fow.ts`, rotas `/api/fow/…`). A pessoa é reconhecida pela identidade do login (provedor + `sub`), a mesma nos dois sistemas porque o cliente OAuth é o mesmo; o cloud aplica as regras dele (só dono e mestre). O mapa chega como `.nevoa` e passa pela mesma conversão abaixo. Cada sistema continua com o seu banco: o 3D só lê no momento do import e grava a cópia no próprio banco. Um mapa por vez, de propósito (sem "importar todos"). No ambiente local o binding liga ao cloud local (rodando na pasta dele) e as identidades de teste (`dev`) só valem lá; o cloud de produção as recusa.
- **Abrir em 3D**, botão no editor do cloud: abre o 3D numa aba nova (`/?de=fow`). O 3D avisa que está pronto e o cloud responde com o `.nevoa` do mapa aberto, pelo navegador (`postMessage`). O cloud só entrega à origem do 3D e à aba que ele abriu; o 3D só aceita da aba que o abriu e da origem do cloud (`localhost:5173` no ambiente local, o endereço de produção no ar). Nenhum servidor participa e os bancos continuam separados. O arquivo recebido fica guardado no aparelho até ser importado, porque o login com o Google recarrega a página e corta a ligação com a aba do cloud.
- **Importar arquivo .nevoa** (link no grupo Mapa 3D da lista de mapas), ou arrastar o arquivo para a janela: aceita também o "Exportar todos".

A conversão (`motor/importar-fow.ts`) usa o grid calibrado no fog-of-war (sem ele, a leitura da imagem; sem leitura, o mestre alinha depois). Paredes e portas vão como estão; colunas e blocos viram as peças Coluna e Bloco de pedra, com as medidas de cada um, bloqueando a visão; luzes, notas, criaturas e jogadores mantêm o estado; a névoa e a memória vão para o retângulo da imagem. As fotos dos tokens dos jogadores vêm como fotos das miniaturas (etapa 5); criaturas chegam como peões coloridos.

### Backlog

- Importar o `.df2vtt` do DungeonFog, quando houver como exportar.
- Modo 2D, para mapas que não funcionarem bem em 3D.

## 8. Futuro: foto de miniatura real vira avatar

1. **Versão simples:** uma foto, fundo removido, figura em pé sobre a base. **Feita na etapa 5** (ver abaixo).
2. **Versão completa:** fotos da miniatura passam por um gerador de 3D por IA, que devolve um glTF. Com uma foto só, a IA inventa as costas; com várias, erra menos.

A versão completa provavelmente dependerá de um serviço externo, com custo por miniatura e envio das fotos para fora. Será uma decisão à parte, com teste em miniaturas reais.

### Como ficou a versão simples (etapa 5)

- **Recorte** (`dm/recorte-foto.ts`), no navegador, sem serviço externo: a cor do fundo é a mediana das bordas da foto, e sai só o que está ligado à borda com cor parecida (o branco do olho da figura fica). O mestre ajusta quanto sai e vê o resultado sobre um xadrez. Uma imagem que já vem transparente fica como está. A foto é cortada na figura, reduzida a 512 px de altura e guardada em WebP (ou PNG).
- **Guarda** (`worker/fotos.ts`): no R2 da campanha, pelo hash do conteúdo (`campanhas/{c}/fotos/{sha256}`); serve a todos os mapas. A miniatura guarda `aparencia: { tipo: 'foto', chave: hash }`.
- **Em 3D** (`dm/miniaturas3d.ts`): a figura fica em pé sobre uma base escura, sempre de frente para a câmera; na vista de cima, deita, para não virar um risco. Recebe luz, faz sombra e tem um pouco de brilho próprio, para ser reconhecível no escuro.
- **TV e notebook:** a cena leva só o hash da foto, e só das miniaturas à vista; a foto vai uma vez por tela, numa mensagem à parte (`fotos`), em binário pela rede.
- **Import do fog-of-war 2D:** as fotos dos tokens dos jogadores viram fotos das miniaturas, sem tirar fundo.

## 9. Riscos

| Risco                                                 | Como reduzir                                                                             |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| PC fraco para duas cenas                              | Medir cedo, na etapa 1, com qualidade ajustável                                          |
| Imagens variadas demais para a leitura automática     | Testar com imagens reais antes da etapa 2; o mestre sempre pode corrigir ou traçar à mão |
| Isométrica esconder portas e miniaturas               | Paredes da frente rebaixadas ou transparentes, à escolha do mestre, e giro de 90°        |
| Imagem pintada com sombras próprias destoar da luz 3D | Tema com piso de peças no lugar da imagem, na etapa 3                                    |

## 10. Aprovação

Tudo aprovado: notebook de jogador na etapa 4, pela Cloudflare; paredes da frente à escolha do mestre; nova ordem das etapas; nuvem desde a etapa 1.

**Falta:** 2 ou 3 imagens de mapa reais, fora da campanha reservada, para testar a leitura. Placa de vídeo do PC do mestre. Nenhuma das duas trava o início.

## 11. Agente de IA monta o mapa (etapa 6, MVP)

A leitura automática da etapa 2 não dá conta das imagens reais. Na etapa 6, quem interpreta a imagem é o agente de IA do mestre (Claude, GPT ou outro que fale MCP); o Fog dá as ferramentas para o que a IA faz mal: medida, proporção e coordenadas.

**Fluxo:**

1. **O mestre cria o projeto no Fog** (“Novo projeto para agente de IA”, ou “Projeto de IA com a imagem de exemplo”): sobe a imagem e confirma o grid (achado sozinho pela leitura da etapa 2a). Quando o detector erra ou não acha, o mestre clica em “Marcar um quadrado” e em dois cantos opostos de um quadrado (ou de uma sala, dizendo quantos quadrados ela tem); o Fog refina o lado a até 15% do clique, ou 35% com sementes espalhadas se o encaixe for fraco, e põe a origem na linha mais perto do clique (`refinarGridPerto`). No mapa real, dois cliques com erro de 1 a 5 px deram 19,32 px, contra 19,31 medidos à mão. O grid fixa o tamanho do mapa em quadrados; uma sobra de borda menor que 1/4 de quadrado é erro de medida e não vira fileira a mais (`tamanhoDoProjeto`).
2. **O Fog prepara a imagem para o agente** (`dm/projeto-ia.ts`): trechos de 10 × 10 quadrados (mais 1 de contexto), a 40 px por quadrado, com o número de cada linha (e um tracinho em cada meia linha) nas quatro margens, em JPEG com o grid desenhado (para ver) e em RGBA cru comprimido sem as linhas do grid (para a lupa e a conferência, que desenham as suas); uma visão geral com linhas de 5 em 5; um manifesto. Tudo vai para o R2 em `campanhas/{c}/mapas/{m}/projeto/`, e o projeto ganha um código de 6 letras e números (`projetos_ia`).
3. **O mestre passa o código ao agente.** O agente entra no MCP do Fog (`/mcp`, transporte HTTP, sem estado) com um token pessoal criado no painel “Projeto de IA → Acesso do agente” (guardado só como hash, revogável; o agente age como o mestre, só nos projetos de IA das campanhas onde ele é dono ou mestre).
4. **O agente monta o mapa** pelas ferramentas (`worker/agente-ferramentas.ts`): `listar_projetos`, `abrir_projeto` (tamanho exato, trechos, manual, visão geral), `ver_trecho`, `ampliar` (lupa: 2 a 5 quadrados a 120 px por quadrado, com linhas e meias linhas numeradas, para traços finos de porta, grades e paredes na meia linha), `medir`, `ver_mapa` (estado atual em texto, com régua), `editar_mapa`, `conferir` (o trecho com a planta desenhada por cima: verde piso, vermelho parede da borda, laranja parede avulsa, azul porta, roxo secreta, amarelo comentário) e `ver_comentarios`. Dúvidas que a imagem não responde, ele pergunta no chat.
5. **O mestre confere no Fog** (as mudanças do agente aparecem sozinhas: o Modo DM consulta a versão a cada 3 s quando não há nada esperando para salvar; Ctrl+Z desfaz) e deixa comentários em pontos do mapa (“Comentar no mapa”). O agente lê, ajusta e responde cada comentário.

**Projeto criado pelo agente** (24/12/2026): o mestre também pode dar o arquivo de imagem direto ao agente, sem abrir o Fog. Os passos 1 a 3 acima viram:

1. `criar_projeto` (nome e campanha) reserva o código e devolve um comando `curl` com um endereço de envio (`PUT /api/envio/{token}`), que serve uma vez e vale 30 minutos. A imagem não passa pelo modelo.
2. `definir_grid` abre a página `preparar.html` no **navegador remoto da Cloudflare** (Browser Run, binding `NAVEGADOR`, só em produção). A página (`src/preparo`) usa o mesmo código do Modo DM para achar o grid e gerar os trechos, envia tudo por `/api/preparo/*` com um token curto (15 minutos, passado depois do `#` do endereço) e o Worker grava o mapa vazio e o projeto (`worker/preparo.ts`, tabela `preparos`). O agente recebe a visão geral e um trecho longe da origem para conferir.
3. Grid errado ou não achado: o agente chama `definir_grid` de novo com dois cantos de uma área em pixels (`de`, `ate`, `quadrados`), que o Fog refina, ou com os valores exatos (`lado`, `origem`). Quando não há grid achado, vem a imagem com uma régua em pixels. O grid só muda enquanto o mapa está vazio.

Se não houver navegador remoto (ambiente local, cota do dia esgotada), `definir_grid` devolve o link da página, que funciona em qualquer navegador. O navegador remoto **não tem WebGL** nas sessões normais desde 12/2026; por isso a página só usa canvas 2D. Limites do plano grátis: 10 minutos de navegador por dia e um navegador novo a cada 20 s.

**A planta** (`motor/projeto.ts`) é editada por operações, todas ou nenhuma, sempre em linhas do grid. Os projetos novos têm **meio quadrado de precisão** (`Mapa.resolucaoPiso = 2`): o piso desenhado guarda 2 × 2 células por quadrado e as operações aceitam meias linhas (5.5), porque em mapas reais a parede muitas vezes fica no meio do quadrado; o grid do jogo continua o mesmo. Por dentro, as operações rodam em células (coordenadas × 2) e voltam para quadrados. As operações: `piso` e `vazio` (retângulos), `parede` (avulsa, entre áreas de piso encostadas), `abrir`, `porta` (madeira, ferro, grade, janela ou secreta), `poco` (lava, água ou abismo), `coluna` (pelo centro, com o diâmetro), `apagar` (parede, porta ou coluna), `mudar_porta` e `responder_comentario`. **Colunas e estátuas** viram peças Coluna, cilíndricas, que ocupam o lugar e bloqueiam a visão; o piso continua por baixo delas. **Poços** (`Mapa.pocos`, um mapa de bits por tipo na grade do piso desenhado) são piso com outra aparência: não ganham parede em volta, deixam ver através e aparecem no chão com a cor do tipo e uma borda escura, para parecerem fundos; encostados na rocha, ganham a parede da borda como o piso. O piso é o piso desenhado da etapa 3a, e o 3D usa as texturas do tema: a imagem não vira o chão, mas o mestre pode vê-la por baixo (“Mostrar a imagem original por baixo”), e a TV nunca a recebe. As paredes da borda do piso nascem sozinhas e são marcadas como automáticas; quando o agente muda o piso, só as automáticas em volta dos quadrados mudados são refeitas. Parede que o mestre mexe perde a marca, e o agente edita sempre sobre o estado atual, com o mesmo controle de versão do Modo DM: assim ele não desfaz o que o mestre corrigiu.

**Conferência no Worker:** o desenho por cima e o PNG saem sem biblioteca (`shared/raster.ts`, `shared/png.ts`); o PNG vai sem compressão, que gasta pouca CPU (cerca de 8 ms para um trecho), por causa do limite de CPU por pedido do Worker.

**Validação do MVP** (21/12/2026, ambiente local, imagem de exemplo, 28 × 22 quadrados): um agente Sonnet que só tinha as ferramentas do Fog montou o mapa numa chamada de `editar_mapa` (24 operações) e o conferiu trecho por trecho. Contra o gabarito: tamanho exato, 302 de 302 quadrados de piso, 8 de 8 portas no lugar exato, nenhuma inventada, as 162 arestas de parede certas. O mestre trocou uma porta por ferro à mão e comentou outra (“é secreta”); o agente aplicou o comentário, respondeu e manteve a de ferro. No mapa montado, a miniatura com tocha não vê o goblin atrás da porta fechada e vê com ela aberta; a página do mestre recebeu a edição do agente em menos de 1 s.

**Validação com um mapa real** (22/12/2026, ambiente local, imagem de 546 × 501 px com quadrados de 19,31 px; mapa de 28 × 26 quadrados). O mapa tem paredes nas linhas inteiras e nas meias linhas, portas desenhadas como traços finos de 1 a 2 px e grades nas celas.

- **O que o mapa revelou:** o detector não achou o grid sozinho (o mestre ajustou lado e origem no diálogo); sem meio quadrado o mapa não tinha como ficar fiel; sem lupa, o agente não enxergava as portas e as grades.
- **1ª rodada (sem lupa):** piso 100% certo (com meio quadrado). O agente não achou nenhuma porta e as perguntou ao mestre; depois da resposta, pôs 5 de 8 por palpite e 1 no lugar errado.
- **2ª rodada (agente novo, com lupa; 1 edição, 18 lupas, 10 conferências):** piso 100%, paredes 100% (321 de 321 arestas de meio quadrado, inclusive as da escada) e 4 portas de madeira, uma delas que o gabarito tinha deixado passar. Ele perguntou se os vãos das celas eram grades. O mestre trocou uma porta por ferro à mão e respondeu pelo Fog com um comentário; o agente pôs as 5 grades, respondeu o comentário e manteve a porta de ferro. Final: 9 de 9 portas, nenhuma inventada.
- **Mapa funcionando:** a miniatura com tocha não vê o goblin atrás da porta fechada e vê com ela aberta.
- **Como as portas são avaliadas:** a porta conta como certa se está na mesma linha de parede, com cada ponta a até meio quadrado do vão medido.

**Como ligar o agente:** no Claude Code, `claude mcp add --transport http fog3d <endereço>/mcp --header "Authorization: Bearer <token>"` (o painel mostra o comando pronto). Outros clientes MCP: o mesmo endereço e cabeçalho.

**Limites do MVP:**

- Testado com a imagem de exemplo e com um mapa real; falta variedade (mapas sem grid nenhum, paredes na diagonal, salas curvas).
- Cavernas orgânicas e passagens mais estreitas que meio quadrado ficam de fora (o agente pergunta ao mestre).

- Só piso, paredes e portas; móveis, luzes, escadas e água ficam para depois.
- O envio da imagem pelo agente precisa de um cliente que rode comandos (Claude Code).
- Só com token no cabeçalho: claude.ai e ChatGPT pedem login OAuth, que fica para depois.
- O transporte segue as revisões do MCP com `initialize` (2025-03-26 a 2025-11-25); a revisão 2026-07-28 ainda não é anunciada.
