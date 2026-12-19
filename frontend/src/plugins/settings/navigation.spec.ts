import { it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import { requestJson } from '@/api/http';
import { providePluginPages } from './index';
import PluginPage from './PluginPage.vue';
import VolMenu from '@/components/VolMenu.vue';

vi.mock('@/api/http', () => ({ requestJson: vi.fn() }));
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { pluginId: 'smb' } }) }));
vi.mock('@/composables/navigation', () => ({ useNavigation: () => ({}) }));
vi.mock('@/stores/features', () => ({ useFeaturesStore: () => ({ ensureLoaded: vi.fn() }) }));
vi.mock('@/stores/volumeUsage', () => ({
  useVolumeUsageStore: () => ({ volumes: [], loadVolumes: vi.fn() }),
}));

it('keeps Locations and the active page scoped to the current admin and installation', async () => {
  const auth = reactive({ authEnabled: true, currentUser: { id: 'one', roles: ['admin'] } });
  const plugin = { id: 'smb', active: true, configurable: true };
  const profile = { host: 'nas', share: 'Books', user: 'test', port: 445, domain: '' };
  const api = vi.mocked(requestJson).mockImplementation(async (url, options) => {
    if (url === '/api/plugins/market') return { installed: [plugin] };
    if (JSON.parse(String(options.body)).action === 'list') return { entries: [] };
    return auth.currentUser.id === 'one' ? { profile } : {};
  });
  const wrapper = mount(
    {
      components: { VolMenu, PluginPage },
      setup() {
        providePluginPages(auth as Parameters<typeof providePluginPages>[0]);
      },
      template: '<VolMenu/><PluginPage/>',
    },
    {
      global: {
        plugins: [
          createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false }),
        ],
        stubs: { RouterLink: { template: '<a><slot/></a>' } },
      },
    }
  );
  try {
    const sidebar = () => wrapper.getComponent(VolMenu).text();
    await vi.waitFor(() => expect(wrapper.find('form').exists()).toBe(true));
    await flushPromises();
    expect(sidebar()).toContain('Books · nas');
    await wrapper.get('input[placeholder=Books]').setValue('Music');
    await wrapper.get('[type=password]').setValue('temporary');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(sidebar()).toContain('Music · nas');
    expect(wrapper.text()).toContain('Read-only browsing');
    auth.currentUser.id = 'two';
    await flushPromises();
    expect(sidebar()).not.toContain('nas');
    expect((wrapper.get('[type=password]').element as HTMLInputElement).value).toBe('');
    plugin.active = false;
    window.dispatchEvent(new Event('plugins-changed'));
    await flushPromises();
    expect(sidebar()).not.toContain('SMB');
    expect(wrapper.find('form').exists()).toBe(false);
    api.mockClear();
    auth.currentUser.roles = [];
    window.dispatchEvent(new Event('plugins-changed'));
    await flushPromises();
    expect(api).not.toHaveBeenCalled();
  } finally {
    wrapper.unmount();
  }
});
