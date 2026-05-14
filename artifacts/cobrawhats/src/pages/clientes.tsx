import { useState, useMemo, useEffect, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useListClientes, 
  useCreateCliente, 
  useUpdateCliente, 
  useDeleteCliente,
  useListFaturas,
  useListHistoricoMensagens,
  getListClientesQueryKey,
  Cliente,
} from "@workspace/api-client-react";
import { formatCurrency, formatDate } from "@/lib/format";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Search, Plus, Edit2, Trash2, Phone, AlertTriangle, MapPin, CreditCard, ChevronRight, FileText, Loader2, LocateFixed, Hash, Building2, User, MessageCircle, Clock } from "lucide-react";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from "@/components/ui/form";
import { Separator } from "@/components/ui/separator";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { cn } from "@/lib/utils";
import { usePageState } from "@/contexts/page-state";

const clienteSchema = z.object({
  codigoExterno: z.string().optional().or(z.literal("")),
  nome: z.string().min(2, "Nome é obrigatório"),
  telefone: z.string().min(10, "Telefone inválido"),
  cnpj: z.string().optional().or(z.literal("")),
  cep: z.string().optional().or(z.literal("")),
  logradouro: z.string().optional().or(z.literal("")),
  numero: z.string().optional().or(z.literal("")),
  complemento: z.string().optional().or(z.literal("")),
  bairro: z.string().optional().or(z.literal("")),
  cidade: z.string().optional().or(z.literal("")),
  estado: z.string().optional().or(z.literal("")),
  pontoReferencia: z.string().optional().or(z.literal("")),
  latitude: z.string().optional().or(z.literal("")),
  longitude: z.string().optional().or(z.literal("")),
  consentimento: z.boolean().default(true),
});

type ClienteFormValues = z.infer<typeof clienteSchema>;

