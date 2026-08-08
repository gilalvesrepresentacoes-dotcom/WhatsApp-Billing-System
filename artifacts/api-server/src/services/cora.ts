import https from "node:https";
import crypto from "node:crypto";
import { logger } from "../lib/logger";

// Host mTLS: token + invoices (Integração Direta)
const AUTH_PROD = "matls-clients.api.cora.com.br";
const AUTH_STAGE = "matls-clients.api.stage.cora.com.br";
// Host da API de negócio (invoices via mTLS)
const API_PROD = "matls-clients.api.cora.com.br";
const API_STAGE = "matls-clients.api.stage.cora.com.br";
// Host para gerenciamento de webhooks/endpoints — mesmo host mTLS, sem prefixo /v2/
const WEBHOOK_MGMT_HOST_PROD = "matls-clients.api.cora.com.br";
const WEBHOOK_MGMT_HOST_STAGE = "matls-clients.api.stage.cora.com.br";

interface CoraToken {
  access_token: string;
  expires_at: number;
}

let cachedToken: CoraToken | null = null;

/**
 * Retorna true quando o status da Cora indica boleto cancelado.
 * Aceita ambas as grafias: "CANCELLED" (padrão interno) e "CANCELED" (retornado pela Cora).
 */
export function isStatusCancelado(status: string | null | undefined): boolean {
  const s = (status ?? "").toUpperCase();
  return s === "CANCELLED" || s === "CANCELED";
}

export function isCoraConfigured(): boolean {
  return !!(
    process.env["CORA_CLIENT_ID"] &&
    process.env["CORA_CERTIFICATE"] &&
    process.env["CORA_PRIVATE_KEY"]
  );
}

function extractPemType(raw: string | undefined): string {
  if (!raw) return "ausente";
  const m = raw.match(/-----BEGIN ([^-]+)-----/);
  return m ? m[1].trim() : "tipo_desconhecido";
}

export function getCoraDiagnostico(): {
  certTipo: string;
  keyTipo: string;
  parValido: boolean;
  parErro: string | null;
} {
  const certTipo = extractPemType(process.env["CORA_CERTIFICATE"]);
  const keyTipo = extractPemType(process.env["CORA_PRIVATE_KEY"]);

  let parValido = false;
  let parErro: string | null = null;
  try {
    const certPem = normalizePem(process.env["CORA_CERTIFICATE"]);
    const keyPem = normalizePem(process.env["CORA_PRIVATE_KEY"]);
    if (!certPem || !keyPem) throw new Error("cert ou key ausente");

    // Validate via crypto: compare public key of cert vs public key derived from private key
    const x509 = new crypto.X509Certificate(certPem);
    const pubFromCert = x509.publicKey.export({ type: "pkcs1", format: "pem" });

    const privKey = crypto.createPrivateKey(keyPem);
    const pubFromKey = crypto.createPublicKey(privKey).export({ type: "pkcs1", format: "pem" });

    if (pubFromCert !== pubFromKey) throw new Error("chave_publica_do_certificado_nao_bate_com_a_chave_privada");
    parValido = true;
  } catch (e: unknown) {
    parErro = (e as { message?: string })?.message ?? String(e);
  }

  return { certTipo, keyTipo, parValido, parErro };
}

export function getAmbiente(): "producao" | "stage" {
  const v = process.env["CORA_AMBIENTE"];
  return v === "stage" ? "stage" : "producao";
}

function getAuthHost(): string {
  return getAmbiente() === "stage" ? AUTH_STAGE : AUTH_PROD;
}

function getApiHost(): string {
  return getAmbiente() === "stage" ? API_STAGE : API_PROD;
}

function getWebhookMgmtHost(): string {
  return getAmbiente() === "stage" ? WEBHOOK_MGMT_HOST_STAGE : WEBHOOK_MGMT_HOST_PROD;
}

/** @deprecated use getAuthHost() ou getApiHost() */
function getHost(): string {
  return getAuthHost();
}

function normalizePem(raw: string | undefined): string | undefined {
  if (!raw) return undefined;

  // Convert literal escape sequences to real characters
  let pem = raw
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .trim();

  // Remove surrounding quotes that some secret managers add
  if ((pem.startsWith('"') && pem.endsWith('"')) || (pem.startsWith("'") && pem.endsWith("'"))) {
    pem = pem.slice(1, -1).trim();
  }

  // Reconstruct PEM: extract header, raw base64 body, footer
  // This handles certs stored with spaces instead of newlines
  const match = pem.match(/^(-----BEGIN [^-]+-----)([\s\S]*?)(-----END [^-]+-----)[\s]*$/);
  if (match) {
    const header = match[1];
    const rawBody = match[2].replace(/[\s]/g, ""); // strip ALL whitespace from body
    const footer = match[3];
    // Re-wrap body in 64-char lines (standard PEM)
    const lines: string[] = [];
    for (let i = 0; i < rawBody.length; i += 64) {
      lines.push(rawBody.slice(i, i + 64));
    }
    pem = `${header}\n${lines.join("\n")}\n${footer}\n`;
  }

  return pem;
}

