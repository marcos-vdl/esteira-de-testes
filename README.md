# 🧪 Esteira de Testes

[![Testes](https://github.com/marcos-vdl/esteira-de-testes/actions/workflows/testes.yml/badge.svg)](https://github.com/marcos-vdl/esteira-de-testes/actions/workflows/testes.yml)
[![Release](https://img.shields.io/github/v/release/marcos-vdl/esteira-de-testes)](https://github.com/marcos-vdl/esteira-de-testes/releases/latest)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)](LICENSE)

Aplicativo desktop que passa um sistema por uma **esteira de testes**: código, segurança, API, estresse e site. No fim, ele mostra **os erros do mais grave para o mais leve**, com o trecho do código e como corrigir.

> Nasceu de um hábito: em todo projeto que eu atualizava, repetia o mesmo roteiro de revisar, testar, achar falha e anotar a correção. A esteira faz esse roteiro sozinha.

| Novo teste | Esteira rodando | Relatório |
|---|---|---|
| ![Novo teste](docs/novo-teste.png) | ![Esteira rodando](docs/rodando.png) | ![Relatório](docs/relatorio.png) |

| Estresse | Site e telas | Rotas da API |
|---|---|---|
| ![Estresse](docs/estresse.png) | ![Site e telas](docs/site.png) | ![Rotas da API](docs/requisicoes.png) |

## ⬇️ Baixar

**[Baixar o instalador para Windows](https://github.com/marcos-vdl/esteira-de-testes/releases/latest/download/Esteira-de-Testes-Setup.exe)**: o link sempre baixa a versão mais nova.

> **"O Windows protegeu o computador"?** O instalador não tem assinatura digital paga, então o SmartScreen avisa na primeira vez. Clique em **Mais informações → Executar assim mesmo**. O código é aberto e o instalador é gerado pelo GitHub Actions a partir deste repositório.

## ✨ O que ele testa

> **O sistema precisa estar rodando** para os testes de API, multi-tenant, estresse e site. Na aba Novo teste, o botão **Passo a passo** lê o projeto e mostra o comando para subir (ex.: `npm run dev`) e o endereço; **Conferir se está no ar** mostra verde ou vermelho. Código e segurança só precisam da pasta.

Você informa a **pasta do projeto**, o **endereço do site** e o **endereço da API** (o que tiver) e marca os testes. O resto pode ficar em branco: **sem rotas configuradas, a esteira acha sozinha**, e o estresse escolhe a rota sozinho.

### 🧩 Código e segurança (precisa da pasta)
- **Erros de tipo** (TypeScript `tsc --noEmit`) e **lint** (ESLint), usando as versões do próprio projeto
- **Senhas e chaves esquecidas no código**: chave `service_role` do Supabase, AWS, GitHub, Stripe, Mercado Pago, endereço de banco com senha, senha "solta" no código. O segredo aparece **mascarado** no relatório
- **`.env` dentro do git** ou fora do `.gitignore`
- **Dependências com falha conhecida** (`npm audit`)
- **Tabelas do Supabase sem RLS** (lendo os arquivos `.sql`)
- Padrões perigosos: Electron com `nodeIntegration`, `eval`, SQL montado com texto do usuário, CORS liberado, HTTPS desligado
- Arquivos pesados e `console.log` esquecidos

### 🔌 Requisições de API
- Chama cada rota e confere **status, tempo máximo e JSON válido**
- **Acha as rotas sozinho**: no Swagger/OpenAPI da API no ar ou lendo o código (Express, Fastify, Koa, NestJS e rotas do Next.js). As achadas sozinho são testadas só com GET, para não criar nem apagar nada; descobre também quais pedem login
- Importa rotas do **Postman** (coleção v2) ou do **Swagger/OpenAPI** (JSON)
- Login **opcional**: token pronto ou login antes (POST), e **cabeçalhos extras** (ex.: `apikey` do Supabase, `X-Tenant-Id`)
- **Testes automáticos em toda rota**, o que um atacante tentaria:
  - chamar **sem login** e com **token falso**
  - **campos faltando** (deveria ser 400, não 500)
  - **texto de 5 MB** num campo
  - **aspas e SQL** no endereço e no corpo (detecta erro de banco vazando: sinal de SQL injection)
  - **método trocado** (um `PATCH` vazio onde não devia, sem login)
  - **CORS** devolvendo qualquer site com cookies
  - erro mostrando o **rastro do código** e cabeçalho `X-Powered-By`

### 🏢 Multi-tenant (empresas separadas)
Para sistemas com várias empresas no mesmo banco (lojas, clínicas, estabelecimentos). A esteira entra com **duas contas de empresas diferentes** e confere se uma vê os dados da outra. **Só lê**: não cria, não muda e não apaga nada.
- **Pela API do sistema:** compara as listagens das duas contas (pela coluna da empresa, como `empresa_id`/`estabelecimento_id`, ou pelos ids) e tenta **abrir pelo id um registro da empresa A logado como B**
- **Direto no Supabase:** lê cada tabela com a conta A, com a B e **sem login**. Aponta tabela aberta para qualquer um (grave se tiver e-mail, telefone, CPF…) e **policy (RLS) que deixa uma empresa ver a outra**

### ⚡ Estresse e carga
- **Automático** se você não escolher a rota: usa a rota GET mais simples da API (ou a página inicial do site)
- Gerador de carga próprio, sem dependências: até **1.000 usuários ao mesmo tempo** no seu PC
- Cenários **rampa**, **pico** e **resistência**
- Mostra o **ponto de quebra** (quantos usuários aguenta antes de passar de X% de erro ou Y ms), chamadas por segundo, mediana, p95 e p99, com gráficos

### 🖥️ Site e telas
- Abre cada página num navegador de verdade (o Chromium do próprio app), **no computador e no celular**
- Notas de **velocidade, acessibilidade, boas práticas e SEO**
- **Prints automáticos** das páginas
- Acessibilidade: botão sem nome, campo sem rótulo, imagem sem `alt`, **contraste baixo** (calculado)
- Erros no console, arquivos que não carregam, página mais larga que o celular, **links quebrados**

### 📋 Relatório
- Erros do **mais grave para o mais leve**, com o **trecho do código** marcado e **como corrigir**
- Botão **Abrir no VS Code** na linha do problema
- Marcar como **resolvido** ou **ignorado**
- **Comparação com a rodada anterior** do mesmo projeto: o que foi resolvido, o que é novo e a nota
- **Histórico** com a evolução de cada projeto
- Exporta em **PDF** ou **HTML** (com os prints dentro), para mandar para alguém

### ✨ IA (opcional): Gemini
Com uma chave gratuita do [Google AI Studio](https://aistudio.google.com/apikey), o Gemini escreve **como corrigir** cada problema grave ou médio, olhando o trecho do código. **Os testes e os erros não dependem da IA**: sem chave, o relatório sai igual, com as dicas fixas. Só vão para o Google o título, o detalhe e o trecho de cada problema, com senhas mascaradas.

## 🛡️ Segurança

- O servidor interno escuta só em `127.0.0.1` e só responde ao próprio app (confere o `Host` e exige um cabeçalho que outro site não consegue mandar).
- O site testado abre numa sessão isolada, sem acesso ao computador: sem permissões, sem downloads, sem abrir janelas.
- Token, senha de login e chave do Gemini ficam só neste computador e **não vão para o histórico** nem para o relatório exportado.
- Electron com `contextIsolation`, `sandbox`, sem `nodeIntegration`; "Abrir no VS Code" só abre arquivos de dentro da pasta testada.
- Comandos do projeto (tsc, eslint, git) rodam sem shell, então nome de pasta não vira comando.

> ⚠️ **Teste só sistemas seus.** O estresse e os testes de segurança mandam muitas chamadas e entradas maliciosas. Em servidor pago, a carga pode gastar a cota do mês: prefira rodar contra o `localhost`.

## 🛠️ Tecnologias

Node.js, Express, Electron e electron-builder. A tela é HTML, CSS e JavaScript puro, com visual **Windows XP**. Gráficos em SVG feitos à mão. Sem dependências para os testes de carga e de site.

## 🚀 Rodando a partir do código

```bash
npm install
npm run dev    # app desktop (Electron)
npm start      # só a versão web em http://127.0.0.1:3100 (sem o teste de site)
npm test       # testes automatizados
```

Para ver a janela de atualização sem publicar nada (simulação):

```bash
$env:ESTEIRA_SIMULAR_ATUALIZACAO=1; npm run dev    # PowerShell no Windows
```

Para testar a esteira, há uma API de exemplo **com falhas de propósito** (e um site com problemas em `/site`):

```bash
node test/fixtures/api-com-falhas.js 3999
# API: http://127.0.0.1:3999/api   ·   site: http://127.0.0.1:3999/site/index.html
# rotas: GET /servicos, POST /agendamentos (com login), GET /agendamentos/meus, GET /pesado (estresse)
# multi-tenant: login /auth/login com a@empresa1.com e b@empresa2.com (GET /pedidos, /pedidos/:id, /clientes)
# Supabase de mentira: http://127.0.0.1:3999/sb com a chave anon "anon"
```

## 📦 Gerando o instalador

```bash
npm run build   # gera o instalador em dist/
```

### Versões automáticas (igual ao Migrador)

**Só vira versão o commit cuja mensagem começa com `Atualização`.** O número sobe sozinho:

```bash
git commit -m "Atualização: melhora o teste de estresse"   # vira versão (ex: 1.0.1)
git commit -m "ajusta README"                              # não vira versão
```

```
1.0.0 → 1.0.1 → ... → 1.0.9 → 1.1.0 → ...
```

- No push, o GitHub Actions calcula o número (`scripts/versao.js`), roda os testes, gera o instalador e publica a release.
- As **mensagens dos commits** desde a última versão (sem o "Atualização:") viram as notas da janela de atualização.
- Ao abrir (e a cada 24h aberto), o app consulta a última release. Se houver versão nova, pergunta, baixa, confere o hash e reinicia já atualizado.
- Também vale `atualização` minúsculo e `Atualizacao` sem acento.
- Para dar um salto grande (ex: `2.0.0`), mude `"version"` no `package.json` e faça um commit de atualização.

## 📁 Estrutura

```
esteira-de-testes/
├── main.js              # Electron: janelas, splash, pasta, VS Code, PDF
├── preload.js           # ponte mínima entre a tela e o Electron
├── navegador.js         # janelas escondidas para o teste de site
├── atualizacao.js       # atualização automática pelas releases do GitHub
├── server.js            # API local (Express): rodadas, histórico, exportação
├── src/
│   ├── esteira.js       # roda as etapas, dá as notas e monta o relatório
│   ├── testes/
│   │   ├── codigo.js    # tsc, ESLint, arquivos pesados, console.log
│   │   ├── seguranca.js # segredos, .env, npm audit, RLS, padrões perigosos
│   │   ├── api.js       # rotas + testes automáticos de segurança
│   │   ├── descobrir.js # acha as rotas no código e no Swagger
│   │   ├── isolamento.js# multi-tenant: API e Supabase
│   │   ├── estresse.js  # gerador de carga e ponto de quebra
│   │   └── site.js      # auditoria das páginas, prints e links
│   ├── ia.js            # sugestões do Gemini (opcional)
│   ├── historico.js     # rodadas salvas e comparação
│   ├── exportar.js      # relatório em HTML/PDF
│   └── util.js
├── public/              # tela (visual Windows XP)
├── scripts/versao.js    # versão automática pelos commits
├── test/                # testes (node:test) e a API/site com falhas
└── .github/workflows/   # testes e release automáticos
```

## 👤 Autor

**Marcos Dutra** · [devmarcosdutra.netlify.app](https://devmarcosdutra.netlify.app)
