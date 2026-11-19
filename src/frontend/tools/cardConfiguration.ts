import type { ReactNode } from 'react';

export type CardSidebarSlots = {
  presentation: any;
  mode: string;
  color: ReactNode;
  shared: ReactNode;
  formatting: ReactNode;
  reaction: ReactNode;
  extra: ReactNode;
  disabled: boolean;
  pending: boolean;
  canWrite: boolean;
  onBack: () => void;
  onMore: (event: any) => void;
};

export type CardSidebarDefinition = {
  selected: (slots: CardSidebarSlots) => ReactNode;
  editing: (slots: CardSidebarSlots) => ReactNode;
};

export type CardMenuDefinition = {
  syncedCopy?: boolean;
  copyLinkAddress?: boolean;
  rename?: boolean;
  conversionLabel?: string;
  boardReference?: boolean;
  template?: boolean;
};
