import { useEffect, useState } from "react";
import { useGetAuthStatus } from "@workspace/api-client-react";
import Login from "@/pages/login";

const TOKEN_KEY = "cobrawhats_token";
const TOKEN_EXPIRY_KEY = "cobrawhats_token_expiry";
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function getAuthToken(): string | null {
  const token = localStorage.getItem(TOKEN_KEY);
  const expiry = localStorage.getItem(TOKEN_EXPIRY_KEY);
  if (!token || !expiry) return null;
  if (Date.now() > Number(expiry)) {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_EXPIRY_KEY);
    return null;
  }
  return token;
}

export function saveAuthToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(TOKEN_EXPIRY_KEY, String(Date.now() + TTL_MS));
}

export function clearAuthToken() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_EXPIRY_KEY);
}

interface AuthGuardProps {
  children: React.ReactNode;
}

export function AuthGuard({ children }: AuthGuardProps) {
  const [autenticado, setAutenticado] = useState<boolean | null>(null);

  const { data: status, isLoading } = useGetAuthStatus();

  useEffect(() => {
    if (isLoading || !status) return;

    if (!status.senhaConfigurada) {
      setAutenticado(true);
      return;
    }

    const token = getAuthToken();
    setAutenticado(!!token);
  }, [status, isLoading]);

  if (isLoading || autenticado === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-green-50">
        <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!autenticado) {
    return (
      <Login
        onSuccess={(token) => {
          saveAuthToken(token);
          setAutenticado(true);
        }}
      />
    );
  }

  return <>{children}</>;
}
