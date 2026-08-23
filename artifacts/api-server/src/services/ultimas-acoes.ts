export type RegistroUltimaAcao = {
  faturaId: number | null;
  tipoMensagem: string;
  criadoEm: Date;
};

export type UltimaAcaoPorFatura = Map<number, Omit<RegistroUltimaAcao, "faturaId">>;

/**
 * A consulta de envios chega em ordem decrescente de criação. Por isso, o
 * primeiro registro de cada fatura é a última ação exibida nas telas.
 */
export function mapearUltimasAcoes(envios: RegistroUltimaAcao[]): UltimaAcaoPorFatura {
  const ultimasAcoes: UltimaAcaoPorFatura = new Map();

  for (const envio of envios) {
    if (envio.faturaId == null || ultimasAcoes.has(envio.faturaId)) continue;
    ultimasAcoes.set(envio.faturaId, {
      tipoMensagem: envio.tipoMensagem,
      criadoEm: envio.criadoEm,
    });
  }

  return ultimasAcoes;
}