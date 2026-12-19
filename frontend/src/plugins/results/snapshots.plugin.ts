import SnapshotBrowser from '@/components/SnapshotBrowser.vue';
import type { ResultPlugin } from './index';
export default {
  id: 'snapshots',
  component: SnapshotBrowser,
  props(result, navigate) {
    if (Array.isArray(result.snapshots)) return { snapshots: result.snapshots, navigate };
  },
} satisfies ResultPlugin;
