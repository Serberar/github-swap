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

test('sin gh ni copia dentro de la app, lo dice', async (t) => {
  t.mock.method(require('node:fs'), 'existsSync', () => false); // tras compilar hay una copia en vendor/
  available.add('git');
  const st = await tools.status();
  assert.equal(st.gh, false);
  assert.equal(st.ghSource, null);
});

test('sin winget no intenta instalar Git y explica qué hacer', async () => {
  await assert.rejects(tools.installGit('win32'), /no tiene winget.*git-scm\.com/s);
  assert.deepEqual(ran, [['winget', '--version']]);
});

test('si winget no consigue instalar Git, enseña las últimas líneas de su salida', async () => {
  available.add('winget');
  await assert.rejects(tools.installGit('win32'), /No se pudo instalar Git/);
  assert.ok(ran.some((c) => c[0] === 'winget' && c.includes('Git.Git') && c.includes('--silent')));
});

// ── Actualizaciones ──
const release = (over = {}) => ({
  tag_name: 'v0.6.0',
  assets: [
    { name: 'notas.txt', browser_download_url: 'n' },
    { name: 'github-swap_0.6.0_amd64.deb', browser_download_url: 'https://example.com/app.deb', digest: 'sha256:' + 'b'.repeat(64) },
    { name: 'GitHubSwapSetup.EXE', browser_download_url: 'https://example.com/setup.exe', digest: 'sha256:' + 'a'.repeat(64) },
  ],
  ...over,
});
const respond = (status, body) => { global.fetch = async () => ({ ok: status < 400, status, json: async () => body, arrayBuffer: async () => body }) };

test('avisa de una versión nueva con su instalador y su huella', async () => {
  respond(200, release());
  assert.deepEqual(await updater.check('0.5.11', 'win32'), { version: '0.6.0', url: 'https://example.com/setup.exe', sha256: 'a'.repeat(64) });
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

// ── Linux ──
test('en Linux avisa del .deb de su arquitectura, nunca del .exe', async () => {
  respond(200, release());
  assert.deepEqual(await updater.check('0.5.11', 'linux', 'x64'), { version: '0.6.0', url: 'https://example.com/app.deb', sha256: 'b'.repeat(64) });
  assert.equal(await updater.check('0.5.11', 'linux', 'arm64'), null);
});

test('en Linux instala el .deb con apt, pide reabrir y no deja el archivo', async () => {
  const file = Buffer.from('paquete');
  const sha256 = crypto.createHash('sha256').update(file).digest('hex');
  respond(200, file);
  available.add('pkexec');
  assert.equal(await updater.install({ url: 'u', sha256 }, 'linux'), true);
  assert.deepEqual(ran[0].slice(0, 4), ['pkexec', 'apt-get', 'install', '-y']);
  assert.equal(require('node:fs').existsSync(ran[0].at(-1)), false);
  available.clear();
  await assert.rejects(updater.install({ url: 'u', sha256 }, 'linux'), /No se pudo instalar/);
});

test('en Linux instala Git con apt y, si no puede, dice cómo', async () => {
  await assert.rejects(tools.installGit('linux'), /sudo apt install git/);
  assert.deepEqual(ran[0].slice(0, 3), ['pkexec', 'apt-get', 'install']);
});
