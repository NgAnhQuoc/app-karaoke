const sidebar = document.getElementById('sidebar');
const idle = document.getElementById('idle');
const upNext = document.getElementById('upNext');
const startOverlay = document.getElementById('startOverlay');

setupSearch(sidebar);
setupQueueView(sidebar);
setupTabs(sidebar, () => sidebar.querySelector('.sidebar-body').scrollTo(0, 0));

let player = null;
let playerReady = false;
let loadedEntryId = null;
let pendingState = null;
let wantsToPlay = false;
let isActivePlayer = false;
let lastKnownProgress = null;
const standbyOverlay = document.getElementById('standbyOverlay');
const videoFrame = document.getElementById('videoFrame');
const videoCover = document.getElementById('videoCover');
const coverArt = document.getElementById('coverArt');
const coverStatus = document.getElementById('coverStatus');
const coverTitle = document.getElementById('coverTitle');
const hudTitle = document.getElementById('hudTitle');
let startedEntryId = null;
let currentSong = null;

const connectModal = document.getElementById('connectModal');
const copyUrlButton = document.getElementById('copyUrlButton');

function openConnectModal() {
  connectModal.hidden = false;
  document.getElementById('connectClose').focus();
}

function closeConnectModal() {
  connectModal.hidden = true;
}

document.getElementById('connectButton').addEventListener('click', openConnectModal);
document.getElementById('connectClose').addEventListener('click', closeConnectModal);
connectModal.addEventListener('click', (event) => {
  if (event.target === connectModal) closeConnectModal();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !connectModal.hidden) closeConnectModal();
});

copyUrlButton.addEventListener('click', async () => {
  const url = document.getElementById('remoteUrl').textContent;
  try {
    await navigator.clipboard.writeText(url);
    copyUrlButton.textContent = 'Đã chép ✓';
  } catch {
    copyUrlButton.textContent = 'Không chép được';
  }
  setTimeout(() => { copyUrlButton.textContent = 'Sao chép'; }, 1800);
});

fetch('/api/connect-info').then((response) => response.json()).then(({ remoteUrl, qrDataUrl }) => {
  document.getElementById('qr').src = qrDataUrl;
  document.getElementById('idleQr').src = qrDataUrl;
  document.getElementById('remoteUrl').textContent = remoteUrl;
  document.getElementById('idleUrl').textContent = remoteUrl;
});

function renderUpNext(state) {
  const next = state.queue[0];
  upNext.innerHTML = next
    ? `<span class="up-next-label">Tiếp theo</span><b>${escapeHtml(next.title)}</b>${next.requestedBy ? `<span class="up-next-singer">${icon('mic', 'inline')}${escapeHtml(next.requestedBy)}</span>` : ''}`
    : '<span class="up-next-label">Tiếp theo</span>Hàng đợi trống, quét mã QR để thêm bài';
}

function applyState(state) {
  renderUpNext(state);
  if (!isActivePlayer) return;
  if (!playerReady) {
    pendingState = state;
    return;
  }
  applyVolume(state);
  const song = state.nowPlaying;
  if (!song) {
    loadedEntryId = null;
    currentSong = null;
    player.stopVideo();
    setIdle(true);
    return;
  }
  setIdle(false);
  if (song.entryId !== loadedEntryId) {
    loadedEntryId = song.entryId;
    prepareCover(song);
    const resumeAt = lastKnownProgress?.entryId === song.entryId ? lastKnownProgress.time : 0;
    player.loadVideoById({ videoId: song.id, startSeconds: resumeAt });
    return;
  }
  const playerState = player.getPlayerState();
  const isRunning = playerState === YT.PlayerState.PLAYING || playerState === YT.PlayerState.BUFFERING;
  if (state.paused && isRunning) player.pauseVideo();
  if (!state.paused && !isRunning && playerState !== YT.PlayerState.ENDED) player.playVideo();
}

function setIdle(isIdle) {
  idle.hidden = !isIdle;
  document.body.classList.toggle('is-idle', isIdle);
}

