// core/permissions/index.js
"use strict";

const permissionManager = require("./permissionManager");
const permissionMiddleware = require("./permissionMiddleware");
const { CATEGORIES, DEFAULT_PERMISSIONS } = require("./permissionDefaults");

module.exports = {
    permissionManager,
    permissionMiddleware,
    CATEGORIES,
    DEFAULT_PERMISSIONS,

    // Atajos de utilidad directa
    canExecute: (member, featureKey, context) => permissionManager.canExecute(member, featureKey, context),
    checkPermission: (member, featureKey, context) => permissionManager.checkPermission(member, featureKey, context),
    guardInteraction: (interaction, featureKey, context) => permissionMiddleware.guardInteraction(interaction, featureKey, context)
};
