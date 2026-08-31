import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { dbState, infinitepayMocks } = vi.hoisted(() => ({
  dbState: {
    selectResults: [] as Record<string, unknown>[][],
    updates: [] as Record<string, unknown>[],
  },
  infinitepayMocks: {
    consultarPagamentoInfinitepay: vi.fn(),
  },
}));

vi.mock("drizzle-orm", () => ({
  eq: (_column: unknown, value: unknown) => ({ kind: "eq", value }),
  inArray: (_column: unknown, values: unknown[]) => ({ kind: "inArray", values }),
  or: (...conditions: unknown[]) => ({ kind: "or", conditions }),
  sql: Object.assign(
    (_strings: TemplateStringsArray, ...values: unknown[]) => ({ kind: "sql", values }),
    {},
  ),
}));

vi.mock("@workspace/db", () => {
  const faturasTable = {
    id: "id",
    infinitepayOrderNsu: "infinitepayOrderNsu",
    infinitepaySlug: "infinitepaySlug",
    infinitepayLinksHistorico: "infinitepayLinksHistorico",
  };

  const consumeSelect = () => dbState.selectResults.shift() ?? [];
  const makeWhere = () => ({
    limit: async () => consumeSelect(),
    then: (
      resolve: (value: Record<string, unknown>[]) => unknown,
      reject: (reason: unknown) => unknown,
    ) => Promise.resolve(consumeSelect()).then(resolve, reject),
  });

  const db = {
    select: () => ({
      from: () => ({
        where: () => makeWhere(),
        limit: async () => consumeSelect(),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          dbState.updates.push(values);
          return [];
        },
      }),
    }),
  };

  return {
    db,
    faturasTable,
    clientesTable: {},
    configuracoesTable: {},
  };
});

vi.mock("../services/infinitepay.js", () => ({
  isInfinitepayConfigured: vi.fn(() => true),
  getInfinitepayHandle: vi.fn(() => "loja-teste"),
  emitirLinkInfinitepay: vi.fn(),
  emitirLinkAgrupadoInfinitepay: vi.fn(),
  calcularDetalhesEfetivos: vi.fn(),
  obterHashEnderecoInfinitepay: vi.fn(),
  InfinitepayValidationError: class InfinitepayValidationError extends Error {},
  consultarPagamentoInfinitepay: infinitepayMocks.consultarPagamentoInfinitepay,
}));

vi.mock("../middleware.js", () => ({
  requireAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import infinitepayRouter from "./infinitepay.js";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { log: {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    } });
    next();
  });
  app.use(infinitepayRouter);
  return app;
}

const faturaAtual = {
  id: 10,
  clienteId: 1,
  status: "pendente",
  valor: "100.00",
  infinitepayOrderNsu: "fatura-10-atual",
  infinitepaySlug: "slug-atual",
  infinitepayLinksHistorico: null,
};

