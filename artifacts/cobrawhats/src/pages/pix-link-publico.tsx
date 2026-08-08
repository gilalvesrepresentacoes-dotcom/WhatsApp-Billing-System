import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { Copy, CheckCircle2, AlertCircle, Loader2, Banknote, Calendar, Hash } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import logoGA from "@assets/LOGO_GA_1778850205166.jpeg";
import { QRCodeSVG } from "qrcode.react";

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

interface ConfigData {
  nomeEmpresa: string;
  numeroWhatsapp: string | null;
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
  const [config, setConfig] = useState<ConfigData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const base = import.meta.env.BASE_URL.replace(/\/$/, "");

  // Suprime o banner "Instalar app" do PWA nesta página pública —
  // o cliente só precisa copiar o código PIX, não instalar nada.
  useEffect(() => {
    const bloquear = (e: Event) => { e.preventDefault(); };
    window.addEventListener("beforeinstallprompt", bloquear);
    return () => window.removeEventListener("beforeinstallprompt", bloquear);
  }, []);

  useEffect(() => {
    if (!params.token) return;

    Promise.all([
      fetch(`${base}/api/pix/link/${params.token}`).then(async (r) => {
        if (!r.ok) throw new Error("Código PIX não encontrado");
        return r.json() as Promise<PixData>;
      }),
      fetch(`${base}/api/configuracoes`).then(async (r) => {
        if (!r.ok) return null;
        return r.json() as Promise<ConfigData>;
      }).catch(() => null),
    ])
      .then(([pixData, configData]) => {
        setData(pixData);
        setConfig(configData);
      })
      .catch((e: Error) => setError(e.message))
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
      // fallback para dispositivos que bloqueiam clipboard
      const el = document.createElement("textarea");
      el.value = data.pixCode;
      el.style.cssText = "position:fixed;top:-9999px;opacity:0";
      document.body.appendChild(el);
      el.focus(); el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopied(true);
      toast({ title: "Código copiado!" });
      setTimeout(() => setCopied(false), 3000);
    }
  }

