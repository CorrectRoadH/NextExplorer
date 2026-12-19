const authRoutes = require('./auth.ts');
const uploadRoutes = require('./upload.ts');
const fileRoutes = require('./files/index.ts');
const browseRoutes = require('./browse.ts');
const thumbnailRoutes = require('./thumbnails.ts');
const editorRoutes = require('./editor.ts');
const volumeRoutes = require('./volumes.ts');
const usageRoutes = require('./usage.ts');
const folderSizeRoutes = require('./folderSize.ts');
const favoritesRoutes = require('./favorites.ts');
const settingsRoutes = require('./settings.ts');
const searchRoutes = require('./search.ts');
const usersRoutes = require('./users.ts');
const metadataRoutes = require('./metadata.ts');
const onlyofficeRoutes = require('./onlyoffice.ts');
const collaboraRoutes = require('./collabora.ts');
const featuresRoutes = require('./features.ts');
const terminalRoutes = require('./terminal.ts');
const permissionsRoutes = require('./permissions.ts');
const sharesRoutes = require('./shares.ts');
const zipRoutes = require('./zip.ts');
const archiveRoutes = require('./archive.ts');
const userVolumesRoutes = require('./userVolumes.ts');
const trashRoutes = require('./trash.ts');
const versionsRoutes = require('./versions.ts');
const versionsAdminRoutes = require('./versionsAdmin.ts');
const activityRoutes = require('./activity.ts');
const capabilitiesRoutes = require('./capabilities.ts');
const openapiRoutes = require('./openapi.ts');
const { onlyoffice, collabora } = require('../config/index.ts');

const registerRoutes = (app) => {
  // Health endpoints (no /api prefix, unauthenticated)

  app.use('/api/auth', authRoutes);
  app.use('/api/plugins', require('./plugins.ts'));
  app.use('/api', uploadRoutes);
  app.use('/api', fileRoutes);
  app.use('/api', browseRoutes);
  app.use('/api', editorRoutes);
  app.use('/api', volumeRoutes);
  app.use('/api', usageRoutes);
  app.use('/api', folderSizeRoutes);
  app.use('/api', favoritesRoutes);
  app.use('/api', settingsRoutes);
  app.use('/api', thumbnailRoutes);
  app.use('/api', searchRoutes);
  app.use('/api', usersRoutes);
  app.use('/api', metadataRoutes);
  app.use('/api', permissionsRoutes);
  app.use('/api', zipRoutes);
  app.use('/api', archiveRoutes);
  app.use('/api', trashRoutes);
  // Before the per-file routes: `/versions/admin/…` must not be read as a
  // version id with a suffix.
  app.use('/api', versionsAdminRoutes);
  app.use('/api', versionsRoutes);
  app.use('/api', activityRoutes);
  app.use('/api', capabilitiesRoutes);
  // User volumes management (admin only, requires USER_VOLUMES feature)
  app.use('/api', userVolumesRoutes);
  // Share routes (supports guest sessions)
  app.use('/api/shares', sharesRoutes);
  app.use('/api/share', sharesRoutes);
  // Public features endpoint (always available)
  app.use('/api', featuresRoutes);
  // The API's own description, also answered to anybody
  app.use('/api', openapiRoutes);
  // Admin-only terminal session endpoint
  app.use('/api', terminalRoutes);
  // Mount ONLYOFFICE routes only when configured
  if (onlyoffice && onlyoffice.serverUrl) {
    app.use('/api', onlyofficeRoutes);
  }

  // Mount Collabora routes only when configured
  if (collabora && collabora.url && collabora.secret) {
    app.use('/api', collaboraRoutes);
  }
};

module.exports = registerRoutes;
