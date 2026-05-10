import { useListEnvios } from "@workspace/api-client-react";
import { formatDateTime } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { MessageSquare, AlertTriangle, Info } from "lucide-react";
import { MensagemButtons } from "@/components/MensagemDialog";
import { cn } from "@/lib/utils";

export default function Envios() {
  const { data: envios, isLoading } = useListEnvios();

  const TIPO_MENSAGEM_LABELS: Record<string, string> = {
    preventiva: "Preventiva",
    dia_vencimento: "Dia do Venc.",
    atraso_curto: "Atraso Curto",
    negociacao: "Negociação",
    formal: "Formal",
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Histórico de Envios</h2>
        <p className="text-muted-foreground">Registro de todas as mensagens de WhatsApp enviadas pelo sistema.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-primary" />
            Mensagens Recentes
          </CardTitle>
          <CardDescription>
            Acompanhe o status de entrega das mensagens aos seus clientes.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data/Hora</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 8 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell><Skeleton className="h-4 w-[120px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[150px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-[80px]" /></TableCell>
                      <TableCell><Skeleton className="h-6 w-[80px] rounded-full" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-8 w-[140px] ml-auto" /></TableCell>
                    </TableRow>
                  ))
                ) : envios && envios.length > 0 ? (
                  envios.map((envio, i) => (
                    <TableRow key={envio.id} className="animate-in fade-in slide-in-from-bottom-2" style={{ animationDelay: `${i * 30}ms`, animationFillMode: "both" }}>
                      <TableCell className="text-muted-foreground font-mono text-xs">
                        {formatDateTime(envio.criadoEm)}
                      </TableCell>
                      <TableCell className="font-medium" data-testid={`text-envio-cliente-${envio.id}`}>
                        {envio.clienteNome}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {envio.telefone}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">
                          {TIPO_MENSAGEM_LABELS[envio.tipoMensagem] || envio.tipoMensagem}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {envio.status === 'erro' && <AlertTriangle className="h-3 w-3 text-destructive" />}
                          {envio.status === 'simulado' && <Info className="h-3 w-3 text-muted-foreground" />}
                          <Badge
                            className={cn(
                              envio.status === 'enviado' && "bg-green-500/10 text-green-700 hover:bg-green-500/20 dark:text-green-400",
                              envio.status === 'simulado' && "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300",
                              envio.status === 'erro' && "bg-destructive/10 text-destructive hover:bg-destructive/20"
                            )}
                            variant="secondary"
                            data-testid={`status-envio-${envio.id}`}
                          >
                            {envio.status.toUpperCase()}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end items-center gap-1">
                          <MensagemButtons
                            mensagem={envio.mensagem ?? ""}
                            destinatario={envio.clienteNome}
                            telefone={envio.telefone}
                            tipo={envio.tipoMensagem}
                            titulo="Mensagem Enviada"
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={6} className="h-32 text-center">
                      <div className="flex flex-col items-center justify-center text-muted-foreground">
                        <MessageSquare className="h-8 w-8 mb-2 opacity-20" />
                        <p>Nenhum envio registrado ainda.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
