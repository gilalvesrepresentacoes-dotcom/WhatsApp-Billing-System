import { useMemo } from "react";
import { useGetRelatorioStats } from "@workspace/api-client-react";
import { formatCurrency } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  AreaChart, Area,
  BarChart, Bar,
  PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { TrendingUp, TrendingDown, Banknote, AlertCircle, CheckCircle2, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const MONTH_LABELS: Record<string, string> = {
  "01": "Jan", "02": "Fev", "03": "Mar", "04": "Abr",
  "05": "Mai", "06": "Jun", "07": "Jul", "08": "Ago",
  "09": "Set", "10": "Out", "11": "Nov", "12": "Dez",
};

function shortMonth(mes: string) {
  const [, m] = mes.split("-");
  return MONTH_LABELS[m] ?? mes;
}

const AGING_COLORS = ["#f59e0b", "#ef4444", "#dc2626", "#7f1d1d"];
const STATUS_COLORS = { recebido: "#16a34a", emitido: "#6366f1" };

const BRLFormatter = (v: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(v);

const CustomTooltip = ({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border rounded-lg shadow-lg p-3 text-sm">
      <p className="font-semibold text-foreground mb-1">{label}</p>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground capitalize">{p.name}:</span>
          <span className="font-medium">{BRLFormatter(p.value)}</span>
        </div>
      ))}
    </div>
  );
};

const AgingTooltip = ({ active, payload }: { active?: boolean; payload?: { name: string; value: number; payload: { faixa: string; count: number; valor: number } }[] }) => {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="bg-card border rounded-lg shadow-lg p-3 text-sm">
      <p className="font-semibold mb-1">{d.faixa}</p>
      <p className="text-muted-foreground">{d.count} fatura{d.count !== 1 ? "s" : ""}</p>
      <p className="font-medium">{BRLFormatter(d.valor)}</p>
    </div>
  );
};

