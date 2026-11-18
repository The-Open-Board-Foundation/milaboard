/** Handle keyboard actions shared by the inline date input and its calendar. */
export const handleTableDateEditorKey = (event: any, {
  inside,
  target,
  onFinish,
  onCancel,
  onNavigate,
  onFocusAfterFinish
}: any) => {
  if (inside) event.stopPropagation();
  const nativeEvent = event.nativeEvent || event;
  if (!inside || event.defaultPrevented || nativeEvent.isComposing || nativeEvent.keyCode === 229) return false;

  if (event.key === 'Escape') {
    event.preventDefault();
    onCancel();
    return true;
  }
  if (event.key === 'Tab') {
    event.preventDefault();
    const direction = event.shiftKey ? -1 : 1;
    void Promise.resolve(onFinish()).then(saved => {
      if (saved) onNavigate?.(direction, target);
    });
    return true;
  }
  if (event.key === 'Enter') {
    if (event.target instanceof HTMLSelectElement) return false;
    event.preventDefault();
    void Promise.resolve(onFinish()).then(saved => {
      if (saved) onFocusAfterFinish?.(target);
    });
    return true;
  }
  return false;
};
