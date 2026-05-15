import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { Copy, CheckCircle2, AlertCircle, Loader2, Banknote, Calendar, Hash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import logoGA from "@assets/LOGO_GA_1778850205166.jpeg";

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
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
    </div>
  );

  if (error || !data) return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4 gap-4">
      <AlertCircle className="h-12 w-12 text-red-400" />
      <h2 className="text-xl font-semibold text-gray-700">Link inválido ou expirado</h2>
      <p className="text-gray-500 text-sm">{error ?? "Código PIX não encontrado"}</p>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f5f5f0] flex flex-col">

      {/* ── Cabeçalho ─────────────────────────────────────────────── */}
      <header className="bg-white border-b border-gray-200 shadow-sm">
        <div className="max-w-lg mx-auto px-6 py-3 flex items-center gap-3">
          {/* Logo GA */}
          <img
            src={logoGA}
            alt="Logo GA"
            className="h-12 w-12 object-contain rounded-lg flex-shrink-0"
          />

          {/* Separador vertical */}
          <div className="w-px h-8 bg-gray-200 flex-shrink-0" />

          {/* Nome empresa */}
          <div className="leading-tight">
            <span className="block text-[11px] font-semibold tracking-[0.18em] text-gray-400 uppercase">
              Distribuidor
            </span>
            <span className="block text-base font-bold text-gray-800 tracking-wide leading-none">
              Sabbath Profissional Moc
            </span>
          </div>
        </div>
      </header>

      {/* ── Conteúdo ──────────────────────────────────────────────── */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-10">

        {/* Título da cobrança */}
        <div className="w-full max-w-md mb-5 text-center">
          <span className="inline-block bg-green-600 text-white text-xs font-semibold tracking-widest uppercase px-4 py-1 rounded-full shadow-sm">
            Cobrança via PIX
          </span>
        </div>

        {/* Card principal */}
        <div className="w-full max-w-md bg-white rounded-2xl shadow-md border border-gray-100 overflow-hidden">

          {/* Faixa de dados */}
          <div className="p-6 space-y-5">

            {/* Pagador */}
            {data.clienteNome && (
              <div className="pb-4 border-b border-gray-100">
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-0.5">Pagador</p>
                <p className="text-gray-900 font-bold text-lg leading-snug">{data.clienteNome}</p>
              </div>
            )}

            {/* Referente */}
            {data.referente && (
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-0.5">Referente</p>
                <p className="text-gray-700 font-medium italic">{data.referente}</p>
              </div>
            )}

            {/* Valor / Vencimento / Parcela */}
            <div className="flex flex-wrap gap-3">
              {data.valor != null && (
                <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-xl px-4 py-2.5">
                  <Banknote className="h-4 w-4 text-green-600 flex-shrink-0" />
                  <div>
                    <p className="text-[10px] font-semibold text-green-600 uppercase tracking-widest leading-none mb-0.5">Valor</p>
                    <p className="text-green-800 font-bold text-base">{fmtMoeda(data.valor)}</p>
                  </div>
                </div>
              )}
              {data.vencimento && (
                <div className="flex items-center gap-2 bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5">
                  <Calendar className="h-4 w-4 text-blue-500 flex-shrink-0" />
                  <div>
                    <p className="text-[10px] font-semibold text-blue-500 uppercase tracking-widest leading-none mb-0.5">Vencimento</p>
                    <p className="text-blue-800 font-bold text-base">{fmtData(data.vencimento)}</p>
                  </div>
                </div>
              )}
              {data.parcela != null && (
                <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5">
                  <Hash className="h-4 w-4 text-gray-400 flex-shrink-0" />
                  <div>
                    <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest leading-none mb-0.5">Parcela</p>
                    <p className="text-gray-700 font-bold text-base">
                      {data.parcela}{data.parcelaTotal ? `/${data.parcelaTotal}` : ""}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Código copia e cola */}
            <div>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-1.5">Código Copia e Cola</p>
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5">
                <p className="text-xs text-gray-500 font-mono break-all leading-relaxed select-all">{data.pixCode}</p>
              </div>
            </div>

            {/* Botão copiar */}
            <Button
              onClick={copiar}
              className="w-full bg-green-600 hover:bg-green-700 active:bg-green-800 text-white h-12 text-base font-semibold rounded-xl shadow-sm transition-all"
            >
              {copied
                ? <><CheckCircle2 className="mr-2 h-5 w-5" /> Código copiado!</>
                : <><Copy className="mr-2 h-5 w-5" /> Copiar código PIX</>
              }
            </Button>

            <p className="text-center text-xs text-gray-400">
              Cole na opção <strong className="text-gray-500">"Pix Copia e Cola"</strong> do seu banco
            </p>
          </div>
        </div>

        <p className="mt-8 text-xs text-gray-400 tracking-wide">Gerado com CobraWhats</p>
      </main>
    </div>
  );
}
