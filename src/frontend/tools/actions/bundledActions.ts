import { type ComponentProps, type ComponentType } from 'react';
import { onDemandDialog } from '../../components/onDemandDialog';
import { FileUp, GitBranch, ImagePlus, Pencil } from 'lucide-react';
import type { BoardImage } from '../../components/ImagePicker';
import type GitHubPicker from '../../components/GitHubPicker';
import type { BundledActionId } from '../../../shared/domain/toolbar';

export interface ToolbarActionContext {
  boardScope: string;
  github: Omit<ComponentProps<typeof GitHubPicker>, 'left' | 'top' | 'onClose' | 'onOpenIntegrations' | 'boardScope'>;
  openIntegrations: () => void;
  startDrawing: () => void;
  selectFiles: () => void;
  boardImages: BoardImage[];
  addImages: (files: File[]) => void;
}

export interface ToolbarActionDialogProps {
  context: ToolbarActionContext;
  left: number;
  top: number;
  onClose: () => void;
}

interface BundledToolbarAction {
  label: string;
  icon: ComponentType;
  iconShape?: 'medium' | 'document';
  available: boolean;
  invoke: (options: { context: ToolbarActionContext; toggleDialog: () => void }) => void;
  dialog?: {
    component: ComponentType<ToolbarActionDialogProps>;
    height: number;
    triggerAttributes?: Record<`data-${string}`, string>;
  };
}

export const bundledToolbarActions: Readonly<Record<BundledActionId, BundledToolbarAction>> = {
  image: {
    label: 'Add image',
    icon: ImagePlus,
    available: true,
    invoke: ({ toggleDialog }) => toggleDialog(),
    dialog: {
      component: onDemandDialog(() => import('./ImageToolbarDialog'), 'Image picker', props => props.onClose()),
      height: 464,
      triggerAttributes: { 'data-image-picker-trigger': '' }
    }
  },
  upload: {
    label: 'Upload',
    icon: FileUp,
    available: true,
    invoke: ({ context }) => context.selectFiles()
  },
  draw: {
    label: 'Draw',
    icon: Pencil,
    iconShape: 'medium',
    available: true,
    invoke: ({ context }) => context.startDrawing()
  },
  github: {
    label: 'GitHub',
    icon: GitBranch,
    available: true,
    invoke: ({ toggleDialog }) => toggleDialog(),
    dialog: {
      component: onDemandDialog(() => import('./GitHubToolbarDialog'), 'GitHub picker', props => props.onClose()),
      height: 510,
      triggerAttributes: { 'data-github-picker-trigger': '' }
    }
  }
};

export function getBundledToolbarAction(id: string): BundledToolbarAction | undefined {
  return Object.hasOwn(bundledToolbarActions, id) ? bundledToolbarActions[id as BundledActionId] : undefined;
}
