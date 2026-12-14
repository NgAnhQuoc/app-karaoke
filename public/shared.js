const socket = io();
let latestState = { nowPlaying: null, queue: [], history: [], favorites: [], paused: false };

socket.on('state', (state) => {
  latestState = state;
});

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

let youTubeApiPromise = null;

function loadYouTubeApi() {
  if (youTubeApiPromise) return youTubeApiPromise;
  youTubeApiPromise = new Promise((resolve) => {
    if (window.YT?.Player) return resolve();
    window.onYouTubeIframeAPIReady = resolve;
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(script);
  });
  return youTubeApiPromise;
}

function getSingerName() {
  return localStorage.getItem('singerName') || '';
}

function showToast(message) {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove('visible'), 2200);
}

function findSongStatus(songId, state = latestState) {
  if (state.nowPlaying?.id === songId) return { kind: 'playing' };
  const position = state.queue.findIndex((entry) => entry.id === songId);
  if (position !== -1) return { kind: 'queued', position, entryId: state.queue[position].entryId };
  return { kind: 'none' };
}

const heartTargets = new Map();

function isFavorite(songId, state = latestState) {
  return (state.favorites || []).some((favorite) => favorite.id === songId);
}

function renderHeartButton(song, className = '') {
  heartTargets.set(song.id, song);
  const active = isFavorite(song.id);
  const label = active ? 'Bỏ yêu thích' : 'Thêm vào yêu thích';
  return `<button type="button" class="icon-btn heart-btn ${active ? 'active' : ''} ${className}" data-favorite="${escapeHtml(song.id)}" data-tooltip="${label}" aria-label="${label}" aria-pressed="${active}">${icon('heart')}</button>`;
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-favorite]');
  if (!button) return;
  const song = heartTargets.get(button.dataset.favorite);
  if (!song) return;
  socket.emit('toggleFavorite', song);
  showToast(isFavorite(song.id) ? `Đã bỏ yêu thích: ${song.title}` : `Đã thêm vào yêu thích: ${song.title}`);
});

function addSong(song, priority) {
  const status = findSongStatus(song.id);
  if (status.kind === 'playing') return;
  if (status.kind === 'queued') {
    if (!priority || status.position === 0) return;
    socket.emit('prioritize', status.entryId);
    showToast(`Đã đưa lên đầu: ${song.title}`);
    return;
  }
  socket.emit('add', { song, requestedBy: getSingerName(), priority });
  showToast(priority ? `Đã ưu tiên: ${song.title}` : `Đã thêm: ${song.title}`);
}

const FEED_CATEGORIES = [
  ['featured', 'Đề xuất'],
  ['pop', `Nhạc trẻ ${new Date().getFullYear()}`],
  ['bolero', 'Bolero'],
  ['duet', 'Song ca'],
  ['remix', 'Remix'],
  ['english', 'Tiếng Anh'],
  ['kids', 'Thiếu nhi'],
];

