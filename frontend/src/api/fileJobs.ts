import { ref, shallowRef } from 'vue';
import { requestJson } from './http';

export type Job = {
  id: string;
  type: string;
  name: string;
  count: number;
  state: string;
  updated: number;
  progress: {
    completedItems?: number;
    percent?: number;
    currentName?: string;
    copiedBytes?: number;
    totalBytes?: number;
    name?: string;
  };
  result?: any;
  hasResult?: boolean;
  error?: string;
  code?: string;
};
type Options = { signal?: AbortSignal; onEvent?: (event: any) => void };
const endpoint = '/api/files/jobs';
export const jobOwner = ref('');
export const jobs = shallowRef<Job[]>([]);
export const showJobs = ref(false);
export const pending = (job: Job) => ['queued', 'running', 'cancelling'].includes(job.state);
const listeners = new Map<string, (job: Job) => void>();
let version = 0;
let timer: ReturnType<typeof setTimeout>;
let activePoll: AbortController | undefined;
let refreshListing: () => void;
export function connectJobs(owner: string, refresh: () => void) {
  version++;
  activePoll?.abort();
  clearTimeout(timer);
  for (const [id, listener] of listeners) listener({ id, state: 'cancelled' } as Job);
  listeners.clear();
  jobOwner.value = owner;
  refreshListing = refresh;
  jobs.value = [];
  showJobs.value = false;
  if (owner) void poll();
}
export const canQueue = (items: { path?: string }[], destination?: string) =>
  !!jobOwner.value &&
  !destination?.startsWith('share/') &&
  !items.some((item) => item.path?.startsWith('share/'));
function schedule(delay = 1000) {
  clearTimeout(timer);
  if (jobOwner.value) timer = setTimeout(poll, delay);
}
export async function poll() {
  if (!jobOwner.value) return;
  clearTimeout(timer);
  activePoll?.abort();
  const controller = new AbortController();
  activePoll = controller;
  let retry = false;
  try {
    const list: Job[] = await requestJson(endpoint, {
      signal: controller.signal,
      suppressErrorHandler: true,
    });
    if (controller.signal.aborted) return;
    const prior = jobs.value;
    jobs.value = list;
    if (
      prior.some(
        (j) => pending(j) && !listeners.has(j.id) && !list.some((n) => n.id === j.id && pending(n))
      )
    )
      refreshListing();
    for (const [id, listener] of listeners) {
      const job = list.find((j) => j.id === id);
      if (job && pending(job)) {
        listener(job);
        continue;
      }
      try {
        const detail = await requestJson(endpoint + '/' + id, {
          signal: controller.signal,
          suppressErrorHandler: true,
        });
        if (!controller.signal.aborted) listener(detail);
      } catch (error) {
        if (error.statusCode === 404) listener({ id, state: 'interrupted' } as Job);
        else throw error;
      }
    }
  } catch (error) {
    retry = error.statusCode !== 401 && error.statusCode !== 403;
    if (!retry && !controller.signal.aborted) connectJobs('', () => {});
  } finally {
    if (!controller.signal.aborted && (retry || listeners.size || jobs.value.some(pending)))
      schedule(retry ? 4000 : 1000);
  }
}
export async function cancelJob(id: string) {
  await requestJson(endpoint + '/' + id + '/cancel', { method: 'POST', body: '{}' });
  schedule(0);
}
export async function runJob(body: Record<string, unknown>, options: Options) {
  const generation = version;
  options.signal?.throwIfAborted();
  const job: Job = await requestJson(endpoint, { method: 'POST', body: JSON.stringify(body) });
  if (generation !== version) throw new DOMException('Account changed', 'AbortError');
  jobs.value = [job, ...jobs.value.filter((j) => j.id !== job.id)];
  const cancel = () => {
    void cancelJob(job.id).catch(() => {
      showJobs.value = true;
    });
  };
  if (options.signal?.aborted) cancel();
  options.signal?.addEventListener('abort', cancel, { once: true });
  options.onEvent?.({
    type: 'start',
    jobId: job.id,
    phase: 'accepted',
    totalItems: job.count,
    name: job.name,
  });
  return new Promise<any>((resolve, reject) => {
    listeners.set(job.id, (current) => {
      if (pending(current)) {
        options.onEvent?.({ type: 'progress', ...current.progress });
        return;
      }
      options.signal?.removeEventListener('abort', cancel);
      listeners.delete(job.id);
      if (current.state === 'cancelled') reject(new DOMException('Cancelled', 'AbortError'));
      else if (current.result) resolve(current.result);
      else {
        if (!['ARCHIVE_PASSWORD_REQUIRED', 'ARCHIVE_INVALID_PASSWORD'].includes(current.code))
          showJobs.value = true;
        reject(
          Object.assign(new Error(current.error || 'Job interrupted'), { code: current.code })
        );
      }
    });
    schedule(150);
  });
}

export function acceptPluginJob(job: Job) {
  if (!jobOwner.value) return;
  jobs.value = [job, ...jobs.value.filter((item) => item.id !== job.id)];
  showJobs.value = true;
  schedule(150);
}
export async function pluginResult(id: string) {
  const owner = version;
  const job: Job = await requestJson(endpoint + '/' + encodeURIComponent(id));
  return owner === version ? job.result?.text : '';
}
