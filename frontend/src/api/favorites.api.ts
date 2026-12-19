// /api/favorites.api.ts

import { requestJson, normalizePath } from './http';

async function fetchFavorites() {
  return requestJson('/api/favorites', { method: 'GET' });
}

async function addFavorite(
  path,
  { label, icon, color }: { label?: string; icon?: any; color?: any } = {}
) {
  const normalizedPath = normalizePath(path || '');
  return requestJson('/api/favorites', {
    method: 'POST',
    body: JSON.stringify({
      path: normalizedPath,
      label,
      icon,
      color,
    }),
  });
}

async function updateFavorite(
  id,
  { label, icon, color, position }: { label?: string; icon?: any; color?: any; position?: any } = {}
) {
  return requestJson(`/api/favorites/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      label,
      icon,
      color,
      position,
    }),
  });
}

async function reorderFavorites(order) {
  return requestJson('/api/favorites/reorder', {
    method: 'PATCH',
    body: JSON.stringify({
      order,
    }),
  });
}

async function removeFavorite(path) {
  const normalizedPath = normalizePath(path || '');
  return requestJson('/api/favorites', {
    method: 'DELETE',
    body: JSON.stringify({
      path: normalizedPath,
    }),
  });
}

export { fetchFavorites, addFavorite, updateFavorite, reorderFavorites, removeFavorite };
