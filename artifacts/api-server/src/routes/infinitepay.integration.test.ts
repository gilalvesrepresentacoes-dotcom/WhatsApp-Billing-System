import express from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, faturasTable, clientesTable, pool } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { CHECKOUT_RENEWAL_AGE_MS } from "./infinitepay.js";

const { infinitepayMocks } = vi.hoisted(() => ({
  infinitepayMocks: {
    emitirLinkInfinitepay: vi.fn(),
    emitirLinkAgrupadoInfinitepay: vi.fn(),
    consultarPagamentoInfinitepay: vi.fn(),
    calcularDetalhesEfetivos: vi.fn(),
    obterHashEnderecoInfinitepay: vi.fn(),
  },
}));

vi.mock("../services/infinitepay.js", () => ({
  isInfinitepayConfigured: vi.fn(() => true),
  getInfinitepayHandle: vi.fn(() => "loja-teste"),
  emitirLinkInfinitepay: infinitepayMocks.emitirLinkInfinitepay,
  emitirLinkAgrupadoInfinitepay: infinitepayMocks.emitirLinkAgrupadoInfinitepay,
  calcularDetalhesEfetivos: infinitepayMocks.calcularDetalhesEfetivos,
  obterHashEnderecoInfinitepay: infinitepayMocks.obterHashEnderecoInfinitepay,
  InfinitepayValidationError: class InfinitepayValidationError extends Error {
    statusCode = 422;
    code = "INVALID_CUSTOMER_EMAIL";
  },
  consultarPagamentoInfinitepay: infinitepayMocks.consultarPagamentoInfinitepay,
}));

vi.mock("../middleware.js", () => ({
  requireAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import infinitepayRouter from "./infinitepay.js";

const originalHandle = process.env["INFINITEPAY_HANDLE"];
let nextFixture = 0;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      },
    });
    next();
  });
  app.use(infinitepayRouter);
  return app;
}

async function createFixture(options: {
  invoiceCount?: number;
  checkoutAgeMs?: number;
  history?: boolean;
}) {
  const fixture = ++nextFixture;
  const [cliente] = await db
    .insert(clientesTable)
    .values({
      nome: `Teste integração InfinitePay ${fixture}`,
      telefone: "11999999999",
      email: `teste-infinitepay-${fixture}@example.com`,
      logradouro: "Rua de Teste",
      numero: "100",
      bairro: "Centro",
      cep: "01001000",
    })
    .returning({ id: clientesTable.id });

  const count = options.invoiceCount ?? 1;
  const createdAt = new Date(
    Date.now() - (options.checkoutAgeMs ?? CHECKOUT_RENEWAL_AGE_MS + 1000),
  );
  const rows = await db
    .insert(faturasTable)
    .values(
      Array.from({ length: count }, (_, index) => {
        const oldNsu = `teste-${fixture}-${index + 1}-antigo`;
        return {
          clienteId: cliente.id,
          descricao: `Fatura de teste ${fixture}-${index + 1}`,
          valor: index === 0 ? "100.00" : "50.00",
          vencimento: "2099-01-01",
          status: "pendente" as const,
          infinitepayLink: `https://checkout.infinitepay.io/teste-${fixture}-${index + 1}`,
          infinitepayOrderNsu: oldNsu,
          infinitepaySlug: `slug-teste-${fixture}-${index + 1}`,
          infinitepayStatus: "emitido",
          infinitepayAddressHash: "endereco-hash",
          infinitepayCheckoutCreatedAt: createdAt,
          infinitepayLinksHistorico: options.history
            ? JSON.stringify([
                {
                  link: `https://checkout.infinitepay.io/historico-${fixture}-${index + 1}`,
                  orderNsu: oldNsu,
                  slug: `slug-historico-${fixture}-${index + 1}`,
                  createdAt: new Date(createdAt.getTime() - 1000).toISOString(),
                },
              ])
            : null,
          linkPagamento: `https://app.test/infinitepay/pay/${fixture}-${index + 1}`,
        };
      }),
    )
    .returning({ id: faturasTable.id });

  return {
    clienteId: cliente.id,
    invoiceIds: rows.map((row) => row.id),
  };
}

