const remoteRoot = document.getElementById('remote');

setupSearch(remoteRoot);
setupQueueView(remoteRoot);

setupTabs(remoteRoot, () => window.scrollTo(0, 0));

socket.on('disconnect', () => showToast('Mất kết nối tới máy phát, đang thử lại...'));
socket.on('connect', () => document.querySelector('.toast')?.classList.remove('visible'));

const previewToggle = document.getElementById('previewToggle');
const previewBox = document.getElementById('preview');
let previewPlayer = null;
let previewReady = false;
let previewEntryId = null;
let hostProgress = null;

function estimatedHostTime() {
  if (!hostProgress || hostProgress.entryId !== latestState.nowPlaying?.entryId) return 0;
  const elapsed = latestState.paused ? 0 : (Date.now() - hostProgress.at) / 1000;
  return hostProgress.time + elapsed;
}

function syncPreview() {
  if (!previewReady || previewBox.hidden) return;
  const song = latestState.nowPlaying;
  if (!song) {
    previewEntryId = null;
    previewPlayer.stopVideo();
    return;
  }
  if (song.entryId !== previewEntryId) {
    previewEntryId = song.entryId;
    previewPlayer.loadVideoById({ videoId: song.id, startSeconds: estimatedHostTime() });
    return;
  }
  const playerState = previewPlayer.getPlayerState();
  if (latestState.paused && playerState === YT.PlayerState.PLAYING) previewPlayer.pauseVideo();
  if (!latestState.paused && playerState !== YT.PlayerState.PLAYING && playerState !== YT.PlayerState.BUFFERING) previewPlayer.playVideo();
  if (!latestState.paused && Math.abs(previewPlayer.getCurrentTime() - estimatedHostTime()) > 3) previewPlayer.seekTo(estimatedHostTime(), true);
}

async function openPreview() {
  previewBox.hidden = false;
  previewToggle.textContent = 'Ẩn video';
  if (previewPlayer) {
    previewEntryId = null;
    syncPreview();
    return;
  }
  await loadYouTubeApi();
  previewPlayer = new YT.Player('previewPlayer', {
    width: '100%',
    height: '100%',
    playerVars: { autoplay: 1, mute: 1, playsinline: 1, controls: 0, rel: 0, modestbranding: 1, disablekb: 1 },
    events: {
      onReady: () => {
        previewReady = true;
        previewPlayer.mute();
        syncPreview();
      },
    },
  });
}

function closePreview() {
  previewBox.hidden = true;
  previewToggle.textContent = 'Xem video';
  if (previewReady) previewPlayer.stopVideo();
}

previewToggle.addEventListener('click', () => (previewBox.hidden ? openPreview() : closePreview()));

socket.on('state', (state) => {
  if (!state.nowPlaying && !previewBox.hidden) closePreview();
  setTimeout(syncPreview);
});
socket.on('progress', (progress) => {
  hostProgress = { ...progress, at: Date.now() };
  syncPreview();
});

const remoteVolume = document.getElementById('remoteVolume');
const remoteVolumeValue = document.getElementById('remoteVolumeValue');
const remoteMute = document.getElementById('remoteMute');
let remoteVolumeTimer = null;
let isDraggingVolume = false;

function renderRemoteVolume(volume, muted) {
  const shown = muted ? 0 : volume;
  if (!isDraggingVolume) remoteVolume.value = shown;
  remoteVolume.style.setProperty('--fill', `${shown}%`);
  remoteVolumeValue.textContent = shown;
  remoteMute.innerHTML = icon(shown === 0 ? 'speakerOff' : 'speaker');
}

remoteVolume.addEventListener('pointerdown', () => { isDraggingVolume = true; });
remoteVolume.addEventListener('change', () => { isDraggingVolume = false; });
remoteVolume.addEventListener('input', () => {
  const volume = Number(remoteVolume.value);
  renderRemoteVolume(volume, volume === 0);
  clearTimeout(remoteVolumeTimer);
  remoteVolumeTimer = setTimeout(() => socket.emit('setVolume', volume), 120);
});

remoteMute.addEventListener('click', () => socket.emit('toggleMute'));

remoteRoot.querySelectorAll('[data-seek]').forEach((button) => {
  button.addEventListener('click', () => socket.emit('seekBy', Number(button.dataset.seek)));
});

socket.on('state', (state) => renderRemoteVolume(state.volume ?? 100, Boolean(state.muted)));
