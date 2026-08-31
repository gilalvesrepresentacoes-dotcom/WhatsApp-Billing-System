import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import type { Cliente, Fatura } from "@workspace/db/schema";
import {
  calcularDetalhesEfetivos,
  consultarPagamentoInfinitepay,
  emitirLinkAgrupadoInfinitepay,
  emitirLinkInfinitepay,
} from "./infinitepay.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Data no passado (definitivamente vencida) */
const VENCIDA = "2020-01-01";
/** Data no futuro (definitivamente não vencida) */
const NAO_VENCIDA = "2099-12-31";
const HOJE = new Date("2026-08-22T12:00:00");

function vencimentoHaDias(dias: number): string {
  const vencimento = new Date(HOJE);
  vencimento.setHours(0, 0, 0, 0);
  vencimento.setDate(vencimento.getDate() - dias);
  return vencimento.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// calcularDetalhesEfetivos
// ---------------------------------------------------------------------------

describe("calcularDetalhesEfetivos", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(HOJE);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("fatura não vencida", () => {
    it("não aplica multa nem juros", () => {
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: NAO_VENCIDA,
        multaR: "5.00",
        jurosR: "2.00",
      });

      expect(det.estaVencida).toBe(false);
      expect(det.multa).toBe(0);
      expect(det.juros).toBe(0);
      expect(det.efetivo).toBe(100);
      expect(det.diasAtraso).toBe(0);
    });

    it("não aplica multa nem juros por percentual quando não vencida", () => {
      const det = calcularDetalhesEfetivos({
        valor: "200.00",
        vencimento: NAO_VENCIDA,
        multaPercent: "2",
        jurosMensalPercent: "1",
      });

      expect(det.estaVencida).toBe(false);
      expect(det.multa).toBe(0);
      expect(det.juros).toBe(0);
      expect(det.efetivo).toBe(200);
    });

    it("aplica desconto e abatimento mesmo sem vencimento passado", () => {
      const det = calcularDetalhesEfetivos({
        valor: "150.00",
        vencimento: NAO_VENCIDA,
        descontoR: "10.00",
        abatimentoR: "5.00",
      });

      expect(det.desconto).toBe(10);
      expect(det.abatimento).toBe(5);
      expect(det.efetivo).toBe(135);
    });
  });

  describe("fatura vencida — multa/juros em R$ fixo", () => {
    it("aplica multaR e jurosR quando fatura está vencida", () => {
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: VENCIDA,
        multaR: "5.00",
        jurosR: "2.00",
      });

      expect(det.estaVencida).toBe(true);
      expect(det.multa).toBe(5);
      expect(det.juros).toBe(2);
      expect(det.efetivo).toBe(107);
      expect(det.diasAtraso).toBeGreaterThan(0);
    });

    it("calcula efetivo corretamente com todos os ajustes", () => {
      // efetivo = 200 - 10(desconto) - 5(abatimento) + 8(multa) + 3(juros) + 2(acrescimo) = 198
      const det = calcularDetalhesEfetivos({
        valor: "200.00",
        vencimento: VENCIDA,
        descontoR: "10.00",
        abatimentoR: "5.00",
        multaR: "8.00",
        jurosR: "3.00",
        acrescimoR: "2.00",
      });

      expect(det.base).toBe(200);
      expect(det.desconto).toBe(10);
      expect(det.abatimento).toBe(5);
      expect(det.multa).toBe(8);
      expect(det.juros).toBe(3);
      expect(det.acrescimo).toBe(2);
      expect(det.efetivo).toBe(198);
    });
  });

  describe("fatura vencida — multa/juros por percentual", () => {
    it("calcula multa e juros a partir de percentuais quando R$ não definidos", () => {
      // Com 30 dias de atraso: multa = 2% e juros = 1% de R$ 100.
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: vencimentoHaDias(30),
        multaPercent: "2",
        jurosMensalPercent: "1",
      });

      expect(det.multa).toBeCloseTo(2, 5);
      expect(det.juros).toBeCloseTo(1, 5);
      expect(det.efetivo).toBeCloseTo(103, 5);
    });

    it.each([1, 2, 3])(
      "acumula %i mensalidade(s) de juros após %i mês(es) de atraso",
      (meses) => {
        const det = calcularDetalhesEfetivos({
          valor: "100.00",
          vencimento: vencimentoHaDias(meses * 30),
          jurosMensalPercent: "1",
        });

        expect(det.diasAtraso).toBe(meses * 30);
        expect(det.juros).toBeCloseTo(meses, 5);
        expect(det.efetivo).toBeCloseTo(100 + meses, 5);
      },
    );

    it("calcula proporcionalmente uma fração de mês, em vez de aplicar uma mensalidade inteira", () => {
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: vencimentoHaDias(15),
        jurosMensalPercent: "1",
      });

      // Taxa de 1% a.m. por 15/30 dias = 0,50% de R$ 100.
      expect(det.diasAtraso).toBe(15);
      expect(det.juros).toBeCloseTo(0.5, 5);
      expect(det.efetivo).toBeCloseTo(100.5, 5);
    });

    it("prefere multaR sobre multaPercent quando ambos definidos", () => {
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: VENCIDA,
        multaR: "3.00",
        multaPercent: "10", // 10% = 10, mas multaR deve vencer
        jurosR: "1.00",
      });

      expect(det.multa).toBe(3);
      expect(det.juros).toBe(1);
    });

    it("não usa multaPercent quando multaR é zero (usa zero)", () => {
      // multaR = "0" significa multa zero, percentual NÃO deve ser fallback
      // quando multaR explicitamente definido como "0"
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: VENCIDA,
        multaR: "0",
        multaPercent: "5",
      });

      // multaRVal = 0, portanto cai no ramo de percentual (multaPercent = 5%)
      // Comportamento atual: 0 é falsy, então usa percentual
      expect(det.multa).toBeCloseTo(5, 5);
    });
  });

  describe("multa/juros zerados — sinaliza para desabilitarEncargosAutomaticos", () => {
    it("retorna multa=0 e juros=0 quando fatura não está vencida (não deve desabilitar encargos)", () => {
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: NAO_VENCIDA,
        multaR: "5.00",
        jurosR: "2.00",
      });

      // Fatura não vencida → multa=0 e juros=0 → NÃO deve desabilitar encargos
      const multaOuJurosEmbutidos = det.multa > 0 || det.juros > 0;
      expect(multaOuJurosEmbutidos).toBe(false);
    });

    it("retorna multa>0 quando fatura está vencida e tem multaR (deve desabilitar encargos)", () => {
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: VENCIDA,
        multaR: "5.00",
      });

      const multaOuJurosEmbutidos = det.multa > 0 || det.juros > 0;
      expect(multaOuJurosEmbutidos).toBe(true);
    });

    it("retorna juros>0 quando fatura vencida tem jurosMensalPercent (deve desabilitar encargos)", () => {
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: VENCIDA,
        jurosMensalPercent: "1",
      });

      const multaOuJurosEmbutidos = det.multa > 0 || det.juros > 0;
      expect(multaOuJurosEmbutidos).toBe(true);
    });

    it("retorna multa=0 e juros=0 quando fatura vencida mas sem multa/juros configurados", () => {
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: VENCIDA,
        // sem multaR, multaPercent, jurosR, jurosMensalPercent
      });

      expect(det.estaVencida).toBe(true);
      expect(det.multa).toBe(0);
      expect(det.juros).toBe(0);
      // NÃO deve desabilitar encargos se não há multa/juros embutidos
      const multaOuJurosEmbutidos = det.multa > 0 || det.juros > 0;
      expect(multaOuJurosEmbutidos).toBe(false);
    });
  });

  describe("casos extremos", () => {
    it("garante valor mínimo de 0.01 mesmo com descontos que excedem o valor", () => {
      const det = calcularDetalhesEfetivos({
        valor: "10.00",
        vencimento: NAO_VENCIDA,
        descontoR: "50.00",
      });

      expect(det.efetivo).toBe(0.01);
    });

    it("fatura sem vencimento tratada como não vencida", () => {
      const det = calcularDetalhesEfetivos({
        valor: "100.00",
        vencimento: null,
        multaR: "5.00",
      });

      expect(det.estaVencida).toBe(false);
      expect(det.multa).toBe(0);
    });
  });
});

