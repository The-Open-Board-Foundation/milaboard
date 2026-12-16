// Some tabs report zero layout before their first visible frame. Allow a short,
// bounded startup window without depending on animation frames or polling a live view.
const RETRY_DELAYS = [50, 150, 300, 500, 1000, 2000, 4000, 8000, 16000];

/** Measure on demand and retry only until the first usable measurement. */
export function retryInitialLayout(measure: () => boolean) {
  let active = true;
  let ready = false;
  let next = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const update = () => {
    if (!active) return;
    if (measure()) {
      ready = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    } else if (!ready && timer === undefined && next < RETRY_DELAYS.length) {
      timer = setTimeout(() => {
        timer = undefined;
        update();
      }, RETRY_DELAYS[next++]);
    }
  };
  return {
    update,
    stop() {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
    }
  };
}
