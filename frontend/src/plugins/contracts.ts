import type { Component } from 'vue';

export interface PluginAction {
  id: string;
  label: string;
  icon?: Component;
  disabled?: boolean;
  variant?: 'primary' | 'secondary';
  run(): void | Promise<void>;
}

export interface FileItem {
  name: string;
  kind?: string;
  path: string;
  versionId?: string | number;
}

type Snapshot = Readonly<FileItem>;
export type MenuContext = Readonly<
  {
    directory: string;
    isShare: boolean;
    t: (key: string) => string;
  } & (
    | { kind: 'background'; target: null; items: readonly [] }
    | { kind: 'directory' | 'file'; target: Snapshot; items: readonly Snapshot[] }
  )
>;

export interface MenuPlugin {
  id: string;
  actions(context: MenuContext): readonly PluginAction[];
}

export interface PreviewContext {
  item: FileItem;
  extension: string;
  filePath: string;
  previewUrl: string;
  previewState: {
    hasNativeClose?: boolean;
    documentPath?: string;
    forceSaveSessionId?: string | null;
    requestForceSave?(options: { reason: string }): Promise<unknown> | void;
  };
  api: {
    getPreviewUrl(item?: FileItem): string;
    getMediaTracks(item?: FileItem): Promise<unknown>;
    getSubtitleUrl(item: FileItem, track: { file?: string; stream?: number }): string;
    fetchContent(): Promise<unknown>;
    getSiblings(item?: FileItem): FileItem[];
    openEditor(): void;
    download(item?: FileItem): Promise<void>;
    close(): void | Promise<void>;
  };
}

export interface PreviewPlugin {
  id: string;
  label: string;
  priority?: number;
  standalone?: boolean;
  minimalHeader?: boolean;
  supportsVersions?: boolean;
  match(context: PreviewContext): boolean;
  component(): Component | Promise<Component | { default: Component }>;
  actions?(context: PreviewContext): PluginAction[];
  onOpen?(context: PreviewContext): void;
  onBeforeClose?(context: PreviewContext, options?: { unloading?: boolean }): void | Promise<void>;
  onClose?(context: PreviewContext): void;
}
