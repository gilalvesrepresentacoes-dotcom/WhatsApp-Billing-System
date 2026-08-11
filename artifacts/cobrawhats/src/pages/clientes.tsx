import { useState, useMemo, useEffect, useCallback } from "react";
import writeXlsxFile from "write-excel-file/browser";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useListClientes, 
  useCreateCliente, 
  useUpdateCliente, 
  useListFaturas,
  useListHistoricoMensagens,
  useListarVisitas,
  useImportarExcel,
  useHabilitarLojaCliente,
  getListClientesQueryKey,
  Cliente,
  type ImportarExcelResult,
  type HabilitarLojaResult,
  type Visita,
} from "@workspace/api-client-react";
import { formatCurrency, formatDate } from "@/lib/format";
import { Card, CardContent, CardHeader, CardFooter } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Search, Plus, Edit2, Phone, AlertTriangle, MapPin, CreditCard, ChevronRight, FileText, Loader2, LocateFixed, Hash, Building2, User, MessageCircle, Clock, UploadCloud, FileSpreadsheet, CheckCircle2, AlertCircle, X, TableProperties, RefreshCw, ChevronDown, Store, Copy, KeyRound, ExternalLink, Star, Sparkles, Users, Eye, Send, Download, Upload } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useTableKeyboard } from "@/hooks/use-table-keyboard";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from "@/components/ui/form";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { cn } from "@/lib/utils";
import { usePageState } from "@/contexts/page-state";

// ── Máscaras ───────────────────────────────────────────────────────────────────

