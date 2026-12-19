<script setup lang="ts">
import { computed, watch, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { QueueListIcon } from '@heroicons/vue/24/outline';
import { useFileStore } from '@/stores/fileStore';
import { useAuthStore } from '@/stores/auth';
import {
  jobs,
  showJobs,
  connectJobs,
  cancelJob,
  poll,
  pending,
  jobOwner,
  type Job,
} from '@/api/fileJobs';
import ModalDialog from './ModalDialog.vue';

const files = useFileStore();
const auth = useAuthStore();
const { locale, t } = useI18n();
const chinese = computed(() => locale.value.startsWith('zh'));
const title = computed(() => (chinese.value ? '后台任务' : 'Background tasks'));
const states = computed<Record<string, string>>(() =>
  chinese.value
    ? {
        queued: '排队中',
        running: '进行中',
        cancelling: '正在取消',
        cancelled: '已取消',
        done: '已完成',
        failed: '失败',
        partial: '部分保留',
        interrupted: '已中断',
        delete: '删除',
        copy: '复制',
        move: '移动',
        extract: '解压',
        compress: '压缩',
      }
    : {
        queued: 'Queued',
        running: 'Running',
        cancelling: 'Cancelling',
        cancelled: 'Cancelled',
        done: 'Completed',
        failed: 'Failed',
        partial: 'Some items kept',
        interrupted: 'Interrupted',
        delete: 'Delete',
        copy: 'Copy',
        move: 'Move',
        extract: 'Extract',
        compress: 'Compress',
      }
);
const active = computed(() => jobs.value.filter(pending));
const problem = (job: Job) => ['failed', 'partial', 'interrupted'].includes(job.state);
function detail(job: Job) {
  const { currentName, completedItems, percent } = job.progress;
  return [
    pending(job) && currentName,
    completedItems != null && job.type === 'delete' && completedItems + '/' + job.count,
    pending(job) && percent != null && percent + '%',
  ]
    .filter(Boolean)
    .join(' · ');
}
watch(
  () =>
    auth.authEnabled && !auth.isGuest && auth.currentUser?.id !== 'anonymous'
      ? auth.currentUser?.id
      : '',
  (owner) =>
    connectJobs(owner || '', () => {
      if (files.getCurrentPath)
        void files.fetchPathItems(files.getCurrentPath, { preserveInteraction: true });
    }),
  { immediate: true }
);
onBeforeUnmount(() => connectJobs('', () => {}));
function open() {
  showJobs.value = true;
  void poll();
}
</script>
<template>
  <button
    v-if="jobOwner"
    type="button"
    data-test="background-jobs"
    class="my-1 flex w-full items-center gap-3 rounded-lg px-2 py-2 text-sm text-neutral-950 hover:bg-zinc-200/60 dark:text-neutral-300 dark:hover:bg-white/5"
    @click="open"
  >
    <QueueListIcon class="size-5" />{{ title }}
    <span
      v-if="active.length"
      class="ml-auto rounded-full bg-blue-500/15 px-2 text-xs text-blue-600 dark:text-blue-300"
      >{{ active.length }}</span
    >
    <span v-else-if="jobs.some(problem)" class="ml-auto size-2 rounded-full bg-amber-500" />
  </button>
  <ModalDialog v-model="showJobs" wide elevated>
    <template #title>{{ title }}</template>
    <div class="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
      {{
        chinese
          ? '已受理的任务在关页后继续运行。取消只停止剩余工作。显示最近 24 小时的记录。'
          : 'Accepted tasks continue after you close this tab. Cancelling stops remaining work. History covers the last 24 hours.'
      }}
    </div>
    <div v-if="!jobs.length" class="py-10 text-center">
      {{ chinese ? '暂无任务' : 'No recent tasks' }}
    </div>
    <article
      v-for="job in jobs"
      :key="job.id"
      class="border-t border-zinc-200 py-4 dark:border-zinc-700"
    >
      <div class="flex items-center gap-3">
        <span class="min-w-0 flex-1 truncate font-medium" :title="job.name"
          >{{ states[job.type] }} · {{ job.name }}
          {{ job.count > 1 ? '(' + job.count + ')' : '' }}</span
        >
        <span
          class="text-xs"
          :class="
            problem(job)
              ? 'text-amber-600 dark:text-amber-400'
              : pending(job)
                ? 'text-blue-500'
                : 'text-zinc-500'
          "
          >{{ states[job.state] }}</span
        >
        <button
          v-if="pending(job)"
          type="button"
          class="rounded border border-zinc-400/40 px-2 py-1 hover:text-red-500"
          :disabled="job.state === 'cancelling'"
          @click="cancelJob(job.id)"
        >
          {{ t('common.cancel') }}
        </button>
      </div>
      <progress
        v-if="pending(job)"
        class="mt-2 h-1.5 w-full accent-blue-500"
        max="100"
        :value="job.progress.percent ?? undefined"
      />
      <div class="mt-1 flex gap-3 text-xs text-zinc-500 dark:text-zinc-400">
        <span class="min-w-0 flex-1 truncate">{{ detail(job) }}</span><time>{{
          new Date(job.updated).toLocaleString()
        }}</time>
      </div>
      <p v-if="job.error" class="mt-2 break-words text-xs">{{ job.error }}</p>
    </article>
  </ModalDialog>
</template>
