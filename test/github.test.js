// API de GitHub sin red: `gh` y fetch se sustituyen por dobles que anotan cada llamada.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const ghCalls = [];
let tokenFor = (user) => (user === 'ana' ? 'tok-ana' : null);
require.cache[require.resolve('../lib/exec')] = {
  exports: {
    run: async (cmd, args) => {
      ghCalls.push([cmd, ...args]);
      if (args[1] === 'token') {
        const t = tokenFor(args[args.indexOf('--user') + 1]);
        return { ok: Boolean(t), code: t ? 0 : 1, stdout: t ? `${t}\n` : '', stderr: '' };
      }
      return { ok: false, code: 1, stdout: '', stderr: '' };
    },
  },
};
const github = require('../lib/github');

let calls;
let routes;
beforeEach(() => {
  calls = [];
  routes = {};
  ghCalls.length = 0;
  tokenFor = (user) => (user === 'ana' ? 'tok-ana' : null);
  global.fetch = async (url, init = {}) => {
    const key = `${init.method} ${url.replace('https://api.github.com', '')}`;
    calls.push({ key, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const route = Object.entries(routes).find(([pattern]) => key === pattern || key.startsWith(pattern + '?'));
    const [status, data] = route ? route[1] : [404, { message: 'Not Found' }];
    return { ok: status < 400, status, json: async () => (typeof data === 'function' ? data() : data) };
  };
});

const repo = (over = {}) => ({
  full_name: 'ana/web', name: 'web', owner: { login: 'ana' }, private: false, description: 'Mi web', html_url: 'https://github.com/ana/web',
  default_branch: 'main', archived: false, has_issues: true, permissions: { admin: true }, ...over,
});

test('cada petición lleva el token de la cuenta y las cabeceras de la API', async () => {
  routes['GET /user/repos'] = [200, []];
  await github.listRepos('ana');
  assert.equal(calls[0].headers.Authorization, 'Bearer tok-ana');
  assert.equal(calls[0].headers['X-GitHub-Api-Version'], '2022-11-28');
  assert.deepEqual(ghCalls[0], ['gh', 'auth', 'token', '--hostname', 'github.com', '--user', 'ana']);
});

test('una cuenta sin sesión en gh no llega a llamar a la API', async () => {
  await assert.rejects(github.listRepos('luis'), /aún no tiene acceso/);
  assert.equal(calls.length, 0);
  assert.equal(await github.token('luis'), null);
});

test('los errores de GitHub se explican con su propio mensaje', async () => {
  routes['POST /user/repos'] = [422, { message: 'Validation Failed', errors: [{ message: 'name already exists on this account' }] }];
  await assert.rejects(github.createRepo('ana', { name: 'web' }), /name already exists/);
  routes['POST /user/repos'] = [403, { message: 'Resource not accessible' }];
  await assert.rejects(github.createRepo('ana', { name: 'web' }), /Resource not accessible/);
  routes['POST /user/repos'] = [500, () => { throw new Error('no es JSON') }];
  await assert.rejects(github.createRepo('ana', { name: 'web' }), /GitHub respondió 500/);
});

test('listar repos pasa de página hasta que una viene incompleta', async () => {
  const many = Array.from({ length: 100 }, (_, i) => repo({ full_name: `ana/r${i}`, name: `r${i}`, pushed_at: '2026-01-02' }))
  routes['GET /user/repos?per_page=100&page=1&sort=updated&affiliation=owner,collaborator,organization_member'] = [200, many];
  routes['GET /user/repos?per_page=100&page=2&sort=updated&affiliation=owner,collaborator,organization_member'] = [200, [repo({ updated_at: '2026-01-01' })]];
  const list = await github.listRepos('ana');
  assert.equal(list.length, 101);
  assert.equal(calls.length, 2);
  assert.deepEqual(list[100], {
    fullName: 'ana/web', name: 'web', owner: 'ana', description: 'Mi web', private: false, updatedAt: '2026-01-01', url: 'https://github.com/ana/web',
  });
  assert.equal(list[0].updatedAt, '2026-01-02');
});

test('crear un repo lo inicia con README y respeta la privacidad', async () => {
  routes['POST /user/repos'] = [201, repo({ private: true })];
  assert.deepEqual(await github.createRepo('ana', { name: 'web', description: '', private: 1 }), { fullName: 'ana/web', name: 'web', url: 'https://github.com/ana/web' });
  assert.deepEqual(calls[0].body, { name: 'web', private: true, auto_init: true });
})

test('detalles: un administrador ve colaboradores e invitaciones, sin pull requests ni al dueño', async () => {
  routes['GET /repos/ana/web'] = [200, repo()];
  routes['GET /repos/ana/web/commits'] = [200, [
    { commit: { message: 'Arregla el menú\n\nDetalle largo', author: { name: 'Ana R', date: '2026-02-01' } }, author: { login: 'ana' }, html_url: 'c1' },
    { commit: { message: 'Sin cuenta', author: { name: 'Anónimo', date: '2026-01-01' } }, author: null, html_url: 'c2' },
  ]];
  routes['GET /repos/ana/web/collaborators'] = [200, [{ login: 'Ana', avatar_url: 'a' }, { login: 'luis', avatar_url: 'l' }]];
  routes['GET /repos/ana/web/invitations'] = [200, [{ id: 7, invitee: { login: 'eva', avatar_url: 'e' } }, { id: 8, invitee: { email: 'x@example.com' } }, { id: 9 }]];
  routes['GET /repos/ana/web/issues'] = [200, [
    { number: 1, title: 'Fallo', user: { login: 'luis' }, created_at: 'd', comments: 2, html_url: 'i1' },
    { number: 2, title: 'Una PR', pull_request: {} },
  ]];
  const d = await github.repoDetails('ana', 'ana/web', 'main');
  assert.equal(d.branch, 'main');
  assert.deepEqual(d.commits.map((c) => [c.message, c.author]), [['Arregla el menú', 'ana'], ['Sin cuenta', 'Anónimo']]);
  assert.deepEqual(d.collaborators, [{ login: 'luis', avatar: 'l' }]);
  assert.deepEqual(d.invitations.map((i) => i.login), ['eva', 'x@example.com', '?']);
  assert.deepEqual(d.issues.map((i) => i.number), [1]);
  assert.ok(calls.some((c) => c.key.includes('sha=main')));
});

test('detalles: sin permisos de administrador no se piden colaboradores', async () => {
  routes['GET /repos/ana/web'] = [200, repo({ permissions: { admin: false }, has_issues: false })];
  routes['GET /repos/ana/web/commits'] = [200, []];
  const d = await github.repoDetails('ana', 'ana/web');
  assert.equal(d.admin, false);
  assert.deepEqual([d.collaborators, d.invitations, d.issues], [[], [], []]);
  assert.ok(!calls.some((c) => /collaborators|invitations|issues/.test(c.key)));
  assert.equal(d.branch, 'main');
});

test('detalles: una rama que no está en GitHub enseña la principal, y un repo vacío no falla', async () => {
  routes['GET /repos/ana/web'] = [200, repo({ permissions: {} , has_issues: false })];
  routes['GET /repos/ana/web/commits?per_page=20&sha=local'] = [404, { message: 'No commit found' }];
  routes['GET /repos/ana/web/commits?per_page=20'] = [200, [{ commit: { message: 'x', author: { name: 'A', date: 'd' } }, html_url: 'u' }]];
  assert.equal((await github.repoDetails('ana', 'ana/web', 'local')).branch, 'main');
  routes['GET /repos/ana/web/commits?per_page=20'] = [409, { message: 'Git Repository is empty.' }];
  assert.deepEqual((await github.repoDetails('ana', 'ana/web', 'local')).commits, []);
});

test('los nombres raros se escapan en la ruta', async () => {
  routes['PATCH /repos/ana/mi%20repo'] = [200, { ok: true }];
  await github.updateRepo('ana', 'ana/mi repo', { private: true });
  assert.deepEqual(calls[0].body, { private: true });
});

test('invitar comprueba antes que el usuario existe', async () => {
  routes['GET /users/fantasma'] = [404, { message: 'Not Found' }];
  await assert.rejects(github.inviteCollaborator('ana', 'ana/web', 'fantasma'), /No existe ningún usuario de GitHub llamado «fantasma»/);
  assert.equal(calls.length, 1);
  routes['GET /users/luis'] = [200, { login: 'luis' }];
  routes['PUT /repos/ana/web/collaborators/luis'] = [201, {}];
  await github.inviteCollaborator('ana', 'ana/web', 'luis');
  assert.deepEqual(calls.at(-1), { key: 'PUT /repos/ana/web/collaborators/luis', headers: calls.at(-1).headers, body: { permission: 'push' } });
});

test('quitar colaboradores, cancelar invitaciones y cerrar tareas usan la ruta correcta', async () => {
  routes['DELETE /repos/ana/web/collaborators/luis'] = [204, {}];
  routes['DELETE /repos/ana/web/invitations/7'] = [204, {}];
  routes['POST /repos/ana/web/issues'] = [201, {}];
  routes['PATCH /repos/ana/web/issues/3'] = [200, {}];
  await github.removeCollaborator('ana', 'ana/web', 'luis');
  await github.cancelInvitation('ana', 'ana/web', '7');
  await github.createIssue('ana', 'ana/web', { title: 'Nueva', body: '' });
  await github.closeIssue('ana', 'ana/web', '3');
  assert.deepEqual(calls.map((c) => c.key), [
    'DELETE /repos/ana/web/collaborators/luis', 'DELETE /repos/ana/web/invitations/7', 'POST /repos/ana/web/issues', 'PATCH /repos/ana/web/issues/3',
  ]);
  assert.deepEqual(calls[2].body, { title: 'Nueva' });
  assert.deepEqual(calls[3].body, { state: 'closed', state_reason: 'completed' });
});

test('subir una llave que ya estaba no es un error, pero otros fallos sí', async () => {
  routes['POST /user/keys'] = [422, { message: 'Validation Failed', errors: [{ message: 'key is already in use' }] }];
  await github.uploadKey('ana', 'Portátil', 'ssh-ed25519 AAA');
  routes['POST /user/keys'] = [403, { message: 'Must have admin rights' }];
  await assert.rejects(github.uploadKey('ana', 'Portátil', 'ssh-ed25519 AAA'), /admin rights/);
});

test('cancelar un login que no ha empezado no hace nada', () => {
  assert.doesNotThrow(() => github.cancelLogin());
});

test('accessState distingue token válido, rechazado por GitHub y ausente', async () => {
  routes['GET /user'] = [200, { login: 'ana' }];
  assert.equal(await github.accessState('ana'), 'ok');
  routes['GET /user'] = [401, { message: 'Bad credentials' }];
  assert.equal(await github.accessState('ana'), 'expired');
  assert.equal(await github.accessState('luis'), 'none');
  global.fetch = async () => {
    throw new Error('sin red');
  };
  assert.equal(await github.accessState('ana'), 'unknown');
});

test('un token rechazado por GitHub en la API se explica y se marca como caducado', async () => {
  routes['GET /user/repos'] = [401, { message: 'Bad credentials' }];
  await assert.rejects(github.listRepos('ana'), (err) => err.code === 'expired' && /ya no acepta/.test(err.message));
});

test('saveToken no guarda un token que no vale o que es de otra cuenta', async () => {
  await assert.rejects(github.saveToken('ana', '  '), /Pega el token/);
  await assert.rejects(github.saveToken('ana', 'ghp_a b'), /espacios/);
  routes['GET /user'] = [401, { message: 'Bad credentials' }];
  await assert.rejects(github.saveToken('ana', 'ghp_x'), /no acepta ese token/);
  routes['GET /user'] = [200, { login: 'luis' }];
  await assert.rejects(github.saveToken('ana', 'ghp_x'), /es de @luis/);
  assert.ok(!ghCalls.some((c) => c.includes('--with-token')), 'no llega a gh');
});
