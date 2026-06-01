import { useState, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListBackups,
  useCriarBackup,
  useRestaurarBackup,
  getListBackupsQueryKey,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { getAuthToken } from "@/components/auth-guard";
import {
  Shield,
  Download,
  Upload,
  Settings,
  Bell,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Zap,
  FolderDown,
  RefreshCw,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

type Frequencia = "diario" | "semanal" | "mensal";

interface BackupConfig {
  ativo: boolean;
  frequencia: Frequencia;
  horario: string; // "HH:MM" – horário preferido do dia para o backup
  automatico: boolean;
  downloadAutomatico: boolean;
  ultimoBackup: string | null;
  lembrarDepois: string | null;
}

const CONFIG_KEY = "cobrawhats:backupConfig";
const DEFAULT_CONFIG: BackupConfig = {
  ativo: true,
  frequencia: "semanal",
  horario: "08:00",
  automatico: false,
  downloadAutomatico: false,
  ultimoBackup: null,
  lembrarDepois: null,
};

const FREQUENCIA_LABELS: Record<Frequencia, string> = {
  diario: "Diário",
  semanal: "Semanal (Recomendado)",
  mensal: "Mensal",
};

const FREQUENCIA_DIAS: Record<Frequencia, number> = {
  diario: 1,
  semanal: 7,
  mensal: 30,
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function loadConfig(): BackupConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {}
  return { ...DEFAULT_CONFIG };
}

function saveConfig(cfg: BackupConfig) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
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

/** Calcula a data/hora do próximo backup com base no último e no horário configurado. */
function calcProximoBackup(cfg: BackupConfig): Date {
  const diasMs = FREQUENCIA_DIAS[cfg.frequencia] * 24 * 60 * 60 * 1000;
  const [hh, mm] = (cfg.horario ?? "08:00").split(":").map(Number);
  if (!cfg.ultimoBackup) {
    // Primeiro backup: hoje no horário configurado (ou amanhã se já passou hoje)
    const hoje = new Date();
    hoje.setHours(hh, mm, 0, 0);
    if (Date.now() >= hoje.getTime()) hoje.setDate(hoje.getDate() + 1);
    return hoje;
  }
  const base = new Date(new Date(cfg.ultimoBackup).getTime() + diasMs);
  base.setHours(hh, mm, 0, 0);
  return base;
}

function isBackupDue(cfg: BackupConfig): boolean {
  if (!cfg.ativo && !cfg.automatico) return false;
  if (!cfg.ultimoBackup) return true;
  return Date.now() >= calcProximoBackup(cfg).getTime();
}

function isSnoozed(cfg: BackupConfig): boolean {
  if (!cfg.lembrarDepois) return false;
  return Date.now() < new Date(cfg.lembrarDepois).getTime();
}

function proximoBackup(cfg: BackupConfig): string {
  if (!cfg.ultimoBackup) return "Após o primeiro backup";
  return formatDateTime(calcProximoBackup(cfg).toISOString());
}

async function triggerDownload(id: number, criadoEm: string, tipo: string) {
  const date = criadoEm.slice(0, 10);
  const filename = `cobrawhats-backup-${date}-${tipo}.json`;
  const url = `${import.meta.env.BASE_URL}api/backups/${id}/download`
    .replace(/\/+/g, "/")
    .replace(":/", "://");
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${getAuthToken()}` },
  });
  if (!res.ok) throw new Error(`Erro ao baixar backup: ${res.status}`);
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(objectUrl);
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function Backups() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: backups } = useListBackups();
  const criarBackup = useCriarBackup();
  const restaurarBackup = useRestaurarBackup();

  const [config, setConfig] = useState<BackupConfig>(loadConfig);
  const [configAberta, setConfigAberta] = useState(false);
  const [configDraft, setConfigDraft] = useState<BackupConfig>(loadConfig);
  const [arquivoRestauro, setArquivoRestauro] = useState<File | null>(null);
  const [restaurando, setRestaurando] = useState(false);
  const [notifPermissao, setNotifPermissao] = useState<NotificationPermission>(
    typeof Notification !== "undefined" ? Notification.permission : "default"
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoRodou = useRef(false);

  const ultimoBackupGlobal = backups?.[0];
  const deveMostrarAlerta =
    config.ativo && isBackupDue(config) && !isSnoozed(config) && !config.automatico;

  // Auto backup on mount if enabled and due
  useEffect(() => {
    if (autoRodou.current) return;
    if (config.automatico && isBackupDue(config) && !isSnoozed(config)) {
      autoRodou.current = true;
      handleCriarBackup(true);
    }
  }, []);

  function handleCriarBackup(silencioso = false) {
    criarBackup.mutate(undefined, {
      onSuccess: (b) => {
        const novaConfig = { ...config, ultimoBackup: b.criadoEm, lembrarDepois: null };
        setConfig(novaConfig);
        saveConfig(novaConfig);
        queryClient.invalidateQueries({ queryKey: getListBackupsQueryKey() });
        if (!silencioso) {
          toast({
            title: "Backup criado com sucesso",
            description: `${b.totalClientes} clientes, ${b.totalFaturas} faturas e ${b.totalHistorico} mensagens salvas.`,
          });
        }
        if (config.downloadAutomatico || !silencioso) {
          triggerDownload(b.id, b.criadoEm, b.tipo);
        }
      },
      onError: () =>
        toast({ title: "Erro ao criar backup", variant: "destructive" }),
    });
  }

  function handleLembrarDepois() {
    const amanha = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const novaConfig = { ...config, lembrarDepois: amanha };
    setConfig(novaConfig);
    saveConfig(novaConfig);
  }

  async function handleRestaurar() {
    if (!arquivoRestauro) return;
    setRestaurando(true);
    try {
      const text = await arquivoRestauro.text();
      const json = JSON.parse(text) as { clientes?: unknown[]; faturas?: unknown[] };
      if (!Array.isArray(json.clientes) || !Array.isArray(json.faturas)) {
        toast({ title: "Arquivo inválido", description: "O arquivo não contém um backup válido.", variant: "destructive" });
        return;
      }
      restaurarBackup.mutate(
        { data: json as Parameters<typeof restaurarBackup.mutate>[0]["data"] },
        {
          onSuccess: (r) => {
            toast({
              title: "Backup restaurado com sucesso",
              description: `${r.clientesRestaurados} clientes, ${r.faturasRestauradas} faturas e ${r.historicoRestaurado} mensagens restauradas.`,
            });
            setArquivoRestauro(null);
            if (fileInputRef.current) fileInputRef.current.value = "";
            queryClient.invalidateQueries();
          },
          onError: () =>
            toast({ title: "Erro ao restaurar backup", variant: "destructive" }),
        }
      );
    } catch {
      toast({ title: "Erro ao ler arquivo", description: "Verifique se o arquivo é um JSON válido.", variant: "destructive" });
    } finally {
      setRestaurando(false);
    }
  }

  async function handleAtivarNotificacoes() {
    if (typeof Notification === "undefined") return;
    const perm = await Notification.requestPermission();
    setNotifPermissao(perm);
    if (perm === "granted") {
      toast({ title: "Notificações ativadas" });
    }
  }

  function handleSalvarConfig() {
    setConfig(configDraft);
    saveConfig(configDraft);
    setConfigAberta(false);
    toast({ title: "Configurações salvas" });
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500 max-w-4xl mx-auto">

      {/* ── Header ── */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-blue-50 text-blue-600 mt-0.5">
            <Shield className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Cópia de Segurança</h2>
            <p className="text-muted-foreground text-sm">
              Proteja seus dados com backups automáticos e restaurações seguras
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          className="gap-2 shrink-0"
          onClick={() => { setConfigDraft({ ...config }); setConfigAberta(true); }}
        >
          <Settings className="h-4 w-4" />
          Configurar Backup Automático
        </Button>
      </div>

      {/* ── Alerta de backup programado ── */}
      {deveMostrarAlerta && (
        <div className="border border-amber-300 rounded-xl bg-amber-50 p-4">
          <div className="flex items-start gap-3">
            <div className="flex items-center gap-2">
              <span className="text-lg">🔔</span>
              <h3 className="font-semibold text-amber-900">Hora do Backup Programado</h3>
            </div>
          </div>
          <p className="text-sm text-amber-800 mt-1 mb-3">
            É hora de fazer o backup dos seus dados ({FREQUENCIA_LABELS[config.frequencia].split(" ")[0].toLowerCase()})
            <br />
            <span className="text-amber-600 text-xs">
              Último backup: {config.ultimoBackup ? formatDateTime(config.ultimoBackup) : "Nunca realizado"}
            </span>
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              className="gap-2 bg-amber-500 hover:bg-amber-600 text-white"
              onClick={() => handleCriarBackup(false)}
              disabled={criarBackup.isPending}
            >
              {criarBackup.isPending
                ? <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                : <Download className="h-3.5 w-3.5" />}
              Fazer Backup Agora
            </Button>
            <Button size="sm" variant="outline" onClick={handleLembrarDepois}>
              Lembrar Depois
            </Button>
          </div>
        </div>
      )}

      {/* ── Dois cards lado a lado ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

        {/* Criar Backup Manual */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <span className="text-lg">📥</span>
              Criar Backup Manual
            </CardTitle>
            <CardDescription>Gere uma cópia de segurança completa dos seus dados.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Cria um arquivo JSON contendo <strong>todos os clientes, cobranças</strong> cadastrados no sistema.
              {config.downloadAutomatico && (
                <span className="ml-1 text-blue-600">O arquivo será baixado automaticamente após a criação.</span>
              )}
            </p>
            {ultimoBackupGlobal && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock className="h-3 w-3" />
                Último: {formatDateTime(ultimoBackupGlobal.criadoEm)}
                <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0">
                  {ultimoBackupGlobal.tipo}
                </Badge>
              </div>
            )}
            <Button
              className="w-full gap-2 bg-amber-500 hover:bg-amber-600 text-white"
              onClick={() => handleCriarBackup(false)}
              disabled={criarBackup.isPending}
            >
              {criarBackup.isPending
                ? <RefreshCw className="h-4 w-4 animate-spin" />
                : <Download className="h-4 w-4" />}
              {criarBackup.isPending ? "Criando..." : "Criar Backup Completo"}
            </Button>
          </CardContent>
        </Card>

        {/* Restaurar Backup */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <span className="text-lg">📄</span>
              Restaurar Backup
            </CardTitle>
            <CardDescription>Importe dados de um arquivo de backup anterior.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-start gap-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-2">
              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>
                <strong>ATENÇÃO:</strong> Esta ação substituirá todos os dados existentes.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 shrink-0"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                Escolher ficheiro
              </Button>
              <span className="text-xs text-muted-foreground truncate">
                {arquivoRestauro ? arquivoRestauro.name : "Nenhum ficheiro selecionado"}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => setArquivoRestauro(e.target.files?.[0] ?? null)}
              />
            </div>
            {arquivoRestauro && (
              <Button
                variant="destructive"
                size="sm"
                className="w-full gap-2"
                onClick={handleRestaurar}
                disabled={restaurando || restaurarBackup.isPending}
              >
                {restaurando || restaurarBackup.isPending
                  ? <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  : <CheckCircle2 className="h-3.5 w-3.5" />}
                {restaurando || restaurarBackup.isPending ? "Restaurando..." : "Restaurar Dados"}
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── Sheet de configurações ── */}
      <Sheet open={configAberta} onOpenChange={setConfigAberta}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader className="mb-4">
            <SheetTitle className="flex items-center gap-2">
              <Settings className="h-5 w-5" />
              Configurações de Backup Automático
            </SheetTitle>
            <SheetDescription>
              Configure o sistema para realizar backups automaticamente e proteger seus dados
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-4">
            {/* Ativar Backup Programado */}
            <div className="flex items-center justify-between p-4 border rounded-lg">
              <div>
                <p className="font-medium text-sm">Ativar Backup Programado</p>
                <p className="text-xs text-muted-foreground">Receba lembretes periódicos para fazer backup</p>
              </div>
              <Switch
                checked={configDraft.ativo}
                onCheckedChange={(v) => setConfigDraft({ ...configDraft, ativo: v })}
              />
            </div>

            {/* Frequência */}
            <div className="space-y-2">
              <Label className="text-sm font-medium">Frequência do Backup</Label>
              <Select
                value={configDraft.frequencia}
                onValueChange={(v) => setConfigDraft({ ...configDraft, frequencia: v as Frequencia })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="diario">Diário</SelectItem>
                  <SelectItem value="semanal">Semanal (Recomendado)</SelectItem>
                  <SelectItem value="mensal">Mensal</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Horário preferido */}
            <div className="space-y-2">
              <Label htmlFor="horario-backup" className="text-sm font-medium">Horário do Backup</Label>
              <div className="flex items-center gap-3">
                <input
                  id="horario-backup"
                  type="time"
                  value={configDraft.horario ?? "08:00"}
                  onChange={(e) => setConfigDraft({ ...configDraft, horario: e.target.value })}
                  className="flex h-9 w-32 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
                <p className="text-xs text-muted-foreground">
                  O backup automático será realizado neste horário
                </p>
              </div>
            </div>

            {/* Backup Automático */}
            <div className={`flex items-center justify-between p-4 border rounded-lg ${configDraft.automatico ? "bg-green-50 border-green-200" : ""}`}>
              <div className="flex items-center gap-2">
                <Zap className={`h-4 w-4 ${configDraft.automatico ? "text-green-600" : "text-muted-foreground"}`} />
                <div>
                  <p className="font-medium text-sm">Backup Automático</p>
                  <p className={`text-xs ${configDraft.automatico ? "text-green-700" : "text-muted-foreground"}`}>
                    O sistema fará backup automaticamente sem perguntar
                  </p>
                </div>
              </div>
              <Switch
                checked={configDraft.automatico}
                onCheckedChange={(v) => setConfigDraft({ ...configDraft, automatico: v })}
              />
            </div>

            {/* Download Automático */}
            <div className="flex items-center justify-between p-4 border rounded-lg">
              <div className="flex items-center gap-2">
                <FolderDown className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="font-medium text-sm">Download Automático</p>
                  <p className="text-xs text-muted-foreground">Baixar arquivo automaticamente na pasta padrão</p>
                </div>
              </div>
              <Switch
                checked={configDraft.downloadAutomatico}
                onCheckedChange={(v) => setConfigDraft({ ...configDraft, downloadAutomatico: v })}
              />
            </div>

            {/* Status */}
            <div className="p-4 border rounded-lg bg-muted/30 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Último backup:</span>
                <span className="font-medium">
                  {config.ultimoBackup ? formatDateTime(config.ultimoBackup) : "Nunca realizado"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Próximo backup:</span>
                <span className="font-medium">{proximoBackup(config)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Frequência:</span>
                <span className="font-medium">{FREQUENCIA_LABELS[config.frequencia].split(" ")[0]}</span>
              </div>
            </div>

            {/* Notificações */}
            {notifPermissao !== "granted" && (
              <div className="p-4 border border-amber-200 rounded-lg bg-amber-50 space-y-3">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-amber-600" />
                  <p className="font-medium text-sm text-amber-900">Permissão de Notificações</p>
                </div>
                <p className="text-xs text-amber-800">
                  Para receber notificações sobre backups automáticos, certifique-se de permitir notificações do navegador.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-2 border-amber-300 text-amber-800 hover:bg-amber-100"
                  onClick={handleAtivarNotificacoes}
                >
                  <Bell className="h-3.5 w-3.5" />
                  Ativar Notificações
                </Button>
              </div>
            )}

            <Button className="w-full gap-2" onClick={handleSalvarConfig}>
              <CheckCircle2 className="h-4 w-4" />
              Salvar Configurações
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
