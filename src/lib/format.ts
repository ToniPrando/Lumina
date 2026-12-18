export function formatCurrency(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(safe);
}

export function formatDateBR(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '—';
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

export function formatMonthBR(yyyyMm: string): string {
  if (!yyyyMm || !/^\d{4}-\d{2}$/.test(yyyyMm)) return yyyyMm;
  const [year, month] = yyyyMm.split('-');
  const months = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ];
  const idx = parseInt(month, 10) - 1;
  return `${months[idx] ?? month}/${year}`;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function clampText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function clampAmount(value: number, min = 0, max = 100000): number {
  if (!Number.isFinite(value)) return min;
  const rounded = Math.round(value * 100) / 100;
  return Math.min(max, Math.max(min, rounded));
}

export function sanitizeReferenceCode(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 5);
}

export function packageLabel(pkg: 'none' | 'individual' | 'kit'): string {
  switch (pkg) {
    case 'individual':
      return 'Foto Individual';
    case 'kit':
      return 'Kit de Fotos';
    default:
      return 'Sem pacote';
  }
}

export function paymentLabel(status: 'pending' | 'paid'): string {
  return status === 'paid' ? 'Pago' : 'Não pago';
}

export function toTimestampDate(ts?: { toDate?: () => Date } | string | null): Date | null {
  if (!ts) return null;
  if (typeof ts === 'string') {
    const parsed = new Date(ts);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof ts.toDate === 'function') {
    return ts.toDate();
  }
  return null;
}

export function toTimestampMillis(ts?: { toMillis?: () => number; toDate?: () => Date } | string | null): number {
  if (!ts) return 0;
  if (typeof ts === 'string') {
    const ms = Date.parse(ts);
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  if (typeof ts.toDate === 'function') {
    return ts.toDate().getTime();
  }
  return 0;
}

export function toTimestampIso(ts?: { toDate?: () => Date } | string | null): string | null {
  const dt = toTimestampDate(ts);
  return dt ? dt.toISOString() : null;
}
