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

## Próximo passo (pendente)

Configurar o **webhook de baixa automática** no portal da Cora:

1. Acesse o portal CoraPro → Configurações → API / Webhooks
2. Adicione a URL: `https://SEU-DOMINIO.replit.app/api/cora/webhook`
3. Selecione o evento: `invoice.paid` (e `invoice.compensated` se disponível)
4. Salve — a partir daí, quando um boleto for pago, a fatura no CobraWhats é marcada como **pago** automaticamente

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
