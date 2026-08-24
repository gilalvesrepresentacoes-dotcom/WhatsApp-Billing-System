export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

export function formatReemissaoToast({
  valorAnterior,
  valorNovo,
  deltaValor,
}: {
  valorAnterior: number | null;
  valorNovo: number;
  deltaValor: number | null;
}): {
  title: string;
  description?: string;
  variant?: "default" | "destructive";
} {
  if (valorAnterior === null) {
    return {
      title: `Boleto reemitido com novo valor ${formatCurrency(valorNovo)}`,
    };
  }

  if (deltaValor === 0 || deltaValor === null) {
    return {
      title: "Boleto reemitido com sucesso",
      description: `Novo valor ${formatCurrency(valorNovo)} (mesmo valor do boleto anterior)`,
    };
  }

  const sinal = deltaValor > 0 ? "+" : "-";
  return {
    title: `Boleto reemitido — novo valor ${formatCurrency(valorNovo)}`,
    description: `Anterior ${formatCurrency(valorAnterior)} (Δ ${sinal}${formatCurrency(Math.abs(deltaValor))})`,
    variant: "destructive",
  };
}

type AvisoReemissao = ReturnType<typeof formatReemissaoToast>;

export function formatReemissaoLoteToast(
  reemissoes: Array<{ id: number; aviso: AvisoReemissao }>,
): AvisoReemissao & { title: string; description: string } {
  const plural = reemissoes.length > 1;
  return {
    title: `${reemissoes.length} boleto${plural ? "s" : ""} reemitido${plural ? "s" : ""}`,
    description: reemissoes
      .map(({ id, aviso }) => `Fatura #${id}: ${aviso.title}${aviso.description ? ` — ${aviso.description}` : ""}`)
      .join("\n"),
    variant: reemissoes.some(({ aviso }) => aviso.variant === "destructive") ? "destructive" : undefined,
  };
}

export function formatDate(dateString: string): string {
  // Datas sem componente de hora (YYYY-MM-DD) são interpretadas como meia-noite UTC pelo browser,
  // o que em UTC-3 exibiria o dia anterior. Adicionamos T12:00:00 (meio-dia local) para evitar isso.
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(dateString)
    ? dateString + "T12:00:00"
    : dateString;
  return new Intl.DateTimeFormat('pt-BR').format(new Date(normalized));
}

export function formatDateTime(dateString: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(dateString));
}
