import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListBackups,
  useCriarBackup,
  useAutoBackup,
  useDeletarBackup,
  getListBackupsQueryKey,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import {
  Download,
  Trash2,
  Plus,
  DatabaseBackup,
  CheckCircle2,
  Clock,
  User,
  FileText,
  HardDrive,
  RefreshCw,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const TIPO_CONFIG = {
  manual: { label: "Manual", color: "bg-blue-100 text-blue-700", icon: User },
  automatico: { label: "Automático", color: "bg-green-100 text-green-700", icon: CheckCircle2 },
  agendado: { label: "Agendado", color: "bg-purple-100 text-purple-700", icon: Clock },
};

export default function Backups() {
  const { data: backups, isLoading } = useListBackups();
  const criarBackup = useCriarBackup();
  const deletarBackup = useDeletarBackup();
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const handleCriar = () => {
    criarBackup.mutate(undefined, {
      onSuccess: (b) => {
        toast({
          title: "Backup criado",
          description: `${b.totalClientes} clientes e ${b.totalFaturas} faturas — ${formatBytes(b.tamanhoBytes)}`,
        });
        queryClient.invalidateQueries({ queryKey: getListBackupsQueryKey() });
      },
      onError: () => toast({ title: "Erro ao criar backup", variant: "destructive" }),
    });
  };

  const handleDownload = (id: number, criadoEm: string, tipo: string) => {
    const date = criadoEm.slice(0, 10);
    const url = `${import.meta.env.BASE_URL}api/backups/${id}/download`.replace(/\/+/g, "/").replace(":/", "://");
    const a = document.createElement("a");
    a.href = url;
    a.download = `cobrawhats-backup-${date}-${tipo}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDeletar = (id: number) => {
    setDeletingId(id);
    deletarBackup.mutate({ id }, {
      onSuccess: () => {
        toast({ title: "Backup excluído" });
        queryClient.invalidateQueries({ queryKey: getListBackupsQueryKey() });
        setDeletingId(null);
      },
      onError: () => {
        toast({ title: "Erro ao excluir backup", variant: "destructive" });
        setDeletingId(null);
      },
    });
  };

  const totalClientes = backups?.[0]?.totalClientes ?? 0;
  const totalFaturas = backups?.[0]?.totalFaturas ?? 0;
  const ultimoBackup = backups?.[0];

  return (
    <div className="space-y-6 animate-in fade-in duration-500 max-w-4xl mx-auto">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Backups</h2>
          <p className="text-muted-foreground">
            Histórico de backups automáticos e manuais dos seus dados.
          </p>
        </div>
        <Button onClick={handleCriar} disabled={criarBackup.isPending} className="gap-2">
          {criarBackup.isPending ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {criarBackup.isPending ? "Criando..." : "Novo Backup"}
        </Button>
      </div>

      {/* Summary cards */}
      {ultimoBackup && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card>
            <CardContent className="pt-6 flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-50">
                <DatabaseBackup className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{backups?.length ?? 0}</p>
                <p className="text-sm text-muted-foreground">Backups salvos</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6 flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-50">
                <User className="h-5 w-5 text-emerald-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{totalClientes}</p>
                <p className="text-sm text-muted-foreground">Clientes no último</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6 flex items-center gap-3">
              <div className="p-2 rounded-lg bg-amber-50">
                <FileText className="h-5 w-5 text-amber-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{totalFaturas}</p>
                <p className="text-sm text-muted-foreground">Faturas no último</p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Backup list */}
      <Card>
        <CardHeader>
          <CardTitle>Histórico de Backups</CardTitle>
          <CardDescription>
            O backup automático é criado na primeira vez que o app é acessado no dia. Configure o horário em Configurações.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[...Array(4)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : !backups || backups.length === 0 ? (
            <Alert>
              <DatabaseBackup className="h-4 w-4" />
              <AlertDescription>
                Nenhum backup encontrado. Clique em "Novo Backup" para criar o primeiro.
              </AlertDescription>
            </Alert>
          ) : (
            <div className="divide-y">
              {backups.map((backup) => {
                const cfg = TIPO_CONFIG[backup.tipo as keyof typeof TIPO_CONFIG] ?? TIPO_CONFIG.manual;
                const Icon = cfg.icon;
                return (
                  <div
                    key={backup.id}
                    className="flex items-center justify-between py-3 gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="p-2 rounded-lg bg-muted shrink-0">
                        <Icon className="h-4 w-4 text-muted-foreground" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-sm">
                            {formatDateTime(backup.criadoEm)}
                          </span>
                          <Badge variant="secondary" className={cfg.color}>
                            {cfg.label}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-3 mt-0.5 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <User className="h-3 w-3" />
                            {backup.totalClientes} clientes
                          </span>
                          <span className="flex items-center gap-1">
                            <FileText className="h-3 w-3" />
                            {backup.totalFaturas} faturas
                          </span>
                          <span className="flex items-center gap-1">
                            <HardDrive className="h-3 w-3" />
                            {formatBytes(backup.tamanhoBytes)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="gap-1.5 h-8"
                        onClick={() => handleDownload(backup.id, backup.criadoEm, backup.tipo)}
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline text-xs">Baixar</span>
                      </Button>

                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                            disabled={deletingId === backup.id}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Excluir backup?</AlertDialogTitle>
                            <AlertDialogDescription>
                              O backup de {formatDateTime(backup.criadoEm)} será excluído permanentemente.
                              Esta ação não pode ser desfeita.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleDeletar(backup.id)}
                              className="bg-destructive hover:bg-destructive/90"
                            >
                              Excluir
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