  if (loading) return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <Loader2 className="h-10 w-10 animate-spin text-green-500" />
    </div>
  );

  if (error || !data) return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-6 gap-4 text-center">
      <AlertCircle className="h-14 w-14 text-red-400" />
      <h2 className="text-xl font-bold text-gray-700">Link inválido ou expirado</h2>
      <p className="text-gray-500 text-sm">{error ?? "Código PIX não encontrado"}</p>
    </div>
  );

  const wppNum = config?.numeroWhatsapp?.replace(/\D/g, "") ?? "5538999338918";

  return (
    <div className="min-h-screen bg-gradient-to-b from-green-50 to-gray-50 flex flex-col">

      {/* ── Cabeçalho compacto e responsivo ─────────────────────── */}
      <header className="bg-white border-b border-gray-100 shadow-sm">
        <div className="max-w-lg mx-auto px-4 py-3">

          {/* Logo + info em linha única */}
          <div className="flex items-center gap-3">
            <img
              src={logoGA}
              alt="Logo"
              className="object-contain rounded-xl flex-shrink-0"
              style={{ height: "7rem", width: "7rem" }}
            />

            <div className="flex-1 overflow-hidden">
              <p className="text-[11px] font-semibold tracking-widest text-gray-400 uppercase leading-none mb-0.5">
                Distribuidor
              </p>
              <p className="text-base sm:text-lg font-bold text-gray-800 leading-snug">
                Sabbath Profissional Moc
              </p>

              {/* Contatos empilhados */}
              <div className="flex flex-col gap-0.5 mt-1">
                <a
                  href={`https://wa.me/${wppNum}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-[#25D366] active:opacity-70"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current flex-shrink-0">
                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
                  </svg>
                  <span className="text-xs font-medium text-gray-600">
                    {wppNum.length >= 12
                      ? `(${wppNum.slice(2, 4)}) ${wppNum.slice(4, 9)}-${wppNum.slice(9)}`
                      : wppNum.length >= 10
                        ? `(${wppNum.slice(0, 2)}) ${wppNum.slice(2, 7)}-${wppNum.slice(7)}`
                        : wppNum}
                  </span>
                </a>

                <a
                  href="https://instagram.com/sabbathprofissionalmoc"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 active:opacity-70"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 flex-shrink-0">
                    <defs>
                      <linearGradient id="igG" x1="0%" y1="100%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#f09433" />
                        <stop offset="50%" stopColor="#dc2743" />
                        <stop offset="100%" stopColor="#bc1888" />
                      </linearGradient>
                    </defs>
                    <path fill="url(#igG)" d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z" />
                  </svg>
                  <span className="text-xs font-medium text-gray-600">@sabbathprofissionalmoc</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* ── Conteúdo principal ────────────────────────────────────── */}
      <main className="flex-1 flex flex-col items-center px-4 py-3 sm:py-6">

        {/* Título */}
        <div className="w-full max-w-md mb-3 text-center">
          <h2 className="text-lg font-bold text-gray-800">Pagamento via PIX</h2>
          <p className="text-xs text-gray-400 mt-0.5">Copie o código e pague no app do seu banco</p>
        </div>

        {/* Card */}
        <div className="w-full max-w-md bg-white rounded-2xl shadow-md border border-gray-100 overflow-hidden">

          {/* Dados do pagador */}
          {data.clienteNome && (
            <div className="bg-green-600 px-5 py-3">
              <p className="text-green-100 text-[10px] font-semibold uppercase tracking-widest mb-0.5">Pagador</p>
              <p className="text-white font-bold text-sm leading-snug">{data.clienteNome}</p>
            </div>
          )}

          <div className="p-4 space-y-3">

            {/* Referente */}
            {data.referente && (
              <div>
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-0.5">Referente</p>
                <p className="text-gray-700 font-medium text-sm">{data.referente}</p>
              </div>
            )}

            {/* Valor / Vencimento / Parcela */}
            <div className="grid grid-cols-3 gap-2">
              {data.valor != null && (
                <div className="col-span-1 flex flex-col items-center justify-center bg-green-50 border border-green-200 rounded-xl px-2 py-2 text-center">
                  <Banknote className="h-4 w-4 text-green-600 mb-0.5" />
                  <p className="text-[9px] font-semibold text-green-600 uppercase tracking-widest leading-none mb-0.5">Valor</p>
                  <p className="text-green-800 font-bold text-sm leading-tight">{fmtMoeda(data.valor)}</p>
                </div>
              )}
              {data.vencimento && (
                <div className="col-span-1 flex flex-col items-center justify-center bg-blue-50 border border-blue-200 rounded-xl px-2 py-2 text-center">
                  <Calendar className="h-4 w-4 text-blue-500 mb-0.5" />
                  <p className="text-[9px] font-semibold text-blue-500 uppercase tracking-widest leading-none mb-0.5">Vencimento</p>
                  <p className="text-blue-800 font-bold text-sm leading-tight">{fmtData(data.vencimento)}</p>
                </div>
              )}
              {data.parcela != null && (
                <div className="col-span-1 flex flex-col items-center justify-center bg-gray-50 border border-gray-200 rounded-xl px-2 py-2 text-center">
                  <Hash className="h-4 w-4 text-gray-400 mb-0.5" />
                  <p className="text-[9px] font-semibold text-gray-400 uppercase tracking-widest leading-none mb-0.5">Parcela</p>
                  <p className="text-gray-700 font-bold text-sm leading-tight">
                    {data.parcela}{data.parcelaTotal ? `/${data.parcelaTotal}` : ""}
                  </p>
                </div>
              )}
            </div>

            {/* QR Code */}
            <div className="flex flex-col items-center gap-1.5">
              <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest self-start">QR Code PIX</p>
              <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                <QRCodeSVG value={data.pixCode} size={168} />
              </div>
              <p className="text-[11px] text-gray-400">Ou use o código abaixo para pagar</p>
            </div>

            {/* Código copia e cola */}
            <div>
              <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1">Código Copia e Cola</p>
              <div
                className="bg-gray-50 border border-gray-200 rounded-xl p-2.5 cursor-pointer active:bg-gray-100 transition-colors"
                onClick={copiar}
              >
                <p className="text-[11px] text-gray-500 font-mono break-all leading-relaxed select-all">
                  {data.pixCode}
                </p>
              </div>
              <p className="text-center text-[11px] text-gray-400 mt-1">Toque no código para selecioná-lo</p>
            </div>

            {/* Botão copiar — grande e fácil de tocar no celular */}
            <button
              onClick={copiar}
              className={[
                "w-full flex items-center justify-center gap-2 rounded-xl font-bold text-base py-3.5 transition-all active:scale-95 shadow-sm",
                copied
                  ? "bg-green-100 text-green-700 border-2 border-green-300"
                  : "bg-green-600 hover:bg-green-700 active:bg-green-800 text-white",
              ].join(" ")}
            >
              {copied
                ? <><CheckCircle2 className="h-5 w-5" /> Código copiado!</>
                : <><Copy className="h-5 w-5" /> Copiar código PIX</>
              }
            </button>

            <p className="text-center text-xs text-gray-400 leading-relaxed">
              Abra seu banco → <strong className="text-gray-500">PIX</strong> → <strong className="text-gray-500">Pix Copia e Cola</strong> → cole o código
            </p>
          </div>
        </div>

        <p className="mt-6 text-[11px] text-gray-400 tracking-wide">Gerado com CobraWhats</p>
      </main>
    </div>
  );
}
