import { useEffect, useRef } from 'react';

export const AutoResizingTextarea = ({ value, onChange, onBlur }) => {
  const ref = useRef(null);

  const resize = () => {
    if (!ref.current) return;
    ref.current.style.height = 'auto';
    ref.current.style.height = `${ref.current.scrollHeight}px`;
  };

  useEffect(() => {
    resize();
  }, [value]);

  return (
    <textarea
      ref={ref}
      autoFocus
      className="w-full resize-none outline-none text-[#d6d6d6] text-sm overflow-hidden bg-transparent block p-4 select-text placeholder:text-[#777]"
      style={{ minHeight: '100%' }}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      onPointerDown={(event) => event.stopPropagation()}
      placeholder="Start typing..."
    />
  );
};
