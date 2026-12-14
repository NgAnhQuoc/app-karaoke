const SEARCH_URL = 'https://www.youtube.com/results';
const VIDEO_FILTER = 'EgIQAQ%3D%3D';
const SUGGEST_URL = 'https://suggestqueries.google.com/complete/search';
const MAX_SUGGESTIONS = 8;
const FEED_CACHE_MS = 30 * 60 * 1000;
const MAX_FEED_VIDEOS = 30;
const KARAOKE_FEED_QUERIES = {
  featured: ['karaoke nhạc trẻ hot nhất', 'karaoke bolero hay nhất', 'karaoke song ca hay nhất'],
  pop: ['karaoke nhạc trẻ mới nhất {year}'],
  bolero: ['karaoke bolero trữ tình'],
  duet: ['karaoke song ca'],
  remix: ['karaoke remix'],
  english: ['english karaoke hits'],
  kids: ['karaoke thiếu nhi'],
};
const SINGING_FEED_QUERIES = {
  featured: ['nhạc trẻ hay nhất', 'nhạc bolero hay nhất', 'nhạc song ca hay nhất'],
  pop: ['nhạc trẻ mới nhất {year}'],
  bolero: ['nhạc bolero trữ tình'],
  duet: ['nhạc song ca'],
  remix: ['nhạc remix'],
  english: ['english songs hits'],
  kids: ['nhạc thiếu nhi'],
};
const KARAOKE_TITLE_PATTERN = /karaoke|beat/i;
const NON_SINGING_TITLE_PATTERN = /karaoke/i;
const feedCache = new Map();

function extractInitialData(html) {
  const marker = 'var ytInitialData = ';
  const start = html.indexOf(marker);
  if (start === -1) return null;
  const jsonStart = start + marker.length;
  const end = html.indexOf(';</script>', jsonStart);
  if (end === -1) return null;
  return JSON.parse(html.slice(jsonStart, end));
}

function collectVideoRenderers(node, results) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) collectVideoRenderers(child, results);
    return;
  }
  if (node.videoRenderer) {
    results.push(node.videoRenderer);
    return;
  }
  for (const key of Object.keys(node)) collectVideoRenderers(node[key], results);
}

function textOf(field) {
  if (!field) return '';
  if (field.simpleText) return field.simpleText;
  if (Array.isArray(field.runs)) return field.runs.map((run) => run.text).join('');
  return '';
}

function toVideo(renderer) {
  const thumbnails = renderer.thumbnail?.thumbnails || [];
  return {
    id: renderer.videoId,
    title: textOf(renderer.title),
    channel: textOf(renderer.ownerText || renderer.longBylineText),
    duration: textOf(renderer.lengthText),
    thumbnail: thumbnails.length ? thumbnails[thumbnails.length - 1].url : `https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`,
  };
}

async function searchWithApiKey(query, apiKey) {
  const params = new URLSearchParams({ part: 'snippet', type: 'video', maxResults: '25', q: query, key: apiKey });
  const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`);
  if (!response.ok) throw new Error(`YouTube API ${response.status}`);
  const data = await response.json();
  return data.items.map((item) => ({
    id: item.id.videoId,
    title: item.snippet.title,
    channel: item.snippet.channelTitle,
    duration: '',
    thumbnail: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url,
  }));
}

async function searchByScraping(query) {
  const params = new URLSearchParams({ search_query: query, sp: decodeURIComponent(VIDEO_FILTER), hl: 'vi', gl: 'VN' });
  const response = await fetch(`${SEARCH_URL}?${params}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
    },
  });
  if (!response.ok) throw new Error(`YouTube ${response.status}`);
  const data = extractInitialData(await response.text());
  if (!data) throw new Error('Không đọc được kết quả YouTube');
  const renderers = [];
  collectVideoRenderers(data.contents, renderers);
  const seen = new Set();
  return renderers
    .filter((renderer) => renderer.videoId && !seen.has(renderer.videoId) && seen.add(renderer.videoId))
    .map(toVideo);
}

async function searchYouTube(query) {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (apiKey) return searchWithApiKey(query, apiKey);
  return searchByScraping(query);
}

async function suggestQueries(query) {
  const params = new URLSearchParams({ client: 'firefox', ds: 'yt', hl: 'vi', gl: 'VN', ie: 'utf-8', oe: 'utf-8', q: query });
  const response = await fetch(`${SUGGEST_URL}?${params}`, { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`YouTube ${response.status}`);
  const [, suggestions] = await response.json();
  return suggestions.slice(0, MAX_SUGGESTIONS);
}

function interleaveUnique(lists) {
  const videos = new Map();
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let index = 0; index < longest; index += 1) {
    for (const list of lists) {
      const video = list[index];
      if (video && !videos.has(video.id)) videos.set(video.id, video);
    }
  }
  return [...videos.values()].slice(0, MAX_FEED_VIDEOS);
}

async function getFeed(category, karaoke) {
  const queries = karaoke ? KARAOKE_FEED_QUERIES : SINGING_FEED_QUERIES;
  const name = Object.hasOwn(queries, category) ? category : 'featured';
  const key = `${karaoke ? 'karaoke' : 'singing'}:${name}`;
  const isWanted = (video) => (karaoke ? KARAOKE_TITLE_PATTERN.test(video.title) : !NON_SINGING_TITLE_PATTERN.test(video.title));
  const cached = feedCache.get(key);
  if (cached && Date.now() - cached.at < FEED_CACHE_MS) return cached.videos;
  const year = new Date().getFullYear();
  const outcomes = await Promise.allSettled(queries[name].map((query) => searchYouTube(query.replace('{year}', year))));
  const lists = outcomes.filter((outcome) => outcome.status === 'fulfilled').map((outcome) => outcome.value);
  if (!lists.length) throw outcomes[0].reason;
  const videos = interleaveUnique(lists.map((list) => list.filter(isWanted)));
  if (videos.length) feedCache.set(key, { at: Date.now(), videos });
  return videos;
}

module.exports = { searchYouTube, suggestQueries, getFeed };
