const { spawn } = require('child_process');
const { run } = require('./exec');
const tools = require('./tools');

// El acceso a la API (listar y crear repos) se apoya en la sesión de `gh`,
// que admite varias cuentas a la vez y guarda los tokens en el llavero de Windows.
// tools.gh() es el gh del sistema o, si no hay, el que va dentro de la app.

async function token(user) {
  const r = await run(tools.gh(), ['auth', 'token', '--hostname', 'github.com', '--user', user]);
  return r.ok ? r.stdout.trim() : null;
}

async function activeUser() {
  const r = await run(tools.gh(), ['auth', 'status', '--active', '--hostname', 'github.com']);
  return (r.stdout + r.stderr).match(/account (\S+)/)?.[1] || null;
}

let loginChild = null;

// Lanza el login web de gh. onCode recibe el código de un solo uso para mostrarlo.
// Al terminar deja activa la cuenta que estaba antes, para no cambiarle `gh` al usuario.
async function login(onCode) {
  const previous = await activeUser();
  const out = await runWithCode(
    // admin:public_key: para que la app suba ella misma la llave SSH de la cuenta
    ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'ssh', '--skip-ssh-key', '--web', '--scopes', 'repo,read:org,admin:public_key'],
    onCode
  );
  const user = out.match(/Logged in as (\S+)/i)?.[1] || (await activeUser());
  if (previous && previous !== user) await run(tools.gh(), ['auth', 'switch', '--hostname', 'github.com', '--user', previous]);
  return user;
}

