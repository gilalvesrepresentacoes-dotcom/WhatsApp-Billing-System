import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useListFaturas, 
  getListFaturasQueryKey,
  usePagarFatura,
  useEnviarMensagemFatura,
  useProcessarCobrancas,
  ListFaturasStatus,
  Fatura
} from "@workspace/api-client-react";
import { formatCurrency, formatDate } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Search, MessageSquare, Check, AlertTriangle, Send } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { MensagemButtons } from "@/components/MensagemDialog";
import { gerarMensagemParaFatura } from "@/lib/mensagens";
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
import { cn } from "@/lib/utils";

export default function Faturas() {
  const [status, setStatus] = useState<ListFaturasStatus>(ListFaturasStatus.todos);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [processDialogOpen, setProcessDialogOpen] = useState(false);
  
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: faturas, isLoading } = useListFaturas({
    status: status === ListFaturasStatus.todos ? undefined : status,
    search: debouncedSearch || undefined,
  });

  const pagarFatura = usePagarFatura();
  const enviarMensagem = useEnviarMensagemFatura();
  const processarCobrancas = useProcessarCobrancas();

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
    // Simple debounce simulation
    setTimeout(() => setDebouncedSearch(e.target.value), 500);
  };

  const handlePagar = (id: number) => {
    pagarFatura.mutate({ id }, {
      onSuccess: () => {
        toast({ title: "Fatura marcada como paga", description: "O status foi atualizado com sucesso." });
        queryClient.invalidateQueries({ queryKey: getListFaturasQueryKey() });
      },
      onError: () => {
        toast({ title: "Erro", description: "Não foi possível atualizar a fatura.", variant: "destructive" });
      }
    });
  };

  const handleEnviarWhatsApp = (id: number) => {
    enviarMensagem.mutate({ faturaId: id }, {
      onSuccess: () => {
        toast({ title: "Mensagem enviada", description: "A mensagem do WhatsApp foi encaminhada com sucesso." });
      },
      onError: () => {
        toast({ title: "Erro", description: "Falha ao enviar mensagem.", variant: "destructive" });
      }
    });
  };

  const handleProcessar = () => {
    processarCobrancas.mutate(undefined, {
      onSuccess: (data) => {
        toast({ 
          title: "Cobranças processadas", 
          description: `Foram processadas ${data.total} faturas. ${data.enviados} mensagens enviadas.` 
        });
        setProcessDialogOpen(false);
      },
      onError: () => {
        toast({ title: "Erro", description: "Falha ao processar cobranças em lote.", variant: "destructive" });
        setProcessDialogOpen(false);
      }
    });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Faturas</h2>
          <p className="text-muted-foreground">Gerencie cobranças e pagamentos.</p>
        </div>
        <div className="flex gap-2">
          <Button 
            onClick={() => setProcessDialogOpen(true)}
            data-testid="button-processar-cobrancas"
          >
            <Send className="mr-2 h-4 w-4" /> Processar Cobranças
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row justify-between gap-4">
            <Tabs value={status} onValueChange={(v) => setStatus(v as ListFaturasStatus)} className="w-full sm:w-auto">
              <TabsList>
                <TabsTrigger value={ListFaturasStatus.todos} data-testid="tab-todos">Todas</TabsTrigger>
                <TabsTrigger value={ListFaturasStatus.pendente} data-testid="tab-pendentes">Pendentes</TabsTrigger>
                <TabsTrigger value={ListFaturasStatus.atrasado} data-testid="tab-atrasadas">Atrasadas</TabsTrigger>
                <TabsTrigger value={ListFaturasStatus.pago} data-testid="tab-pagas">Pagas</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                placeholder="Buscar faturas..."
                className="pl-8"
                value={search}
                onChange={handleSearch}
                data-testid="input-search-faturas"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Vencimento</TableHead>
                  <TableHead>Valor</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell><Skeleton className="h-4 w-[150px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[80px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[60px]" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-8 w-[120px] ml-auto" /></TableCell>
                    </TableRow>
                  ))
                ) : faturas && faturas.length > 0 ? (
                  faturas.map((fatura, i) => (
                    <TableRow key={fatura.id} className="animate-in fade-in slide-in-from-bottom-2" style={{ animationDelay: `${i * 50}ms`, animationFillMode: "both" }}>
                      <TableCell className="font-medium">
                        <div className="flex flex-col">
                          <span data-testid={`text-fatura-cliente-${fatura.id}`}>{fatura.clienteNome}</span>
                          <span className="text-xs text-muted-foreground">{fatura.clienteTelefone}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span>{formatDate(fatura.vencimento)}</span>
                          {fatura.status === 'atrasado' && fatura.diasAtraso > 0 && (
                            <span className="text-xs text-destructive">{fatura.diasAtraso} dias de atraso</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="font-semibold">{formatCurrency(fatura.valor)}</TableCell>
                      <TableCell>
                        <Badge
                          variant={fatura.status === 'pago' ? 'default' : 'secondary'}
                          className={cn(
                            fatura.status === 'pendente' && "bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-900/30 dark:text-amber-500",
                            fatura.status === 'atrasado' && "bg-destructive/10 text-destructive hover:bg-destructive/20"
                          )}
                          data-testid={`status-fatura-${fatura.id}`}
                        >
                          {fatura.status.toUpperCase()}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end items-center gap-1 flex-wrap">
                          <MensagemButtons
                            mensagem={gerarMensagemParaFatura(fatura).mensagem}
                            destinatario={fatura.clienteNome}
                            telefone={fatura.clienteTelefone}
                            tipo={gerarMensagemParaFatura(fatura).tipo}
                            titulo="Pré-visualização da Mensagem"
                            disabled={fatura.status === 'pago'}
                          />
                          {fatura.status !== 'pago' && (
                            <Button 
                              variant="outline" 
                              size="sm" 
                              onClick={() => handlePagar(fatura.id)}
                              disabled={pagarFatura.isPending}
                              data-testid={`button-pagar-${fatura.id}`}
                              title="Marcar como Pago"
                            >
                              <Check className="h-4 w-4 text-green-600" />
                            </Button>
                          )}
                          <Button 
                            variant="secondary" 
                            size="sm"
                            onClick={() => handleEnviarWhatsApp(fatura.id)}
                            disabled={enviarMensagem.isPending}
                            data-testid={`button-zap-${fatura.id}`}
                            title="Enviar WhatsApp"
                          >
                            <MessageSquare className="h-4 w-4" />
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
                        <p>Nenhuma fatura encontrada.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={processDialogOpen} onOpenChange={setProcessDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Processar cobranças pendentes?</AlertDialogTitle>
            <AlertDialogDescription>
              Isso enviará mensagens de WhatsApp para todas as faturas pendentes e atrasadas de acordo com as regras configuradas. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancelar-processar">Cancelar</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleProcessar}
              disabled={processarCobrancas.isPending}
              data-testid="button-confirmar-processar"
            >
              {processarCobrancas.isPending ? "Processando..." : "Sim, processar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
