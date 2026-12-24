import { TRACKING_KEY, type QuickReportStatus, type RequestState } from '../types/quickReports';
import type { Sent } from './submit';

/** Lo que queda en el teléfono de un envío que ya llegó. */
export interface Receipt {
  id: string;
  no_photos: boolean;
  /** Para consultar el estado. No la tienen los reportes ni los pedidos de antes de que existiera la consulta. */
  tracking_key?: string;
  /** Lo último que respondió el servidor y cuándo. `null`: con esa clave ya no muestra ningún pedido. */
  seen?: { at: string; state: RequestState | null };
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newTrackingKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => ALPHABET[byte % 32]).join('');
/** En grupos de cuatro: así se lee y se dicta mejor. */
export const showKey = (key: string) => key.match(/.{1,4}/g)!.join('-');

/** El código y la clave como los escribe una persona: con espacios, guiones o minúsculas. */
export function readCode(text: string): string | undefined {
  const code = /^AY([0-9A-F]{8})$/.exec(text.replace(/[\s-]/g, '').toUpperCase());
  return code ? `AY-${code[1]}` : undefined;
}
export function readKey(text: string): string | undefined {
  const key = text.replace(/[\s-]/g, '').toUpperCase();
  return TRACKING_KEY.test(key) ? key : undefined;
}

const STATUSES: QuickReportStatus[] = ['nuevo', 'en_atencion', 'resuelto'];
export function readState(value: unknown): RequestState | undefined {
  const { status, changed_at } = (value ?? {}) as Partial<RequestState>;
  return STATUSES.includes(status!) && Number.isFinite(Date.parse(changed_at!)) ? { status: status!, changed_at: changed_at! } : undefined;
}

export function receiptOf(payload: Record<string, unknown>, sent: Sent): Receipt {
  const { tracking_key, photos } = payload;
  return {
    id: sent.id,
    no_photos: Array.isArray(photos) && photos.length > 0 && sent.photos_saved === 0,
    ...(typeof tracking_key === 'string' && { tracking_key }),
    ...(sent.state && { seen: { at: new Date().toISOString(), state: sent.state } }),
  };
}

/** Pregunta el estado. `null`: no hay un pedido con ese código y esa clave. Si no se pudo saber, falla. */
export async function askState(id: string, tracking_key: string): Promise<RequestState | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  try {
    const res = await fetch('/api/v1/quick-reports/status', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, tracking_key }), signal: abort.signal,
    });
    // El portal de un wifi puede responder cualquier cosa: solo cuenta lo que dice el servidor.
    const body = await res.json();
    if (res.status === 404 && typeof body?.error === 'string') return null;
    const state = readState(body);
    if (!state) throw new Error('respuesta inesperada');
    return state;
  } finally {
    clearTimeout(timer);
  }
}
