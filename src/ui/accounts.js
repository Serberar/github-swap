// Cuentas.
async function loadAccounts() {
  const data = await call('listAccounts');
  accounts = data.accounts;
  globalIdentity = data.global;
  hasGh = data.hasGh;
  renderSetup(data.hasGit);
  renderAccounts();
}

// Aviso si falta Git: sin él no se puede descargar ni subir nada.
function renderSetup(hasGit) {
  $('#setup').innerHTML = hasGit
    ? ''
    : `<div class="pending setup">
        <div class="grow">
          <b>${icon('warn')} Falta Git en este ordenador</b>
          <div class="muted">Sin Git la app no puede descargar ni subir proyectos. Se instala en un par de minutos; el sistema te pedirá permiso.</div>
        </div>
        <button class="primary" id="install-git">Instalar Git</button>
      </div>`;
  $('#install-git')?.addEventListener('click', (e) =>
    busy(e.target, async () => {
      e.target.textContent = 'Instalando… (puede tardar)';
      await call('installGit');
      toast('Git instalado ✓');
      await loadAccounts();
    })
  );
}

// Aviso si hay una versión nueva publicada en GitHub.
async function checkUpdate() {
  const version = await call('checkUpdate');
  if (!version) return null;
  $('#update').innerHTML = `<div class="pending setup">
      <div class="grow">
        <b>Hay una versión nueva de GitHub Swap (${esc(version)})</b>
        <div class="muted">Se descarga e instala sola; la app se cerrará y volverá a abrirse.</div>
      </div>
      <button class="primary" id="install-update">Actualizar</button>
    </div>`;
  $('#install-update').addEventListener('click', (e) =>
    busy(e.target, async () => {
      e.target.textContent = 'Descargando…';
      await call('installUpdate');
    })
  );
  return version;
}

call('appVersion').then((v) => ($('#version').textContent = `Versión ${v}`)).catch(() => {});

$('#check-update').addEventListener('click', (e) =>
  busy(e.target, async () => {
    if (await checkUpdate()) $('#update').scrollIntoView({ behavior: 'smooth' });
    else toast('Ya tienes la última versión');
  })
);

// Rutas más cortas para leer: «C:\Users\X\Desktop\…» → «Escritorio\…»; «/home/x/…» → «~/…».
function shortPath(p) {
  return String(p || '')
    .replace(/^[A-Z]:\\Users\\[^\\]+\\(Desktop|Escritorio)(?=\\|$)/i, 'Escritorio')
    .replace(/^[A-Z]:\\Users\\[^\\]+(?=\\|$)/i, 'Mi carpeta de usuario')
    .replace(/^\/home\/[^/]+(?=\/|$)/, '~');
}

function avatar(a) {
  return a.githubUser
    ? `<img class="avatar" src="https://github.com/${esc(a.githubUser)}.png?size=96" alt="">`
    : `<div class="avatar">${esc(a.label.charAt(0).toUpperCase())}</div>`;
}

function renderAccounts() {
  const list = $('#account-list');
  if (!accounts.length) {
    list.innerHTML = `<div class="card"><h3>Aún no hay cuentas</h3><p class="muted">Pulsa «Añadir cuenta» y te guiamos paso a paso.</p></div>`;
    return;
  }
  list.innerHTML = accounts.map(accountCard).join('');
}

// Una fila de estado: icono, qué es, cómo está y, si hace falta, el botón que lo arregla.
function check(state, title, text, action = '') {
  const icon = { ok: '✓', warn: '!', wait: '…', off: '–' }[state];
  return `<div class="check ${state}">
      <span class="check-icon" aria-hidden="true">${icon}</span>
      <div class="grow"><b>${title}</b><div class="muted">${text}</div></div>
      ${action}
    </div>`;
}

