/**
 * Route-level tests for POST /cora/webhook
 * Covers: pagamento confirmado (PAID), status não confirmado (ignorar),
 * e falha na consulta à Cora (não marcar como pago).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state — accessible inside vi.mock factories
// ---------------------------------------------------------------------------

const { dbState, coraMocks } = vi.hoisted(() => {
  const dbState: {
    fatura: Record<string, unknown> | null;
    updateCalled: boolean;
    updateValues: Record<string, unknown> | null;
  } = {
    fatura: null,
    updateCalled: false,
    updateValues: null,
  };

  const coraMocks = {
    // No inline implementation — keeps return type generic so partial objects typecheck in tests.
    // Default resolved value is configured in beforeEach.
    consultarBoleto: vi.fn(),
    isCoraConfigured: vi.fn(() => true),
    isStatusCancelado: vi.fn(() => false),
    emitirBoleto: vi.fn(),
    cancelarBoleto: vi.fn(),
    getAmbiente: vi.fn(() => "stage"),
    getCoraDiagnostico: vi.fn(() => null),
    registrarWebhook: vi.fn(async () => ({ endpointId: "", notifications: [] })),
    listarWebhooks: vi.fn(async () => []),
    listarCoraInvoicesComDetalhes: vi.fn(async () => []),
  };

  return { dbState, coraMocks };
});

// ---------------------------------------------------------------------------
// Mock @workspace/db
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => {
  const faturasTable = {};
  const clientesTable = {};
  const configuracoesTable = {};

  const db = {
    select: () => ({
      from: () => ({
        where: () => Promise.resolve(dbState.fatura ? [dbState.fatura] : []),
      }),
    }),
    update: (_table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          dbState.updateCalled = true;
          dbState.updateValues = values;
          return Promise.resolve([{ ...dbState.fatura, ...values }]);
        },
      }),
    }),
  };

  return { db, faturasTable, clientesTable, configuracoesTable };
});

// ---------------------------------------------------------------------------
// Mock ../services/cora.js
// ---------------------------------------------------------------------------

vi.mock("../services/cora.js", () => coraMocks);

// ---------------------------------------------------------------------------
// Mock ../services/infinitepay.js
// ---------------------------------------------------------------------------

vi.mock("../services/infinitepay.js", () => ({
  calcularValorEfetivo: vi.fn(() => 100.0),
  calcularDetalhesEfetivos: vi.fn(() => ({
    base: 100, desconto: 0, abatimento: 0,
    multa: 0, juros: 0, acrescimo: 0,
    efetivo: 100.0, estaVencida: false, diasAtraso: 0,
  })),
}));

// ---------------------------------------------------------------------------
// Mock ../middleware.js
// ---------------------------------------------------------------------------

vi.mock("../middleware.js", () => ({
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

// ---------------------------------------------------------------------------
// Mock ../lib/pix-cora-helper.js
// ---------------------------------------------------------------------------

vi.mock("../lib/pix-cora-helper.js", () => ({
  criarOuAtualizarPixCoraLink: vi.fn(async () => "https://pix.example.com/link"),
}));

// ---------------------------------------------------------------------------
// Mock ../lib/logger.js
// ---------------------------------------------------------------------------

vi.mock("../lib/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// ---------------------------------------------------------------------------
// Build test app — imported AFTER mocks
// ---------------------------------------------------------------------------

import express from "express";
import request from "supertest";
import coraRouter from "./cora.js";
import type { CoraInvoiceDetalhes } from "../services/cora.js";

const WEBHOOK_SECRET = "test-secret-abc123";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as Record<string, unknown>)["log"] = {
      info: vi.fn(), warn: vi.fn(), error: vi.fn(),
    };
    next();
  });
  app.use(coraRouter);
  return app;
}

// Helper: send a standard invoice.paid webhook
function sendWebhook(
  app: ReturnType<typeof buildApp>,
  {
    eventType = "invoice.paid",
    invoiceId = "cora-invoice-001",
    secret = WEBHOOK_SECRET,
  }: { eventType?: string; invoiceId?: string; secret?: string } = {}
) {
  return request(app)
    .post("/cora/webhook")
    .set("x-cora-webhook-secret", secret)
    .set("webhook-event-type", eventType)
    .set("webhook-resource-id", invoiceId);
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();

  // Set the webhook secret in the environment
  process.env["CORA_WEBHOOK_SECRET"] = WEBHOOK_SECRET;

  // Default fatura: unpaid, matching the invoiceId
  dbState.fatura = {
    id: 1,
    clienteId: 10,
    coraInvoiceId: "cora-invoice-001",
    coraStatus: "ISSUED",
    status: "pendente",
    valor: "100.00",
    vencimento: "2026-01-15",
    descricao: "Fatura de teste",
  };
  dbState.updateCalled = false;
  dbState.updateValues = null;

  // Default consultarBoleto response: PAID
  coraMocks.consultarBoleto.mockResolvedValue({
    status: "PAID",
    pagoR: 100.0,
    multaR: 0,
    jurosR: 0,
    dataPagamento: new Date("2026-01-15T10:00:00Z"),
    formaPagamento: "PIX",
  });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /cora/webhook — autenticação", () => {
  it("retorna 401 quando CORA_WEBHOOK_SECRET não está configurado", async () => {
    delete process.env["CORA_WEBHOOK_SECRET"];
    const res = await sendWebhook(buildApp());
    expect(res.status).toBe(401);
    expect(dbState.updateCalled).toBe(false);
  });

  it("retorna 401 quando o segredo enviado é incorreto", async () => {
    const res = await sendWebhook(buildApp(), { secret: "wrong-secret" });
    expect(res.status).toBe(401);
    expect(dbState.updateCalled).toBe(false);
  });

  it("retorna 401 quando o header x-cora-webhook-secret está ausente", async () => {
    const res = await request(buildApp())
      .post("/cora/webhook")
      .set("webhook-event-type", "invoice.paid")
      .set("webhook-resource-id", "cora-invoice-001");
    expect(res.status).toBe(401);
    expect(dbState.updateCalled).toBe(false);
  });
});

describe("POST /cora/webhook — invoice.paid com status PAID confirmado pela Cora", () => {
  it("marca a fatura como paga e retorna ok:true", async () => {
    const res = await sendWebhook(buildApp());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(coraMocks.consultarBoleto).toHaveBeenCalledWith("cora-invoice-001");
    expect(dbState.updateCalled).toBe(true);
    expect(dbState.updateValues).toMatchObject({ status: "pago", coraStatus: "PAID" });
  });

  it("marca a fatura como paga quando status Cora é COMPENSATED", async () => {
    coraMocks.consultarBoleto.mockResolvedValue({ status: "COMPENSATED", pagoR: 100, multaR: 0, jurosR: 0 } as CoraInvoiceDetalhes);

    const res = await sendWebhook(buildApp());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(dbState.updateCalled).toBe(true);
    expect(dbState.updateValues).toMatchObject({ status: "pago" });
  });

  it("marca a fatura como paga quando status Cora é SETTLED", async () => {
    coraMocks.consultarBoleto.mockResolvedValue({ status: "SETTLED", pagoR: 100, multaR: 0, jurosR: 0 } as CoraInvoiceDetalhes);

    const res = await sendWebhook(buildApp());

    expect(res.status).toBe(200);
    expect(dbState.updateCalled).toBe(true);
    expect(dbState.updateValues).toMatchObject({ status: "pago" });
  });

  it("persiste pagoR, multaR, jurosR e formaPagamento quando fornecidos pela Cora", async () => {
    coraMocks.consultarBoleto.mockResolvedValue({
      status: "PAID",
      pagoR: 105.50,
      multaR: 3.00,
      jurosR: 2.50,
      dataPagamento: new Date("2026-01-20T14:30:00Z"),
      formaPagamento: "BOLETO",
    });

    await sendWebhook(buildApp());

    expect(dbState.updateValues).toMatchObject({
      status: "pago",
      coraStatus: "PAID",
      pagoR: "105.5",
      multaR: "3",
      jurosR: "2.5",
      formaPagamento: "BOLETO",
    });
  });

  it("não atualiza fatura que já está com status 'pago'", async () => {
    dbState.fatura = { ...dbState.fatura!, status: "pago" };

    await sendWebhook(buildApp());

    // consultarBoleto não deve ser chamado — fatura já está paga
    expect(coraMocks.consultarBoleto).not.toHaveBeenCalled();
    expect(dbState.updateCalled).toBe(false);
  });

  it("retorna ok:true e não atualiza quando a fatura não é encontrada no banco", async () => {
    dbState.fatura = null;

    const res = await sendWebhook(buildApp());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(coraMocks.consultarBoleto).not.toHaveBeenCalled();
    expect(dbState.updateCalled).toBe(false);
  });
});

describe("POST /cora/webhook — invoice.paid mas status Cora não confirma pagamento", () => {
  it("NÃO marca como pago quando status Cora é ISSUED, retorna ok:true", async () => {
    coraMocks.consultarBoleto.mockResolvedValue({ status: "ISSUED" } as CoraInvoiceDetalhes);

    const res = await sendWebhook(buildApp());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(coraMocks.consultarBoleto).toHaveBeenCalledOnce();
    expect(dbState.updateCalled).toBe(false);
  });

  it("NÃO marca como pago quando status Cora é CANCELLED, retorna ok:true", async () => {
    coraMocks.consultarBoleto.mockResolvedValue({ status: "CANCELLED" } as CoraInvoiceDetalhes);

    const res = await sendWebhook(buildApp());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(dbState.updateCalled).toBe(false);
  });

  it("NÃO marca como pago quando status Cora é OVERDUE, retorna ok:true", async () => {
    coraMocks.consultarBoleto.mockResolvedValue({ status: "OVERDUE" } as CoraInvoiceDetalhes);

    const res = await sendWebhook(buildApp());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(dbState.updateCalled).toBe(false);
  });

  it("NÃO marca como pago quando status Cora retorna string vazia, retorna ok:true", async () => {
    coraMocks.consultarBoleto.mockResolvedValue({ status: "" } as CoraInvoiceDetalhes);

    const res = await sendWebhook(buildApp());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(dbState.updateCalled).toBe(false);
  });
});

describe("POST /cora/webhook — falha na consulta à Cora", () => {
  it("NÃO marca a fatura como paga e retorna ok:true quando consultarBoleto lança erro", async () => {
    coraMocks.consultarBoleto.mockRejectedValue(new Error("Timeout ao consultar Cora"));

    const res = await sendWebhook(buildApp());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(coraMocks.consultarBoleto).toHaveBeenCalledOnce();
    // A fatura NÃO deve ser marcada como paga sem confirmação
    expect(dbState.updateCalled).toBe(false);
  });

  it("NÃO marca como pago quando Cora retorna erro de rede (ECONNREFUSED), retorna ok:true", async () => {
    const netError = new Error("connect ECONNREFUSED");
    (netError as NodeJS.ErrnoException).code = "ECONNREFUSED";
    coraMocks.consultarBoleto.mockRejectedValue(netError);

    const res = await sendWebhook(buildApp());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(dbState.updateCalled).toBe(false);
  });
});

describe("POST /cora/webhook — event type invoice.compensated", () => {
  it("também dispara confirmação quando eventType é invoice.compensated com status PAID", async () => {
    const res = await sendWebhook(buildApp(), { eventType: "invoice.compensated" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(coraMocks.consultarBoleto).toHaveBeenCalledOnce();
    expect(dbState.updateCalled).toBe(true);
    expect(dbState.updateValues).toMatchObject({ status: "pago" });
  });
});

describe("POST /cora/webhook — outros eventos", () => {
  it("retorna ok:true sem atualizar o banco para eventos não reconhecidos", async () => {
    const res = await sendWebhook(buildApp(), { eventType: "invoice.created" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(coraMocks.consultarBoleto).not.toHaveBeenCalled();
    expect(dbState.updateCalled).toBe(false);
  });

  it("retorna 400 quando invoice.paid chega sem webhook-resource-id", async () => {
    const res = await request(buildApp())
      .post("/cora/webhook")
      .set("x-cora-webhook-secret", WEBHOOK_SECRET)
      .set("webhook-event-type", "invoice.paid");
    // sem webhook-resource-id

    expect(res.status).toBe(400);
    expect(dbState.updateCalled).toBe(false);
  });
});