function aplicarMascaraCep(valor: string): string {
  const d = valor.replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

function aplicarMascaraCnpjCpf(valor: string): string {
  const d = valor.replace(/\D/g, "").slice(0, 14);
  if (d.length <= 11) {
    return d
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  }
  return d
    .replace(/(\d{2})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2")
    .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}

function formatarCnpjCpf(valor: string | null | undefined): string {
  if (!valor) return "—";
  const d = valor.replace(/\D/g, "");
  if (d.length === 0) return valor;
  return aplicarMascaraCnpjCpf(d);
}

const opt = z.string().optional().or(z.literal(""));

const CATEGORIA_OPTIONS = [
  { value: "Regular", label: "Regular" },
  { value: "Premium", label: "Premium" },
  { value: "Novo Prospecto", label: "Novo Prospecto" },
];

const clienteSchema = z.object({
  codigoExterno: opt,
  consumidorFinal: z.boolean().default(false),
  produtorRural: z.boolean().default(false),
  nome: z.string().min(2, "Nome é obrigatório"),
  fantasia: opt,
  cnpj: opt,
  contribuinte: opt,
  regimeTributario: opt,
  ieRg: opt,
  inscricaoMunicipal: opt,
  inscricaoSuframa: opt,
  limiteCredito: z.string().optional().or(z.literal("")),
  email: opt,
  emailXmlNfe: opt,
  telefone: z.string().min(10, "Telefone inválido"),
  atendimento: opt,
  segmento: opt,
  categoria: opt,
  observacao: opt,
  cep: opt,
  logradouro: opt,
  numero: opt,
  complemento: opt,
  bairro: opt,
  cidade: opt,
  estado: opt,
  pontoReferencia: opt,
  latitude: opt,
  longitude: opt,
  consentimento: z.boolean().default(true),
});

type ClienteFormValues = z.infer<typeof clienteSchema>;

const CONTRIBUINTE_OPTIONS = [
  { value: "1", label: "1 – Contribuinte ICMS" },
  { value: "2", label: "2 – Isento de Inscrição Estadual" },
  { value: "9", label: "9 – Não Contribuinte" },
];

const REGIME_OPTIONS = [
  { value: "1", label: "Simples Nacional" },
  { value: "2", label: "Simples Nacional – Excesso" },
  { value: "3", label: "Lucro Presumido" },
  { value: "4", label: "Lucro Real" },
  { value: "9", label: "Isento" },
];

const SEGMENTOS_SUGERIDOS = [
  "BARBEARIA",
  "ESTETICA",
  "MANICURE",
  "NAIL DESIGNER",
  "SALAO BELEZA",
  "Salão Beleza",
  "STUDIO BELEZA",
  "Studio Makeup",
  "STUDIO MEGA HAIR",
];

const defaultValues: ClienteFormValues = {
  codigoExterno: "",
  consumidorFinal: false,
  produtorRural: false,
  nome: "",
  fantasia: "",
  cnpj: "",
  contribuinte: "",
  regimeTributario: "",
  ieRg: "",
  inscricaoMunicipal: "",
  inscricaoSuframa: "",
  limiteCredito: "",
  email: "",
  emailXmlNfe: "",
  telefone: "",
  atendimento: "",
  segmento: "",
  categoria: "Regular",
  observacao: "",
  cep: "",
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  estado: "",
  pontoReferencia: "",
  latitude: "",
  longitude: "",
  consentimento: true,
};

const STATUS_LABEL: Record<string, string> = { pendente: "Pendente", atrasado: "Atrasado", pago: "Pago" };
const STATUS_VARIANT: Record<string, "default" | "destructive" | "secondary" | "outline"> = {
  pago: "default",
  atrasado: "destructive",
  pendente: "secondary",
};

// ── Lookups automáticos ────────────────────────────────────────────────────────

interface ViaCepResult {
  logradouro: string;
  bairro: string;
  localidade: string;
  uf: string;
  erro?: boolean;
}

async function buscarEnderecoPorCep(cep: string): Promise<ViaCepResult | null> {
  const digits = cep.replace(/\D/g, "");
  if (digits.length !== 8) return null;
  try {
    const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = await res.json() as ViaCepResult;
    if (data.erro) return null;
    return data;
  } catch {
    return null;
  }
}

interface BrasilApiCnpjResult {
  razao_social: string;
  nome_fantasia?: string;
  email?: string;
  ddd_telefone_1?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  municipio?: string;
  uf?: string;
  cep?: string;
}

async function buscarDadosCnpj(cnpj: string): Promise<BrasilApiCnpjResult | null> {
  const digits = cnpj.replace(/\D/g, "");
  if (digits.length !== 14) return null;
  try {
    const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return await res.json() as BrasilApiCnpjResult;
  } catch {
    return null;
  }
}

async function geocodeEndereco(logradouro: string, numero: string, bairro: string, cidade: string, estado: string, cep: string): Promise<{ lat: string; lon: string } | null> {
  const parts = [logradouro, numero, bairro, cidade, estado, cep].filter(Boolean);
  if (parts.length < 2) return null;
  const q = encodeURIComponent(parts.join(", ") + ", Brasil");
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${q}`, {
      headers: { "Accept-Language": "pt-BR" },
    });
    const data = await res.json();
    if (data && data.length > 0) {
      return { lat: data[0].lat, lon: data[0].lon };
    }
  } catch {
    // ignore
  }
  return null;
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="pt-2">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">{children}</p>
      <Separator className="mb-3" />
    </div>
  );
}

const TIPO_LABEL: Record<string, string> = {
  condicao_pagamento: "Condição Pagamento",
  aviso_vencimento: "Aviso Vencimento",
  preventiva: "Preventiva",
  dia_vencimento: "Dia do Vencimento",
  atraso_curto: "Atraso Curto",
  negociacao: "Negociação",
  formal: "Formal",
};

const TIPO_COLOR: Record<string, string> = {
  condicao_pagamento: "bg-emerald-100 text-emerald-700",
  aviso_vencimento: "bg-teal-100 text-teal-700",
  preventiva: "bg-blue-100 text-blue-700",
  dia_vencimento: "bg-amber-100 text-amber-700",
  atraso_curto: "bg-orange-100 text-orange-700",
  negociacao: "bg-purple-100 text-purple-700",
  formal: "bg-red-100 text-red-700",
};

const VISITA_TIPO_LABEL: Record<string, string> = {
  visita: "Visita",
  ligacao: "Ligação",
  email: "E-mail",
  reuniao: "Reunião",
  whatsapp: "WhatsApp",
  outro: "Outro",
};

const VISITA_STATUS_COLOR: Record<string, string> = {
  realizado: "bg-green-100 text-green-800 border-green-200",
  pendente: "bg-yellow-100 text-yellow-800 border-yellow-200",
  cancelado: "bg-gray-100 text-gray-600 border-gray-200",
};

function VisitaCard({ v }: { v: Visita }) {
  const dataFmt = formatDate(v.data);
  const horaFmt = v.hora ? ` ${v.hora}` : "";
  const finalizadaFmt = v.finalizadaEm
    ? new Date(v.finalizadaEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : null;
  return (
    <div className="rounded-lg border px-3 py-2.5 text-sm space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full border shrink-0", VISITA_STATUS_COLOR[v.status] ?? "bg-gray-100 text-gray-600")}>
            {v.status === "realizado" ? "✓ Realizado" : v.status === "cancelado" ? "✕ Cancelado" : "⏳ Pendente"}
          </span>
          <span className="text-[11px] text-muted-foreground shrink-0">{VISITA_TIPO_LABEL[v.tipo] ?? v.tipo}</span>
        </div>
        <span className="text-[11px] text-muted-foreground shrink-0">{dataFmt}{horaFmt}</span>
      </div>
      {v.anotacao && (
        <p className="text-xs text-foreground/80 whitespace-pre-wrap line-clamp-3">{v.anotacao}</p>
      )}
      {v.observacao && !v.anotacao && (
        <p className="text-xs text-muted-foreground whitespace-pre-wrap line-clamp-2">{v.observacao}</p>
      )}
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5">
        {v.numeroPedido && (
          <span className="text-[11px] text-muted-foreground"><span className="font-medium text-foreground/70">Pedido:</span> #{v.numeroPedido}</span>
        )}
        {v.vendedor && (
          <span className="text-[11px] text-muted-foreground"><span className="font-medium text-foreground/70">Vendedor:</span> {v.vendedor}</span>
        )}
        {finalizadaFmt && (
          <span className="text-[11px] text-muted-foreground"><span className="font-medium text-foreground/70">Finalizada em:</span> {finalizadaFmt}</span>
        )}
        {v.motivoSemSucesso && (
          <span className="text-[11px] text-muted-foreground"><span className="font-medium text-foreground/70">Motivo:</span> {v.motivoSemSucesso}</span>
        )}
      </div>
    </div>
  );
}

function ClienteDetail({ cliente, onEdit, onClienteUpdated }: { cliente: Cliente; onEdit: () => void; onClienteUpdated?: () => void }) {
  const { data: faturas, isLoading } = useListFaturas({ clienteId: cliente.id });
  const { data: historico, isLoading: historicoLoading } = useListHistoricoMensagens(cliente.id);
  const { data: visitas, isLoading: visitasLoading } = useListarVisitas({ clienteId: cliente.id });
  const habilitarLoja = useHabilitarLojaCliente();
  const { toast } = useToast();
  const [lojaDialog, setLojaDialog] = useState<HabilitarLojaResult | null>(null);

  const totals = useMemo(() => {
    const list = faturas ?? [];
    return {
      count: list.length,
      total: list.reduce((s, f) => s + f.valor, 0),
      emAberto: list.filter((f) => f.status !== "pago").reduce((s, f) => s + f.valor, 0),
      recebido: list.filter((f) => f.status === "pago").reduce((s, f) => s + f.valor, 0),
      atrasadas: list.filter((f) => f.status === "atrasado").length,
    };
  }, [faturas]);

  const enderecoCompleto = [
    cliente.logradouro,
    cliente.numero && `nº ${cliente.numero}`,
    cliente.complemento,
    cliente.bairro,
    cliente.cidade,
    cliente.estado,
    cliente.cep,
  ].filter(Boolean).join(", ");

  const handleHabilitarLoja = () => {
    if (!cliente.pedidookClienteId) {
      toast({ title: "Cliente não vinculado ao PedidoOk", description: "Sincronize o cliente com o PedidoOk primeiro.", variant: "destructive" });
      return;
    }
    habilitarLoja.mutate(
      { id: cliente.id, data: {} },
      {
        onSuccess: (result) => {
          setLojaDialog(result);
          onClienteUpdated?.();
          toast({ title: "Acesso à loja habilitado!", description: `Senha gerada para ${result.clienteNome}` });
        },
        onError: (e: unknown) => {
          const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error ?? (e as Error)?.message ?? "Erro ao habilitar acesso";
          toast({ title: "Falha ao habilitar acesso à loja", description: msg, variant: "destructive" });
        },
      }
    );
  };

  const copiarTexto = (texto: string, label: string) => {
    navigator.clipboard.writeText(texto).then(() => {
      toast({ title: `${label} copiado!` });
    });
  };

  return (
    <div className="flex flex-col h-full">
      {/* Dialog de credenciais da loja */}
      <Dialog open={!!lojaDialog} onOpenChange={(open) => !open && setLojaDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Store className="h-5 w-5 text-primary" />
              Acesso à Loja Habilitado
            </DialogTitle>
          </DialogHeader>
          {lojaDialog && (
            <div className="space-y-4 py-2">
              <p className="text-sm text-muted-foreground">
                Envie as credenciais abaixo para <strong>{lojaDialog.clienteNome}</strong> acessar a loja B2B.
              </p>
              {lojaDialog.lojaUrl && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Link da loja</p>
                  <div className="flex items-center gap-2 bg-muted/50 rounded-md px-3 py-2">
                    <code className="text-sm flex-1 truncate">{lojaDialog.lojaUrl}</code>
                    <button onClick={() => copiarTexto(lojaDialog.lojaUrl!, "Link")} className="shrink-0 text-muted-foreground hover:text-foreground transition-colors">
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <a href={lojaDialog.lojaUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 text-muted-foreground hover:text-foreground transition-colors">
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              )}
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Senha de acesso</p>
                <div className="flex items-center gap-2 bg-muted/50 rounded-md px-3 py-2">
                  <code className="text-sm font-mono flex-1">{lojaDialog.senha}</code>
                  <button onClick={() => copiarTexto(lojaDialog.senha, "Senha")} className="shrink-0 text-muted-foreground hover:text-foreground transition-colors">
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {lojaDialog.lojaUrl && (
                <Button
                  className="w-full gap-2"
                  onClick={() => {
                    const msg = `Olá ${lojaDialog.clienteNome.split(" ")[0]}! Seu acesso à nossa loja online foi habilitado 🛒\n\n🔗 Link: ${lojaDialog.lojaUrl}\n🔑 Senha: ${lojaDialog.senha}\n\nQualquer dúvida estamos à disposição!`;
                    window.open(`https://wa.me/55${cliente.telefone.replace(/\D/g, "")}?text=${encodeURIComponent(msg)}`, "_blank");
                  }}
                >
                  <MessageCircle className="h-4 w-4" />
                  Enviar via WhatsApp
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <div className="pb-4 border-b space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold leading-tight">{cliente.nome}</h3>
            {cliente.codigoExterno && (
              <p className="text-xs text-muted-foreground mt-0.5">Código: {cliente.codigoExterno}</p>
            )}
            <div className="flex flex-wrap gap-1.5 mt-1">
              {totals.atrasadas > 0 && (
                <Badge variant="destructive" className="text-xs">
                  {totals.atrasadas} fatura{totals.atrasadas > 1 ? "s" : ""} atrasada{totals.atrasadas > 1 ? "s" : ""}
                </Badge>
              )}
              {cliente.lojaAcessoHabilitado && (
                <Badge className="text-xs gap-1 bg-indigo-100 text-indigo-800 border-indigo-200">
                  <Store className="h-2.5 w-2.5" /> Loja habilitada
                </Badge>
              )}
            </div>
          </div>
          <div className="flex gap-1.5 shrink-0">
            {cliente.pedidookClienteId && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleHabilitarLoja}
                disabled={habilitarLoja.isPending}
                title={cliente.lojaAcessoHabilitado ? "Redefinir acesso à loja" : "Habilitar acesso à loja"}
                className="gap-1.5"
              >
                {habilitarLoja.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Store className="h-3.5 w-3.5" />
                )}
                Loja
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={onEdit}>
              <Edit2 className="h-3.5 w-3.5 mr-1.5" /> Editar
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-1.5 text-sm text-muted-foreground">
          <div className="flex items-center gap-2">
            <Phone className="h-3.5 w-3.5 shrink-0" />
            <span>{cliente.telefone}</span>
          </div>
          {(cliente.cnpj || cliente.documento) && (
            <div className="flex items-center gap-2">
              <CreditCard className="h-3.5 w-3.5 shrink-0" />
              <span>{formatarCnpjCpf(cliente.cnpj ?? cliente.documento)}</span>
            </div>
          )}
          {enderecoCompleto && (
            <div className="flex items-start gap-2">
              <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{enderecoCompleto}</span>
            </div>
          )}
          {cliente.pontoReferencia && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground/70">Ref:</span>
              <span>{cliente.pontoReferencia}</span>
            </div>
          )}
          {(cliente.latitude && cliente.longitude) && (
            <div className="flex items-center gap-2 text-xs">
              <LocateFixed className="h-3 w-3 shrink-0" />
              <a
                href={`https://maps.google.com/?q=${cliente.latitude},${cliente.longitude}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-2"
              >
                {parseFloat(cliente.latitude).toFixed(6)}, {parseFloat(cliente.longitude).toFixed(6)}
              </a>
            </div>
          )}
        </div>
      </div>

      {!isLoading && faturas && faturas.length > 0 && (
        <div className="grid grid-cols-2 gap-3 py-4 border-b">
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide">Total geral</p>
            <p className="text-base font-semibold">{formatCurrency(totals.total)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide">Faturas</p>
            <p className="text-base font-semibold">{totals.count}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide">Em aberto</p>
            <p className="text-base font-semibold text-amber-600 dark:text-amber-400">{formatCurrency(totals.emAberto)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide">Recebido</p>
            <p className="text-base font-semibold text-emerald-600 dark:text-emerald-400">{formatCurrency(totals.recebido)}</p>
          </div>
        </div>
      )}

      <Tabs defaultValue="faturas" className="flex-1 flex flex-col min-h-0 pt-2">
        <TabsList className="w-full shrink-0">
          <TabsTrigger value="faturas" className="flex-1 gap-1.5">
            <FileText className="h-3.5 w-3.5" />
            Faturas {faturas && faturas.length > 0 && <span className="text-xs opacity-70">({faturas.length})</span>}
          </TabsTrigger>
          <TabsTrigger value="visitas" className="flex-1 gap-1.5">
            <Users className="h-3.5 w-3.5" />
            Visitas {visitas && visitas.length > 0 && <span className="text-xs opacity-70">({visitas.length})</span>}
          </TabsTrigger>
          <TabsTrigger value="historico" className="flex-1 gap-1.5">
            <MessageCircle className="h-3.5 w-3.5" />
            Histórico {historico && historico.length > 0 && <span className="text-xs opacity-70">({historico.length})</span>}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="faturas" className="flex-1 overflow-auto mt-3">
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-14 w-full rounded-lg" />
              ))}
            </div>
          ) : faturas && faturas.length > 0 ? (
            <div className="space-y-2">
              {[...faturas].sort((a, b) => {
                const order = { pago: 0, atrasado: 1, pendente: 2 } as Record<string, number>;
                const diff = (order[a.status] ?? 1) - (order[b.status] ?? 1);
                if (diff !== 0) return diff;
                return (a.vencimento ?? "").localeCompare(b.vencimento ?? "");
              }).map((f) => {
                const extras: { label: string; value: string }[] = [];
                if (f.categoria) extras.push({ label: "Categoria", value: f.categoria });
                if (f.formaPagamento) extras.push({ label: "Pagamento", value: f.formaPagamento });
                if (f.representada) extras.push({ label: "Representada", value: f.representada });
                if (f.multaR != null && f.multaR > 0) extras.push({ label: "Multa", value: formatCurrency(f.multaR) });
                if (f.jurosR != null && f.jurosR > 0) extras.push({ label: "Juros", value: formatCurrency(f.jurosR) });
                if (f.descontoR != null && f.descontoR > 0) extras.push({ label: "Desconto", value: `-${formatCurrency(f.descontoR)}` });
                if (f.pagoR != null && f.pagoR > 0 && f.status === "pago") extras.push({ label: "Pago", value: formatCurrency(f.pagoR) });
                if (f.vendedor) extras.push({ label: "Vendedor", value: f.vendedor });
                if (f.numeroNfe) extras.push({ label: "NF-e", value: f.numeroNfe });
                if (f.numeroPedido) extras.push({ label: "Pedido", value: f.numeroPedido });
                if (f.carteiraCnab) extras.push({ label: "CNAB", value: f.carteiraCnab });
                if (f.observacao) extras.push({ label: "Obs.", value: f.observacao });

                return (
                  <div
                    key={f.id}
                    className={cn(
                      "rounded-lg border px-3 py-2.5 text-sm",
                      f.status === "atrasado" && "border-destructive/30 bg-destructive/5"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium truncate">{f.descricao || "Sem descrição"}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Venc. {formatDate(f.vencimento)}
                          {f.status === "atrasado" && f.diasAtraso > 0 && (
                            <span className="text-destructive ml-1.5">· {f.diasAtraso}d de atraso</span>
                          )}
                          {f.status === "pago" && f.dataPagamento && (
                            <span className="text-emerald-600 ml-1.5">· Pago em {formatDate(f.dataPagamento.split("T")[0])}</span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-semibold">{formatCurrency(f.valor)}</span>
                        <Badge variant={STATUS_VARIANT[f.status] ?? "outline"} className="text-[10px] px-1.5 py-0">
                          {STATUS_LABEL[f.status] ?? f.status}
                        </Badge>
                      </div>
                    </div>
                    {extras.length > 0 && (
                      <div className="mt-2 pt-2 border-t flex flex-wrap gap-x-3 gap-y-1">
                        {extras.map((e) => (
                          <span key={e.label} className="text-[11px] text-muted-foreground">
                            <span className="font-medium text-foreground/70">{e.label}:</span> {e.value}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
              <FileText className="h-8 w-8 mb-2 opacity-20" />
              <p className="text-sm">Nenhuma fatura para este cliente.</p>
            </div>
          )}
        </TabsContent>

        <TabsContent value="visitas" className="flex-1 overflow-auto mt-3">
          {visitasLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full rounded-lg" />
              ))}
            </div>
          ) : visitas && visitas.length > 0 ? (
            <div className="space-y-2">
              {[...visitas].sort((a, b) => b.data.localeCompare(a.data)).map((v) => (
                <VisitaCard key={v.id} v={v} />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
              <Users className="h-8 w-8 mb-2 opacity-20" />
              <p className="text-sm">Nenhuma visita registrada para este cliente.</p>
            </div>
          )}
        </TabsContent>

        <TabsContent value="historico" className="flex-1 overflow-auto mt-3">
          {historicoLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full rounded-lg" />
              ))}
            </div>
          ) : historico && historico.length > 0 ? (
            <div className="space-y-2">
              {historico.map((h) => {
                const data = new Date(h.criadoEm);
                const dataStr = data.toLocaleDateString("pt-BR");
                const horaStr = data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
                return (
                  <div key={h.id} className="rounded-lg border px-3 py-2.5 text-sm">
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full", TIPO_COLOR[h.tipoMensagem] ?? "bg-gray-100 text-gray-700")}>
                        {TIPO_LABEL[h.tipoMensagem] ?? h.tipoMensagem}
                      </span>
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground shrink-0">
                        <Clock className="h-3 w-3" />
                        {dataStr} {horaStr}
                      </span>
                    </div>
                    {h.faturaId && (
                      <p className="text-[11px] text-muted-foreground mb-1">Fatura #{h.faturaId}</p>
                    )}
                    <p className="text-xs text-muted-foreground whitespace-pre-wrap line-clamp-3">{h.mensagem}</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
              <MessageCircle className="h-8 w-8 mb-2 opacity-20" />
              <p className="text-sm">Nenhuma mensagem enviada ainda.</p>
              <p className="text-xs mt-1 text-center">As mensagens enviadas via WhatsApp Web aparecerão aqui.</p>
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ClienteFormDialog({
  open,
  onOpenChange,
  clienteToEdit,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  clienteToEdit: Cliente | null;
  onSuccess: (updated?: Partial<Cliente>) => void;
}) {
  const { toast } = useToast();
  const createCliente = useCreateCliente();
  const updateCliente = useUpdateCliente();
  const [geocoding, setGeocoding] = useState(false);
  const [loadingCep, setLoadingCep] = useState(false);
  const [loadingCnpj, setLoadingCnpj] = useState(false);

  const form = useForm<ClienteFormValues>({
    resolver: zodResolver(clienteSchema),
    defaultValues,
  });

  const handleCepChange = useCallback(async (raw: string) => {
    const masked = aplicarMascaraCep(raw);
    form.setValue("cep", masked);
    const digits = raw.replace(/\D/g, "");
    if (digits.length !== 8) return;
    setLoadingCep(true);
    const dados = await buscarEnderecoPorCep(digits);
    setLoadingCep(false);
    if (!dados) {
      toast({ title: "CEP não encontrado", description: "Verifique o CEP e preencha o endereço manualmente.", variant: "destructive" });
      return;
    }
    if (dados.logradouro) form.setValue("logradouro", dados.logradouro);
    if (dados.bairro) form.setValue("bairro", dados.bairro);
    if (dados.localidade) form.setValue("cidade", dados.localidade);
    if (dados.uf) form.setValue("estado", dados.uf);
  }, [form, toast]);

  const handleCnpjChange = useCallback(async (raw: string) => {
    const masked = aplicarMascaraCnpjCpf(raw);
    form.setValue("cnpj", masked);
    const digits = raw.replace(/\D/g, "");
    if (digits.length !== 14) return;
    setLoadingCnpj(true);
    const dados = await buscarDadosCnpj(digits);
    setLoadingCnpj(false);
    if (!dados) {
      toast({ title: "CNPJ não encontrado", description: "Verifique o CNPJ ou preencha os dados manualmente.", variant: "destructive" });
      return;
    }
    // Razão Social → nome; Fantasia → fantasia
    if (dados.razao_social?.trim() && !form.getValues("nome")) form.setValue("nome", dados.razao_social.trim());
    if (dados.nome_fantasia?.trim()) form.setValue("fantasia", dados.nome_fantasia.trim());
    if (dados.email?.trim()) form.setValue("email", dados.email.trim());
    if (dados.logradouro) form.setValue("logradouro", dados.logradouro);
    if (dados.numero) form.setValue("numero", dados.numero);
    if (dados.complemento) form.setValue("complemento", dados.complemento);
    if (dados.bairro) form.setValue("bairro", dados.bairro);
    if (dados.municipio) form.setValue("cidade", dados.municipio);
    if (dados.uf) form.setValue("estado", dados.uf);
    if (dados.cep) {
      form.setValue("cep", aplicarMascaraCep(dados.cep.replace(/\D/g, "")));
    }
    toast({ title: "Dados do CNPJ preenchidos", description: dados.razao_social });
  }, [form, toast]);

  const isEditing = !!clienteToEdit;

  useEffect(() => {
    if (open) {
      if (clienteToEdit) {
        form.reset({
          codigoExterno: clienteToEdit.codigoExterno ?? "",
          consumidorFinal: (clienteToEdit as unknown as { consumidorFinal?: boolean }).consumidorFinal ?? false,
          produtorRural: (clienteToEdit as unknown as { produtorRural?: boolean }).produtorRural ?? false,
          nome: clienteToEdit.nome,
          fantasia: clienteToEdit.fantasia ?? "",
          cnpj: clienteToEdit.cnpj ?? clienteToEdit.documento ?? "",
          contribuinte: (clienteToEdit as unknown as { contribuinte?: string }).contribuinte ?? "",
          regimeTributario: (clienteToEdit as unknown as { regimeTributario?: string }).regimeTributario ?? "",
          ieRg: clienteToEdit.ieRg ?? "",
          inscricaoMunicipal: (clienteToEdit as unknown as { inscricaoMunicipal?: string }).inscricaoMunicipal ?? "",
          inscricaoSuframa: (clienteToEdit as unknown as { inscricaoSuframa?: string }).inscricaoSuframa ?? "",
          limiteCredito: clienteToEdit.limiteCredito != null ? String(clienteToEdit.limiteCredito) : "",
          email: clienteToEdit.email ?? "",
          emailXmlNfe: clienteToEdit.emailXmlNfe ?? "",
          telefone: clienteToEdit.telefone,
          atendimento: clienteToEdit.atendimento ?? "",
          segmento: clienteToEdit.segmento ?? "",
          categoria: (clienteToEdit as unknown as { categoria?: string }).categoria ?? "Regular",
          observacao: clienteToEdit.observacao ?? "",
          cep: clienteToEdit.cep ?? "",
          logradouro: clienteToEdit.logradouro ?? "",
          numero: clienteToEdit.numero ?? "",
          complemento: clienteToEdit.complemento ?? "",
          bairro: clienteToEdit.bairro ?? "",
          cidade: clienteToEdit.cidade ?? "",
          estado: clienteToEdit.estado ?? "",
          pontoReferencia: clienteToEdit.pontoReferencia ?? "",
          latitude: clienteToEdit.latitude ?? "",
          longitude: clienteToEdit.longitude ?? "",
          consentimento: clienteToEdit.consentimento ?? true,
        });
      } else {
        form.reset(defaultValues);
      }
    }
  }, [open, clienteToEdit]);

  const handleOpenChange = (v: boolean) => {
    onOpenChange(v);
  };

  const handleGeocode = async () => {
    const v = form.getValues();
    setGeocoding(true);
    const result = await geocodeEndereco(v.logradouro ?? "", v.numero ?? "", v.bairro ?? "", v.cidade ?? "", v.estado ?? "", v.cep ?? "");
    setGeocoding(false);
    if (result) {
      form.setValue("latitude", result.lat);
      form.setValue("longitude", result.lon);
      toast({ title: "Localização encontrada", description: `Lat: ${parseFloat(result.lat).toFixed(6)}, Lon: ${parseFloat(result.lon).toFixed(6)}` });
    } else {
      toast({ title: "Localização não encontrada", description: "Preencha mais campos de endereço e tente novamente.", variant: "destructive" });
    }
  };

  const onSubmit = (values: ClienteFormValues) => {
    // Normaliza CPF/CNPJ: 11 dígitos → campo `documento`, 14 dígitos → campo `cnpj`
    const cnpjDigits = (values.cnpj ?? "").replace(/\D/g, "");
    const cnpjNorm = cnpjDigits.length === 11
      ? { cnpj: "", documento: cnpjDigits }
      : cnpjDigits.length === 14
        ? { cnpj: cnpjDigits, documento: "" }
        : { cnpj: "", documento: "" };

    const limiteCreditoNum = values.limiteCredito
      ? parseFloat(values.limiteCredito.replace(",", "."))
      : undefined;

    const clean = Object.fromEntries(
      Object.entries({
        ...values,
        ...cnpjNorm,
        limiteCredito: isNaN(limiteCreditoNum as number) ? undefined : limiteCreditoNum,
      }).map(([k, v]) => [k, v === "" ? undefined : v])
    );
    if (isEditing) {
      updateCliente.mutate(
        { id: clienteToEdit!.id, data: clean as Parameters<typeof updateCliente.mutate>[0]["data"] },
        {
          onSuccess: () => {
            toast({ title: "Cliente atualizado com sucesso." });
            onSuccess(clean as Partial<Cliente>);
            onOpenChange(false);
          },
          onError: () => toast({ title: "Erro", description: "Não foi possível atualizar.", variant: "destructive" }),
        }
      );
    } else {
      createCliente.mutate(
        { data: clean as unknown as Parameters<typeof createCliente.mutate>[0]["data"] },
        {
          onSuccess: () => {
            toast({ title: "Cliente cadastrado com sucesso." });
            onSuccess();
            onOpenChange(false);
          },
          onError: () => toast({ title: "Erro", description: "Não foi possível cadastrar.", variant: "destructive" }),
        }
      );
    }
  };

  const isSaving = createCliente.isPending || updateCliente.isPending;

  // Valida formato WhatsApp: DDD (2 dígitos) + 9 dígitos (celular) = 11 dígitos
  const telefoneDigits = (form.watch("telefone") ?? "").replace(/\D/g, "");
  const telefoneWhatsappOk = telefoneDigits.length === 11 && telefoneDigits[2] === "9";
  const telefoneInvalido = telefoneDigits.length >= 10 && !telefoneWhatsappOk;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <User className="h-4 w-4" />
            {isEditing ? "Editar Cliente" : "Novo Cliente"}
          </DialogTitle>
        </DialogHeader>

        <div className="overflow-y-auto flex-1 pr-1">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-2 pb-2" id="cliente-form">

              {/* ── IDENTIFICAÇÃO ── */}
              <SectionTitle>Identificação</SectionTitle>

              {/* Código + checkboxes */}
              <div className="flex items-end gap-4">
                <FormField
                  control={form.control}
                  name="codigoExterno"
                  render={({ field }) => (
                    <FormItem className="w-36">
                      <FormLabel className="text-xs">Código</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Hash className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                          <Input className="pl-7 h-8 text-sm" placeholder="ex: 923" {...field} />
                        </div>
                      </FormControl>
                    </FormItem>
                  )}
                />
                <div className="flex items-center gap-5 pb-1">
                  <FormField
                    control={form.control}
                    name="consumidorFinal"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2 space-y-0">
                        <FormControl>
                          <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                        <FormLabel className="text-xs font-normal cursor-pointer">É Consumidor Final</FormLabel>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="produtorRural"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2 space-y-0">
                        <FormControl>
                          <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                        <FormLabel className="text-xs font-normal cursor-pointer">É Produtor Rural</FormLabel>
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              {/* Razão Social */}
              <FormField
                control={form.control}
                name="nome"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">Razão Social / Nome <span className="text-destructive">*</span></FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Building2 className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                        <Input className="pl-7 h-8 text-sm" placeholder="Nome completo ou razão social" {...field} data-testid="input-cliente-nome" />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Fantasia */}
              <FormField
                control={form.control}
                name="fantasia"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">Fantasia</FormLabel>
                    <FormControl>
                      <Input className="h-8 text-sm" placeholder="Nome fantasia" {...field} value={field.value ?? ""} />
                    </FormControl>
                  </FormItem>
                )}
              />

              {/* CNPJ/CPF + Contribuinte + Regime */}
              <div className="grid grid-cols-3 gap-3">
                <FormField
                  control={form.control}
                  name="cnpj"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">CNPJ ou CPF</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <CreditCard className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                          <Input
                            className="pl-7 pr-8 h-8 text-sm"
                            placeholder="000.000.000-00 ou CNPJ"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) => handleCnpjChange(e.target.value)}
                            maxLength={18}
                            data-testid="input-cliente-cnpj"
                          />
                          {loadingCnpj && (
                            <Loader2 className="absolute right-2 top-2 h-3.5 w-3.5 text-muted-foreground animate-spin" />
                          )}
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="contribuinte"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Contribuinte</FormLabel>
                      <Select value={field.value ?? ""} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder="Selecione..." />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {CONTRIBUINTE_OPTIONS.map(o => (
                            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="regimeTributario"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Regime Tributário</FormLabel>
                      <Select value={field.value ?? ""} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder="Selecione..." />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {REGIME_OPTIONS.map(o => (
                            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
              </div>

              {/* IE/RG + Inscrição Municipal + Suframa + Limite de Crédito */}
              <div className="grid grid-cols-4 gap-3">
                <FormField
                  control={form.control}
                  name="ieRg"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">IE ou RG</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="IE / RG" {...field} value={field.value ?? ""} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="inscricaoMunicipal"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Inscrição Municipal</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="IM" {...field} value={field.value ?? ""} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="inscricaoSuframa"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Inscrição Suframa</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="Suframa" {...field} value={field.value ?? ""} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="limiteCredito"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Limite de Crédito R$</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="0,00" {...field} value={field.value ?? ""} />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>

              {/* E-mails */}
              <div className="grid grid-cols-2 gap-3">
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">E-mail para cópia do pedido</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" type="email" placeholder="cliente@email.com" {...field} value={field.value ?? ""} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="emailXmlNfe"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">E-mail para XML da NF-e e Boleto</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" type="email" placeholder="nfe@email.com" {...field} value={field.value ?? ""} />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>

              {/* Telefone + Rota + Segmento */}
              <div className="grid grid-cols-3 gap-3">
                <FormField
                  control={form.control}
                  name="telefone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">
                        Telefone (WhatsApp) <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Phone className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                          <Input
                            className={cn("pl-7 pr-8 h-8 text-sm", telefoneInvalido && "border-amber-400 focus-visible:ring-amber-400")}
                            placeholder="Ex: 11999999999"
                            {...field}
                            data-testid="input-cliente-telefone"
                          />
                          {telefoneDigits.length >= 10 && (
                            telefoneWhatsappOk
                              ? <CheckCircle2 className="absolute right-2 top-2 h-3.5 w-3.5 text-green-500" />
                              : <AlertTriangle className="absolute right-2 top-2 h-3.5 w-3.5 text-amber-500" />
                          )}
                        </div>
                      </FormControl>
                      {telefoneInvalido && (
                        <p className="text-xs text-amber-600">Formato inválido para WhatsApp. Use DDD + 9 dígitos (celular).</p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="atendimento"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Rota de Atendimento</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="Rota / região" {...field} value={field.value ?? ""} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="segmento"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Segmento</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            className="h-8 text-sm"
                            placeholder="Segmento de atuação"
                            list="segmentos-list"
                            {...field}
                            value={field.value ?? ""}
                          />
                          <datalist id="segmentos-list">
                            {SEGMENTOS_SUGERIDOS.map(s => <option key={s} value={s} />)}
                          </datalist>
                        </div>
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>

              {/* Categoria */}
              <FormField
                control={form.control}
                name="categoria"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">Categoria</FormLabel>
                    <Select value={field.value ?? "Regular"} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="h-8 text-sm">
                          <SelectValue placeholder="Selecione..." />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {CATEGORIA_OPTIONS.map(o => (
                          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              {/* ── ENDEREÇO ── */}
              <SectionTitle>Endereço</SectionTitle>

              <div className="grid grid-cols-3 gap-3">
                <FormField
                  control={form.control}
                  name="cep"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">CEP</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            className="h-8 text-sm pr-7"
                            placeholder="00000-000"
                            {...field}
                            onChange={(e) => handleCepChange(e.target.value)}
                            maxLength={9}
                          />
                          {loadingCep && (
                            <Loader2 className="absolute right-2 top-2 h-3.5 w-3.5 text-muted-foreground animate-spin" />
                          )}
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="col-span-2">
                  <FormField
                    control={form.control}
                    name="logradouro"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Endereço</FormLabel>
                        <FormControl>
                          <Input className="h-8 text-sm" placeholder="Rua / Av. / Travessa..." {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <FormField
                  control={form.control}
                  name="complemento"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Complemento</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="Apto, Bloco..." {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="bairro"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Bairro</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="Bairro" {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="estado"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Estado (UF)</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="SP" maxLength={2} {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="cidade"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Cidade</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="Cidade" {...field} data-testid="input-cliente-cidade" />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <FormField
                  control={form.control}
                  name="numero"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Número</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="Nº" {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <div className="col-span-2">
                  <FormField
                    control={form.control}
                    name="pontoReferencia"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Ponto de Referência</FormLabel>
                        <FormControl>
                          <Input className="h-8 text-sm" placeholder="Próximo à..." {...field} />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              {/* ── GEOLOCALIZAÇÃO ── */}
              <SectionTitle>Geolocalização</SectionTitle>
              <div className="grid grid-cols-2 gap-3">
                <FormField
                  control={form.control}
                  name="latitude"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Latitude</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm font-mono" placeholder="-23.550520" {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="longitude"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Longitude</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm font-mono" placeholder="-46.633309" {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full h-8 text-xs gap-1.5"
                onClick={handleGeocode}
                disabled={geocoding}
              >
                {geocoding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LocateFixed className="h-3.5 w-3.5" />}
                {geocoding ? "Buscando localização..." : "Buscar Coordenadas pelo Endereço"}
              </Button>

              {/* ── CONFIGURAÇÕES ── */}
              <SectionTitle>Configurações</SectionTitle>

              {/* Observação */}
              <FormField
                control={form.control}
                name="observacao"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">Observação</FormLabel>
                    <FormControl>
                      <Textarea
                        className="text-sm min-h-[64px] resize-none"
                        placeholder="Anotações internas sobre o cliente..."
                        {...field}
                        value={field.value ?? ""}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />

              {/* Consentimento LGPD */}
              <FormField
                control={form.control}
                name="consentimento"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border p-3 gap-4">
                    <div className="space-y-0.5">
                      <FormLabel className="text-sm">Consentimento LGPD</FormLabel>
                      <FormDescription className="text-xs">
                        Cliente autorizou o envio de mensagens via WhatsApp.
                      </FormDescription>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                  </FormItem>
                )}
              />
            </form>
          </Form>
        </div>

        <DialogFooter className="shrink-0 pt-2 border-t">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>Cancelar</Button>
          <Button type="submit" form="cliente-form" disabled={isSaving} data-testid="button-salvar-cliente">
            {isSaving ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Salvando...</> : "Salvar Cliente"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Importar Excel Dialog ─────────────────────────────────────────────────────

function prepareFile(
  file: File,
  onReady: (dados: string, nomeArquivo: string) => void,
  onError: () => void,
) {
  if (/\.xls$/i.test(file.name) && !/\.xlsx$/i.test(file.name)) {
    onError();
    return;
  }
  const reader = new FileReader();
  reader.onload = (e) => {
    const arrayBuffer = e.target?.result as ArrayBuffer;
    if (!arrayBuffer) { onError(); return; }
    const uint8Array = new Uint8Array(arrayBuffer);
    let binary = "";
    const chunkSize = 8192;
    for (let i = 0; i < uint8Array.length; i += chunkSize) {
      binary += String.fromCharCode(...uint8Array.subarray(i, i + chunkSize));
    }
    const base64 = btoa(binary);
    onReady(base64, file.name);
  };
  reader.readAsArrayBuffer(file);
}

function ImportarClientesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const importarExcel = useImportarExcel();

  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportarExcelResult | null>(null);
  const [estruturaAberta, setEstruturaAberta] = useState(false);

  const isXls = file?.name.toLowerCase().endsWith(".xls") && !file?.name.toLowerCase().endsWith(".xlsx");

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setDragActive(e.type === "dragenter" || e.type === "dragover");
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setDragActive(false);
    const f = e.dataTransfer.files?.[0];
    if (f) {
      if (/\.(xlsx|csv)$/i.test(f.name)) { setFile(f); setResult(null); }
      else toast({ title: "Arquivo inválido", description: "Selecione .xlsx ou .csv.", variant: "destructive" });
    }
  }, [toast]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) { setFile(e.target.files[0]); setResult(null); }
  };

  const handleUpload = () => {
    if (!file) return;
    if (isXls) toast({ title: "Arquivo convertido", description: "O formato .xls foi convertido para .xlsx automaticamente." });
    prepareFile(
      file,
      (dados, nomeArquivo) => {
        importarExcel.mutate(
          { data: { dados, nomeArquivo } },
          {
            onSuccess: (data) => {
              setResult(data);
              queryClient.invalidateQueries();
              if (data.erros.length === 0)
                toast({ title: "Importação concluída", description: `${data.importados} registros importados com sucesso.` });
              else
                toast({ title: "Importação parcial", description: "Ocorreram alguns erros durante a importação." });
            },
            onError: () => toast({ title: "Erro de importação", description: "Falha ao processar o arquivo no servidor.", variant: "destructive" }),
          },
        );
      },
      () => toast({ title: "Erro", description: "Falha ao ler o arquivo.", variant: "destructive" }),
    );
  };

  const handleDownloadModelo = async () => {
    const sample = [{
      "Código cliente": "CLI-001", "Nome cliente": "Mercado Central Ltda",
      "CNPJ cliente": "12.345.678/0001-99", "Telefone": "11999990001",
      "Logradouro": "Rua das Flores", "Número": "123", "Complemento": "Sala 4",
      "Bairro": "Centro", "Cidade": "São Paulo", "Estado": "SP", "CEP": "01310-100",
      "Ponto de referência": "Próximo ao mercado", "Latitude": "-23.5505", "Longitude": "-46.6333",
      "Emissão": "01/05/2025", "Vencimento": "31/05/2025",
      "Referente": "Fornecimento — Maio/2025", "Valor R$": "1500,00",
      "Data pagamento": "", "Pago R$": "", "Desconto R$": "", "Abatimento R$": "",
      "Multa R$": "", "Multa%": "", "Juros R$": "", "Juros Mensal %": "", "Acréscimo R$": "",
      "Forma de pagamento": "Boleto", "Categoria": "Mensalidade",
      "Número do pedido": "PED-2025-001", "Emissão do pedido": "28/04/2025",
      "Número da NF-e": "NFe-00001", "Vendedor": "Ana Costa",
      "Representada": "Distribuidora XYZ", "Observação": "Texto livre opcional", "Carteira CNAB": "109",
    }];
    const schema = Object.keys(sample[0]).map((k) => ({
      header: k,
      cell: (row: typeof sample[0]) => row[k as keyof typeof sample[0]] != null ? String(row[k as keyof typeof sample[0]]) : "",
      width: Math.max(k.length + 2, 14),
    }));
    await writeXlsxFile(sample, { columns: schema }).toFile("modelo_importacao.xlsx");
    toast({ title: "Modelo baixado", description: "Abra o arquivo e preencha com seus dados." });
  };

  const handleClose = () => {
    onOpenChange(false);
    setFile(null);
    setResult(null);
    setEstruturaAberta(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose(); else onOpenChange(true); }}>
      <DialogContent className="max-w-2xl w-full max-h-[90vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            Importar Clientes via Planilha
          </DialogTitle>
        </DialogHeader>

        <div className="overflow-y-auto flex-1 min-h-0 space-y-4 pr-1">
          {/* Upload / Result */}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4 pb-2">
              <div>
                <p className="font-semibold text-sm">Upload de Planilha</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Aceita <strong>.xlsx</strong>, <strong>.xls</strong> e <strong>.csv</strong>. Cria ou atualiza clientes e faturas.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={handleDownloadModelo} className="shrink-0">
                <TableProperties className="mr-2 h-4 w-4" /> Baixar Modelo
              </Button>
            </CardHeader>
            <CardContent>
              {!result ? (
                <div
                  className={cn(
                    "border-2 border-dashed rounded-xl p-10 text-center flex flex-col items-center justify-center transition-colors cursor-pointer",
                    dragActive ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/50",
                    file ? "bg-muted/30 border-solid border-muted-foreground/30" : "",
                  )}
                  onDragEnter={handleDrag} onDragLeave={handleDrag} onDragOver={handleDrag} onDrop={handleDrop}
                  onClick={() => !file && document.getElementById("import-clientes-input")?.click()}
                >
                  <input
                    id="import-clientes-input"
                    type="file"
                    className="hidden"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleChange}
                  />
                  {file ? (
                    <div className="flex flex-col items-center gap-3 w-full">
                      <div className="h-14 w-14 bg-primary/10 rounded-full flex items-center justify-center">
                        <FileSpreadsheet className="h-7 w-7 text-primary" />
                      </div>
                      <div className="text-center">
                        <p className="font-medium">{file.name}</p>
                        <p className="text-xs text-muted-foreground">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                        {isXls && (
                          <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-amber-100 text-amber-700 text-xs font-medium px-2.5 py-1">
                            <RefreshCw className="h-3 w-3" /> Será convertido para .xlsx
                          </div>
                        )}
                      </div>
                      <div className="flex gap-3 mt-2">
                        <Button variant="outline" onClick={(e) => { e.stopPropagation(); setFile(null); setResult(null); }}>
                          <X className="mr-2 h-4 w-4" /> Remover
                        </Button>
                        <Button onClick={(e) => { e.stopPropagation(); handleUpload(); }} disabled={importarExcel.isPending}>
                          <UploadCloud className="mr-2 h-4 w-4" />
                          {importarExcel.isPending ? "Processando..." : "Importar Agora"}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="h-14 w-14 bg-muted rounded-full flex items-center justify-center mb-3">
                        <UploadCloud className="h-7 w-7 text-muted-foreground" />
                      </div>
                      <p className="font-medium">Clique ou arraste um arquivo</p>
                      <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                        Suporta <strong>.xlsx</strong>, <strong>.xls</strong> e <strong>.csv</strong> com até 5MB.
                      </p>
                      <Button variant="outline" className="mt-4 pointer-events-none" size="sm">
                        Selecionar Arquivo
                      </Button>
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-col items-center py-4 text-center">
                    <div className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-green-100 text-green-600 mb-3 dark:bg-green-900/30">
                      <CheckCircle2 className="h-7 w-7" />
                    </div>
                    <h3 className="text-lg font-semibold">Processamento Concluído</h3>
                    <p className="text-sm text-muted-foreground mt-0.5">Arquivo <strong>{file?.name}</strong> processado.</p>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-muted p-4 rounded-lg text-center">
                      <span className="text-3xl font-bold text-primary block">{result.importados}</span>
                      <span className="text-xs text-muted-foreground">Linhas Importadas</span>
                    </div>
                    <div className="bg-muted p-4 rounded-lg text-center">
                      <span className={cn("text-3xl font-bold block", result.erros.length > 0 ? "text-destructive" : "text-muted-foreground")}>
                        {result.erros.length}
                      </span>
                      <span className="text-xs text-muted-foreground">Erros Encontrados</span>
                    </div>
                  </div>
                  {result.erros.length > 0 && (
                    <Alert variant="destructive">
                      <AlertCircle className="h-4 w-4" />
                      <AlertTitle>Foram encontrados {result.erros.length} erros</AlertTitle>
                      <AlertDescription className="mt-2 max-h-32 overflow-y-auto">
                        <ul className="list-disc pl-5 space-y-1 text-xs">
                          {result.erros.map((erro, i) => <li key={i}>{erro}</li>)}
                        </ul>
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              )}
            </CardContent>
            {result && (
              <CardFooter className="bg-muted/50 justify-between">
                <Button variant="ghost" size="sm" onClick={handleDownloadModelo}>
                  <TableProperties className="mr-2 h-4 w-4" /> Baixar Modelo
                </Button>
                <Button size="sm" onClick={() => { setFile(null); setResult(null); }}>
                  Importar Outro Arquivo
                </Button>
              </CardFooter>
            )}
          </Card>

          {/* Estrutura esperada (colapsável) */}
          <Card>
            <CardHeader
              className="cursor-pointer select-none py-3"
              onClick={() => setEstruturaAberta((v) => !v)}
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">Estrutura Esperada da Planilha</p>
                <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform duration-200", estruturaAberta && "rotate-180")} />
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Clientes existentes são atualizados quando o <span className="font-mono font-medium">Código cliente</span> ou o telefone já coincidem.
              </p>
            </CardHeader>
            {estruturaAberta && (
              <CardContent className="pt-0">
                <div className="rounded-md border overflow-hidden text-xs">
                  <table className="w-full">
                    <thead className="bg-muted text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Coluna</th>
                        <th className="px-3 py-2 text-left font-medium">Obrigatório</th>
                        <th className="px-3 py-2 text-left font-medium">Exemplo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      <tr className="bg-muted/40">
                        <td colSpan={3} className="px-3 py-1 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Dados do Cliente</td>
                      </tr>
                      {[
                        ["Código cliente", "Não", "CLI-001"],
                        ["Nome cliente", "Sim", "Mercado Central Ltda"],
                        ["Telefone", "Sim", "11999999999"],
                        ["CNPJ cliente", "Não", "12.345.678/0001-99"],
                        ["Logradouro", "Não", "Rua das Flores"],
                        ["Número", "Não", "123"],
                        ["Bairro / Cidade / Estado / CEP", "Não", "Centro / SP / 01310-100"],
                      ].map(([col, req, ex]) => (
                        <tr key={col}>
                          <td className="px-3 py-1.5 font-mono">{col}</td>
                          <td className={cn("px-3 py-1.5 font-medium", req === "Sim" ? "text-primary" : "text-muted-foreground")}>{req}</td>
                          <td className="px-3 py-1.5 text-muted-foreground">{ex}</td>
                        </tr>
                      ))}
                      <tr className="bg-muted/40">
                        <td colSpan={3} className="px-3 py-1 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Dados da Fatura</td>
                      </tr>
                      {[
                        ["Vencimento", "Sim", "31/05/2025"],
                        ["Valor R$", "Sim", "1.500,00"],
                        ["Referente", "Não", "Serviços — Maio/2025"],
                        ["Emissão", "Não", "01/05/2025"],
                        ["Data pagamento", "Não", "05/06/2025 → marca como Pago"],
                        ["Pago R$", "Não", "1.500,00"],
                        ["Número do pedido / NF-e", "Não", "PED-001 / NFe-001"],
                      ].map(([col, req, ex]) => (
                        <tr key={col}>
                          <td className="px-3 py-1.5 font-mono">{col}</td>
                          <td className={cn("px-3 py-1.5 font-medium", req === "Sim" ? "text-primary" : "text-muted-foreground")}>{req}</td>
                          <td className="px-3 py-1.5 text-muted-foreground">{ex}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            )}
          </Card>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── CategoriaBadge ─────────────────────────────────────────────────────────────

function CategoriaBadge({ categoria }: { categoria: string | null | undefined }) {
  const cat = categoria ?? "Regular";
  if (cat === "Premium")
    return (
      <Badge className="bg-yellow-50 text-yellow-700 border border-yellow-200 hover:bg-yellow-50 gap-1">
        <Star className="h-3 w-3" />Premium
      </Badge>
    );
  if (cat === "Novo Prospecto")
    return (
      <Badge className="bg-green-50 text-green-700 border border-green-200 hover:bg-green-50 gap-1">
        <Sparkles className="h-3 w-3" />Novo Prospecto
      </Badge>
    );
  return (
    <Badge variant="outline" className="text-muted-foreground gap-1">
      <Users className="h-3 w-3" />Regular
    </Badge>
  );
}

// ── ClienteCard ────────────────────────────────────────────────────────────────

function ClienteCard({
  cliente,
  index,
  onView,
  onEdit,
}: {
  cliente: Cliente;
  index: number;
  onView: () => void;
  onEdit: () => void;
}) {
  const c = cliente as unknown as { categoria?: string };
  const enderecoPartes = [cliente.logradouro, cliente.numero, cliente.fantasia, cliente.bairro].filter(Boolean);
  const enderecoCompleto = enderecoPartes.join(", ");
  const cidadeCep = [
    cliente.cidade,
    cliente.cep ? `CEP: ${cliente.cep.replace(/\D/g, "").replace(/^(\d{5})(\d{3})$/, "$1$2")}` : null,
  ]
    .filter(Boolean)
    .join(" - ");
  const hasGps = !!(cliente.latitude && cliente.longitude);
  const whatsappLink = `https://wa.me/55${(cliente.telefone ?? "").replace(/\D/g, "")}`;
  const gpsLink = hasGps
    ? `https://www.google.com/maps?q=${cliente.latitude},${cliente.longitude}`
    : "#";

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      {/* Top row */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs border rounded px-1.5 py-0.5 text-muted-foreground font-mono bg-muted/30">
            #{index}
          </span>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onView} title="Ver perfil">
            <Eye className="h-3.5 w-3.5 text-blue-500" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onEdit} title="Editar">
            <Edit2 className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </div>
        <CategoriaBadge categoria={c.categoria} />
      </div>

      <div className="flex gap-4">
        <div className="flex-1 min-w-0">
          {/* Name */}
          <h3 className="font-bold text-base leading-tight">{cliente.nome}</h3>
          {cliente.fantasia && (
            <p className="text-sm text-muted-foreground">Fantasia: {cliente.fantasia}</p>
          )}
          {(cliente.cnpj || cliente.documento) && (
            <p className="text-sm text-muted-foreground">
              CNPJ/CPF: {formatarCnpjCpf(cliente.cnpj ?? cliente.documento)}
            </p>
          )}

          {/* Phone + city */}
          <div className="flex flex-wrap gap-x-6 gap-y-1 mt-2">
            {cliente.telefone && (
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Phone className="h-3.5 w-3.5 shrink-0" />
                {cliente.telefone}
              </span>
            )}
            {cidadeCep && (
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                {cidadeCep}
              </span>
            )}
          </div>

          {/* WhatsApp row */}
          {cliente.telefone && (
            <div className="flex items-center gap-1 mt-1">
              <MessageCircle className="h-3.5 w-3.5 text-green-500 shrink-0" />
              <span className="text-sm text-muted-foreground">{cliente.telefone}</span>
              <a href={whatsappLink} target="_blank" rel="noreferrer">
                <Button variant="ghost" size="icon" className="h-6 w-6" title="Enviar WhatsApp">
                  <Send className="h-3 w-3 text-muted-foreground" />
                </Button>
              </a>
            </div>
          )}

          {/* Address */}
          {enderecoCompleto && (
            <div className="mt-2 text-sm">
              <p className="text-xs font-medium text-muted-foreground">Endereço:</p>
              <p className="text-muted-foreground">{enderecoCompleto}</p>
            </div>
          )}

          {/* Observations */}
          {cliente.observacao && (
            <div className="mt-2 rounded-md bg-blue-50 px-3 py-2 text-sm">
              <p className="text-xs font-semibold text-blue-700 mb-0.5">Observações:</p>
              <p className="text-blue-600 whitespace-pre-line">{cliente.observacao}</p>
            </div>
          )}
        </div>

        {/* Right side buttons */}
        <div className="flex flex-col gap-2 shrink-0 w-32">
          <Button
            size="sm"
            className="flex-col h-auto py-2 gap-0.5"
            onClick={onView}
          >
            <Eye className="h-4 w-4" />
            <span className="text-xs leading-tight">Ver Perfil</span>
            <span className="text-xs leading-tight">Completo</span>
          </Button>
          <a href={hasGps ? gpsLink : undefined} target={hasGps ? "_blank" : undefined} rel="noreferrer">
            <Button
              variant="outline"
              size="sm"
              className="w-full text-xs"
              disabled={!hasGps}
            >
              <MapPin className="h-3.5 w-3.5 mr-1" />
              {hasGps ? "Ver GPS" : "Sem GPS"}
            </Button>
          </a>
        </div>
      </div>
    </div>
  );
}

