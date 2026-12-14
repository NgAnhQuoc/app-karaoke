const { contextBridge } = require('electron');

const YOUTUBE_HOST_PATTERN = /(^|\.)(youtube\.com|youtube-nocookie\.com)$/;

function installYouTubeAdPrune() {
  if (window.__karaokeAdPrune) return;
  window.__karaokeAdPrune = true;

  const AD_KEYS = ['adPlacements', 'adSlots', 'playerAds'];
  const MAX_DEPTH = 6;
  window.__karaokePrunedCount = 0;

  const pruneAds = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > MAX_DEPTH) return value;
    for (const key of AD_KEYS) {
      if (key in value) {
        delete value[key];
        window.__karaokePrunedCount += 1;
      }
    }
    for (const key of ['playerResponse', 'embedded_player_response', 'response', 'args']) {
      if (value[key] && typeof value[key] === 'object') pruneAds(value[key], depth + 1);
    }
    if (Array.isArray(value)) value.forEach((item) => pruneAds(item, depth + 1));
    return value;
  };

  const originalParse = JSON.parse;
  JSON.parse = function parseWithoutAds(...args) {
    return pruneAds(originalParse.apply(this, args));
  };

  const originalJson = Response.prototype.json;
  Response.prototype.json = function jsonWithoutAds(...args) {
    return originalJson.apply(this, args).then((data) => pruneAds(data));
  };

  for (const globalName of ['ytInitialPlayerResponse', 'ytplayer']) {
    let storedValue = window[globalName];
    try {
      Object.defineProperty(window, globalName, {
        configurable: true,
        get: () => storedValue,
        set: (next) => {
          storedValue = pruneAds(next);
        },
      });
    } catch {}
  }
}

if (YOUTUBE_HOST_PATTERN.test(location.hostname)) {
  contextBridge.executeInMainWorld({ func: installYouTubeAdPrune });
}