function prepareCover(song) {
  currentSong = song;
  startedEntryId = null;
  coverArt.src = song.thumbnail;
  coverStatus.textContent = song.requestedBy ? `Chuẩn bị hát · ${song.requestedBy}` : 'Chuẩn bị hát';
  coverTitle.textContent = song.title;
  hudTitle.textContent = song.requestedBy ? `${song.title} · ${song.requestedBy}` : song.title;
  videoCover.classList.remove('hidden', 'paused');
  resetSeekBar(song.duration);
}

function updateCover(playerState) {
  if (!currentSong) return;
  if (playerState === YT.PlayerState.PLAYING) {
    if (startedEntryId !== loadedEntryId) hideYouTubeCaptions();
    startedEntryId = loadedEntryId;
    videoCover.classList.add('hidden');
    videoCover.classList.remove('paused');
    return;
  }
  if (playerState === YT.PlayerState.PAUSED && startedEntryId === loadedEntryId) {
    coverStatus.textContent = 'Tạm dừng';
    coverTitle.textContent = currentSong.title;
    videoCover.classList.add('paused');
    videoCover.classList.remove('hidden');
    return;
  }
  if (playerState === YT.PlayerState.ENDED) videoCover.classList.remove('hidden', 'paused');
}

function hideYouTubeCaptions() {
  try {
    player.unloadModule('captions');
    player.unloadModule('cc');
  } catch {}
}

setIdle(true);

function handlePlayerStateChange(event) {
  if (!isActivePlayer) return;
  updateCover(event.data);
  updatePlayingUi(event.data);
  if (event.data === YT.PlayerState.ENDED && loadedEntryId) socket.emit('ended', loadedEntryId);
  if (event.data === YT.PlayerState.PAUSED) socket.emit('playerStatus', true);
  if (event.data === YT.PlayerState.PLAYING) socket.emit('playerStatus', false);
}

function handlePlayerError() {
  if (!isActivePlayer) return;
  const failedEntryId = loadedEntryId;
  showToast('Video này không cho phép phát nhúng, tự chuyển bài...');
  setTimeout(() => socket.emit('ended', failedEntryId), 2500);
}

socket.on('state', applyState);

function claimPlayer(options = {}) {
  wantsToPlay = true;
  socket.emit('claimPlayer', { onlyIfFree: Boolean(options.onlyIfFree) });
}

function becomeStandby() {
  isActivePlayer = false;
  loadedEntryId = null;
  if (playerReady) player.stopVideo();
  standbyOverlay.hidden = false;
}

socket.on('activePlayer', (activeId) => {
  if (activeId === socket.id) {
    isActivePlayer = true;
    standbyOverlay.hidden = true;
    applyState(latestState);
    return;
  }
  if (activeId === null && wantsToPlay && isActivePlayer) {
    claimPlayer();
    return;
  }
  if (wantsToPlay) becomeStandby();
});

socket.on('connect', () => {
  if (isActivePlayer) claimPlayer();
});

socket.on('progress', (progress) => {
  lastKnownProgress = progress;
});

document.getElementById('claimButton').addEventListener('click', () => claimPlayer());

setInterval(() => {
  if (!isActivePlayer || !playerReady || !loadedEntryId || player.getPlayerState() !== YT.PlayerState.PLAYING) return;
  socket.emit('progress', { entryId: loadedEntryId, time: player.getCurrentTime() });
}, 3000);

const isAutostart = new URLSearchParams(location.search).has('autostart');

document.getElementById('startButton').addEventListener('click', async (event) => {
  startOverlay.remove();
  claimPlayer({ onlyIfFree: isAutostart && !event.isTrusted });
  await loadYouTubeApi();
  player = new YT.Player('player', {
    width: '100%',
    height: '100%',
    playerVars: { autoplay: 1, playsinline: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, modestbranding: 1, cc_load_policy: 0 },
    events: {
      onReady: () => {
        playerReady = true;
        if (isActivePlayer) applyState(pendingState || latestState);
      },
      onStateChange: handlePlayerStateChange,
      onError: handlePlayerError,
      onApiChange: hideYouTubeCaptions,
    },
  });
});

if (isAutostart) document.getElementById('startButton').click();
