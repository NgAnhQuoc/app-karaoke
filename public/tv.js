(function () {
  var SEEK_STEP_SECONDS = 10;
  var INFO_VISIBLE_MS = 6000;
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
  var nowBox = byId('now');
  var nowText = byId('now-text');
  var flash = byId('flash');
  var toast = byId('toast');

  function show(element, visible) {
    if (visible) element.className = element.className.replace(/\s*\bhidden\b/g, '');
    else if (!/\bhidden\b/.test(element.className)) element.className += ' hidden';
  }

  function setBodyClass(name, enabled) {
    var classes = document.body.className.split(/\s+/);
    var result = [];
    for (var i = 0; i < classes.length; i += 1) {
      if (classes[i] && classes[i] !== name) result.push(classes[i]);
    }
    if (enabled) result.push(name);
    document.body.className = result.join(' ');
  }

  function showToast(message) {
    toast.innerHTML = '';
    var span = document.createElement('span');
    span.appendChild(document.createTextNode(message));
    toast.appendChild(span);
    show(toast, true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { show(toast, false); }, 4000);
  }

  function flashText(text) {
    flash.innerHTML = '';
    flash.appendChild(document.createTextNode(text));
    show(flash, true);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { show(flash, false); }, 1200);
  }

  function songLabel(song) {
    return song.requestedBy ? song.title + ' · ' + song.requestedBy : song.title;
  }

  function showInfo() {
    setBodyClass('show-info', true);
    show(nowBox, Boolean(latestState.nowPlaying));
    clearTimeout(infoTimer);
    infoTimer = setTimeout(function () {
      setBodyClass('show-info', false);
      show(nowBox, false);
    }, INFO_VISIBLE_MS);
  }

  function renderBar(state) {
    var next = state.queue && state.queue[0];
    nextText.innerHTML = '';
    nextText.appendChild(document.createTextNode(next ? songLabel(next) : 'Hàng đợi trống, quét mã QR để thêm bài'));
    nowText.innerHTML = '';
    if (state.nowPlaying) nowText.appendChild(document.createTextNode('Đang hát: ' + songLabel(state.nowPlaying)));
  }

  function setIdle(isIdle) {
    show(idle, isIdle);
    setBodyClass('playing', !isIdle);
    if (isIdle) show(cover, false);
  }

  function showCover(status, title) {
    coverStatus.innerHTML = '';
    coverStatus.appendChild(document.createTextNode(status));
    coverTitle.innerHTML = '';
    coverTitle.appendChild(document.createTextNode(title));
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
      showCover(song.requestedBy ? 'Chuẩn bị hát · ' + song.requestedBy : 'Chuẩn bị hát', song.title);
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
      if (song && startedEntryId === loadedEntryId) showCover('Tạm dừng', song.title);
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
    flashText(seconds < 0 ? '« ' + Math.abs(seconds) + ' giây' : Math.abs(seconds) + ' giây »');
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
    flashText(latestState.paused ? 'Phát' : 'Tạm dừng');
  }

  function skipToNext() {
    if (!latestState.queue.length) return;
    socket.emit('next');
    flashText('Qua bài');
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
    else if (code === KEY.red) socket.emit('replay');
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
