import { it, expect, vi, afterEach } from 'vitest';
import { requestJson } from './http';
import { jobs, connectJobs, poll, runJob, canQueue } from './fileJobs';
vi.mock('./http', () => ({ requestJson: vi.fn() }));
const api = vi.mocked(requestJson);
const current = {
  id: 'job',
  state: 'running',
  type: 'delete',
  count: 800,
  progress: { completedItems: 12 },
};
afterEach(() => {
  connectJobs('', () => {});
  api.mockReset();
});
it('reconnects and refreshes the listing when a job finishes away from the tab', async () => {
  const refresh = vi.fn();
  api.mockResolvedValueOnce([current]).mockResolvedValueOnce([{ ...current, state: 'done' }]);
  connectJobs('one', refresh);
  await Promise.resolve();
  expect(jobs.value[0].id).toBe('job');
  expect(canQueue([{ path: 'share/token' }])).toBe(false);
  await poll();
  expect(refresh).toHaveBeenCalledTimes(1);
  connectJobs('', refresh);
  expect(jobs.value).toEqual([]);
  expect(api.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it('posts one selection and only cancels on an explicit signal', async () => {
  const controller = new AbortController();
  const items = Array.from({ length: 800 }, (_, i) => ({ path: 'Docs', name: String(i) }));
  api.mockResolvedValueOnce([]).mockResolvedValueOnce(current).mockResolvedValueOnce({});
  connectJobs('one', vi.fn());
  const result = runJob({ type: 'delete', items }, { signal: controller.signal });
  await Promise.resolve();
  expect(JSON.parse(api.mock.calls[1][1].body as string).items).toHaveLength(800);
  controller.abort();
  expect(api.mock.calls[2][0]).toBe('/api/files/jobs/job/cancel');
  const cancelled = { ...current, state: 'cancelled' };
  api.mockResolvedValueOnce([cancelled]).mockResolvedValueOnce(cancelled);
  await poll();
  await expect(result).rejects.toHaveProperty('name', 'AbortError');
});
