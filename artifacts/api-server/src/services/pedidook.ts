import https from "node:https";

export const PEDIDOOK_BASE = "https://api.pedidook.com.br/v1";

function gerarSenhaAleatoria(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const specials = "@#!";
  let senha = "";
  for (let i = 0; i < 6; i++) {
    senha += chars[Math.floor(Math.random() * chars.length)];
  }
  senha += specials[Math.floor(Math.random() * specials.length)];
  senha += Math.floor(Math.random() * 90 + 10).toString();
  return senha;
}

export { gerarSenhaAleatoria };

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

export function httpsRequest(
  method: "POST" | "PATCH" | "PUT",
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ status: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const bodyStr = JSON.stringify(body);
    const reqHeaders = {
      ...headers,
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(bodyStr).toString(),
    };
    const options = {
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method,
      headers: reqHeaders,
    };
    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode ?? 0, data: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode ?? 0, data });
        }
      });
    });
    req.on("error", reject);
    req.setTimeout(30000, () => { req.destroy(new Error("timeout")); });
    req.write(bodyStr);
    req.end();
  });
}

export interface PedidookEndereco {
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  cep?: string;
}

export interface PedidookContato {
  nome?: string;
  cargo?: string;
  telefone?: string;
  celular?: string;
  email?: string;
  skype?: string;
  observacao?: string;
}

export interface PedidookItem {
  id_produto?: number;
  quantidade?: number;
  qtd_embalagem?: number;
  embalagem?: string;
  preco_bruto?: number;
  preco_liquido?: number;
  preco_custo?: number;
  percentual_desconto_acrescimo?: number;
  observacao?: string;
  excluido?: boolean;
  ultima_alteracao?: string;
  grades?: unknown[];
}

export interface PedidookCliente {
  id: number;
  id_parceiro?: string | null;
  codigo?: string;
  razao_social?: string;
  fantasia?: string;
  cnpj_cpf?: string;
  ie_rg?: string;
  email_copia_pedido?: string;
  email_xml_nfe?: string;
  telefone?: string;
  observacao?: string;
  atendimento?: string;
  segmento?: string;
  limite_credito?: number;
  latitude?: number;
  longitude?: number;
  excluido?: boolean;
  ponto_de_referencia?: string;
  ultima_alteracao?: string;
  endereco?: PedidookEndereco;
  endereco_cobranca?: PedidookEndereco;
  endereco_entrega?: PedidookEndereco;
  contatos?: PedidookContato[];
  referencias_bancarias?: unknown[];
  referencias_comerciais?: unknown[];
}

export interface PedidookPedido {
  id: number;
  id_parceiro?: string | null;
  id_cliente?: number;
  numero?: number;
  nosso_numero?: string | null;
  situacao?: string;
  status?: string;
  emissao?: string;
  faturamento?: string;
  previsao_entrega?: string;
  ultima_alteracao?: string;
  excluido?: boolean;
  forma_pagamento?: string;
  observacao_cliente?: string;
  observacao_representada?: string;
  id_vendedor?: number;
  ordem_compra?: string;
  valor_desconto_acrescimo?: number;
  tipo_desconto_acrescimo?: string;
  valor_frete?: number;
  condicao_pagamento?: number[];
  base_vencimento?: string;
  id_cond_pagto?: number;
  id_tabela_preco?: number | null;
  transportadora?: string;
  transportadora_contato?: string;
  tipo_frete?: string;
  itens?: PedidookItem[];
}

export interface PedidookCobranca {
  id: number;
  id_pedido?: number | null;
  id_cliente?: number;
  id_parceiro?: number | null;
  valor: number;
  valor_pago?: number;
  acrescimo?: number;
  desconto?: number;
  vencimento?: string;
  pagamento?: string | null;
  emissao?: string;
  forma_pagamento?: string;
  detalhe_forma_pagamento?: string | null;
  observacao?: string | null;
  referente?: string;
  excluido?: boolean;
  ultima_alteracao?: string;
  percentual_multa?: number;
  valor_multa?: number;
  percentual_juros_mensal?: number;
  percentual_juros_cobrado?: number;
  valor_juros?: number;
  dias_juros_cobrado?: number;
}

interface PedidookClienteListResponse {
  clientes?: PedidookCliente[];
  href_proxima_pagina?: string | null;
  erros?: Array<{ codigo: number; mensagem: string }>;
}

interface PedidookPedidoListResponse {
  pedidos?: PedidookPedido[];
  href_proxima_pagina?: string | null;
  erros?: Array<{ codigo: number; mensagem: string }>;
}

interface PedidookCobrancaListResponse {
  cobrancas?: PedidookCobranca[];
  href_proxima_pagina?: string | null;
  erros?: Array<{ codigo: number; mensagem: string }>;
}

function checkErros(data: { erros?: Array<{ codigo: number; mensagem: string }> }): void {
  if (data.erros && data.erros.length > 0) {
    const msgs = data.erros.map((e) => `[${e.codigo}] ${e.mensagem}`).join("; ");
    throw new Error(`PedidoOk API erro: ${msgs}`);
  }
}

export async function fetchClientes(alteradoApos?: string): Promise<PedidookCliente[]> {
  const headers = getHeaders();
  const results: PedidookCliente[] = [];
  const base = alteradoApos
    ? `${PEDIDOOK_BASE}/clientes/?alterado_apos=${encodeURIComponent(alteradoApos)}`
    : `${PEDIDOOK_BASE}/clientes/`;
  let url: string | null = base;

  while (url) {
    const data = await httpsGet(url, headers) as PedidookClienteListResponse;
    checkErros(data);
    results.push(...(data.clientes ?? []));
    url = data.href_proxima_pagina ?? null;
  }

  return results;
}