const defaultValues: ClienteFormValues = {
  codigoExterno: "",
  nome: "",
  telefone: "",
  cnpj: "",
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

function ClienteDetail({ cliente, onEdit }: { cliente: Cliente; onEdit: () => void }) {
  const { data: faturas, isLoading } = useListFaturas({ clienteId: cliente.id });
  const { data: historico, isLoading: historicoLoading } = useListHistoricoMensagens(cliente.id);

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

  return (
    <div className="flex flex-col h-full">
      <div className="pb-4 border-b space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold leading-tight">{cliente.nome}</h3>
            {cliente.codigoExterno && (
              <p className="text-xs text-muted-foreground mt-0.5">Código: {cliente.codigoExterno}</p>
            )}
            {totals.atrasadas > 0 && (
              <Badge variant="destructive" className="mt-1 text-xs">
                {totals.atrasadas} fatura{totals.atrasadas > 1 ? "s" : ""} atrasada{totals.atrasadas > 1 ? "s" : ""}
              </Badge>
            )}
          </div>
          <Button variant="outline" size="sm" onClick={onEdit}>
            <Edit2 className="h-3.5 w-3.5 mr-1.5" /> Editar
          </Button>
        </div>
        <div className="grid grid-cols-1 gap-1.5 text-sm text-muted-foreground">
          <div className="flex items-center gap-2">
            <Phone className="h-3.5 w-3.5 shrink-0" />
            <span>{cliente.telefone}</span>
          </div>
          {cliente.cnpj && (
            <div className="flex items-center gap-2">
              <CreditCard className="h-3.5 w-3.5 shrink-0" />
              <span>{cliente.cnpj}</span>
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
              {faturas.map((f) => {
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

  const form = useForm<ClienteFormValues>({
    resolver: zodResolver(clienteSchema),
    defaultValues,
  });

  const isEditing = !!clienteToEdit;

  useEffect(() => {
    if (open) {
      if (clienteToEdit) {
        form.reset({
          codigoExterno: clienteToEdit.codigoExterno ?? "",
          nome: clienteToEdit.nome,
          telefone: clienteToEdit.telefone,
          cnpj: clienteToEdit.cnpj ?? "",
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
    const clean = Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, v === "" ? undefined : v])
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
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-1 pb-2" id="cliente-form">

              <SectionTitle>Identificação</SectionTitle>
              <div className="grid grid-cols-2 gap-3">
                <FormField
                  control={form.control}
                  name="codigoExterno"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Código</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Hash className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                          <Input className="pl-7 h-8 text-sm" placeholder="Código externo" {...field} />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="cnpj"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">CPF / CNPJ</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <CreditCard className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                          <Input className="pl-7 h-8 text-sm" placeholder="Apenas números" {...field} data-testid="input-cliente-cnpj" />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="nome"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">Nome <span className="text-destructive">*</span></FormLabel>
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
              <FormField
                control={form.control}
                name="telefone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">Telefone (WhatsApp) <span className="text-destructive">*</span></FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Phone className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                        <Input className="pl-7 h-8 text-sm" placeholder="Ex: 11999999999" {...field} data-testid="input-cliente-telefone" />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <SectionTitle>Endereço</SectionTitle>
              <div className="grid grid-cols-3 gap-3">
                <FormField
                  control={form.control}
                  name="cep"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">CEP</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="00000-000" {...field} />
                      </FormControl>
                      <FormMessage />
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
                      <FormMessage />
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
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="bairro"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">Bairro</FormLabel>
                    <FormControl>
                      <Input className="h-8 text-sm" placeholder="Bairro" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <FormField
                    control={form.control}
                    name="logradouro"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Logradouro</FormLabel>
                        <FormControl>
                          <Input className="h-8 text-sm" placeholder="Rua / Av. / Travessa..." {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name="numero"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Número</FormLabel>
                      <FormControl>
                        <Input className="h-8 text-sm" placeholder="Nº" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="complemento"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">Complemento</FormLabel>
                    <FormControl>
                      <Input className="h-8 text-sm" placeholder="Apto, Bloco, Sala..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="pontoReferencia"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">Ponto de Referência</FormLabel>
                    <FormControl>
                      <Input className="h-8 text-sm" placeholder="Próximo à..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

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
                      <FormMessage />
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
                      <FormMessage />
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
                {geocoding ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LocateFixed className="h-3.5 w-3.5" />
                )}
                {geocoding ? "Buscando localização..." : "Buscar Coordenadas pelo Endereço"}
              </Button>

              <SectionTitle>Configurações</SectionTitle>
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

export default function Clientes() {
  const pageState = usePageState();
  const [search, setSearch] = useState(pageState.get<string>("clientes.search") ?? "");
  const [debouncedSearch, setDebouncedSearch] = useState(pageState.get<string>("clientes.search") ?? "");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [clienteToEdit, setClienteToEdit] = useState<Cliente | null>(null);
  const [clienteToDelete, setClienteToDelete] = useState<Cliente | null>(null);
  const [selectedCliente, setSelectedCliente] = useState<Cliente | null>(null);

  // Persiste busca
  useEffect(() => { pageState.set("clientes.search", search); }, [search, pageState]);

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const deleteCliente = useDeleteCliente();

  const { data: clientes, isLoading } = useListClientes({
    search: debouncedSearch || undefined,
  });
  const { getRowProps: getRowPropsCliente, handleKeyDown: handleTableKeyDown } = useTableKeyboard(clientes?.length ?? 0);

  // Restaura cliente selecionado ao voltar para esta tela
  useEffect(() => {
    if (!clientes) return;
    const storedId = pageState.get<number | null>("clientes.selectedId");
    if (storedId != null) {
      const found = clientes.find((c) => c.id === storedId);
      if (found) setSelectedCliente(found);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientes]);

  const handleSelectCliente = useCallback((cliente: Cliente | null) => {
    setSelectedCliente(cliente);
    pageState.set("clientes.selectedId", cliente?.id ?? null);
  }, [pageState]);

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
    setTimeout(() => setDebouncedSearch(e.target.value), 500);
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

  const handleDelete = () => {
    if (!clienteToDelete) return;
    deleteCliente.mutate(
      { id: clienteToDelete.id },
      {
        onSuccess: () => {
          toast({ title: "Cliente removido." });
          queryClient.invalidateQueries({ queryKey: getListClientesQueryKey() });
          if (selectedCliente?.id === clienteToDelete.id) handleSelectCliente(null);
          setClienteToDelete(null);
        },
        onError: () => toast({ title: "Erro", description: "Não foi possível remover.", variant: "destructive" }),
      }
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500 overflow-y-auto flex-1 min-h-0">
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Clientes</h2>
          <p className="text-muted-foreground">Gerencie sua base de clientes e contatos.</p>
        </div>
        <Button onClick={openCreateDialog} data-testid="button-novo-cliente">
          <Plus className="mr-2 h-4 w-4" /> Novo Cliente
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Buscar clientes..."
              className="pl-8"
              value={search}
              onChange={handleSearch}
              data-testid="input-search-clientes"
            />
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border outline-none" tabIndex={0} onKeyDown={handleTableKeyDown}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20">Código</TableHead>
                  <TableHead>Nome</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead>CNPJ/CPF</TableHead>
                  <TableHead>Cidade / UF</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell><Skeleton className="h-4 w-[50px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[150px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[120px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-8 w-[80px] ml-auto" /></TableCell>
                    </TableRow>
                  ))
                ) : clientes && clientes.length > 0 ? (
                  clientes.map((cliente, i) => (
                    <TableRow
                      key={cliente.id}
                      {...getRowPropsCliente(i)}
                      className={cn(
                        "animate-in fade-in slide-in-from-bottom-2 cursor-pointer",
                        selectedCliente?.id === cliente.id && "bg-muted/50"
                      )}
                      style={{ animationDelay: `${i * 50}ms`, animationFillMode: "both" }}
                      onClick={() => handleSelectCliente(cliente)}
                      onDoubleClick={() => openEditDialog(cliente)}
                      data-testid={`row-cliente-${cliente.id}`}
                    >
                      <TableCell className="text-muted-foreground text-xs font-mono">
                        {cliente.codigoExterno || "—"}
                      </TableCell>
                      <TableCell className="font-medium" data-testid={`text-cliente-nome-${cliente.id}`}>
                        <div className="flex items-center gap-1.5">
                          {cliente.nome}
                          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Phone className="h-3 w-3 text-muted-foreground" />
                          <span>{cliente.telefone}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{cliente.cnpj || "—"}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {[cliente.cidade, cliente.estado].filter(Boolean).join(" / ") || "—"}
                      </TableCell>
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end items-center gap-1 flex-wrap">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEditDialog(cliente)}
                            data-testid={`button-edit-cliente-${cliente.id}`}
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => setClienteToDelete(cliente)}
                            data-testid={`button-delete-cliente-${cliente.id}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center">
                      <div className="flex flex-col items-center justify-center text-muted-foreground">
                        <AlertTriangle className="h-8 w-8 mb-2 opacity-20" />
                        <p>Nenhum cliente encontrado.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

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

      {/* Delete confirmation */}
      <AlertDialog open={!!clienteToDelete} onOpenChange={(open) => !open && setClienteToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir cliente?</AlertDialogTitle>
            <AlertDialogDescription>
              Você está prestes a excluir o cliente <strong>{clienteToDelete?.nome}</strong>. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancelar-delete">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirmar-delete"
            >
              {deleteCliente.isPending ? "Excluindo..." : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
