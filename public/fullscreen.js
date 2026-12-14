const desktopBridge = window.karaokeDesktop;
let isTheater = false;

function applyTheater(enabled) {
  isTheater = enabled;
  document.body.classList.toggle('theater', enabled);
}

function toggleFullscreen() {
  if (desktopBridge) {
    applyTheater(!isTheater);
    desktopBridge.setFullscreen(isTheater);
    return;
  }
  const root = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    return;
  }
  (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
}

if (desktopBridge) {
  desktopBridge.onFullscreenChange(applyTheater);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isTheater || document.querySelector('.alert-backdrop') || !document.getElementById('connectModal').hidden) return;
    toggleFullscreen();
  });
} else {
  for (const eventName of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(eventName, () => applyTheater(Boolean(document.fullscreenElement || document.webkitFullscreenElement)));
  }
}
