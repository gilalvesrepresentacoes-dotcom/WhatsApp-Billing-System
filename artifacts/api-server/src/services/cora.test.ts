import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state — accessible inside vi.mock factories
// ---------------------------------------------------------------------------

const { capturedRequestsRef, mockHttpsRequest } = vi.hoisted(() => {
  // Shared array wrapped in a ref-object so the factory closure always
  // accesses the same object, even after vi.clearAllMocks() resets the fn.
  const capturedRequestsRef: { list: Array<{ path: string; body: string; headers: Record<string, string | number> }> } = {
    list: [],
  };

  // Use regular function (not arrow) so vi.fn wraps it correctly as a callable mock
  const mockHttpsRequest = vi.fn(function mockRequest(
    opts: { hostname: string; path: string; method: string; headers: Record<string, string | number> },
    cb: (res: { statusCode: number; on: (ev: string, fn: (...a: unknown[]) => void) => void }) => void
  ) {
    const path = opts.path as string;
    let bodyAccum = "";

    const req = {
      on: function mockReqOn() { return req; },
      write: function mockReqWrite(chunk: string) {
        bodyAccum += chunk;
      },
      end: function mockReqEnd() {
        capturedRequestsRef.list.push({
          path,
          body: bodyAccum,
          headers: opts.headers as Record<string, string | number>,
        });

        let responseData: unknown;
        let statusCode: number;

        if (path === "/token") {
          statusCode = 200;
          responseData = { access_token: "fake-test-token", expires_in: 3600 };
        } else if (path === "/v2/invoices") {
          statusCode = 201;
          responseData = {
            id: "cora-invoice-abc123",
            status: "ISSUED",
            barcode: "34191.09008 00000.000000 00000.000000 1 00000000000000",
            pix: { qr_code: "fake-pix-qr", key: "fake-pix-key" },
            pdf: { url: "https://boleto.cora.com.br/fake.pdf" },
            payment_options: { bank_slip: { our_number: "00012345" } },
          };
        } else if (path.startsWith("/v2/invoices/") && path.endsWith("/cancel")) {
          // Default: cancelamento bem-sucedido
          statusCode = 200;
          responseData = {};
        } else if (path.startsWith("/v2/invoices/") && !path.endsWith("/cancel")) {
          // GET invoice — retorna dados padrão
          statusCode = 200;
          responseData = {
            id: path.split("/")[3],
            status: "CANCELLED",
            total_amount: 10700,
          };
        } else {
          statusCode = 404;
          responseData = { error: "not found" };
        }

        const responseStr = JSON.stringify(responseData);
        const res = {
          statusCode,
          on: function mockResOn(event: string, handler: (...a: unknown[]) => void) {
            if (event === "data") handler(responseStr);
            if (event === "end") handler();
          },
        };

        cb(res);
      },
    };

    return req;
  });

  return { capturedRequestsRef, mockHttpsRequest };
});

// ---------------------------------------------------------------------------
// Mock node:https — must reference only hoisted variables
// ---------------------------------------------------------------------------

vi.mock("node:https", () => {
  // Agent must be a real constructor (used with `new` in cora.ts)
  function MockAgent(this: Record<string, unknown>) {
    this._isMockAgent = true;
  }

  return {
    default: {
      Agent: MockAgent,
      request: mockHttpsRequest,
    },
  };
});

// ---------------------------------------------------------------------------
// Import the module under test AFTER mocks are set up
// ---------------------------------------------------------------------------

import { emitirBoleto, cancelarBoleto, isStatusCancelado } from "./cora.js";

// ---------------------------------------------------------------------------
// Environment setup
// ---------------------------------------------------------------------------

const FAKE_CERT = "-----BEGIN CERTIFICATE-----\nZmFrZWNlcnQ=\n-----END CERTIFICATE-----\n";
const FAKE_KEY = "-----BEGIN RSA PRIVATE KEY-----\nZmFrZWtleQ==\n-----END RSA PRIVATE KEY-----\n";

