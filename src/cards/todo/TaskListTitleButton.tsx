import { Type } from 'lucide-react';
import SidebarActionControl from '../../frontend/components/SidebarActionControl';

export default function TaskListTitleButton({ visible = false, onClick, disabled }: {
  visible?: boolean;
  onClick?: () => unknown;
  disabled?: boolean;
}) {
  return <SidebarActionControl label="Title" title="Title" Icon={Type} active={visible}
    disabled={disabled || !onClick} onToggle={onClick} preserveFocus />;
}
