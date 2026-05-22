export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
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
