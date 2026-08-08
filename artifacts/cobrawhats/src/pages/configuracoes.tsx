import { useEffect, useRef, useState, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useGetConfiguracoes, 
  useUpdateConfiguracoes,
  getGetConfiguracoesQueryKey,
  useDeleteCliente,
  useDeleteFatura,
  useListClientes,
  useListFaturas,
  getListClientesQueryKey,
  getListFaturasQueryKey,
  useGetCoraStatus,
  useCoraRegistrarWebhook,
  useGetCoraWebhooks,
  getGetCoraWebhooksQueryKey,
  useCoraSyncNossoNumero,
  useGetPedidookStatus,
  useSincronizarPedidook,
  getGetPedidookStatusQueryKey,
  useGetInfinitepayStatus,
  useInfinitepayEmitirLink,
  getGetDashboardStatsQueryKey,
  useImportarVisitasExcel,
  type ChavePix,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { Info, AlertTriangle, Save, RotateCcw, Eye, ChevronDown, ChevronUp, DatabaseBackup, UserCog, ArrowRight, CheckCircle2, Trash2, X, ChevronRight, Zap, ShieldCheck, ShieldOff, Building2, RefreshCw, ShoppingCart, CreditCard, Copy, ExternalLink, Plus, FileSpreadsheet, Upload, AlertCircle, QrCode, Banknote } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Link } from "wouter";
import { useAuth, getAuthToken } from "@/components/auth-guard";
import { formatCurrency, formatDate } from "@/lib/format";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { MensagemDialog } from "@/components/MensagemDialog";
import { cn } from "@/lib/utils";
import { labelTipoChave, validarChavePix } from "@/lib/pix-brcode";

const VAR_GROUPS = [
  {
    id: "cliente",
    label: "Cliente",
    color: "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100",
    vars: [
      { key: "{nome}", desc: "Nome completo do cliente" },
      { key: "{cnpj}", desc: "CPF / CNPJ" },
      { key: "{codigo}", desc: "Código externo" },
      { key: "{cidade}", desc: "Cidade" },
      { key: "{estado}", desc: "Estado (UF)" },
      { key: "{telefone}", desc: "Telefone" },
    ],
  },
  {
    id: "condicao",
    label: "Condição / Aviso",
    color: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100",
    vars: [
      { key: "{primeiroNome}", desc: "Primeiro nome do cliente" },
      { key: "{numeroPedidoParcela}", desc: "Pedido com parcela — ex: 2085-1/3" },
      { key: "{valorTotal}", desc: "Valor total do pedido (R$)" },
      { key: "{lista_parcelas}", desc: "Lista de parcelas gerada automaticamente" },
    ],
  },
  {
    id: "fatura",
    label: "Fatura",
    color: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100",
    vars: [
      { key: "{valor}", desc: "Valor da fatura (R$)" },
      { key: "{descricao}", desc: "Descrição da fatura" },
      { key: "{link}", desc: "Link de pagamento" },
      { key: "{pedido}", desc: "Número do pedido" },
      { key: "{nfe}", desc: "Número NF-e" },
      { key: "{vendedor}", desc: "Vendedor responsável" },
      { key: "{representada}", desc: "Empresa representada" },
      { key: "{formaPagamento}", desc: "Forma de pagamento" },
      { key: "{categoria}", desc: "Categoria" },
      { key: "{parcelas}", desc: "Parcela atual/total (ex: 2/3)" },
      { key: "{observacao}", desc: "Observação da fatura" },
    ],
  },
  {
    id: "datas",
    label: "Datas",
    color: "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100",
    vars: [
      { key: "{vencimento}", desc: "Data de vencimento" },
      { key: "{emissao}", desc: "Data de emissão" },
      { key: "{dias}", desc: "Dias em atraso" },
      { key: "{diasParaVencer}", desc: "Dias até o vencimento" },
    ],
  },
  {
    id: "financeiro",
    label: "Financeiro",
    color: "bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100",
    vars: [
      { key: "{multa}", desc: "Multa (R$)" },
      { key: "{multaPercent}", desc: "Percentual de multa" },
      { key: "{juros}", desc: "Juros (R$)" },
      { key: "{jurosMensalPercent}", desc: "Juros mensal (%)" },
      { key: "{acrescimo}", desc: "Acréscimo (R$)" },
      { key: "{abatimento}", desc: "Abatimento (R$)" },
      { key: "{desconto}", desc: "Desconto à vista 10% (R$)" },
      { key: "{parcela}", desc: "Valor de parcela em 3x (R$)" },
      { key: "{valorAtualizado}", desc: "Total com multa e juros (R$)" },
    ],
  },
  {
    id: "empresa",
    label: "Empresa",
    color: "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100",
    vars: [
      { key: "{empresa}", desc: "Nome da empresa remetente" },
    ],
  },
  {
    id: "loja",
    label: "Loja B2B",
    color: "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100",
    vars: [
      { key: "{loja_link}", desc: "Link da loja B2B do cliente" },
      { key: "{loja_senha}", desc: "Senha de acesso à loja" },
    ],
  },
];

const VAR_GROUPS_PIX = [
  {
    id: "pix_cliente",
    label: "Cliente",
    color: "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100",
    vars: [
      { key: "{nome}", desc: "Nome completo do pagador" },
      { key: "{primeiroNome}", desc: "Primeiro nome do pagador" },
    ],
  },
  {
    id: "pix_pedido",
    label: "Pedido / PIX",
    color: "bg-green-50 text-green-700 border-green-200 hover:bg-green-100",
    vars: [
      { key: "{referente}", desc: "Referência do pedido (com parcela se houver)" },
      { key: "{pedido}", desc: "Referência sem parcela" },
      { key: "{parcelas}", desc: "Parcela atual/total — ex: 1/4" },
      { key: "{valor}", desc: "Valor da cobrança (R$)" },
      { key: "{vencimento}", desc: "Data de vencimento" },
      { key: "{emissao}", desc: "Data de emissão / extração" },
      { key: "{link}", desc: "Link público da página PIX" },
    ],
  },
  {
    id: "pix_empresa",
    label: "Empresa",
    color: "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100",
    vars: [
      { key: "{empresa}", desc: "Nome da empresa remetente" },
    ],
  },
];

const VAR_GROUPS_AGRUPADO = [
  {
    id: "agr_cliente",
    label: "Cliente",
    color: "bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100",
    vars: [
      { key: "{nome}", desc: "Nome completo do cliente" },
      { key: "{primeiroNome}", desc: "Primeiro nome do cliente" },
    ],
  },
  {
    id: "agr_faturas",
    label: "Faturas / Totais",
    color: "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100",
    vars: [
      { key: "{lista_faturas}", desc: "Lista formatada das faturas selecionadas" },
      { key: "{total}", desc: "Valor total de todas as faturas (R$)" },
      { key: "{quantidade}", desc: "Quantidade de faturas selecionadas" },
      { key: "{link}", desc: "Link InfinitePay gerado para pagamento agrupado" },
    ],
  },
  {
    id: "agr_empresa",
    label: "Empresa",
    color: "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100",
    vars: [
      { key: "{empresa}", desc: "Nome da empresa remetente" },
    ],
  },
];

const VAR_GROUPS_PIX_COLA = [
  {
    id: "pixcola_cliente",
    label: "Cliente",
    color: "bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100",
    vars: [
      { key: "{nome}", desc: "Nome completo do pagador" },
      { key: "{primeiroNome}", desc: "Primeiro nome do pagador" },
    ],
  },
  {
    id: "pixcola_pedido",
    label: "Pedido / PIX",
    color: "bg-green-50 text-green-700 border-green-200 hover:bg-green-100",
    vars: [
      { key: "{pedido}", desc: "Número do pedido ou fatura" },
      { key: "{valor}", desc: "Valor efetivo com multa/juros (R$)" },
      { key: "{vencimento}", desc: "Data de vencimento" },
      { key: "{descricao}", desc: "Descrição da fatura / pedido" },
      { key: "{parcelas}", desc: "Parcela atual / total (ex: 2/4)" },
      { key: "{nfe}", desc: "Número da NF-e" },
      { key: "{link}", desc: "Link público da página PIX Copia e Cola" },
      { key: "{brcode}", desc: "Código PIX Copia e Cola (EMV — cole no banco)" },
    ],
  },
  {
    id: "pixcola_comercial",
    label: "Comercial",
    color: "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100",
    vars: [
      { key: "{vendedor}", desc: "Nome do vendedor responsável" },
      { key: "{representada}", desc: "Representada / marca do pedido" },
      { key: "{formaPagamento}", desc: "Forma de pagamento registrada" },
      { key: "{categoria}", desc: "Categoria da fatura" },
      { key: "{observacao}", desc: "Observações da fatura" },
    ],
  },
  {
    id: "pixcola_empresa",
    label: "Empresa",
    color: "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100",
    vars: [
      { key: "{empresa}", desc: "Nome da empresa remetente" },
    ],
  },
];

