import { useEffect, type ReactNode } from 'react';
import type { Status, Vehicle } from '@open-autolog/shared';

/** A dialog for forms. It closes with its buttons or Escape, not by clicking outside, so typing is never lost by accident. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onClose]);
  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const STATUS_MARK: Record<Status, string> = { ok: '✓', soon: '◷', expired: '!', missing: '?' };

/** Colour, a mark and words together, so the status never depends on colour alone. */
export function StatusPill({ status, text }: { status: Status; text: string }) {
  return (
    <span className={'pill ' + status}>
      <span aria-hidden>{STATUS_MARK[status]}</span> {text}
    </span>
  );
}

export function describeDays(status: Status, daysLeft: number | null): string {
  if (status === 'missing' || daysLeft == null) return 'Not added';
  if (daysLeft < 0) return daysLeft === -1 ? 'Expired yesterday' : 'Expired ' + -daysLeft + ' days ago';
  if (daysLeft === 0) return 'Expires today';
  if (daysLeft === 1) return 'Expires tomorrow';
  if (status === 'soon') return daysLeft + ' days left';
  return daysLeft > 60 ? Math.round(daysLeft / 30) + ' months left' : daysLeft + ' days left';
}

export function vehicleSubtitle(v: Vehicle): string {
  const full = [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ');
  // When the name is just the year, make and model, only the rest is worth repeating.
  return full.startsWith(v.name) ? full.slice(v.name.length).trim() : full;
}

/** "2027-03-09" as a readable local date. */
export function formatDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(cents / 100);
  } catch {
    return (cents / 100).toFixed(2) + ' ' + currency;
  }
}

/** "45", "45.5" or "1,234.56" to cents; null when empty or not a number. */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[^0-9.]/g, '');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export function parseWhole(text: string): number | null {
  const clean = text.replace(/[^0-9]/g, '');
  return clean ? Number(clean) : null;
}

export const formatNumber = (n: number) => n.toLocaleString();
