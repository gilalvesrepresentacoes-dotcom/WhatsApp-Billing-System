import { useState, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useListClientes, 
  useCreateCliente, 
  useUpdateCliente, 
  useDeleteCliente,
  useListFaturas,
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
import { Search, Plus, Edit2, Trash2, Phone, AlertTriangle, MapPin, CreditCard, ChevronRight, FileText } from "lucide-react";
import { MensagemButtons } from "@/components/MensagemDialog";
import { gerarMensagemParaCliente } from "@/lib/mensagens";
import { useToast } from "@/hooks/use-toast";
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
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { cn } from "@/lib/utils";

const clienteSchema = z.object({
  nome: z.string().min(2, "Nome é obrigatório"),
  telefone: z.string().min(10, "Telefone inválido"),
  cnpj: z.string().optional().or(z.literal("")),
  cidade: z.string().optional().or(z.literal("")),
  consentimento: z.boolean().default(true),
});

type ClienteFormValues = z.infer<typeof clienteSchema>;

const STATUS_LABEL: Record<string, string> = { pendente: "Pendente", atrasado: "Atrasado", pago: "Pago" };
const STATUS_VARIANT: Record<string, "default" | "destructive" | "secondary" | "outline"> = {
  pago: "default",
  atrasado: "destructive",
  pendente: "secondary",
};

function ClienteDetail({ cliente, onEdit }: { cliente: Cliente; onEdit: () => void }) {
  const { data: faturas, isLoading } = useListFaturas({ clienteId: cliente.id });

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

  return (
    <div className="flex flex-col h-full">
      {/* Client header */}
      <div className="pb-4 border-b space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold leading-tight">{cliente.nome}</h3>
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
          {cliente.cidade && (
            <div className="flex items-center gap-2">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span>{cliente.cidade}</span>
            </div>
          )}
        </div>
      </div>

      {/* Totals strip */}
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

      {/* Invoice list */}
      <div className="flex-1 overflow-auto pt-4">
        <p className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-1.5">
          <FileText className="h-3.5 w-3.5" /> Faturas
        </p>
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
      </div>
    </div>
  );
}

export default function Clientes() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [clienteToEdit, setClienteToEdit] = useState<Cliente | null>(null);
  const [clienteToDelete, setClienteToDelete] = useState<Cliente | null>(null);
  const [selectedCliente, setSelectedCliente] = useState<Cliente | null>(null);

  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: clientes, isLoading } = useListClientes({
    search: debouncedSearch || undefined,
  });

  const createCliente = useCreateCliente();
  const updateCliente = useUpdateCliente();
  const deleteCliente = useDeleteCliente();

  const form = useForm<ClienteFormValues>({
    resolver: zodResolver(clienteSchema),
    defaultValues: { nome: "", telefone: "", cnpj: "", cidade: "", consentimento: true },
  });

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
    setTimeout(() => setDebouncedSearch(e.target.value), 500);
  };

  const openCreateDialog = () => {
    setClienteToEdit(null);
    form.reset({ nome: "", telefone: "", cnpj: "", cidade: "", consentimento: true });
    setIsDialogOpen(true);
  };

  const openEditDialog = (cliente: Cliente) => {
    setClienteToEdit(cliente);
    form.reset({
      nome: cliente.nome,
      telefone: cliente.telefone,
      cnpj: cliente.cnpj || "",
      cidade: cliente.cidade || "",
      consentimento: cliente.consentimento ?? true,
    });
    setIsDialogOpen(true);
  };

  const onSubmit = (values: ClienteFormValues) => {
    if (clienteToEdit) {
      updateCliente.mutate(
        { id: clienteToEdit.id, data: values },
        {
          onSuccess: () => {
            toast({ title: "Sucesso", description: "Cliente atualizado." });
            queryClient.invalidateQueries({ queryKey: getListClientesQueryKey() });
            setIsDialogOpen(false);
            if (selectedCliente?.id === clienteToEdit.id) {
              setSelectedCliente({ ...selectedCliente, ...values });
            }
          },
          onError: () => toast({ title: "Erro", description: "Não foi possível atualizar.", variant: "destructive" }),
        }
      );
    } else {
      createCliente.mutate(
        { data: values },
        {
          onSuccess: () => {
            toast({ title: "Sucesso", description: "Cliente cadastrado." });
            queryClient.invalidateQueries({ queryKey: getListClientesQueryKey() });
            setIsDialogOpen(false);
          },
          onError: () => toast({ title: "Erro", description: "Não foi possível cadastrar.", variant: "destructive" }),
        }
      );
    }
  };

  const handleDelete = () => {
    if (!clienteToDelete) return;
    deleteCliente.mutate(
      { id: clienteToDelete.id },
      {
        onSuccess: () => {
          toast({ title: "Sucesso", description: "Cliente removido." });
          queryClient.invalidateQueries({ queryKey: getListClientesQueryKey() });
          if (selectedCliente?.id === clienteToDelete.id) setSelectedCliente(null);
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
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead>CNPJ/CPF</TableHead>
                  <TableHead>Cidade</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i}>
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
                      className={cn(
                        "animate-in fade-in slide-in-from-bottom-2 cursor-pointer",
                        selectedCliente?.id === cliente.id && "bg-muted/50"
                      )}
                      style={{ animationDelay: `${i * 50}ms`, animationFillMode: "both" }}
                      onClick={() => setSelectedCliente(cliente)}
                      data-testid={`row-cliente-${cliente.id}`}
                    >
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
                      <TableCell className="text-muted-foreground">{cliente.cnpj || "-"}</TableCell>
                      <TableCell className="text-muted-foreground">{cliente.cidade || "-"}</TableCell>
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end items-center gap-1 flex-wrap">
                          <MensagemButtons
                            mensagem={gerarMensagemParaCliente(cliente.nome, cliente.telefone)}
                            destinatario={cliente.nome}
                            telefone={cliente.telefone}
                            titulo="Mensagem de Lembrete"
                          />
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
                    <TableCell colSpan={5} className="h-24 text-center">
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
      <Sheet open={!!selectedCliente} onOpenChange={(open) => !open && setSelectedCliente(null)}>
        <SheetContent className="w-full sm:max-w-md flex flex-col">
          <SheetHeader className="sr-only">
            <SheetTitle>{selectedCliente?.nome ?? "Detalhes do cliente"}</SheetTitle>
            <SheetDescription>Faturas e informações do cliente</SheetDescription>
          </SheetHeader>
          {selectedCliente && (
            <ClienteDetail
              cliente={selectedCliente}
              onEdit={() => {
                openEditDialog(selectedCliente);
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Create / Edit Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{clienteToEdit ? "Editar Cliente" : "Novo Cliente"}</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="nome"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nome</FormLabel>
                    <FormControl>
                      <Input placeholder="Nome do cliente" {...field} data-testid="input-cliente-nome" />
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
                    <FormLabel>Telefone (WhatsApp)</FormLabel>
                    <FormControl>
                      <Input placeholder="Ex: 11999999999" {...field} data-testid="input-cliente-telefone" />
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
                    <FormLabel>CNPJ/CPF (Opcional)</FormLabel>
                    <FormControl>
                      <Input placeholder="Apenas números" {...field} data-testid="input-cliente-cnpj" />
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
                    <FormLabel>Cidade (Opcional)</FormLabel>
                    <FormControl>
                      <Input placeholder="Cidade" {...field} data-testid="input-cliente-cidade" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <DialogFooter>
                <Button
                  type="submit"
                  disabled={createCliente.isPending || updateCliente.isPending}
                  data-testid="button-salvar-cliente"
                >
                  {createCliente.isPending || updateCliente.isPending ? "Salvando..." : "Salvar"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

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
