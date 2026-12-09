// Herramientas y actualizaciones sin tocar el sistema: los programas y la red se simulan.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const available = new Set();
const ran = [];
require.cache[require.resolve('../lib/exec')] = {
  exports: {
    run: async (cmd, args) => {
      ran.push([cmd, ...args]);
      const ok = available.has(cmd);
      return { ok, code: ok ? 0 : 1, stdout: ok ? `${cmd} version 1\n` : '', stderr: ok ? '' : 'no encontrado' };
    },
  },
};
const tools = require('../lib/tools');
const updater = require('../lib/updater');

beforeEach(() => {
  available.clear();
  ran.length = 0;
});

test('con git y gh en el sistema, usa el gh del sistema', async () => {
  available.add('git').add('gh');
  assert.deepEqual(await tools.status(), { git: true, gh: true, ghSource: 'system' });
  assert.equal(tools.gh(), 'gh');
});

test('sin gh ni copia dentro de la app, lo dice', async () => {
  available.add('git');
  const st = await tools.status();
  assert.equal(st.gh, false);
  assert.equal(st.ghSource, null);
});

test('sin winget no intenta instalar Git y explica qué hacer', async () => {
  await assert.rejects(tools.installGit(), /no tiene winget.*git-scm\.com/s);
  assert.deepEqual(ran, [['winget', '--version']]);
});

test('si winget no consigue instalar Git, enseña las últimas líneas de su salida', async () => {
  available.add('winget');
  await assert.rejects(tools.installGit(), /No se pudo instalar Git/);
  assert.ok(ran.some((c) => c[0] === 'winget' && c.includes('Git.Git') && c.includes('--silent')));
});

// ── Actualizaciones ──
const release = (over = {}) => ({
  tag_name: 'v0.6.0',
  assets: [
    { name: 'notas.txt', browser_download_url: 'n' },
    { name: 'GitHubSwapSetup.EXE', browser_download_url: 'https://example.com/setup.exe', digest: 'sha256:' + 'a'.repeat(64) },
  ],
  ...over,
});
const respond = (status, body) => { global.fetch = async () => ({ ok: status < 400, status, json: async () => body, arrayBuffer: async () => body }) };

test('avisa de una versión nueva con su instalador y su huella', async () => {
  respond(200, release());
  assert.deepEqual(await updater.check('0.5.11'), { version: '0.6.0', url: 'https://example.com/setup.exe', sha256: 'a'.repeat(64) });
});

test('no avisa si ya está al día, si no hay instalador o si GitHub falla', async () => {
  respond(200, release());
  assert.equal(await updater.check('0.6.0'), null);
  respond(200, release({ assets: [{ name: 'notas.txt' }] }));
  assert.equal(await updater.check('0.1.0'), null);
  respond(200, release({ assets: undefined }));
  assert.equal(await updater.check('0.1.0'), null);
  respond(403, {});
  assert.equal(await updater.check('0.1.0'), null);
});

test('no instala una descarga fallida ni una que no coincide con la publicada', async () => {
  respond(500, null);
  await assert.rejects(updater.install({ url: 'u', sha256: 'a'.repeat(64) }), /No se pudo descargar/);
  const file = new TextEncoder().encode('instalador manipulado').buffer;
  respond(200, file);
  const good = crypto.createHash('sha256').update(Buffer.from('instalador original')).digest('hex');
  await assert.rejects(updater.install({ url: 'u', sha256: good }), /no coincide/);
  await assert.rejects(updater.install({ url: 'u', sha256: null }), /no coincide/);
});
