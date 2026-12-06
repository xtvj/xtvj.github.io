// Keep playback tied to the media currently in view, including image slides.
export function initInstagramPlayback(root, { isBlocked = () => false } = {}) {
  if (!root) return { refresh() {} };
  const slides = new Set();
  const visibleSlides = new Set();
  const videos = new Set();
  let activeVideo = null;
  let manualVideo = null;
  let playRequest = 0;
  const automaticPlays = new WeakMap();

  const canPlay = (video) => {
    if (!root.contains(video) || video.closest('.media-slide')?.hidden || video.dataset.failed || video.error) return false;
    const rect = video.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
  };
  const rememberManualControl = (event) => {
    const video = event.target.closest?.('video');
    if (video && videos.has(video) && canPlay(video) && !document.hidden && !suspended && !isBlocked()) {
      manualVideo = video;
      automaticPlays.delete(video);
    }
  };
  let frame = 0;
  let suspended = false;

  const update = () => {
    frame = 0;
    let selectedSlide = null;
    let nearest = Infinity;
    if (!suspended && !document.hidden && !isBlocked()) {
      // Keep playback stable when equally positioned grid cards re-enter view.
      for (const slide of slides) {
        if (observer && !visibleSlides.has(slide)) continue;
        if (!slide.isConnected || slide.hidden) continue;
        const rect = slide.getBoundingClientRect();
        const height = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
        const width = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
        if (width <= 0 || height <= 0 || height / Math.min(rect.height, window.innerHeight) < 0.35) continue;
        const distance = Math.abs((rect.top + rect.bottom) / 2 - window.innerHeight / 2);
        if (distance < nearest - 1) {
          nearest = distance;
          selectedSlide = slide;
        }
      }
    }
    const selectedVideo = selectedSlide?.querySelector('video');
    const allowed = !suspended && !document.hidden && !isBlocked();
    if (manualVideo && (!allowed || !canPlay(manualVideo))) manualVideo = null;
    const next = manualVideo || (selectedVideo && canPlay(selectedVideo) ? selectedVideo : null);
    const changed = activeVideo !== next;
    activeVideo = next;
    for (const video of videos) if (video !== next && !video.paused) video.pause();
    if (!next || !changed) return;
    // Muted inline playback works without a prior click. Controls can enable sound.
    const attempt = ++playRequest;
    automaticPlays.set(next, attempt);
    Promise.resolve(next.play()).then(() => {
      // A later manual choice or visibility change supersedes pending autoplay.
      if (activeVideo !== next || document.hidden || suspended || isBlocked() || !canPlay(next)) next.pause();
    }).catch(() => {
      // Autoplay denial must not disable the native manual controls.
    }).finally(() => {
      if (automaticPlays.get(next) === attempt) automaticPlays.delete(next);
    });
  };
  const requestUpdate = () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  };
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) visibleSlides.add(entry.target);
      else visibleSlides.delete(entry.target);
    }
    requestUpdate();
  }, { threshold: [0, 0.15, 0.35, 0.5, 0.75, 1] }) : null;

  const refresh = () => {
    for (const slide of slides) {
      if (root.contains(slide)) continue;
      observer?.unobserve(slide);
      slides.delete(slide);
      visibleSlides.delete(slide);
    }
    for (const video of videos) {
      if (root.contains(video)) continue;
      video.pause();
      videos.delete(video);
    }
    for (const slide of root.querySelectorAll('.media-slide')) {
      if (!slides.has(slide)) {
        slides.add(slide);
        observer?.observe(slide);
      }
      const video = slide.querySelector('video');
      if (video && !videos.has(video)) {
        video.defaultMuted = true;
        video.muted = true;
        video.playsInline = true;
        videos.add(video);
      }
    }
    requestUpdate();
  };
  root.addEventListener('pointerdown', rememberManualControl, true);
  root.addEventListener('keydown', rememberManualControl, true);
  root.addEventListener('play', (event) => {
    const video = event.target;
    if (!videos.has(video)) return;
    if (document.hidden || suspended || isBlocked() || !canPlay(video) || (automaticPlays.has(video) && activeVideo !== video && manualVideo !== video)) {
      video.pause();
      return;
    }
    // Respect manual playback even if another card is nearer the screen center.
    if (!automaticPlays.has(video)) manualVideo = video;
    activeVideo = video;
    // Keep at most one video playing.
    for (const other of videos) if (other !== video && !other.paused) other.pause();
  }, true);
  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', requestUpdate);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      activeVideo = null;
      manualVideo = null;
      for (const video of videos) video.pause();
    } else requestUpdate();
  });
  window.addEventListener('pagehide', () => {
    suspended = true;
    activeVideo = null;
    manualVideo = null;
    for (const video of videos) video.pause();
  });
  window.addEventListener('pageshow', () => {
    suspended = false;
    requestUpdate();
  });
  refresh();
  return { refresh };
}