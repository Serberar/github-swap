// Acceso a los proyectos (login de gh).
let grantPending = false;

modal.addEventListener('close', () => {
  if (grantPending) {
    grantPending = false;
    call('cancelAccess');
  }
});

window.api.onLoginCode((code) => {
  const box = $('#login-code');
  if (!box) return;
  box.textContent = code;
  $('#open-device').disabled = false;
});

// Diálogo con el código de un solo uso de GitHub. Resuelve true si GitHub dio el permiso.
// user: la cuenta con la que hay que entrar (null si es una cuenta nueva); alt: botón alternativo.
function codeModal({ title, intro, user, action, header = '', alt = null, closeOnSuccess = true }) {
  return new Promise((resolve) => {
    modalBody.innerHTML = `
      ${header}
      <h2>${esc(title)}</h2>
      <p>${esc(intro)}</p>
      <ol class="howto">
        <li>${
          user
            ? `Comprueba que en el navegador has entrado como <b>@${esc(user)}</b>.`
            : 'Abre el navegador con la sesión de <b>la cuenta de GitHub que quieres añadir</b> (no otra).'
        }</li>
        <li>Pulsa el botón, pega el código en GitHub y acepta.</li>
      </ol>
      <div class="code" id="login-code">· · · · – · · · ·</div>
      <p><button class="primary" id="open-device" disabled>Copiar código y abrir GitHub</button></p>
      <p class="muted" id="login-status">Esperando a que aceptes en GitHub…</p>
      <div class="modal-actions">
        ${alt ? `<button type="button" class="link" id="code-alt">${esc(alt.label)}</button><span class="grow"></span>` : ''}
        <button type="button" data-close>Cancelar</button>
      </div>`;
    $('#open-device').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('#login-code').textContent).catch(() => {});
      call('openOnGitHub', 'https://github.com/login/device');
    });
    $('#code-alt')?.addEventListener('click', () => {
      if (grantPending) {
        grantPending = false;
        call('cancelAccess');
      }
      resolve(false);
      alt.onClick();
    });
    modal.showModal();
    document.activeElement?.blur(); // que el foco no resalte el enlace alternativo

    grantPending = true;
    action()
      .then(() => {
        if (!grantPending) return; // se eligió la alternativa
        grantPending = false;
        if (closeOnSuccess) modal.close();
        resolve(true);
      })
      .catch((err) => {
        if (grantPending) {
          grantPending = false;
          const status = $('#login-status');
          status.className = 'result err';
          status.textContent = err.message;
        }
        resolve(false);
      });
  });
}

async function grantAccess(acc) {
  const ok = await codeModal({
    title: `Ver los proyectos de «${acc.label}»`,
    intro: 'Solo hay que hacerlo una vez. GitHub te pedirá permiso para que esta app vea y cree tus proyectos.',
    user: acc.githubUser,
    action: () => call('grantAccess', acc.alias),
  });
  if (!ok) return;
  toast('¡Listo! Ya puedes ver tus proyectos');
  await loadAccounts();
  openAccountPage(accounts.find((a) => a.alias === acc.alias));
}

// Dar, renovar o cambiar el acceso (token) de una cuenta: con el navegador o pegando un token.
const TOKEN_URL =
  'https://github.com/settings/tokens/new?description=GitHub%20Swap&scopes=repo,read:org,admin:public_key';

function tokenModal(acc, onDone) {
  const what = { expired: 'Renovar el token', none: 'Dar acceso a tus proyectos' }[acc.access] || 'Cambiar el token';
  const why = {
    expired: 'GitHub ya no acepta el token guardado (caducó o se revocó). Mientras, descargar y subir cambios sigue funcionando: solo falla ver y crear proyectos desde la app.',
    none: 'Solo hay que hacerlo una vez: con esto la app puede ver, crear y configurar tus proyectos.',
  }[acc.access] || 'Sustituye el token guardado por otro.';
  modalBody.innerHTML = `
    <h2>${esc(what)} de «${esc(acc.label)}»</h2>
    <p class="muted">${esc(why)}</p>
    <div class="options">
      <section class="option">
        <h3>Con el navegador <span class="badge ok">Recomendado</span></h3>
        <p class="muted">Entras en GitHub como <b>@${esc(acc.githubUser)}</b>, pegas un código y aceptas.</p>
        <button class="primary" id="tok-web">Usar el navegador</button>
      </section>
      <section class="option">
        <h3>Pegando un token</h3>
        <ol class="howto">
          <li><button class="link" id="tok-open">Crear token en GitHub ↗</button> (con la sesión de @${esc(acc.githubUser)}; los permisos ya van marcados).</li>
          <li>Pulsa «Generate token», cópialo y pégalo aquí:</li>
        </ol>
        <form id="tok-form" class="tok-form">
          <input name="token" type="password" placeholder="ghp_…" autocomplete="off" spellcheck="false" aria-label="Token" required>
          <button class="primary" type="submit">Guardar</button>
        </form>
        <div id="tok-msg"></div>
      </section>
    </div>
    <div class="modal-actions"><button type="button" data-close>Cerrar</button></div>`;
  modal.showModal();
  document.activeElement?.blur();

  $('#tok-open').addEventListener('click', () => call('openOnGitHub', TOKEN_URL));
  $('#tok-web').addEventListener('click', async () => {
    modal.close();
    await grantAccess(acc);
  });
  $('#tok-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    const msg = $('#tok-msg');
    msg.innerHTML = '';
    btn.disabled = true;
    btn.textContent = 'Comprobando…';
    call('saveToken', acc.alias, e.target.token.value)
      .then(async () => {
        modal.close();
        toast('Token guardado ✓');
        await loadAccounts();
        onDone?.();
      })
      .catch((err) => {
        msg.innerHTML = `<div class="result err">${esc(err.message)}</div>`;
      })
      .finally(() => {
        btn.disabled = false;
        btn.textContent = 'Guardar';
      });
  });
}
