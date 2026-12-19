# Fog of War 3D: deploy

**Status:** parte 1e-1 pronta no ambiente local. A produção (parte 1e-2) espera os passos abaixo, que são feitos nas contas do grupo.

**Ambientes:** só **local** e **produção**, como no `fog-of-war-cloud`. O deploy é sempre feito pelo CI e **nunca roda sozinho**: cada push na `main` deixa o deploy parado até alguém aprovar no GitHub.

Todos os recursos na Cloudflare se chamam **`fog-of-war-3d`** e ficam na mesma conta do `fog-of-war-cloud`, mas separados dele: nenhum dado é compartilhado (decisão 12).

Endereço de produção: `https://fog-of-war-3d.fog-of-war.workers.dev`.

## 1. Cloudflare (uma vez)

No painel (dash.cloudflare.com), com a conta do grupo:

1. **Banco:** **Storage & databases → D1 SQL database → Create database**, nome `fog-of-war-3d`. Copie o **Database ID**.
2. **Bucket:** **R2 object storage → Create bucket**, nome `fog-of-war-3d`, privado (sem acesso público nem domínio).
3. No `wrangler.jsonc`, em `env.production`, troque o `database_id` de zeros pelo **Database ID** e rode `npm run cf-typegen`.

O Worker `fog-of-war-3d` é criado sozinho no primeiro deploy aprovado.

## 2. Token do CI e GitHub (uma vez)

1. **Token novo na Cloudflare** (não no GitHub), só para este projeto, porque o do cloud está restrito ao Worker do cloud. No painel da Cloudflare, abra a conta e vá em **Manage account → Account API tokens → Create Token**, nome `fog-of-war-3d-ci`. Essa opção só aparece para **Super Administrator** da conta; sem ela, use **My Profile → API Tokens → Create Token**, com as mesmas permissões e restrito à conta do grupo. Em **Policies**, escolha **Start from scratch** (não use o modelo **Edit Cloudflare Workers**, que dá 13 permissões) e acrescente só:
   - **Account → Workers Scripts → Edit** (publica o Worker e os arquivos do site);
   - **Account → D1 → Edit** (para as migrations);
   - **Account Resources:** só a conta do grupo;
   - **Token expiration:** 1 year;
   - **Client IP address filtering:** vazio.
2. No GitHub (`Tatarana/fog-of-war-3d`), **Settings → Environments → New environment** `production`:
   - **Required reviewers** com quem pode aprovar deploys;
   - **Deployment branches and tags:** só `main`;
   - **Environment secrets:** `CLOUDFLARE_API_TOKEN` (colado direto no GitHub, nunca em chat ou arquivo) e `CLOUDFLARE_ACCOUNT_ID`.
3. **Settings → Secrets and variables → Actions → Variables**, variável **de repositório** `DEPLOY_PRODUCAO` = `true`. Sem ela, nenhum deploy é preparado.

## 3. Login Google (decisão 15: os clientes do cloud)

No **console.cloud.google.com**, projeto `fog-of-war`, **Google Auth Platform → Clients**:

- no cliente **`fog-of-war dev`**, acrescente o redirect `http://localhost:5180/api/auth/google/callback`;
- no cliente **`fog-of-war prod`**, acrescente o redirect `https://fog-of-war-3d.fog-of-war.workers.dev/api/auth/google/callback`.

Os redirects do cloud continuam como estão. A lista de **Test users** é a mesma dos dois apps.

Para o login Google no ambiente local, copie `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` do `.dev.vars` do cloud para o `.dev.vars` deste projeto. Sem isso, o ambiente local funciona com o login de teste.

## 4. Segredos do Worker (depois do primeiro deploy aprovado)

No painel, **Workers & Pages → fog-of-war-3d → Settings → Variables and Secrets**, todos do tipo **Secret**:

- `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`: os do cliente **prod** do cloud;
- `ADMIN_EMAILS`: e-mails que podem criar campanhas, separados por vírgula.

`DEV_LOGIN` **nunca** é definido em produção.

## 5. Regras

- Migrations: sempre testadas no ambiente local; nunca editar uma migration já aplicada.
- Nada de `wrangler deploy` manual a partir da máquina local.
- A campanha reservada à migração às cegas (B-1 do cloud) nunca entra neste projeto.
