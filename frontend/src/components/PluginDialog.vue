<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { acceptPluginJob } from '@/api/fileJobs';
import { requestJson } from '@/api/http';
import { resultView, type Result } from '@/plugins/results';
import type { BrowseRequest } from './SnapshotBrowser.vue';
import { ArrowTopRightOnSquareIcon } from '@heroicons/vue/24/outline';
import ModalDialog from './ModalDialog.vue';

const { t } = useI18n();
const action = ref<{ id: string; label: string; paths: string[] } | null>(null);
const answer = ref('');
const result = ref<Result | null>(null);
const view = computed(() => resultView(result.value, navigate));
const singleChoice = computed(() =>
  result.value?.choices?.length === 1 ? result.value.choices[0] : null
);
const authorization = computed(() => {
  if (!singleChoice.value) return null;
  const lines = result.value?.text?.trim().split('\n') ?? [];
  const url = lines.pop() ?? '';
  if (
    !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/connect-cli\?code=[a-z0-9-]+$/i.test(url) ||
    (URL.canParse && !URL.canParse(url))
  )
    return null;
  return { url, message: lines.join('\n').trim() };
});
const link = ref<HTMLAnchorElement | null>(null);
let controller: AbortController | undefined;
let password = '';
let idle: ReturnType<typeof setTimeout> | undefined;
function touch() {
  clearTimeout(idle);
  idle = setTimeout(close, 300000);
}
onMounted(() => window.addEventListener('pagehide', close));
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', close);
  close();
});
function request(input: string, browse?: BrowseRequest) {
  if (!action.value) throw Error('Closed');
  controller?.abort();
  controller = new AbortController();
  return requestJson('/api/plugins/' + action.value.id, {
    method: 'POST',
    signal: controller.signal,
    body: JSON.stringify({ paths: action.value.paths, input, browse }),
  });
}
function navigate(browse: BrowseRequest) {
  touch();
  return request(password, browse);
}
const field = ref<HTMLInputElement | HTMLSelectElement | null>(null);
const dismiss = ref<HTMLButtonElement | null>(null);
watch(result, () => (link.value ?? field.value ?? dismiss.value)?.focus(), { flush: 'post' });
function close() {
  controller?.abort();
  controller = undefined;
  clearTimeout(idle);
  password = '';
  if (field.value) field.value.value = '';
  answer.value = '';
  action.value = null;
  result.value = null;
}
async function submit() {
  if (!action.value) return;
  const pending = request(singleChoice.value?.value ?? answer.value);
  const current = controller;
  if (result.value?.password) password = answer.value;
  if (field.value) field.value.value = '';
  answer.value = '';
  result.value = null;
  try {
    const response = await pending;
    if (current !== controller) return;
    if (response.job) {
      close();
      acceptPluginJob(response.job);
      return;
    }
    if (!response.snapshots) password = '';
    if (response.password || response.snapshots) touch();
    result.value = response;
  } catch {
    if (current === controller) close();
  }
}
function open(id: string, label: string, paths: string[]) {
  close();
  action.value = { id, label, paths };
  return submit();
}
defineExpose({ open, close });
</script>
<template>
  <ModalDialog :wide="!!view" :flush="!!view" :model-value="!!action" @update:model-value="close">
    <template #title>{{ action?.label }}</template>
    <component v-if="view" :is="view.component" v-bind="view.props" @activity="touch" />
    <form v-else @submit.prevent="(answer || singleChoice) && submit()">
      <p
        class="max-h-[45vh] overflow-auto whitespace-pre-wrap break-all text-sm"
        id="plugin-message"
        aria-live="polite"
      >
        {{ authorization?.message ?? result?.text ?? t('common.loadingEllipsis') }}
        <a
          v-if="authorization"
          ref="link"
          :href="authorization.url"
          target="_blank"
          rel="noopener noreferrer"
          class="mt-4 flex items-center gap-2 rounded-lg bg-blue-500/10 p-3 text-blue-700 underline underline-offset-4 hover:bg-blue-500/20 dark:text-blue-300"
        >
          <span>{{ authorization.url }}</span><ArrowTopRightOnSquareIcon class="size-5 shrink-0" />
        </a>
      </p>
      <input
        v-if="result?.password"
        v-model="answer"
        @input="touch"
        ref="field"
        type="password"
        required
        autocomplete="off"
        aria-labelledby="plugin-message"
        class="mt-4 w-full rounded border p-2 dark:bg-zinc-800"
      />
      <select
        v-else-if="result?.choices?.length && !singleChoice"
        v-model="answer"
        ref="field"
        required
        aria-labelledby="plugin-message"
        class="mt-4 w-full rounded border p-2 dark:bg-zinc-800"
      >
        <option disabled value="">…</option>
        <option v-for="option in result.choices" :key="option.value" :value="option.value">
          {{ option.label }}
        </option>
      </select>
      <div class="mt-6 flex justify-end gap-3">
        <button ref="dismiss" type="button" class="rounded border px-4 py-2" @click="close">
          {{ t('common.close') }}
        </button>
        <button
          v-if="result?.password || result?.choices?.length"
          type="submit"
          class="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
          :disabled="!answer && !singleChoice"
        >
          {{ singleChoice?.label ?? t('common.done') }}
        </button>
      </div>
    </form>
  </ModalDialog>
</template>
