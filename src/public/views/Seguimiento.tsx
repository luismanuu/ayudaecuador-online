import { useRef, useState, type FormEvent } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, Call911, Field, Notice } from '../design/ui';
import RequestStatus from '../RequestStatus';
import { askState, readCode, readKey, type Receipt } from '../tracking';

/** Para quien no tiene el pedido en su teléfono. No guarda nada: ni el código, ni la clave, ni la respuesta. */
export default function Seguimiento() {
  const [code, setCode] = useState('');
  const [key, setKey] = useState('');
  const [errors, setErrors] = useState<{ code?: string; key?: string }>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(Pick<Receipt, 'seen'> & { id: string }) | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const id = readCode(code);
    const tracking_key = readKey(key);
    setResult(null);
    setErrors({
      ...(!id && { code: 'Revisa el código: empieza con AY y tiene 8 letras o números más.' }),
      ...(!tracking_key && { key: 'Revisa la clave: tiene 16 letras o números.' }),
    });
    if (!id || !tracking_key) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setBusy(true);
    const state = await askState(id, tracking_key).catch(() => undefined);
    setResult({ id, seen: state === undefined ? undefined : { at: new Date().toISOString(), state } });
    setBusy(false);
  };

  return (
    <div className="pub-stack pub-stack--loose pub-prose">
      <h1 className="pub-h1" tabIndex={-1}>Consultar un pedido</h1>
      <div className="pub-stack">
        <p>Si lo enviaste desde este teléfono, el estado sale arriba, sin escribir nada. Usa esta página para un pedido enviado desde otro teléfono.</p>
        <p>El código y la clave salen allí en «Ver desde otro teléfono». Los pedidos de antes de que existiera esta consulta no tienen clave: su estado no se puede ver aquí.</p>
      </div>
      <form className="pub-stack" ref={form} onSubmit={(e) => void ask(e)} noValidate>
        <Field label="Código" hint="Por ejemplo: AY-1A2B3C4D." error={errors.code}>
          {(props) => <input {...props} className="pub-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} />}
        </Field>
        <Field label="Clave" hint="16 letras y números. Los guiones no importan." error={errors.key}>
          {(props) => <input {...props} className="pub-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} value={key} onChange={(e) => setKey(e.target.value)} />}
        </Field>
        <Button type="submit" busy={busy}>{busy ? 'Consultando…' : 'Consultar'}</Button>
      </form>
      <div role="status">
        {result && (result.seen?.state ? (
          <Notice tone="info" title={`Pedido ${result.id}`}><RequestStatus seen={result.seen} /></Notice>
        ) : result.seen ? (
          <Notice tone="warn" icon={TriangleAlert} title="No encontramos ese pedido">
            <p>Revisa el código y la clave. Si están bien, el equipo pudo archivarlo o borrarlo. Si todavía necesitas ayuda, haz un pedido nuevo.</p>
          </Notice>
        ) : (
          <Notice tone="warn" icon={TriangleAlert} title="No pudimos consultar">
            <p>Revisa tu señal y vuelve a intentarlo en un momento.</p>
          </Notice>
        ))}
      </div>
      <div className="pub-stack">
        <p><strong>Si hay peligro, llama ahora al 911.</strong> Esta consulta no avisa al ECU 911.</p>
        <div><Call911 /></div>
      </div>
    </div>
  );
}
