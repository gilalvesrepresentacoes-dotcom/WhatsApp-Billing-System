import https from "node:https";
import { logger } from "../lib/logger";

const PEDIDOOK_BASE = "https://api.pedidook.com.br/v1";

export function isPedidookConfigured(): boolean {
  return !!(
    process.env["PEDIDOOK_API_TOKEN"] &&
    process.env["PEDIDOOK_TOKEN_PARCEIRO"]
  );
}

function getHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "token_pedidook": process.env["PEDIDOOK_API_TOKEN"] ?? "",
    "token_parceiro": process.env["PEDIDOOK_TOKEN_PARCEIRO"] ?? "",
  };
}

function httpsGet(url: string, headers: Record<string, string>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const options = {
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: "GET",
      headers,
    };
    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
      res.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve(data);
        }
      });
    });
    req.on("error", reject);
    req.setTimeout(30000, () => { req.destroy(new Error("timeout")); });
    req.end();
  });
}

export interface PedidookCliente {
  id: string;
  id_parceiro?: string | null;
  nome_fantasia?: string | null;
  razao_social?: string | null;
  cpf_cnpj?: string | null;
  telefone?: string | null;
  celular?: string | null;
  email?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  estado?: string | null;
  cep?: string | null;
  ativo?: boolean | null;
}

export interface PedidookPedido {
  id: string;
  id_parceiro?: string | null;
  numero?: string | null;
  data?: string | null;
  data_faturamento?: string | null;
  previsao_entrega?: string | null;
  valor_total?: number | string | null;
  valor_liquido?: number | string | null;
  situacao?: string | null;
  cliente?: { id: string; nome?: string | null } | null;
  observacoes?: string | null;
  vendedor?: string | null;
  representada?: string | null;
  forma_pagamento?: string | null;
  parcelas?: number | null;
}

interface PedidookListResponse<T> {
  registros?: T[];
  href_proxima_pagina?: string | null;
  erros?: Array<{ codigo: number; mensagem: string }>;
}

async function fetchAll<T>(path: string): Promise<T[]> {
  const headers = getHeaders();
  const results: T[] = [];
  let url: string | null = `${PEDIDOOK_BASE}${path}`;

  while (url) {
    const data = await httpsGet(url, headers) as PedidookListResponse<T>;

    if (data.erros && data.erros.length > 0) {
      const msgs = data.erros.map((e) => `[${e.codigo}] ${e.mensagem}`).join("; ");
      throw new Error(`PedidoOk API erro: ${msgs}`);
    }

    const registros = data.registros ?? [];
    results.push(...registros);

    url = data.href_proxima_pagina ?? null;
  }

  return results;
}

export async function fetchClientes(alteradoApos?: string): Promise<PedidookCliente[]> {
  const qs = alteradoApos ? `?alterado_apos=${encodeURIComponent(alteradoApos)}` : "/";
  return fetchAll<PedidookCliente>(`/clientes${qs}`);
}

export async function fetchPedidos(alteradoApos?: string): Promise<PedidookPedido[]> {
  const qs = alteradoApos ? `?alterado_apos=${encodeURIComponent(alteradoApos)}` : "/";
  return fetchAll<PedidookPedido>(`/pedidos${qs}`);
}

export async function testarConexao(): Promise<{ ok: boolean; codigo?: number; mensagem?: string }> {
  const headers = getHeaders();
  try {
    const data = await httpsGet(`${PEDIDOOK_BASE}/clientes/?pagina=1`, headers) as PedidookListResponse<unknown>;
    if (data.erros && data.erros.length > 0) {
      return { ok: false, codigo: data.erros[0]!.codigo, mensagem: data.erros[0]!.mensagem };
    }
    return { ok: true };
  } catch (e: unknown) {
    return { ok: false, mensagem: (e as Error).message };
  }
}
