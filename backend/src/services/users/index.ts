// Main entry point for users service
// Re-exports all functions from individual modules

const queries = require('./queries.ts');
const localAuth = require('./localAuth.ts');
const oidcAuth = require('./oidcAuth.ts');
const requestUser = require('./requestUser.ts');
const management = require('./management.ts');
const twoFactor = require('./twoFactor.ts');

module.exports = {
  // User queries
  countUsers: queries.countUsers,
  countAdmins: queries.countAdmins,
  getById: queries.getById,
  getByEmail: queries.getByEmail,
  getUserAuthMethods: queries.getUserAuthMethods,

  // Local authentication
  createLocalUser: localAuth.createLocalUser,
  attemptLocalLogin: localAuth.attemptLocalLogin,
  changeLocalPassword: localAuth.changeLocalPassword,
  setLocalPasswordAdmin: localAuth.setLocalPasswordAdmin,
  addLocalPassword: localAuth.addLocalPassword,
  verifyLocalPassword: localAuth.verifyLocalPassword,

  // A second factor on a local account
  beginTwoFactorEnrolment: twoFactor.beginEnrolment,
  confirmTwoFactorEnrolment: twoFactor.confirmEnrolment,
  disableTwoFactor: twoFactor.disableTwoFactor,
  replaceRecoveryCodes: twoFactor.replaceRecoveryCodes,
  twoFactorRequired: twoFactor.twoFactorRequired,
  twoFactorStatus: twoFactor.twoFactorStatus,
  verifySecondFactor: twoFactor.verifySecondFactor,

  // OIDC authentication
  getOrCreateOidcUser: oidcAuth.getOrCreateOidcUser,
  rolesFromClaimsAreAuthoritative: oidcAuth.rolesFromClaimsAreAuthoritative,
  deriveRolesFromClaims: oidcAuth.deriveRolesFromClaims,

  // Request user handling
  getRequestUser: requestUser.getRequestUser,

  // User management
  listUsers: management.listUsers,
  listShareableUsers: management.listShareableUsers,
  updateUserRoles: management.updateUserRoles,
  updateUserProfile: management.updateUserProfile,
  deleteUser: management.deleteUser,

  // Backward compatibility (deprecated)
  countLocalUsers: queries.countUsers,
  getByUsername: queries.getByEmail,
};
