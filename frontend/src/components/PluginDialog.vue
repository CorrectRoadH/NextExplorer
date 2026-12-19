<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { requestJson } from '@/api/http';
import SnapshotBrowser, { type Snapshot, type BrowseRequest } from './SnapshotBrowser.vue';
import ModalDialog from './ModalDialog.vue';

type Result = {
  snapshots?: Snapshot[];
  text?: string;
  password?: boolean;
  choices?: { value: string; label: string }[];
};
const { t } = useI18n();
const action = ref<{ id: string; label: string; paths: string[] } | null>(null);
const answer = ref('');
const result = ref<Result | null>(null);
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
watch(result, () => (field.value ?? dismiss.value)?.focus(), { flush: 'post' });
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
  const pending = request(answer.value);
  const current = controller;
  if (result.value?.password) password = answer.value;
  if (field.value) field.value.value = '';
  answer.value = '';
  result.value = null;
  try {
    const response = await pending;
    if (current !== controller) return;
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
  <ModalDialog
    :wide="!!result?.snapshots"
    :flush="!!result?.snapshots"
    :model-value="!!action"
    @update:model-value="close"
  >
    <template #title>{{ action?.label }}</template>
    <SnapshotBrowser
      v-if="result?.snapshots"
      :snapshots="result.snapshots"
      :navigate="navigate"
      @activity="touch"
    />
    <form v-else @submit.prevent="answer && submit()">
      <p
        class="max-h-[45vh] overflow-auto whitespace-pre-wrap break-all text-sm"
        id="plugin-message"
        aria-live="polite"
      >
        {{ result?.text ?? t('common.loadingEllipsis') }}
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
        v-else-if="result?.choices?.length"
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
          :disabled="!answer"
        >
          {{ t('common.done') }}
        </button>
      </div>
    </form>
  </ModalDialog>
</template>
