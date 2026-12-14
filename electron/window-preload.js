const { contextBridge, ipcRenderer } = require('electron');

if (location.hostname === 'localhost') {
  contextBridge.exposeInMainWorld('karaokeDesktop', {
    setFullscreen: (isFullscreen) => ipcRenderer.send('karaoke:set-fullscreen', Boolean(isFullscreen)),
    onFullscreenChange: (listener) => ipcRenderer.on('karaoke:fullscreen-changed', (event, isFullscreen) => listener(isFullscreen)),
  });
}
