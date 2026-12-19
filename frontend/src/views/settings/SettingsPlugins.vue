<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  PuzzlePieceIcon,
  ArrowPathIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  CodeBracketIcon,
} from '@heroicons/vue/24/outline';
import { bundledPreviews } from '@/plugins/preview/bundled';
import ModalDialog from '@/components/ModalDialog.vue';
import SmbSettings from '@/plugins/settings/SmbSettings.vue';
import { requestJson } from '@/api/http';

type Entry = { id: string; label: string; description: string; sha256: string };
type Installed = Entry & {
  url: string;
  commit: string;
  active: boolean;
  configurable?: boolean;
  downloaded: boolean;
  bundled: boolean;
  broken: boolean;
};
type Source = { url: string; commit: string; plugins: Entry[]; fixed: boolean };
type Market = { enabled: boolean; sources: Source[]; installed: Installed[] };
type Operation = 'install' | 'add' | 'refresh' | 'remove' | 'uninstall' | 'enable' | 'disable';
type Change = { action: Operation; url?: string; id?: string; commit?: string; sha256?: string };
const { t, locale } = useI18n();
const zh = computed(() => locale.value.startsWith('zh'));
const tr = (key: string) => t('market.' + key);
const tabs = ['marketplace', 'installed', 'sources'] as const;
const tab = ref<(typeof tabs)[number]>('marketplace');
const catalog = ref<Market>();
const query = ref('');
const smbOpen = ref(false);
const browsers = computed(() =>
  bundledPreviews.filter((p) =>
    (p.label + ' ' + p.id).toLowerCase().includes(query.value.trim().toLowerCase())
  )
);
const busy = ref(false);
const error = ref('');
const pending = ref<Change>();
const token = ref('');
const endpoint = '/api/plugins/market';
const rows = computed(() => {
  if (!catalog.value) return [];
  const { installed, sources } = catalog.value;
  const entries = sources.flatMap((s) =>
    s.plugins.map((p) => ({ ...p, url: s.url, commit: s.commit }))
  );
  const missing = installed.filter((i) => !entries.some((p) => p.id === i.id));
  return [...entries, ...missing]
    .map((p) => ({ ...p, local: installed.find((i) => i.id === p.id) }))
    .filter(
      (p) =>
        (tab.value !== 'installed' || p.local) &&
        [p.label, p.id, p.description, p.url]
          .join(' ')
          .toLowerCase()
          .includes(query.value.trim().toLowerCase())
    );
});
const needsToken = computed(() => ['add', 'refresh', 'install'].includes(pending.value?.action));
function promptChange(change?: Change) {
  token.value = '';
  error.value = '';
  pending.value = change;
}
async function run(change?: Change) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const body =
      change &&
      JSON.stringify({
        ...change,
        token: token.value.trim(),
        trusted: change.action === 'install',
      });
    token.value = '';
    catalog.value = await requestJson(endpoint + (change ? '/manage' : ''), {
      method: change ? 'POST' : 'GET',
      body,
      suppressErrorHandler: true,
    });
    if (change) {
      window.dispatchEvent(new Event('plugins-changed'));
      promptChange();
      if (change.action === 'add') {
        tab.value = 'marketplace';
        query.value = '';
      }
    }
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
onMounted(() => run());
</script>
<template>
  <section class="market max-w-5xl text-sm text-zinc-900 dark:text-zinc-100">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-xl font-semibold">{{ t('settings.categories.plugins') }}</h1>
      <button
        v-if="catalog?.enabled"
        class="btn primary"
        @click="promptChange({ action: 'add', url: '' })"
      >
        <PlusIcon class="size-4" />{{ tr('add') }}
      </button>
    </div>
    <nav class="my-5 flex gap-5 overflow-x-auto border-b border-zinc-200 dark:border-white/10">
      <button
        v-for="name in tabs"
        :key="name"
        class="whitespace-nowrap border-b-2 pb-3 font-medium"
        :class="
          tab === name
            ? 'border-blue-500 text-blue-600 dark:text-blue-400'
            : 'border-transparent text-zinc-500'
        "
        :aria-pressed="tab === name"
        @click="
          tab = name;
          query = '';
          error = '';
        "
      >
        {{ tr(name) }}
        <span v-if="name === 'installed'">{{
          (catalog?.installed.length ?? 0) + bundledPreviews.length
        }}</span>
      </button>
    </nav>
    <p v-if="error && !pending" role="alert" class="mb-3 text-red-500">
      {{ error }} <button class="btn" @click="run()">{{ tr('refresh') }}</button>
    </p>
    <p v-if="busy && !pending" role="status">{{ t('common.loadingEllipsis') }}</p>
    <template v-if="catalog">
      <p v-if="!catalog.enabled" class="mb-4 rounded-lg bg-amber-500/10 p-3">
        {{ tr('locked') }} <code>PLUGIN_MARKET_ENABLED=true</code>
      </p>
      <div v-if="tab === 'sources'" class="space-y-3">
        <article
          v-for="source in catalog.sources"
          :key="source.url"
          class="panel flex flex-wrap items-center gap-3"
        >
          <CodeBracketIcon class="size-6 text-zinc-500" />
          <div class="min-w-0 grow">
            <a
              class="break-all font-medium hover:underline"
              :href="source.url"
              target="_blank"
              rel="noopener noreferrer"
              >{{ source.url }}</a
            >
            <p class="mt-1 text-xs text-zinc-500">
              {{ source.commit?.slice(0, 10) || tr('mounted') }}
            </p>
          </div>
          <button
            class="btn"
            :disabled="!catalog.enabled || busy"
            @click="promptChange({ action: 'refresh', url: source.url })"
          >
            <ArrowPathIcon class="size-4" />{{ tr('refresh') }}
          </button>
          <button
            v-if="!source.fixed"
            class="btn"
            :disabled="!catalog.enabled || busy"
            @click="promptChange({ action: 'remove', url: source.url })"
          >
            {{ tr('remove') }}
          </button>
        </article>
      </div>
      <template v-else>
        <label
          class="mb-4 flex items-center gap-2 rounded-lg border border-zinc-300 px-3 dark:border-white/15"
        >
          <MagnifyingGlassIcon class="size-4 text-zinc-500" />
          <input
            v-model="query"
            type="search"
            :placeholder="tr('search')"
            :aria-label="tr('search')"
            class="min-w-0 grow bg-transparent py-2 outline-none"
          />
        </label>
        <div class="grid gap-3 lg:grid-cols-2">
          <article
            v-for="plugin in browsers"
            :key="'browser:' + plugin.id"
            class="panel flex flex-col gap-3"
          >
            <div class="flex items-center gap-3">
              <PuzzlePieceIcon class="size-9 rounded-lg bg-blue-500/10 p-2 text-blue-500" />
              <div class="grow">
                <h2 class="font-semibold">{{ plugin.label }}</h2>
                <p class="text-xs text-zinc-500">
                  {{ zh ? '浏览器 · 内置' : 'Browser · Built in' }}
                </p>
              </div>
              <span
                class="rounded-full bg-emerald-500/10 px-2 py-1 text-xs text-emerald-600 dark:text-emerald-400"
                >{{ tr('active') }}</span
              >
            </div>
            <p class="text-zinc-600 dark:text-zinc-400">
              {{
                zh
                  ? '单击文件即可阅读，支持切换章节和调整字号。随应用更新。'
                  : 'Click a book to read, change chapters and adjust text size. Updated with the app.'
              }}
            </p>
          </article>
          <article v-for="row in rows" :key="row.id" class="panel flex flex-col gap-3">
            <div class="flex items-center gap-3">
              <PuzzlePieceIcon
                class="size-9 shrink-0 rounded-lg bg-blue-500/10 p-2 text-blue-500"
              />
              <div class="min-w-0 grow">
                <h2 class="break-words font-semibold">{{ row.label }}</h2>
                <p class="break-all text-xs text-zinc-500">
                  {{ zh ? '服务端' : 'Server' }} ·
                  {{ row.url.replace('https://', '') || tr('mounted') }}
                </p>
              </div>
              <span
                v-if="row.local"
                class="rounded-full px-2 py-1 text-xs"
                :class="
                  row.local.active
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'bg-zinc-500/15'
                "
                >{{
                  tr(row.local.broken ? 'failed' : row.local.active ? 'active' : 'inactive')
                }}</span
              >
            </div>
            <p class="grow break-words text-zinc-600 dark:text-zinc-400">
              {{ row.description || row.id }}
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <code
                class="mr-auto text-xs text-zinc-500"
                :title="row.local?.sha256 || row.sha256"
                >{{ (row.local?.sha256 || row.sha256).slice(0, 10) }}</code
              >
              <button
                v-if="row.id === 'smb' && row.local?.configurable"
                class="btn"
                :disabled="busy"
                @click="smbOpen = true"
              >
                {{ zh ? '配置连接' : 'Configure' }}
              </button>
              <button
                v-if="row.local?.downloaded"
                class="btn"
                :disabled="!catalog.enabled || busy"
                @click="promptChange({ action: 'uninstall', id: row.id })"
              >
                {{ tr(row.local.bundled ? 'revert' : 'uninstall') }}
              </button>
              <button
                v-if="row.local && !row.local.broken"
                class="btn"
                :disabled="!catalog.enabled || busy"
                @click="run({ action: row.local.active ? 'disable' : 'enable', id: row.id })"
              >
                {{ tr(row.local.active ? 'disable' : 'enable') }}
              </button>
              <button
                v-if="
                  row.commit && (!row.local || row.local.sha256 !== row.sha256 || row.local.broken)
                "
                class="btn primary"
                :disabled="!catalog.enabled || busy"
                @click="
                  promptChange({
                    action: 'install',
                    id: row.id,
                    url: row.url,
                    commit: row.commit,
                    sha256: row.sha256,
                  })
                "
              >
                {{ tr(row.local ? 'update' : 'install') }}
              </button>
            </div>
          </article>
        </div>
        <p v-if="!rows.length && !browsers.length" class="py-10 text-center text-zinc-500">
          {{ tr('empty') }}
        </p>
      </template>
    </template>
    <SmbSettings v-if="smbOpen" @close="smbOpen = false" />
    <ModalDialog :model-value="!!pending" @update:model-value="!busy && promptChange()">
      <template #title>{{ pending && tr(pending.action) }}</template>
      <form v-if="pending" class="space-y-4" @submit.prevent="run(pending)">
        <label v-if="pending.action === 'add'" class="block"
          >{{ tr('repo') }}
          <input
            v-model.trim="pending.url"
            required
            type="url"
            placeholder="https://github.com/owner/repository"
            class="field"
          />
        </label>
        <p v-else class="break-all">{{ pending.url }} {{ pending.id }}</p>
        <template v-if="pending.action === 'install'">
          <p class="rounded-lg bg-amber-500/10 p-3">{{ tr('trust') }}</p>
          <a
            :href="
              pending.url +
              (pending.url.startsWith('https://github.com/') ? '/blob/' : '/src/commit/') +
              pending.commit +
              '/' +
              pending.id +
              '.plugin.ts'
            "
            target="_blank"
            rel="noopener noreferrer"
            class="block break-all text-blue-500 underline"
            >{{ pending.id }}.plugin.ts · {{ pending.commit.slice(0, 10) }}</a
          >
          <code class="block break-all text-xs">SHA-256 {{ pending.sha256 }}</code>
        </template>
        <label v-if="needsToken" class="block"
          >{{ tr('token') }}
          <input v-model="token" type="password" autocomplete="off" class="field" />
        </label>
        <p v-if="error" role="alert" class="text-red-500">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" :disabled="busy" @click="promptChange()">
            {{ t('common.cancel') }}
          </button>
          <button class="btn primary" type="submit" :disabled="busy">
            {{ busy ? t('common.loadingEllipsis') : tr(pending.action) }}
          </button>
        </div>
      </form>
    </ModalDialog>
  </section>
</template>
<style scoped>
@reference "../../assets/base.css";
.btn {
  @apply inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-500/10 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-600;
}
.primary {
  @apply border-transparent bg-blue-600 text-white hover:bg-blue-500;
}
.panel {
  @apply min-w-0 rounded-xl border border-zinc-200 bg-white p-4 dark:border-white/10 dark:bg-zinc-900;
}
.field {
  @apply mt-2 block w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-600;
}
</style>
