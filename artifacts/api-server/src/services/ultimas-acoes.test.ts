import { describe, expect, it } from "vitest";
import { mapearUltimasAcoes } from "./ultimas-acoes";

describe("mapearUltimasAcoes", () => {
  it("preserva o envio mais recente de cada fatura", () => {
    const maisRecente = new Date("2026-08-23T15:30:00.000Z");
    const maisAntigo = new Date("2026-08-20T10:00:00.000Z");

    const acoes = mapearUltimasAcoes([
      { faturaId: 12, tipoMensagem: "formal", criadoEm: maisRecente },
      { faturaId: 12, tipoMensagem: "atraso_curto", criadoEm: maisAntigo },
      { faturaId: null, tipoMensagem: "preventiva", criadoEm: maisRecente },
    ]);

    expect(acoes.get(12)).toEqual({
      tipoMensagem: "formal",
      criadoEm: maisRecente,
    });
    expect(acoes.size).toBe(1);
  });
});