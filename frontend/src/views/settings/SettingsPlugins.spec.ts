import { describe, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import en from '@/i18n/locales/en.json';
import { requestJson } from '@/api/http';
import SettingsPlugins from './SettingsPlugins.vue';

vi.mock('@/api/http', () => ({ requestJson: vi.fn() }));
vi.mock('@/plugins/preview/bundled', () => ({ bundledPreviews: [{ id: 'epub', label: 'EPUB' }] }));
const request = vi.mocked(requestJson);
const url = 'https://git.example.org/team/plugins';
const github = 'https://github.com/team/plugins';
const commit = 'a'.repeat(40);
const sha256 = 'b'.repeat(64);
const catalog = {
  enabled: true,
  installed: [],
  sources: [
    { url: github, commit, plugins: [{ id: 'vera', label: 'VeraCrypt', sha256 }] },
    { url, commit, plugins: [{ id: 'reader', label: 'Reader', sha256 }] },
  ],
};
const denied = Object.assign(new Error('Check access'), { code: 'PLUGIN_SOURCE_ACCESS' });
async function setup() {
  request.mockReset().mockResolvedValue(catalog);
  const wrapper = mount(SettingsPlugins, {
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: {
        ModalDialog: { template: '<div><slot name="title"/><slot/></div>' },
        SmbSettings: true,
      },
    },
  });
  await flushPromises();
  const click = async (label: string) => {
    const button = wrapper.findAll('button').find((b) => b.text() === label);
    expect(button).toBeDefined();
    await button.trigger('click');
    await flushPromises();
  };
  const submit = async () => {
    await wrapper.get('form').trigger('submit');
    await flushPromises();
  };
  const body = () => JSON.parse(String(request.mock.lastCall[1].body));
  return { wrapper, click, submit, body };
}
describe('Plugin source access', () => {
  it('filters by source and installs the reviewed revision anonymously without a password field', async () => {
    const { wrapper, click, submit, body } = await setup();
    await wrapper.get('select').setValue(github);
    expect(wrapper.text()).not.toContain('Reader');
    expect(wrapper.text()).not.toContain('EPUB');
    await click('Install');
    expect(wrapper.find('[type=password]').exists()).toBe(false);
    expect(wrapper.get('details').element.open).toBe(false);
    expect(wrapper.get('details').text()).toContain(sha256);
    expect(wrapper.get('form').text()).toContain(en.market.trust);
    await submit();
    expect(body()).toEqual({
      action: 'install',
      id: 'vera',
      url: github,
      commit,
      sha256,
      trusted: true,
    });
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('offers one-time access only after an anonymous add fails and binds it to the same URL', async () => {
    const { wrapper, click, submit, body } = await setup();
    await click('Add source');
    await wrapper.get('[type=url]').setValue(url);
    request.mockRejectedValueOnce(denied);
    await submit();
    expect(body()).not.toHaveProperty('token');
    expect(wrapper.find('[type=password]').exists()).toBe(false);
    await click('Source access');
    expect(wrapper.find('[type=url]').exists()).toBe(false);
    await wrapper.get('[type=password]').setValue('one-time');
    await submit();
    expect(body()).toMatchObject({ url, token: 'one-time', action: 'add' });
    expect(wrapper.get('select').element.value).toBe(url);
    await click('Sources');
    await click('Refresh');
    expect(body()).toEqual({ action: 'refresh', url: github, trusted: false });
    expect(wrapper.find('form').exists()).toBe(false);
  });
  it('keeps the pinned install on retry and discards credentials on cancel', async () => {
    const { wrapper, click, submit, body } = await setup();
    await wrapper.get('select').setValue(url);
    await click('Install');
    request.mockRejectedValueOnce(denied);
    await submit();
    await click('Source access');
    await wrapper.get('[type=password]').setValue('temporary');
    request.mockRejectedValueOnce(denied);
    await submit();
    expect(body()).toEqual({
      action: 'install',
      id: 'reader',
      url,
      commit,
      sha256,
      trusted: true,
      token: 'temporary',
    });
    expect(wrapper.get<HTMLInputElement>('[type=password]').element.value).toBe('');
    await wrapper.get('[type=password]').setValue('discard');
    await click('Cancel');
    await click('Refresh');
    expect(body()).not.toHaveProperty('token');
  });
  it('does not request credentials for repository outages', async () => {
    const { wrapper, click } = await setup();
    await click('Sources');
    request.mockRejectedValueOnce(new Error('Offline'));
    await click('Refresh');
    expect(wrapper.get('[role=alert]').text()).toContain('Offline');
    expect(wrapper.text()).not.toContain('Source access');
  });
});

it('checks every source without installing code and distinguishes partial failures', async () => {
  const { wrapper, click } = await setup();
  const refreshed = {
    ...catalog,
    installed: [
      {
        ...catalog.sources[0].plugins[0],
        url: github,
        commit: '1234567890',
        sha256: 'old',
        active: true,
      },
    ],
  };
  request.mockResolvedValueOnce(refreshed).mockRejectedValueOnce(denied);
  await click('Check for updates');
  expect(request.mock.calls.slice(1).map((call) => JSON.parse(String(call[1]?.body)))).toEqual(
    [github, url].map((url) => ({ action: 'refresh', url, trusted: false }))
  );
  expect(wrapper.text()).toContain('Updates available (1)');
  expect(wrapper.get('[role=alert]').text()).toContain('git.example.org');
  expect(wrapper.find('[type=password]').exists()).toBe(false);
  await click('Update');
  expect(wrapper.get('details').text()).toContain(sha256);
  expect(request).toHaveBeenCalledTimes(3);
});
