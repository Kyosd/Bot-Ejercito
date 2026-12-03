// modules/personnel/state.js
"use strict";

// Estado efímero de filtros de panel por administrador (messageId/userId)
const panelFilters = new Map();

// Confirmaciones pendientes de baja (token -> { targetUserId, dischargeType, reason, actorId, expiresAt })
const pendingDischarges = new Map();

function getFilterState(key) {
    return panelFilters.get(key) || { page: 1, division: "ALL", rank: "ALL", search: "" };
}

function setFilterState(key, patch) {
    const prev = getFilterState(key);
    const next = { ...prev, ...patch };
    panelFilters.set(key, next);
    return next;
}

function createDischargeToken(data) {
    const now = Date.now();
    for (const [k, v] of pendingDischarges.entries()) {
        if (now > v.expiresAt) pendingDischarges.delete(k);
    }
    const token = `${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    pendingDischarges.set(token, { ...data, expiresAt: now + 10 * 60 * 1000 });
    return token;
}

function consumeDischargeToken(token) {
    const item = pendingDischarges.get(token);
    if (!item) return null;
    if (Date.now() > item.expiresAt) {
        pendingDischarges.delete(token);
        return null;
    }
    pendingDischarges.delete(token);
    return item;
}

module.exports = {
    getFilterState,
    setFilterState,
    createDischargeToken,
    consumeDischargeToken
};
