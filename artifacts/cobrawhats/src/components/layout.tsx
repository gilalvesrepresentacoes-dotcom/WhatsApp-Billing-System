import { ReactNode, useState } from "react";
import { Link, useLocation } from "wouter";
import { 
  LayoutDashboard, 
  FileText, 
  Users, 
  Send, 
  Settings, 
  Upload,
  LogOut,
  Bell,
  BarChart2,
  DatabaseBackup,
  Menu,
  X,
  UserCog,
  Zap,
  QrCode,
  CalendarDays,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useGetDashboardStats, useLogout } from "@workspace/api-client-react";
import { useAuth } from "@/components/auth-guard";

interface LayoutProps {
  children: ReactNode;
}

const navItems = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/clientes", label: "Clientes", icon: Users },
  { href: "/faturas", label: "Faturas", icon: FileText },
  { href: "/cobranca-ativa", label: "Cobrança Ativa", icon: Zap },
  { href: "/agenda", label: "Agenda", icon: CalendarDays },
  { href: "/envios", label: "Envios", icon: Send },
  { href: "/relatorios", label: "Relatórios", icon: BarChart2 },
  { href: "/backups", label: "Backups", icon: DatabaseBackup },
  { href: "/extrator-pix", label: "Extrator de PIX", icon: QrCode },
  { href: "/excel", label: "Importar Excel", icon: Upload },
  { href: "/configuracoes", label: "Configurações", icon: Settings },
];

const adminItems = [
  { href: "/usuarios", label: "Usuários", icon: UserCog },
];

export function Layout({ children }: LayoutProps) {
  const [location, navigate] = useLocation();
  const { data: stats } = useGetDashboardStats();
  const atrasadas = stats?.faturasAtrasadas ?? 0;
  const { role, nome, logout } = useAuth();

  const [expanded, setExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const logoutMutation = useLogout({
    mutation: {
      onSettled: () => {
        logout();
      },
    },
  });

  function handleLogout() {
    logoutMutation.mutate();
  }

  const allNavItems = role === "admin" ? [...navItems, ...adminItems] : navItems;

  return (
    <div className="flex h-screen bg-background overflow-hidden">

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "flex-shrink-0 flex flex-col border-r bg-sidebar z-30 transition-all duration-200 ease-in-out",
          // Desktop: collapsible on hover
          "hidden md:flex",
          expanded ? "w-56" : "w-14",
        )}
        onMouseEnter={() => setExpanded(true)}
        onMouseLeave={() => setExpanded(false)}
      >
        {/* Logo */}
        <div className="h-16 flex items-center px-3 border-b border-sidebar-border overflow-hidden flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded bg-primary flex items-center justify-center flex-shrink-0">
              <Send className="w-4 h-4 text-primary-foreground" />
            </div>
            <span
              className={cn(
                "font-bold text-base text-sidebar-foreground whitespace-nowrap transition-all duration-200",
                expanded ? "opacity-100 max-w-[120px]" : "opacity-0 max-w-0 overflow-hidden"
              )}
            >
              CobraWhats
            </span>
          </div>
        </div>

        {/* Nav items */}
        <div className="flex-1 py-4 px-2 space-y-1 overflow-y-auto overflow-x-hidden">
          {allNavItems.map((item) => {
            const isActive = location === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 px-2 py-2 rounded-md transition-colors text-sm font-medium min-w-0",
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
                title={!expanded ? item.label : undefined}
                data-testid={`nav-${item.label.toLowerCase()}`}
              >
                <item.icon className="w-4 h-4 flex-shrink-0" />
                <span
                  className={cn(
                    "whitespace-nowrap transition-all duration-200 overflow-hidden",
                    expanded ? "opacity-100 max-w-[140px]" : "opacity-0 max-w-0"
                  )}
                >
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>

        {/* Footer */}
        <div className="p-2 border-t border-sidebar-border flex-shrink-0">
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 px-2 py-2 w-full rounded-md text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors text-sm font-medium min-w-0"
            title={!expanded ? "Sair" : undefined}
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            <span
              className={cn(
                "whitespace-nowrap transition-all duration-200 overflow-hidden",
                expanded ? "opacity-100 max-w-[140px]" : "opacity-0 max-w-0"
              )}
            >
              Sair
            </span>
          </button>
        </div>
      </aside>

      {/* Mobile sidebar (drawer) */}
      <aside
        className={cn(
          "fixed top-0 left-0 h-full w-56 flex flex-col border-r bg-sidebar z-30 transition-transform duration-200 ease-in-out md:hidden",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="h-16 flex items-center px-4 border-b border-sidebar-border gap-2">
          <div className="w-8 h-8 rounded bg-primary flex items-center justify-center flex-shrink-0">
            <Send className="w-4 h-4 text-primary-foreground" />
          </div>
          <span className="font-bold text-base text-sidebar-foreground">CobraWhats</span>
          <button
            className="ml-auto p-1 rounded hover:bg-sidebar-accent text-sidebar-foreground"
            onClick={() => setMobileOpen(false)}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 py-4 px-2 space-y-1 overflow-y-auto">
          {allNavItems.map((item) => {
            const isActive = location === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-md transition-colors text-sm font-medium",
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
                data-testid={`nav-mobile-${item.label.toLowerCase()}`}
              >
                <item.icon className="w-4 h-4" />
                {item.label}
              </Link>
            );
          })}
        </div>
        <div className="p-2 border-t border-sidebar-border">
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 px-3 py-2 w-full rounded-md text-sidebar-foreground hover:bg-sidebar-accent transition-colors text-sm font-medium"
          >
            <LogOut className="w-4 h-4" />
            Sair
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-16 border-b bg-card flex items-center justify-between px-4 md:px-8 flex-shrink-0">
          {/* Mobile hamburger */}
          <button
            className="md:hidden p-2 rounded hover:bg-muted text-muted-foreground mr-2"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="w-5 h-5" />
          </button>

          <h1 className="text-xl font-semibold text-foreground">
            {allNavItems.find(i => i.href === location)?.label || "CobraWhats"}
          </h1>

          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate("/faturas?status=atrasado")}
              className="relative p-2 rounded-full hover:bg-muted text-muted-foreground transition-colors"
              title={atrasadas > 0 ? `${atrasadas} fatura${atrasadas > 1 ? "s" : ""} atrasada${atrasadas > 1 ? "s" : ""}` : "Nenhuma fatura atrasada"}
              data-testid="button-bell-notification"
            >
              <Bell className={cn("w-5 h-5", atrasadas > 0 && "text-destructive")} />
              {atrasadas > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center px-1 leading-none">
                  {atrasadas > 99 ? "99+" : atrasadas}
                </span>
              )}
            </button>
            <div
              className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-primary font-medium text-sm cursor-default"
              title={nome || undefined}
            >
              {nome ? nome.charAt(0).toUpperCase() : "U"}
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-hidden flex flex-col min-h-0 p-8 pb-6">
          {children}
        </div>
      </main>
    </div>
  );
}
