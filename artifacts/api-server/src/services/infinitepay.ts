import type { Fatura, Cliente } from "@workspace/db/schema";
import { logger } from "../lib/logger";

const API_BASE = "https://api.checkout.infinitepay.io";

export function isInfinitepayConfigured(): boolean {
  return !!process.env["INFINITEPAY_HANDLE"];
}

export function getInfinitepayHandle(): string | undefined {
  return process.env["INFINITEPAY_HANDLE"];
}

export interface InfinitepayLinkResult {
  link: string;
  orderNsu: string;
  slug?: string;
}

export async function emitirLinkInfinitepay(
  fatura: Fatura,
  cliente: Cliente,
  handle: string,
  webhookUrl: string,
  redirectUrl?: string
): Promise<InfinitepayLinkResult> {
  const valorCentavos = Math.round(parseFloat(fatura.valor) * 100);
  const orderNsu = `fatura-${fatura.id}-${Date.now()}`;

  const descricao = fatura.descricao
    ? fatura.descricao.slice(0, 100)
    : `Fatura #${fatura.id}`;

  const payload: Record<string, unknown> = {
    handle,
    items: [
      {
        quantity: 1,
        price: valorCentavos,
        description: descricao,
      },
    ],
    order_nsu: orderNsu,
    webhook_url: webhookUrl,
  };

  if (cliente.nome || cliente.telefone) {
    payload.customer = {
      name: cliente.nome || undefined,
      phone_number: cliente.telefone
        ? normalizePhone(cliente.telefone)
        : undefined,
    };
  }

  if (redirectUrl) {
    payload.redirect_url = redirectUrl;
  }

  const resp = await fetch(`${API_BASE}/links`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    logger.error({ status: resp.status, body }, "Erro InfinitePay ao emitir link");
    throw new Error(`InfinitePay retornou ${resp.status}: ${body}`);
  }

  const data = (await resp.json()) as {
    link?: string;
    url?: string;
    payment_link?: string;
    slug?: string;
    order_nsu?: string;
  };

  const link = data.link ?? data.url ?? data.payment_link;
  if (!link) {
    logger.error({ data }, "InfinitePay não retornou link na resposta");
    throw new Error("InfinitePay não retornou o link de pagamento");
  }

  return {
    link,
    orderNsu: data.order_nsu ?? orderNsu,
    slug: data.slug,
  };
}

export async function consultarPagamentoInfinitepay(
  handle: string,
  orderNsu: string,
  slug?: string
): Promise<{ paid: boolean; captureMethod?: string; paidAmount?: number }> {
  const payload: Record<string, string> = { handle, order_nsu: orderNsu };
  if (slug) payload.slug = slug;

  const resp = await fetch(`${API_BASE}/payment_check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error(`InfinitePay payment_check retornou ${resp.status}: ${body}`);
  }

  const data = (await resp.json()) as {
    paid?: boolean;
    capture_method?: string;
    paid_amount?: number;
  };

  return {
    paid: data.paid ?? false,
    captureMethod: data.capture_method,
    paidAmount: data.paid_amount,
  };
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) return `+${digits}`;
  if (digits.length === 11 || digits.length === 10) return `+55${digits}`;
  return `+55${digits}`;
}
