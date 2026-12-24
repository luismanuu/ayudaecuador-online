import { useState } from 'react';
import { Check, Clock, TriangleAlert } from 'lucide-react';
import { Button, Notice } from './design/ui';
import PendingCopy, { forget } from './PendingCopy';
import RequestStatus, { PassKey } from './RequestStatus';
import type { Receipt } from './tracking';
import { saveDraft } from './views/ReportForm';
import { readPending, sendPending, usePending, type PendingReport } from './pending';

const when = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Lo que ya llegó. Con la clave guardada, el estado se ve sin escribir nada. */
function Arrived({ item, sent, name }: { item: PendingReport; sent: Receipt; name: string }) {
  const [open, setOpen] = useState<'pasar' | 'quitar' | null>(null);
  const { id, tracking_key } = sent;
  return (
    <Notice tone="success" icon={Check} title={`Tu ${name} ya llegó`} live="status">
      <p>Tu código: <strong>{id}</strong>. Anótalo.</p>
      {sent.no_photos && <p>Las fotos no se guardaron. Lo que escribiste sí llegó.</p>}
      {tracking_key ? <RequestStatus seen={sent.seen} />
        : item.kind === 'ayuda' && <p>Es de antes de que se pudiera consultar el estado. El equipo lo recibió, pero aquí no podemos mostrar cómo va.</p>}
      {open === 'quitar' ? (
        <>
          <p>Si lo quitas, este teléfono borra el código y la clave, y deja de mostrar el estado.</p>
          <div className="pub-pair">
            <Button variant="quiet" compact onClick={() => forget(item.key)}>Sí, quitar</Button>
            <Button variant="quiet" compact onClick={() => setOpen(null)}>No quitar</Button>
          </div>
        </>
      ) : (
        <div className="pub-pair">
          {tracking_key && (
            <Button variant="quiet" compact aria-expanded={open === 'pasar'} onClick={() => setOpen(open ? null : 'pasar')}>Ver desde otro teléfono</Button>
          )}
          <Button variant="quiet" compact onClick={() => (tracking_key ? setOpen('quitar') : forget(item.key))}>Ya lo anoté</Button>
        </div>
      )}
      {open === 'pasar' && tracking_key && <PassKey id={id} tracking_key={tracking_key} />}
    </Notice>
  );
}

function Item({ item, sending }: { item: PendingReport; sending: boolean }) {
  const [failure, setFailure] = useState('');
  const name = item.kind === 'ayuda' ? 'pedido de ayuda' : 'reporte';

  /** Vuelve al formulario con lo escrito. Las fotos hay que elegirlas otra vez. La copia queda hasta que se envíe la corregida. */
  const fix = async () => {
    const p = await readPending(item.key).catch((): Record<string, unknown> => ({}));
    const text = (k: string) => (typeof p[k] === 'string' ? p[k] as string : '');
    const at = typeof p.latitude === 'number' && typeof p.longitude === 'number' ? { lat: p.latitude, lng: p.longitude, accuracy: 0 } : null;
    const draft = {
      topic: text('topic'), province: text('province'), place: text('place'), details: text('details'), phone: text('phone'), at,
      consent: p.lopdp_consent_accepted === true, fixes: item.key,
    };
    if (!draft.topic || !saveDraft(item.kind, draft)) {
      setFailure('No pudimos abrirlo para corregirlo. La copia sigue en este teléfono.');
      return;
    }
    window.location.hash = item.kind === 'ayuda' ? 'ayuda' : 'reportar';
    window.location.reload();
  };

  if (item.sent) return <Arrived item={item} sent={item.sent} name={name} />;
  return (
    <Notice
      tone={item.error ? 'danger' : 'warn'}
      icon={item.error || item.unreadable ? TriangleAlert : Clock}
      title={item.error ? `No se pudo enviar tu ${name}`
        : item.unreadable ? `No pudimos abrir la copia de tu ${name}`
        : `Falta confirmar la entrega de tu ${name}`}
      live="status"
    >
      <p>
        {item.error
          ? `${item.error} Corrígelo y envíalo otra vez. Tendrás que elegir las fotos de nuevo.`
          : item.unreadable
            ? 'No sabemos si llegó. La copia sigue en este teléfono y volveremos a intentarlo. Si todavía hace falta, llena un formulario nuevo y después borra esta copia.'
            : `Una copia quedó en este teléfono el ${when.format(new Date(item.saved_at))}. Se enviará cuando vuelva la señal, con esta página abierta.`}
      </p>
      <PendingCopy id={item.key}>
        {item.error
          ? <Button variant="quiet" compact onClick={() => void fix()}>Corregir</Button>
          : <Button variant="quiet" compact busy={sending} onClick={() => void sendPending().catch(() => {})}>{sending ? 'Enviando…' : 'Enviar ahora'}</Button>}
      </PendingCopy>
      {failure && <p role="alert">{failure}</p>}
    </Notice>
  );
}

/** Lo que espera en el teléfono se ve en todas las páginas: nadie debe creer que ya llegó. `except`: el que la página ya muestra. */
export default function PendingReports({ except }: { except: string }) {
  const { items: all, sending, storageError } = usePending();
  const items = all.filter((i) => i.key !== except);
  if (!items.length && !storageError) return null;
  return (
    <section className="pub-stack" aria-label="Lo que enviaste" style={{ marginBottom: 'var(--pub-s4)' }}>
      {storageError && (
        <Notice tone="warn" title="No pudimos consultar todos los envíos guardados" live="status">
          <p>Revisa el almacenamiento del navegador. Si tienes el sitio abierto en otras pestañas, ciérralas y vuelve a intentarlo.</p>
        </Notice>
      )}
      {items.map((i) => <Item key={i.key} item={i} sending={sending} />)}
    </section>
  );
}
