export function setupPwa({ onInstallHelp, isRunning, onConnectionChange }) {
  const element = id => document.getElementById(id);
  const installHelp = element('pwa-install-help');
  const shortcut = element('install-shortcut');
  const installButton = element('pwa-install');
  const updateButton = element('pwa-update');
  const cacheStatus = element('pwa-cache-status');
  const connection = element('connection-status');

  const displayMode = matchMedia('(display-mode: standalone)');
  const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  const serviceWorker = navigator.serviceWorker;
  let installPrompt;
  let installedHere = false;
  let registration;
  let updating = false;

  function renderInstall() {
    const installed = displayMode.matches || navigator.standalone === true || installedHere;
    shortcut.hidden = installed;
    installButton.hidden = installed || !installPrompt;
    element('pwa-title').textContent = installed ? 'Aplicación instalada' : 'Instalar Raztro';
    installHelp.textContent = installed ? 'Raztro se abre desde tu pantalla de inicio.'
      : installPrompt ? 'Agrega Raztro a tu pantalla de inicio para abrirlo con un toque.'
      : appleMobile ? 'En Safari, toca Compartir, elige Agregar a Inicio y activa Abrir como app web si aparece.'
      : 'Abre el menú de tu navegador y elige Instalar app o Agregar a pantalla de inicio.';
  }

  function renderConnection() {
    connection.hidden = navigator.onLine;
    onConnectionChange();
  }

  function showCacheStatus(message) {
    cacheStatus.textContent = message;
    cacheStatus.hidden = !message;
  }

  function renderOfflineState() {
    updateButton.hidden = !registration?.waiting;
    if (updating) showCacheStatus('Actualizando Raztro…');
    else if (registration?.waiting) showCacheStatus('Hay una actualización disponible.');
    else if (serviceWorker?.controller) showCacheStatus('Historial y simulación disponibles sin conexión.');
  }

  async function install() {
    if (!installPrompt) {
      onInstallHelp();
      return;
    }
    const prompt = installPrompt;
    installPrompt = undefined;
    renderInstall();
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') installedHere = true;
    } catch {
      onInstallHelp();
    }
    renderInstall();
  }

  window.addEventListener('beforeinstallprompt',event => {
    event.preventDefault();
    installPrompt = event;
    renderInstall();
  });
  window.addEventListener('appinstalled',() => {
    installPrompt = undefined;
    installedHere = true;
    renderInstall();
  });
  displayMode.addEventListener('change',renderInstall);
  shortcut.addEventListener('click',() => void install());
  installButton.addEventListener('click',() => void install());

  for (const event of ['online','offline']) window.addEventListener(event,renderConnection);
  connection.hidden = navigator.onLine;
  renderInstall();

  if (!serviceWorker || !window.isSecureContext) return;
  serviceWorker.addEventListener('controllerchange',() => {
    if (updating && !isRunning()) {
      location.reload();
      return;
    }
    updating = false;
    updateButton.disabled = false;
    renderOfflineState();
  });

  updateButton.addEventListener('click',() => {
    if (isRunning()) {
      showCacheStatus('Termina la carrera antes de actualizar.');
      return;
    }
    if (!registration?.waiting) return;
    updating = true;
    updateButton.disabled = true;
    renderOfflineState();
    registration.waiting.postMessage('activate-update');
  });

  serviceWorker.register('./sw.js',{ updateViaCache: 'none' }).then(registered => {
    registration = registered;
    function watch(worker) {
      worker?.addEventListener('statechange',renderOfflineState);
    }
    watch(registration.installing);
    registration.addEventListener('updatefound',() => watch(registration.installing));
    renderOfflineState();
  }).catch(() => {
    showCacheStatus('El modo sin conexión aún no está disponible en esta pestaña.');
  });
}
