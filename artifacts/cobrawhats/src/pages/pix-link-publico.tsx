import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { Copy, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

interface PixData {
  id: number;
  token: string;
  clienteNome: string | null;
  referente: string | null;
  valor: number | null;
  vencimento: string | null;
  parcela: number | null;
  parcelaTotal: number | null;
  pixCode: string;
}

function fmtMoeda(v: number | null) {
  if (v == null) return null;
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}

function fmtData(d: string | null) {
  if (!d) return null;
  const [y, m, dia] = d.split("-");
  return `${dia}/${m}/${y}`;
}

export default function PixLinkPublico() {
  const params = useParams<{ token: string }>();
  const { toast } = useToast();
  const [data, setData] = useState<PixData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const base = import.meta.env.BASE_URL.replace(/\/$/, "");

  useEffect(() => {
    if (!params.token) return;
    fetch(`${base}/api/pix/link/${params.token}`)
      .then(async (r) => {
        if (!r.ok) throw new Error("Código PIX não encontrado");
        return r.json() as Promise<PixData>;
      })
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [params.token, base]);

  async function copiar() {
    if (!data?.pixCode) return;
    try {
      await navigator.clipboard.writeText(data.pixCode);
      setCopied(true);
      toast({ title: "Código copiado!", description: "Cole no app do seu banco." });
      setTimeout(() => setCopied(false), 3000);
    } catch {
      toast({ title: "Não foi possível copiar", variant: "destructive" });
    }
  }

  if (loading) return (
    <div className="min-h-screen bg-gradient-to-b from-green-50 to-white flex items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-green-600" />
    </div>
  );

  if (error || !data) return (
    <div className="min-h-screen bg-gradient-to-b from-red-50 to-white flex items-center justify-center p-4">
      <div className="text-center space-y-3">
        <AlertCircle className="h-12 w-12 text-red-400 mx-auto" />
        <h2 className="text-xl font-semibold text-gray-700">Link inválido ou expirado</h2>
        <p className="text-gray-500 text-sm">{error ?? "Código PIX não encontrado"}</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-gradient-to-b from-green-50 to-white flex flex-col items-center px-4 py-10">
      {/* Logo / nome empresa */}
      <div className="mb-6 text-center">
        <div className="h-14 w-14 rounded-2xl bg-green-600 flex items-center justify-center text-white font-bold text-2xl mx-auto mb-3 shadow">
          GA
        </div>
      </div>

      {/* Card principal */}
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden">
        {/* Header */}
        <div className="bg-green-600 px-6 py-4 text-white text-center">
          <h1 className="text-xl font-bold">Código PIX</h1>
          <p className="text-green-100 text-sm mt-0.5">Abra o app do seu banco e cole o código</p>
        </div>

        {/* Dados */}
        <div className="p-6 space-y-5">
          {data.referente && (
            <div>
              <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Descrição</span>
              <p className="text-gray-800 font-medium mt-0.5">{data.referente}</p>
            </div>
          )}

          {data.clienteNome && (
            <div>
              <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Pagador</span>
              <p className="text-gray-800 font-semibold mt-0.5 text-lg">{data.clienteNome}</p>
            </div>
          )}

          <div className="grid grid-cols-3 gap-4">
            {data.valor != null && (
              <div>
                <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Valor</span>
                <p className="text-gray-900 font-bold text-lg mt-0.5">{fmtMoeda(data.valor)}</p>
              </div>
            )}
            {data.vencimento && (
              <div>
                <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Vencimento</span>
                <p className="text-gray-800 font-semibold mt-0.5">{fmtData(data.vencimento)}</p>
              </div>
            )}
            {data.parcela != null && (
              <div>
                <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Parcela</span>
                <p className="text-gray-800 font-semibold mt-0.5">
                  {data.parcela}{data.parcelaTotal ? `/${data.parcelaTotal}` : ""}
                </p>
              </div>
            )}
          </div>

          <div>
            <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Código Copia e Cola</span>
            <div className="mt-1.5 bg-gray-50 border border-gray-200 rounded-lg p-3">
              <p className="text-xs text-gray-600 font-mono break-all leading-relaxed">{data.pixCode}</p>
            </div>
          </div>

          <Button
            onClick={copiar}
            className="w-full bg-green-600 hover:bg-green-700 text-white h-12 text-base font-semibold rounded-xl"
          >
            {copied
              ? <><CheckCircle2 className="mr-2 h-5 w-5" /> Código copiado!</>
              : <><Copy className="mr-2 h-5 w-5" /> Copiar código PIX</>
            }
          </Button>

          <p className="text-center text-xs text-gray-400 mt-1">
            Cole este código na opção <strong>"Pix Copia e Cola"</strong> do seu banco
          </p>
        </div>
      </div>

      <p className="mt-8 text-xs text-gray-400">⚡ Gerado com Extrator de PIX · CobraWhats</p>
    </div>
  );
}
