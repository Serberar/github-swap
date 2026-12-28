const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { run } = require('./exec');

// Actualizaciones: la última versión publicada en GitHub Releases (el repo es público, no hace falta llave).
const LATEST = 'https://api.github.com/repos/Serberar/github-swap/releases/latest';

// ¿La versión a es más nueva que la b? («0.10.0» > «0.9.1»)
function newer(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i];
  return false;
}

// Solo se acepta una huella SHA-256 publicada por GitHub
function parseDigest(digest) {
  return /^sha256:([0-9a-f]{64})$/i.exec(digest || '')?.[1].toLowerCase() ?? null;
}

function matches(buffer, sha256) {
  return Boolean(sha256) && crypto.createHash('sha256').update(buffer).digest('hex') === sha256;
}

// El instalador de cada sistema: .deb en Linux (de su arquitectura) y .exe en Windows.
function installerFor(assets, platform = process.platform, arch = process.arch) {
  const ending = platform === 'linux' ? `_${arch === 'x64' ? 'amd64' : arch}.deb` : '.exe';
  return (assets || []).find((a) => a.name.toLowerCase().endsWith(ending));
}

// Devuelve { version, url, sha256 } si hay una versión nueva con instalador, o null.
async function check(current, platform = process.platform, arch = process.arch) {
  const res = await fetch(LATEST, { headers: { 'User-Agent': 'github-swap' } });
  if (!res.ok) return null;
  const rel = await res.json();
  const version = String(rel.tag_name || '').replace(/^v/, '');
  const asset = installerFor(rel.assets, platform, arch);
  return asset && newer(version, current)
    ? { version, url: asset.browser_download_url, sha256: parseDigest(asset.digest) }
    : null;
}

// Instala el .deb con apt (pkexec pide la contraseña). Termina cuando ya está instalado: quien llama reabre la app.
async function installDeb(installer) {
  // Carpeta propia y privada: nadie puede cambiar el archivo entre la comprobación y la instalación.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'github-swap-'));
  try {
    const file = path.join(dir, 'github-swap.deb');
    fs.writeFileSync(file, installer, { mode: 0o600 });
    const r = await run('pkexec', ['apt-get', 'install', '-y', '-o', 'DPkg::Lock::Timeout=60', file], { timeout: 10 * 60 * 1000 });
    if (r.code === 126 || r.code === 127) throw new Error('Hace falta tu contraseña para instalar la actualización.');
    if (!r.ok) throw new Error(`No se pudo instalar la actualización.\n\n${r.stderr.trim().split('\n').slice(-3).join('\n')}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Descarga el instalador, comprueba que es el publicado y lo instala. Devuelve true si la app debe reabrirse
// sola (Linux); en Windows la reabre el instalador, que trabaja en silencio.
async function install({ url, sha256 }, platform = process.platform) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('No se pudo descargar la actualización. Prueba otra vez más tarde.');
  const installer = Buffer.from(await res.arrayBuffer());
  if (!matches(installer, sha256)) throw new Error('La descarga no coincide con la versión publicada. No se instala.');
  if (platform === 'linux') {
    await installDeb(installer);
    return true;
  }
  const file = path.join(os.tmpdir(), 'GitHubSwapSetup.exe');
  fs.writeFileSync(file, installer);
  spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
  return false;
}

module.exports = { check, installerFor, install, newer, parseDigest, matches };