function runWithCode(args, onCode) {
  return new Promise((resolve, reject) => {
    const child = spawn(tools.gh(), args, { windowsHide: true });
    loginChild = child;
    let buf = '';
    let sent = false;
    const onData = (d) => {
      buf += d;
      const m = buf.match(/code[^A-Z0-9]*([A-Z0-9]{4}-[A-Z0-9]{4})/i);
      if (m && !sent) {
        sent = true;
        onCode(m[1]);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', reject);
    child.on('close', (code) => {
      loginChild = null;
      code === 0 ? resolve(buf) : reject(new Error(code === null ? 'Cancelado' : buf.trim() || 'GitHub no dio permiso'));
    });
  });
}

function cancelLogin() {
  loginChild?.kill();
}

const EXPIRED = 'GitHub ya no acepta el acceso guardado de esta cuenta (caducado o revocado). Renuévalo en «Mis cuentas» → «Renovar acceso».';

// Pregunta a GitHub quién es el dueño de un token. null si GitHub lo rechaza; lanza si no hay red.
async function whoIs(t) {
  const res = await fetch('https://api.github.com/user', {
    method: 'GET',
    headers: { Authorization: `Bearer ${t}`, Accept: 'application/vnd.github+json' },
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GitHub respondió ${res.status}`);
  const data = await res.json().catch(() => ({}));
  const scopes = res.headers?.get?.('x-oauth-scopes');
  return { login: data.login, scopes: scopes == null ? null : scopes.split(',').map((s) => s.trim()).filter(Boolean) };
}

// Estado del acceso a la API de una cuenta: 'ok', 'none' (nunca se dio), 'expired' (GitHub lo rechaza)
// o 'unknown' (sin red: no se avisa de algo que quizá no sea verdad).
async function accessState(user) {
  const t = await token(user);
  if (!t) return 'none';
  try {
    return (await whoIs(t)) ? 'ok' : 'expired';
  } catch {
    return 'unknown';
  }
}

// Guarda un token pegado a mano para @user en la sesión de gh (donde deja el suyo el login web).
// Antes comprueba con GitHub que vale y que es de esa cuenta. Deja activa la cuenta de gh que estaba.
async function saveToken(user, raw) {
  const t = String(raw || '').trim();
  if (!t) throw new Error('Pega el token');
  if (/\s/.test(t)) throw new Error('El token no puede tener espacios: cópialo otra vez desde GitHub');
  let who;
  try {
    who = await whoIs(t);
  } catch {
    throw new Error('No se pudo hablar con GitHub. Revisa la conexión a internet.');
  }
  if (!who) throw new Error('GitHub no acepta ese token: está mal copiado, caducado o revocado.');
  if (!who.login || who.login.toLowerCase() !== user.toLowerCase()) {
    throw new Error(`Ese token es de @${who.login || '¿?'}, pero esta cuenta es @${user}. Créalo con la sesión de @${user}.`);
  }
  if (who.scopes && !who.scopes.includes('repo')) {
    throw new Error('Al token le falta el permiso «repo». Créalo otra vez marcando «repo».');
  }
  const previous = await activeUser();
  await withStdin(['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'ssh', '--with-token'], t);
  if (previous && previous.toLowerCase() !== user.toLowerCase()) {
    await run(tools.gh(), ['auth', 'switch', '--hostname', 'github.com', '--user', previous]);
  }
  return who.login;
}

function withStdin(args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(tools.gh(), args, { windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(out.trim() || 'No se pudo guardar el token'))));
    child.stdin.end(input);
  });
}

async function api(user, method, path, body) {
  const t = await token(user);
  if (!t) throw new Error('Esta cuenta aún no tiene acceso a sus proyectos');
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${t}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) throw Object.assign(new Error(EXPIRED), { code: 'expired' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.errors?.map((e) => e.message).filter(Boolean).join('. ');
    throw new Error(detail || data.message || `GitHub respondió ${res.status}`);
  }
  return data;
}

async function listRepos(user) {
  const repos = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await api(
      user,
      'GET',
      `/user/repos?per_page=100&page=${page}&sort=updated&affiliation=owner,collaborator,organization_member`
    );
    repos.push(...batch);
    if (batch.length < 100) break;
  }
  return repos.map((r) => ({
    fullName: r.full_name,
    name: r.name,
    owner: r.owner.login,
    description: r.description,
    private: r.private,
    updatedAt: r.pushed_at || r.updated_at,
    url: r.html_url,
  }));
}

async function createRepo(user, { name, description, private: isPrivate }) {
  const r = await api(user, 'POST', '/user/repos', {
    name,
    description: description || undefined,
    private: !!isPrivate,
    auto_init: true,
  });
  return { fullName: r.full_name, name: r.name, url: r.html_url };
}

function repoPath(fullName) {
  return '/repos/' + fullName.split('/').map(encodeURIComponent).join('/');
}

// branch: la rama en la que se trabaja en el ordenador; si no existe en GitHub se usa la principal.
async function repoDetails(user, fullName, branch) {
  const p = repoPath(fullName);
  const repo = await api(user, 'GET', p);
  const admin = !!repo.permissions?.admin;
  const commitsOf = (b) => api(user, 'GET', `${p}/commits?per_page=20${b ? `&sha=${encodeURIComponent(b)}` : ''}`);
  let shownBranch = branch || repo.default_branch;
  const [commits, collaborators, invitations, issues] = await Promise.all([
    commitsOf(branch)
      .catch(() => {
        shownBranch = repo.default_branch;
        return commitsOf(null);
      })
      .catch(() => []), // un repo vacío responde 409
    admin ? api(user, 'GET', `${p}/collaborators?affiliation=direct&per_page=100`) : [],
    admin ? api(user, 'GET', `${p}/invitations?per_page=100`) : [],
    repo.has_issues ? api(user, 'GET', `${p}/issues?state=open&per_page=50`) : [],
  ]);
  return {
    fullName: repo.full_name,
    name: repo.name,
    owner: repo.owner.login,
    private: repo.private,
    description: repo.description,
    url: repo.html_url,
    admin,
    archived: repo.archived,
    hasIssues: repo.has_issues,
    branch: shownBranch,
    defaultBranch: repo.default_branch,
    issues: issues
      .filter((i) => !i.pull_request) // la API mezcla pull requests con las tareas
      .map((i) => ({
        number: i.number,
        title: i.title,
        author: i.user?.login,
        date: i.created_at,
        comments: i.comments,
        url: i.html_url,
      })),
    commits: commits.map((c) => ({
      message: c.commit.message.split('\n')[0],
      author: c.author?.login || c.commit.author.name,
      date: c.commit.author.date,
      url: c.html_url,
    })),
    collaborators: collaborators
      .filter((c) => c.login.toLowerCase() !== repo.owner.login.toLowerCase())
      .map((c) => ({ login: c.login, avatar: c.avatar_url })),
    invitations: invitations.map((i) => ({
      id: i.id,
      login: i.invitee?.login || i.invitee?.email || '?',
      avatar: i.invitee?.avatar_url || null,
    })),
  };
}

async function updateRepo(user, fullName, patch) {
  return api(user, 'PATCH', repoPath(fullName), patch);
}

async function inviteCollaborator(user, fullName, login) {
  try {
    await api(user, 'GET', `/users/${encodeURIComponent(login)}`);
  } catch {
    throw new Error(`No existe ningún usuario de GitHub llamado «${login}»`);
  }
  await api(user, 'PUT', `${repoPath(fullName)}/collaborators/${encodeURIComponent(login)}`, { permission: 'push' });
}

async function removeCollaborator(user, fullName, login) {
  await api(user, 'DELETE', `${repoPath(fullName)}/collaborators/${encodeURIComponent(login)}`);
}

async function cancelInvitation(user, fullName, id) {
  await api(user, 'DELETE', `${repoPath(fullName)}/invitations/${Number(id)}`);
}

// Da de alta la llave pública en la cuenta. Si ya estaba subida, no es un error.
async function uploadKey(user, title, key) {
  try {
    await api(user, 'POST', '/user/keys', { title, key });
  } catch (err) {
    if (!/already in use/i.test(err.message)) throw err;
  }
}

async function createIssue(user, fullName, { title, body }) {
  await api(user, 'POST', `${repoPath(fullName)}/issues`, { title, body: body || undefined });
}

async function closeIssue(user, fullName, number) {
  await api(user, 'PATCH', `${repoPath(fullName)}/issues/${Number(number)}`, { state: 'closed', state_reason: 'completed' });
}

module.exports = {
  token,
  accessState,
  saveToken,
  login,
  uploadKey,
  createIssue,
  closeIssue,
  cancelLogin,
  listRepos,
  createRepo,
  repoDetails,
  updateRepo,
  inviteCollaborator,
  removeCollaborator,
  cancelInvitation,
};
