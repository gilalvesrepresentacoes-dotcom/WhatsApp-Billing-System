import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useListClientes, 
  useCreateCliente, 
  useUpdateCliente, 
  useDeleteCliente,
  getListClientesQueryKey,
  Cliente,
  ClienteInput
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Search, Plus, Edit2, Trash2, Phone, AlertTriangle } from "lucide-react";
import { MensagemButtons } from "@/components/MensagemDialog";
import { gerarMensagemParaCliente } from "@/lib/mensagens";
import { useToast } from "@/hooks/use-toast";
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

const clienteSchema = z.object({
  nome: z.string().min(2, "Nome é obrigatório"),
  telefone: z.string().min(10, "Telefone inválido"),
  cnpj: z.string().optional().or(z.literal("")),
  cidade: z.string().optional().or(z.literal("")),
  consentimento: z.boolean().default(true),
});

type ClienteFormValues = z.infer<typeof clienteSchema>;

export default function Clientes() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [clienteToEdit, setClienteToEdit] = useState<Cliente | null>(null);
  const [clienteToDelete, setClienteToDelete] = useState<Cliente | null>(null);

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
    defaultValues: {
      nome: "",
      telefone: "",
      cnpj: "",
      cidade: "",
      consentimento: true,
    },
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
          setClienteToDelete(null);
        },
        onError: () => toast({ title: "Erro", description: "Não foi possível remover.", variant: "destructive" }),
      }
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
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
                    <TableRow key={cliente.id} className="animate-in fade-in slide-in-from-bottom-2" style={{ animationDelay: `${i * 50}ms`, animationFillMode: "both" }}>
                      <TableCell className="font-medium" data-testid={`text-cliente-nome-${cliente.id}`}>
                        {cliente.nome}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Phone className="h-3 w-3 text-muted-foreground" />
                          <span>{cliente.telefone}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{cliente.cnpj || "-"}</TableCell>
                      <TableCell className="text-muted-foreground">{cliente.cidade || "-"}</TableCell>
                      <TableCell className="text-right">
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
