import {
  defineAsyncComponent,
  inject,
  provide,
  ref,
  shallowRef,
  watch,
  type Component,
  type InjectionKey,
} from 'vue';
import { useEventListener } from '@vueuse/core';
import { requestJson } from '@/api/http';
import type { useAuthStore } from '@/stores/auth';

type Installation = { id: string; active: boolean; configurable?: boolean };
type Page = {
  id: string;
  title: string;
  component: Component;
  location?: (signal: AbortSignal) => Promise<string>;
};
const pages: Page[] = [
  {
    id: 'smb',
    title: 'SMB',
    component: defineAsyncComponent(() => import('./SmbSettings.vue')),
    async location(signal) {
      const { profile } = await requestJson('/api/plugins/smb/settings', {
        method: 'POST',
        body: JSON.stringify({ action: 'load' }),
        signal,
        suppressErrorHandler: true,
      });
      return profile ? profile.share + ' · ' + profile.host : '';
    },
  },
];

export function settingsPage(plugin?: Installation) {
  return plugin?.active && plugin.configurable
    ? pages.find((page) => page.id === plugin.id)
    : undefined;
}

const key: InjectionKey<ReturnType<typeof providePluginPages>> = Symbol('plugin-pages');
export const usePluginPages = () => inject(key, null)!;

export function providePluginPages(auth: ReturnType<typeof useAuthStore>) {
  const active = shallowRef<Page[]>([]);
  const labels = ref<Record<string, string>>({});
  const loading = ref(false);
  const owner = () =>
    auth.authEnabled && auth.currentUser?.roles?.includes('admin') ? auth.currentUser.id : null;
  const revision = ref(0);
  useEventListener(window, 'plugins-changed', () => revision.value++);
  watch(
    [owner, revision],
    async ([id], _, cleanup) => {
      active.value = [];
      labels.value = {};
      loading.value = !!id;
      if (!id) return;
      const controller = new AbortController();
      cleanup(() => controller.abort());
      const { signal } = controller;
      try {
        const market = await requestJson('/api/plugins/market', {
          signal,
          suppressErrorHandler: true,
        });
        if (signal.aborted) return;
        active.value = market.installed.map(settingsPage).filter(Boolean);
        for (const page of active.value) {
          if (!page.location) continue;
          const label = await page.location(signal);
          if (!signal.aborted && !(page.id in labels.value)) labels.value[page.id] = label;
        }
      } catch {
        // A missing profile must not block the settings page or local drives.
      } finally {
        if (!signal.aborted) loading.value = false;
      }
    },
    { immediate: true, flush: 'sync' }
  );
  const state = { active, labels, loading };
  provide(key, state);
  return state;
}
