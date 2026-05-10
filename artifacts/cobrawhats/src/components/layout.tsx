import { ReactNode } from "react";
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
  BarChart2
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useGetDashboardStats } from "@workspace/api-client-react";

interface LayoutProps {
  children: ReactNode;
}

const navItems = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/faturas", label: "Faturas", icon: FileText },
  { href: "/clientes", label: "Clientes", icon: Users },
  { href: "/envios", label: "Envios", icon: Send },
  { href: "/relatorios", label: "Relatórios", icon: BarChart2 },
  { href: "/excel", label: "Importar Excel", icon: Upload },
  { href: "/configuracoes", label: "Configurações", icon: Settings },
];

export function Layout({ children }: LayoutProps) {
  const [location, navigate] = useLocation();
  const { data: stats } = useGetDashboardStats();
  const atrasadas = stats?.faturasAtrasadas ?? 0;

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <aside className="w-64 border-r bg-sidebar flex-shrink-0 flex flex-col">
        <div className="h-16 flex items-center px-6 border-b border-sidebar-border">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded bg-primary flex items-center justify-center">
              <Send className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="font-bold text-lg text-sidebar-foreground">CobraWhats</span>
          </div>
        </div>
        
        <div className="flex-1 py-6 px-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = location === item.href;
            return (
              <Link 
                key={item.href} 
                href={item.href}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-md transition-colors text-sm font-medium",
                  isActive 
                    ? "bg-primary text-primary-foreground" 
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
                data-testid={`nav-${item.label.toLowerCase()}`}
              >
                <item.icon className="w-4 h-4" />
                {item.label}
              </Link>
            );
          })}
        </div>
        
        <div className="p-4 border-t border-sidebar-border">
          <button className="flex items-center gap-3 px-3 py-2 w-full rounded-md text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors text-sm font-medium">
            <LogOut className="w-4 h-4" />
            Sair
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-16 border-b bg-card flex items-center justify-between px-8 flex-shrink-0">
          <h1 className="text-xl font-semibold text-foreground">
            {navItems.find(i => i.href === location)?.label || "CobraWhats"}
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
            <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-primary font-medium text-sm">
              CW
            </div>
          </div>
        </header>
        
        <div className="flex-1 overflow-hidden flex flex-col min-h-0">
          <div className="w-full flex-1 flex flex-col min-h-0 overflow-y-auto">
            <div className="p-8 flex-1 flex flex-col min-h-0">
              {children}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
