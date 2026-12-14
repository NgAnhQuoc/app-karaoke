const stage = document.querySelector('.stage');
const videoHud = document.getElementById('videoHud');
const seekBar = document.getElementById('seekBar');
const seekFill = document.getElementById('seekFill');
const seekBuffered = document.getElementById('seekBuffered');
const seekHover = document.getElementById('seekHover');
const seekThumb = document.getElementById('seekThumb');
const seekTooltip = document.getElementById('seekTooltip');
const timeCurrent = document.getElementById('timeCurrent');
const timeTotal = document.getElementById('timeTotal');
const volumeSlider = document.getElementById('volumeSlider');
const centerFlash = document.getElementById('centerFlash');
const shield = document.querySelector('.video-shield');

const SEEK_STEP_SECONDS = 10;
const ARROW_SEEK_SECONDS = 5;
const VOLUME_STEP = 5;
const HUD_HIDE_DELAY = 2500;

let isSeekDragging = false;
let hudHideTimer = null;
let volumeEmitTimer = null;
let shieldClickTimer = null;

function canControl() {
  return isActivePlayer && playerReady && Boolean(loadedEntryId);
}

function formatTime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

function setSeekVisual(ratio) {
  const percent = `${Math.min(100, Math.max(0, ratio * 100))}%`;
  seekFill.style.width = percent;
  seekThumb.style.left = percent;
}

function resetSeekBar(durationText) {
  setSeekVisual(0);
  seekBuffered.style.width = '0';
  timeCurrent.textContent = '0:00';
  timeTotal.textContent = durationText || '0:00';
}

function updateProgress() {
  if (!playerReady || !loadedEntryId) return;
  const duration = player.getDuration();
  if (!duration) return;
  const current = player.getCurrentTime();
  if (!isSeekDragging) {
    setSeekVisual(current / duration);
    timeCurrent.textContent = formatTime(current);
  }
  seekBuffered.style.width = `${Math.min(100, player.getVideoLoadedFraction() * 100)}%`;
  timeTotal.textContent = formatTime(duration);
}

setInterval(updateProgress, 250);

function reportProgress() {
  if (!canControl()) return;
  socket.emit('progress', { entryId: loadedEntryId, time: player.getCurrentTime() });
}

function seekTo(seconds) {
  if (!canControl()) return;
  const duration = player.getDuration() || 0;
  player.seekTo(Math.max(0, Math.min(duration - 0.5, seconds)), true);
  updateProgress();
  setTimeout(reportProgress, 400);
}

function seekBy(seconds) {
  if (!canControl()) return;
  seekTo(player.getCurrentTime() + seconds);
  flashCenter(icon(seconds < 0 ? 'back10' : 'forward10'));
}

function ratioFromPointer(event) {
  const rect = seekBar.getBoundingClientRect();
  return Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
}

seekBar.addEventListener('pointermove', (event) => {
  if (!playerReady || !loadedEntryId) return;
  const ratio = ratioFromPointer(event);
  const duration = player.getDuration() || 0;
  seekHover.style.width = `${ratio * 100}%`;
  seekTooltip.textContent = formatTime(ratio * duration);
  const barWidth = seekBar.clientWidth;
  const tooltipHalf = seekTooltip.offsetWidth / 2;
  seekTooltip.style.left = `${Math.min(barWidth - tooltipHalf, Math.max(tooltipHalf, ratio * barWidth))}px`;
  if (isSeekDragging) {
    setSeekVisual(ratio);
    timeCurrent.textContent = formatTime(ratio * duration);
  }
});

seekBar.addEventListener('pointerleave', () => {
  seekHover.style.width = '0';
});

seekBar.addEventListener('pointerdown', (event) => {
  if (!canControl()) return;
  isSeekDragging = true;
  seekBar.classList.add('dragging');
  seekBar.setPointerCapture(event.pointerId);
  setSeekVisual(ratioFromPointer(event));
});

seekBar.addEventListener('pointerup', (event) => {
  if (!isSeekDragging) return;
  isSeekDragging = false;
  seekBar.classList.remove('dragging');
  seekTo(ratioFromPointer(event) * (player.getDuration() || 0));
});

function skipToNext() {
  if (latestState.queue.length === 0) return;
  socket.emit('next');
}

function togglePlay() {
  if (!latestState.nowPlaying) return;
  socket.emit('togglePause');
  flashCenter(icon(latestState.paused ? 'play' : 'pause'));
}

function updatePlayingUi(playerState) {
  const isPaused = playerState !== YT.PlayerState.PLAYING && playerState !== YT.PlayerState.BUFFERING;
  videoFrame.classList.toggle('is-paused', isPaused);
  if (isPaused) showHud();
}

