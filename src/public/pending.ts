import { useEffect, useState } from 'react';
import type { QuickReportKind } from '../types/quickReports';
import { SendError, sendReport } from './submit';
import {
  changePending, deletePending, insertPending, insertReceipt, noteSeen, pendingMetadata,
  pendingSnapshot, readPendingRecord, REJECTED, TOO_BIG, type PendingReport,
} from './pendingStorage';
import { askState, receiptOf, type Receipt } from './tracking';

export type { PendingReport } from './pendingStorage';

const CHANGED = 'ayudaec-pendientes';
const RETRY_MS = 30_000;
const CHECK_MS = 5 * 60_000;
const changed = () => window.dispatchEvent(new Event(CHANGED));
let sending = false;
let storageError = false;
let active: Promise<void> | undefined;

function storageFailed(): void { storageError = true; changed(); }

export async function removePending(key: string): Promise<void> {
  try { await deletePending(key); storageError = false; changed(); }
  catch (error) { storageFailed(); throw error; }
}

async function keep(insert: Promise<void>): Promise<void> {
  // Pide al navegador no borrar esta copia si le falta espacio. Puede negarse, y se guarda igual.
  void globalThis.navigator?.storage?.persist?.().catch(() => {});
  await insert;
  storageError = false;
  changed();
}

export const savePending = (kind: QuickReportKind, key: string, payload: Record<string, unknown>) => keep(insertPending(kind, key, payload));
export const saveReceipt = (kind: QuickReportKind, key: string, sent: Receipt) => keep(insertReceipt(kind, key, sent));

export async function readPending(key: string): Promise<Record<string, unknown>> {
  try { return (await readPendingRecord(key)).payload; }
  catch (error) { changed(); throw error; }
}

async function sendOne(key: string): Promise<void> {
  const { item, payload } = await readPendingRecord(key);
  try {
    const result = await sendReport(payload, () => {});
    await changePending(item, { ...pendingMetadata(item), sent: receiptOf(payload, result) });
  } catch (error) {
    if (!(error instanceof SendError)) throw error;
    if (!error.retry) await changePending(item, { ...item, error: error.tooBig ? TOO_BIG : REJECTED });
  }
}

const waiting = (item: PendingReport) => !item.sent && !item.error;

async function sendAll(): Promise<void> {
  const snapshot = await pendingSnapshot();
  storageError = snapshot.storageError;
  let failure: unknown;
  for (const { key } of snapshot.items.filter(waiting)) {
    // Uno que falla no detiene a los demás. El que no se pudo abrir ya queda marcado en la lista.
    try { await sendOne(key); }
    catch (error) { if (!(error instanceof DOMException && error.name === 'DataError')) failure ??= error; }
  }
  if (failure) throw failure;
}

/** Envía lo que espera. Repetir es seguro: el servidor reconoce la clave y no lo duplica. */
export function sendPending(): Promise<void> {
  if (active) return active;
  sending = true;
  changed();
  active = sendAll().catch((error) => { storageFailed(); throw error; }).finally(() => {
    active = undefined;
    sending = false;
    changed();
  });
  return active;
}

let checking: Promise<void> | undefined;

/** Pregunta el estado de lo que ya llegó. Sin `all`, solo de lo que lleva cinco minutos sin consultarse. */
export function checkStates(items: PendingReport[], all: boolean): Promise<void> {
  checking ??= Promise.all(items.map(async ({ key, sent }) => {
    if (!sent?.tracking_key) return;
    if (!all && sent.seen && Math.abs(Date.now() - Date.parse(sent.seen.at)) < CHECK_MS) return;
    try {
      const state = await askState(sent.id, sent.tracking_key);
      await noteSeen(key, { at: new Date().toISOString(), state });
      changed();
    } catch { /* Queda lo último que se supo, con su hora. Se vuelve a intentar solo. */ }
  })).then(() => { checking = undefined; });
  return checking;
}

interface PendingState {
  items: PendingReport[];
  sending: boolean;
  storageError: boolean;
  loaded: boolean;
}

export function usePending(): PendingState {
  const [state, setState] = useState<PendingState>({ items: [], sending: false, storageError: false, loaded: false });
  useEffect(() => {
    let alive = true;
    let reading = 0;
    const read = async () => {
      const request = ++reading;
      try {
        const snapshot = await pendingSnapshot();
        if (alive && request === reading) {
          setState({ items: snapshot.items, sending, storageError: storageError || snapshot.storageError, loaded: true });
        }
        return snapshot.items;
      } catch {
        if (alive && request === reading) setState((current) => ({ ...current, sending, storageError: true, loaded: true }));
        return [];
      }
    };
    const refresh = async (all: boolean) => {
      const items = await read();
      if (!alive || document.hidden || !navigator.onLine) return;
      if (items.some(waiting)) void sendPending().catch(() => {});
      void checkStates(items, all);
    };
    const retry = () => void refresh(true);
    window.addEventListener(CHANGED, read);
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', retry);
    const timer = window.setInterval(() => void refresh(false), RETRY_MS);
    retry();
    return () => {
      alive = false;
      window.removeEventListener(CHANGED, read);
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', retry);
      window.clearInterval(timer);
    };
  }, []);
  return state;
}
