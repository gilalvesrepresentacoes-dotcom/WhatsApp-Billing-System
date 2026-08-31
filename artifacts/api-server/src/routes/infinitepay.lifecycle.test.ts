import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHECKOUT_RENEWAL_AGE_MS,
  checkoutPrecisaRenovacao,
  executarRenovacaoUnica,
  lerHistoricoCheckouts,
  preservarCheckoutAtual,
} from "./infinitepay.js";

describe("ciclo de vida dos checkouts InfinitePay", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("mantém um checkout recente e renova ao completar 48 horas", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-31T12:00:00Z"));

    expect(checkoutPrecisaRenovacao(new Date(Date.now() - CHECKOUT_RENEWAL_AGE_MS + 1))).toBe(false);
    expect(checkoutPrecisaRenovacao(new Date(Date.now() - CHECKOUT_RENEWAL_AGE_MS))).toBe(true);
    expect(checkoutPrecisaRenovacao(null)).toBe(true);
  });

  it("preserva o checkout anterior para reconhecer webhooks atrasados", () => {
    const historico = preservarCheckoutAtual({
      infinitepayLink: "https://checkout.infinitepay.io/antigo",
      infinitepayOrderNsu: "fatura-10-antigo",
      infinitepaySlug: "slug-antigo",
      infinitepayCheckoutCreatedAt: new Date("2026-08-20T12:00:00Z"),
      infinitepayLinksHistorico: null,
    });

    expect(lerHistoricoCheckouts(historico)).toEqual([
      {
        link: "https://checkout.infinitepay.io/antigo",
        orderNsu: "fatura-10-antigo",
        slug: "slug-antigo",
        createdAt: "2026-08-20T12:00:00.000Z",
      },
    ]);
  });

  it("não duplica uma entrada que já existe no histórico", () => {
    const existente = JSON.stringify([
      {
        link: "https://checkout.infinitepay.io/antigo",
        orderNsu: "fatura-10-antigo",
        slug: "slug-antigo",
        createdAt: "2026-08-20T12:00:00.000Z",
      },
    ]);

    expect(preservarCheckoutAtual({
      infinitepayLink: "https://checkout.infinitepay.io/antigo",
      infinitepayOrderNsu: "fatura-10-antigo",
      infinitepaySlug: "slug-antigo",
      infinitepayCheckoutCreatedAt: new Date("2026-08-20T12:00:00Z"),
      infinitepayLinksHistorico: existente,
    })).toBe(existente);
  });

  it("compartilha a mesma renovação entre cliques simultâneos", async () => {
    let concluir!: (valor: string) => void;
    const renovacao = vi.fn(() => new Promise<string>((resolve) => {
      concluir = resolve;
    }));

    const primeira = executarRenovacaoUnica("fatura:10", renovacao);
    const segunda = executarRenovacaoUnica("fatura:10", renovacao);

    expect(renovacao).toHaveBeenCalledOnce();
    concluir("novo-link");

    await expect(Promise.all([primeira, segunda])).resolves.toEqual(["novo-link", "novo-link"]);
  });

  it("libera uma renovação que falhou para permitir nova tentativa", async () => {
    const falha = vi.fn().mockRejectedValueOnce(new Error("indisponível"));
    await expect(executarRenovacaoUnica("fatura:11", falha)).rejects.toThrow("indisponível");

    const sucesso = vi.fn().mockResolvedValue("novo-link");
    await expect(executarRenovacaoUnica("fatura:11", sucesso)).resolves.toBe("novo-link");
    expect(sucesso).toHaveBeenCalledOnce();
  });
});