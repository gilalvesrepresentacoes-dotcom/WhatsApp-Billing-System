# CobraWhats

Sistema brasileiro de cobrança e gestão de faturas com automação de mensagens via WhatsApp.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- DB schema: `lib/db/src/schema/` (faturas.ts, clientes.ts, configuracoes.ts, …)
- API contract: `lib/api-spec/openapi.yaml` (source of truth for all endpoints)
- Generated hooks: `lib/api-client-react/src/generated/api.ts`
- Generated Zod schemas: `lib/api-zod/src/generated/`
- API server routes: `artifacts/api-server/src/routes/`
- Cora service: `artifacts/api-server/src/services/cora.ts`
- Frontend pages: `artifacts/cobrawhats/src/pages/`

## Architecture decisions

- **Contract-first API**: OpenAPI spec → Orval generates React Query hooks + Zod schemas. Run codegen after any spec change.
- **Cora mTLS via Node built-in `https`**: No extra HTTP library dependencies — uses `https.Agent({ cert, key })` directly to satisfy mTLS requirements.
- **Cora token caching**: Access token is cached in memory with `expires_at` guard (60s buffer). No DB storage needed.
- **Auto-emit non-blocking**: Boleto emission after fatura creation is awaited inside a try/catch that only logs on failure — the fatura is always created regardless of Cora status.
- **Webhook baixa automática**: `POST /api/cora/webhook` handles `invoice.paid` and `invoice.compensated` events and marks the fatura as `pago` automatically.

## Product

- Gerenciamento de clientes e faturas com status dinâmico (pendente/atrasado/pago)
- Cobrança Ativa: sugestão automática do tipo de mensagem WhatsApp por critério de atraso
- Templates customizáveis por tipo de mensagem com variáveis dinâmicas
- Extrator PIX com link público de pagamento
- Integração Banco Cora: emissão automática de boleto/PIX ao criar fatura, baixa automática via webhook, cancelamento automático ao excluir fatura
- Backup automático agendado com retenção configurável
- Multi-usuário com roles admin/viewer

## User preferences

- Responder **sempre em português** em todas as interações.

## Cora Integration

Secrets required (environment variables):
- `CORA_CLIENT_ID` — Client ID da conta CoraPro
- `CORA_CERTIFICATE` — Conteúdo do certificado mTLS em PEM (pode conter `\n` literais que serão substituídos por quebras de linha)
- `CORA_PRIVATE_KEY` — Conteúdo da chave privada em PEM (idem)
- `CORA_AMBIENTE` — `producao` (padrão) ou `stage` (para testes)

Endpoints:
- `GET /api/cora/status` — verifica se as credenciais estão configuradas
- `POST /api/cora/webhook` — webhook público para baixa automática (configure no portal Cora)
- `POST /api/cora/faturas/:id/emitir` — emite boleto manualmente
- `POST /api/cora/faturas/:id/cancelar` — cancela boleto
- `POST /api/cora/faturas/:id/consultar` — consulta status na Cora

## Gotchas

- Sempre rodar `pnpm --filter @workspace/api-spec run codegen` após alterar `openapi.yaml` — os hooks e schemas gerados devem estar sincronizados
- `pnpm run typecheck` deve ser o árbitro final sobre erros de tipo (não o editor LSP)
- O PEM do certificado/chave Cora armazenado em env var com `\n` literais é convertido automaticamente em quebras de linha reais pelo serviço Cora

## Cora — payment_terms verificado

**Status (verificado em 2026-08-08 em produção):** A Cora **aceita** `payment_terms` com `fine.amount=0` e `interest.amount=0` no payload de criação de boleto (POST `/v2/invoices`). Retorna HTTP 200 com sucesso.

Comportamento observado na resposta:
- `payment_terms.fine` e `payment_terms.interest` retornam como `null` (Cora normaliza amount=0 → sem encargo configurado)
- Isso é o comportamento correto: significa que multa/juros não serão cobrados automaticamente

O campo `desabilitarEncargosAutomaticos: true` em `emitirBoleto()` (cora.ts) está correto para uso em produção.

Notas adicionais:
- **Valor mínimo de serviço**: 500 centavos (R$ 5,00) — Cora rejeita `services[0].amount < 500`
- **Stage vs Produção**: Credenciais mTLS são separadas por ambiente; credenciais de produção não funcionam no host stage
- **Invoice de teste**: `inv_q1hchmzITHunEKqU1m5EkQ` foi criado em produção para este teste (R$5, CPF 111.444.777-35, code `test-pt-mskbqtac`). Cancelar manualmente no painel Cora se desejado.

