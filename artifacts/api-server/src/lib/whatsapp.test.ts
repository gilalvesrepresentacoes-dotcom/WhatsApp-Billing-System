import { describe, expect, it } from "vitest";
import type { Cliente, Fatura } from "@workspace/db/schema";
import { buildTemplateVars } from "./whatsapp.js";

const cliente = {
  nome: "Cliente de teste",
  telefone: "11999999999",
} as Cliente;

function criarFatura(overrides: Partial<Fatura> = {}): Fatura {
  return {
    id: 10,
    valor: "100.00",
    vencimento: "2026-09-20",
    linkPagamento: "https://cobrawhats.example/api/infinitepay/pay/10",
    infinitepayLink: "https://checkout.infinitepay.io/checkout-antigo",
    ...overrides,
  } as Fatura;
}

describe("links em mensagens de WhatsApp", () => {
  it("sempre prioriza o link curto estável sobre o checkout InfinitePay direto", () => {
    const vars = buildTemplateVars(
      criarFatura(),
      cliente,
      "Empresa de teste",
      0,
      20,
    );

    expect(vars.link).toBe("https://cobrawhats.example/api/infinitepay/pay/10");
  });

  it("mantém compatibilidade com cobranças antigas que ainda não têm link curto", () => {
    const vars = buildTemplateVars(
      criarFatura({ linkPagamento: null }),
      cliente,
      "Empresa de teste",
      0,
      20,
    );

    expect(vars.link).toBe("https://checkout.infinitepay.io/checkout-antigo");
  });
});