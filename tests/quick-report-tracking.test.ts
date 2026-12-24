import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { TEST_ADMIN_TOKEN, TEST_CURATOR_TOKEN, curatorTokenHeader, jsonFetch, sha256Hex, startTestServer, type StartedServer } from './helpers.ts';

const admin = curatorTokenHeader(TEST_ADMIN_TOKEN);
const coordinator = curatorTokenHeader(TEST_CURATOR_TOKEN);
const help = {
  kind: 'ayuda', topic: 'agua_comida', phone: '0990000000', province: 'Manabí',
  place: 'Junto a la iglesia', details: 'Dato privado del pedido', photos: [],
};
const KEY = 'ABCDEFGH23456789';
const SECOND = 'ZYXWVUTSRQPN2345';
const REPORT_KEY = 'QQQQWWWWEEEERRRR';

describe('consultar un pedido con su clave', { timeout: 60000 }, () => {
  let server: StartedServer;
  let dir: string;
  let url: string;
  let output = '';
  let caller = 0;
  const start = async () => {
    server = await startTestServer({ UPLOADS_DIR: dir });
    url = `${server.baseUrl}/api/v1/quick-reports`;
    for (const stream of [server.child.stdout, server.child.stderr]) stream?.on('data', (chunk) => { output += chunk; });
  };
  /** Cada consulta llega desde otra conexión: aquí no se prueba el límite. */
  const from = () => ({ 'Content-Type': 'application/json', 'X-Forwarded-For': `10.1.${caller >> 8}.${caller++ & 255}` });
  const post = (body: unknown) => jsonFetch(url, { method: 'POST', headers: from(), body: JSON.stringify(body) });
  const ask = (body: unknown, headers = from()) => jsonFetch(`${url}/status`, { method: 'POST', headers, body: JSON.stringify(body) });
  const patch = (id: string, body: unknown) => jsonFetch(`${url}/${id}`, { method: 'PATCH', headers: coordinator, body: JSON.stringify(body) });
  const create = async (extra: object) => (await post({ ...help, ...extra })).body.id as string;

  before(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-consulta-'));
    await start();
  });
  after(async () => {
    await server?.stop();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('muestra el estado y su último cambio, y nada más', async () => {
    const draft = { ...help, tracking_key: KEY, idempotency_key: 'consulta-1' };
    const created = await post(draft);
    const id = created.body.id as string;
    const { state } = created.body as { state: { status: string; changed_at: string } };
    assert.deepEqual(created.body, { id, photos_saved: 0, state: { status: 'nuevo', changed_at: state.changed_at } });
    assert.ok(Math.abs(Date.now() - Date.parse(state.changed_at)) < 30_000);
    assert.deepEqual((await post(draft)).body, created.body, 'repetir el envío también devuelve el estado');

    const first = await ask({ id, tracking_key: KEY });
    assert.equal(first.res.status, 200);
    assert.deepEqual(first.body, state);
    assert.match(first.res.headers.get('cache-control') ?? '', /no-store/);

    const { report } = (await patch(id, { status: 'en_atencion' })).body as any;
    const attended = { status: 'en_atencion', changed_at: report.history[0].at };
    assert.deepEqual((await ask({ id, tracking_key: KEY })).body, attended);
    // Archivar y recuperar no es un cambio de estado.
    await patch(id, { archived: true });
    await patch(id, { archived: false });
    assert.deepEqual((await ask({ id, tracking_key: KEY })).body, attended);

    await server.stop();
    await start();
    assert.deepEqual((await ask({ id, tracking_key: KEY })).body, attended, 'sigue igual después de reiniciar');
  });

  // Todas las combinaciones de códigos y claves: solo valen las dos correctas, y ningún fallo se distingue de otro.
  it('sin la clave correcta responde siempre lo mismo', async () => {
    const live = await create({ tracking_key: KEY, idempotency_key: 'con-clave' });
    const other = await create({ tracking_key: SECOND });
    const old = await create({ idempotency_key: 'sin-clave' });
    const badKey = await create({ tracking_key: 'corta' });
    const report = await create({ kind: 'reporte', topic: 'via_cerrada', tracking_key: REPORT_KEY });
    const archived = await create({ tracking_key: KEY });
    const erased = await create({ tracking_key: KEY });
    await patch(archived, { archived: true });
    await patch(erased, { archived: true });
    assert.equal((await fetch(`${url}/${erased}`, { method: 'DELETE', headers: admin })).status, 204);
    // Volver a enviar lo mismo sin la clave, o con otra, no enseña el estado ni cambia la clave.
    for (const [id, idempotency_key, tracking_key] of [[old, 'sin-clave', KEY], [live, 'con-clave', SECOND], [live, 'con-clave', undefined]]) {
      assert.deepEqual((await post({ ...help, idempotency_key, tracking_key })).body, { id, photos_saved: 0 });
    }

    const right = new Map([[live, KEY], [other, SECOND]]);
    const ids: unknown[] = [
      live, other, old, badKey, report, archived, erased, live.toLowerCase(), 'AY-00000000', 'AY-', '', ' ', '__proto__', 'constructor',
      '../reports', 'ñ'.repeat(50), 'A'.repeat(5000), 0, 1e21, true, null, undefined, [], [live], {}, { id: live },
    ];
    const keys: unknown[] = [
      KEY, SECOND, REPORT_KEY, KEY.toLowerCase(), `${KEY} `, KEY.slice(1), `${KEY}A`, `B${KEY.slice(1)}`, `${KEY.slice(0, -1)}8`, '0'.repeat(16),
      '0'.repeat(64), sha256Hex(KEY), 'corta', '', 'Ñ'.repeat(16), 'A'.repeat(5000), 0, true, null, undefined, [], [KEY], {}, { key: KEY },
    ];
    // La clave buena con un solo carácter cambiado, en cada posición.
    for (let i = 0; i < KEY.length; i++) keys.push(`${KEY.slice(0, i)}${KEY[i] === 'M' ? 'N' : 'M'}${KEY.slice(i + 1)}`);
    const visible = (res: Response) => JSON.stringify([res.status, ...[...res.headers].filter(([name]) => name !== 'date')]);
    const refusals = new Map<string, string>();
    let accepted = 0;
    for (const id of ids) for (const tracking_key of keys) {
      const { res, body } = await ask({ id, tracking_key });
      const what = JSON.stringify([id, tracking_key]).slice(0, 200);
      if (typeof id === 'string' && right.has(id) && right.get(id) === tracking_key) {
        assert.equal(res.status, 200, what);
        assert.deepEqual(Object.keys(body).sort(), ['changed_at', 'status'], what);
        accepted++;
        continue;
      }
      assert.equal(res.status, 404, what);
      refusals.set(visible(res) + JSON.stringify(body), what);
    }
    assert.equal(accepted, 2);
    assert.equal(refusals.size, 1, `respuestas que se distinguen: ${JSON.stringify([...refusals])}`);
    for (const body of [null, [], 'texto', 7]) assert.equal((await ask(body)).res.status, body === null || typeof body !== 'object' ? 400 : 404);
    await patch(archived, { archived: false });
    assert.equal((await ask({ id: archived, tracking_key: KEY })).res.status, 200, 'al recuperarlo se vuelve a ver');
  });

  it('ni la clave ni su huella salen del servidor', async () => {
    const id = await create({ tracking_key: KEY, idempotency_key: 'huella' });
    await ask({ id, tracking_key: KEY });
    await ask({ id, tracking_key: SECOND });
    const answers = [
      await jsonFetch(url, { headers: admin }), await jsonFetch(url, { headers: coordinator }), await jsonFetch(`${url}/summary`, { headers: admin }),
      await patch(id, { status: 'resuelto' }), await patch(id, { archived: true }), await patch(id, { archived: false }),
      await jsonFetch(`${server.baseUrl}/api/v1/intake?include_discarded=true`),
    ];
    assert.ok(JSON.stringify(answers[0].body).includes(id), 'la lista sí trae el pedido');
    const leaks = /tracking|ABCDEFGH23456789/i;
    for (const { res, body } of answers) {
      assert.equal(res.status, 200);
      assert.doesNotMatch(JSON.stringify(body), leaks);
      assert.equal(JSON.stringify(body).includes(sha256Hex(KEY)), false);
    }
    assert.doesNotMatch(output, leaks);
    const saved = await fs.readFile(path.join(dir, 'reports', `${id}.json`), 'utf8');
    assert.equal(saved.includes(KEY), false, 'en el disco queda la huella, no la clave');
  });

  it('limita las consultas sin gastar el límite de los pedidos', async () => {
    const id = await create({ tracking_key: KEY });
    const shelter = { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.9.9' };
    const answers: number[] = [];
    for (let i = 0; i < 130; i++) answers.push((await ask({ id, tracking_key: i % 2 ? KEY : SECOND }, shelter)).res.status);
    assert.equal(answers.filter((status) => status !== 429).length, 60);
    assert.ok(answers.slice(60).every((status) => status === 429));
    const res = await fetch(url, { method: 'POST', headers: shelter, body: JSON.stringify(help) });
    assert.equal(res.status, 201, 'desde la misma conexión todavía se puede pedir ayuda');
  });

  it('si no puede leer los pedidos, no dice que no existen', async () => {
    const broken = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-consulta-'));
    await fs.writeFile(path.join(broken, 'reports'), 'no es una carpeta');
    const other = await startTestServer({ UPLOADS_DIR: broken });
    try {
      const { res } = await jsonFetch(`${other.baseUrl}/api/v1/quick-reports/status`, {
        method: 'POST', headers: from(), body: JSON.stringify({ id: 'AY-00000000', tracking_key: KEY }),
      });
      assert.equal(res.status, 503);
    } finally {
      await other.stop();
      await fs.rm(broken, { recursive: true, force: true });
    }
  });
});
