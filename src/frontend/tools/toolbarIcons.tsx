import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number; strokeWidth?: number };

function Icon({ size = 24, children, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{children}</svg>;
}

export function NoteToolbarIcon(props: IconProps) {
  return <Icon {...props}><path d="M2 5h20M2 12h20M2 19h20" /></Icon>;
}

export function TodoToolbarIcon(props: IconProps) {
  return <Icon {...props}><path d="m2 6 2 2 3-4M10 6h12M2 16l2 2 3-4M10 16h12" /></Icon>;
}

export function BoardToolbarIcon(props: IconProps) {
  return <Icon {...props} stroke="none" fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="8" rx="1.5" opacity="0.55" /><rect x="3" y="13" width="8" height="8" rx="1.5" opacity="0.55" /><rect x="13" y="13" width="8" height="8" rx="1.5" /></Icon>;
}

export function ColumnToolbarIcon(props: IconProps) {
  return <Icon {...props} stroke="none"><path d="M5 3.5h14v1.5H5z" fill="currentColor" /><rect x="3" y="7" width="18" height="6" rx="0.7" fill="currentColor" opacity="0.35" /><rect x="3" y="15" width="18" height="6" rx="0.7" fill="currentColor" opacity="0.35" /></Icon>;
}

export function CommentToolbarIcon(props: IconProps) {
  return <Icon {...props} stroke="none"><path d="M3 3h18v14H13l-3.5 3v-3H3z" fill="var(--mila-white)" /><path d="M6 7h12M6 10h12M6 13h9" fill="none" stroke="var(--mila-tool-comment)" strokeWidth="1.2" /></Icon>;
}