const DEFAULTS_TEMPLATE: Record<string, string> = {
  templateCondicaoPagamento: `*Olá, {primeiroNome}*\n\nO vencimento de sua compra *Pedido N° {pedido} valor total de R$ {valorTotal}* emitido em {emissao} foi programado para:\n\n*CONDIÇÃO DE PAGAMENTO:*\n\n{lista_parcelas}\n\nBom trabalho para você!\n\nFique por dentro das nossas novidades no Instagram:\n👉 @sabbathprofissionalmoc\n—\n{empresa}`,
  templateAvisoVencimento: `*Olá, {primeiroNome}*\n\nAgradecemos por sua compra na *{empresa}*. Abaixo está o link com chave Pix para pagamento.\n\n📋 Pedido: {numeroPedidoParcela}\n📆 Emissão: {emissao}\n💰 Valor: {valor}\n📅 Vencimento: *{vencimento}*\n\nCheckout de Pagamentos👇Pix toque copie.\n{link}`,
  templatePreventiva: `PREVISAO DE VENCIMENTO\n\nOla {nome},\n\nLembramos que sua fatura {descricao} no valor de {valor} vence em {vencimento}.\n\nPague antecipadamente:\n{link}\n\nDica: Pagamento antecipado evita esquecimentos e multas.\n\n---\n{empresa} - Cuidando do seu credito`,
  templateDiaVencimento: `HOJE E O DIA DO VENCIMENTO\n\n{nome}, sua fatura {descricao} de {valor} vence HOJE!\n\nPague agora:\n{link}\n\nAgradecemos pela preferencia!\n\n---\n{empresa}`,
  templateAtrasoCurto: `-- PARCELA EM ATRASO --\n\nOla\n{nome}\n\nSua compra pedido Nº {pedido} parcela *{parcelas}* com vencimento em *{vencimento}* no Valor de {valor} está em atraso.\n\nProvidencie o pagamento para regularização.\nSe já pagou desconsidere este lembrete.\n\nCheckout Pagamento 👇 Pix Toque Copie\n{link}`,
  templateNegociacao: `OPORTUNIDADE DE RENEGOCIACAO\n\n{nome}, sua fatura {descricao} de {valor} esta ha {dias} dias em atraso.\n\nPara evitar restricoes no CPF, oferecemos:\n\nOPCAO 1: A vista com 10% OFF - {desconto}\nOPCAO 2: Parcelamento em 3x - {parcela}/mes\n\nRenegocie agora: {link}\n\n---\n{empresa} - Boa fe sempre`,
  templateFormal: `COMUNICADO FORMAL - PRE-NEGATIVACAO\n\nPrezado(a) {nome},\n\nSua divida referente a {descricao} no valor original de {valor} esta ha {dias} dias em atraso.\n\nSITUACAO ATUAL:\n- Debito total: {valorAtualizado}\n- Status: Pre-negativacao\n\nCONSEQUENCIAS:\n1. Inclusao do CPF no Serasa/SPC\n2. Restricao de credito\n\nULTIMA CHANCE: Entre em contato imediatamente.\n\n---\n{empresa} - Recuperacao de Credito`,
  templatePix: `*Olá, {primeiroNome}*\n\nAgradecemos por sua compra na *{empresa}*. Abaixo está o link com chave Pix para pagamento.\n\n📋 Pedido: {referente}\n📆 Emissão: {emissao}\n💰 Valor: {valor}\n📅 Vencimento: *{vencimento}*\n\n*Checkout de Pagamentos👇Pix toque copie.*\n{link}`,
  templatePixCola: `*Olá, {primeiroNome}!* 👋\n\nSegue o código *PIX Copia e Cola* para pagamento:\n\n📋 Pedido: *{pedido}*\n💰 Valor: *{valor}*\n📅 Vencimento: *{vencimento}*\n\n*Checkout de Pagamentos 👇 Pix toque copie.*\n{link}\n\n👇 *Ou copie o código PIX abaixo e cole no seu banco:*\n\n{brcode}\n\n_Basta copiar o código acima, abrir seu banco e selecionar "PIX Copia e Cola"._\n\n— {empresa}`,
  templateCobrancaAgrupada: `*-- COBRANÇAS EM ATRASO --*\n\nOlá\n{nome}\n\nIdentificamos {quantidade} fatura{plural} em atraso no seu cadastro:\n\n{lista_faturas}\n\n🔥 *Total: {total}*\n\nPara quitar todas de uma vez, utilize o link abaixo:\n\n*Checkout de Pagamento 👇 Pix Toque Copie*\n{link}\n\n_Se já efetuou o pagamento, por favor desconsidere este aviso._\n\n—\n{empresa}`,
};

const EXEMPLO_VARS: Record<string, string> = {
  primeiroNome: "João",
  valorTotal: "3.750,00",
  lista_parcelas: "2085-1/3   15/05/2026   R$ 1.250,00\n2085-2/3   15/06/2026   R$ 1.250,00\n2085-3/3   15/07/2026   R$ 1.250,00",
  lista_faturas: "🧱 Pedido 2085   01/04/2026   R$ 1.250,00\n🧱 Pedido 2086   10/05/2026   R$ 500,00",
  total: "R$ 1.750,00",
  quantidade: "2",
  plural: "s",
  numeroPedidoParcela: "2085-1/3",
  referente: "Referente Ao Pedido 2085 - Parcela 1/4",
  pedido: "2085",
  parcelas: "1/4",
  nome: "João Silva",
  cnpj: "123.456.789-00",
  codigo: "CLI-2085",
  cidade: "Montes Claros",
  estado: "MG",
  telefone: "5538991234567",
  empresa: "Sabbath Distribuidora Ltda",
  valor: "R$ 1.250,00",
  descricao: "Parcela 2/3 - Fornecimento Mensal",
  link: "https://pagamento.cobrawhats.com/pay/123",
  brcode: "00020126730014BR.GOV.BCB.PIX0136899f2c34-9f69-428b-b8df-d60a56b75af50211ExemploFatura5204000053039865802BR5915SABBATHPROFIS6006CIDADE62080504FAT163042D2A",
  nfe: "NF-12345",
  vendedor: "Gil Alves",
  representada: "Sabbath Profissional Moc",
  formaPagamento: "PIX",
  categoria: "Revenda de mercadoria",
  observacao: "Cliente preferencial - aguarda contato",
  vencimento: "15/05/2026",
  emissao: "15/04/2026",
  dias: "5",
  diasParaVencer: "3",
  multa: "R$ 25,00",
  multaPercent: "2%",
  juros: "R$ 12,50",
  jurosMensalPercent: "1%",
  acrescimo: "R$ 5,00",
  abatimento: "R$ 0,00",
  desconto: "R$ 1.125,00",
  parcela: "R$ 416,67",
  valorAtualizado: "R$ 1.287,50",
};

function previewTemplate(template: string): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => EXEMPLO_VARS[key] ?? `{${key}}`);
}

const TEMPLATE_LABELS: Record<string, string> = {
  templateCondicaoPagamento: "Condição Pagamento",
  templateAvisoVencimento: "Aviso Vencimento",
  templatePreventiva: "Preventiva",
  templateDiaVencimento: "Dia do Vencimento",
  templateAtrasoCurto: "Atraso Curto",
  templateNegociacao: "Negociação",
  templateFormal: "Formal",
  templatePix: "PIX Extrator",
  templatePixCola: "PIX Copia e Cola",
  templateCobrancaAgrupada: "Cobrança Agrupada",
};

const TEMPLATE_COLORS: Record<string, string> = {
  templateCondicaoPagamento: "bg-emerald-100 text-emerald-800",
  templateAvisoVencimento: "bg-teal-100 text-teal-800",
  templatePreventiva: "bg-blue-100 text-blue-800",
  templateDiaVencimento: "bg-amber-100 text-amber-800",
  templateAtrasoCurto: "bg-orange-100 text-orange-800",
  templateNegociacao: "bg-purple-100 text-purple-800",
  templateFormal: "bg-red-100 text-red-800",
  templatePix: "bg-green-100 text-green-800",
  templatePixCola: "bg-violet-100 text-violet-800",
  templateCobrancaAgrupada: "bg-indigo-100 text-indigo-800",
};

const TEMPLATE_BORDER_COLORS: Record<string, string> = {
  templateCondicaoPagamento: "border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50",
  templateAvisoVencimento: "border-teal-200 hover:border-teal-400 hover:bg-teal-50",
  templatePreventiva: "border-blue-200 hover:border-blue-400 hover:bg-blue-50",
  templateDiaVencimento: "border-amber-200 hover:border-amber-400 hover:bg-amber-50",
  templateAtrasoCurto: "border-orange-200 hover:border-orange-400 hover:bg-orange-50",
  templateNegociacao: "border-purple-200 hover:border-purple-400 hover:bg-purple-50",
  templateFormal: "border-red-200 hover:border-red-400 hover:bg-red-50",
  templatePix: "border-green-200 hover:border-green-400 hover:bg-green-50",
  templatePixCola: "border-violet-200 hover:border-violet-400 hover:bg-violet-50",
  templateCobrancaAgrupada: "border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50",
};

const TEMPLATE_DESCRIPTIONS: Record<string, string> = {
  templateCondicaoPagamento: "Cronograma completo de parcelas enviado na formalização da venda",
  templateAvisoVencimento: "Aviso individual de vencimento por fatura com link Pix",
  templatePreventiva: "Enviada dias antes do vencimento para lembrar o cliente",
  templateDiaVencimento: "Enviada no dia em que a fatura vence",
  templateAtrasoCurto: "Enviada nos primeiros dias após o vencimento",
  templateNegociacao: "Oferece desconto ou parcelamento para recuperar dívidas",
  templateFormal: "Tom jurídico para cobranças com risco de negativação",
  templatePix: "Mensagem enviada ao abrir 'WhatsApp' no Extrator PIX com link de pagamento",
  templatePixCola: "Mensagem com código PIX Copia e Cola gerado a partir da chave PIX cadastrada",
  templateCobrancaAgrupada: "Enviada ao usar 'Link Agrupado' InfinitePay para múltiplas faturas do mesmo cliente",
};

const configSchema = z.object({
  nomeEmpresa: z.string().min(2, "Nome da empresa é obrigatório"),
  whatsappApiUrl: z.string().url("URL inválida").optional().or(z.literal("")),
  whatsappToken: z.string().optional().or(z.literal("")),
  numeroWhatsapp: z.string().optional().or(z.literal("")),
  horarioEnvio1: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário inválido (HH:MM)"),
  horarioEnvio2: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário inválido (HH:MM)"),
  ativo: z.boolean(),
  templateCondicaoPagamento: z.string().optional().or(z.literal("")),
  templateAvisoVencimento: z.string().optional().or(z.literal("")),
  templatePreventiva: z.string().optional().or(z.literal("")),
  templateDiaVencimento: z.string().optional().or(z.literal("")),
  templateAtrasoCurto: z.string().optional().or(z.literal("")),
  templateNegociacao: z.string().optional().or(z.literal("")),
  templateFormal: z.string().optional().or(z.literal("")),
  templatePix: z.string().optional().or(z.literal("")),
  templatePixPersonalizado: z.boolean(),
  templatePixCola: z.string().optional().or(z.literal("")),
  templateCobrancaAgrupada: z.string().optional().or(z.literal("")),
  cidadeEmpresa: z.string().optional().or(z.literal("")),
  backupAtivo: z.boolean(),
  backupHorario: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário inválido (HH:MM)"),
  backupRetencaoDias: z.coerce.number().int().min(1).max(365),
  critPreventivaDe: z.coerce.number().int().min(0).max(60),
  critPreventivaAte: z.coerce.number().int().min(0).max(60),
  critAtrasoCurtoDe: z.coerce.number().int().min(1).max(60),
  critAtrasoCurtoAte: z.coerce.number().int().min(1).max(60),
  critNegociacaoDe: z.coerce.number().int().min(1).max(365),
  critNegociacaoAte: z.coerce.number().int().min(1).max(365),
  critFormalMinimo: z.coerce.number().int().min(1).max(365),
});

type ConfigFormValues = z.infer<typeof configSchema>;
type TemplateKey = "templateCondicaoPagamento" | "templateAvisoVencimento" | "templatePreventiva" | "templateDiaVencimento" | "templateAtrasoCurto" | "templateNegociacao" | "templateFormal" | "templatePix" | "templatePixCola" | "templateCobrancaAgrupada";

