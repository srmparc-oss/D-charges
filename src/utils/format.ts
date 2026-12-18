import { Timestamp } from 'firebase/firestore';

export const DEFAULT_COMPANY_LOGO = '/assets/aistudio/logo_srm_fm_40f56619.png';
export const DEFAULT_COMPANY_NAME = 'Société Régionale Multiservices Fès - Meknès SA';

export function clampStr(val: unknown, maxLen: number): string {
  if (val === null || val === undefined) return '';
  return String(val).trim().slice(0, maxLen);
}

export function generateId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateFR(input?: string | Date | Timestamp | null): string {
  if (!input) return '—';
  let date: Date | null = null;
  if (input instanceof Timestamp) {
    date = input.toDate();
  } else if (input instanceof Date) {
    date = input;
  } else if (typeof input === 'string') {
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(input.trim());
    if (isoMatch) {
      return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    }
    const frMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input.trim());
    if (frMatch) return input.trim();
    const parsed = new Date(input);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTimeFR(input?: string | Date | Timestamp | null): string {
  if (!input) return '—';
  const date = input instanceof Timestamp ? input.toDate() : input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return '—';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} à ${hh}:${min}`;
}

export function parseDateToISO(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number' && val > 25000 && val < 80000) {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    const utcValue = utcDays * 86400;
    const d = new Date(utcValue * 1000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  const str = String(val).trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const frMatch = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(str);
  if (frMatch) {
    return `${frMatch[3]}-${frMatch[2].padStart(2, '0')}-${frMatch[1].padStart(2, '0')}`;
  }
  return str;
}

export function formatReceiptNumber(pattern: string, seq: number, opCode?: string): string {
  const year = String(new Date().getFullYear());
  const month = String(new Date().getMonth() + 1).padStart(2, '0');
  const paddedSeq = String(seq).padStart(4, '0');
  let out = (pattern || 'DEC-{ANNEE}-{NUM}')
    .replace(/\{ANNEE\}|\{YYYY\}/gi, year)
    .replace(/\{MOIS\}|\{MM\}/gi, month)
    .replace(/\{NUM\}|\{SEQ\}/gi, paddedSeq)
    .replace(/\{OP\}/gi, opCode || 'OP');
  if (!out.includes(paddedSeq) && !/\{NUM\}|\{SEQ\}/i.test(pattern)) {
    out = `${out}-${paddedSeq}`;
  }
  return clampStr(out, 60);
}

export function formatNumberFR(n: number): string {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(n);
}

export function toMillis(ts?: Timestamp | null): number {
  if (!ts) return 0;
  try {
    return ts.toMillis();
  } catch {
    return 0;
  }
}

export function roundQty(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function paginate<T>(items: T[], page: number, pageSize: number): {
  rows: T[];
  totalPages: number;
  currentPage: number;
} {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const start = (currentPage - 1) * pageSize;
  return {
    rows: items.slice(start, start + pageSize),
    totalPages,
    currentPage,
  };
}