beforeEach(() => {
  capturedRequestsRef.list = [];
  // Re-implement the fn behavior after clearAllMocks resets call counts
  // (we don't call clearAllMocks here to keep the implementation intact)

  process.env["CORA_CLIENT_ID"] = "test-client-id";
  process.env["CORA_CERTIFICATE"] = FAKE_CERT;
  process.env["CORA_PRIVATE_KEY"] = FAKE_KEY;
  process.env["CORA_AMBIENTE"] = "stage";
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getInvoiceRequest() {
  return capturedRequestsRef.list.find((r) => r.path === "/v2/invoices");
}

function parseInvoiceBody(req: { body: string }) {
  return JSON.parse(req.body) as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// emitirBoleto — payload tests
// ---------------------------------------------------------------------------

describe("emitirBoleto", () => {
  describe("sem desabilitarEncargosAutomaticos (fatura normal, não vencida)", () => {
    it("não inclui payment_terms no payload quando flag é false", async () => {
      await emitirBoleto({
        faturaId: 42,
        valor: 150.0,
        vencimento: "2099-12-31",
        clienteNome: "João Silva",
        clienteDocumento: "123.456.789-09",
        clienteEmail: "joao@exemplo.com",
        descricao: "Fatura de teste",
        desabilitarEncargosAutomaticos: false,
      });

      const req = getInvoiceRequest();
      expect(req).toBeDefined();

      const body = parseInvoiceBody(req!);
      expect(body).not.toHaveProperty("payment_terms");
    });

    it("não inclui payment_terms quando desabilitarEncargosAutomaticos é undefined", async () => {
      await emitirBoleto({
        faturaId: 43,
        valor: 200.0,
        vencimento: "2099-12-31",
        clienteNome: "Maria Souza",
      });

      const req = getInvoiceRequest();
      expect(req).toBeDefined();

      const body = parseInvoiceBody(req!);
      expect(body).not.toHaveProperty("payment_terms");
    });
  });

  describe("com desabilitarEncargosAutomaticos=true (fatura vencida com multa/juros embutidos)", () => {
    it("inclui payment_terms com fine.amount=0 e interest.amount=0", async () => {
      await emitirBoleto({
        faturaId: 99,
        valor: 107.0, // 100 + 5 multa + 2 juros (já embutidos no valor)
        vencimento: "2020-01-01",
        clienteNome: "Pedro Costa",
        clienteDocumento: "98.765.432/0001-10",
        desabilitarEncargosAutomaticos: true,
      });

      const req = getInvoiceRequest();
      expect(req).toBeDefined();

      const body = parseInvoiceBody(req!);
      expect(body).toHaveProperty("payment_terms");

      const pt = body["payment_terms"] as Record<string, unknown>;

      // Multa zerada explicitamente
      expect(pt).toHaveProperty("fine");
      const fine = pt["fine"] as Record<string, unknown>;
      expect(fine["amount"]).toBe(0);
      expect(fine["type"]).toBe("PERCENTAGE");

      // Juros zerados explicitamente
      expect(pt).toHaveProperty("interest");
      const interest = pt["interest"] as Record<string, unknown>;
      expect(interest["amount"]).toBe(0);
      expect(interest["type"]).toBe("MONTHLY_PERCENTAGE");
    });

    it("inclui due_date em payment_terms igual ao vencimento da fatura", async () => {
      const vencimento = "2020-06-15";

      await emitirBoleto({
        faturaId: 100,
        valor: 105.0,
        vencimento,
        clienteNome: "Ana Lima",
        desabilitarEncargosAutomaticos: true,
      });

      const req = getInvoiceRequest();
      expect(req).toBeDefined();

      const body = parseInvoiceBody(req!);
      const pt = body["payment_terms"] as Record<string, unknown>;
      expect(pt["due_date"]).toBe(vencimento);
    });

    it("fine.date é o dia seguinte ao vencimento", async () => {
      await emitirBoleto({
        faturaId: 101,
        valor: 110.0,
        vencimento: "2020-03-10",
        clienteNome: "Carlos Ferreira",
        desabilitarEncargosAutomaticos: true,
      });

      const req = getInvoiceRequest();
      const body = parseInvoiceBody(req!);
      const pt = body["payment_terms"] as Record<string, unknown>;
      const fine = pt["fine"] as Record<string, unknown>;

      // Dia seguinte a 2020-03-10 é 2020-03-11
      expect(fine["date"]).toBe("2020-03-11");
    });
  });

  describe("payload base (independente de encargos)", () => {
    it("converte valor em centavos para o campo amount", async () => {
      await emitirBoleto({
        faturaId: 200,
        valor: 123.45,
        vencimento: "2099-12-31",
        clienteNome: "Teste Centavos",
      });

      const req = getInvoiceRequest();
      const body = parseInvoiceBody(req!);
      expect(body["amount"]).toBe(12345);
    });

    it("inclui due_date no nível raiz do payload", async () => {
      await emitirBoleto({
        faturaId: 201,
        valor: 50.0,
        vencimento: "2099-06-01",
        clienteNome: "Teste Due Date",
      });

      const req = getInvoiceRequest();
      const body = parseInvoiceBody(req!);
      expect(body["due_date"]).toBe("2099-06-01");
    });

    it("inclui CPF quando documento tem 11 dígitos", async () => {
      await emitirBoleto({
        faturaId: 202,
        valor: 100.0,
        vencimento: "2099-12-31",
        clienteNome: "Fulano CPF",
        clienteDocumento: "111.444.777-35",
      });

      const req = getInvoiceRequest();
      const body = parseInvoiceBody(req!);
      const customer = body["customer"] as Record<string, unknown>;
      const doc = customer["document"] as Record<string, unknown>;
      expect(doc["type"]).toBe("CPF");
      expect(doc["identity"]).toBe("11144477735");
    });

    it("inclui CNPJ quando documento tem 14 dígitos", async () => {
      await emitirBoleto({
        faturaId: 203,
        valor: 500.0,
        vencimento: "2099-12-31",
        clienteNome: "Empresa Ltda",
        clienteDocumento: "12.345.678/0001-95",
      });

      const req = getInvoiceRequest();
      const body = parseInvoiceBody(req!);
      const customer = body["customer"] as Record<string, unknown>;
      const doc = customer["document"] as Record<string, unknown>;
      expect(doc["type"]).toBe("CNPJ");
      expect(doc["identity"]).toBe("12345678000195");
    });

    it("usa descricao como nome do serviço", async () => {
      await emitirBoleto({
        faturaId: 204,
        valor: 75.0,
        vencimento: "2099-12-31",
        clienteNome: "Teste Descricao",
        descricao: "Mensalidade Agosto 2026",
      });

      const req = getInvoiceRequest();
      const body = parseInvoiceBody(req!);
      const services = body["services"] as Array<Record<string, unknown>>;
      expect(services[0]?.["name"]).toBe("Mensalidade Agosto 2026");
    });

    it("usa 'Fatura #ID' como nome do serviço quando descricao ausente", async () => {
      await emitirBoleto({
        faturaId: 999,
        valor: 75.0,
        vencimento: "2099-12-31",
        clienteNome: "Teste Sem Descricao",
      });

      const req = getInvoiceRequest();
      const body = parseInvoiceBody(req!);
      const services = body["services"] as Array<Record<string, unknown>>;
      expect(services[0]?.["name"]).toBe("Fatura #999");
    });

    it("retorna o resultado mapeado corretamente da resposta da Cora", async () => {
      const result = await emitirBoleto({
        faturaId: 300,
        valor: 88.0,
        vencimento: "2099-12-31",
        clienteNome: "Teste Resultado",
      });

      expect(result.id).toBe("cora-invoice-abc123");
      expect(result.status).toBe("ISSUED");
      expect(result.barcode).toBeDefined();
      expect(result.pixQrCode).toBe("fake-pix-qr");
      expect(result.boletoUrl).toBe("https://boleto.cora.com.br/fake.pdf");
      expect(result.ourNumber).toBe("00012345");
    });
  });
});

// ---------------------------------------------------------------------------
// isStatusCancelado — aceita ambas as grafias
// ---------------------------------------------------------------------------

describe("isStatusCancelado", () => {
  it("retorna true para 'CANCELLED' (grafia padrão interna)", () => {
    expect(isStatusCancelado("CANCELLED")).toBe(true);
  });

  it("retorna true para 'CANCELED' (grafia retornada pela Cora)", () => {
    expect(isStatusCancelado("CANCELED")).toBe(true);
  });

  it("é case-insensitive", () => {
    expect(isStatusCancelado("cancelled")).toBe(true);
    expect(isStatusCancelado("Canceled")).toBe(true);
  });

  it("retorna false para status de boleto ativo", () => {
    expect(isStatusCancelado("ISSUED")).toBe(false);
    expect(isStatusCancelado("PAID")).toBe(false);
    expect(isStatusCancelado("REEMITINDO")).toBe(false);
  });

  it("retorna false para null e undefined", () => {
    expect(isStatusCancelado(null)).toBe(false);
    expect(isStatusCancelado(undefined)).toBe(false);
    expect(isStatusCancelado("")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// cancelarBoleto — propaga erros em vez de engoli-los
// ---------------------------------------------------------------------------

describe("cancelarBoleto", () => {
  it("não lança exceção quando a Cora retorna 200", async () => {
    // Mock padrão já retorna 200 para paths de cancel
    await expect(cancelarBoleto("invoice-ok-200")).resolves.toBeUndefined();
  });

  it("não lança exceção quando a Cora retorna 204", async () => {
    mockHttpsRequest.mockImplementationOnce(function (
      opts: { hostname: string; path: string; method: string; headers: Record<string, string | number> },
      cb: (res: { statusCode: number; on: (ev: string, fn: (...a: unknown[]) => void) => void }) => void
    ) {
      const path = opts.path as string;
      let bodyAccum = "";
      const req = {
        on() { return req; },
        write(chunk: string) { bodyAccum += chunk; },
        end() {
          capturedRequestsRef.list.push({ path, body: bodyAccum, headers: opts.headers as Record<string, string | number> });
          const responseStr = path === "/token"
            ? JSON.stringify({ access_token: "fake-test-token", expires_in: 3600 })
            : "";
          const statusCode = path === "/token" ? 200 : 204;
          cb({
            statusCode,
            on(event: string, handler: (...a: unknown[]) => void) {
              if (event === "data") handler(responseStr);
              if (event === "end") handler();
            },
          });
        },
      };
      return req;
    });

    await expect(cancelarBoleto("invoice-ok-204")).resolves.toBeUndefined();
  });

  it("lança exceção quando a Cora retorna status de erro (ex: 422)", async () => {
    mockHttpsRequest.mockImplementationOnce(function (
      opts: { hostname: string; path: string; method: string; headers: Record<string, string | number> },
      cb: (res: { statusCode: number; on: (ev: string, fn: (...a: unknown[]) => void) => void }) => void
    ) {
      const path = opts.path as string;
      let bodyAccum = "";
      const req = {
        on() { return req; },
        write(chunk: string) { bodyAccum += chunk; },
        end() {
          capturedRequestsRef.list.push({ path, body: bodyAccum, headers: opts.headers as Record<string, string | number> });
          const responseStr = path === "/token"
            ? JSON.stringify({ access_token: "fake-test-token", expires_in: 3600 })
            : JSON.stringify({ error: "invoice_not_cancellable" });
          const statusCode = path === "/token" ? 200 : 422;
          cb({
            statusCode,
            on(event: string, handler: (...a: unknown[]) => void) {
              if (event === "data") handler(responseStr);
              if (event === "end") handler();
            },
          });
        },
      };
      return req;
    });

    await expect(cancelarBoleto("invoice-fail-422")).rejects.toThrow("Cora cancelar falhou (422)");
  });

  it("lança exceção quando há erro de rede", async () => {
    mockHttpsRequest.mockImplementationOnce(function (
      opts: { hostname: string; path: string; method: string; headers: Record<string, string | number> },
      cb: (res: { statusCode: number; on: (ev: string, fn: (...a: unknown[]) => void) => void }) => void
    ) {
      void opts; void cb;
      let errorHandler: ((...a: unknown[]) => void) | null = null;
      const req = {
        on: function mockOn() {
          // Capture error handler — called after end()
          return req;
        },
        write: function mockWrite(_chunk: string) {},
        end: function mockEnd() {
          // Emit network error via the req.on("error") mechanism
          if (errorHandler) errorHandler(new Error("ECONNREFUSED"));
        },
      };
      // Override on to capture the error handler
      req.on = function (event: string, handler: (...a: unknown[]) => void) {
        if (event === "error") errorHandler = handler;
        return req;
      } as typeof req.on;
      return req;
    });

    await expect(cancelarBoleto("invoice-network-error")).rejects.toThrow("ECONNREFUSED");
  });
});