function createAgent(): https.Agent {
  const cert = normalizePem(process.env["CORA_CERTIFICATE"]);
  const key = normalizePem(process.env["CORA_PRIVATE_KEY"]);
  return new https.Agent({ cert, key });
}

function httpsRequest(
  host: string,
  path: string,
  method: string,
  body: string | null,
  headers: Record<string, string>,
  agent: https.Agent
): Promise<{ status: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    const finalHeaders: Record<string, string | number> = { ...headers };
    if (body) {
      finalHeaders["Content-Length"] = Buffer.byteLength(body);
    }

    const req = https.request(
      { hostname: host, path, method, headers: finalHeaders, agent },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => (raw += chunk));
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode ?? 0, data: JSON.parse(raw) });
          } catch {
            resolve({ status: res.statusCode ?? 0, data: raw });
          }
        });
      }
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function getToken(): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expires_at > now + 60_000) {
    return cachedToken.access_token;
  }

  const clientId = process.env["CORA_CLIENT_ID"]!;
  const agent = createAgent();
  const host = getHost();
  const body = `grant_type=client_credentials&client_id=${encodeURIComponent(clientId)}`;

  const res = await httpsRequest(host, "/token", "POST", body, {
    "Content-Type": "application/x-www-form-urlencoded",
  }, agent);

  if (res.status !== 200) {
    throw new Error(`Cora auth falhou (${res.status}): ${JSON.stringify(res.data)}`);
  }

  const { access_token, expires_in } = res.data as { access_token: string; expires_in: number };
  cachedToken = { access_token, expires_at: now + expires_in * 1000 };
  return access_token;
}

export interface CoraInvoiceResult {
  id: string;
  status: string;
  barcode?: string;
  pixQrCode?: string;
  pixKey?: string;
  boletoUrl?: string;
  ourNumber?: string;
}

export interface EmitirBoletoInput {
  faturaId: number;
  valor: number;
  vencimento: string;
  clienteNome: string;
  clienteDocumento?: string | null;
  clienteEmail?: string | null;
  descricao?: string | null;
  /**
   * Quando `true`, sinaliza que multa e/ou juros já estão embutidos em `valor`
   * (calculados via calcularValorEfetivo). Nesse caso, os encargos automáticos
   * da Cora são zerados explicitamente no payload do boleto para evitar dupla cobrança.
   */
  desabilitarEncargosAutomaticos?: boolean;
}

