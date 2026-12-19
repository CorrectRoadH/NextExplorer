<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { FolderIcon, DocumentIcon, ArrowLeftIcon } from '@heroicons/vue/24/outline';
import { requestJson } from '@/api/http';

const emit = defineEmits<{ location: [label: string] }>();
const savedLabel = ref('');
const label = () => profile.value.share + ' · ' + profile.value.host;
function remember() {
  savedLabel.value = label();
  emit('location', savedLabel.value);
}
const { locale } = useI18n();
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en);
const defaults = () => ({ host: '', port: 445, share: '', user: '', domain: '' });
const profile = ref(defaults());
const password = ref('');
const busy = ref(false);
const savedProfile = ref('');
const saved = computed(() => !!savedProfile.value);
const error = ref('');
const message = ref('');
const path = ref<string[]>([]);
type Entry = { name: string; directory: boolean; size: number };
const entries = ref<Entry[]>();
const errors = computed<Record<string, string>>(() => ({
  invalid: tr('请检查服务器、端口、共享名和用户名。', 'Check the host, port, share and username.'),
  missing: tr('服务器未安装 rclone。', 'Install rclone on the server.'),
  denied: tr('登录失败或没有共享权限。', 'Sign-in failed or access was denied.'),
  share: tr('找不到共享或目录。', 'Share or directory not found.'),
  large: tr('目录过大，无法显示。', 'Directory too large to display.'),
  unreachable: tr(
    '无法连接，请检查 SMB 服务、地址和端口。',
    'Check the SMB service, address and port.'
  ),
}));
let timer: ReturnType<typeof setTimeout>;
let controller: AbortController | undefined;
function clear() {
  clearTimeout(timer);
  controller?.abort();
  controller = undefined;
  password.value = '';
  entries.value = undefined;
  path.value = [];
}
function close() {
  clear();
  busy.value = false;
  emit('location', savedLabel.value);
  error.value = '';
  message.value = tr(
    '连接已结束，请重新输入密码。',
    'Session ended. Enter your password to reconnect.'
  );
}
function touch() {
  clearTimeout(timer);
  timer = setTimeout(close, 300000);
}
function edit() {
  error.value = '';
  message.value = '';
  touch();
}
function disconnect() {
  emit('location', savedLabel.value);
  entries.value = undefined;
  path.value = [];
  password.value = '';
  edit();
}
async function run(action: 'load' | 'save' | 'forget' | 'list', next: string[] = []) {
  if (busy.value) return;
  edit();
  busy.value = true;
  const current = new AbortController();
  controller = current;
  try {
    const response = await requestJson('/api/plugins/smb/settings', {
      method: 'POST',
      signal: current.signal,
      suppressErrorHandler: true,
      body: JSON.stringify({
        action,
        profile: action === 'save' || action === 'list' ? profile.value : undefined,
        ...(action === 'list' ? { password: password.value, path: next } : {}),
      }),
    });
    if (current.signal.aborted) return;
    if (response.error) {
      error.value = errors.value[response.error] || errors.value.unreachable;
      return;
    }
    if (action === 'load' && response.profile) {
      profile.value = response.profile;
      savedProfile.value = JSON.stringify(profile.value);
      remember();
    }
    if (action === 'forget') {
      profile.value = defaults();
      password.value = '';
      savedProfile.value = '';
      savedLabel.value = '';
      emit('location', '');
      message.value = tr('已移除配置。', 'Profile removed.');
    }
    if (action === 'save') {
      savedProfile.value = JSON.stringify(profile.value);
      remember();
      message.value = tr('已保存，未保存密码。', 'Saved without password.');
    }
    if (action === 'list') {
      emit('location', label());
      path.value = next;
      entries.value = response.entries.sort(
        (a: Entry, b: Entry) =>
          Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name)
      );
    }
  } catch {
    if (!current.signal.aborted)
      error.value = tr('请求失败，请检查插件状态。', 'Request failed. Check the plugin status.');
  } finally {
    if (controller === current) busy.value = false;
  }
}
onMounted(() => {
  window.addEventListener('pagehide', close);
  run('load');
});
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', close);
  clear();
  emit('location', savedLabel.value);
});
</script>
<template>
  <div class="mt-5">
    <h1 class="mb-5 text-xl font-semibold">{{ tr('远程 SMB 连接', 'Remote SMB connection') }}</h1>
    <form v-if="!entries" class="space-y-4" @submit.prevent="run('list')" @input="edit">
      <fieldset class="space-y-4" :disabled="busy">
        <div class="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
          <label
            >{{ tr('服务器地址', 'Server')
            }}<input
              v-model.trim="profile.host"
              required
              autocomplete="off"
              placeholder="nas.example.com"
              @input="password = ''"
          /></label>
          <label
            >{{ tr('端口', 'Port')
            }}<input
              v-model.number="profile.port"
              type="number"
              min="1"
              max="65535"
              required
              @input="password = ''"
          /></label>
        </div>
        <label
          >{{ tr('共享名称', 'Share name')
          }}<input v-model.trim="profile.share" required placeholder="Books"
        /></label>
        <div class="grid grid-cols-2 gap-3">
          <label
            >{{ tr('用户名', 'Username')
            }}<input v-model.trim="profile.user" required autocomplete="off"
          /></label>
          <label
            >{{ tr('域（可选）', 'Domain (optional)')
            }}<input v-model.trim="profile.domain" placeholder="WORKGROUP"
          /></label>
        </div>
        <label
          >{{ tr('密码', 'Password')
          }}<input
            v-model="password"
            required
            type="password"
            autocomplete="off"
            :placeholder="tr('连接时输入', 'Required to connect')"
        /></label>
        <p class="text-xs text-zinc-500">
          {{
            tr(
              '由服务器连接远程共享。只保存连接参数，保存后共享会保留在左栏。密码在离开页面或闲置 5 分钟后清空。',
              'The server connects to the share. Save a profile to keep its shortcut in Locations. Passwords are not saved and are cleared on leaving this page or after 5 minutes of inactivity.'
            )
          }}
        </p>
        <div class="flex flex-wrap items-center justify-end gap-2">
          <button v-if="saved" type="button" class="mr-auto text-red-600" @click="run('forget')">
            {{ tr('移除配置', 'Forget') }}
          </button>
          <button type="button" class="border border-zinc-400/40" @click="run('save')">
            {{ tr('保存配置', 'Save profile') }}
          </button>
          <button type="submit" :disabled="!password" class="bg-blue-600 text-white">
            {{ tr('连接并浏览', 'Connect and browse') }}
          </button>
        </div>
      </fieldset>
    </form>
    <div v-else @pointerdown="touch" @keydown="touch">
      <div class="flex flex-wrap items-center gap-2">
        <button
          :disabled="busy"
          @click="path.length ? run('list', path.slice(0, -1)) : disconnect()"
        >
          <ArrowLeftIcon class="size-4" /><span class="sr-only">{{ tr('返回', 'Back') }}</span>
        </button>
        <strong class="min-w-0 grow break-all">{{ [profile.share, ...path].join(' / ') }}</strong>
        <button :disabled="busy" @click="run('list', path)">{{ tr('刷新', 'Refresh') }}</button>
        <button
          v-if="JSON.stringify(profile) !== savedProfile"
          :disabled="busy"
          @click="run('save')"
        >
          {{ tr('保存配置', 'Save profile') }}
        </button>
        <button :disabled="busy" @click="disconnect">{{ tr('断开', 'Disconnect') }}</button>
      </div>
      <p class="my-2 text-xs text-zinc-500">
        {{ profile.host }} · {{ tr('只读浏览', 'Read-only browsing') }}
      </p>
      <div class="max-h-[65vh] overflow-auto divide-y divide-zinc-400/20" @scroll="touch">
        <button
          v-for="entry in entries"
          :key="entry.name"
          class="flex w-full items-center gap-2 text-left enabled:hover:bg-blue-500/10"
          :disabled="busy || !entry.directory"
          @click="run('list', [...path, entry.name])"
        >
          <FolderIcon v-if="entry.directory" class="size-5 shrink-0 text-blue-500" /><DocumentIcon
            v-else
            class="size-5 shrink-0 text-zinc-400"
          />
          <span class="grow break-all">{{ entry.name }}</span><span
            v-if="!entry.directory"
            class="shrink-0 text-xs text-zinc-500"
            >{{ entry.size.toLocaleString() }} B</span
          >
        </button>
        <p v-if="!entries.length" class="py-6 text-center text-zinc-500">
          {{ tr('空目录', 'Empty directory') }}
        </p>
      </div>
    </div>
    <p v-if="busy || message" role="status" class="mt-3">
      {{ busy ? tr('处理中…', 'Working…') : message }}
    </p>
    <p v-if="error" role="alert" class="mt-3 text-red-500">{{ error }}</p>
  </div>
</template>
<style scoped>
label {
  display: grid;
  gap: 0.35rem;
  min-width: 0;
  font-weight: 500;
}
input {
  min-width: 0;
  width: 100%;
  padding: 0.55rem 0.7rem;
  border: 1px solid #8886;
  border-radius: 0.5rem;
  background: transparent;
  font-weight: 400;
}
button {
  border-radius: 0.5rem;
  padding: 0.5rem 0.75rem;
}
form button:disabled {
  opacity: 0.5;
}
</style>
