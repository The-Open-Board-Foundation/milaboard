import { TextMarkPalette as DesignTextMarkPalette } from '@the-open-board-foundation/milaboard-design/react';

export default function TextMarkPalette({ textColor, highlight, onTextColor, onHighlight, variant = 'note' }: any) {
  return (
    <div data-note-toolbar onPointerDown={(event) => event.preventDefault()}>
      <DesignTextMarkPalette
        textColor={textColor}
        highlight={highlight}
        onTextColor={onTextColor}
        onHighlight={onHighlight}
        variant={variant}
      />
    </div>
  );
}
