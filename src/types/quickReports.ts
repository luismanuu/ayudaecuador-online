export type QuickReportKind = 'ayuda' | 'reporte';
export type QuickReportStatus = 'nuevo' | 'en_atencion' | 'resuelto';

export const QUICK_TOPICS: Record<QuickReportKind, { id: string; label: string }[]> = {
  ayuda: [
    { id: 'rescate', label: 'Rescate o evacuación' },
    { id: 'agua_comida', label: 'Agua o comida' },
    { id: 'medicina', label: 'Medicinas o salud' },
    { id: 'albergue', label: 'Un lugar donde dormir' },
    { id: 'otra_ayuda', label: 'Otra cosa' },
  ],
  reporte: [
    { id: 'via_cerrada', label: 'Vía cerrada' },
    { id: 'inundacion', label: 'Inundación' },
    { id: 'deslizamiento', label: 'Deslizamiento' },
    { id: 'puente', label: 'Puente dañado' },
    { id: 'edificio', label: 'Casa o edificio dañado' },
    { id: 'otro_reporte', label: 'Otra cosa' },
  ],
};

export const MAX_PHOTOS = 3;

/** Lo único que ve quien consulta su pedido con el código y la clave. */
export interface RequestState { status: QuickReportStatus; changed_at: string }

/** Clave para consultar un pedido: 80 bits al azar. Sin I, O, 0 ni 1, que se confunden al copiarla a mano. */
export const TRACKING_KEY = /^[A-HJ-NP-Z2-9]{16}$/;

/** Solo lo ven coordinación y administración. Nunca sale en rutas públicas. */
export interface QuickReport {
  id: string;
  idempotency_key: string | null;
  kind: QuickReportKind;
  topic: string;
  details: string;
  phone: string;
  province: string;
  place: string;
  latitude: number | null;
  longitude: number | null;
  photos: { key: string; type: string }[];
  status: QuickReportStatus;
  published_code: string | null;
  created_at: string;
  /** Cuándo se escribió, si esperó sin señal en el teléfono. */
  written_at?: string;
  updated_at: string;
  /** Aviso de privacidad que aceptó al enviar. */
  consent?: { version: string; accepted_at: string };
  /** Archivado: sale de la bandeja, pero se conserva. */
  archived_at?: string | null;
  history?: { at: string; by: string; action: QuickReportStatus | 'archivado' | 'recuperado' | 'a_revision' }[];
}

export function topicLabel(kind: QuickReportKind, topic: string): string {
  return QUICK_TOPICS[kind].find((t) => t.id === topic)?.label ?? topic;
}