function setupSuggestions(form, input) {
  const list = document.createElement('div');
  list.className = 'suggestions';
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  form.querySelector('.search-row').appendChild(list);
  let suggestions = [];
  let activeIndex = -1;
  let typedKeyword = '';
  let requestId = 0;
  let timer = null;

  function close() {
    clearTimeout(timer);
    requestId += 1;
    list.hidden = true;
    activeIndex = -1;
  }

  function highlight(suggestion) {
    if (!suggestion.toLowerCase().startsWith(typedKeyword.toLowerCase())) return escapeHtml(suggestion);
    return `${escapeHtml(suggestion.slice(0, typedKeyword.length))}<b>${escapeHtml(suggestion.slice(typedKeyword.length))}</b>`;
  }

  function render() {
    list.innerHTML = suggestions.map((suggestion, index) => `
      <button type="button" class="suggestion ${index === activeIndex ? 'active' : ''}" role="option" aria-selected="${index === activeIndex}" tabindex="-1" data-index="${index}">
        ${icon('search')}<span>${highlight(suggestion)}</span>
      </button>`).join('');
    list.hidden = !suggestions.length;
  }

  async function load() {
    const keyword = input.value.trim();
    if (!keyword) return close();
    requestId += 1;
    const currentRequest = requestId;
    try {
      const response = await fetch(`/api/suggest?q=${encodeURIComponent(keyword)}`);
      const received = await response.json();
      if (currentRequest !== requestId || document.activeElement !== input) return;
      typedKeyword = keyword;
      suggestions = received;
      activeIndex = -1;
      render();
    } catch {
      close();
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (!input.value.trim()) return close();
    timer = setTimeout(load, 200);
  }

  function choose(index) {
    input.value = suggestions[index];
    close();
    form.requestSubmit();
  }

  input.addEventListener('input', schedule);
  input.addEventListener('focus', schedule);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (event) => {
    if (list.hidden || event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const optionCount = suggestions.length + 1;
      activeIndex = (activeIndex + 1 + step + optionCount) % optionCount - 1;
      input.value = activeIndex === -1 ? typedKeyword : suggestions[activeIndex];
      render();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  list.addEventListener('mousedown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => {
    const option = event.target.closest('[data-index]');
    if (option) choose(Number(option.dataset.index));
  });
  form.addEventListener('submit', close);
}

function setupSearch(root) {
  const form = root.querySelector('.search-form');
  const input = root.querySelector('.search-input');
  const karaokeToggle = root.querySelector('.karaoke-toggle');
  const results = root.querySelector('.search-results');
  const nameInput = root.querySelector('.singer-name');
  let currentResults = [];
  const favoriteList = root.querySelector('.favorite-list');
  const pendingSongIds = new Map();

  if (nameInput) {
    nameInput.value = getSingerName();
    nameInput.addEventListener('input', () => localStorage.setItem('singerName', nameInput.value.trim()));
  }

  if (karaokeToggle) {
    karaokeToggle.checked = localStorage.getItem('karaokeMode') !== 'off';
    karaokeToggle.addEventListener('change', () => localStorage.setItem('karaokeMode', karaokeToggle.checked ? 'on' : 'off'));
  }

  setupSuggestions(form, input);

  const chips = document.createElement('div');
  chips.className = 'feed-chips';
  chips.innerHTML = FEED_CATEGORIES.map(([category, label]) => `<button type="button" class="chip" data-category="${category}">${label}</button>`).join('');
  results.before(chips);
  let listRequestId = 0;
  let activeCategory = null;

  function markCategory(category) {
    activeCategory = category;
    chips.querySelectorAll('.chip').forEach((chip) => {
      const isActive = chip.dataset.category === category;
      chip.classList.toggle('active', isActive);
      chip.setAttribute('aria-pressed', isActive);
    });
  }

  async function showList(url, loadingText, errorText) {
    listRequestId += 1;
    const requestId = listRequestId;
    if (currentResults.length) {
      results.classList.add('loading');
    } else {
      results.innerHTML = `<div class="empty"><span class="spinner" aria-hidden="true"></span>${loadingText}</div>`;
    }
    try {
      const response = await fetch(url);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      if (requestId !== listRequestId) return;
      currentResults = body;
      results.classList.remove('loading');
      renderResults();
    } catch (error) {
      if (requestId !== listRequestId) return;
      currentResults = [];
      results.classList.remove('loading');
      results.innerHTML = `<div class="empty">${errorText}: ${escapeHtml(error.message)}</div>`;
    }
  }

  function showFeed(category) {
    markCategory(category);
    showList(`/api/feed?category=${category}&karaoke=${karaokeToggle?.checked === false ? 'off' : 'on'}`, 'Đang tải…', 'Không tải được danh sách');
  }

  karaokeToggle?.addEventListener('change', () => {
    if (activeCategory) showFeed(activeCategory);
    else if (input.value.trim()) form.requestSubmit();
  });

  chips.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-category]');
    if (!chip) return;
    input.value = '';
    showFeed(chip.dataset.category);
  });

  input.addEventListener('input', () => {
    if (!input.value && !activeCategory) showFeed('featured');
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const keyword = input.value.trim();
    if (!keyword) return;
    const query = karaokeToggle?.checked && !/karaoke/i.test(keyword) ? `${keyword} karaoke` : keyword;
    input.blur();
    markCategory(null);
    showList(`/api/search?q=${encodeURIComponent(query)}`, 'Đang tìm…', 'Lỗi tìm kiếm');
  });

  showFeed('featured');

  function renderFavorites() {
    const favorites = latestState.favorites || [];
    if (!favorites.length) {
      favoriteList.innerHTML = '<div class="empty">Chưa có bài yêu thích. Bấm hình trái tim ở một bài để lưu lại.</div>';
      return;
    }
    favoriteList.innerHTML = renderSongRows(favorites, 'favorite');
  }

  function renderSongRows(songs, source) {
    return songs.map((song, index) => `
      <div class="song">
        <img class="thumb" src="${escapeHtml(song.thumbnail)}" alt="" loading="lazy">
        <div class="song-info">
          <div class="song-title">${escapeHtml(song.title)}</div>
          <div class="song-meta">${escapeHtml(song.channel)}${song.duration ? ` · ${escapeHtml(song.duration)}` : ''}</div>
        </div>
        ${renderHeartButton(song, 'row-heart')}
        <div class="song-actions" data-source="${source}">${renderResultActions(song, index)}</div>
      </div>`).join('');
  }

  function songFromButton(button, index) {
    return button.closest('[data-source]').dataset.source === 'favorite' ? latestState.favorites[index] : currentResults[index];
  }

  function renderResults() {
    if (!currentResults.length) {
      results.innerHTML = '<div class="empty">Không tìm thấy bài nào</div>';
      return;
    }
    results.innerHTML = renderSongRows(currentResults, 'search');
  }

  function renderResultActions(song, index) {
    const pendingAction = pendingSongIds.get(song.id);
    if (pendingAction) {
      return `<button class="btn primary small" disabled><span class="spinner small" aria-hidden="true"></span>${pendingAction === 'priority' ? 'Đang ưu tiên' : 'Đang thêm'}</button>`;
    }
    const status = findSongStatus(song.id);
    if (status.kind === 'playing') {
      return `<span class="status-pill playing"><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>Đang hát</span>`;
    }
    if (status.kind === 'queued') {
      const atTop = status.position === 0;
      return `
        <span class="status-pill queued">${icon('check')}Đã thêm · #${status.position + 1}</span>
        <button class="btn tinted small" data-priority="${index}" ${atTop ? 'disabled' : ''} title="${atTop ? 'Đã ở đầu hàng đợi' : 'Đưa lên đầu hàng đợi'}">${icon('toTop')}${atTop ? 'Hát kế tiếp' : 'Ưu tiên'}</button>`;
    }
    return `
      <button class="btn primary small" data-add="${index}">${icon('plus')}Thêm</button>
      <button class="btn tinted small" data-priority="${index}" title="Thêm và ưu tiên lên đầu hàng đợi">${icon('toTop')}Ưu tiên</button>`;
  }

  function markPending(song, action) {
    pendingSongIds.set(song.id, action);
    renderLists();
    setTimeout(() => {
      if (pendingSongIds.get(song.id) !== action) return;
      pendingSongIds.delete(song.id);
      renderLists();
    }, 4000);
  }

  function handleSongAction(event) {
    const addButton = event.target.closest('[data-add]');
    const priorityButton = event.target.closest('[data-priority]');
    const button = addButton || priorityButton;
    if (!button) return;
    const song = songFromButton(button, addButton ? button.dataset.add : button.dataset.priority);
    if (!song) return;
    markPending(song, addButton ? 'add' : 'priority');
    addSong(song, Boolean(priorityButton));
  }

  function renderLists() {
    if (currentResults.length) renderResults();
    renderFavorites();
  }

  results.addEventListener('click', handleSongAction);
  favoriteList.addEventListener('click', handleSongAction);

  socket.on('state', () => {
    pendingSongIds.clear();
    renderLists();
  });
}

