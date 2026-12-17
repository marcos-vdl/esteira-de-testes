# Changelog

## 1.0.1

- Rotas da API achadas sozinho (Swagger ou código: Express, Fastify, Koa, NestJS, Next.js) quando nenhuma foi configurada; só GET, e descobre quais pedem login.
- Estresse automático: sem rota escolhida, usa a GET mais simples da API ou a página inicial do site.
- Novo teste **Multi-tenant**: duas contas de empresas diferentes, pela API ou direto no Supabase (tabelas abertas e policy que deixa uma empresa ver a outra).
- Login opcional e campo de cabeçalhos extras.
- "Método trocado" agora manda um PATCH vazio (não apaga nada).
- Estresse: se a rota não responde (servidor desligado, endereço errado, 404), o estresse é pulado com o motivo, em vez de dizer que "quebra com 4 usuários". Falha desde o primeiro segundo aparece como falha, não como ponto de quebra.
- **Passo a passo para deixar o sistema no ar**: lê o projeto e sugere o comando e o endereço (Express, Fastify, NestJS, Next, Vite, Expo, Angular, Python, monorepo com frontend/backend), com botões de copiar e de usar o endereço.
- Botão **Conferir se está no ar** e aviso antes de rodar quando a API ou o site não respondem.
- Site fora do ar: o relatório diz o motivo em português ("nada rodando nesse endereço") e aponta o passo a passo, em vez de uma aba vazia.
- Parte pulada de um teste aparece dentro do próprio cartão da nota.
- Senha de banco local (localhost, serviço do CI) não é mais tratada como senha vazada.

## 1.0.0

Primeira versão.

- Esteira com 5 etapas: código, segurança, API, estresse e site, com relatório dos erros do mais grave para o mais leve.
- Testes automáticos de segurança em toda rota da API (sem login, token falso, campos faltando, 5 MB, SQL, método trocado, CORS).
- Estresse com rampa, pico e resistência, e ponto de quebra.
- Teste de site no navegador do próprio app, com prints no computador e no celular.
- Histórico com comparação entre rodadas e exportação em PDF/HTML.
- Sugestões de correção com o Gemini (opcional).
- Visual Windows XP e atualização automática pelas releases do GitHub.
