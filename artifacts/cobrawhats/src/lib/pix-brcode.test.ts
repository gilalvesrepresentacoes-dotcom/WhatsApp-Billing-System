import { describe, expect, it } from "vitest";
import { gerarPixBrCodeComChaveSelecionada } from "./pix-brcode";

const CHAVE_PRINCIPAL = "11111111-1111-4111-8111-111111111111";
const CHAVE_SECUNDARIA = "22222222-2222-4222-8222-222222222222";

describe("BR Code do composer com chave PIX selecionada", () => {
  it("gera o payload da segunda chave, não da primeira", () => {
    const cobranca = gerarPixBrCodeComChaveSelecionada(
      [{ valor: CHAVE_PRINCIPAL }, { valor: CHAVE_SECUNDARIA }],
      1,
      {
        valor: 125.5,
        nomeRecebedor: "COBRAWHATS TESTE",
        cidadeRecebedor: "SAO PAULO",
        txid: "FAT123",
        descricao: "Fatura de teste",
      },
    );

    expect(cobranca).toEqual(
      expect.objectContaining({
        chaveIndice: 1,
        pixCode: expect.any(String),
      }),
    );
    expect(cobranca?.pixCode).toContain(CHAVE_SECUNDARIA);
    expect(cobranca?.pixCode).not.toContain(CHAVE_PRINCIPAL);
  });

  it("só retorna à primeira chave se a escolha anterior deixou de existir", () => {
    const cobranca = gerarPixBrCodeComChaveSelecionada(
      [{ valor: CHAVE_PRINCIPAL }],
      1,
      {
        valor: 125.5,
        nomeRecebedor: "COBRAWHATS TESTE",
        cidadeRecebedor: "SAO PAULO",
      },
    );

    expect(cobranca?.chaveIndice).toBe(0);
    expect(cobranca?.pixCode).toContain(CHAVE_PRINCIPAL);
  });
});