// ── Página principal ──────────────────────────────────────────────────────────

export default function Clientes() {
  const pageState = usePageState();
  const [search, setSearch] = useState(pageState.get<string>("clientes.search") ?? "");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [clienteToEdit, setClienteToEdit] = useState<Cliente | null>(null);
  const [selectedCliente, setSelectedCliente] = useState<Cliente | null>(null);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => { pageState.set("clientes.search", search); }, [search, pageState]);

  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Uma única query — filtragem e stats feitos client-side para evitar chamadas duplas
  const { data: allClientes, isLoading } = useListClientes({});

  const clientes = useMemo(() => {
    if (!allClientes) return allClientes;
    if (!search.trim()) return allClientes;
    const q = search.toLowerCase();
    return allClientes.filter((c) =>
      [
        c.nome,
        c.fantasia,
        c.codigoExterno,
        c.cnpj,
        c.documento,
        c.cidade,
        c.bairro,
        c.telefone,
        c.email,
      ]
        .filter(Boolean)
        .some((v) => (v as string).toLowerCase().includes(q)),
    );
  }, [allClientes, search]);

  const countPremium = useMemo(
    () => allClientes?.filter((c) => (c as unknown as { categoria?: string }).categoria === "Premium").length ?? 0,
    [allClientes],
  );
  const countRegular = useMemo(
    () =>
      allClientes?.filter((c) => {
        const cat = (c as unknown as { categoria?: string }).categoria;
        return !cat || cat === "Regular";
      }).length ?? 0,
    [allClientes],
  );
  const countProspecto = useMemo(
    () => allClientes?.filter((c) => (c as unknown as { categoria?: string }).categoria === "Novo Prospecto").length ?? 0,
    [allClientes],
  );

  useEffect(() => {
    if (!allClientes) return;
    const storedId = pageState.get<number | null>("clientes.selectedId");
    if (storedId != null) {
      const found = allClientes.find((c) => c.id === storedId);
      if (found) setSelectedCliente(found);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allClientes]);

  const handleSelectCliente = useCallback((cliente: Cliente | null) => {
    setSelectedCliente(cliente);
    pageState.set("clientes.selectedId", cliente?.id ?? null);
  }, [pageState]);

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
  };

  const openCreateDialog = () => {
    setClienteToEdit(null);
    setIsDialogOpen(true);
  };

  const openEditDialog = (cliente: Cliente) => {
    setClienteToEdit(cliente);
    setIsDialogOpen(true);
  };

  const handleFormSuccess = (updated?: Partial<Cliente>) => {
    queryClient.invalidateQueries({ queryKey: getListClientesQueryKey() });
    if (updated && selectedCliente && clienteToEdit?.id === selectedCliente.id) {
      setSelectedCliente({ ...selectedCliente, ...updated });
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const token = sessionStorage.getItem("cobrawhats_token");
      const res = await fetch("/api/pedidook/sync", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        queryClient.invalidateQueries({ queryKey: getListClientesQueryKey() });
        toast({ title: "Sincronização concluída", description: "Clientes e faturas atualizados." });
      } else if (res.status === 401 || res.status === 403) {
        toast({ title: "Sem permissão", description: "Apenas administradores podem sincronizar.", variant: "destructive" });
      } else {
        const body = await res.json().catch(() => ({})) as { error?: string };
        toast({ title: "Erro na sincronização", description: body.error ?? "Verifique a configuração do PedidoOk.", variant: "destructive" });
      }
    } catch {
      toast({ title: "Erro na sincronização", variant: "destructive" });
    } finally {
      setSyncing(false);
    }
  };

  const handleExportExcel = async () => {
    if (!clientes || clientes.length === 0) {
      toast({ title: "Nenhum cliente para exportar" });
      return;
    }
    const rows = clientes.map((c) => ({
      "Código": c.codigoExterno ?? "",
      "Nome": c.nome,
      "Fantasia": c.fantasia ?? "",
      "CNPJ/CPF": formatarCnpjCpf(c.cnpj ?? c.documento),
      "Telefone": c.telefone,
      "E-mail": c.email ?? "",
      "CEP": c.cep ?? "",
      "Logradouro": c.logradouro ?? "",
      "Número": c.numero ?? "",
      "Bairro": c.bairro ?? "",
      "Cidade": c.cidade ?? "",
      "Estado": c.estado ?? "",
      "Categoria": (c as unknown as { categoria?: string }).categoria ?? "Regular",
      "Segmento": c.segmento ?? "",
      "Observação": c.observacao ?? "",
    }));
    const schema = Object.keys(rows[0]).map((k) => ({
      header: k,
      cell: (row: typeof rows[0]) => row[k as keyof typeof rows[0]] ?? "",
      width: Math.max(k.length + 2, 16),
    }));
    await writeXlsxFile(rows, { columns: schema }).toFile("clientes.xlsx");
    toast({ title: "Excel exportado", description: `${rows.length} clientes exportados.` });
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-500 overflow-y-auto flex-1 min-h-0 pb-6">

      {/* ── Header ── */}
      <div className="flex flex-col lg:flex-row gap-4 justify-between items-start lg:items-center">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Base de Clientes</h2>
          <p className="text-muted-foreground text-sm">Gerencie informações de todos os seus clientes</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={openCreateDialog} data-testid="button-novo-cliente">
            <Plus className="mr-2 h-4 w-4" /> Novo Cliente
          </Button>
          <Button variant="outline" onClick={handleSync} disabled={syncing}>
            <RefreshCw className={cn("mr-2 h-4 w-4", syncing && "animate-spin")} /> Sincronizar
          </Button>
          <Button variant="outline" onClick={handleExportExcel}>
            <Download className="mr-2 h-4 w-4" /> Exportar Excel
          </Button>
          <Button variant="outline" onClick={() => setIsImportDialogOpen(true)}>
            <Upload className="mr-2 h-4 w-4" /> Importar CSV
          </Button>
          <Button
            variant="outline"
            onClick={() => setIsImportDialogOpen(true)}
            className="text-orange-600 border-orange-200 hover:bg-orange-50 hover:text-orange-700"
          >
            <FileSpreadsheet className="mr-2 h-4 w-4" /> Importar Excel
          </Button>
        </div>
      </div>

      {/* ── Stats ── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-lg border bg-white p-5 flex justify-between items-center shadow-sm">
          <div>
            <p className="text-sm text-muted-foreground">Clientes Premium</p>
            <p className="text-4xl font-bold mt-1">{countPremium}</p>
          </div>
          <div className="h-12 w-12 rounded-full bg-yellow-50 flex items-center justify-center shrink-0">
            <Star className="h-6 w-6 text-yellow-400" />
          </div>
        </div>
        <div className="rounded-lg border bg-white p-5 flex justify-between items-center shadow-sm">
          <div>
            <p className="text-sm text-muted-foreground">Clientes Regular</p>
            <p className="text-4xl font-bold mt-1">{countRegular}</p>
          </div>
          <div className="h-12 w-12 rounded-full bg-blue-50 flex items-center justify-center shrink-0">
            <Users className="h-6 w-6 text-blue-400" />
          </div>
        </div>
        <div className="rounded-lg border bg-white p-5 flex justify-between items-center shadow-sm">
          <div>
            <p className="text-sm text-muted-foreground">Clientes Novo Prospecto</p>
            <p className="text-4xl font-bold mt-1">{countProspecto}</p>
          </div>
          <div className="h-12 w-12 rounded-full bg-green-50 flex items-center justify-center shrink-0">
            <Sparkles className="h-6 w-6 text-green-400" />
          </div>
        </div>
      </div>

      {/* ── Search ── */}
      <div className="rounded-lg border bg-white p-5 shadow-sm">
        <h3 className="font-semibold mb-3">Buscar Clientes</h3>
        <div className="relative">
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Buscar por código, nome, fantasia, CNPJ/CPF, cidade, bairro..."
            className="pl-10 h-11"
            value={search}
            onChange={handleSearch}
            data-testid="input-search-clientes"
          />
        </div>
      </div>

      {/* ── Cards ── */}
      <div className="space-y-3">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-lg border bg-white p-4 shadow-sm">
              <Skeleton className="h-5 w-48 mb-2" />
              <Skeleton className="h-4 w-32 mb-1" />
              <Skeleton className="h-4 w-64" />
            </div>
          ))
        ) : clientes && clientes.length > 0 ? (
          clientes.map((cliente, i) => (
            <ClienteCard
              key={cliente.id}
              cliente={cliente}
              index={i + 1}
              onView={() => handleSelectCliente(cliente)}
              onEdit={() => openEditDialog(cliente)}
            />
          ))
        ) : (
          <div className="rounded-lg border bg-white p-12 text-center shadow-sm">
            <AlertTriangle className="mx-auto h-8 w-8 mb-2 text-muted-foreground opacity-20" />
            <p className="text-muted-foreground">Nenhum cliente encontrado.</p>
          </div>
        )}
      </div>

      {/* Detail slide-out */}
      <Sheet open={!!selectedCliente} onOpenChange={(open) => !open && handleSelectCliente(null)}>
        <SheetContent className="w-full sm:max-w-md flex flex-col">
          <SheetHeader className="sr-only">
            <SheetTitle>{selectedCliente?.nome ?? "Detalhes do cliente"}</SheetTitle>
            <SheetDescription>Faturas e informações do cliente</SheetDescription>
          </SheetHeader>
          {selectedCliente && (
            <ClienteDetail
              cliente={selectedCliente}
              onEdit={() => openEditDialog(selectedCliente)}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Create / Edit Dialog */}
      <ClienteFormDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        clienteToEdit={clienteToEdit}
        onSuccess={handleFormSuccess}
      />

      {/* Import Dialog */}
      <ImportarClientesDialog
        open={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
      />
    </div>
  );
}
