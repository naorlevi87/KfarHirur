export const clipUrl = '/stories/kitchen-compact.mp4';

// Keep the first play in the tap handler so mobile browsers can play with sound.
// On explicit retry, fetch the whole file for hosts that don't serve media ranges.
export function createClipPlayer(video, report) {
  let timer, request, objectUrl;
  const events = new AbortController();

  function show(state) {
    clearTimeout(timer);
    report(state);
    if (state === 'loading') timer = setTimeout(() => report('slow'), 8000);
  }

  function reset() {
    clearTimeout(timer);
    request?.abort();
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  function play(url, signal) {
    video.src = url;
    video.play().catch(error => {
      if (signal.aborted) return;
      show(error.name === 'NotAllowedError' ? 'ready' : 'error');
    });
    video.focus({ preventScroll: true });
  }

  video.addEventListener('playing', () => show('playing'), { signal: events.signal });
  video.addEventListener('error', () => {
    if (video.error) show('error');
  }, { signal: events.signal });

  return {
    start() {
      request = new AbortController();
      show('loading');
      play(clipUrl, request.signal);
    },
    async retry() {
      reset();
      request = new AbortController();
      const { signal } = request;
      show('loading');
      try {
        const response = await fetch(clipUrl, { signal, cache: 'reload' });
        if (!response.ok) throw new Error('Media unavailable');
        const file = await response.blob();
        if (signal.aborted) return;
        if (!file.size || file.type.startsWith('text/')) throw new Error('Expected video');
        objectUrl = URL.createObjectURL(file);
        play(objectUrl, signal);
      } catch {
        if (!signal.aborted) show('error');
      }
    },
    dispose() {
      events.abort();
      reset();
    },
  };
}
