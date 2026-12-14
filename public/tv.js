(function () {
  var SEEK_STEP_SECONDS = 10;
  var INFO_VISIBLE_MS = 4000;
  var DESIGN_WIDTH = 1280;
  var DESIGN_HEIGHT = 760;
  var ICONS = {
    play: '<path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="4.5" width="4" height="15" rx="1.3" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1.3" fill="currentColor" stroke="none"/>',
    next: '<path d="M4.5 5.6v12.8a1 1 0 0 0 1.53.85l9.6-6.4a1 1 0 0 0 0-1.7l-9.6-6.4A1 1 0 0 0 4.5 5.6z" fill="currentColor" stroke="none"/><path d="M19 5v14"/>',
    replay: '<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/>',
    back10: '<path d="M12 4a8 8 0 1 1-7.4 4.9"/><path d="M8.5 2 4.6 4.6 7.6 8"/><text x="12.2" y="15.6" font-size="7" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial">10</text>',
    forward10: '<path d="M12 4a8 8 0 1 0 7.4 4.9"/><path d="M15.5 2l3.9 2.6-3 3.4"/><text x="11.8" y="15.6" font-size="7" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial">10</text>'
  };
  var PLAYER_LOAD_TIMEOUT_MS = 20000;
  var VIDEO_START_TIMEOUT_MS = 25000;
  var KEY = {
    enter: 13,
    space: 32,
    left: 37,
    right: 39,
    pause: 19,
    play: 415,
    playPause: 179,
    stop: 413,
    fastForward: 417,
    rewind: 412,
    channelUp: 33,
    red: 403,
    green: 404
  };
  var KEY_NAMES = {
    Enter: KEY.enter,
    ' ': KEY.space,
    Spacebar: KEY.space,
    ArrowLeft: KEY.left,
    Left: KEY.left,
    ArrowRight: KEY.right,
    Right: KEY.right,
    Pause: KEY.pause,
    MediaPause: KEY.pause,
    MediaPlay: KEY.play,
    MediaPlayPause: KEY.playPause,
    MediaStop: KEY.stop,
    MediaFastForward: KEY.fastForward,
    MediaRewind: KEY.rewind,
    PageUp: KEY.channelUp,
    ChannelUp: KEY.channelUp,
    ColorF0Red: KEY.red,
    ColorF1Green: KEY.green
  };

  var socket = io();
  var mySocketId = null;
  var latestState = { nowPlaying: null, queue: [], paused: false, volume: 100, muted: false };
  var lastKnownProgress = null;
  var player = null;
  var playerReady = false;
  var wantsToPlay = false;
  var isActivePlayer = false;
  var loadedEntryId = null;
  var startedEntryId = null;
  var infoTimer = null;
  var flashTimer = null;
  var toastTimer = null;
  var startWatchdog = null;

  function byId(id) {
    return document.getElementById(id);
  }

  var startOverlay = byId('start');
  var standbyOverlay = byId('standby');
  var startButton = byId('start-button');
  var claimButton = byId('claim-button');
  var idle = byId('idle');
  var cover = byId('cover');
  var coverStatus = byId('cover-status');
  var coverTitle = byId('cover-title');
  var nextText = byId('next-text');
  var coverArt = byId('cover-art');
  var hudTitle = byId('hud-title');
  var flash = byId('flash');
  var toast = byId('toast');

  function show(element, visible) {
    if (visible) element.className = element.className.replace(/\s*\bhidden\b/g, '');
    else if (!/\bhidden\b/.test(element.className)) element.className += ' hidden';
  }

  function setClass(element, name, enabled) {
    var classes = element.className.split(/\s+/);
    var result = [];
    for (var i = 0; i < classes.length; i += 1) {
      if (classes[i] && classes[i] !== name) result.push(classes[i]);
    }
    if (enabled) result.push(name);
    element.className = result.join(' ');
  }

  function setText(element, text) {
    element.innerHTML = '';
    element.appendChild(document.createTextNode(text));
  }

  function scaleToScreen() {
    var scale = Math.min(window.innerHeight / DESIGN_HEIGHT, window.innerWidth / DESIGN_WIDTH);
    document.documentElement.style.fontSize = Math.max(8, 16 * scale) + 'px';
  }

  scaleToScreen();
  window.addEventListener('resize', scaleToScreen);

  function showToast(message) {
    toast.innerHTML = '';
    var span = document.createElement('span');
    span.appendChild(document.createTextNode(message));
    toast.appendChild(span);
    show(toast, true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { show(toast, false); }, 4000);
  }

  function flashIcon(name) {
    flash.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>';
    show(flash, true);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { show(flash, false); }, 1200);
  }

  function songLabel(song) {
    return song.requestedBy ? song.title + ' · ' + song.requestedBy : song.title;
  }

  function showInfo() {
    var song = latestState.nowPlaying;
    if (!song) return show(hudTitle, false);
    setText(hudTitle, songLabel(song));
    show(hudTitle, true);
    clearTimeout(infoTimer);
    infoTimer = setTimeout(function () { show(hudTitle, false); }, INFO_VISIBLE_MS);
  }

  function renderBar(state) {
    var next = state.queue && state.queue[0];
    nextText.innerHTML = '';
    if (!next) return setText(nextText, 'Hàng đợi trống, quét mã QR để thêm bài');
    var title = document.createElement('b');
    title.appendChild(document.createTextNode(next.title));
    nextText.appendChild(title);
    if (next.requestedBy) nextText.appendChild(document.createTextNode('  ·  ' + next.requestedBy));
  }

  function setIdle(isIdle) {
    show(idle, isIdle);
    if (isIdle) {
      show(cover, false);
      show(hudTitle, false);
    }
  }

  function showCover(status, song, isPaused) {
    setText(coverStatus, status);
    setText(coverTitle, song.title);
    if (coverArt.getAttribute('src') !== song.thumbnail) coverArt.src = song.thumbnail;
    setClass(cover, 'paused', isPaused);
    show(cover, true);
  }

  function getJson(url, onSuccess) {
    var request = new XMLHttpRequest();
    request.open('GET', url, true);
    request.onreadystatechange = function () {
      if (request.readyState !== 4 || request.status !== 200) return;
      try {
        onSuccess(JSON.parse(request.responseText));
      } catch (error) {}
    };
    request.send();
  }

  getJson('/api/connect-info', function (info) {
    byId('qr').src = info.qrDataUrl;
    byId('remote-url').appendChild(document.createTextNode(info.remoteUrl));
  });

  function applyVolume(state) {
    if (!playerReady) return;
    player.setVolume(state.volume);
    if (state.muted) player.mute();
    else player.unMute();
  }

  function watchVideoStart(entryId) {
    clearTimeout(startWatchdog);
    startWatchdog = setTimeout(function () {
      if (loadedEntryId === entryId && startedEntryId !== entryId) {
        showToast('Video tải lâu. Nếu không phát được, tivi này có thể không hỗ trợ YouTube nhúng.');
      }
    }, VIDEO_START_TIMEOUT_MS);
  }

  function applyState(state) {
    latestState = state;
    renderBar(state);
    if (!isActivePlayer || !playerReady) return;
    applyVolume(state);
    var song = state.nowPlaying;
    if (!song) {
      loadedEntryId = null;
      player.stopVideo();
      setIdle(true);
      return;
    }
    setIdle(false);
    if (song.entryId !== loadedEntryId) {
      loadedEntryId = song.entryId;
      startedEntryId = null;
      showCover(song.requestedBy ? 'Chuẩn bị hát · ' + song.requestedBy : 'Chuẩn bị hát', song, false);
      var resumeAt = lastKnownProgress && lastKnownProgress.entryId === song.entryId ? lastKnownProgress.time : 0;
      player.loadVideoById({ videoId: song.id, startSeconds: resumeAt });
      watchVideoStart(song.entryId);
      showInfo();
      return;
    }
    var playerState = player.getPlayerState();
    var isRunning = playerState === YT.PlayerState.PLAYING || playerState === YT.PlayerState.BUFFERING;
    if (state.paused && isRunning) player.pauseVideo();
    if (!state.paused && !isRunning && playerState !== YT.PlayerState.ENDED) player.playVideo();
  }

  function hideCaptions() {
    try {
      player.unloadModule('captions');
      player.unloadModule('cc');
    } catch (error) {}
  }

  function handlePlayerStateChange(event) {
    if (!isActivePlayer) return;
    var song = latestState.nowPlaying;
    if (event.data === YT.PlayerState.PLAYING) {
      if (startedEntryId !== loadedEntryId) hideCaptions();
      startedEntryId = loadedEntryId;
      show(cover, false);
      socket.emit('playerStatus', false);
    }
    if (event.data === YT.PlayerState.PAUSED) {
      if (song && startedEntryId === loadedEntryId) showCover('Tạm dừng', song, true);
      socket.emit('playerStatus', true);
    }
    if (event.data === YT.PlayerState.ENDED && loadedEntryId) socket.emit('ended', loadedEntryId);
  }

  function handlePlayerError() {
    if (!isActivePlayer) return;
    var failedEntryId = loadedEntryId;
    showToast('Video này không cho phát nhúng, tự chuyển bài...');
    setTimeout(function () { socket.emit('ended', failedEntryId); }, 2500);
  }

  function createPlayer() {
    player = new YT.Player('player', {
      width: '100%',
      height: '100%',
      playerVars: { autoplay: 1, playsinline: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, modestbranding: 1, cc_load_policy: 0 },
      events: {
        onReady: function () {
          playerReady = true;
          applyState(latestState);
        },
        onStateChange: handlePlayerStateChange,
        onError: handlePlayerError,
        onApiChange: hideCaptions
      }
    });
  }

  function loadYouTubeApi() {
    if (window.YT && window.YT.Player) return createPlayer();
    window.onYouTubeIframeAPIReady = createPlayer;
    var script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = function () { showToast('Không tải được trình phát YouTube. Kiểm tra kết nối mạng của tivi.'); };
    document.getElementsByTagName('head')[0].appendChild(script);
    setTimeout(function () {
      if (!playerReady) showToast('Trình phát YouTube chưa sẵn sàng. Tivi này có thể quá cũ để phát YouTube nhúng.');
    }, PLAYER_LOAD_TIMEOUT_MS);
  }

  function requestFullscreen() {
    var root = document.documentElement;
    var request = root.requestFullscreen || root.webkitRequestFullscreen || root.webkitRequestFullScreen;
    if (!request) return;
    try {
      request.call(root);
    } catch (error) {}
  }

  function claimPlayer() {
    wantsToPlay = true;
    socket.emit('claimPlayer', { onlyIfFree: false });
  }

  function becomeStandby() {
    isActivePlayer = false;
    loadedEntryId = null;
    if (playerReady) player.stopVideo();
    show(standbyOverlay, true);
    claimButton.focus();
  }

  socket.on('hello', function (socketId) {
    mySocketId = socketId;
  });

  socket.on('state', applyState);

  socket.on('progress', function (progress) {
    lastKnownProgress = progress;
  });

  socket.on('activePlayer', function (activeId) {
    if (activeId && activeId === mySocketId) {
      isActivePlayer = true;
      show(standbyOverlay, false);
      applyState(latestState);
      return;
    }
    if (activeId === null && wantsToPlay && isActivePlayer) {
      claimPlayer();
      return;
    }
    if (wantsToPlay) becomeStandby();
  });

  socket.on('connect', function () {
    if (isActivePlayer) claimPlayer();
  });

  socket.on('disconnect', function () {
    showToast('Mất kết nối tới máy chủ karaoke, đang thử lại...');
  });

  function canControl() {
    return isActivePlayer && playerReady && Boolean(loadedEntryId);
  }

  function seekBy(seconds) {
    if (!canControl()) return;
    var duration = player.getDuration() || 0;
    var target = Math.max(0, Math.min(duration - 0.5, player.getCurrentTime() + seconds));
    player.seekTo(target, true);
    setTimeout(reportProgress, 400);
    flashIcon(seconds < 0 ? 'back10' : 'forward10');
  }

  function reportProgress() {
    if (!canControl() || player.getPlayerState() !== YT.PlayerState.PLAYING) return;
    socket.emit('progress', { entryId: loadedEntryId, time: player.getCurrentTime() });
  }

  setInterval(reportProgress, 3000);

  socket.on('command', function (command) {
    if (!canControl() || !command) return;
    if (command.type === 'replay') {
      player.seekTo(0, true);
      player.playVideo();
    }
    if (command.type === 'seekBy') seekBy(command.seconds);
  });

  function togglePause() {
    if (!latestState.nowPlaying) return;
    socket.emit('togglePause');
    flashIcon(latestState.paused ? 'play' : 'pause');
  }

  function skipToNext() {
    if (!latestState.queue.length) return;
    socket.emit('next');
    flashIcon('next');
  }

  function isOverlayOpen() {
    return !/\bhidden\b/.test(standbyOverlay.className) || document.body.contains(startOverlay);
  }

  document.addEventListener('keydown', function (event) {
    if (isOverlayOpen()) return;
    var code = event.keyCode || event.which || KEY_NAMES[event.key] || 0;
    var handled = true;
    if (code === KEY.enter || code === KEY.space || code === KEY.play || code === KEY.pause || code === KEY.playPause || code === KEY.stop) togglePause();
    else if (code === KEY.left || code === KEY.rewind) seekBy(-SEEK_STEP_SECONDS);
    else if (code === KEY.right || code === KEY.fastForward) seekBy(SEEK_STEP_SECONDS);
    else if (code === KEY.channelUp || code === KEY.green) skipToNext();
    else if (code === KEY.red) {
      socket.emit('replay');
      flashIcon('replay');
    }
    else handled = false;
    if (handled && event.preventDefault) event.preventDefault();
    showInfo();
  });

  document.addEventListener('mousemove', showInfo);

  startButton.addEventListener('click', function () {
    startOverlay.parentNode.removeChild(startOverlay);
    requestFullscreen();
    claimPlayer();
    loadYouTubeApi();
  });

  claimButton.addEventListener('click', function () {
    show(standbyOverlay, false);
    claimPlayer();
  });

  startButton.focus();
})();
