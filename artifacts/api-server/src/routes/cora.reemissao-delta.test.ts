/**
 * Reissuance delta tests using the REAL calcularDetalhesEfetivos.
 *
 * Unlike cora.emissao.test.ts (which mocks infinitepay.js to a fixed value),
 * these tests exercise the full percentage-based interest/fine calculation so
 * that a regression in jurosMensalPercent / multaPercent interpretation would
 * actually fail a test.
 *
 * Covered cases:
 *   A. Percentage-based juros → delta > 0 (new value higher than prior Cora amount)
 *   B. Percentage-based juros → delta = 0 (new value equals prior Cora amount)
 *   C. Percentage-based multa → value sent to emitirBoleto is correct
 *   D. Both multa% and juros% combined → correct sum
 *   E. Cora query failure → valorAnterior=null, reemissão still proceeds
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state
// ---------------------------------------------------------------------------

const { dbState2, coraMocks2 } = vi.hoisted(() => {
  const dbState2: {
    fatura: Record<string, unknown> | null;
    claimRows: Array<{ id: number }>;
    claimCallCount: number;
    updateResult: Record<string, unknown> | null;
    selectCallIdx: number;
  } = {
    fatura: null,
    claimRows: [{ id: 1 }],
    claimCallCount: 0,
    updateResult: null,
    selectCallIdx: 0,
  };

  const coraMocks2 = {
    isCoraConfigured: vi.fn(() => true),
    isStatusCancelado: vi.fn((s: string | null | undefined) => {
      const v = (s ?? "").toUpperCase();
      return v === "CANCELLED" || v === "CANCELED";
    }),
    emitirBoleto: vi.fn(async (args: { valor: number }) => ({
      id: "nova-invoice-delta",
      status: "ISSUED",
      boletoUrl: "https://boleto.cora.com.br/delta.pdf",
      barcode: "1234",
      pixQrCode: null,
      ourNumber: "00001",
      // Echo the valor so assertions can inspect it
      _valorPassado: args.valor,
    })),
    consultarBoleto: vi.fn(async () => ({
      status: "CANCELLED",
      totalAmount: 100.0,
    })),
    cancelarBoleto: vi.fn(async () => {}),
    getAmbiente: vi.fn(() => "stage"),
    getCoraDiagnostico: vi.fn(() => null),
    registrarWebhook: vi.fn(async () => ({ endpointId: "", notifications: [] })),
    listarWebhooks: vi.fn(async () => []),
    listarCoraInvoicesComDetalhes: vi.fn(async () => []),
  };

  return { dbState2, coraMocks2 };
});

// ---------------------------------------------------------------------------
// Mocks — NOTE: ../services/infinitepay.js is NOT mocked so the real
// calcularDetalhesEfetivos runs.
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => {
  const faturasTable = {};
  const clientesTable = {};
  const configuracoesTable = {};

  const db = {
    select: () => ({
      from: () => ({
        where: () => {
          const callN = dbState2.selectCallIdx++;
          // Call 0 → fatura, call 1+ → cliente (returns empty → nome = Desconhecido)
          if (callN > 0) return Promise.resolve([]);
          return Promise.resolve(dbState2.fatura ? [dbState2.fatura] : []);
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
                const idx = dbState2.claimCallCount++;
                return Promise.resolve(
                  idx < dbState2.claimRows.length ? [dbState2.claimRows[idx]!] : []
                );
              }
              return Promise.resolve(dbState2.updateResult ? [dbState2.updateResult] : []);
            },
          }),
        };
      },
    }),
  };

  return { db, faturasTable, clientesTable, configuracoesTable };
});

vi.mock("../services/cora.js", () => coraMocks2);

vi.mock("../middleware.js", () => ({
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock("../lib/pix-cora-helper.js", () => ({
  criarOuAtualizarPixCoraLink: vi.fn(async () => "https://pix.example.com/link"),
}));

vi.mock("../lib/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// ---------------------------------------------------------------------------
// Test app
// ---------------------------------------------------------------------------

import express from "express";
import request from "supertest";
import coraRouter from "./cora.js";

function vencimentoHaDias(dias: number): string {
  const vencimento = new Date();
  vencimento.setHours(0, 0, 0, 0);
  vencimento.setDate(vencimento.getDate() - dias);
  const ano = vencimento.getFullYear();
  const mes = String(vencimento.getMonth() + 1).padStart(2, "0");
  const dia = String(vencimento.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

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

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();

  coraMocks2.isStatusCancelado.mockImplementation((s: string | null | undefined) => {
    const v = (s ?? "").toUpperCase();
    return v === "CANCELLED" || v === "CANCELED";
  });
  coraMocks2.isCoraConfigured.mockReturnValue(true);
  coraMocks2.emitirBoleto.mockImplementation(async (args: { valor: number }) => ({
    id: "nova-invoice-delta",
    status: "ISSUED",
    boletoUrl: "https://boleto.cora.com.br/delta.pdf",
    barcode: "1234",
    pixQrCode: null,
    ourNumber: "00001",
    _valorPassado: args.valor,
  }));
  coraMocks2.consultarBoleto.mockResolvedValue({ status: "CANCELLED", totalAmount: 100.0 });

  dbState2.claimRows = [{ id: 1 }];
  dbState2.claimCallCount = 0;
  dbState2.updateResult = { id: 1, coraInvoiceId: "nova-invoice-delta", coraStatus: "ISSUED" };
  dbState2.selectCallIdx = 0;
  dbState2.fatura = null;
});

// ---------------------------------------------------------------------------
// Tests using real calcularDetalhesEfetivos
// ---------------------------------------------------------------------------

describe("Reemissão — delta de valor com calcularDetalhesEfetivos real", () => {
  it("(A) jurosMensalPercent 2% sobre R$200 → emitirBoleto chamado com R$204 e deltaValor=4", async () => {
    // Com 30 dias: base=200, jurosMensalPercent=2 → juros=4 → efetivo=204
    // valorAnterior da Cora = 200 → delta = 4
    dbState2.fatura = {
      id: 100, clienteId: 10,
      coraInvoiceId: "invoice-antiga-100", coraStatus: "CANCELLED",
      valor: "200.00",
      vencimento: vencimentoHaDias(30),
      jurosMensalPercent: "2",
      multaR: null, multaPercent: null,
      descontoR: null, abatimentoR: null, acrescimoR: null,
      descricao: "Fatura juros%", linkPagamento: null,
    };
    coraMocks2.consultarBoleto.mockResolvedValueOnce({ status: "CANCELLED", totalAmount: 200.0 });

    const res = await request(buildApp()).post("/cora/faturas/100/emitir");

    expect(res.status).toBe(200);
    // emitirBoleto deve ter recebido o valor efetivo calculado com juros embutidos
    expect(coraMocks2.emitirBoleto).toHaveBeenCalledWith(
      expect.objectContaining({ valor: 204 })
    );
    // Resposta deve incluir o delta correto
    expect(res.body.reemissao).toMatchObject({
      valorAnterior: 200,
      valorNovo: 204,
      deltaValor: 4,
    });
    // Juros embutidos → Cora não deve cobrar encargos automáticos
    expect(coraMocks2.emitirBoleto).toHaveBeenCalledWith(
      expect.objectContaining({ desabilitarEncargosAutomaticos: true })
    );
  });

  it("(B) jurosMensalPercent 2% sobre R$200 → delta = 0 quando valorAnterior Cora já era R$204", async () => {
    // Mesma fatura que (A), mas o boleto anterior já tinha valor R$204
    // (ex: reemissão de um boleto que já tinha juros embutidos)
    dbState2.fatura = {
      id: 101, clienteId: 10,
      coraInvoiceId: "invoice-antiga-101", coraStatus: "CANCELLED",
      valor: "200.00",
      vencimento: vencimentoHaDias(30),
      jurosMensalPercent: "2",
      multaR: null, multaPercent: null,
      descontoR: null, abatimentoR: null, acrescimoR: null,
      descricao: "Fatura delta zero", linkPagamento: null,
    };
    // Boleto anterior também tinha juros embutidos → mesmo valor
    coraMocks2.consultarBoleto.mockResolvedValueOnce({ status: "CANCELLED", totalAmount: 204.0 });

    const res = await request(buildApp()).post("/cora/faturas/101/emitir");

    expect(res.status).toBe(200);
    expect(coraMocks2.emitirBoleto).toHaveBeenCalledWith(
      expect.objectContaining({ valor: 204 })
    );
    expect(res.body.reemissao).toMatchObject({
      valorAnterior: 204,
      valorNovo: 204,
      deltaValor: 0,
    });
  });

  it("(C) multaPercent 5% sobre R$100 → emitirBoleto chamado com R$105", async () => {
    dbState2.fatura = {
      id: 102, clienteId: 10,
      coraInvoiceId: "invoice-antiga-102", coraStatus: "CANCELLED",
      valor: "100.00",
      vencimento: vencimentoHaDias(30),
      multaPercent: "5",
      jurosR: null, jurosMensalPercent: null,
      descontoR: null, abatimentoR: null, acrescimoR: null,
      descricao: "Fatura multa%", linkPagamento: null,
    };
    coraMocks2.consultarBoleto.mockResolvedValueOnce({ status: "CANCELLED", totalAmount: 100.0 });

    const res = await request(buildApp()).post("/cora/faturas/102/emitir");

    expect(res.status).toBe(200);
    expect(coraMocks2.emitirBoleto).toHaveBeenCalledWith(
      expect.objectContaining({ valor: 105 })
    );
    expect(res.body.reemissao).toMatchObject({
      valorAnterior: 100,
      valorNovo: 105,
      deltaValor: 5,
    });
  });

  it("(D) multaPercent 2% + jurosMensalPercent 1% sobre R$300 → emitirBoleto com R$309", async () => {
    // Com 30 dias: multa = 300 * 2/100 = 6, juros = 300 * 1/100 = 3, efetivo = 309
    dbState2.fatura = {
      id: 103, clienteId: 10,
      coraInvoiceId: "invoice-antiga-103", coraStatus: "CANCELLED",
      valor: "300.00",
      vencimento: vencimentoHaDias(30),
      multaPercent: "2",
      jurosMensalPercent: "1",
      multaR: null, jurosR: null,
      descontoR: null, abatimentoR: null, acrescimoR: null,
      descricao: "Fatura multa+juros%", linkPagamento: null,
    };
    coraMocks2.consultarBoleto.mockResolvedValueOnce({ status: "CANCELLED", totalAmount: 300.0 });

    const res = await request(buildApp()).post("/cora/faturas/103/emitir");

    expect(res.status).toBe(200);
    expect(coraMocks2.emitirBoleto).toHaveBeenCalledWith(
      expect.objectContaining({ valor: 309 })
    );
    expect(res.body.reemissao).toMatchObject({
      valorAnterior: 300,
      valorNovo: 309,
      deltaValor: 9,
    });
  });

  it("(E) quando consultarBoleto falha, reemissão prossegue com valorAnterior=null e deltaValor=null", async () => {
    // jurosMensalPercent definido → efetivo deve ser calculado corretamente apesar da falha
    dbState2.fatura = {
      id: 104, clienteId: 10,
      coraInvoiceId: "invoice-antiga-104", coraStatus: "CANCELLED",
      valor: "150.00",
      vencimento: vencimentoHaDias(30),
      jurosMensalPercent: "2",
      multaR: null, multaPercent: null,
      descontoR: null, abatimentoR: null, acrescimoR: null,
      descricao: "Fatura query failure", linkPagamento: null,
    };
    // Simula falha ao consultar o boleto anterior na Cora
    coraMocks2.consultarBoleto.mockRejectedValueOnce(new Error("timeout"));

    const res = await request(buildApp()).post("/cora/faturas/104/emitir");

    expect(res.status).toBe(200);
    // Mesmo sem o valor anterior, emite com o valor calculado corretamente
    // Com 30 dias: base=150, juros=150*2/100=3, efetivo=153
    expect(coraMocks2.emitirBoleto).toHaveBeenCalledWith(
      expect.objectContaining({ valor: 153 })
    );
    expect(res.body.reemissao).toMatchObject({
      valorAnterior: null,
      deltaValor: null,
      valorNovo: 153,
    });
  });
});