export async function emitirBoleto(input: EmitirBoletoInput): Promise<CoraInvoiceResult> {
  if (!isCoraConfigured()) throw new Error("Cora não configurado");

  const token = await getToken();
  const agent = createAgent();
  const host = getHost();

  const docDigits = input.clienteDocumento?.replace(/\D/g, "") ?? "";
  const docType = docDigits.length === 11 ? "CPF" : "CNPJ";

  const customer: Record<string, unknown> = { name: input.clienteNome };
  if (docDigits) customer["document"] = { identity: docDigits, type: docType };
  if (input.clienteEmail) customer["email"] = input.clienteEmail;

  const serviceName = input.descricao?.trim() || `Fatura #${input.faturaId}`;

  // Code único por tentativa: evita rejeição por código duplicado quando
  // uma emissão anterior chegou à Cora mas falhou antes de salvar o coraInvoiceId no banco.
  const code = `${input.faturaId}-${Date.now().toString(36)}`;
  const amount = Math.round(input.valor * 100);

  // Quando multa/juros já estão embutidos no valor efetivo, zerar explicitamente
  // os encargos automáticos da Cora para evitar dupla cobrança.
  //
  // ✅ VERIFICADO em produção (2026-08-08): A Cora aceita payment_terms.fine e
  // payment_terms.interest com amount=0 no payload de criação de boleto — retorna HTTP 200.
  // A Cora normaliza amount=0 para null na resposta (sem fine/interest configurados).
  // Referência: https://developers.cora.com.br/reference/criação-de-invoices
  let paymentTerms: Record<string, unknown> | undefined;
  if (input.desabilitarEncargosAutomaticos) {
    // Dia seguinte ao vencimento como data de início da multa (zerada)
    const dueDateObj = new Date(input.vencimento + "T00:00:00");
    dueDateObj.setDate(dueDateObj.getDate() + 1);
    const fineDate = dueDateObj.toISOString().slice(0, 10);
    paymentTerms = {
      due_date: input.vencimento,
      fine: { date: fineDate, type: "PERCENTAGE", amount: 0 },
      interest: { type: "MONTHLY_PERCENTAGE", amount: 0 },
    };
    logger.info(
      { faturaId: input.faturaId, code },
      "Cora emitir boleto — encargos automáticos zerados (multa/juros já embutidos no valor)"
    );
  }

  const bodyObj: Record<string, unknown> = {
    code,
    amount,
    due_date: input.vencimento,
    customer,
    services: [{ name: serviceName.slice(0, 80), amount }],
    ...(paymentTerms ? { payment_terms: paymentTerms } : {}),
  };
  const body = JSON.stringify(bodyObj);

  logger.info({ faturaId: input.faturaId, code, amount, due_date: input.vencimento, desabilitarEncargos: !!input.desabilitarEncargosAutomaticos }, "Cora emitir boleto — payload enviado");

  const res = await httpsRequest(host, "/v2/invoices", "POST", body, {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
    "Idempotency-Key": crypto.randomUUID(),
  }, agent);

  if (res.status !== 201 && res.status !== 200) {
    const raw = typeof res.data === "string" ? res.data : JSON.stringify(res.data);
    logger.error({ faturaId: input.faturaId, code, status: res.status, body: raw }, "Cora emitir falhou");
    throw new Error(`Cora emitir falhou (${res.status}): ${raw || "(resposta vazia — provável erro interno da Cora)"}`);
  }

  const d = res.data as Record<string, unknown>;
  const pix = d["pix"] as Record<string, unknown> | undefined;
  const pdf = d["pdf"] as Record<string, unknown> | undefined;
  const paymentOptions = d["payment_options"] as Record<string, unknown> | undefined;
  const bankSlip = paymentOptions?.["bank_slip"] as Record<string, unknown> | undefined;

  return {
    id: d["id"] as string,
    status: (d["status"] as string) ?? "ISSUED",
    barcode: d["barcode"] as string | undefined,
    pixQrCode: (pix?.["qr_code"] ?? d["pix_qr_code"]) as string | undefined,
    pixKey: (pix?.["key"] ?? d["pix_key"]) as string | undefined,
    boletoUrl: (pdf?.["url"] ?? d["pdf_url"]) as string | undefined,
    ourNumber: (bankSlip?.["our_number"] as string | undefined) ?? undefined,
  };
}

export async function cancelarBoleto(coraInvoiceId: string): Promise<void> {
  if (!isCoraConfigured()) throw new Error("Cora não configurado");

  const token = await getToken();
  const agent = createAgent();
  const host = getHost();

  const res = await httpsRequest(
    host,
    `/v2/invoices/${coraInvoiceId}/cancel`,
    "POST",
    "{}",
    {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "Idempotency-Key": crypto.randomUUID(),
    },
    agent
  );

  if (res.status !== 200 && res.status !== 204) {
    const raw = typeof res.data === "string" ? res.data : JSON.stringify(res.data);
    throw new Error(`Cora cancelar falhou (${res.status}): ${raw}`);
  }
}

export interface CoraInvoiceDetalhes {
  status: string;
  totalAmount?: number;
  pagoR?: number;
  multaR?: number;
  jurosR?: number;
  dataPagamento?: Date;
  formaPagamento?: string;
}

export async function consultarBoleto(coraInvoiceId: string): Promise<CoraInvoiceDetalhes> {
  if (!isCoraConfigured()) throw new Error("Cora não configurado");

  const token = await getToken();
  const agent = createAgent();
  const host = getHost();

  const res = await httpsRequest(host, `/v2/invoices/${coraInvoiceId}`, "GET", null, {
    Authorization: `Bearer ${token}`,
  }, agent);

  if (res.status !== 200) {
    throw new Error(`Cora consultar falhou (${res.status}): ${JSON.stringify(res.data)}`);
  }

  const d = res.data as Record<string, unknown>;
  const payment = d["payment"] as Record<string, unknown> | undefined;

  // Cora representa valores em centavos (inteiros)
  const centavosParaReais = (v: unknown): number | undefined => {
    const n = typeof v === "number" ? v : (typeof v === "string" ? parseInt(v, 10) : undefined);
    return n != null && !isNaN(n) ? n / 100 : undefined;
  };

  const paidAt = payment?.["paid_at"] as string | undefined;

  return {
    status: d["status"] as string,
    totalAmount: centavosParaReais(d["total_amount"]),
    pagoR: centavosParaReais(payment?.["amount"] ?? d["paid_amount"]),
    multaR: centavosParaReais(payment?.["fine"]),
    jurosR: centavosParaReais(payment?.["interest"]),
    dataPagamento: paidAt ? new Date(paidAt) : undefined,
    formaPagamento: (payment?.["payment_method"] ?? d["payment_method"]) as string | undefined,
  };
}

