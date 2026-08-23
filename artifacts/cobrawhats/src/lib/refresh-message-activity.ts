import type { QueryClient } from "@tanstack/react-query";
import {
  getGetDashboardStatsQueryKey,
  getGetEnviosRecentesQueryKey,
  getListEnviosQueryKey,
  getListFaturasQueryKey,
} from "@workspace/api-client-react";

/**
 * Atualiza todos os dados que exibem o histórico e a última ação de cobrança.
 * O registro fica no servidor; esta função apenas garante que a navegação não
 * reaproveite uma lista em cache após salvar ou reenviar uma mensagem.
 */
export async function refreshMessageActivity(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getListEnviosQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetDashboardStatsQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetEnviosRecentesQueryKey() }),
    queryClient.invalidateQueries({
      predicate: (query) => {
        const key = query.queryKey[0];
        return typeof key === "string" && /^\/api\/clientes\/\d+\/historico$/.test(key);
      },
    }),
  ]);
}