export default function Relatorios() {
  const { data, isLoading } = useGetRelatorioStats();

  const chartData = useMemo(
    () => (data?.receitaMensal ?? []).map((r) => ({ ...r, mes: shortMonth(r.mes) })),
    [data]
  );

  const agingData = useMemo(() => data?.agingBuckets ?? [], [data]);

  const rateColor =
    !data ? "text-muted-foreground"
    : data.taxaCobranca >= 70 ? "text-green-600"
    : data.taxaCobranca >= 40 ? "text-amber-500"
    : "text-destructive";

  return (
    <div className="space-y-6 animate-in fade-in duration-500 overflow-y-auto flex-1 min-h-0">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Relatórios</h2>
        <p className="text-muted-foreground">Análise financeira e performance de cobrança.</p>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Taxa de cobrança */}
        <Card>
          <CardContent className="pt-5 pb-4">
            {isLoading ? (
              <Skeleton className="h-14 w-full" />
            ) : (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Taxa de Cobrança</span>
                  <CheckCircle2 className={cn("h-4 w-4", rateColor)} />
                </div>
                <p className={cn("text-3xl font-bold", rateColor)}>{data?.taxaCobranca ?? 0}%</p>
                <p className="text-xs text-muted-foreground">faturas pagas / total</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Total recebido */}
        <Card>
          <CardContent className="pt-5 pb-4">
            {isLoading ? (
              <Skeleton className="h-14 w-full" />
            ) : (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Total Recebido</span>
                  <TrendingUp className="h-4 w-4 text-green-600" />
                </div>
                <p className="text-3xl font-bold text-green-600">{formatCurrency(data?.totalRecebido ?? 0)}</p>
                <p className="text-xs text-muted-foreground">faturas pagas</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Em aberto */}
        <Card>
          <CardContent className="pt-5 pb-4">
            {isLoading ? (
              <Skeleton className="h-14 w-full" />
            ) : (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Em Aberto</span>
                  <Banknote className="h-4 w-4 text-amber-500" />
                </div>
                <p className="text-3xl font-bold text-amber-500">{formatCurrency(data?.totalPendente ?? 0)}</p>
                <p className="text-xs text-muted-foreground">pendente + atrasado</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Atrasado */}
        <Card>
          <CardContent className="pt-5 pb-4">
            {isLoading ? (
              <Skeleton className="h-14 w-full" />
            ) : (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Inadimplência</span>
                  <AlertCircle className="h-4 w-4 text-destructive" />
                </div>
                <p className="text-3xl font-bold text-destructive">{formatCurrency(data?.totalAtrasado ?? 0)}</p>
                <p className="text-xs text-muted-foreground">vencidas não pagas</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Charts row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Receita mensal — area chart (2/3 width) */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Receita Mensal</CardTitle>
            <CardDescription>Emitido vs. recebido nos últimos 12 meses</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={chartData} margin={{ top: 4, right: 8, left: 8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gradEmitido" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={STATUS_COLORS.emitido} stopOpacity={0.15} />
                      <stop offset="95%" stopColor={STATUS_COLORS.emitido} stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gradRecebido" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={STATUS_COLORS.recebido} stopOpacity={0.25} />
                      <stop offset="95%" stopColor={STATUS_COLORS.recebido} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="mes" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={(v) => `R$${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={52} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="emitido" name="emitido" stroke={STATUS_COLORS.emitido} strokeWidth={2} fill="url(#gradEmitido)" dot={false} />
                  <Area type="monotone" dataKey="recebido" name="recebido" stroke={STATUS_COLORS.recebido} strokeWidth={2} fill="url(#gradRecebido)" dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Aging buckets — pie chart (1/3 width) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Aging de Inadimplência</CardTitle>
            <CardDescription>Faturas vencidas por faixa de dias</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : agingData.every((b) => b.count === 0) ? (
              <div className="h-64 flex flex-col items-center justify-center text-muted-foreground gap-2">
                <CheckCircle2 className="h-10 w-10 text-green-500 opacity-60" />
                <p className="text-sm">Nenhuma inadimplência!</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie
                    data={agingData}
                    dataKey="valor"
                    nameKey="faixa"
                    cx="50%"
                    cy="45%"
                    outerRadius={80}
                    innerRadius={44}
                    paddingAngle={2}
                  >
                    {agingData.map((_, i) => (
                      <Cell key={i} fill={AGING_COLORS[i % AGING_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip content={<AgingTooltip />} />
                  <Legend
                    iconType="circle"
                    iconSize={8}
                    wrapperStyle={{ fontSize: 11 }}
                    formatter={(value) => value}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Charts row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Aging bar chart (1/3 width) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Volume por Faixa</CardTitle>
            <CardDescription>Valor total vencido por faixa de atraso</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-52 w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={210}>
                <BarChart data={agingData} margin={{ top: 4, right: 4, left: 4, bottom: 0 }} barSize={28}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="faixa" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={(v) => `R$${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={44} />
                  <Tooltip content={<AgingTooltip />} />
                  <Bar dataKey="valor" radius={[4, 4, 0, 0]}>
                    {agingData.map((_, i) => (
                      <Cell key={i} fill={AGING_COLORS[i % AGING_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Top devedores table (2/3 width) */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" /> Top Devedores
            </CardTitle>
            <CardDescription>Clientes com maior valor vencido em aberto</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {isLoading ? (
              <div className="p-6 space-y-2">
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
              </div>
            ) : !data?.topDevedores.length ? (
              <div className="h-52 flex flex-col items-center justify-center text-muted-foreground gap-2">
                <CheckCircle2 className="h-10 w-10 text-green-500 opacity-60" />
                <p className="text-sm">Nenhum devedor em atraso!</p>
              </div>
            ) : (
              <div className="divide-y">
                {data.topDevedores.map((d, i) => {
                  const maxVal = data.topDevedores[0].totalDevido;
                  const pct = maxVal > 0 ? (d.totalDevido / maxVal) * 100 : 0;
                  return (
                    <div key={d.clienteId} className="flex items-center gap-3 px-6 py-3">
                      <span className="w-5 text-xs text-muted-foreground font-mono text-right">{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{d.clienteNome}</p>
                        <div className="mt-1 h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className="h-full bg-destructive/70 rounded-full transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-semibold text-destructive">{formatCurrency(d.totalDevido)}</p>
                        <p className="text-xs text-muted-foreground">{d.quantidadeFaturas} fatura{d.quantidadeFaturas !== 1 ? "s" : ""}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
