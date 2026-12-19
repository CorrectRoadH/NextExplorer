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