## Cora API — Paths descobertos por tentativa (Integração Direta)

**Host mTLS** (todas as chamadas): `matls-clients.api.cora.com.br` (prod) / `matls-clients.api.stage.cora.com.br` (stage)

| Operação | Método | Path |
|---|---|---|
| Obter token | POST | `/token` |
| Emitir boleto | POST | `/v2/invoices` |
| Cancelar boleto | POST | `/v2/invoices/{id}/cancel` |
| Consultar boleto | GET | `/v2/invoices/{id}` |
| Registrar webhook | POST | `/endpoints/` ← sem `/v2/`! |
| Listar webhooks | GET | `/endpoints/` ← sem `/v2/`! |

**Atenção**: `/v2/endpoints` retorna 404 nesse host — o path correto é `/endpoints/` (sem prefixo de versão).
O host `api.cora.com.br` (sem `matls-clients.`) rejeita tokens obtidos via mTLS com `access_denied`.

## PedidoOk Integration

Sistema de gestão de pedidos integrado ao CobraWhats.

Secrets required:
- `PEDIDOOK_API_TOKEN` — `token_pedidook` da conta PedidoOk (obtido em Integrações → selecione o parceiro → Configurar integração)
- `PEDIDOOK_TOKEN_PARCEIRO` — `token_parceiro` recebido por e-mail ao se registrar como parceiro em pedidook.com.br/api

**Atenção**: Os dois tokens devem ser passados como HTTP headers (`token_pedidook` e `token_parceiro`). O `token_parceiro` é exclusivo para parceiros/desenvolvedores registrados. A integração precisa estar habilitada no painel PedidoOk (Integrações → selecionar parceiro → habilitar).

Endpoints:
- `GET /api/pedidook/status` — verifica configuração e retorna contadores de registros sincronizados
- `POST /api/pedidook/sync` — dispara sincronização manual (importa clientes + pedidos com deduplicação)

Funcionalidades:
- Importação de clientes do PedidoOk → clientes CobraWhats (dedup por `pedidook_cliente_id`)
- Importação de pedidos do PedidoOk → faturas CobraWhats (dedup por `pedidook_pedido_id`)
- **Filtro de faturamento**: apenas pedidos com campo `faturamento` preenchido (NF-e emitida) são importados como faturas — pedidos em aberto/não confirmados são ignorados
- Botão "Sincronizar Agora" na página Configurações → card "Integração PedidoOk"
- Mapeamento de status: pago/baixado/liquidado/quitado/recebido/concluido/entregue → pago | cancelado/vencido/inadimplente/devolvido → atrasado | faturado/aprovado/pendente/em andamento → pendente
- **ATENÇÃO**: "Faturado" no PedidoOk = NF-e emitida, NÃO pago. Não mapear para "pago".

## InfinitePay Integration

Links de pagamento PIX (gratuito) + cartão de crédito (até 12x) com baixa automática via webhook.

Env var required:
- `INFINITEPAY_HANDLE` — InfiniteTag (handle/username) da conta InfinitePay (sem o $). Também pode ser salvo via Configurações UI no campo "InfiniteTag".

Endpoints:
- `GET /api/infinitepay/status` — verifica se o handle está configurado
- `POST /api/infinitepay/faturas/:id/emitir` — gera link de pagamento para a fatura; salva em `infinitepay_link`, `infinitepay_order_nsu`, `infinitepay_slug` e atualiza `link_pagamento`
- `POST /api/infinitepay/webhook` — webhook público para baixa automática (configure no painel InfinitePay)

Funcionalidades:
- Botão "Gerar link InfinitePay (PIX/Cartão)" no dropdown ⋮ de cada fatura
- Link gerado é copiado automaticamente para o clipboard
- Baixa automática: ao receber webhook, fatura é marcada como `pago` com `data_pagamento` e `infinitepay_status`
- Emissão automática na criação de fatura (toggle "Emissão Automática" nas Configurações)
- Link InfinitePay tem prioridade sobre `link_pagamento` em todas as mensagens WhatsApp (`{link}` nos templates)
- Card "Integração InfinitePay" na página Configurações com URL do webhook para copiar

DB fields adicionados em `faturas`:
- `infinitepay_link` — URL do link de pagamento
- `infinitepay_order_nsu` — NSU único para matching no webhook
- `infinitepay_slug` — slug da fatura na InfinitePay
- `infinitepay_status` — status ("emitido", capture_method do webhook)

DB fields adicionados em `configuracoes`:
- `infinitepay_handle` — InfiniteTag salva no banco (fallback ao env var)
- `infinitepay_auto_emitir` — emissão automática ao criar fatura

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