async function readInvoices(invoiceIds: number[]) {
  return db
    .select({
      id: faturasTable.id,
      status: faturasTable.status,
      infinitepayLink: faturasTable.infinitepayLink,
      infinitepayOrderNsu: faturasTable.infinitepayOrderNsu,
      infinitepaySlug: faturasTable.infinitepaySlug,
      infinitepayLinksHistorico: faturasTable.infinitepayLinksHistorico,
      infinitepayCheckoutCreatedAt: faturasTable.infinitepayCheckoutCreatedAt,
    })
    .from(faturasTable)
    .where(inArray(faturasTable.id, invoiceIds));
}

async function removeFixture(fixture: { clienteId: number; invoiceIds: number[] }) {
  await db.delete(faturasTable).where(inArray(faturasTable.id, fixture.invoiceIds));
  await db.delete(clientesTable).where(eq(clientesTable.id, fixture.clienteId));
}

describe("fluxo InfinitePay com PostgreSQL", () => {
  beforeAll(() => {
    process.env["INFINITEPAY_HANDLE"] = "loja-teste";
  });

  beforeEach(() => {
    infinitepayMocks.emitirLinkInfinitepay.mockReset();
    infinitepayMocks.emitirLinkAgrupadoInfinitepay.mockReset();
    infinitepayMocks.consultarPagamentoInfinitepay.mockReset();
    infinitepayMocks.calcularDetalhesEfetivos.mockReset();
    infinitepayMocks.obterHashEnderecoInfinitepay.mockReset();
    infinitepayMocks.calcularDetalhesEfetivos.mockReturnValue({
      efetivo: 100,
      diasAtraso: 0,
    });
    infinitepayMocks.obterHashEnderecoInfinitepay.mockReturnValue("endereco-hash");
    infinitepayMocks.consultarPagamentoInfinitepay.mockResolvedValue({
      paid: true,
      captureMethod: "pix",
      paidAmount: 10000,
    });
  });

  afterAll(async () => {
    if (originalHandle === undefined) {
      delete process.env["INFINITEPAY_HANDLE"];
    } else {
      process.env["INFINITEPAY_HANDLE"] = originalHandle;
    }
    await pool.end();
  });

  it("persiste um único checkout quando dois acessos renovam a mesma fatura simultaneamente", async () => {
    const fixture = await createFixture({});
    try {
      const [invoiceId] = fixture.invoiceIds;
      const [invoiceBefore] = await readInvoices([invoiceId]);
      expect(invoiceBefore.infinitepayCheckoutCreatedAt).toBeInstanceOf(Date);
      expect(Date.now() - invoiceBefore.infinitepayCheckoutCreatedAt!.getTime()).toBeGreaterThan(
        CHECKOUT_RENEWAL_AGE_MS,
      );
      const result = {
        link: "https://checkout.infinitepay.io/renovado",
        orderNsu: `teste-${invoiceId}-novo`,
        slug: "slug-renovado",
        addressHash: "endereco-hash",
      };
      let releaseProvider!: () => void;
      const providerGate = new Promise<void>((resolve) => {
        releaseProvider = resolve;
      });
      infinitepayMocks.emitirLinkInfinitepay.mockImplementation(async () => {
        await providerGate;
        return result;
      });

      const app = buildApp();
      const firstRequest = Promise.resolve(
        request(app).get(`/infinitepay/pay/${invoiceId}`),
      );
      await vi.waitFor(() => expect(infinitepayMocks.emitirLinkInfinitepay).toHaveBeenCalledTimes(1));
      const secondRequest = Promise.resolve(
        request(app).get(`/infinitepay/pay/${invoiceId}`),
      );
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(infinitepayMocks.emitirLinkInfinitepay).toHaveBeenCalledTimes(1);

      releaseProvider();
      const [firstResponse, secondResponse] = await Promise.all([firstRequest, secondRequest]);
      expect(firstResponse.status).toBe(302);
      expect(secondResponse.status).toBe(302);
      expect(firstResponse.headers.location).toBe(result.link);
      expect(secondResponse.headers.location).toBe(result.link);
      expect(infinitepayMocks.emitirLinkInfinitepay).toHaveBeenCalledTimes(1);

      const [invoice] = await readInvoices([invoiceId]);
      expect(invoice).toMatchObject({
        infinitepayLink: result.link,
        infinitepayOrderNsu: result.orderNsu,
        infinitepaySlug: result.slug,
      });
    } finally {
      await removeFixture(fixture);
    }
  });

  it("faz rollback de todas as faturas quando uma renovação agrupada falha", async () => {
    const fixture = await createFixture({ invoiceCount: 2 });
    const triggerName = "test_infinitepay_group_update_failure";
    const functionName = "test_infinitepay_group_update_failure_fn";
    try {
      const [firstId, secondId] = fixture.invoiceIds;
      const groupNsu = `grupo-${firstId}_${secondId}-antigo`;
      await db
        .update(faturasTable)
        .set({
          infinitepayOrderNsu: groupNsu,
          infinitepaySlug: "slug-grupo-antigo",
        })
        .where(inArray(faturasTable.id, fixture.invoiceIds));
      const before = await readInvoices(fixture.invoiceIds);
      await pool.query(`DROP TRIGGER IF EXISTS ${triggerName} ON faturas`);
      await pool.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
      await pool.query(`
        CREATE FUNCTION ${functionName}() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.id = ${secondId} THEN
            RAISE EXCEPTION 'falha de teste ao atualizar o grupo';
          END IF;
          RETURN NEW;
        END;
        $$;
      `);
      await pool.query(`
        CREATE TRIGGER ${triggerName}
        BEFORE UPDATE ON faturas
        FOR EACH ROW EXECUTE FUNCTION ${functionName}();
      `);

      infinitepayMocks.emitirLinkAgrupadoInfinitepay.mockResolvedValue({
        link: "https://checkout.infinitepay.io/grupo-novo",
        orderNsu: `grupo-${firstId}_${secondId}-novo`,
        slug: "slug-grupo-novo",
        addressHash: "endereco-hash",
        total: 150,
      });

      const response = await request(buildApp()).get(`/infinitepay/pay/${firstId}`);

      expect(response.status).toBe(503);
      expect(infinitepayMocks.emitirLinkAgrupadoInfinitepay).toHaveBeenCalledOnce();
      expect(await readInvoices(fixture.invoiceIds)).toEqual(before);
    } finally {
      await pool.query(`DROP TRIGGER IF EXISTS ${triggerName} ON faturas`);
      await pool.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
      await removeFixture(fixture);
    }
  });

  it("reconhece webhooks do checkout atual e do checkout histórico", async () => {
    const currentFixture = await createFixture({});
    const historicalFixture = await createFixture({ history: true });
    try {
      const [currentId] = currentFixture.invoiceIds;
      const [historicalId] = historicalFixture.invoiceIds;
      const [currentBefore] = await readInvoices([currentId]);
      const [historicalBefore] = await readInvoices([historicalId]);

      const currentResponse = await request(buildApp())
        .post("/infinitepay/webhook")
        .send({
          order_nsu: currentBefore.infinitepayOrderNsu,
          invoice_slug: currentBefore.infinitepaySlug,
          transaction_nsu: "transacao-atual",
        });
      const historicalResponse = await request(buildApp())
        .post("/infinitepay/webhook")
        .send({
          order_nsu: JSON.parse(historicalBefore.infinitepayLinksHistorico!)[0].orderNsu,
          invoice_slug: JSON.parse(historicalBefore.infinitepayLinksHistorico!)[0].slug,
          transaction_nsu: "transacao-historica",
        });

      expect(currentResponse.status).toBe(200);
      expect(historicalResponse.status).toBe(200);
      expect((await readInvoices([currentId]))[0].status).toBe("pago");
      expect((await readInvoices([historicalId]))[0].status).toBe("pago");
      expect(infinitepayMocks.consultarPagamentoInfinitepay).toHaveBeenCalledTimes(2);
    } finally {
      await removeFixture(currentFixture);
      await removeFixture(historicalFixture);
    }
  });

  it("responde 503 quando o checkout vencido não consegue ser renovado", async () => {
    const fixture = await createFixture({});
    try {
      infinitepayMocks.emitirLinkInfinitepay.mockRejectedValue(
        new Error("InfinitePay indisponível"),
      );

      const response = await request(buildApp()).get(
        `/infinitepay/pay/${fixture.invoiceIds[0]}`,
      );

      expect(response.status).toBe(503);
      expect(response.text).toContain("Tente novamente");
      expect(infinitepayMocks.emitirLinkInfinitepay).toHaveBeenCalledOnce();
    } finally {
      await removeFixture(fixture);
    }
  });
});