function applyVolume(state) {
  if (!playerReady) return;
  if (player.getVolume() !== state.volume) player.setVolume(state.volume);
  if (state.muted && !player.isMuted()) player.mute();
  if (!state.muted && player.isMuted()) player.unMute();
  renderVolume(state.volume, state.muted);
}

function renderVolume(volume, muted) {
  const shownVolume = muted ? 0 : volume;
  if (document.activeElement !== volumeSlider) volumeSlider.value = shownVolume;
  volumeSlider.style.setProperty('--fill', `${shownVolume}%`);
  videoFrame.classList.toggle('is-muted', muted || volume === 0);
}

function changeVolume(volume) {
  const nextVolume = Math.round(Math.max(0, Math.min(100, volume)));
  if (playerReady) {
    player.setVolume(nextVolume);
    if (nextVolume > 0) player.unMute();
  }
  renderVolume(nextVolume, nextVolume === 0);
  clearTimeout(volumeEmitTimer);
  volumeEmitTimer = setTimeout(() => socket.emit('setVolume', nextVolume), 120);
}

volumeSlider.addEventListener('input', () => changeVolume(Number(volumeSlider.value)));
volumeSlider.addEventListener('change', () => volumeSlider.blur());

function toggleMute() {
  socket.emit('toggleMute');
  flashCenter(icon(latestState.muted ? 'speaker' : 'speakerOff'));
}

function flashCenter(markup) {
  centerFlash.innerHTML = markup;
  centerFlash.classList.remove('visible');
  void centerFlash.offsetWidth;
  centerFlash.classList.add('visible');
}

function showHud() {
  videoFrame.classList.add('show-hud');
  clearTimeout(hudHideTimer);
  hudHideTimer = setTimeout(() => {
    if (videoFrame.classList.contains('is-paused') || videoHud.matches(':hover') || isSeekDragging) return showHud();
    videoFrame.classList.remove('show-hud');
  }, HUD_HIDE_DELAY);
}

videoFrame.addEventListener('mousemove', showHud);
videoFrame.addEventListener('mouseleave', () => {
  if (!videoFrame.classList.contains('is-paused')) videoFrame.classList.remove('show-hud');
});

shield.addEventListener('click', () => {
  clearTimeout(shieldClickTimer);
  shieldClickTimer = setTimeout(togglePlay, 220);
});

shield.addEventListener('dblclick', () => {
  clearTimeout(shieldClickTimer);
  toggleFullscreen();
});

const buttonActions = {
  hudPlay: togglePlay,
  hudReplay: () => socket.emit('replay'),
  hudBack: () => seekBy(-SEEK_STEP_SECONDS),
  hudForward: () => seekBy(SEEK_STEP_SECONDS),
  hudNext: skipToNext,
  hudMute: toggleMute,
  hudFullscreen: toggleFullscreen,
  fullscreenButton: toggleFullscreen,
  exitFullscreenButton: toggleFullscreen,
};

for (const [id, action] of Object.entries(buttonActions)) {
  document.getElementById(id).addEventListener('click', (event) => {
    event.currentTarget.blur();
    action();
  });
}

const keyActions = {
  ' ': togglePlay,
  k: togglePlay,
  j: () => seekBy(-SEEK_STEP_SECONDS),
  l: () => seekBy(SEEK_STEP_SECONDS),
  ArrowLeft: () => seekBy(-ARROW_SEEK_SECONDS),
  ArrowRight: () => seekBy(ARROW_SEEK_SECONDS),
  ArrowUp: () => changeVolume((latestState.muted ? 0 : latestState.volume) + VOLUME_STEP),
  ArrowDown: () => changeVolume((latestState.muted ? 0 : latestState.volume) - VOLUME_STEP),
  m: toggleMute,
  f: toggleFullscreen,
  n: skipToNext,
};

document.addEventListener('keydown', (event) => {
  if (!connectModal.hidden || document.querySelector('.alert-backdrop') || event.target.matches('input[type="search"], input[type="text"], textarea') || event.metaKey || event.ctrlKey || event.altKey) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (/^[0-9]$/.test(key) && canControl()) {
    event.preventDefault();
    seekTo((Number(key) / 10) * player.getDuration());
    showHud();
    return;
  }
  const action = keyActions[key];
  if (!action) return;
  event.preventDefault();
  action();
  showHud();
});

socket.on('command', (command) => {
  if (!canControl() || !command) return;
  if (command.type === 'replay') {
    seekTo(0);
    player.playVideo();
  }
  if (command.type === 'seekBy') seekBy(command.seconds);
});

socket.on('state', (state) => renderVolume(state.volume, state.muted));
