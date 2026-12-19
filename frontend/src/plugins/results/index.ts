import type { Component } from 'vue';
import type { Snapshot, BrowseRequest } from '@/components/SnapshotBrowser.vue';

export interface Result {
  snapshots?: Snapshot[];
  text?: string;
  password?: boolean;
  choices?: { value: string; label: string }[];
}
export interface ResultPlugin {
  id: string;
  component: Component;
  props(
    result: Result,
    navigate: (request: BrowseRequest) => Promise<unknown>
  ): Record<string, unknown> | undefined;
}

const modules = import.meta.glob<ResultPlugin>('./*.plugin.ts', { eager: true, import: 'default' });
export function resultView(result: Result | null, navigate: Parameters<ResultPlugin['props']>[1]) {
  if (!result) return;
  for (const plugin of Object.values(modules)) {
    const props = plugin.props(result, navigate);
    if (props) return { component: plugin.component, props };
  }
}
