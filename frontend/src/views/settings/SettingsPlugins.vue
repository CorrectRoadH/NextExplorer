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
import { settingsPage } from '@/plugins/settings';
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
const sourceFilter = ref('all');
const sourceName = (url: string) => (url ? url.replace('https://', '') : tr('mounted'));
const sourceOptions = computed(() => {
  const urls = new Set(catalog.value?.sources.map((s) => s.url));
  for (const plugin of catalog.value?.installed ?? []) urls.add(plugin.url);
  return [...urls];
});

const browsers = computed(() =>
  ['all', 'browser'].includes(sourceFilter.value)
    ? bundledPreviews.filter((p) =>
        (p.label + ' ' + p.id).toLowerCase().includes(query.value.trim().toLowerCase())
      )
    : []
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
        (sourceFilter.value === 'all' || p.url === sourceFilter.value) &&
        (tab.value !== 'installed' || p.local) &&
        [p.label, p.id, p.description, p.url]
          .join(' ')
          .toLowerCase()
          .includes(query.value.trim().toLowerCase())
    );
});
const failedSources = ref<string[]>([]);
const checked = ref(false);
const updates = computed(
  () =>
    catalog.value?.sources.flatMap((source) =>
      source.plugins.filter((entry) =>
        catalog.value?.installed.some(
          (local) =>
            local.url === source.url && local.id === entry.id && local.sha256 !== entry.sha256
        )
      )
    ) ?? []
);
async function checkUpdates() {
  if (busy.value || !catalog.value?.enabled) return;
  busy.value = true;
  checked.value = false;
  error.value = '';
  failedSources.value = [];
  try {
    for (const { url } of catalog.value.sources) {
      try {
        catalog.value = await requestJson(endpoint + '/manage', {
          method: 'POST',
          body: JSON.stringify({ action: 'refresh', url, trusted: false }),
          suppressErrorHandler: true,
        });
      } catch {
        failedSources.value.push(url);
      }
    }
    checked.value = true;
  } finally {
    busy.value = false;
  }
}
const access = ref<'anonymous' | 'offered' | 'authorizedRetry'>('anonymous');
const authorizing = computed(() => access.value === 'authorizedRetry');
function openSourceAccess() {
  tab.value = 'sources';
  access.value = 'authorizedRetry';
}
function promptChange(change?: Change) {
  access.value = 'anonymous';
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
        ...(authorizing.value && token.value.trim() ? { token: token.value.trim() } : {}),
        trusted: change.action === 'install',
      });
    token.value = '';
    if (!authorizing.value) access.value = 'anonymous';
    catalog.value = await requestJson(endpoint + (change ? '/manage' : ''), {
      method: change ? 'POST' : 'GET',
      body,
      suppressErrorHandler: true,
    });
    if (change) {
      if (['add', 'remove', 'refresh'].includes(change.action)) {
        checked.value = false;
        failedSources.value = failedSources.value.filter((url) => url !== change.url);
      }
      window.dispatchEvent(new Event('plugins-changed'));
      const returnToMarket = authorizing.value && change.action === 'install';
      promptChange();
      if (change.action === 'remove' && sourceFilter.value === change.url)
        sourceFilter.value = 'all';
      if (returnToMarket) tab.value = 'marketplace';
      if (change.action === 'add') {
        sourceFilter.value = catalog.value.sources.at(-1)?.url ?? 'all';
        tab.value = 'marketplace';
        query.value = '';
      }
    }
  } catch (e) {
    if (change?.action === 'refresh') pending.value = change;
    if (change && (e as { code?: string }).code === 'PLUGIN_SOURCE_ACCESS') {
      pending.value = change;
      if (!authorizing.value) access.value = 'offered';
    } else {
      access.value = 'anonymous';
    }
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
      <h1 class="grow text-xl font-semibold">{{ t('settings.categories.plugins') }}</h1>
      <button
        v-if="catalog?.enabled && catalog.sources.length"
        class="btn"
        :disabled="busy"
        @click="checkUpdates"
      >
        <ArrowPathIcon class="size-4" />{{ zh ? '检查更新' : 'Check for updates' }}
      </button>
      <button
        v-if="catalog?.enabled"
        :disabled="busy"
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
          sourceFilter = 'all';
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
      <div
        v-if="failedSources.length"
        role="alert"
        class="mb-3 break-all rounded-lg bg-amber-500/10 p-3"
      >
        {{
          zh
            ? '以下来源检查失败，仍显示缓存。请到来源页重试。'
            : 'Showing cached results for unavailable sources. Retry in Sources.'
        }}
        <p v-for="url in failedSources" :key="url">{{ sourceName(url) }}</p>
      </div>
      <button
        v-if="updates.length"
        class="mb-4 text-left text-blue-500"
        @click="
          tab = 'installed';
          query = '';
          sourceFilter = 'all';
        "
      >
        {{ zh ? '可更新' : 'Updates available' }} ({{ updates.length }}) ·
        {{ updates.map((item) => item.label).join(', ') }}
      </button>
      <p v-else-if="checked && !failedSources.length" role="status" class="mb-4 text-zinc-500">
        {{ zh ? '未发现插件更新' : 'No plugin updates found' }}
      </p>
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
              {{ source.plugins.length }} · {{ source.commit?.slice(0, 10) || tr('mounted') }}
            </p>
          </div>
          <button
            class="btn"
            @click="
              sourceFilter = source.url;
              query = '';
              tab = 'marketplace';
            "
          >
            {{ tr('marketplace') }}
          </button>
          <button
            class="btn"
            :disabled="!catalog.enabled || busy"
            @click="run({ action: 'refresh', url: source.url })"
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
        <div class="mb-4 flex flex-wrap gap-2">
          <label
            class="flex min-w-0 flex-1 basis-56 items-center gap-2 rounded-lg border border-zinc-300 px-3 dark:border-white/15"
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
          <select
            v-model="sourceFilter"
            :aria-label="tr('sources')"
            class="min-w-0 max-w-full truncate rounded-lg border border-zinc-300 bg-white px-3 py-2 sm:max-w-72 dark:border-white/15 dark:bg-zinc-900"
          >
            <option value="all">{{ tr('allSources') }}</option>
            <option value="browser">{{ tr('builtIn') }}</option>
            <option v-for="url in sourceOptions" :key="url" :value="url">
              {{ sourceName(url) }}
            </option>
          </select>
        </div>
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
                  <button
                    class="text-left text-blue-600 hover:underline dark:text-blue-400"
                    @click="sourceFilter = row.url"
                  >
                    {{ sourceName(row.url) }}
                  </button>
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
              <code v-if="row.local?.commit" class="mt-2 block text-xs"
                >{{ row.local.commit.slice(0, 10)
                }}<template v-if="row.local.sha256 !== row.sha256">
                  → {{ row.commit.slice(0, 10) }}</template
                ></code
              >
            </p>
            <div class="flex flex-wrap items-center justify-end gap-2">
              <button
                v-if="settingsPage(row.local)"
                class="btn"
                :disabled="busy"
                @click="$router.push('/settings/plugins/' + row.id)"
              >
                {{ zh ? '设置' : 'Settings' }}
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

    <ModalDialog :model-value="!!pending" @update:model-value="!busy && promptChange()">
      <template #title>{{ authorizing ? tr('access') : pending && tr(pending.action) }}</template>
      <form v-if="pending" class="space-y-4" @submit.prevent="run(pending)">
        <label v-if="pending.action === 'add' && !authorizing" class="block"
          >{{ tr('repo') }}
          <input
            v-model.trim="pending.url"
            :disabled="busy"
            @input="
              access = 'anonymous';
              error = '';
            "
            required
            type="url"
            placeholder="https://github.com/owner/repository"
            class="field"
          />
        </label>
        <div v-else class="break-all">
          <p v-if="pending.id" class="font-semibold">{{ pending.id }}</p>
          <p class="text-zinc-600 dark:text-zinc-400">{{ pending.url }}</p>
        </div>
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
            >{{ pending.id }}.plugin.ts</a
          >
          <details>
            <summary class="cursor-pointer text-zinc-600 dark:text-zinc-400">
              {{ tr('revision') }}
            </summary>
            <code class="mt-2 block break-all text-xs">{{ pending.commit }}</code>
            <code class="mt-2 block break-all text-xs">SHA-256 {{ pending.sha256 }}</code>
          </details>
        </template>
        <label v-if="authorizing" class="block"
          >{{ tr('token') }}
          <input
            v-model="token"
            type="password"
            required
            :disabled="busy"
            autocomplete="off"
            data-1p-ignore
            data-lpignore="true"
            class="field"
          />
        </label>
        <p v-if="error" role="alert" class="text-red-500">{{ error }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" class="btn" :disabled="busy" @click="promptChange()">
            {{ t('common.cancel') }}
          </button>
          <button
            v-if="access === 'offered'"
            type="button"
            class="btn"
            :disabled="busy"
            @click="openSourceAccess"
          >
            {{ tr('access') }}
          </button>
          <button
            class="btn primary"
            type="submit"
            :disabled="busy || (authorizing && !token.trim())"
          >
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