function renderNowPlaying(container, state) {
  const song = state.nowPlaying;
  if (!song) {
    container.innerHTML = '<div class="empty">Chưa có bài nào đang phát</div>';
    return;
  }
  container.innerHTML = `
    <div class="song now">
      <img class="thumb" src="${escapeHtml(song.thumbnail)}" alt="">
      <div class="song-info">
        <div class="label">${state.paused ? 'Tạm dừng' : '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>Đang hát'}</div>
        <div class="song-title">${escapeHtml(song.title)}</div>
        <div class="song-meta">${song.requestedBy ? `${icon('mic', 'inline')}${escapeHtml(song.requestedBy)}` : escapeHtml(song.channel)}</div>
      </div>
      ${renderHeartButton(song)}
    </div>`;
}

function renderQueue(container, state) {
  if (!state.queue.length) {
    container.innerHTML = '<div class="empty">Hàng đợi trống — tìm và thêm bài nhé!</div>';
    return;
  }
  container.innerHTML = state.queue.map((entry, index) => `
    <div class="song queued">
      <div class="position">${index + 1}</div>
      <img class="thumb small" src="${escapeHtml(entry.thumbnail)}" alt="" loading="lazy">
      <div class="song-info">
        <div class="song-title">${escapeHtml(entry.title)}</div>
        <div class="song-meta">${entry.requestedBy ? `${icon('mic', 'inline')}${escapeHtml(entry.requestedBy)} · ` : ''}${escapeHtml(entry.duration)}</div>
      </div>
      ${renderHeartButton(entry, 'row-heart')}
      <div class="song-actions compact">
        <button class="btn primary small" data-action="playNow" data-id="${entry.entryId}">${icon('play')}Phát ngay</button>
        <span class="actions-spacer"></span>
        <button class="icon-btn" data-action="prioritize" data-id="${entry.entryId}" data-tooltip="Ưu tiên lên đầu" aria-label="Ưu tiên lên đầu" ${index === 0 ? 'disabled' : ''}>${icon('toTop')}</button>
        <button class="icon-btn" data-action="up" data-id="${entry.entryId}" data-tooltip="Đẩy lên" aria-label="Lên" ${index === 0 ? 'disabled' : ''}>${icon('arrowUp')}</button>
        <button class="icon-btn" data-action="down" data-id="${entry.entryId}" data-tooltip="Đẩy xuống" aria-label="Xuống" ${index === state.queue.length - 1 ? 'disabled' : ''}>${icon('arrowDown')}</button>
        <button class="icon-btn danger" data-action="remove" data-id="${entry.entryId}" data-tooltip="Xoá khỏi hàng đợi" aria-label="Xoá">${icon('trash')}</button>
      </div>
    </div>`).join('');
}

