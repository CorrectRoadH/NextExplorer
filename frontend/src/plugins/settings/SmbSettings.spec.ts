import { it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { requestJson } from '@/api/http';
import SmbSettings from './SmbSettings.vue';
vi.mock('@/api/http', () => ({ requestJson: vi.fn() }));
it('saves without the password, browses a folder, clears credentials on disconnect', async () => {
  const profile = { host: 'nas.example.com', port: 1445, user: 'test', domain: '', share: 'Books' };
  const api = vi
    .mocked(requestJson)
    .mockResolvedValueOnce({ profile })
    .mockResolvedValueOnce({ saved: true })
    .mockResolvedValueOnce({ entries: [{ name: '中文', directory: true, size: -1 }] })
    .mockResolvedValueOnce({ entries: [] });
  const i18n = createI18n({
    legacy: false,
    locale: 'en',
    messages: { en: { common: { close: 'Close' } } },
  });
  const wrapper = mount(SmbSettings, { global: { plugins: [i18n], stubs: { teleport: true } } });
  try {
    await flushPromises();
    const click = async (text: string) => {
      await wrapper
        .findAll('button')
        .find((b) => b.text() === text)!
        .trigger('click');
      await flushPromises();
    };
    await wrapper.get('input[type=password]').setValue('sample');
    await click('Save profile');
    const body = (i: number) => JSON.parse(String(api.mock.calls[i][1]?.body));
    expect(body(1)).toEqual({ action: 'save', profile });
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(body(2)).toEqual({ action: 'list', profile, password: 'sample', path: [] });
    await click('中文');
    expect(body(3).path).toEqual(['中文']);
    await click('Disconnect');
    expect((wrapper.get('input[type=password]').element as HTMLInputElement).value).toBe('');
  } finally {
    wrapper.unmount();
  }
});
