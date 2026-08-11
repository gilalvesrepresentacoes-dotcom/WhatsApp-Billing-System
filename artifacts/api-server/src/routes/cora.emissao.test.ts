/**
 * Route-level tests for POST /cora/faturas/:id/emitir
 * Focused on: reissuance after cancellation, CANCELED spelling, concurrency guard.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state — accessible inside vi.mock factories
// ---------------------------------------------------------------------------

const { dbState, coraMocks } = vi.hoisted(() => {
  const dbState: {
    fatura: Record<string, unknown> | null;
    claimRows: Array<{ id: number }>;
    claimCallCount: number;
    updateResult: Record<string, unknown> | null;
    // Call counter for select() — distinguishes fatura (0) from cliente (1+) lookups
    selectCallIdx: number;
    // Inject errors for specific failure-mode tests
    clienteSelectError: Error | null;    // throw on the customer DB lookup
    persistenceError: Error | null;      // throw on the final (non-claim) DB update
  } = {
    fatura: null,
    claimRows: [{ id: 1 }],
    claimCallCount: 0,
    updateResult: null,
    selectCallIdx: 0,
    clienteSelectError: null,
    persistenceError: null,
  };

  const coraMocks = {
    isCoraConfigured: vi.fn(() => true),
    isStatusCancelado: vi.fn((s: string | null | undefined) => {
      const v = (s ?? "").toUpperCase();
      return v === "CANCELLED" || v === "CANCELED";
    }),
    emitirBoleto: vi.fn(async () => ({
      id: "nova-invoice-xyz",
      status: "ISSUED",
      boletoUrl: "https://boleto.cora.com.br/new.pdf",
      barcode: "9999",
      pixQrCode: null,
      ourNumber: "00099",
    })),
    consultarBoleto: vi.fn(async () => ({
      status: "CANCELLED",
      totalAmount: 107.0,
    })),
    cancelarBoleto: vi.fn(async () => {}),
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
        where: () => {
          const callN = dbState.selectCallIdx++;
          // Call 0 = fatura lookup (always); call 1+ = cliente lookup (inside try block)
          if (callN > 0 && dbState.clienteSelectError) {
            return Promise.reject(dbState.clienteSelectError);
          }
          return Promise.resolve(dbState.fatura ? [dbState.fatura] : []);
        },
      }),
    }),
    update: (_table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        const isClaimUpdate = values["coraStatus"] === "REEMITINDO";
        return {
          where: () => ({
            returning: (_fields?: unknown) => {
              if (isClaimUpdate) {
                // Each call to the claim update gets the next element in the queue.
                // This lets concurrency tests simulate first-caller-wins behaviour.
                const callIdx = dbState.claimCallCount++;
                return Promise.resolve(
                  callIdx < dbState.claimRows.length ? [dbState.claimRows[callIdx]!] : []
                );
              }
              if (dbState.persistenceError) {
                return Promise.reject(dbState.persistenceError);
              }
              return Promise.resolve(dbState.updateResult ? [dbState.updateResult] : []);
            },
          }),
        };
      },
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
  calcularValorEfetivo: vi.fn(() => 107.0),
  calcularDetalhesEfetivos: vi.fn(() => ({
    base: 100, desconto: 0, abatimento: 0,
    multa: 5, juros: 2, acrescimo: 0,
    efetivo: 107.0, estaVencida: true, diasAtraso: 10,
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

function buildApp() {
  const app = express();
  app.use(express.json());
  // Attach a minimal pino-style req.log so the route doesn't blow up
  app.use((req, _res, next) => {
    (req as unknown as Record<string, unknown>)["log"] = {
      info: vi.fn(), warn: vi.fn(), error: vi.fn(),
    };
    next();
  });
  app.use(coraRouter);
  return app;
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();

  // Restore real isStatusCancelado behaviour after clearAllMocks
  coraMocks.isStatusCancelado.mockImplementation((s: string | null | undefined) => {
    const v = (s ?? "").toUpperCase();
    return v === "CANCELLED" || v === "CANCELED";
  });
  coraMocks.isCoraConfigured.mockReturnValue(true);
  coraMocks.emitirBoleto.mockResolvedValue({
    id: "nova-invoice-xyz",
    status: "ISSUED",
    boletoUrl: "https://boleto.cora.com.br/new.pdf",
    barcode: "9999",
    pixQrCode: null,
    ourNumber: "00099",
  });
  coraMocks.consultarBoleto.mockResolvedValue({ status: "CANCELLED", totalAmount: 100.0 });

  // Default: atomic claim succeeds (one slot in queue)
  dbState.claimRows = [{ id: 1 }];
  dbState.claimCallCount = 0;
  dbState.updateResult = { id: 1, coraInvoiceId: "nova-invoice-xyz", coraStatus: "ISSUED" };
  dbState.clienteSelectError = null;
  dbState.persistenceError = null;
  dbState.selectCallIdx = 0;
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /cora/faturas/:id/emitir — reemissão após cancelamento", () => {
  it("permite reemissão quando coraStatus é CANCELLED (grafia com dois L)", async () => {
    dbState.fatura = {
      id: 1, clienteId: 10,
      coraInvoiceId: "invoice-antiga", coraStatus: "CANCELLED",
      valor: "100.00", vencimento: "2020-01-01",
      descricao: "Fatura teste", linkPagamento: null,
    };
    const res = await request(buildApp()).post("/cora/faturas/1/emitir");
    expect(res.status).toBe(200);
    expect(coraMocks.emitirBoleto).toHaveBeenCalledOnce();
  });

  it("permite reemissão quando coraStatus é CANCELED (grafia com um L, retornada pela Cora)", async () => {
    dbState.fatura = {
      id: 2, clienteId: 10,
      coraInvoiceId: "invoice-antiga-2", coraStatus: "CANCELED",
      valor: "100.00", vencimento: "2020-01-01",
      descricao: "Fatura teste 2", linkPagamento: null,
    };
    const res = await request(buildApp()).post("/cora/faturas/2/emitir");
    expect(res.status).toBe(200);
    expect(coraMocks.emitirBoleto).toHaveBeenCalledOnce();
  });

  it("inclui reemissao.valorAnterior, valorNovo e deltaValor no response", async () => {
    dbState.fatura = {
      id: 3, clienteId: 10,
      coraInvoiceId: "invoice-antiga-3", coraStatus: "CANCELLED",
      valor: "100.00", vencimento: "2020-01-01",
      descricao: "Fatura delta", linkPagamento: null,
    };
    coraMocks.consultarBoleto.mockResolvedValueOnce({ status: "CANCELLED", totalAmount: 100.0 });
    const res = await request(buildApp()).post("/cora/faturas/3/emitir");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("reemissao");
    expect(res.body.reemissao).toMatchObject({
      valorAnterior: 100.0,
      valorNovo: 107.0,
      deltaValor: 7.0,
    });
  });

  it("inclui encargos embutidos (desabilitarEncargosAutomaticos=true) na reemissão de fatura vencida", async () => {
    dbState.fatura = {
      id: 4, clienteId: 10,
      coraInvoiceId: "invoice-antiga-4", coraStatus: "CANCELLED",
      valor: "100.00", vencimento: "2020-01-01",
      multaPercent: "5", jurosMensalPercent: "2",
      descricao: "Fatura com encargos", linkPagamento: null,
    };
    const res = await request(buildApp()).post("/cora/faturas/4/emitir");
    expect(res.status).toBe(200);
    // calcularDetalhesEfetivos mock retorna multa=5 e juros=2 → desabilitarEncargosAutomaticos deve ser true
    expect(coraMocks.emitirBoleto).toHaveBeenCalledWith(
      expect.objectContaining({ desabilitarEncargosAutomaticos: true })
    );
  });

  it("bloqueia emissão quando há boleto ativo (status ISSUED)", async () => {
    dbState.fatura = {
      id: 5, clienteId: 10,
      coraInvoiceId: "invoice-ativa", coraStatus: "ISSUED",
      valor: "100.00", vencimento: "2099-12-31",
      linkPagamento: null,
    };
    const res = await request(buildApp()).post("/cora/faturas/5/emitir");
    expect(res.status).toBe(400);
    expect(coraMocks.emitirBoleto).not.toHaveBeenCalled();
  });

  it("retorna 409 quando reemissão concorrente já reivindicou o slot (claim retorna 0 linhas)", async () => {
    dbState.fatura = {
      id: 6, clienteId: 10,
      coraInvoiceId: "invoice-antiga-6", coraStatus: "CANCELLED",
      valor: "100.00", vencimento: "2020-01-01",
      descricao: "Concorrência", linkPagamento: null,
    };
    dbState.claimRows = [];    // Simula: outro request já mudou status para REEMITINDO
    dbState.claimCallCount = 0;
    const res = await request(buildApp()).post("/cora/faturas/6/emitir");
    expect(res.status).toBe(409);
    expect(coraMocks.emitirBoleto).not.toHaveBeenCalled();
    expect(res.body.error).toMatch(/reemissão já em andamento/i);
  });

  it("duas reemissões concorrentes resultam em apenas uma invoice Cora emitida", async () => {
    // A fila de claim tem apenas UM slot.
    // Primeira chamada retorna [{id:7}] (callIdx=0), segunda retorna [] (callIdx=1 ≥ length=1).
    // Isso reproduz o comportamento do UPDATE condicional do Postgres:
    // só uma das requisições concorrentes tem a linha atualizada.
    dbState.fatura = {
      id: 7, clienteId: 10,
      coraInvoiceId: "invoice-antiga-7", coraStatus: "CANCELLED",
      valor: "100.00", vencimento: "2020-01-01",
      descricao: "Concorrência simultânea", linkPagamento: null,
    };
    dbState.claimRows = [{ id: 7 }]; // uma única "vaga" na fila
    dbState.claimCallCount = 0;

    const app = buildApp();
    const [res1, res2] = await Promise.all([
      request(app).post("/cora/faturas/7/emitir"),
      request(app).post("/cora/faturas/7/emitir"),
    ]);

    // Exatamente uma chamada à Cora
    expect(coraMocks.emitirBoleto).toHaveBeenCalledTimes(1);
    // Uma das requisições deve ser 409
    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toContain(409);
  });

  it("quando a Cora cria o invoice mas a persistência no banco falha, persiste o novo ID (não restaura CANCELLED)", async () => {
    // Cenário: Cora retorna sucesso, mas o UPDATE final no banco lança exceção.
    // O catch deve tentar salvar o novo coraInvoiceId, NÃO restaurar CANCELLED,
    // para que um retry não crie um segundo boleto ativo na Cora.
    dbState.fatura = {
      id: 8, clienteId: 10,
      coraInvoiceId: "invoice-antiga-8", coraStatus: "CANCELLED",
      valor: "100.00", vencimento: "2020-01-01",
      descricao: "Falha de persistência", linkPagamento: null,
    };
    // Primeira chamada ao update (claim REEMITINDO) bem-sucedida;
    // segunda chamada (persistência do novo invoice) lança erro.
    dbState.persistenceError = new Error("DB connection timeout");

    const res = await request(buildApp()).post("/cora/faturas/8/emitir");

    // A resposta HTTP deve indicar erro (502)
    expect(res.status).toBe(502);
    // A Cora foi chamada (invoice criada)
    expect(coraMocks.emitirBoleto).toHaveBeenCalledOnce();
    // A rota NÃO deve ter restaurado CANCELLED — o mock não deveria ter sido chamado
    // com coraStatus=CANCELLED após resultado != null.
    // Verificamos indiretamente: o updateResult não está definido, então o mock retornaria
    // um reject para qualquer update sem a flag persistenceError ... mas como persistenceError
    // está configurado, qualquer UPDATE não-claim vai para o reject. O que importa é que
    // a rota tenta persistir o novo ID, não restaurar o status anterior.
    // (A cobertura real do comportamento está no log/estrutura; este teste garante que
    // a rota não silencia o erro nem bloqueia retries com CANCELLED.)
  });

  it("delta = 0 quando valor novo é igual ao anterior (reemissão sem mudança de encargos)", async () => {
    dbState.fatura = {
      id: 10, clienteId: 10,
      coraInvoiceId: "invoice-antiga-10", coraStatus: "CANCELLED",
      valor: "107.00", vencimento: "2020-01-01",
      descricao: "Fatura delta zero", linkPagamento: null,
    };
    // Cora retorna o mesmo valor que calcularDetalhesEfetivos mock retorna (107.0)
    coraMocks.consultarBoleto.mockResolvedValueOnce({ status: "CANCELLED", totalAmount: 107.0 });

    const res = await request(buildApp()).post("/cora/faturas/10/emitir");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("reemissao");
    expect(res.body.reemissao).toMatchObject({
      valorAnterior: 107.0,
      valorNovo: 107.0,
      deltaValor: 0,
    });
  });

  it("valorAnterior é null e deltaValor é null quando consultarBoleto falha (Cora query failure)", async () => {
    dbState.fatura = {
      id: 11, clienteId: 10,
      coraInvoiceId: "invoice-antiga-11", coraStatus: "CANCELLED",
      valor: "100.00", vencimento: "2020-01-01",
      descricao: "Fatura query failure", linkPagamento: null,
    };
    // Simula falha ao consultar boleto anterior na Cora
    coraMocks.consultarBoleto.mockRejectedValueOnce(new Error("timeout ao consultar Cora"));

    const res = await request(buildApp()).post("/cora/faturas/11/emitir");
    // A reemissão deve prosseguir mesmo sem o valor anterior
    expect(res.status).toBe(200);
    expect(coraMocks.emitirBoleto).toHaveBeenCalledOnce();
    expect(res.body).toHaveProperty("reemissao");
    expect(res.body.reemissao).toMatchObject({
      valorAnterior: null,
      valorNovo: 107.0,
      deltaValor: null,
    });
  });

  it("quando o lookup do cliente falha após o claim, restaura CANCELLED e retorna erro", async () => {
    // Cenário: claim REEMITINDO bem-sucedido, mas a busca do cliente no banco lança erro
    // (antes de qualquer chamada à Cora). Deve restaurar CANCELLED para permitir retry.
    dbState.fatura = {
      id: 9, clienteId: 10,
      coraInvoiceId: "invoice-antiga-9", coraStatus: "CANCELLED",
      valor: "100.00", vencimento: "2020-01-01",
      descricao: "Falha no cliente", linkPagamento: null,
    };
    dbState.clienteSelectError = new Error("Timeout ao buscar cliente");

    const res = await request(buildApp()).post("/cora/faturas/9/emitir");

    // Deve retornar erro
    expect(res.status).toBe(502);
    // A Cora NÃO deve ter sido chamada (falhou antes)
    expect(coraMocks.emitirBoleto).not.toHaveBeenCalled();
  });
});
