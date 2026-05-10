import { 
  useGetDashboardStats, 
  useGetFaturasPorStatus, 
  useGetEnviosRecentes, 
  useGetMaioresDevedores 
} from "@workspace/api-client-react";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { 
  PieChart, 
  Pie, 
  Cell, 
  ResponsiveContainer, 
  Tooltip as RechartsTooltip, 
  Legend 
} from "recharts";
import { Users, AlertCircle, CheckCircle, Clock, ArrowRight } from "lucide-react";
import { useLocation } from "wouter";

export default function Dashboard() {
  const { data: stats, isLoading: loadingStats } = useGetDashboardStats();
  const { data: faturasStatus, isLoading: loadingStatus } = useGetFaturasPorStatus();
  const { data: enviosRecentes, isLoading: loadingEnvios } = useGetEnviosRecentes();
  const { data: maioresDevedores, isLoading: loadingDevedores } = useGetMaioresDevedores();
  const [, navigate] = useLocation();

  const STATUS_COLORS = {
    pago: "hsl(142.1 76.2% 36.3%)", // Green
    pendente: "hsl(38 92% 50%)", // Amber
    atrasado: "hsl(0 84.2% 60.2%)", // Red
  };

  const chartData = faturasStatus?.map((s) => ({
    name: s.status.charAt(0).toUpperCase() + s.status.slice(1),
    status: s.status,
    value: s.valor,
    color: STATUS_COLORS[s.status as keyof typeof STATUS_COLORS] || STATUS_COLORS.pendente,
  })) || [];

  function handleSliceClick(data: { status?: string }) {
    if (data?.status) navigate(`/faturas?status=${data.status}`);
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500 overflow-y-auto flex-1 min-h-0 pb-2">
      <div className="flex flex-col gap-2">
        <h2 className="text-3xl font-bold tracking-tight">Dashboard</h2>
        <p className="text-muted-foreground">
          Visão geral do seu negócio e status das cobranças.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card
          className="cursor-pointer hover:shadow-md transition-shadow hover:border-primary/40"
          onClick={() => navigate("/faturas")}
        >
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total de Clientes</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {loadingStats ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="text-2xl font-bold">{stats?.totalClientes || 0}</div>
            )}
            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
              Ver todas as faturas <ArrowRight className="h-3 w-3" />
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:shadow-md transition-shadow hover:border-destructive/40"
          onClick={() => navigate("/faturas?status=atrasado")}
        >
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Valor Atrasado</CardTitle>
            <AlertCircle className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent>
            {loadingStats ? (
              <Skeleton className="h-8 w-32" />
            ) : (
              <div className="text-2xl font-bold text-destructive">
                {formatCurrency(stats?.valorTotalAtrasado || 0)}
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
              {stats?.faturasAtrasadas || 0} faturas atrasadas <ArrowRight className="h-3 w-3" />
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:shadow-md transition-shadow hover:border-amber-400/40"
          onClick={() => navigate("/faturas?status=pendente")}
        >
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Valor Pendente</CardTitle>
            <Clock className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            {loadingStats ? (
              <Skeleton className="h-8 w-32" />
            ) : (
              <div className="text-2xl font-bold text-amber-600 dark:text-amber-500">
                {formatCurrency(stats?.valorTotalPendente || 0)}
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
              {stats?.faturasPendentes || 0} faturas a vencer <ArrowRight className="h-3 w-3" />
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:shadow-md transition-shadow hover:border-primary/40"
          onClick={() => navigate("/faturas?status=pago")}
        >
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total de Envios</CardTitle>
            <CheckCircle className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            {loadingStats ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="text-2xl font-bold">{stats?.totalEnvios || 0}</div>
            )}
            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
              Mensagens WhatsApp enviadas <ArrowRight className="h-3 w-3" />
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
        <Card className="col-span-4">
          <CardHeader>
            <CardTitle>Status das Faturas (Valores)</CardTitle>
            <CardDescription>
              Clique em uma fatia para ver as faturas daquele status.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            {loadingStatus ? (
              <div className="flex items-center justify-center h-[300px]">
                <Skeleton className="h-[250px] w-[250px] rounded-full" />
              </div>
            ) : chartData.length > 0 ? (
              <div className="flex justify-center">
                <PieChart width={480} height={300}>
                  <Pie
                    data={chartData}
                    cx="50%"
                    cy="50%"
                    innerRadius={80}
                    outerRadius={120}
                    paddingAngle={2}
                    dataKey="value"
                    onClick={handleSliceClick}
                    cursor="pointer"
                  >
                    {chartData.map((entry, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={entry.color}
                        stroke="transparent"
                        className="outline-none focus:outline-none hover:opacity-80 transition-opacity"
                      />
                    ))}
                  </Pie>
                  <RechartsTooltip
                    formatter={(value: number) => formatCurrency(value)}
                    cursor={{ fill: "transparent" }}
                  />
                  <Legend
                    formatter={(value) => (
                      <span className="text-sm cursor-pointer">{value}</span>
                    )}
                    onClick={(e) => handleSliceClick({ status: (e as { value?: string }).value?.toLowerCase() })}
                  />
                </PieChart>
              </div>
            ) : (
              <div className="flex items-center justify-center h-[300px] text-muted-foreground">
                Nenhum dado disponível.
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="col-span-3">
          <CardHeader>
            <CardTitle>Maiores Devedores</CardTitle>
            <CardDescription>
              Clientes com maior montante em atraso.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loadingDevedores ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : maioresDevedores && maioresDevedores.length > 0 ? (
              <div className="space-y-4">
                {maioresDevedores.map((devedor) => (
                  <div key={devedor.clienteId} className="flex items-center justify-between border-b pb-2 last:border-0 last:pb-0">
                    <div>
                      <p className="font-medium text-sm">{devedor.clienteNome}</p>
                      <p className="text-xs text-muted-foreground">{devedor.quantidadeFaturas} faturas atrasadas</p>
                    </div>
                    <div className="font-bold text-destructive">
                      {formatCurrency(devedor.totalDevido)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-6 text-muted-foreground">
                Nenhum devedor encontrado.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Envios Recentes</CardTitle>
          <CardDescription>Últimas mensagens processadas pelo sistema.</CardDescription>
        </CardHeader>
        <CardContent>
          {loadingEnvios ? (
            <div className="space-y-4">
              {[1, 2, 3].map(i => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : enviosRecentes && enviosRecentes.length > 0 ? (
            <div className="space-y-4">
              {enviosRecentes.slice(0, 5).map((envio) => (
                <div key={envio.id} className="flex items-center justify-between border-b pb-3 last:border-0 last:pb-0">
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium">{envio.clienteNome}</p>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">{formatDateTime(envio.criadoEm)}</span>
                      <Badge variant="outline" className="text-[10px] px-1 py-0 h-4">
                        {envio.tipoMensagem.replace('_', ' ').toUpperCase()}
                      </Badge>
                    </div>
                  </div>
                  <Badge 
                    variant={envio.status === 'enviado' ? 'default' : envio.status === 'simulado' ? 'secondary' : 'destructive'}
                  >
                    {envio.status}
                  </Badge>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-6 text-muted-foreground">
              Nenhum envio recente.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