function bindQueueActions(container) {
  container.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    if (action === 'playNow') socket.emit('playNow', id);
    if (action === 'prioritize') socket.emit('prioritize', id);
    if (action === 'up' || action === 'down') socket.emit('move', { entryId: id, direction: action });
    if (action === 'remove') socket.emit('remove', id);
  });
}

function showConfirm({ title, message, confirmText, cancelText = 'Huỷ', destructive = false }) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'alert-backdrop';
    backdrop.innerHTML = `
      <div class="alert" role="alertdialog" aria-modal="true" aria-labelledby="alertTitle" aria-describedby="alertMessage">
        <div class="alert-body">
          <div class="alert-title" id="alertTitle">${escapeHtml(title)}</div>
          ${message ? `<div class="alert-message" id="alertMessage">${escapeHtml(message)}</div>` : ''}
        </div>
        <div class="alert-actions">
          <button class="alert-button" data-result="cancel">${escapeHtml(cancelText)}</button>
          <button class="alert-button ${destructive ? 'destructive' : 'bold'}" data-result="confirm">${escapeHtml(confirmText)}</button>
        </div>
      </div>`;

    const close = (confirmed) => {
      document.removeEventListener('keydown', handleKey, true);
      backdrop.classList.add('closing');
      setTimeout(() => backdrop.remove(), 160);
      previousFocus?.focus?.();
      resolve(confirmed);
    };

    const handleKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(false);
      }
      if (event.key === 'Tab') {
        const buttons = [...backdrop.querySelectorAll('.alert-button')];
        const index = buttons.indexOf(document.activeElement);
        event.preventDefault();
        buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      }
    };

    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) return close(false);
      const button = event.target.closest('[data-result]');
      if (button) close(button.dataset.result === 'confirm');
    });
    document.addEventListener('keydown', handleKey, true);
    document.body.appendChild(backdrop);
    backdrop.querySelector('[data-result="cancel"]').focus();
  });
}

async function confirmClearQueue() {
  const count = latestState.queue.length;
  if (!count) return;
  const confirmed = await showConfirm({
    title: 'Xoá hết hàng đợi?',
    message: `${count} bài đang chờ sẽ bị xoá. Bài đang hát vẫn tiếp tục phát.`,
    confirmText: 'Xoá hết',
    destructive: true,
  });
  if (!confirmed) return;
  socket.emit('clear');
  showToast('Đã xoá hết hàng đợi');
}

function bindControls(root) {
  root.querySelectorAll('[data-control]').forEach((button) => {
    button.addEventListener('click', () => {
      const control = button.dataset.control;
      if (control === 'clear') {
        confirmClearQueue();
        return;
      }
      socket.emit(control);
    });
  });
}

function setupQueueView(root) {
  const nowPlaying = root.querySelector('.now-playing');
  const queue = root.querySelector('.queue-list');
  const count = root.querySelector('.queue-count');
  const pauseButton = root.querySelector('[data-control="togglePause"]');
  bindQueueActions(queue);
  bindControls(root);
  socket.on('state', (state) => {
    renderNowPlaying(nowPlaying, state);
    renderQueue(queue, state);
    document.body.classList.toggle('no-song', !state.nowPlaying);
    document.body.classList.toggle('no-next', state.queue.length === 0);
    if (count) {
      const totalSongs = state.queue.length + (state.nowPlaying ? 1 : 0);
      count.textContent = totalSongs;
      count.hidden = totalSongs === 0;
    }
    if (pauseButton) {
      const pauseIcon = icon(state.paused ? 'play' : 'pause');
      pauseButton.innerHTML = pauseButton.classList.contains('transport-btn') ? pauseIcon : `${pauseIcon}${state.paused ? 'Phát' : 'Dừng'}`;
    }
  });
}

function setupTabs(root, onChange) {
  const tabs = root.querySelectorAll('.tab');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((other) => other.classList.toggle('active', other === tab));
      root.querySelectorAll('.panel').forEach((panel) => {
        panel.hidden = panel.dataset.panel !== tab.dataset.tab;
      });
      if (onChange) onChange(tab.dataset.tab);
    });
  });
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
