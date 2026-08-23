import { describe, expect, it } from "vitest";
import { formatReemissaoToast } from "./format";

describe("formatReemissaoToast", () => {
  it.each([
    {
      nome: "aumento",
      valorAnterior: 1000,
      valorNovo: 1234.56,
      deltaValor: 234.56,
      descricao: "Anterior R$\u00a01.000,00 (Δ +R$\u00a0234,56)",
    },
    {
      nome: "redução",
      valorAnterior: 1234.56,
      valorNovo: 1000,
      deltaValor: -234.56,
      descricao: "Anterior R$\u00a01.234,56 (Δ -R$\u00a0234,56)",
    },
  ])("avisa quando há $nome do valor, com reais formatados", ({
    valorAnterior,
    valorNovo,
    deltaValor,
    descricao,
  }) => {
    expect(formatReemissaoToast({ valorAnterior, valorNovo, deltaValor })).toEqual({
      title: `Boleto reemitido — novo valor ${valorNovo === 1000 ? "R$\u00a01.000,00" : "R$\u00a01.234,56"}`,
      description: descricao,
      variant: "destructive",
    });
  });

  it("informa o novo valor sem inventar um valor anterior quando ele é desconhecido", () => {
    expect(formatReemissaoToast({
      valorAnterior: null,
      valorNovo: 987.65,
      deltaValor: 12.34,
    })).toEqual({
      title: "Boleto reemitido com novo valor R$\u00a0987,65",
    });
  });

  it("confirma de forma neutra quando o valor não mudou", () => {
    expect(formatReemissaoToast({
      valorAnterior: 987.65,
      valorNovo: 987.65,
      deltaValor: 0,
    })).toEqual({
      title: "Boleto reemitido com sucesso",
      description: "Novo valor R$\u00a0987,65 (mesmo valor do boleto anterior)",
    });
  });
});