export async function fetchPedidos(alteradoApos?: string): Promise<PedidookPedido[]> {
  const headers = getHeaders();
  const results: PedidookPedido[] = [];
  const base = alteradoApos
    ? `${PEDIDOOK_BASE}/pedidos/?alterado_apos=${encodeURIComponent(alteradoApos)}`
    : `${PEDIDOOK_BASE}/pedidos/`;
  let url: string | null = base;

  while (url) {
    const data = await httpsGet(url, headers) as PedidookPedidoListResponse;
    checkErros(data);
    results.push(...(data.pedidos ?? []));
    url = data.href_proxima_pagina ?? null;
  }

  return results;
}

export async function fetchCobrancas(alteradoApos?: string): Promise<PedidookCobranca[]> {
  const headers = getHeaders();
  const results: PedidookCobranca[] = [];
  const base = alteradoApos
    ? `${PEDIDOOK_BASE}/cobrancas/?alterado_apos=${encodeURIComponent(alteradoApos)}`
    : `${PEDIDOOK_BASE}/cobrancas/`;
  let url: string | null = base;

  while (url) {
    const data = await httpsGet(url, headers) as PedidookCobrancaListResponse;
    if (data.erros && data.erros.length > 0) {
      throw new Error(`PedidoOk cobranças: ${JSON.stringify(data.erros)}`);
    }
    results.push(...(data.cobrancas ?? []));
    url = data.href_proxima_pagina ?? null;
  }

  return results;
}

export async function fetchRaw(path: string): Promise<unknown> {
  const headers = getHeaders();
  return httpsGet(`${PEDIDOOK_BASE}${path}`, headers);
}

export async function fetchPedidoById(id: number): Promise<PedidookPedido | null> {
  const headers = getHeaders();
  try {
    // PedidoOk retorna {"pedido": {...}} (singular) para GET /pedidos/{id}/
    const data = await httpsGet(`${PEDIDOOK_BASE}/pedidos/${id}/`, headers) as { pedido?: PedidookPedido; pedidos?: PedidookPedido[]; erros?: unknown[]; };
    if (data.erros) return null;
    if (data.pedido) return data.pedido;
    if (data.pedidos && Array.isArray(data.pedidos)) return data.pedidos[0] ?? null;
    // Fallback: objeto direto
    if ("id" in (data as object)) return data as unknown as PedidookPedido;
    return null;
  } catch {
    return null;
  }
}

export async function fetchClienteById(id: number): Promise<PedidookCliente | null> {
  const headers = getHeaders();
  try {
    const data = await httpsGet(`${PEDIDOOK_BASE}/clientes/${id}/`, headers) as PedidookClienteListResponse & PedidookCliente;
    if ((data as { erros?: unknown[] }).erros) return null;
    if ("id" in data) return data as unknown as PedidookCliente;
    if ("clientes" in data && Array.isArray((data as { clientes: unknown[] }).clientes)) {
      return ((data as { clientes: PedidookCliente[] }).clientes)[0] ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

export async function testarConexao(): Promise<{ ok: boolean; codigo?: number; mensagem?: string }> {
  const headers = getHeaders();
  try {
    const data = await httpsGet(`${PEDIDOOK_BASE}/clientes/`, headers) as PedidookClienteListResponse;
    if (data.erros && data.erros.length > 0) {
      return { ok: false, codigo: data.erros[0]!.codigo, mensagem: data.erros[0]!.mensagem };
    }
    return { ok: true };
  } catch (e: unknown) {
    return { ok: false, mensagem: (e as Error).message };
  }
}

export function calcularValorPedido(itens?: PedidookItem[]): number {
  if (!itens || itens.length === 0) return 0;
  return itens.reduce((soma, item) => {
    const preco = item.preco_liquido ?? item.preco_bruto ?? 0;
    const qtd = item.quantidade ?? 1;
    return soma + preco * qtd;
  }, 0);
}

export function mapPedidookStatus(situacao?: string | null): "pendente" | "atrasado" | "pago" {
  if (!situacao) return "pendente";
  // Normaliza: minúsculas + remove acentos para comparação robusta
  const s = situacao.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  // Termos que indicam recebimento/baixa FINANCEIRA confirmada
  // "concluido" e "entregue" indicam conclusão do PEDIDO, não do PAGAMENTO
  // → ficam como pendente para que o vencimento determine a vencer/vencido
  if (
    s.includes("pago") ||
    s.includes("baixado") ||
    s.includes("liquidado") ||
    s.includes("quitado") ||
    s.includes("recebido")
  ) return "pago";

  // Termos que indicam inadimplência / cancelamento
  if (s.includes("cancelado") || s.includes("vencido") || s.includes("inadimplente") || s.includes("devolvido")) return "atrasado";

  // "faturado", "concluido", "entregue", "aprovado", "pendente", etc.
  // → cobrança em aberto; vencimento determina "a vencer" ou "vencido"
  return "pendente";
}

export function normalizarCnpjCpf(raw?: string): { cnpj: string | null; documento: string | null } {
  if (!raw) return { cnpj: null, documento: null };
  const limpo = raw.replace(/\D/g, "");
  if (limpo.length === 14) return { cnpj: limpo, documento: null };
  if (limpo.length === 11) return { cnpj: null, documento: limpo };
  return { cnpj: null, documento: raw };
}
