(() => {
  if (window.__karaokeAdSkipper) return;
  window.__karaokeAdSkipper = true;

  const style = document.createElement('style');
  style.textContent = [
    '.ytp-ad-overlay-container',
    '.ytp-ad-text-overlay',
    '.ytp-ad-image-overlay',
    '.ytp-ad-overlay-slot',
    '.ytp-ad-player-overlay-layout__ad-info-container',
    '.ytp-paid-content-overlay',
    '.ytp-suggested-action',
    '.ytp-featured-product',
  ].join(',') + '{display:none!important}';
  (document.head || document.documentElement).appendChild(style);

  let mutedByAdSkipper = false;

  const handleAds = () => {
    const player = document.querySelector('.html5-video-player');
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    const skipButton = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-container button');
    if (skipButton) skipButton.click();
    if (!video) return;
    const adShowing = Boolean(player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')));
    if (adShowing) {
      if (!video.muted) {
        video.muted = true;
        mutedByAdSkipper = true;
      }
      video.playbackRate = 16;
      if (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.2) {
        video.currentTime = video.duration - 0.1;
      }
      return;
    }
    if (mutedByAdSkipper) {
      video.muted = false;
      mutedByAdSkipper = false;
    }
    if (video.playbackRate > 2) video.playbackRate = 1;
  };

  new MutationObserver(handleAds).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class'],
  });
  setInterval(handleAds, 250);
})();
