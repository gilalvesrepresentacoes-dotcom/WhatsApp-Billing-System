import { useEffect } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/components/layout";
import { autoBackup } from "@workspace/api-client-react";
import { AuthGuard } from "@/components/auth-guard";
import { PageStateProvider } from "@/contexts/page-state";

import Dashboard from "@/pages/dashboard";
import Faturas from "@/pages/faturas";
import Clientes from "@/pages/clientes";
import Envios from "@/pages/envios";
import Excel from "@/pages/excel";
import Configuracoes from "@/pages/configuracoes";
import Relatorios from "@/pages/relatorios";
import Backups from "@/pages/backups";
import Usuarios from "@/pages/usuarios";
import CobrancaAtiva from "@/pages/cobranca-ativa";
import ExtratorPix from "@/pages/extrator-pix";
import Agenda from "@/pages/agenda";
import PixLinkPublico from "@/pages/pix-link-publico";
import PixShortCodePage from "@/pages/pix-short-code";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function AutoBackupOnLoad() {
  useEffect(() => {
    autoBackup().catch(() => {});
  }, []);
  return null;
}

function Router() {
  return (
    <Layout>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/faturas" component={Faturas} />
        <Route path="/clientes" component={Clientes} />
        <Route path="/envios" component={Envios} />
        <Route path="/excel" component={Excel} />
        <Route path="/configuracoes" component={Configuracoes} />
        <Route path="/relatorios" component={Relatorios} />
        <Route path="/backups" component={Backups} />
        <Route path="/usuarios" component={Usuarios} />
        <Route path="/cobranca-ativa" component={CobrancaAtiva} />
        <Route path="/extrator-pix" component={ExtratorPix} />
        <Route path="/agenda" component={Agenda} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <PageStateProvider>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Switch>
              {/* Rotas públicas — sem autenticação */}
              <Route path="/pix/:token" component={PixLinkPublico} />
              <Route path="/api/px/:code" component={PixShortCodePage} />
              <Route path="/api/pix/link/:token" component={PixLinkPublico} />
              {/* Rotas autenticadas */}
              <Route>
                <AuthGuard>
                  <AutoBackupOnLoad />
                  <Router />
                </AuthGuard>
              </Route>
            </Switch>
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </PageStateProvider>
    </QueryClientProvider>
  );
}

export default App;
