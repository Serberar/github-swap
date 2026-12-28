# GitHub Swap

**Español** · [English](README.en.md)

Aplicación de escritorio para Windows y Linux que gestiona **varias cuentas de GitHub** desde una interfaz sencilla, sin pelearse con la terminal: claves SSH, identidades de Git y repositorios de cada cuenta.

![Pantalla de cuentas con datos de ejemplo](docs/cuentas.webp)

## Funcionalidades

- **Varias cuentas** de GitHub, cada una con su clave SSH, su nombre y email de Git y su carpeta de proyectos.
- **Conexión automática:** la app crea la clave SSH, la sube a GitHub con un inicio de sesión y comprueba que funciona.
- Para cada cuenta: ver y clonar sus repositorios, crear proyectos nuevos, cambiar visibilidad, descripción, nombre, colaboradores e issues.
- **En mi ordenador:** detecta los repos de GitHub que ya tienes clonados y con qué cuenta trabaja cada uno, y avisa del trabajo pendiente (cambios sin subir).
- **Actualizaciones automáticas:** avisa cuando hay una versión nueva, comprueba su huella SHA-256 y se actualiza con un botón.
- Instala sola **Git** y trae **GitHub CLI** incluido.

## Descarga

- **Windows:** descarga el `.exe` desde Releases y ábrelo. Se instala solo para tu usuario.
- **Ubuntu / Debian (64 bits):** descarga el `.deb` desde Releases e instálalo:

  ```bash
  sudo apt install ./github-swap_*_amd64.deb
  ```

  Al actualizar, el sistema te pide la contraseña.

## Tecnologías

Electron, Node.js y JavaScript. Empaquetado con electron-builder (instalador NSIS para Windows y `.deb` para Linux).

## Desarrollo

```bash
npm install
npm start          # arranca la app con Electron
```

## Pruebas

```bash
npm test
```

## Generar el instalador

```bash
npm run dist         # en Windows: instalador NSIS en release/
npm run dist:linux   # en Linux: paquete .deb en release/
```

Al subir una etiqueta `vX.Y.Z`, GitHub compila los dos y publica la release.

## Estructura

```
main.js        # Proceso principal de Electron y las acciones (IPC)
preload.js     # Puente seguro entre la interfaz y el proceso principal
lib/           # Lógica: ssh, git, github, store, tools y updater
src/           # Interfaz (HTML, CSS y renderer)
scripts/       # Arranque en desarrollo y descarga de GitHub CLI
```

## Licencia

Publicado con licencia [MIT](LICENSE).

## Autor

Sergio Bernabé
