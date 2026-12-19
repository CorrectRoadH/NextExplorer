import { it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { requestJson } from '@/api/http';
import PluginDialog from './PluginDialog.vue';

vi.mock('@/api/http', () => ({ requestJson: vi.fn() }));

it('keeps keyboard focus inside the plugin dialog and clears the password after submission', async () => {
  vi.mocked(requestJson)
    .mockResolvedValueOnce({ text: 'Password', password: true })
    .mockResolvedValueOnce({ text: 'Done' });
  const i18n = createI18n({
    legacy: false,
    locale: 'en',
    messages: { en: { common: { close: 'Close', done: 'Done', loadingEllipsis: 'Loading…' } } },
  });
  const wrapper = mount(PluginDialog, { attachTo: document.body, global: { plugins: [i18n] } });
  try {
    await wrapper.vm.open('example', 'Example', ['Books/test']);
    await flushPromises();
    const field = document.querySelector<HTMLInputElement>(
      '[role="dialog"] input[type="password"]'
    );
    expect(field).toBe(document.activeElement);
    field.value = 'sample';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flushPromises();
    expect(document.querySelector('[role="dialog"] input')).toBeNull();
    expect(document.activeElement.textContent).toContain('Close');
    document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
    await flushPromises();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await wrapper.vm.open('example', 'Example', ['Books/test']);
    expect(JSON.parse(vi.mocked(requestJson).mock.calls[2][1].body as string).input).toBe('');
  } finally {
    wrapper.unmount();
  }
});

it('drops the browser on idle, aborts pending navigation and reopens without credentials', async () => {
  const api = vi.mocked(requestJson);
  api.mockReset();
  const snapshot = {
    id: 'a'.repeat(64),
    time: '2026-10-10T12:00:00Z',
    hostname: 'host',
    paths: ['/data'],
  };
  api
    .mockResolvedValueOnce({ text: 'Password', password: true })
    .mockResolvedValueOnce({ snapshots: [snapshot] })
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce({ text: 'Password', password: true });
  const i18n = createI18n({
    legacy: false,
    locale: 'en',
    messages: { en: { common: { close: 'Close', done: 'Done', loadingEllipsis: 'Loading…' } } },
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const wrapper = mount(PluginDialog, { attachTo: document.body, global: { plugins: [i18n] } });
  try {
    await wrapper.vm.open('example', 'Example', ['Books/test']);
    await flushPromises();
    const field = document.querySelector<HTMLInputElement>('input[type=password]');
    field.value = 'sample';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flushPromises();
    expect(field.value).toBe('');
    document.querySelector<HTMLButtonElement>('[role="dialog"] .row').click();
    await flushPromises();
    const options = api.mock.calls[2][1];
    expect(JSON.parse(options.body as string).browse).toEqual({
      operation: 'list',
      snapshot: snapshot.id,
      path: '/',
    });
    expect(options.signal.aborted).toBe(false);
    vi.advanceTimersByTime(300000);
    await flushPromises();
    expect(options.signal.aborted).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await wrapper.vm.open('example', 'Example', ['Books/test']);
    expect(JSON.parse(api.mock.calls[3][1].body as string).input).toBe('');
  } finally {
    wrapper.unmount();
    vi.useRealTimers();
  }
});

it('opens an HTTPS authorization link in a separate tab and submits the only choice explicitly', async () => {
  const api = vi.mocked(requestJson).mockReset();
  const url = 'https://reader.example/connect-cli?code=TEST-ONLY';
  const choices = [{ value: 'groups', label: 'Continue' }];
  api
    .mockResolvedValueOnce({ text: 'Authorize\n\n' + url, choices })
    .mockResolvedValueOnce({ text: 'javascript:alert(1)', choices });
  const i18n = createI18n({
    legacy: false,
    locale: 'en',
    messages: { en: { common: { close: 'Close', loadingEllipsis: 'Loading…' } } },
  });
  const wrapper = mount(PluginDialog, { attachTo: document.body, global: { plugins: [i18n] } });
  try {
    await wrapper.vm.open('example', 'Example', ['Books/book']);
    await flushPromises();
    const dialog = document.querySelector('[role=dialog]');
    const link = dialog.querySelector('a');
    expect(link.href).toBe(url);
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('noreferrer');
    expect(dialog.querySelector('select')).toBeNull();
    const button = dialog.querySelector<HTMLButtonElement>('button[type=submit]');
    expect(button.textContent).toBe('Continue');
    expect(api).toHaveBeenCalledTimes(1);
    button.click();
    await flushPromises();
    expect(JSON.parse(api.mock.calls[1][1].body as string).input).toBe('groups');
    expect(dialog.querySelector('a')).toBeNull();
  } finally {
    wrapper.unmount();
  }
});

it('hands an accepted job to the monitor without cancelling it when the dialog closes', async () => {
  const { connectJobs, showJobs, jobs } = await import('@/api/fileJobs');
  const api = vi.mocked(requestJson).mockReset();
  const job = { id: 'task', type: 'plugin', state: 'queued', progress: {} };
  api.mockResolvedValueOnce([]).mockResolvedValueOnce({ job });
  connectJobs('admin', () => {});
  const i18n = createI18n({
    legacy: false,
    locale: 'en',
    messages: { en: { common: { close: 'Close', loadingEllipsis: 'Loading…' } } },
  });
  const wrapper = mount(PluginDialog, { attachTo: document.body, global: { plugins: [i18n] } });
  try {
    await wrapper.vm.open('example', 'Example', ['Books/test']);
    await flushPromises();
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(showJobs.value).toBe(true);
    expect(jobs.value).toEqual([job]);
    expect(api.mock.calls.some(([path]) => path.endsWith('/cancel'))).toBe(false);
  } finally {
    wrapper.unmount();
    connectJobs('', () => {});
  }
});