function VarGroupPicker({ onInsert, groups = VAR_GROUPS }: { onInsert: (v: string) => void; groups?: typeof VAR_GROUPS }) {
  const [openGroup, setOpenGroup] = useState<string | null>(groups[0]?.id ?? null);

  return (
    <div className="border rounded-md divide-y text-xs">
      {groups.map((group) => (
        <div key={group.id}>
          <button
            type="button"
            className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-muted/50 transition-colors font-medium text-muted-foreground"
            onClick={() => setOpenGroup(openGroup === group.id ? null : group.id)}
          >
            <span>{group.label}</span>
            {openGroup === group.id
              ? <ChevronUp className="w-3 h-3" />
              : <ChevronDown className="w-3 h-3" />
            }
          </button>
          {openGroup === group.id && (
            <div className="px-3 pb-2 pt-1 flex flex-wrap gap-1.5">
              {group.vars.map(({ key, desc }) => (
                <button
                  key={key}
                  type="button"
                  title={desc}
                  onClick={() => onInsert(key)}
                  className={cn(
                    "font-mono px-1.5 py-0.5 rounded border text-[11px] transition-colors cursor-pointer",
                    group.color
                  )}
                >
                  {key}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function TemplateEditor({
  fieldKey,
  value,
  onChange,
}: {
  fieldKey: TemplateKey;
  value: string;
  onChange: (v: string) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const currentText = value || DEFAULTS_TEMPLATE[fieldKey];

  const insertAtCursor = (varStr: string) => {
    const textarea = textareaRef.current;
    const base = value || DEFAULTS_TEMPLATE[fieldKey];
    if (!textarea) {
      onChange(base + varStr);
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newVal = base.substring(0, start) + varStr + base.substring(end);
    onChange(newVal);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + varStr.length, start + varStr.length);
    });
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground mb-1">
        Clique em uma variável para inserir no cursor. Passe o mouse para ver a descrição.
      </p>

      <VarGroupPicker
        onInsert={insertAtCursor}
        groups={
          fieldKey === "templatePix" ? VAR_GROUPS_PIX
          : fieldKey === "templatePixCola" ? VAR_GROUPS_PIX_COLA
          : fieldKey === "templateCobrancaAgrupada" ? VAR_GROUPS_AGRUPADO
          : VAR_GROUPS
        }
      />

      <div className="relative">
        <Textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={DEFAULTS_TEMPLATE[fieldKey]}
          rows={8}
          className="font-mono text-xs resize-y pr-2"
        />
      </div>
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          Deixe em branco para usar o template padrão.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 text-xs gap-1.5"
          onClick={() => {
            onChange(DEFAULTS_TEMPLATE[fieldKey]);
            requestAnimationFrame(() => textareaRef.current?.focus());
          }}
        >
          <Copy className="w-3 h-3" />
          Copiar padrão para edição
        </Button>
      </div>
    </div>
  );
}

export default function Configuracoes() {
  const { data: config, isLoading } = useGetConfiguracoes();
  const updateConfig = useUpdateConfiguracoes();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const initialized = useRef(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewKey, setPreviewKey] = useState<TemplateKey | null>(null);
  const [backupHorarios, setBackupHorarios] = useState<string[]>([]);
  const [novoHorario, setNovoHorario] = useState("08:00");
  const [chavesPixList, setChavesPixList] = useState<ChavePix[]>([]);
  const [salvandoChavesPix, setSalvandoChavesPix] = useState(false);
  const [novaChaveTipo, setNovaChaveTipo] = useState("aleatoria");
  const [novaChaveValor, setNovaChaveValor] = useState("");
  const [novaChaveLabel, setNovaChaveLabel] = useState("");
  const [novaChaveErro, setNovaChaveErro] = useState("");
  const [addPixKeyOpen, setAddPixKeyOpen] = useState(false);

  const TEMPLATE_KEYS_CONST: TemplateKey[] = [
    "templateCondicaoPagamento",
    "templateAvisoVencimento",
    "templatePreventiva",
    "templateDiaVencimento",
    "templateAtrasoCurto",
    "templateNegociacao",
    "templateFormal",
    "templatePix",
    "templatePixCola",
    "templateCobrancaAgrupada",
  ];

  function handlePickerSelect(key: TemplateKey) {
    setPickerOpen(false);
    setPreviewKey(key);
  }

  const form = useForm<ConfigFormValues>({
    resolver: zodResolver(configSchema),
    defaultValues: {
      nomeEmpresa: "",
      whatsappApiUrl: "",
      whatsappToken: "",
      numeroWhatsapp: "",
      horarioEnvio1: "09:00",
      horarioEnvio2: "15:00",
      ativo: false,
      templateCondicaoPagamento: "",
      templateAvisoVencimento: "",
      templatePreventiva: "",
      templateDiaVencimento: "",
      templateAtrasoCurto: "",
      templateNegociacao: "",
      templateFormal: "",
      templatePix: "",
      templatePixPersonalizado: false,
      templatePixCola: "",
      templateCobrancaAgrupada: "",
      cidadeEmpresa: "",
      backupAtivo: true,
      backupHorario: "06:00",
      backupRetencaoDias: 30,
      critPreventivaDe: 3,
      critPreventivaAte: 5,
      critAtrasoCurtoDe: 1,
      critAtrasoCurtoAte: 2,
      critNegociacaoDe: 5,
      critNegociacaoAte: 7,
      critFormalMinimo: 15,
    },
  });

  useEffect(() => {
    if (config && !initialized.current) {
      initialized.current = true;
      form.reset({
        nomeEmpresa: config.nomeEmpresa,
        whatsappApiUrl: config.whatsappApiUrl || "",
        whatsappToken: config.whatsappToken || "",
        numeroWhatsapp: config.numeroWhatsapp || "",
        horarioEnvio1: config.horarioEnvio1,
        horarioEnvio2: config.horarioEnvio2,
        ativo: config.ativo,
        templateCondicaoPagamento: config.templateCondicaoPagamento || "",
        templateAvisoVencimento: config.templateAvisoVencimento || "",
        templatePreventiva: config.templatePreventiva || "",
        templateDiaVencimento: config.templateDiaVencimento || "",
        templateAtrasoCurto: config.templateAtrasoCurto || "",
        templateNegociacao: config.templateNegociacao || "",
        templateFormal: config.templateFormal || "",
        templatePix: config.templatePix || "",
        templatePixPersonalizado: config.templatePixPersonalizado ?? false,
        templatePixCola: config.templatePixCola || "",
        templateCobrancaAgrupada: config.templateCobrancaAgrupada || "",
        cidadeEmpresa: config.cidadeEmpresa || "",
        backupAtivo: config.backupAtivo ?? true,
        backupHorario: config.backupHorario ?? "06:00",
        backupRetencaoDias: config.backupRetencaoDias ?? 30,
        critPreventivaDe: config.critPreventivaDe ?? 3,
        critPreventivaAte: config.critPreventivaAte ?? 5,
        critAtrasoCurtoDe: config.critAtrasoCurtoDe ?? 1,
        critAtrasoCurtoAte: config.critAtrasoCurtoAte ?? 2,
        critNegociacaoDe: config.critNegociacaoDe ?? 5,
        critNegociacaoAte: config.critNegociacaoAte ?? 7,
        critFormalMinimo: config.critFormalMinimo ?? 15,
      });
      // Inicializa lista de horários agendados
      if (config.backupHorarios) {
        try {
          const parsed = JSON.parse(config.backupHorarios) as string[];
          setBackupHorarios(Array.isArray(parsed) && parsed.length > 0 ? parsed : [config.backupHorario ?? "06:00"]);
        } catch {
          setBackupHorarios([config.backupHorario ?? "06:00"]);
        }
      } else {
        setBackupHorarios([config.backupHorario ?? "06:00"]);
      }
      // Inicializa chaves PIX
      try {
        const parsedKeys = JSON.parse(config.chavesPixConfig ?? "[]") as ChavePix[];
        setChavesPixList(Array.isArray(parsedKeys) ? parsedKeys : []);
      } catch {
        setChavesPixList([]);
      }
    }
  }, [config, form]);

  const onSubmit = (values: ConfigFormValues) => {
    const horariosValidos = backupHorarios.filter(h => /^([01]\d|2[0-3]):([0-5]\d)$/.test(h));
    const data = {
      ...values,
      templateCondicaoPagamento: values.templateCondicaoPagamento || undefined,
      templateAvisoVencimento: values.templateAvisoVencimento || undefined,
      templatePreventiva: values.templatePreventiva || undefined,
      templateDiaVencimento: values.templateDiaVencimento || undefined,
      templateAtrasoCurto: values.templateAtrasoCurto || undefined,
      templateNegociacao: values.templateNegociacao || undefined,
      templateFormal: values.templateFormal || undefined,
      templatePix: values.templatePix || undefined,
      templatePixCola: values.templatePixCola || undefined,
      templateCobrancaAgrupada: values.templateCobrancaAgrupada || undefined,
      backupHorarios: horariosValidos.length > 0 ? JSON.stringify(horariosValidos) : undefined,
    };
    updateConfig.mutate(
      { data },
      {
        onSuccess: () => {
          toast({ title: "Configurações salvas", description: "As alterações foram aplicadas com sucesso." });
          queryClient.invalidateQueries({ queryKey: getGetConfiguracoesQueryKey() });
        },
        onError: () => {
          toast({ title: "Erro", description: "Não foi possível salvar as configurações.", variant: "destructive" });
        }
      }
    );
  };

  const hasToken = !!form.watch("whatsappToken");

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div>
          <Skeleton className="h-10 w-48 mb-2" />
          <Skeleton className="h-4 w-96" />
        </div>
        <Card>
          <CardHeader><Skeleton className="h-6 w-32" /></CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  const TEMPLATE_KEYS: TemplateKey[] = [
    "templateCondicaoPagamento",
    "templateAvisoVencimento",
    "templatePreventiva",
    "templateDiaVencimento",
    "templateAtrasoCurto",
    "templateNegociacao",
    "templateFormal",
    "templatePix",
    "templatePixCola",
    "templateCobrancaAgrupada",
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-500 max-w-4xl mx-auto overflow-y-auto flex-1 min-h-0">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Configurações</h2>
        <p className="text-muted-foreground">Gerencie as preferências da empresa, integração com WhatsApp e templates de mensagem.</p>
      </div>

      {!hasToken && (
        <Alert variant="default" className="bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <AlertTitle>Modo de Simulação Ativo</AlertTitle>
          <AlertDescription>
            O Token do WhatsApp não está configurado. O sistema funcionará em modo de simulação (nenhuma mensagem real será enviada).
          </AlertDescription>
        </Alert>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Geral</CardTitle>
              <CardDescription>Informações básicas da sua empresa.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="nomeEmpresa"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nome da Empresa</FormLabel>
                    <FormControl>
                      <Input placeholder="Minha Empresa LTDA" {...field} data-testid="input-config-nome" />
                    </FormControl>
                    <FormDescription>Será usado como remetente nas mensagens ({"{empresa}"}).</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="horarioEnvio1"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Horário de Envio 1 (Manhã)</FormLabel>
                      <FormControl>
                        <Input type="time" {...field} data-testid="input-config-hora1" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="horarioEnvio2"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Horário de Envio 2 (Tarde)</FormLabel>
                      <FormControl>
                        <Input type="time" {...field} data-testid="input-config-hora2" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="ativo"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4 shadow-sm mt-4">
                    <div className="space-y-0.5">
                      <FormLabel className="text-base">Automação Ativa</FormLabel>
                      <FormDescription>
                        Ativa ou desativa o envio automático de mensagens nos horários configurados.
                      </FormDescription>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="switch-config-ativo"
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <QrCode className="h-4 w-4 text-violet-600" />
                PIX — Chaves e Identificação
              </CardTitle>
              <CardDescription>Configure a cidade do recebedor (exibida no QR Code PIX) e gerencie suas chaves PIX para cobranças.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <FormField
                control={form.control}
                name="cidadeEmpresa"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cidade do Recebedor</FormLabel>
                    <FormControl>
                      <Input placeholder="Ex: Montes Claros" {...field} value={field.value ?? ""} />
                    </FormControl>
                    <FormDescription>Usada no QR Code PIX. Informe a cidade onde sua empresa está localizada.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="border-t pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">Chaves PIX Cadastradas</p>
                    <p className="text-xs text-muted-foreground">Chaves usadas para gerar cobranças PIX Copia e Cola.</p>
                  </div>
                  <Button size="sm" variant="outline" className="h-7 text-xs gap-1" type="button" onClick={() => setAddPixKeyOpen(true)}>
                    <Plus className="h-3 w-3" /> Adicionar Chave
                  </Button>
                </div>

                {chavesPixList.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">Nenhuma chave cadastrada ainda.</p>
                ) : (
                  <div className="space-y-2">
                    {chavesPixList.map((chave, i) => (
                      <div key={i} className="flex items-center justify-between bg-muted/40 rounded-md px-3 py-2 border">
                        <div>
                          <p className="text-sm font-medium">{chave.label}</p>
                          <p className="text-xs text-muted-foreground">{labelTipoChave(chave.tipo)} · {chave.valor}</p>
                        </div>
                        <Button
                          size="icon" variant="ghost" className="h-6 w-6 text-destructive hover:bg-destructive/10"
                          type="button"
                          onClick={() => setChavesPixList(prev => prev.filter((_, idx) => idx !== i))}
                        >
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {addPixKeyOpen && (
                  <div className="border rounded-lg p-3 space-y-3 bg-muted/20">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Nova Chave PIX</p>
                    <div className="space-y-2">
                      <div className="space-y-1">
                        <p className="text-xs font-medium">Tipo</p>
                        <select
                          className="w-full text-sm border rounded-md px-3 py-2 bg-background"
                          value={novaChaveTipo}
                          onChange={(e) => setNovaChaveTipo(e.target.value)}
                        >
                          <option value="aleatoria">Chave Aleatória (EVP)</option>
                          <option value="cpf">CPF</option>
                          <option value="cnpj">CNPJ</option>
                          <option value="email">E-mail</option>
                          <option value="telefone">Telefone (+5511999998888)</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-medium">Valor da Chave</p>
                        <Input
                          placeholder={novaChaveTipo === "aleatoria" ? "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" : novaChaveTipo === "cpf" ? "000.000.000-00" : novaChaveTipo === "cnpj" ? "00.000.000/0000-00" : novaChaveTipo === "email" ? "email@empresa.com" : "+5500000000000"}
                          value={novaChaveValor}
                          onChange={(e) => { setNovaChaveValor(e.target.value); setNovaChaveErro(""); }}
                          className="h-8 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-medium">Apelido (para identificar)</p>
                        <Input
                          placeholder="Ex: Principal, PIX CNPJ, Conta PF..."
                          value={novaChaveLabel}
                          onChange={(e) => setNovaChaveLabel(e.target.value)}
                          className="h-8 text-sm"
                        />
                      </div>
                    </div>
                    {novaChaveErro && <p className="text-xs text-destructive">{novaChaveErro}</p>}
                    <div className="flex gap-2">
                      <Button size="sm" className="h-7 text-xs" type="button" onClick={() => {
                        const erro = validarChavePix(novaChaveTipo, novaChaveValor);
                        if (erro) { setNovaChaveErro(erro); return; }
                        if (!novaChaveLabel.trim()) { setNovaChaveErro("Informe um apelido para a chave."); return; }
                        setChavesPixList(prev => [...prev, { tipo: novaChaveTipo, valor: novaChaveValor.trim(), label: novaChaveLabel.trim() }]);
                        setNovaChaveValor(""); setNovaChaveLabel(""); setNovaChaveErro(""); setAddPixKeyOpen(false);
                      }}>
                        Adicionar
                      </Button>
                      <Button size="sm" variant="outline" className="h-7 text-xs" type="button" onClick={() => {
                        setAddPixKeyOpen(false); setNovaChaveValor(""); setNovaChaveLabel(""); setNovaChaveErro("");
                      }}>
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}

                <Button
                  size="sm" variant="outline" className="h-8 gap-1.5 text-xs"
                  type="button"
                  disabled={salvandoChavesPix}
                  onClick={() => {
                    setSalvandoChavesPix(true);
                    updateConfig.mutate(
                      { data: { chavesPixConfig: JSON.stringify(chavesPixList) } },
                      {
                        onSuccess: () => toast({ title: "Chaves PIX salvas com sucesso." }),
                        onError: () => toast({ title: "Erro ao salvar chaves PIX.", variant: "destructive" }),
                        onSettled: () => {
                          setSalvandoChavesPix(false);
                          queryClient.invalidateQueries({ queryKey: getGetConfiguracoesQueryKey() });
                        },
                      }
                    );
                  }}
                >
                  <Save className="h-3 w-3" />
                  {salvandoChavesPix ? "Salvando..." : "Salvar Chaves PIX"}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Integração WhatsApp API</CardTitle>
              <CardDescription>Credenciais para envio real de mensagens.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="whatsappToken"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Token de Acesso</FormLabel>
                    <FormControl>
                      <Input type="password" placeholder="Token Bearer da API do WhatsApp" {...field} data-testid="input-config-token" />
                    </FormControl>
                    <FormDescription>Deixe em branco para usar o Modo de Simulação.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="whatsappApiUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>URL da API</FormLabel>
                      <FormControl>
                        <Input placeholder="https://api.whatsapp.com/v1/..." {...field} data-testid="input-config-url" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="numeroWhatsapp"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Phone Number ID</FormLabel>
                      <FormControl>
                        <Input placeholder="ID do número remetente" {...field} data-testid="input-config-phoneid" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="bg-muted p-4 rounded-md flex items-start gap-3 text-sm text-muted-foreground mt-4">
                <Info className="h-5 w-5 text-primary flex-shrink-0" />
                <p>
                  Para configurar o envio real, você precisa de uma conta de desenvolvedor do Meta (Facebook) e acesso à WhatsApp Business API.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <CardTitle>Templates de Mensagem</CardTitle>
                  <CardDescription>
                    Personalize cada tipo de mensagem. Clique nas variáveis para inserir no cursor. Hover para ver a descrição.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 gap-1.5"
                  onClick={() => setPickerOpen(true)}
                >
                  <Eye className="h-4 w-4" />
                  Visualizar
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Tabs defaultValue="templatePreventiva">
                <TabsList className="flex flex-wrap h-auto gap-1 mb-4">
                  {TEMPLATE_KEYS.map((key) => {
                    const hasCustom = !!form.watch(key);
                    return (
                      <TabsTrigger key={key} value={key} className="gap-1.5 text-xs">
                        {TEMPLATE_LABELS[key]}
                        {hasCustom && (
                          <span className="h-1.5 w-1.5 rounded-full bg-primary inline-block" title="Customizado" />
                        )}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>

                {TEMPLATE_KEYS.map((key) => (
                  <TabsContent key={key} value={key}>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <Badge variant="secondary" className={TEMPLATE_COLORS[key]}>
                          {TEMPLATE_LABELS[key]}
                        </Badge>
                        {form.watch(key) && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="gap-1.5 text-xs h-7 text-muted-foreground hover:text-foreground"
                            onClick={() => form.setValue(key, "")}
                          >
                            <RotateCcw className="h-3 w-3" />
                            Restaurar padrão
                          </Button>
                        )}
                      </div>
                      <FormField
                        control={form.control}
                        name={key}
                        render={({ field }) => (
                          <FormItem>
                            <FormControl>
                              <TemplateEditor
                                fieldKey={key}
                                value={field.value ?? ""}
                                onChange={field.onChange}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </TabsContent>
                ))}
              </Tabs>
            </CardContent>
            <CardFooter className="border-t bg-muted/50 px-6 py-4">
              <Button type="submit" disabled={updateConfig.isPending} className="ml-auto" data-testid="button-salvar-config">
                <Save className="mr-2 h-4 w-4" />
                {updateConfig.isPending ? "Salvando..." : "Salvar Configurações"}
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Zap className="h-5 w-5 text-amber-500" />
                Critérios de Cobrança Ativa
              </CardTitle>
              <CardDescription>
                Define em quais janelas de dias cada tipo de mensagem é sugerido automaticamente na tela de Cobrança Ativa.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {/* Preventiva */}
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  <span className="font-semibold text-sm text-emerald-800">Preventiva</span>
                  <span className="text-xs text-emerald-600 ml-1">— dias <em>antes</em> do vencimento</span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex-1">
                    <FormField control={form.control} name="critPreventivaDe" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-emerald-700">De (dias antes)</FormLabel>
                        <FormControl><Input type="number" min={0} max={60} className="h-8 text-sm" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                  <ArrowRight className="w-4 h-4 text-emerald-400 mt-5 shrink-0" />
                  <div className="flex-1">
                    <FormField control={form.control} name="critPreventivaAte" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-emerald-700">Até (dias antes)</FormLabel>
                        <FormControl><Input type="number" min={0} max={60} className="h-8 text-sm" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                </div>
              </div>

              {/* Dia do Vencimento — fixo */}
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                  <span className="font-semibold text-sm text-amber-800">Dia do Vencimento</span>
                  <span className="text-xs text-amber-600 ml-1">— sempre no dia em que a fatura vence (fixo, não configurável)</span>
                </div>
              </div>

              {/* Atraso Curto */}
              <div className="rounded-lg border border-orange-200 bg-orange-50 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-orange-500" />
                  <span className="font-semibold text-sm text-orange-800">Atraso Curto</span>
                  <span className="text-xs text-orange-600 ml-1">— dias em atraso</span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex-1">
                    <FormField control={form.control} name="critAtrasoCurtoDe" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-orange-700">De (dias em atraso)</FormLabel>
                        <FormControl><Input type="number" min={1} max={60} className="h-8 text-sm" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                  <ArrowRight className="w-4 h-4 text-orange-400 mt-5 shrink-0" />
                  <div className="flex-1">
                    <FormField control={form.control} name="critAtrasoCurtoAte" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-orange-700">Até (dias em atraso)</FormLabel>
                        <FormControl><Input type="number" min={1} max={60} className="h-8 text-sm" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                </div>
              </div>

              {/* Negociação */}
              <div className="rounded-lg border border-purple-200 bg-purple-50 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                  <span className="font-semibold text-sm text-purple-800">Negociação</span>
                  <span className="text-xs text-purple-600 ml-1">— dias em atraso</span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex-1">
                    <FormField control={form.control} name="critNegociacaoDe" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-purple-700">De (dias em atraso)</FormLabel>
                        <FormControl><Input type="number" min={1} max={365} className="h-8 text-sm" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                  <ArrowRight className="w-4 h-4 text-purple-400 mt-5 shrink-0" />
                  <div className="flex-1">
                    <FormField control={form.control} name="critNegociacaoAte" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-purple-700">Até (dias em atraso)</FormLabel>
                        <FormControl><Input type="number" min={1} max={365} className="h-8 text-sm" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                </div>
              </div>

              {/* Formal */}
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
                  <span className="font-semibold text-sm text-red-800">Formal</span>
                  <span className="text-xs text-red-600 ml-1">— a partir de X dias em atraso</span>
                </div>
                <div className="max-w-[180px]">
                  <FormField control={form.control} name="critFormalMinimo" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs text-red-700">Mínimo (dias em atraso)</FormLabel>
                      <FormControl><Input type="number" min={1} max={365} className="h-8 text-sm" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
              </div>
            </CardContent>
            <CardFooter className="border-t bg-muted/50 px-6 py-4">
              <Button type="submit" disabled={updateConfig.isPending} className="ml-auto">
                <Save className="mr-2 h-4 w-4" />
                {updateConfig.isPending ? "Salvando..." : "Salvar Critérios"}
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <DatabaseBackup className="h-5 w-5 text-primary" />
                Backup Automático
              </CardTitle>
              <CardDescription>
                Configure o backup diário automático dos seus dados. O backup também é criado na primeira vez que o app é acessado no dia.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="backupAtivo"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4 shadow-sm">
                    <div className="space-y-0.5">
                      <FormLabel className="text-base">Backup Automático Ativo</FormLabel>
                      <FormDescription>
                        Cria um backup automaticamente no horário configurado e na primeira abertura do dia.
                      </FormDescription>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium leading-none">Horários do Backup Agendado</label>
                  <p className="text-sm text-muted-foreground">O servidor criará backups nesses horários. Adicione quantos quiser.</p>
                  <div className="space-y-2">
                    {backupHorarios.map((h, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <Input
                          type="time"
                          value={h}
                          onChange={(e) => {
                            const updated = [...backupHorarios];
                            updated[idx] = e.target.value;
                            setBackupHorarios(updated);
                          }}
                          className="flex-1"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0"
                          disabled={backupHorarios.length <= 1}
                          onClick={() => setBackupHorarios(backupHorarios.filter((_, i) => i !== idx))}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    <div className="flex items-center gap-2">
                      <Input
                        type="time"
                        value={novoHorario}
                        onChange={(e) => setNovoHorario(e.target.value)}
                        className="flex-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="shrink-0"
                        onClick={() => {
                          if (/^([01]\d|2[0-3]):([0-5]\d)$/.test(novoHorario) && !backupHorarios.includes(novoHorario)) {
                            setBackupHorarios([...backupHorarios, novoHorario]);
                          }
                        }}
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
                <FormField
                  control={form.control}
                  name="backupRetencaoDias"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Retenção (dias)</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={1}
                          max={365}
                          {...field}
                          onChange={(e) => field.onChange(Number(e.target.value))}
                        />
                      </FormControl>
                      <FormDescription>Backups mais antigos que este período serão excluídos automaticamente.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="bg-muted p-4 rounded-md flex items-start gap-3 text-sm text-muted-foreground">
                <Info className="h-5 w-5 text-primary flex-shrink-0" />
                <p>
                  Os backups armazenam todos os clientes e faturas em formato JSON. Acesse a página <strong>Backups</strong> para ver o histórico, baixar ou excluir backups.
                </p>
              </div>
            </CardContent>
            <CardFooter className="border-t bg-muted/50 px-6 py-4">
              <Button type="submit" disabled={updateConfig.isPending} className="ml-auto">
                <Save className="mr-2 h-4 w-4" />
                {updateConfig.isPending ? "Salvando..." : "Salvar Configurações"}
              </Button>
            </CardFooter>
          </Card>
        </form>
      </Form>

      <InfinitepayCard />
      <CoraCard />
      <PedidookCard />
      <SecurityCardLink />
      <ZonaDePerigo />

      {/* Picker: escolha qual template visualizar */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Visualizar modelo de mensagem</DialogTitle>
            <DialogDescription>
              Escolha qual template deseja pré-visualizar com dados de exemplo.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 mt-2">
            {TEMPLATE_KEYS_CONST.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => handlePickerSelect(key)}
                className={cn(
                  "flex items-center gap-3 rounded-lg border p-4 text-left transition-colors",
                  TEMPLATE_BORDER_COLORS[key],
                )}
              >
                <Badge variant="secondary" className={cn("shrink-0", TEMPLATE_COLORS[key])}>
                  {TEMPLATE_LABELS[key]}
                </Badge>
                <span className="text-sm text-muted-foreground flex-1">
                  {TEMPLATE_DESCRIPTIONS[key]}
                </span>
                <CheckCircle2 className="h-4 w-4 text-muted-foreground/40 shrink-0" />
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Preview do template selecionado */}
      {previewKey && (
        <MensagemDialog
          open={!!previewKey}
          onOpenChange={(open) => { if (!open) setPreviewKey(null); }}
          titulo={`Pré-visualização — ${TEMPLATE_LABELS[previewKey]}`}
          destinatario="João Silva"
          telefone="5511987654321"
          mensagem={previewTemplate(form.watch(previewKey) || DEFAULTS_TEMPLATE[previewKey])}
        />
      )}
    </div>
  );
}

function InfinitepayCard() {
  const { data: status, isLoading } = useGetInfinitepayStatus();
  const { data: config } = useGetConfiguracoes();
  const updateConfig = useUpdateConfiguracoes();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [handle, setHandle] = useState("");
  const [autoEmitir, setAutoEmitir] = useState(false);
  const initialized = useRef(false);

  useEffect(() => {
    if (config && !initialized.current) {
      initialized.current = true;
      setHandle(config.infinitepayHandle ?? "");
      setAutoEmitir(config.infinitepayAutoEmitir ?? false);
    }
  }, [config]);

  function handleSave() {
    updateConfig.mutate(
      { data: { infinitepayHandle: handle || undefined, infinitepayAutoEmitir: autoEmitir } },
      {
        onSuccess: () => {
          toast({ title: "Configurações InfinitePay salvas" });
          queryClient.invalidateQueries({ queryKey: getGetConfiguracoesQueryKey() });
        },
        onError: () => {
          toast({ title: "Erro ao salvar configurações InfinitePay", variant: "destructive" });
        },
      }
    );
  }

  const configurado = status?.configurado ?? false;

  const webhookUrl = (() => {
    const domains = (window as { __REPLIT_DOMAINS__?: string }).__REPLIT_DOMAINS__;
    if (domains) return `https://${domains.split(",")[0]}/api/infinitepay/webhook`;
    return `${window.location.origin}/api/infinitepay/webhook`;
  })();

  function copiarWebhook() {
    navigator.clipboard.writeText(webhookUrl).then(() => {
      toast({ title: "URL do webhook copiada!" });
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CreditCard className="h-5 w-5 text-emerald-600" />
          Integração InfinitePay
        </CardTitle>
        <CardDescription>
          Links de pagamento com PIX (gratuito) e cartão de crédito (até 12x). Configure sua InfiniteTag para gerar links nas faturas.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Status */}
        <div className="rounded-lg border p-4 flex items-start gap-3">
          {isLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <div className="h-4 w-4 rounded-full border-2 border-muted animate-spin border-t-primary" />
              Verificando...
            </div>
          ) : configurado ? (
            <>
              <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-emerald-700">InfiniteTag configurada</p>
                <p className="text-xs text-muted-foreground">
                  Handle: <code className="bg-muted px-1 py-0.5 rounded text-xs">{status?.handle ?? handle}</code>
                </p>
              </div>
            </>
          ) : (
            <>
              <ShieldOff className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-amber-700">InfiniteTag não configurada</p>
                <p className="text-xs text-muted-foreground">
                  Configure a variável <code className="bg-muted px-1 rounded">INFINITEPAY_HANDLE</code> no servidor ou preencha o campo abaixo.
                </p>
              </div>
            </>
          )}
        </div>

        {/* Handle (InfiniteTag) */}
        <div className="space-y-2">
          <label className="text-sm font-medium">InfiniteTag (handle)</label>
          <Input
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="Ex: gasabbathprofissionalmoc"
            className="font-mono"
          />
          <p className="text-xs text-muted-foreground">
            Seu nome de usuário no app InfinitePay (sem o $). Usado para identificar sua conta ao gerar links de pagamento.
          </p>
        </div>

        {/* Emissão automática */}
        <div className="flex flex-row items-center justify-between rounded-lg border p-4 shadow-sm">
          <div className="space-y-0.5">
            <p className="text-base font-medium">Emissão Automática</p>
            <p className="text-sm text-muted-foreground">
              Gera link de pagamento InfinitePay automaticamente ao criar uma nova fatura.
            </p>
          </div>
          <Switch
            checked={autoEmitir}
            onCheckedChange={setAutoEmitir}
          />
        </div>

        {/* Webhook */}
        <div className="rounded-lg border p-4 space-y-3">
          <div>
            <p className="text-sm font-medium flex items-center gap-2">
              <Zap className="h-4 w-4 text-emerald-600" />
              Webhook de Baixa Automática
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Configure esta URL nas suas integrações InfinitePay para receber confirmações de pagamento automáticas.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-xs bg-muted px-3 py-2 rounded border truncate">{webhookUrl}</code>
            <Button size="sm" variant="outline" onClick={copiarWebhook} className="gap-1.5 shrink-0">
              <Copy className="h-3 w-3" />
              Copiar
            </Button>
            <Button size="sm" variant="outline" asChild className="shrink-0">
              <a href="https://www.infinitepay.io/checkout" target="_blank" rel="noopener noreferrer" className="gap-1.5">
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
          </div>
        </div>

        {/* Como usar */}
        <div className="bg-muted/50 rounded-lg p-4 text-sm text-muted-foreground space-y-1">
          <p className="font-medium text-foreground">Como funciona:</p>
          <ol className="list-decimal list-inside space-y-1 text-xs">
            <li>Preencha sua InfiniteTag acima e salve</li>
            <li>Nas faturas, clique em "⋮ → Gerar link InfinitePay (PIX/Cartão)"</li>
            <li>O link é copiado automaticamente — cole na mensagem WhatsApp</li>
            <li>Quando o cliente pagar (PIX ou cartão), a fatura é baixada automaticamente via webhook</li>
            <li>Com "Emissão Automática" ativo, o link é gerado na criação de cada fatura</li>
          </ol>
        </div>
      </CardContent>
      <CardFooter className="border-t bg-muted/50 px-6 py-4">
        <Button
          onClick={handleSave}
          disabled={updateConfig.isPending}
          className="ml-auto gap-2"
        >
          <Save className="h-4 w-4" />
          {updateConfig.isPending ? "Salvando..." : "Salvar Configurações InfinitePay"}
        </Button>
      </CardFooter>
    </Card>
  );
}

function CoraCard() {
  const { data: coraStatus, isLoading: loadingStatus } = useGetCoraStatus();
  const { data: config } = useGetConfiguracoes();
  const { data: webhooks, refetch: refetchWebhooks } = useGetCoraWebhooks();
  const updateConfig = useUpdateConfiguracoes();
  const registrarWebhook = useCoraRegistrarWebhook();
  const syncNossoNumero = useCoraSyncNossoNumero();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [autoEmitir, setAutoEmitir] = useState(false);
  const [ambiente, setAmbiente] = useState<"producao" | "stage">("producao");
  const initialized = useRef(false);

  useEffect(() => {
    if (config && !initialized.current) {
      initialized.current = true;
      setAutoEmitir(config.coraAutoEmitir ?? false);
      setAmbiente((config.coraAmbiente ?? "producao") as "producao" | "stage");
    }
  }, [config]);

  useEffect(() => {
    if (coraStatus?.configurado) {
      refetchWebhooks();
    }
  }, [coraStatus?.configurado, refetchWebhooks]);

  function handleSave() {
    updateConfig.mutate(
      { data: { coraAutoEmitir: autoEmitir, coraAmbiente: ambiente } },
      {
        onSuccess: () => {
          toast({ title: "Configurações Cora salvas" });
          queryClient.invalidateQueries({ queryKey: getGetConfiguracoesQueryKey() });
        },
        onError: () => {
          toast({ title: "Erro ao salvar configurações Cora", variant: "destructive" });
        },
      }
    );
  }

  function handleRegistrarWebhook() {
    registrarWebhook.mutate(
      { data: {} },
      {
        onSuccess: (result) => {
          toast({ title: "Webhook registrado com sucesso!", description: `URL: ${result.webhookUrl}` });
          queryClient.invalidateQueries({ queryKey: getGetCoraWebhooksQueryKey() });
          refetchWebhooks();
        },
        onError: (err: unknown) => {
          const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Erro ao registrar webhook";
          toast({ title: "Falha ao registrar webhook", description: msg, variant: "destructive" });
        },
      }
    );
  }

  const configurado = coraStatus?.configurado ?? false;
  const webhookAtivo = Array.isArray(webhooks) && webhooks.length > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Building2 className="h-5 w-5 text-blue-600" />
          Integração Banco Cora
        </CardTitle>
        <CardDescription>
          Emissão automática de boletos e PIX via Banco Cora (CoraPro). Configure as chaves nas variáveis de ambiente do servidor.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Status da conexão */}
        <div className="rounded-lg border p-4 flex items-start gap-3">
          {loadingStatus ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <div className="h-4 w-4 rounded-full border-2 border-muted animate-spin border-t-primary" />
              Verificando conexão...
            </div>
          ) : configurado ? (
            <>
              <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-emerald-700">Credenciais configuradas</p>
                <p className="text-xs text-muted-foreground">
                  Client ID: <code className="bg-muted px-1 py-0.5 rounded text-xs">{coraStatus?.clienteId ?? "—"}</code>
                  {" · "}Ambiente: <code className="bg-muted px-1 py-0.5 rounded text-xs">{coraStatus?.ambiente ?? "producao"}</code>
                </p>
              </div>
            </>
          ) : (
            <>
              <ShieldOff className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-amber-700">Credenciais não configuradas</p>
                <p className="text-xs text-muted-foreground">
                  Adicione <code className="bg-muted px-1 rounded">CORA_CLIENT_ID</code>, <code className="bg-muted px-1 rounded">CORA_CERTIFICATE</code> e <code className="bg-muted px-1 rounded">CORA_PRIVATE_KEY</code> nas variáveis de ambiente do servidor para ativar a integração.
                </p>
              </div>
            </>
          )}
        </div>

        {/* Configurações */}
        <div className="flex flex-row items-center justify-between rounded-lg border p-4 shadow-sm">
          <div className="space-y-0.5">
            <p className="text-base font-medium">Emissão Automática</p>
            <p className="text-sm text-muted-foreground">
              Emite boleto Cora automaticamente ao criar uma nova fatura.
            </p>
          </div>
          <Switch
            checked={autoEmitir}
            onCheckedChange={setAutoEmitir}
            disabled={!configurado}
          />
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">Ambiente</label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setAmbiente("producao")}
              disabled={!configurado}
              className={cn(
                "flex-1 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors",
                ambiente === "producao"
                  ? "border-primary bg-primary/5 text-primary"
                  : "border-border text-muted-foreground hover:bg-muted/50"
              )}
            >
              Produção
            </button>
            <button
              type="button"
              onClick={() => setAmbiente("stage")}
              disabled={!configurado}
              className={cn(
                "flex-1 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors",
                ambiente === "stage"
                  ? "border-amber-500 bg-amber-50 text-amber-700"
                  : "border-border text-muted-foreground hover:bg-muted/50"
              )}
            >
              Stage (Testes)
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Use Stage durante a homologação. Troque para Produção ao ir ao ar.
          </p>
        </div>

        {/* Seção Webhook */}
        {configurado && (
          <div className="rounded-lg border p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <p className="text-sm font-medium flex items-center gap-2">
                  {webhookAtivo ? (
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <ShieldOff className="h-4 w-4 text-amber-500" />
                  )}
                  Webhook de Baixa Automática
                </p>
                <p className="text-xs text-muted-foreground">
                  {webhookAtivo
                    ? `${(webhooks as {id:string;url:string;active:boolean}[]).length} endpoint(s) registrado(s) na Cora`
                    : "Nenhum webhook registrado. Clique para registrar automaticamente."}
                </p>
              </div>
              <Button
                size="sm"
                variant={webhookAtivo ? "outline" : "default"}
                onClick={handleRegistrarWebhook}
                disabled={registrarWebhook.isPending}
                className="gap-2 shrink-0"
              >
                {registrarWebhook.isPending ? (
                  <div className="h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin" />
                ) : (
                  <Save className="h-3 w-3" />
                )}
                {registrarWebhook.isPending ? "Registrando..." : webhookAtivo ? "Re-registrar" : "Registrar Webhook"}
              </Button>
            </div>
            {webhookAtivo && (
              <div className="space-y-1">
                {(webhooks as {id:string;url:string;active:boolean}[]).map((ep) => (
                  <div key={ep.id} className="flex items-center gap-2 text-xs bg-muted/50 rounded px-3 py-1.5">
                    <div className={cn("h-1.5 w-1.5 rounded-full shrink-0", ep.active ? "bg-emerald-500" : "bg-gray-400")} />
                    <code className="flex-1 truncate">{ep.url}</code>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Busca Nosso Número via Cora */}
        {configurado && (
          <div className="rounded-lg border p-4 space-y-2">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">Buscar Nosso Número (Cora)</p>
                <p className="text-xs text-muted-foreground">
                  Consulta todos os boletos registrados na Cora e preenche o campo "Nosso Número" nas faturas correspondentes pelo número do pedido.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  syncNossoNumero.mutate(undefined, {
                    onSuccess: (data) => {
                      toast({
                        title: "Nosso Número sincronizado",
                        description: `${data.atualizados} fatura(s) atualizada(s) de ${data.total} boleto(s) encontrado(s) na Cora.`,
                      });
                      if (data.erros.length > 0) {
                        toast({ title: `${data.erros.length} erro(s)`, description: data.erros[0], variant: "destructive" });
                      }
                      queryClient.invalidateQueries({ queryKey: ["listFaturas"] });
                    },
                    onError: (err: unknown) => {
                      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Erro ao buscar na Cora";
                      toast({ title: "Falha ao sincronizar", description: msg, variant: "destructive" });
                    },
                  })
                }
                disabled={syncNossoNumero.isPending}
                className="gap-2 shrink-0"
              >
                {syncNossoNumero.isPending ? (
                  <div className="h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                {syncNossoNumero.isPending ? "Buscando..." : "Buscar Nosso Número"}
              </Button>
            </div>
          </div>
        )}

        <div className="bg-muted/50 rounded-lg p-4 text-sm text-muted-foreground space-y-1">
          <p className="font-medium text-foreground">Como configurar:</p>
          <ol className="list-decimal list-inside space-y-1 text-xs">
            <li>Acesse o portal do Banco Cora e baixe seu certificado mTLS (.pem)</li>
            <li>Configure <code className="bg-background px-1 rounded">CORA_CLIENT_ID</code> com o Client ID da sua conta</li>
            <li>Configure <code className="bg-background px-1 rounded">CORA_CERTIFICATE</code> com o conteúdo do certificado (.pem)</li>
            <li>Configure <code className="bg-background px-1 rounded">CORA_PRIVATE_KEY</code> com a chave privada (.pem)</li>
            <li>Use o botão <strong>Registrar Webhook</strong> acima para ativar a baixa automática</li>
          </ol>
        </div>
      </CardContent>
      <CardFooter className="border-t bg-muted/50 px-6 py-4">
        <Button
          onClick={handleSave}
          disabled={updateConfig.isPending || !configurado}
          className="ml-auto gap-2"
        >
          <Save className="h-4 w-4" />
          {updateConfig.isPending ? "Salvando..." : "Salvar Configurações Cora"}
        </Button>
      </CardFooter>
    </Card>
  );
}

function PedidookCard() {
  const { data: status, isLoading } = useGetPedidookStatus();
  const { data: configuracoes } = useGetConfiguracoes();
  const updateConfig = useUpdateConfiguracoes();
  const sincronizar = useSincronizarPedidook();
  const importarVisitas = useImportarVisitasExcel();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [propagando, setPropagando] = useState(false);
  const [lojaUrl, setLojaUrl] = useState("");
  const [importCrmOpen, setImportCrmOpen] = useState(false);
  const [arquivoCrm, setArquivoCrm] = useState<{ base64: string; nome: string } | null>(null);
  const [resultadoCrm, setResultadoCrm] = useState<{
    inseridos: number; ignorados: number; erros: number; linhasProcessadas: number;
    detalhesErros?: { linha?: number; erro?: string }[];
  } | null>(null);
  const fileRefCrm = useRef<HTMLInputElement>(null);

  const handleFileCrm = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const b64 = (reader.result as string).split(",")[1];
      setArquivoCrm({ base64: b64, nome: file.name });
      setResultadoCrm(null);
    };
    reader.readAsDataURL(file);
  }, []);

  const handleImportarCrm = async () => {
    if (!arquivoCrm) return;
    try {
      const res = await importarVisitas.mutateAsync({
        data: { dados: arquivoCrm.base64, nomeArquivo: arquivoCrm.nome },
      });
      setResultadoCrm(res);
      if (res.inseridos > 0) {
        toast({ title: `${res.inseridos} visita(s) do CRM importada(s) com sucesso!` });
      } else {
        toast({ title: "Importação concluída", description: `${res.ignorados} linha(s) ignoradas, ${res.erros} erro(s).` });
      }
    } catch {
      toast({ title: "Erro ao importar planilha do CRM", variant: "destructive" });
    }
  };

  const handleCloseImportCrm = () => {
    setImportCrmOpen(false);
    setArquivoCrm(null);
    setResultadoCrm(null);
  };

  useEffect(() => {
    if (configuracoes?.pedidookLojaUrl != null) {
      setLojaUrl(configuracoes.pedidookLojaUrl ?? "");
    }
  }, [configuracoes?.pedidookLojaUrl]);

  const handleSaveLojaUrl = () => {
    updateConfig.mutate(
      { data: { pedidookLojaUrl: lojaUrl.trim() || undefined } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetConfiguracoesQueryKey() });
          toast({ title: "URL da loja salva com sucesso." });
        },
        onError: () => toast({ title: "Erro ao salvar URL da loja", variant: "destructive" }),
      }
    );
  };

  const handleSync = () => {
    sincronizar.mutate(undefined, {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getGetPedidookStatusQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListClientesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDashboardStatsQueryKey() });
        const msgs = [
          data.clientesSincronizados > 0 ? `${data.clientesSincronizados} clientes sincronizados` : null,
          data.faturasSincronizadas > 0 ? `${data.faturasSincronizadas} faturas sincronizadas` : null,
        ].filter(Boolean).join(", ");
        toast({
          title: "Sincronização concluída",
          description: msgs || "Nenhuma alteração encontrada.",
        });
        if (data.erros.length > 0) {
          toast({ title: `${data.erros.length} erro(s) durante a sincronização`, description: data.erros[0], variant: "destructive" });
        }
      },
      onError: (e: Error) => {
        toast({ title: "Falha na sincronização", description: e.message, variant: "destructive" });
      },
    });
  };

  const handlePropagar = async () => {
    setPropagando(true);
    try {
      const res = await fetch("/api/pedidook/propagar-status", { method: "POST" });
      const data = await res.json() as { linhasAtualizadas?: number; erro?: string };
      if (data.erro) {
        toast({ title: "Erro na propagação", description: data.erro, variant: "destructive" });
      } else {
        const n = data.linhasAtualizadas ?? 0;
        toast({
          title: "Propagação concluída",
          description: n > 0
            ? `${n} fatura(s) manual(is) atualizada(s) com o status do PedidoOk.`
            : "Nenhuma fatura manual com status desatualizado encontrada.",
        });
        queryClient.invalidateQueries({ queryKey: getGetPedidookStatusQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListClientesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDashboardStatsQueryKey() });
      }
    } catch (e: unknown) {
      toast({ title: "Falha na propagação", description: (e as Error).message, variant: "destructive" });
    } finally {
      setPropagando(false);
    }
  };

  const configurado = status?.configurado ?? false;

  return (
    <>
    {/* ── Modal importação CRM PedidoOk ─────────────────────────────────────── */}
    <Dialog open={importCrmOpen} onOpenChange={(o) => { if (!o) handleCloseImportCrm(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-green-600" />
            Importar Visitas do CRM PedidoOk
          </DialogTitle>
          <DialogDescription>
            Exporte o relatório de anotações no PedidoOk (botão "Relatório" na tela CRM) e importe aqui.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="text-xs space-y-1">
              <p><strong>Colunas reconhecidas do CRM PedidoOk:</strong></p>
              <p className="font-mono bg-muted rounded px-1 py-0.5 text-[11px] leading-5">
                ID · Data · Atividade · Situação · Cliente · Anotação · Pedido · Finalizada em · Motivo sem sucesso · Vendedores · Observação
              </p>
              <p className="mt-1"><strong>Identificação do cliente (por prioridade):</strong></p>
              <ol className="list-decimal list-inside space-y-0.5 text-muted-foreground">
                <li><span className="font-mono text-[11px]">Código do Cliente · Código · Cod. Cliente</span></li>
                <li><span className="font-mono text-[11px]">CPF/CNPJ · CPF · CNPJ · Documento</span></li>
                <li><span className="font-mono text-[11px]">Cliente</span> (nome) — fallback</li>
              </ol>
              <p className="mt-1 text-muted-foreground">Registros com mesmo <strong>ID</strong> são atualizados (sem duplicatas). Formatos: <strong>.xlsx, .xls, .csv</strong></p>
            </AlertDescription>
          </Alert>

          <div
            className="border-2 border-dashed rounded-lg p-6 text-center cursor-pointer hover:bg-accent/50 transition-colors"
            onClick={() => fileRefCrm.current?.click()}
          >
            <input ref={fileRefCrm} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFileCrm} />
            {arquivoCrm ? (
              <div className="space-y-1">
                <FileSpreadsheet className="w-8 h-8 mx-auto text-green-600" />
                <p className="font-medium text-sm">{arquivoCrm.nome}</p>
                <p className="text-xs text-muted-foreground">Clique para trocar</p>
              </div>
            ) : (
              <div className="space-y-1">
                <Upload className="w-8 h-8 mx-auto text-muted-foreground" />
                <p className="font-medium text-sm">Clique para selecionar a planilha</p>
                <p className="text-xs text-muted-foreground">.xlsx, .xls, .csv</p>
              </div>
            )}
          </div>

          {resultadoCrm && (
            <div className="rounded-lg border p-3 space-y-1.5 text-sm">
              <div className="flex gap-4">
                <span className="text-green-700 font-medium">✓ {resultadoCrm.inseridos} importada(s)</span>
                {resultadoCrm.ignorados > 0 && <span className="text-muted-foreground">{resultadoCrm.ignorados} ignorada(s)</span>}
                {resultadoCrm.erros > 0 && <span className="text-destructive">{resultadoCrm.erros} erro(s)</span>}
              </div>
              {resultadoCrm.detalhesErros && resultadoCrm.detalhesErros.length > 0 && (
                <div className="text-xs text-destructive space-y-0.5 max-h-24 overflow-auto">
                  {resultadoCrm.detalhesErros.slice(0, 5).map((e, i) => (
                    <p key={i}>Linha {e.linha}: {e.erro}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between pt-1">
          <a
            href="/api/visitas/importar/template"
            download="template_visitas_crm.xlsx"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-green-600" />
            Baixar planilha modelo
          </a>
          <div className="flex gap-2">
            <Button variant="outline" onClick={handleCloseImportCrm}>Fechar</Button>
            <Button
              onClick={handleImportarCrm}
              disabled={!arquivoCrm || importarVisitas.isPending}
              className="gap-2"
            >
              <Upload className="h-4 w-4" />
              {importarVisitas.isPending ? "Importando..." : "Importar"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <ShoppingCart className="h-5 w-5 text-primary" />
          <CardTitle>Integração PedidoOk</CardTitle>
        </div>
        <CardDescription>
          Importe clientes e pedidos do PedidoOk diretamente para o CobraWhats, com deduplicação automática.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3">
          {isLoading ? (
            <Badge variant="secondary">Verificando...</Badge>
          ) : configurado ? (
            <Badge className="gap-1 bg-emerald-100 text-emerald-800 border-emerald-200">
              <CheckCircle2 className="h-3 w-3" /> Configurado
            </Badge>
          ) : (
            <Badge variant="destructive" className="gap-1">
              <X className="h-3 w-3" /> Não configurado
            </Badge>
          )}
        </div>

        {configurado && (
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-muted/50 rounded-lg p-3 text-center">
              <p className="text-2xl font-bold">{status?.totalClientesSincronizados ?? 0}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Clientes sincronizados</p>
            </div>
            <div className="bg-muted/50 rounded-lg p-3 text-center">
              <p className="text-2xl font-bold">{status?.totalFaturasSincronizadas ?? 0}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Faturas sincronizadas</p>
            </div>
          </div>
        )}

        {configurado && status?.ultimaSincronizacao && (
          <p className="text-xs text-muted-foreground">
            Última sincronização: {new Date(status.ultimaSincronizacao).toLocaleString("pt-BR")}
          </p>
        )}

        {configurado && (
          <div className="space-y-2">
            <p className="text-sm font-medium">URL da Loja B2B</p>
            <p className="text-xs text-muted-foreground">
              Endereço da sua loja online no PedidoOk. Usado como <code className="bg-muted px-1 rounded">{"{loja_link}"}</code> nos templates.
            </p>
            <div className="flex gap-2">
              <Input
                placeholder="https://suaconta.pedidook.com.br"
                value={lojaUrl}
                onChange={(e) => setLojaUrl(e.target.value)}
                className="h-8 text-sm flex-1"
              />
              <Button size="sm" variant="outline" onClick={handleSaveLojaUrl} disabled={updateConfig.isPending} className="gap-1.5 shrink-0">
                <Save className="h-3.5 w-3.5" />
                Salvar
              </Button>
            </div>
          </div>
        )}

        {!configurado && (
          <div className="bg-muted/50 rounded-lg p-4 text-sm text-muted-foreground space-y-1">
            <p className="font-medium text-foreground">Como configurar:</p>
            <ol className="list-decimal list-inside space-y-1 text-xs">
              <li>Acesse o painel do PedidoOk → <strong>Integrações</strong> → selecione o parceiro → habilite a integração</li>
              <li>Configure <code className="bg-background px-1 rounded">PEDIDOOK_API_TOKEN</code> com o <em>token_pedidook</em> obtido na integração</li>
              <li>Configure <code className="bg-background px-1 rounded">PEDIDOOK_TOKEN_PARCEIRO</code> com o <em>token_parceiro</em> recebido por e-mail</li>
            </ol>
          </div>
        )}
      </CardContent>
      <CardFooter className="border-t bg-muted/50 px-6 py-4 flex flex-wrap gap-2 justify-end">
        <Button
          variant="outline"
          onClick={() => setImportCrmOpen(true)}
          className="gap-2"
          title="Importa visitas/anotações do CRM PedidoOk via planilha Excel exportada"
        >
          <FileSpreadsheet className="h-4 w-4 text-green-600" />
          Importar CRM
        </Button>
        <Button
          variant="outline"
          onClick={handlePropagar}
          disabled={!configurado || propagando}
          className="gap-2"
          title="Atualiza faturas criadas manualmente cujo status difere do PedidoOk"
        >
          <RefreshCw className={cn("h-4 w-4", propagando && "animate-spin")} />
          {propagando ? "Propagando..." : "Propagar Status"}
        </Button>
        <Button
          onClick={handleSync}
          disabled={!configurado || sincronizar.isPending}
          className="gap-2"
        >
          <RefreshCw className={cn("h-4 w-4", sincronizar.isPending && "animate-spin")} />
          {sincronizar.isPending ? "Sincronizando..." : "Sincronizar Agora"}
        </Button>
      </CardFooter>
    </Card>
    </>
  );
}

function SecurityCardLink() {
  const { role } = useAuth();
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <UserCog className="h-5 w-5 text-primary" />
          <CardTitle>Usuários e Senhas</CardTitle>
        </div>
        <CardDescription>
          Gerencie quem tem acesso ao sistema, senhas e permissões de cada usuário.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {role === "admin" ? (
          <Link href="/usuarios">
            <Button variant="outline" className="gap-2">
              <UserCog className="w-4 h-4" />
              Gerenciar usuários
              <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>
        ) : (
          <p className="text-sm text-muted-foreground">
            Apenas administradores podem gerenciar usuários. Contate um administrador para alterar permissões ou redefinir senhas.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function ZonaDePerigo() {
  const { role } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const deleteCliente = useDeleteCliente();
  const deleteFatura = useDeleteFatura();
  const { data: clientes } = useListClientes({});
  const { data: faturas } = useListFaturas({});

  // Estado para clientes (fluxo via dialog)
  const [clienteDialog, setClienteDialog] = useState<{ id: number; label: string } | null>(null);
  const [senhaCliente, setSenhaCliente] = useState("");
  const [verificandoCliente, setVerificandoCliente] = useState(false);
  const [searchCliente, setSearchCliente] = useState("");

  // Estado para faturas (fluxo inline: selecionar → ver detalhes → senha → excluir)
  const [searchFatura, setSearchFatura] = useState("");
  const [faturaAberta, setFaturaAberta] = useState<NonNullable<typeof faturas>[number] | null>(null);
  const [senhaFatura, setSenhaFatura] = useState("");
  const [verificandoFatura, setVerificandoFatura] = useState(false);

  if (role !== "admin") return null;

  const clientesFiltrados = searchCliente
    ? (clientes ?? [])
        .filter(
          (c) =>
            c.nome.toLowerCase().includes(searchCliente.toLowerCase()) ||
            (c.codigoExterno || "").toLowerCase().includes(searchCliente.toLowerCase())
        )
        .slice(0, 6)
    : [];

  const q = searchFatura.toLowerCase();
  const faturasFiltradas = searchFatura
    ? (faturas ?? [])
        .filter(
          (f) =>
            (f.clienteNome || "").toLowerCase().includes(q) ||
            (f.descricao || "").toLowerCase().includes(q) ||
            (f.numeroPedido || "").toLowerCase().includes(q)
        )
        .slice(0, 8)
    : [];

  async function verificarSenha(senha: string): Promise<boolean> {
    const res = await fetch("/api/auth/verificar-senha", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAuthToken()}` },
      body: JSON.stringify({ senha }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { error?: string };
      toast({ title: "Senha incorreta", description: data.error ?? "Verifique sua senha e tente novamente.", variant: "destructive" });
      return false;
    }
    return true;
  }

  async function handleConfirmarCliente() {
    if (!clienteDialog || !senhaCliente) return;
    setVerificandoCliente(true);
    try {
      if (!(await verificarSenha(senhaCliente))) return;
      deleteCliente.mutate(
        { id: clienteDialog.id },
        {
          onSuccess: () => {
            toast({ title: "Cliente excluído com sucesso." });
            queryClient.invalidateQueries({ queryKey: getListClientesQueryKey() });
            setClienteDialog(null);
            setSenhaCliente("");
            setSearchCliente("");
          },
          onError: () => toast({ title: "Erro ao excluir cliente.", variant: "destructive" }),
        }
      );
    } finally {
      setVerificandoCliente(false);
    }
  }

  async function handleExcluirFatura() {
    if (!faturaAberta || !senhaFatura) return;
    setVerificandoFatura(true);
    try {
      if (!(await verificarSenha(senhaFatura))) return;
      deleteFatura.mutate(
        { id: faturaAberta.id },
        {
          onSuccess: () => {
            toast({ title: "Fatura excluída com sucesso." });
            queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
            setFaturaAberta(null);
            setSenhaFatura("");
            setSearchFatura("");
          },
          onError: () => toast({ title: "Erro ao excluir fatura.", variant: "destructive" }),
        }
      );
    } finally {
      setVerificandoFatura(false);
    }
  }

  return (
    <Card className="border-destructive/40">
      <CardHeader className="pb-3">
        <CardTitle className="text-destructive flex items-center gap-2 text-base">
          <AlertTriangle className="h-4 w-4" />
          Zona de Perigo
        </CardTitle>
        <CardDescription>
          Ações irreversíveis de exclusão de dados. Requer confirmação de senha do administrador.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">

        {/* ── Excluir Cliente ── */}
        <div className="space-y-3">
          <h4 className="text-sm font-semibold">Excluir Cliente</h4>
          <Input
            placeholder="Buscar cliente por nome ou código..."
            value={searchCliente}
            onChange={(e) => setSearchCliente(e.target.value)}
          />
          {clientesFiltrados.length > 0 && (
            <div className="border rounded-md divide-y text-sm">
              {clientesFiltrados.map((c) => (
                <div key={c.id} className="flex items-center justify-between px-3 py-2.5 hover:bg-muted/40">
                  <div>
                    <p className="font-medium">{c.nome}</p>
                    {c.codigoExterno && (
                      <p className="text-xs text-muted-foreground">{c.codigoExterno}</p>
                    )}
                  </div>
                  <Button
                    variant="destructive"
                    size="sm"
                    className="h-7 gap-1 text-xs"
                    onClick={() => setClienteDialog({ id: c.id, label: c.nome })}
                  >
                    <Trash2 className="h-3 w-3" />
                    Excluir
                  </Button>
                </div>
              ))}
            </div>
          )}
          {searchCliente && clientesFiltrados.length === 0 && (
            <p className="text-xs text-muted-foreground">Nenhum cliente encontrado.</p>
          )}
        </div>

        <div className="border-t" />

        {/* ── Excluir Fatura ── */}
        <div className="space-y-3">
          <h4 className="text-sm font-semibold">Excluir Fatura</h4>
          <Input
            placeholder="Buscar por cliente, descrição ou nº do pedido..."
            value={searchFatura}
            onChange={(e) => {
              setSearchFatura(e.target.value);
              setFaturaAberta(null);
              setSenhaFatura("");
            }}
          />

          {/* Lista de resultados — só exibe quando nenhuma fatura está aberta */}
          {!faturaAberta && faturasFiltradas.length > 0 && (
            <div className="border rounded-md divide-y text-sm">
              {faturasFiltradas.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-muted/40 text-left"
                  onClick={() => setFaturaAberta(f)}
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{f.clienteNome}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {f.numeroPedido ? `Pedido ${f.numeroPedido} · ` : ""}
                      {f.descricao || "—"} · {formatCurrency(f.valor)}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 ml-2" />
                </button>
              ))}
            </div>
          )}
          {!faturaAberta && searchFatura && faturasFiltradas.length === 0 && (
            <p className="text-xs text-muted-foreground">Nenhuma fatura encontrada.</p>
          )}

          {/* Painel de detalhes da fatura selecionada */}
          {faturaAberta && (
            <div className="border border-destructive/30 rounded-md bg-destructive/5 text-sm">
              {/* Cabeçalho do painel */}
              <div className="flex items-start justify-between p-3 border-b border-destructive/20">
                <div className="space-y-0.5 min-w-0">
                  <p className="font-semibold truncate">{faturaAberta.clienteNome}</p>
                  {faturaAberta.numeroPedido && (
                    <p className="text-xs text-muted-foreground">Pedido: {faturaAberta.numeroPedido}</p>
                  )}
                  {faturaAberta.descricao && (
                    <p className="text-xs text-muted-foreground truncate">{faturaAberta.descricao}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => { setFaturaAberta(null); setSenhaFatura(""); }}
                  className="ml-2 p-1 rounded hover:bg-muted/60 text-muted-foreground shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Detalhes */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 px-3 py-2.5 text-xs">
                <div>
                  <span className="text-muted-foreground">Valor</span>
                  <p className="font-semibold text-sm">{formatCurrency(faturaAberta.valor)}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Vencimento</span>
                  <p className="font-medium">{formatDate(faturaAberta.vencimento)}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Status</span>
                  <p className="font-medium capitalize">{faturaAberta.status ?? "—"}</p>
                </div>
                {faturaAberta.clienteTelefone && (
                  <div>
                    <span className="text-muted-foreground">Telefone</span>
                    <p className="font-medium">{faturaAberta.clienteTelefone}</p>
                  </div>
                )}
              </div>

              {/* Confirmação com senha */}
              <div className="border-t border-destructive/20 px-3 py-3 space-y-2">
                <p className="text-xs text-muted-foreground">
                  Para excluir esta fatura definitivamente, insira sua senha:
                </p>
                <Input
                  type="password"
                  placeholder="Senha de administrador"
                  value={senhaFatura}
                  onChange={(e) => setSenhaFatura(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleExcluirFatura()}
                  autoFocus
                />
                <Button
                  variant="destructive"
                  size="sm"
                  className="w-full gap-1.5"
                  onClick={handleExcluirFatura}
                  disabled={!senhaFatura || verificandoFatura || deleteFatura.isPending}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {verificandoFatura || deleteFatura.isPending ? "Excluindo..." : "Excluir definitivamente"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </CardContent>

      {/* Diálogo de confirmação para clientes */}
      <Dialog
        open={!!clienteDialog}
        onOpenChange={(open) => { if (!open) { setClienteDialog(null); setSenhaCliente(""); } }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-destructive">Confirmar exclusão</DialogTitle>
            <DialogDescription>
              Você está prestes a excluir o cliente <strong>{clienteDialog?.label}</strong>. Esta ação não
              pode ser desfeita. Insira sua senha de administrador para confirmar.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              type="password"
              placeholder="Senha de administrador"
              value={senhaCliente}
              onChange={(e) => setSenhaCliente(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleConfirmarCliente()}
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => { setClienteDialog(null); setSenhaCliente(""); }}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmarCliente}
              disabled={!senhaCliente || verificandoCliente || deleteCliente.isPending}
            >
              {verificandoCliente || deleteCliente.isPending ? "Excluindo..." : "Excluir definitivamente"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
