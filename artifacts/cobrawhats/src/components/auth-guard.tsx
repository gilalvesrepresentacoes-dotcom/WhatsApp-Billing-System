import { createContext, useContext, useEffect, useState } from "react";
import Login from "@/pages/login";

const TOKEN_KEY = "cobrawhats_token";
const ROLE_KEY = "cobrawhats_role";
const NOME_KEY = "cobrawhats_nome";

export function getAuthToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function saveAuthSession(token: string, role: string, nome: string) {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(ROLE_KEY, role);
  sessionStorage.setItem(NOME_KEY, nome);
}

export function clearAuthToken() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(ROLE_KEY);
  sessionStorage.removeItem(NOME_KEY);
}

export function getAuthRole(): string {
  return sessionStorage.getItem(ROLE_KEY) ?? "usuario";
}

export function getAuthNome(): string {
  return sessionStorage.getItem(NOME_KEY) ?? "";
}

interface AuthContextValue {
  role: string;
  nome: string;
  userId: number | null;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  role: "usuario",
  nome: "",
  userId: null,
  logout: () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

interface AuthGuardProps {
  children: React.ReactNode;
}

export function AuthGuard({ children }: AuthGuardProps) {
  const [autenticado, setAutenticado] = useState<boolean | null>(null);
  const [role, setRole] = useState("usuario");
  const [nome, setNome] = useState("");

  useEffect(() => {
    const token = getAuthToken();
    if (token) {
      setRole(getAuthRole());
      setNome(getAuthNome());
      setAutenticado(true);
    } else {
      setAutenticado(false);
    }
  }, []);

  function handleSuccess(token: string, role: string, nome: string) {
    saveAuthSession(token, role, nome);
    setRole(role);
    setNome(nome);
    setAutenticado(true);
  }

  function handleLogout() {
    clearAuthToken();
    setAutenticado(false);
    setRole("usuario");
    setNome("");
  }

  if (autenticado === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-green-50">
        <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!autenticado) {
    return <Login onSuccess={handleSuccess} />;
  }

  return (
    <AuthContext.Provider value={{ role, nome, userId: null, logout: handleLogout }}>
      {children}
    </AuthContext.Provider>
  );
}
