import '@tiptap/core';

type NoteTextStyle = 'normal' | 'small' | 'heading1' | 'heading2' | 'codeBlock' | 'callout' | 'blockquote';
type NoteMentionAttrs = { userId: string; label: string };
type NoteMentionRange = { from: number; to: number };

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    noteParagraphStyle: {
      toggleSmallText: () => ReturnType;
      setNoteTextStyle: (style: NoteTextStyle) => ReturnType;
    };
    noteCallout: {
      toggleCallout: () => ReturnType;
    };
    noteMention: {
      insertMention: (attrs: NoteMentionAttrs, range: NoteMentionRange) => ReturnType;
    };
  }
}
