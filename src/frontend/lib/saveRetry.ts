export const retryableSave = (status: number) =>
  status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;

export const retryDelay = (attempt: number) => Math.min(30000, 1000 * 2 ** attempt);

export function onSaveResume(resume: () => void) {
  const onVisible = () => { if (!document.hidden) resume(); };
  window.addEventListener('online', resume);
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    window.removeEventListener('online', resume);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
