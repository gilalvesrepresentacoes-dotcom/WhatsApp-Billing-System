import { pgTable, text, serial, timestamp, numeric, integer, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { clientesTable } from "./clientes";

export const faturasTable = pgTable("faturas", {
  id: serial("id").primaryKey(),
  clienteId: integer("cliente_id").notNull().references(() => clientesTable.id, { onDelete: "cascade" }),
  descricao: text("descricao"),
  valor: numeric("valor", { precision: 12, scale: 2 }).notNull(),
  vencimento: date("vencimento").notNull(),
  emissao: date("emissao"),
  status: text("status", { enum: ["pendente", "atrasado", "pago", "parcial"] }).notNull().default("pendente"),
  dataPagamento: timestamp("data_pagamento", { withTimezone: true }),
  pagoR: numeric("pago_r", { precision: 12, scale: 2 }),
  saldoRestante: numeric("saldo_restante", { precision: 12, scale: 2 }),
  descontoR: numeric("desconto_r", { precision: 10, scale: 2 }),
  abatimentoR: numeric("abatimento_r", { precision: 10, scale: 2 }),
  multaR: numeric("multa_r", { precision: 10, scale: 2 }),
  multaPercent: numeric("multa_percent", { precision: 8, scale: 4 }),
  jurosR: numeric("juros_r", { precision: 10, scale: 2 }),
  jurosMensalPercent: numeric("juros_mensal_percent", { precision: 8, scale: 4 }),
  acrescimoR: numeric("acrescimo_r", { precision: 10, scale: 2 }),
  formaPagamento: text("forma_pagamento"),
  categoria: text("categoria"),
  linkPagamento: text("link_pagamento"),
  codigoCobranca: text("codigo_cobranca"),
  numeroPedido: text("numero_pedido"),
  emissaoPedido: date("emissao_pedido"),
  numeroNfe: text("numero_nfe"),
  vendedor: text("vendedor"),
  representada: text("representada"),
  observacao: text("observacao"),
  parcelaAtual: integer("parcela_atual"),
  parcelaTotal: integer("parcela_total"),
  caixaConta: text("caixa_conta"),
  detalhePagamento: text("detalhe_pagamento"),
  carteiraCnab: text("carteira_cnab"),
  nossoNumero: text("nosso_numero"),
  numeroRemessa: text("numero_remessa"),
  dataRemessaCnab: text("data_remessa_cnab"),
  dataRetornoCnab: text("data_retorno_cnab"),
  statusRegistroBancario: text("status_registro_bancario"),
  descontoPagoAte: date("desconto_pago_ate"),

  pedidookPedidoId: text("pedidook_pedido_id").unique(),
  pedidookPedidoNumero: text("pedidook_pedido_numero"),
  pedidookSituacao: text("pedidook_situacao"),
  pedidookStatus: text("pedidook_status"),
  pedidookOrdemCompra: text("pedidook_ordem_compra"),
  pedidookFaturamento: date("pedidook_faturamento"),
  pedidookPrevisaoEntrega: date("pedidook_previsao_entrega"),
  pedidookIdVendedor: text("pedidook_id_vendedor"),
  pedidookValorFrete: numeric("pedidook_valor_frete", { precision: 10, scale: 2 }),
  pedidookTipoDesconto: text("pedidook_tipo_desconto"),
  pedidookCondicaoPagamento: text("pedidook_condicao_pagamento"),
  pedidookBaseVencimento: text("pedidook_base_vencimento"),
  pedidookTransportadora: text("pedidook_transportadora"),
  pedidookTransportadoraContato: text("pedidook_transportadora_contato"),
  pedidookTipoFrete: text("pedidook_tipo_frete"),
  pedidookItensJson: text("pedidook_itens_json"),
  pedidookObservacaoRepresentada: text("pedidook_observacao_representada"),
  pedidookUltimaAlteracao: timestamp("pedidook_ultima_alteracao", { withTimezone: true }),

  coraInvoiceId: text("cora_invoice_id"),
  coraBoletoUrl: text("cora_boleto_url"),
  coraBarcode: text("cora_barcode"),
  coraPixQrCode: text("cora_pix_qr_code"),
  coraStatus: text("cora_status"),

  infinitepayLink: text("infinitepay_link"),
  infinitepayOrderNsu: text("infinitepay_order_nsu"),
  infinitepaySlug: text("infinitepay_slug"),
  infinitepayStatus: text("infinitepay_status"),

  pixColaLink: text("pix_cola_link"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertFaturaSchema = createInsertSchema(faturasTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertFatura = z.infer<typeof insertFaturaSchema>;
export type Fatura = typeof faturasTable.$inferSelect;