function accountCard(a) {
  const isDefault = a.email && a.email === globalIdentity.email;
  const keyName = a.keyFile ? a.keyFile.split(/[\\/]/).pop() : null;

  // 1. Git (llave SSH): descargar y subir cambios
  const git = a.githubUser
    ? check('ok', 'Descargar y subir cambios', `Llave SSH ${esc(keyName || '')} · conecta como @${esc(a.githubUser)}`,
        '<button class="link" data-act="copy-key" title="Copiar la llave pública">Copiar llave</button>')
    : checking && a.hasKey
      ? check('wait', 'Descargar y subir cambios', 'Comprobando la llave con GitHub…')
      : check('warn', 'Descargar y subir cambios', a.hasKey ? 'La llave no conecta con GitHub.' : 'Falta la llave SSH.',
          '<button class="primary" data-act="finish">Arreglar</button>');

  // 2. Token de la API: ver, crear y gestionar proyectos desde la app
  let api;
  if (!a.githubUser) api = check('off', 'Ver y crear proyectos', 'Primero hay que conectar la llave.');
  else if (!hasGh) api = check('off', 'Ver y crear proyectos', 'Instala GitHub CLI (cli.github.com) para usarlo desde aquí.');
  else if (a.access === 'ok') api = check('ok', 'Ver y crear proyectos', 'Acceso con token guardado y válido.', '<button class="link" data-act="token">Cambiar token</button>');
  else if (a.access === 'unknown') api = check('ok', 'Ver y crear proyectos', 'No se pudo comprobar el token (¿sin internet?).', '<button class="link" data-act="token">Cambiar token</button>');
  else if (a.access === 'expired') api = check('warn', 'Ver y crear proyectos', 'El token ha caducado o se revocó: GitHub lo rechaza.', '<button class="primary" data-act="token">Renovar token</button>');
  else api = check('warn', 'Ver y crear proyectos', 'Falta darle acceso a la app (una sola vez).', '<button class="primary" data-act="token">Dar acceso</button>');

  // 3. Carpeta
  const folder = a.folders.length
    ? check('ok', 'Carpeta de sus proyectos', a.folders.map((f) => `<span class="path" title="${esc(f)}">${esc(shortPath(f))}</span>`).join('<br>') +
        '<div class="small">Todo lo que haya dentro usa esta cuenta solo.</div>', '<button class="link" data-act="set-folder">Cambiar</button>')
    : check('off', 'Carpeta de sus proyectos', 'Aún ninguna: se pide al descargar el primer proyecto.', '<button class="link" data-act="set-folder">Elegir</button>');

  const canOpen = a.githubUser && hasGh && a.apiAccess;
  const problem = !a.githubUser ? !(checking && a.hasKey) : hasGh && !a.apiAccess;
  return `
    <article class="card account${problem ? ' has-problem' : ''}" data-alias="${esc(a.alias)}">
      <div class="card-head">
        ${avatar(a)}
        <div class="grow">
          <h3>${esc(a.label)}
            ${isDefault ? '<span class="badge neutral" title="Se usa en los proyectos que no están en la carpeta de ninguna cuenta">Por defecto</span>' : ''}
          </h3>
          <div class="muted">${a.githubUser ? '@' + esc(a.githubUser) + ' · ' : ''}${esc(a.name || 'Sin nombre')} · ${esc(a.email || 'sin email')}</div>
        </div>
        <button class="icon" data-act="edit" title="Editar nombre y email" aria-label="Editar">${icon('edit')}</button>
      </div>
      <div class="checks">${git}${api}${folder}</div>
      <div class="acc-foot">
        ${canOpen ? '<button class="primary" data-act="projects">' + icon('folder') + ' Ver sus proyectos</button>' : ''}
        <span class="grow"></span>
        ${isDefault ? '' : '<button class="link" data-act="default" title="Se usará en los proyectos que no estén en la carpeta de ninguna cuenta">Usar por defecto</button>'}
        ${a.managed ? '<button class="link danger" data-act="remove">Quitar</button>' : ''}
      </div>
    </article>`;
}

// Comprueba en segundo plano que cada llave sigue funcionando (sin botón «Comprobar»).
let checking = false;
async function checkConnections() {
  checking = true;
  renderAccounts();
  await Promise.all(accounts.filter((a) => a.hasKey).map((a) => call('testAccount', a.alias).catch(() => null)));
  checking = false;
  await loadAccounts();
}

$('#account-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const alias = btn.closest('[data-alias]').dataset.alias;
  const acc = accounts.find((a) => a.alias === alias);
  switch (btn.dataset.act) {
    case 'finish':
      return wizard(acc, 2);
    case 'projects':
      return openAccountPage(acc);
    case 'grant':
    case 'token':
      return tokenModal(acc);
    case 'edit':
      return editAccount(acc);
    case 'set-folder':
      if (
        acc.folders.length &&
        !confirm(
          'Elige la nueva carpeta para esta cuenta.\n\nNo se mueve ni se borra nada: los proyectos que ya estén en la carpeta antigua seguirán ahí, pero dejarán de usar esta cuenta automáticamente.'
        )
      )
        return;
      return busy(btn, async () => {
        if (await call('setFolder', alias)) {
          toast('Carpeta cambiada');
          await loadAccounts();
        }
      });
    case 'copy-key':
      return busy(btn, async () => {
        await call('copyPublicKey', alias);
        toast('Llave pública copiada');
      });
    case 'default':
      return busy(btn, async () => {
        await call('makeDefault', alias);
        toast(`«${acc.label}» es ahora la cuenta por defecto`);
        await loadAccounts();
      });
    case 'remove':
      if (!confirm(`¿Quitar la cuenta «${acc.label}»?\n\nLa llave se queda guardada en tu ordenador por si la necesitas.`)) return;
      return busy(btn, async () => {
        await call('removeAccount', alias);
        await loadAccounts();
      });
  }
});