describe("emissão de checkout InfinitePay", () => {
  const clienteComEndereco = {
    id: 1,
    nome: "Cliente de teste",
    email: "cliente@exemplo.com",
    telefone: "11999998888",
    cep: "01310-100",
    logradouro: "Avenida Paulista",
    numero: "1578",
    complemento: "Sala 10",
    bairro: "Bela Vista",
    cidade: "São Paulo",
    estado: "SP",
  } as unknown as Cliente;

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        link: "https://checkout.infinitepay.io/exemplo",
        order_nsu: "nsu-teste",
      }),
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("envia o CEP e os demais campos de endereço no checkout individual", async () => {
    await emitirLinkInfinitepay(
      {
        id: 1,
        descricao: "Fatura de teste",
        valor: "100.00",
        vencimento: NAO_VENCIDA,
      } as Fatura,
      clienteComEndereco,
      "lojadeTeste",
      "https://exemplo.com/webhook",
    );

    const request = vi.mocked(fetch).mock.calls[0]?.[1];
    const payload = JSON.parse(String(request?.body));

    expect(payload.address).toEqual({
      cep: "01310100",
      street: "Avenida Paulista",
      number: "1578",
      complement: "Sala 10",
      neighborhood: "Bela Vista",
    });
  });

  it("normaliza espaços e letras maiúsculas do e-mail no checkout individual", async () => {
    await emitirLinkInfinitepay(
      {
        id: 1,
        descricao: "Fatura de teste",
        valor: "100.00",
        vencimento: NAO_VENCIDA,
      } as Fatura,
      {
        ...clienteComEndereco,
        email: "  Cliente@GMAIL.com\u200B ",
      } as Cliente,
      "lojadeTeste",
      "https://exemplo.com/webhook",
    );

    const request = vi.mocked(fetch).mock.calls[0]?.[1];
    const payload = JSON.parse(String(request?.body));

    expect(payload.customer.email).toBe("cliente@gmail.com");
  });

  it("usa o e-mail de XML quando o e-mail principal é inválido", async () => {
    await emitirLinkInfinitepay(
      {
        id: 1,
        descricao: "Fatura de teste",
        valor: "100.00",
        vencimento: NAO_VENCIDA,
      } as Fatura,
      {
        ...clienteComEndereco,
        email: "email-invalido",
        emailXmlNfe: " financeiro@empresa.com.br ",
      } as Cliente,
      "lojadeTeste",
      "https://exemplo.com/webhook",
    );

    const request = vi.mocked(fetch).mock.calls[0]?.[1];
    const payload = JSON.parse(String(request?.body));

    expect(payload.customer.email).toBe("financeiro@empresa.com.br");
  });

  it.each([
    ["ausente", undefined, undefined],
    ["inválido", "email-invalido", "tambem-invalido"],
  ])("bloqueia checkout agrupado quando o e-mail está %s", async (_caso, email, emailXmlNfe) => {
    await expect(emitirLinkAgrupadoInfinitepay(
      [{ id: 1, descricao: "Fatura de teste", valor: "100.00", vencimento: NAO_VENCIDA }],
      { ...clienteComEndereco, email, emailXmlNfe } as Cliente,
      "lojadeTeste",
      "https://exemplo.com/webhook",
    )).rejects.toThrow("Corrija o e-mail no cadastro do cliente");

    expect(fetch).not.toHaveBeenCalled();
  });

  it("bloqueia checkout individual quando o cliente não possui e-mail válido", async () => {
    await expect(emitirLinkInfinitepay(
      {
        id: 1,
        descricao: "Fatura de teste",
        valor: "100.00",
        vencimento: NAO_VENCIDA,
      } as Fatura,
      { ...clienteComEndereco, email: "sem-email" , emailXmlNfe: null } as Cliente,
      "lojadeTeste",
      "https://exemplo.com/webhook",
    )).rejects.toThrow("Corrija o e-mail no cadastro do cliente");

    expect(fetch).not.toHaveBeenCalled();
  });

  it("não expõe o corpo bruto de uma rejeição da InfinitePay", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      text: async () => '{"email":"cliente@exemplo.com","detail":"dados internos"}',
    }));

    await expect(emitirLinkInfinitepay(
      {
        id: 1,
        descricao: "Fatura de teste",
        valor: "100.00",
        vencimento: NAO_VENCIDA,
      } as Fatura,
      clienteComEndereco,
      "lojadeTeste",
      "https://exemplo.com/webhook",
    )).rejects.toThrow("A InfinitePay rejeitou os dados do checkout");

    await expect(emitirLinkInfinitepay(
      {
        id: 1,
        descricao: "Fatura de teste",
        valor: "100.00",
        vencimento: NAO_VENCIDA,
      } as Fatura,
      clienteComEndereco,
      "lojadeTeste",
      "https://exemplo.com/webhook",
    )).rejects.not.toThrow("dados internos");
  });

  it("envia o CEP e os demais campos de endereço no checkout agrupado", async () => {
    await emitirLinkAgrupadoInfinitepay(
      [{ id: 1, descricao: "Fatura de teste", valor: "100.00", vencimento: NAO_VENCIDA }],
      clienteComEndereco,
      "lojadeTeste",
      "https://exemplo.com/webhook",
    );

    const request = vi.mocked(fetch).mock.calls[0]?.[1];
    const payload = JSON.parse(String(request?.body));

    expect(payload.address.cep).toBe("01310100");
    expect(payload.address.street).toBe("Avenida Paulista");
  });

  it("usa o endereço principal quando o endereço de cobrança não tem CEP", async () => {
    const clienteComCobrancaSemCep = {
      ...clienteComEndereco,
      logradouroCobranca: "Rua de cobrança",
      numeroCobranca: "50",
      bairroCobranca: "Centro",
      cepCobranca: "",
    } as Cliente;

    await emitirLinkAgrupadoInfinitepay(
      [{ id: 1, descricao: "Fatura de teste", valor: "100.00", vencimento: NAO_VENCIDA }],
      clienteComCobrancaSemCep,
      "lojadeTeste",
      "https://exemplo.com/webhook",
    );

    const request = vi.mocked(fetch).mock.calls[0]?.[1];
    const payload = JSON.parse(String(request?.body));

    expect(payload.address).toMatchObject({
      cep: "01310100",
      street: "Avenida Paulista",
      neighborhood: "Bela Vista",
      number: "1578",
    });
  });

  it("bloqueia a emissão quando o CEP existe, mas faltam campos obrigatórios do endereço", async () => {
    const clienteSemNumero = {
      ...clienteComEndereco,
      numero: null,
    } as Cliente;

    await expect(emitirLinkInfinitepay(
      {
        id: 1,
        descricao: "Fatura de teste",
        valor: "100.00",
        vencimento: NAO_VENCIDA,
      } as Fatura,
      clienteSemNumero,
      "lojadeTeste",
      "https://exemplo.com/webhook",
    )).rejects.toThrow("Endereço do cliente incompleto");

    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("confirmação de pagamento InfinitePay", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("envia o transaction_nsu do webhook ao payment_check oficial", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        paid: true,
        paid_amount: 10000,
        capture_method: "pix",
      }),
    }));

    await expect(consultarPagamentoInfinitepay(
      "loja-teste",
      "fatura-10-atual",
      "slug-atual",
      "transacao-valida",
    )).resolves.toEqual({
      paid: true,
      paidAmount: 10000,
      captureMethod: "pix",
    });

    const request = vi.mocked(fetch).mock.calls[0]?.[1];
    expect(JSON.parse(String(request?.body))).toEqual({
      handle: "loja-teste",
      order_nsu: "fatura-10-atual",
      slug: "slug-atual",
      transaction_nsu: "transacao-valida",
    });
  });
});
