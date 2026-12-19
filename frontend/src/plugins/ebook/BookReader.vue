<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { requestRaw } from '@/api/http';
import type { PreviewContext } from '../contracts';
import type { Block } from './content';
import EpubCover from '../epub/EpubCover.vue';

const props = defineProps<Pick<PreviewContext, 'item' | 'filePath' | 'extension'>>();
const { locale } = useI18n();
const zh = computed(() => locale.value.startsWith('zh'));
const chapters = shallowRef<string[]>([]);
const blocks = shallowRef<Block[]>([]);
const size = ref(19);
const index = ref(0);
const body = ref<HTMLElement>();
const loading = ref(true);
const failed = ref(false);
const limit = 64 * 1024 * 1024;
let read: (index: number, file?: File) => void;

watch(
  () => props.filePath,
  async (path, _, cleanup) => {
    const controller = new AbortController();
    let worker: Worker | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const release = () => {
      controller.abort();
      clearTimeout(timer);
      worker?.terminate();
      worker = undefined;
    };
    cleanup(release);
    chapters.value = [];
    blocks.value = [];
    index.value = 0;
    loading.value = true;
    failed.value = false;
    function fail() {
      if (controller.signal.aborted) return;
      failed.value = true;
      loading.value = false;
      release();
    }
    try {
      const response = await requestRaw('/api/download', {
        method: 'POST',
        body: JSON.stringify({ items: [path], basePath: '' }),
        signal: controller.signal,
        suppressErrorHandler: true,
      });
      if (Number(response.headers.get('content-length')) > limit || !response.body)
        throw Error('Size');
      const reader = response.body.getReader();
      const parts: Uint8Array<ArrayBuffer>[] = [];
      let total = 0;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.byteLength;
        if (total > limit) throw Error('Size');
        parts.push(part.value as Uint8Array<ArrayBuffer>);
      }
      controller.signal.throwIfAborted();
      worker = new Worker(new URL('./book.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = fail;
      worker.onmessage = ({ data }) => {
        clearTimeout(timer);
        if (data.error) return fail();
        if (data.chapters) chapters.value = data.chapters;
        blocks.value = data.blocks;
        index.value = data.index;
        if (body.value) body.value.scrollTop = 0;
        loading.value = false;
      };
      read = (next, file) => {
        if (next < 0 || (!file && next >= chapters.value.length)) return;
        loading.value = true;
        timer = setTimeout(fail, 20000);
        worker?.postMessage({ index: next, file, format: props.extension });
      };
      read(0, new File(parts, props.item.name));
    } catch {
      fail();
    }
  },
  { immediate: true }
);
</script>
<template>
  <section
    data-test="book-reader"
    class="flex min-h-0 flex-col bg-stone-100 text-stone-800 dark:bg-zinc-950 dark:text-zinc-200"
  >
    <nav
      v-if="chapters.length && !failed"
      class="flex items-center justify-center gap-2 border-b border-stone-400/20 px-3 py-2 text-sm"
    >
      <button
        :aria-label="zh ? '上一章' : 'Previous chapter'"
        :disabled="loading || !index"
        @click="read(index - 1)"
      >
        ‹
      </button>
      <select
        class="min-w-0 max-w-xs truncate rounded border border-stone-400/40 bg-white p-2 dark:bg-zinc-800"
        :aria-label="zh ? '目录' : 'Contents'"
        :disabled="loading"
        :value="index"
        @change="read(Number(($event.target as HTMLSelectElement).value))"
      >
        <option v-for="(title, i) in chapters" :key="i" :value="i">{{ title }}</option>
      </select>
      <span class="tabular-nums">{{ index + 1 }}/{{ chapters.length }}</span>
      <button
        :aria-label="zh ? '下一章' : 'Next chapter'"
        :disabled="loading || index + 1 === chapters.length"
        @click="read(index + 1)"
      >
        ›
      </button>
      <button :disabled="size <= 15" @click="size -= 2">A−</button>
      <button :disabled="size >= 31" @click="size += 2">A+</button>
    </nav>
    <div ref="body" class="min-h-0 flex-1 overflow-y-auto">
      <p v-if="loading" role="status" class="p-8 text-center">{{ $t('common.loading') }}</p>
      <div v-else-if="failed" class="p-6 text-center">
        <p role="alert" class="mb-4">
          {{
            zh
              ? '无法预览。请检查下载权限，使用 64 MiB 以内、未加密的 EPUB 或 MOBI。'
              : 'Cannot preview. Check download access and use an unprotected EPUB or MOBI up to 64 MiB.'
          }}
        </p>
        <EpubCover :item="item" />
      </div>
      <article
        v-else
        class="mx-auto min-h-full max-w-3xl bg-white px-6 py-10 font-serif leading-loose break-words sm:px-14 dark:bg-zinc-900"
        :style="{ fontSize: size + 'px' }"
      >
        <template v-for="(block, i) in blocks" :key="i">
          <img
            v-if="block.image"
            class="mx-auto mb-4 max-h-[65vh] max-w-full"
            :src="block.image"
            :alt="block.text"
          />
          <h2 v-else-if="block.heading" class="mb-6 text-[1.4em] font-semibold">
            {{ block.text }}
          </h2>
          <p v-else class="mb-4">{{ block.text }}</p>
        </template>
        <p v-if="!blocks.length">
          {{ zh ? '本章无可预览内容' : 'No readable content in this chapter' }}
        </p>
      </article>
    </div>
  </section>
</template>
<style scoped>
button {
  min-width: 2rem;
  height: 2rem;
  border-radius: 0.45rem;
}
button:enabled:hover {
  background-color: rgb(128 128 128 / 15%);
}
button:disabled {
  opacity: 0.35;
}
</style>
