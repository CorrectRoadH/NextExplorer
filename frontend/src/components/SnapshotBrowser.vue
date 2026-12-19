<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, onUpdated, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  FolderIcon,
  DocumentIcon,
  ChevronRightIcon,
  ArrowLeftIcon,
  LockClosedIcon,
} from '@heroicons/vue/24/outline';
import { formatBytes } from '@/utils';

export type Snapshot = { id: string; time: string; hostname: string; paths: string[] };
export type BrowseRequest = { operation: 'list' | 'preview'; snapshot: string; path: string };
type Entry = { name: string; type: string; size?: number };
type Page = { text?: string; entries?: Entry[]; preview?: { mime: string; data: string } };
const props = defineProps<{
  snapshots: Snapshot[];
  navigate: (request: BrowseRequest) => Promise<Page>;
}>();
const emit = defineEmits<{ activity: [] }>();
const { t, locale } = useI18n();
const labels = computed(() =>
  locale.value.startsWith('zh')
    ? {
        all: '全部快照',
        from: '开始日期',
        to: '结束日期',
        none: '没有符合条件的快照',
        root: '根目录',
        empty: '空文件夹',
        read: '只读',
        error: '无法读取此项目',
        back: '返回',
        reset: '重置',
      }
    : {
        all: 'Snapshots',
        from: 'From',
        to: 'Through',
        none: 'No matching snapshots',
        root: 'Root',
        empty: 'Empty folder',
        read: 'Read only',
        error: 'Unable to read this item',
        back: 'Back',
        reset: 'Reset',
      }
);
const from = ref('');
const to = ref('');
function day(time: string) {
  const d = new Date(time);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
const filtered = computed(() =>
  props.snapshots
    .filter((s) => {
      const date = day(s.time);
      return (!from.value || date >= from.value) && (!to.value || date <= to.value);
    })
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
);
const snapshot = shallowRef<Snapshot>();
const path = ref('/');
const entries = shallowRef<Entry[]>([]);
const preview = shallowRef<Page['preview']>();
const filename = ref('');
const error = ref('');
const loading = ref(false);
const panel = ref<HTMLElement>();
function keepFocus() {
  if (document.activeElement === document.body) panel.value?.focus({ preventScroll: true });
}
onMounted(keepFocus);
onUpdated(keepFocus);
let disposed = false;
onBeforeUnmount(() => {
  disposed = true;
  preview.value = undefined;
  entries.value = [];
  snapshot.value = undefined;
});
const parts = computed(() => path.value.split('/').filter(Boolean));
async function load(s: Snapshot, target: string, file = '') {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    const page = await props.navigate({
      snapshot: s.id,
      path: target,
      operation: file ? 'preview' : 'list',
    });
    if (disposed) return;
    if (
      file &&
      page.preview &&
      ['text/plain', 'image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(
        page.preview.mime
      )
    ) {
      filename.value = file;
      preview.value = page.preview;
    } else if (!file && page.entries) {
      snapshot.value = s;
      path.value = target;
      preview.value = undefined;
      entries.value = page.entries.sort(
        (a, b) =>
          Number(b.type === 'dir') - Number(a.type === 'dir') || a.name.localeCompare(b.name)
      );
    } else error.value = page.text || labels.value.error;
  } catch {
    if (!disposed) error.value = labels.value.error;
  } finally {
    loading.value = false;
  }
}
function reset() {
  snapshot.value = undefined;
  preview.value = undefined;
  entries.value = [];
  error.value = '';
  path.value = '/';
  filename.value = '';
}
function back() {
  if (preview.value) {
    preview.value = undefined;
    filename.value = '';
  } else if (snapshot.value && parts.value.length)
    load(snapshot.value, '/' + parts.value.slice(0, -1).join('/'));
  else reset();
}
function openEntry(e: Entry) {
  if (snapshot.value)
    load(
      snapshot.value,
      (path.value === '/' ? '' : path.value) + '/' + e.name,
      e.type === 'file' ? e.name : ''
    );
}
</script>
<template>
  <section
    ref="panel"
    tabindex="-1"
    class="outline-none flex h-[60vh] min-h-0 flex-col"
    @click="emit('activity')"
    @keydown="emit('activity')"
    @scroll.capture="emit('activity')"
  >
    <div
      class="flex flex-wrap items-center gap-3 border-b border-zinc-200 bg-zinc-50 px-5 py-3 dark:border-zinc-700 dark:bg-zinc-800/60"
    >
      <template v-if="snapshot">
        <button
          class="rounded p-1 hover:bg-zinc-500/15"
          :aria-label="labels.back"
          :disabled="loading"
          @click="back"
        >
          <ArrowLeftIcon class="size-5" />
        </button>
        <button
          :disabled="loading"
          class="text-blue-600 hover:underline dark:text-blue-400"
          @click="reset"
        >
          {{ labels.all }}
        </button>
        <code>{{ snapshot.id.slice(0, 8) }}</code>
        <span>{{ new Date(snapshot.time).toLocaleString() }}</span>
      </template>
      <template v-else>
        <strong>{{ labels.all }} ({{ filtered.length }})</strong>
        <label class="flex items-center gap-1 text-xs"
          >{{ labels.from
          }}<input
            v-model="from"
            :max="to"
            type="date"
            class="rounded border border-zinc-400/50 p-1 dark:scheme-dark"
        /></label>
        <label class="flex items-center gap-1 text-xs"
          >{{ labels.to
          }}<input
            v-model="to"
            :min="from"
            type="date"
            class="rounded border border-zinc-400/50 p-1 dark:scheme-dark"
        /></label>
        <button v-if="from || to" class="text-blue-500" @click="from = to = ''">
          {{ labels.reset }}
        </button>
      </template>
      <span class="ml-auto flex items-center gap-1 text-xs"
        ><LockClosedIcon class="size-4" />{{ labels.read }}</span
      >
    </div>
    <nav v-if="snapshot" class="flex flex-wrap items-center gap-1 px-5 py-3 break-all">
      <button class="hover:underline" :disabled="loading" @click="load(snapshot, '/')">
        {{ labels.root }}
      </button>
      <template v-for="(part, index) in parts" :key="index">
        <ChevronRightIcon class="size-3" /><button
          :disabled="loading"
          class="break-all hover:underline"
          @click="load(snapshot, '/' + parts.slice(0, index + 1).join('/'))"
        >
          {{ part }}
        </button>
      </template>
      <span v-if="preview">/ {{ filename }}</span>
    </nav>
    <p v-if="error" role="alert" class="mx-4 rounded bg-amber-500/10 p-3">{{ error }}</p>
    <p v-if="loading" role="status" class="m-auto">{{ t('common.loadingEllipsis') }}</p>
    <div v-else-if="preview" class="min-h-0 flex-1 overflow-auto bg-zinc-500/5 p-4">
      <pre v-if="preview.mime === 'text/plain'" class="whitespace-pre-wrap break-all">{{
        preview.data
      }}</pre>
      <img
        v-else
        class="mx-auto max-h-full max-w-full object-contain"
        :src="'data:' + preview.mime + ';base64,' + preview.data"
        :alt="filename"
      />
    </div>
    <div v-else-if="snapshot" :key="path" class="min-h-0 overflow-y-auto px-3">
      <button
        v-for="entry in entries"
        :key="entry.name"
        :disabled="!['dir', 'file'].includes(entry.type)"
        class="row"
        @click="openEntry(entry)"
      >
        <FolderIcon
          v-if="entry.type === 'dir'"
          class="size-5 shrink-0 text-amber-500"
        /><DocumentIcon v-else class="size-5 shrink-0" />
        <span class="min-w-0 flex-1 break-all">{{ entry.name }}</span>
        <span class="text-xs opacity-70">{{
          entry.type === 'file'
            ? formatBytes(entry.size ?? 0)
            : entry.type === 'dir'
              ? ''
              : entry.type
        }}</span>
        <ChevronRightIcon v-if="entry.type === 'dir'" class="size-4" />
      </button>
      <p v-if="!entries.length" class="p-8 text-center">{{ labels.empty }}</p>
    </div>
    <div v-else class="min-h-0 overflow-y-auto px-3">
      <button v-for="s in filtered" :key="s.id" class="row" @click="load(s, '/')">
        <span class="min-w-0 flex-1"
          ><span class="font-medium">{{ new Date(s.time).toLocaleString() }}</span>
          <span class="ml-2 break-all">{{ s.hostname }}</span>
          <span class="mt-1 block truncate text-xs opacity-70" :title="s.paths.join(', ')">{{
            s.paths.join(', ')
          }}</span>
        </span>
        <code class="text-xs">{{ s.id.slice(0, 8) }}</code><ChevronRightIcon class="size-4" />
      </button>
      <p v-if="!filtered.length" class="p-8 text-center">{{ labels.none }}</p>
    </div>
  </section>
</template>
<style scoped>
.row {
  display: flex;
  width: 100%;
  gap: 0.75rem;
  align-items: center;
  padding: 0.8rem;
  text-align: left;
  border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);
}
.row:enabled:hover,
.row:focus-visible {
  background: rgb(59 130 246 / 0.1);
}
.row:disabled {
  opacity: 0.55;
}
</style>