describe("POST /infinitepay/webhook — confirmação server-to-server", () => {
  beforeEach(() => {
    process.env["INFINITEPAY_HANDLE"] = "loja-teste";
    dbState.selectResults = [];
    dbState.updates = [];
    infinitepayMocks.consultarPagamentoInfinitepay.mockReset();
    infinitepayMocks.consultarPagamentoInfinitepay.mockResolvedValue({
      paid: true,
      captureMethod: "pix",
      paidAmount: 10000,
    });
  });

  it("rejeita evento não confirmado antes de consultar ou atualizar faturas", async () => {
    infinitepayMocks.consultarPagamentoInfinitepay.mockResolvedValue({ paid: false });

    const response = await request(buildApp())
      .post("/infinitepay/webhook")
      .send({
        order_nsu: "fatura-10-atual",
        invoice_slug: "slug-atual",
        transaction_nsu: "transacao-falsa",
      });

    expect(response.status).toBe(400);
    expect(dbState.selectResults).toEqual([]);
    expect(dbState.updates).toEqual([]);
  });

  it("baixa checkout atual usando somente valor e método confirmados pela InfinitePay", async () => {
    dbState.selectResults = [[faturaAtual]];

    const response = await request(buildApp())
      .post("/infinitepay/webhook")
      .send({
        order_nsu: "fatura-10-atual",
        invoice_slug: "slug-atual",
        transaction_nsu: "transacao-valida",
        capture_method: "credit_card",
        paid_amount: 1,
      });

    expect(response.status).toBe(200);
    expect(infinitepayMocks.consultarPagamentoInfinitepay).toHaveBeenCalledWith(
      "loja-teste",
      "fatura-10-atual",
      "slug-atual",
      "transacao-valida",
    );
    expect(dbState.updates).toHaveLength(1);
    expect(dbState.updates[0]).toMatchObject({
      status: "pago",
      infinitepayStatus: "pix",
      pagoR: "100",
    });
  });

  it("reconhece e confirma checkout histórico após uma renovação", async () => {
    const checkoutHistorico = {
      ...faturaAtual,
      infinitepayOrderNsu: "fatura-10-novo",
      infinitepaySlug: "slug-novo",
      infinitepayLinksHistorico: JSON.stringify([
        {
          link: "https://checkout.infinitepay.io/antigo",
          orderNsu: "fatura-10-antigo",
          slug: "slug-antigo",
          createdAt: "2026-08-20T12:00:00.000Z",
        },
      ]),
    };
    dbState.selectResults = [[], [checkoutHistorico]];

    const response = await request(buildApp())
      .post("/infinitepay/webhook")
      .send({
        order_nsu: "fatura-10-antigo",
        invoice_slug: "slug-antigo",
        transaction_nsu: "transacao-historica",
      });

    expect(response.status).toBe(200);
    expect(dbState.updates).toHaveLength(1);
  });

  it("rejeita NSU pago combinado com slug de outra fatura", async () => {
    dbState.selectResults = [[{
      ...faturaAtual,
      infinitepaySlug: "slug-da-transacao-paga",
    }]];

    const response = await request(buildApp())
      .post("/infinitepay/webhook")
      .send({
        order_nsu: "fatura-10-atual",
        invoice_slug: "slug-de-outra-fatura",
        transaction_nsu: "transacao-valida",
      });

    expect(response.status).toBe(400);
    expect(dbState.updates).toEqual([]);
  });

  it("mantém compatibilidade com evento legado sem transaction_nsu", async () => {
    dbState.selectResults = [[faturaAtual], [faturaAtual]];

    const response = await request(buildApp())
      .post("/infinitepay/webhook")
      .send({ invoice_slug: "slug-atual" });

    expect(response.status).toBe(200);
    expect(infinitepayMocks.consultarPagamentoInfinitepay).toHaveBeenCalledWith(
      "loja-teste",
      "fatura-10-atual",
      "slug-atual",
      undefined,
    );
    expect(dbState.updates).toHaveLength(1);
  });

  it("baixa o grupo inteiro em evento legado identificado somente pelo slug", async () => {
    const orderNsu = "grupo-10_11-1788177600000";
    const grupo = [
      {
        ...faturaAtual,
        infinitepayOrderNsu: orderNsu,
        infinitepaySlug: "slug-grupo",
      },
      {
        ...faturaAtual,
        id: 11,
        valor: "50.00",
        infinitepayOrderNsu: orderNsu,
        infinitepaySlug: "slug-grupo",
      },
    ];
    dbState.selectResults = [[grupo[0]], grupo];
    infinitepayMocks.consultarPagamentoInfinitepay.mockResolvedValue({
      paid: true,
      captureMethod: "pix",
      paidAmount: 15000,
    });

    const response = await request(buildApp())
      .post("/infinitepay/webhook")
      .send({ invoice_slug: "slug-grupo" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ baixadas: 2 });
    expect(dbState.updates).toHaveLength(2);
  });

  it("confirma e baixa todas as faturas de um checkout agrupado", async () => {
    const orderNsu = "grupo-10_11-1788177600000";
    dbState.selectResults = [[
      {
        ...faturaAtual,
        infinitepayOrderNsu: orderNsu,
        infinitepaySlug: "slug-grupo",
      },
      {
        ...faturaAtual,
        id: 11,
        valor: "50.00",
        infinitepayOrderNsu: orderNsu,
        infinitepaySlug: "slug-grupo",
      },
    ]];
    infinitepayMocks.consultarPagamentoInfinitepay.mockResolvedValue({
      paid: true,
      captureMethod: "credit_card",
      paidAmount: 15000,
    });

    const response = await request(buildApp())
      .post("/infinitepay/webhook")
      .send({
        order_nsu: orderNsu,
        invoice_slug: "slug-grupo",
        transaction_nsu: "transacao-grupo",
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ ok: true, baixadas: 2 });
    expect(dbState.updates).toHaveLength(2);
    expect(dbState.updates.map((update) => update.pagoR)).toEqual(["100", "50"]);
  });
});