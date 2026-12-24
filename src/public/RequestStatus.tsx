import { useState } from 'react';
import { CircleCheck, Clock, Inbox, Share2, type LucideIcon } from 'lucide-react';
import type { QuickReportStatus } from '../types/quickReports';
import { Button } from './design/ui';
import { showKey, type Receipt } from './tracking';

const when = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const STATUS: Record<QuickReportStatus, { label: string; icon: LucideIcon }> = {
  nuevo: { label: 'Recibido', icon: Inbox },
  en_atencion: { label: 'En atención', icon: Clock },
  resuelto: { label: 'Resuelto', icon: CircleCheck },
};

/** El estado de un pedido, siempre con su hora y con lo que no significa. */
export default function RequestStatus({ seen }: Pick<Receipt, 'seen'>) {
  const state = seen?.state;
  const shown = state && STATUS[state.status];
  return (
    <>
      {shown ? (
        <>
          <p className="pub-status"><shown.icon size={24} strokeWidth={2.25} aria-hidden="true" /> Estado: {shown.label}</p>
          <p>Último cambio: {when.format(new Date(state.changed_at))}.</p>
        </>
      ) : (
        <p>{seen
          ? 'Ya no podemos mostrar el estado de este pedido. El equipo pudo archivarlo o borrarlo.'
          : 'Todavía no pudimos consultar el estado. Lo intentaremos cuando haya señal.'}</p>
      )}
      {seen && (!state || state.status === 'resuelto') && <p>Si todavía necesitas ayuda, haz un pedido nuevo.</p>}
      <p>{shown && 'El estado lo pone el equipo. No significa que la ayuda va en camino. '}Si hay peligro, llama al 911.</p>
      {/* Cambia en cada consulta: un lector de pantalla no debe repetirlo. */}
      {seen && <p className="pub-hint" aria-live="off">Lo consultamos el {when.format(new Date(seen.at))}.</p>}
    </>
  );
}

/** El código y la clave a la vista, para consultar desde otro teléfono. */
export function PassKey({ id, tracking_key }: { id: string; tracking_key: string }) {
  const [result, setResult] = useState('');
  const canShare = typeof navigator.share === 'function';
  const pass = async () => {
    const text = `Consulta mi pedido de ayuda en ${window.location.origin}/#seguimiento\nCódigo: ${id}\nClave: ${showKey(tracking_key)}`;
    try {
      if (canShare) await navigator.share({ text });
      else await navigator.clipboard.writeText(text);
      setResult(canShare ? '' : 'Copiado. Pégalo en un mensaje para quien lo va a consultar.');
    } catch (error) {
      // Cerrar el menú de compartir no es un error.
      if ((error as Error).name !== 'AbortError') setResult('No se pudo. Anota el código y la clave.');
    }
  };
  return (
    <>
      <p>Código: <strong>{id}</strong><br />Clave: <strong>{showKey(tracking_key)}</strong></p>
      <p>Con los dos, otra persona puede ver el estado en <a href="#seguimiento">Consultar un pedido</a>. No verá tu teléfono, tu ubicación ni tus fotos.</p>
      <div><Button variant="quiet" compact icon={Share2} onClick={() => void pass()}>{canShare ? 'Compartir' : 'Copiar'}</Button></div>
      <p role="status">{result}</p>
    </>
  );
}
