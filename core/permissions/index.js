// core/permissions/index.js
"use strict";

const permissionManager = require("./permissionManager");
const permissionMiddleware = require("./permissionMiddleware");
const { diagnoseDiscordVisibility } = require("./discordDiagnostics");
const {
    CATEGORIES,
    PUBLIC_FEATURES,
    DEFAULT_PERMISSIONS,
    DEFAULTS_MAP,
    resolveCanonicalKey
} = require("./permissionDefaults");

module.exports = {
    permissionManager,
    permissionMiddleware,
    diagnoseDiscordVisibility,
    CATEGORIES,
    PUBLIC_FEATURES,
    DEFAULT_PERMISSIONS,
    DEFAULTS_MAP,
    resolveCanonicalKey,

    // Atajos de utilidad directa
    canExecute: (member, featureKey, context) => permissionManager.canExecute(member, featureKey, context),
    checkPermission: (member, featureKey, context) => permissionManager.checkPermission(member, featureKey, context),
    guardInteraction: (interaction, featureKey, context) => permissionMiddleware.guardInteraction(interaction, featureKey, context)
};
