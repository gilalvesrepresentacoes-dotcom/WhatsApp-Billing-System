# Threat Model

## Project Overview

CobraWhats é uma aplicação de cobrança e gestão de faturas com API Express, frontend React e banco PostgreSQL. Ela armazena dados financeiros e cadastrais de clientes, permite operação multiusuário com papéis `admin` e `usuario`, integra com Cora para boletos/webhooks e com PedidoOk para sincronização de pedidos. O deployment atual é `private`; portanto, a ameaça principal não é varredura pública da internet, mas sim abuso por usuários com acesso ao app, por insiders, e por endpoints que precisam permanecer públicos em produção (ex.: webhook Cora e links PIX).

## Assets

- **Contas administrativas e sessões** — tokens de sessão, hashes de senha, identidade e papel (`admin`/`usuario`). Comprometimento permite controle total do sistema.
- **Dados de clientes e faturas** — nomes, telefones, e-mails, documentos, histórico de mensagens, status de cobrança, links de pagamento, dados de atraso e pagamento. Vazamento expõe PII e dados financeiros.
- **Configurações operacionais e segredos de integração** — `whatsappToken`, `whatsappApiUrl`, parâmetros de cobrança, backup, Cora e PedidoOk. Vazamento ou alteração permite abuso de mensageria, fraude operacional e indisponibilidade.
- **Backups e rotinas de restauração** — snapshots completos de clientes/faturas e capacidade de repor o banco. Comprometimento permite exfiltração em massa e destruição/rollback de dados.
- **Superfícies públicas deliberadas** — webhook Cora e páginas públicas de PIX. Essas rotas recebem tráfego sem sessão e devem validar estritamente origem e escopo.

## Trust Boundaries

- **Frontend/browser → API** — todo input do cliente é não confiável; autenticação e autorização devem ser impostas no backend, não apenas no frontend.
- **API → PostgreSQL** — a API possui acesso amplo a dados sensíveis; qualquer falha de authz na camada HTTP vira leitura/escrita direta no banco.
- **API → Cora** — integrações financeiras e webhook de baixa automática cruzam boundary com terceiro; o app precisa autenticar a Cora antes de aceitar eventos que alteram status financeiro.
- **API → PedidoOk / WhatsApp provider** — chamadas externas com tokens secretos e efeitos operacionais; abuso pode vazar dados ou disparar ações indevidas.
- **Público necessário → área autenticada** — links PIX e webhooks precisam ser públicos, mas não podem conceder acesso lateral a dados internos nem permitir spoofing de eventos.
- **Usuário comum → administrador** — funcionalidades administrativas como backups, usuários, integrações e configurações devem exigir checagem server-side de papel.
- **Dev-only → produção** — `artifacts/mockup-sandbox` é fora de escopo; seeds/migrações de desenvolvimento só entram no modelo quando executadas no servidor de produção.

## Scan Anchors

- **Entradas de produção**: `artifacts/api-server/src/app.ts`, `artifacts/api-server/src/index.ts`, `artifacts/api-server/src/routes/`.
- **Áreas de maior risco**: `routes/auth.ts`, `routes/backups.ts`, `routes/configuracoes.ts`, `routes/pix.ts`, `routes/cora.ts`, `routes/envios.ts`, `routes/faturas.ts`, `routes/clientes.ts`.
- **Superfícies públicas esperadas**: `POST /api/cora/webhook`, `GET /api/px/:code`, `GET /api/pix/link/:token`, endpoints de login.
- **Superfícies admin que devem ser rigidamente protegidas**: backups, usuários, configurações, sincronizações externas, emissão/cancelamento Cora.
- **Dev-only normalmente ignorado**: `artifacts/mockup-sandbox/` salvo prova de reachability em produção.

## Threat Categories

### Spoofing

A aplicação usa token bearer persistido em banco para sessões. Ela deve exigir um token válido em toda rota que acessa dados internos e deve verificar de forma confiável a origem de webhooks da Cora antes de marcar faturas como pagas. Fluxos de bootstrap, primeiro acesso e login não podem permitir que um atacante assuma identidade apenas conhecendo o e-mail do usuário ou credenciais previsíveis.

### Tampering

Usuários comuns e chamadores não autenticados não podem alterar clientes, faturas, extrações PIX, configurações, backups ou disparar integrações externas. Regras de papel e de posse devem ser aplicadas no servidor em toda escrita; esconder botões no frontend não é controle de segurança suficiente.

### Information Disclosure

A API lida com PII, dados de cobrança, tokens operacionais e backups completos. Respostas de configuração, relatórios, dashboards, históricos, backups e links PIX devem ser minimizadas e autenticadas de acordo com o escopo correto. Segredos como `whatsappToken` nunca devem ser retornados a usuários sem privilégio administrativo explícito.

### Denial of Service

Endpoints públicos e operacionais não podem permitir criação/restauração de backups, importações, sincronizações ou disparos massivos sem autenticação e sem controles adequados. Chamadas que causam alto custo operacional ou reescrevem o banco são especialmente sensíveis.

### Elevation of Privilege

O boundary `usuario` → `admin` é central para este sistema. Rotas administrativas e qualquer rota que permita leitura ou escrita de dados globais devem impor autorização server-side. Falhas em `primeiro acesso`, credenciais padrão e ausência de checks de role transformam um usuário comum ou não autenticado em administrador efetivo do sistema.