export interface CoraEndpoint {
  id: string;
  url: string;
  active: boolean;
}

export interface CoraInvoiceDetalhe {
  coraId: string;
  code: string | null;
  ourNumber: string | null;
  customerDocument: string | null;
  customerName: string | null;
  serviceName: string | null;
  totalAmount: number;
  dueDate: string | null;
  status: string;
}

export async function listarCoraInvoicesComDetalhes(): Promise<CoraInvoiceDetalhe[]> {
  if (!isCoraConfigured()) throw new Error("Cora não configurado");

  const token = await getToken();
  const agent = createAgent();
  const host = getApiHost();
  const authHeader = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  interface ListItem {
    id: string;
    status: string;
    customer_document: string | null;
    customer_name: string | null;
    total_amount: number;
    due_date: string | null;
  }

  const allItems: ListItem[] = [];
  let nextPageToken: string | null = null;

  do {
    const path = nextPageToken
      ? `/v2/invoices?page_token=${encodeURIComponent(nextPageToken)}`
      : `/v2/invoices`;
    const res = await httpsRequest(host, path, "GET", null, authHeader, agent);
    if (res.status !== 200) {
      throw new Error(`Cora listar invoices falhou (${res.status}): ${JSON.stringify(res.data)}`);
    }
    const data = res.data as { items?: ListItem[]; next_page?: string | null };
    allItems.push(...(data.items ?? []));
    nextPageToken = data.next_page ?? null;
  } while (nextPageToken);

  const results: CoraInvoiceDetalhe[] = [];

  for (const item of allItems) {
    try {
      const det = await httpsRequest(host, `/v2/invoices/${item.id}`, "GET", null, authHeader, agent);
      if (det.status !== 200) continue;

      const d = det.data as {
        id: string;
        code?: string;
        status: string;
        total_amount: number;
        payment_terms?: { due_date?: string };
        customer?: { name?: string; document?: { identity?: string } };
        services?: Array<{ name?: string }>;
        payment_options?: { bank_slip?: { our_number?: string } };
      };

      results.push({
        coraId: item.id,
        code: d.code ?? null,
        ourNumber: d.payment_options?.bank_slip?.our_number ?? null,
        customerDocument: d.customer?.document?.identity ?? item.customer_document,
        customerName: d.customer?.name ?? item.customer_name,
        serviceName: d.services?.[0]?.name ?? null,
        totalAmount: d.total_amount ?? item.total_amount,
        dueDate: d.payment_terms?.due_date ?? item.due_date,
        status: d.status ?? item.status,
      });
    } catch {
      // pular invoice com erro
    }
  }

  return results;
}

export async function listarWebhooks(): Promise<CoraEndpoint[]> {
  if (!isCoraConfigured()) throw new Error("Cora não configurado");

  const token = await getToken();
  const agent = createAgent();
  const host = getWebhookMgmtHost();

  // Cora: GET /endpoints/ (host: api.cora.com.br, sem prefixo /v2/)
  const res = await httpsRequest(host, "/endpoints/", "GET", null, {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  }, agent);

  if (res.status !== 200) {
    throw new Error(`Cora listar webhooks falhou (${res.status}): ${JSON.stringify(res.data)}`);
  }

  const d = res.data as { items?: CoraEndpoint[] } | CoraEndpoint[];
  const items = Array.isArray(d) ? d : (d.items ?? []);
  return items;
}

export async function registrarWebhook(webhookUrl: string): Promise<{ endpointId: string; notifications: string[] }> {
  if (!isCoraConfigured()) throw new Error("Cora não configurado");

  const token = await getToken();
  const agent = createAgent();
  const host = getWebhookMgmtHost();

  // Cora API: POST /endpoints/ com { url, resource, trigger } por chamada
  // Host: api.cora.com.br (não matls-clients)
  // Docs: https://developers.cora.com.br/reference/criação-de-endpoints
  const triggers: Array<{ resource: string; trigger: string }> = [
    { resource: "invoice", trigger: "paid" },
    { resource: "invoice", trigger: "compensated" },
  ];

  const endpointIds: string[] = [];

  for (const { resource, trigger } of triggers) {
    const res = await httpsRequest(
      host,
      "/endpoints/",
      "POST",
      JSON.stringify({ url: webhookUrl, resource, trigger }),
      {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "Idempotency-Key": crypto.randomUUID(),
      },
      agent
    );

    if (res.status !== 201 && res.status !== 200) {
      throw new Error(
        `Cora registrar webhook (${resource}/${trigger}) falhou (${res.status}): ${JSON.stringify(res.data)}`
      );
    }

    const d = res.data as Record<string, unknown>;
    endpointIds.push((d["id"] as string) ?? "");
  }

  return { endpointId: endpointIds[0] ?? "", notifications: endpointIds };
}
