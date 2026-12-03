// core/permissions/permissionManager.js
"use strict";

const coreConfig = require("../config");
const {
    CATEGORIES,
    PUBLIC_FEATURES,
    DEFAULT_PERMISSIONS,
    DEFAULTS_MAP,
    ALIAS_TO_CANONICAL,
    resolveCanonicalKey
} = require("./permissionDefaults");

const CACHE_TTL_MS = 10000;

function parseJsonArray(raw) {
    if (Array.isArray(raw)) {
        return raw.map(v => String(v || "").trim()).filter(Boolean);
    }
    if (!raw || typeof raw !== "string") return [];
    try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.map(v => String(v || "").trim()).filter(Boolean);
    } catch (_) {
        return [];
    }
}

function uniqueStrings(arr) {
    return Array.from(new Set((arr || []).map(v => String(v || "").trim()).filter(Boolean)));
}

function normalizeCategory(rawCategory, fallback = CATEGORIES.ROLE_SCOPED) {
    const val = String(rawCategory || "").trim().toUpperCase();
    if (val === CATEGORIES.OPEN || val === "GENERAL_PUBLIC" || val === "TROOP_OPEN" || val === "INSTITUTIONAL") {
        return CATEGORIES.OPEN;
    }
    if (val === CATEGORIES.ADMIN_RESTRICTED) {
        return CATEGORIES.ADMIN_RESTRICTED;
    }
    if (val === CATEGORIES.ROLE_SCOPED) {
        return CATEGORIES.ROLE_SCOPED;
    }
    return fallback;
}

function extractMemberRoleIds(memberOrUser, guild = null) {
    if (!memberOrUser) return [];
    const guildId = guild?.id || memberOrUser?.guild?.id || null;
    const ids = [];

    if (memberOrUser.roles?.cache) {
        for (const id of memberOrUser.roles.cache.keys()) {
            ids.push(String(id));
        }
    } else if (Array.isArray(memberOrUser.roles)) {
        for (const r of memberOrUser.roles) {
            ids.push(String(typeof r === "object" ? r?.id : r));
        }
    }

    if (Array.isArray(memberOrUser._roles)) {
        for (const id of memberOrUser._roles) {
            ids.push(String(id));
        }
    }

    return uniqueStrings(ids).filter(id => id && id !== guildId);
}

class PermissionManager {
    constructor() {
        this.bot = null;
        this.db = null;
        this.cache = new Map(); // canonicalKey -> config obj
        this.roleCommands = new Map(); // roleId -> Set<canonicalKey>
        this.userCommands = new Map(); // userId -> Set<canonicalKey>
        this.commandRoles = new Map(); // canonicalKey -> Set<roleId>
        this.commandUsers = new Map(); // canonicalKey -> Set<userId>
        this.initialized = false;
        this.lastLoadedAt = 0;
        this._reloadPromise = null;
    }

    async init(bot) {
        this.bot = bot;
        this.db = bot.db;
        await this._syncAndMigrateDefaults();
        await this.reloadCache();
        this.initialized = true;
        console.log(`[PERMISSIONS V2] Sistema unificado inicializado (${this.cache.size} comandos/capacidades).`);
    }

    /**
     * Sincroniza los comandos canónicos y migra/fusiona roles y usuarios de claves legadas sin perder nada.
     */
    async _syncAndMigrateDefaults() {
        if (!this.db) return;
        const now = Date.now();

        const existingRows = await this.db.all("SELECT * FROM permissions_config").catch(() => []);
        const roleGrantRows = await this.db.all("SELECT role_id, command_key FROM role_command_permissions").catch(() => []);
        const userGrantRows = await this.db.all("SELECT user_id, command_key FROM user_command_permissions").catch(() => []);

        const mergedRoles = new Map(); // canonicalKey -> Set<roleId>
        const mergedUsers = new Map(); // canonicalKey -> Set<userId>
        const existingCanonical = new Map();

        const addRoleToMap = (canon, roleId) => {
            const clean = String(roleId || "").trim();
            if (!canon || !clean) return;
            if (!mergedRoles.has(canon)) mergedRoles.set(canon, new Set());
            mergedRoles.get(canon).add(clean);
        };

        const addUserToMap = (canon, userId) => {
            const clean = String(userId || "").trim();
            if (!canon || !clean) return;
            if (!mergedUsers.has(canon)) mergedUsers.set(canon, new Set());
            mergedUsers.get(canon).add(clean);
        };

        // 1. Recolectar permisos existentes en permissions_config (canónicos + legados)
        for (const row of existingRows) {
            const canon = resolveCanonicalKey(row.feature_key);
            if (!DEFAULTS_MAP.has(canon)) continue;

            if (row.feature_key === canon) {
                existingCanonical.set(canon, row);
            }

            for (const rId of parseJsonArray(row.allowed_roles)) {
                addRoleToMap(canon, rId);
            }
            for (const uId of parseJsonArray(row.allowed_users)) {
                addUserToMap(canon, uId);
            }
        }

        // 2. Recolectar también de tablas relacionales V2
        for (const row of roleGrantRows) {
            const canon = resolveCanonicalKey(row.command_key);
            if (DEFAULTS_MAP.has(canon)) {
                addRoleToMap(canon, row.role_id);
            }
        }
        for (const row of userGrantRows) {
            const canon = resolveCanonicalKey(row.command_key);
            if (DEFAULTS_MAP.has(canon)) {
                addUserToMap(canon, row.user_id);
            }
        }

        // 3. Upsert limpio de las 18 entradas canónicas
        for (const def of DEFAULT_PERMISSIONS) {
            const canon = def.feature_key;
            const prev = existingCanonical.get(canon);
            const roles = Array.from(mergedRoles.get(canon) || def.allowed_roles || []);
            const users = Array.from(mergedUsers.get(canon) || def.allowed_users || []);
            const category = prev ? normalizeCategory(prev.category, def.category) : def.category;
            const enabled = prev ? (Number(prev.enabled) === 0 ? 0 : 1) : (def.enabled ?? 1);

            if (!prev) {
                await this.db.run(
                    `INSERT INTO permissions_config
                     (feature_key, module_name, name, description, category, allowed_roles, allowed_users, require_institutional_role, enabled, updated_by, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
                    [
                        canon,
                        def.module_name,
                        def.name,
                        def.description,
                        category,
                        JSON.stringify(roles),
                        JSON.stringify(users),
                        enabled,
                        "SYSTEM_V2",
                        now
                    ]
                );
            } else {
                await this.db.run(
                    `UPDATE permissions_config
                     SET module_name = ?, name = ?, description = ?, category = ?, allowed_roles = ?, allowed_users = ?, require_institutional_role = 0, enabled = ?, updated_at = ?
                     WHERE feature_key = ?`,
                    [
                        def.module_name,
                        def.name,
                        def.description,
                        category,
                        JSON.stringify(roles),
                        JSON.stringify(users),
                        enabled,
                        now,
                        canon
                    ]
                );
            }

            // Sincronizar tablas relacionales para este comando canónico
            for (const roleId of roles) {
                await this._insertRelationalRoleGrant(roleId, canon, "MIGRATION_V2", now);
            }
            for (const userId of users) {
                await this._insertRelationalUserGrant(userId, canon, "MIGRATION_V2", now);
            }
        }

        // 4. Eliminar filas fragmentadas obsoletas que ya fueron fusionadas a su clave canónica
        for (const row of existingRows) {
            if (!DEFAULTS_MAP.has(row.feature_key) && ALIAS_TO_CANONICAL.has(row.feature_key)) {
                await this.db.run("DELETE FROM permissions_config WHERE feature_key = ?", [row.feature_key]).catch(() => null);
            }
        }
    }

    async _insertRelationalRoleGrant(roleId, canonicalKey, actorId = "SYSTEM", timestamp = Date.now()) {
        if (!this.db) return;
        const cleanRole = String(roleId || "").trim();
        const cleanKey = resolveCanonicalKey(canonicalKey);
        if (!cleanRole || !cleanKey) return;
        if (this.db.type === "postgres") {
            await this.db.run(
                `INSERT INTO role_command_permissions (role_id, command_key, granted_by, granted_at)
                 VALUES (?, ?, ?, ?)
                 ON CONFLICT (role_id, command_key) DO NOTHING`,
                [cleanRole, cleanKey, actorId, timestamp]
            ).catch(() => null);
        } else {
            await this.db.run(
                `INSERT OR IGNORE INTO role_command_permissions (role_id, command_key, granted_by, granted_at)
                 VALUES (?, ?, ?, ?)`,
                [cleanRole, cleanKey, actorId, timestamp]
            ).catch(() => null);
        }
    }

    async _insertRelationalUserGrant(userId, canonicalKey, actorId = "SYSTEM", timestamp = Date.now()) {
        if (!this.db) return;
        const cleanUser = String(userId || "").trim();
        const cleanKey = resolveCanonicalKey(canonicalKey);
        if (!cleanUser || !cleanKey) return;
        if (this.db.type === "postgres") {
            await this.db.run(
                `INSERT INTO user_command_permissions (user_id, command_key, granted_by, granted_at)
                 VALUES (?, ?, ?, ?)
                 ON CONFLICT (user_id, command_key) DO NOTHING`,
                [cleanUser, cleanKey, actorId, timestamp]
            ).catch(() => null);
        } else {
            await this.db.run(
                `INSERT OR IGNORE INTO user_command_permissions (user_id, command_key, granted_by, granted_at)
                 VALUES (?, ?, ?, ?)`,
                [cleanUser, cleanKey, actorId, timestamp]
            ).catch(() => null);
        }
    }

    async reloadCache() {
        if (!this.db) return this.cache;
        if (this._reloadPromise) return this._reloadPromise;

        this._reloadPromise = (async () => {
            try {
                const rows = await this.db.all("SELECT * FROM permissions_config ORDER BY module_name ASC, feature_key ASC");
                const roleGrantRows = await this.db.all("SELECT role_id, command_key FROM role_command_permissions").catch(() => []);
                const userGrantRows = await this.db.all("SELECT user_id, command_key FROM user_command_permissions").catch(() => []);

                const nextCache = new Map();
                const nextRoleCommands = new Map();
                const nextUserCommands = new Map();
                const nextCommandRoles = new Map();
                const nextCommandUsers = new Map();

                const addRoleGrant = (roleId, canon) => {
                    const r = String(roleId || "").trim();
                    const c = resolveCanonicalKey(canon);
                    if (!r || !c) return;
                    if (!nextRoleCommands.has(r)) nextRoleCommands.set(r, new Set());
                    nextRoleCommands.get(r).add(c);
                    if (!nextCommandRoles.has(c)) nextCommandRoles.set(c, new Set());
                    nextCommandRoles.get(c).add(r);
                };

                const addUserGrant = (userId, canon) => {
                    const u = String(userId || "").trim();
                    const c = resolveCanonicalKey(canon);
                    if (!u || !c) return;
                    if (!nextUserCommands.has(u)) nextUserCommands.set(u, new Set());
                    nextUserCommands.get(u).add(c);
                    if (!nextCommandUsers.has(c)) nextCommandUsers.set(c, new Set());
                    nextCommandUsers.get(c).add(u);
                };

                // Sembrar con definiciones por defecto por si la BD está parcial
                for (const def of DEFAULT_PERMISSIONS) {
                    nextCache.set(def.feature_key, {
                        feature_key: def.feature_key,
                        module_name: def.module_name,
                        name: def.name,
                        description: def.description,
                        category: def.category,
                        allowed_roles: [],
                        allowed_users: [],
                        require_institutional_role: 0,
                        enabled: def.enabled ?? 1,
                        updated_by: "DEFAULT",
                        updated_at: 0
                    });
                }

                for (const row of rows) {
                    const canon = resolveCanonicalKey(row.feature_key);
                    const def = DEFAULTS_MAP.get(canon);
                    const roles = parseJsonArray(row.allowed_roles);
                    const users = parseJsonArray(row.allowed_users);

                    for (const r of roles) addRoleGrant(r, canon);
                    for (const u of users) addUserGrant(u, canon);

                    nextCache.set(canon, {
                        feature_key: canon,
                        module_name: def?.module_name || row.module_name,
                        name: def?.name || row.name,
                        description: def?.description || row.description || "",
                        category: normalizeCategory(row.category, def?.category || CATEGORIES.ROLE_SCOPED),
                        allowed_roles: roles,
                        allowed_users: users,
                        require_institutional_role: 0,
                        enabled: Number(row.enabled) === 0 ? 0 : 1,
                        updated_by: row.updated_by || null,
                        updated_at: Number(row.updated_at) || 0
                    });
                }

                for (const row of roleGrantRows) {
                    addRoleGrant(row.role_id, row.command_key);
                }
                for (const row of userGrantRows) {
                    addUserGrant(row.user_id, row.command_key);
                }

                // Sincronizar allowed_roles / allowed_users en cache con la unión de ambas fuentes
                for (const [canon, cfg] of nextCache.entries()) {
                    cfg.allowed_roles = Array.from(nextCommandRoles.get(canon) || []);
                    cfg.allowed_users = Array.from(nextCommandUsers.get(canon) || []);
                }

                this.cache = nextCache;
                this.roleCommands = nextRoleCommands;
                this.userCommands = nextUserCommands;
                this.commandRoles = nextCommandRoles;
                this.commandUsers = nextCommandUsers;
                this.lastLoadedAt = Date.now();
                return this.cache;
            } finally {
                this._reloadPromise = null;
            }
        })();

        return this._reloadPromise;
    }

    async _ensureFreshCache(force = false) {
        if (!this.db) return;
        if (force || this.cache.size === 0 || Date.now() - this.lastLoadedAt > CACHE_TTL_MS) {
            await this.reloadCache();
        }
    }

    resolveFeatureKey(rawKey) {
        return resolveCanonicalKey(rawKey);
    }

    getFeature(featureKey) {
        const canon = resolveCanonicalKey(featureKey);
        if (!canon) return null;
        return this.cache.get(canon) || DEFAULTS_MAP.get(canon) || null;
    }

    listAllFeatures() {
        const order = new Map(DEFAULT_PERMISSIONS.map((d, idx) => [d.feature_key, idx]));
        return Array.from(this.cache.values()).sort((a, b) => {
            const ia = order.has(a.feature_key) ? order.get(a.feature_key) : 999;
            const ib = order.has(b.feature_key) ? order.get(b.feature_key) : 999;
            return ia - ib || a.feature_key.localeCompare(b.feature_key);
        });
    }

    getModules() {
        const modules = new Set();
        for (const feat of this.listAllFeatures()) {
            modules.add(feat.module_name);
        }
        return Array.from(modules).sort();
    }

    getCommandsForRole(roleId) {
        const cleanRole = String(roleId || "").trim();
        if (!cleanRole) return [];
        const set = this.roleCommands.get(cleanRole);
        return set ? Array.from(set) : [];
    }

    getCommandsForUser(userId) {
        const cleanUser = String(userId || "").trim();
        if (!cleanUser) return [];
        const set = this.userCommands.get(cleanUser);
        return set ? Array.from(set) : [];
    }

    isMasterAdmin(memberOrUser) {
        return coreConfig.isGeneral(memberOrUser);
    }

    async _resolveMemberContext(memberOrUser, context = {}) {
        const guild = context.guild || memberOrUser?.guild || null;
        const userId = typeof memberOrUser === "string"
            ? memberOrUser
            : (memberOrUser?.id || memberOrUser?.user?.id || context.userId || null);

        let member = typeof memberOrUser === "object" ? memberOrUser : null;
        let roleIds = extractMemberRoleIds(member, guild);

        // Si solo llegó un User o miembro sin caché de roles, intentar resolver GuildMember desde el guild
        if (guild && userId && (!member?.roles || roleIds.length === 0)) {
            const cachedMember = guild.members?.cache?.get(userId) || null;
            if (cachedMember) {
                member = cachedMember;
                roleIds = extractMemberRoleIds(member, guild);
            } else if (typeof guild.members?.fetch === "function") {
                const fetched = await guild.members.fetch(userId).catch(() => null);
                if (fetched) {
                    member = fetched;
                    roleIds = extractMemberRoleIds(member, guild);
                }
            }
        }

        return {
            userId: userId ? String(userId) : null,
            member,
            guild,
            roleIds
        };
    }

    /**
     * Evalúa autorización en el modelo unificado V2.
     */
    async checkPermission(memberOrUser, featureKey, context = {}) {
        const rawKey = String(featureKey || "").trim();
        const canonicalKey = resolveCanonicalKey(rawKey);

        await this._ensureFreshCache(false);

        const cfg = this.getFeature(canonicalKey);
        const featureName = cfg?.name || canonicalKey || rawKey;

        // 1. Subcomandos/botones públicos de auto-servicio o consulta general
        if (PUBLIC_FEATURES.has(canonicalKey)) {
            return {
                allowed: true,
                featureKey: rawKey,
                canonicalKey,
                featureName,
                category: CATEGORIES.OPEN,
                reason: "Función pública de consulta o auto-servicio.",
                matchedRoleId: null,
                detectedRoles: [],
                configuredRoles: [],
                source: "PUBLIC_FEATURE"
            };
        }

        if (!cfg) {
            return {
                allowed: false,
                featureKey: rawKey,
                canonicalKey,
                featureName,
                category: CATEGORIES.ADMIN_RESTRICTED,
                reason: `La función "${rawKey}" no existe en el registro de permisos.`,
                matchedRoleId: null,
                detectedRoles: [],
                configuredRoles: [],
                source: "UNKNOWN_FEATURE"
            };
        }

        const resolved = await this._resolveMemberContext(memberOrUser, context);

        if (!resolved.userId) {
            return {
                allowed: false,
                featureKey: rawKey,
                canonicalKey,
                featureName,
                category: cfg.category,
                reason: "No se pudo identificar al usuario de Discord.",
                matchedRoleId: null,
                detectedRoles: [],
                configuredRoles: cfg.allowed_roles || [],
                source: "NO_USER"
            };
        }

        // 2. Generales / Alto Mando / Administradores / Dueño del servidor siempre autorizados
        if (this.isMasterAdmin(resolved.member || memberOrUser)) {
            return {
                allowed: true,
                featureKey: rawKey,
                canonicalKey,
                featureName,
                category: cfg.category,
                reason: "Autorizado como Alto Mando / Administrador.",
                matchedRoleId: null,
                detectedRoles: resolved.roleIds,
                configuredRoles: cfg.allowed_roles || [],
                source: "MASTER_ADMIN"
            };
        }

        // 3. Interruptor global del comando
        if (Number(cfg.enabled) === 0) {
            return {
                allowed: false,
                featureKey: rawKey,
                canonicalKey,
                featureName,
                category: cfg.category,
                reason: `La función "${cfg.name}" está deshabilitada actualmente.`,
                matchedRoleId: null,
                detectedRoles: resolved.roleIds,
                configuredRoles: cfg.allowed_roles || [],
                source: "FEATURE_DISABLED"
            };
        }

        // 4. Comandos abiertos para toda la tropa
        if (cfg.category === CATEGORIES.OPEN) {
            return {
                allowed: true,
                featureKey: rawKey,
                canonicalKey,
                featureName,
                category: cfg.category,
                reason: "Comando abierto para todo el personal.",
                matchedRoleId: null,
                detectedRoles: resolved.roleIds,
                configuredRoles: cfg.allowed_roles || [],
                source: "OPEN"
            };
        }

        // 5. Combinar roles/usuarios permitidos de cache + tablas relacionales
        const envFallbackRoles = [];
        if (canonicalKey === "cita") {
            try {
                const recCfg = require("../../modules/recruitment/config");
                if (Array.isArray(recCfg?.instructorRoles)) envFallbackRoles.push(...recCfg.instructorRoles);
            } catch (_) {}
        }

        const allowedRoles = Array.from(new Set([
            ...(cfg.allowed_roles || []),
            ...Array.from(this.commandRoles.get(canonicalKey) || []),
            ...envFallbackRoles
        ]));
        const allowedUsers = Array.from(new Set([
            ...(cfg.allowed_users || []),
            ...Array.from(this.commandUsers.get(canonicalKey) || [])
        ]));

        // 6. Verificar usuario explícito
        if (allowedUsers.includes(resolved.userId)) {
            return {
                allowed: true,
                featureKey: rawKey,
                canonicalKey,
                featureName,
                category: cfg.category,
                reason: "Autorizado por asignación directa de usuario.",
                matchedRoleId: null,
                detectedRoles: resolved.roleIds,
                configuredRoles: allowedRoles,
                source: "USER_GRANT"
            };
        }

        // 7. Verificar roles explícitos (si hay match, ¡concedido inmediatamente!)
        const matchedRoleId = resolved.roleIds.find(rId => allowedRoles.includes(rId)) || null;
        if (matchedRoleId) {
            return {
                allowed: true,
                featureKey: rawKey,
                canonicalKey,
                featureName,
                category: cfg.category,
                reason: `Autorizado mediante rol <@&${matchedRoleId}>.`,
                matchedRoleId,
                detectedRoles: resolved.roleIds,
                configuredRoles: allowedRoles,
                source: "ROLE_GRANT"
            };
        }

        // 8. Denegado: mensaje claro indicando si faltan roles configurados o qué roles tienen acceso
        const reason = allowedRoles.length > 0
            ? `No posees ninguno de los roles autorizados (${allowedRoles.map(r => `<@&${r}>`).join(", ")}).`
            : `Este comando requiere asignación de rol o usuario desde \`/permisos\` (actualmente sin roles configurados).`;

        console.warn(
            `[PERMISSIONS DENY] user=${resolved.userId} key=${rawKey}->${canonicalKey} cat=${cfg.category} ` +
            `userRoles=[${resolved.roleIds.join(",")}] allowedRoles=[${allowedRoles.join(",")}] allowedUsers=[${allowedUsers.join(",")}]`
        );

        return {
            allowed: false,
            featureKey: rawKey,
            canonicalKey,
            featureName,
            category: cfg.category,
            reason,
            matchedRoleId: null,
            detectedRoles: resolved.roleIds,
            configuredRoles: allowedRoles,
            source: "DENIED"
        };
    }

    async canExecute(memberOrUser, featureKey, context = {}) {
        const res = await this.checkPermission(memberOrUser, featureKey, context);
        return {
            ok: res.allowed,
            allowed: res.allowed,
            reason: res.reason,
            category: res.category,
            featureKey: res.featureKey,
            canonicalKey: res.canonicalKey,
            featureName: res.featureName,
            matchedRoleId: res.matchedRoleId,
            detectedRoles: res.detectedRoles,
            configuredRoles: res.configuredRoles,
            source: res.source
        };
    }

    async explainPermission(memberOrUser, featureKey, context = {}) {
        const decision = await this.checkPermission(memberOrUser, featureKey, context);
        const cfg = this.getFeature(decision.canonicalKey);
        const resolved = await this._resolveMemberContext(memberOrUser, context);

        return {
            ...decision,
            config: cfg,
            roleIds: resolved.roleIds,
            matchedRoles: (decision.configuredRoles || []).filter(r => resolved.roleIds.includes(r)),
            isMasterAdmin: this.isMasterAdmin(resolved.member || memberOrUser)
        };
    }

    // ========================================================
    // MÉTODOS DE ESCRITURA (COMANDO Y ROL BIDIRECCIONALES)
    // ========================================================

    async _persistFeature(featureKey, updates, actor = null, actionName = "UPDATE", { skipReload = false } = {}) {
        if (!this.db) throw new Error("Base de datos no disponible en PermissionManager.");
        const canon = resolveCanonicalKey(featureKey);
        if (!skipReload) {
            await this._ensureFreshCache(true);
        }

        const current = this.getFeature(canon);
        if (!current) {
            throw new Error(`El comando/función "${featureKey}" no existe en el sistema de permisos.`);
        }

        const next = {
            ...current,
            ...updates,
            allowed_roles: uniqueStrings(updates.allowed_roles ?? current.allowed_roles),
            allowed_users: uniqueStrings(updates.allowed_users ?? current.allowed_users),
            category: normalizeCategory(updates.category ?? current.category, current.category),
            require_institutional_role: 0,
            enabled: updates.enabled !== undefined ? (Number(updates.enabled) ? 1 : 0) : (Number(current.enabled) ? 1 : 0),
            updated_by: actor?.id || "SYSTEM",
            updated_at: Date.now()
        };

        await this.db.run(
            `UPDATE permissions_config
             SET category = ?, allowed_roles = ?, allowed_users = ?, require_institutional_role = 0, enabled = ?, updated_by = ?, updated_at = ?
             WHERE feature_key = ?`,
            [
                next.category,
                JSON.stringify(next.allowed_roles),
                JSON.stringify(next.allowed_users),
                next.enabled,
                next.updated_by,
                next.updated_at,
                canon
            ]
        );

        // Sincronizar tablas relacionales para este comando canónico
        await this.db.run("DELETE FROM role_command_permissions WHERE command_key = ?", [canon]);
        for (const rId of next.allowed_roles) {
            await this._insertRelationalRoleGrant(rId, canon, next.updated_by, next.updated_at);
        }

        await this.db.run("DELETE FROM user_command_permissions WHERE command_key = ?", [canon]);
        for (const uId of next.allowed_users) {
            await this._insertRelationalUserGrant(uId, canon, next.updated_by, next.updated_at);
        }

        if (actor) {
            await this.db.run(
                `INSERT INTO permissions_audit_logs
                 (feature_key, module_name, action, actor_id, actor_tag, old_config, new_config, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    canon,
                    current.module_name,
                    actionName,
                    actor.id || "SYSTEM",
                    actor.tag || actor.username || "Sistema",
                    JSON.stringify({
                        category: current.category,
                        allowed_roles: current.allowed_roles,
                        allowed_users: current.allowed_users,
                        enabled: current.enabled
                    }),
                    JSON.stringify({
                        category: next.category,
                        allowed_roles: next.allowed_roles,
                        allowed_users: next.allowed_users,
                        enabled: next.enabled
                    }),
                    Date.now()
                ]
            ).catch(() => null);
        }

        if (!skipReload) {
            await this.reloadCache();
        }
        return this.getFeature(canon) || next;
    }

    async setRoles(featureKey, roleIds, actor = null) {
        return this._persistFeature(featureKey, { allowed_roles: uniqueStrings(roleIds) }, actor, "SET_ROLES");
    }

    async addRole(featureKey, roleId, actor = null, opts = {}) {
        await this._ensureFreshCache(!opts.skipReload);
        const current = this.getFeature(featureKey);
        if (!current) throw new Error(`Función desconocida: ${featureKey}`);
        const roles = uniqueStrings([...(current.allowed_roles || []), roleId]);
        return this._persistFeature(featureKey, { allowed_roles: roles }, actor, "ADD_ROLE", opts);
    }

    async removeRole(featureKey, roleId, actor = null, opts = {}) {
        await this._ensureFreshCache(!opts.skipReload);
        const current = this.getFeature(featureKey);
        if (!current) throw new Error(`Función desconocida: ${featureKey}`);
        const roles = (current.allowed_roles || []).filter(r => r !== String(roleId));
        return this._persistFeature(featureKey, { allowed_roles: roles }, actor, "REMOVE_ROLE", opts);
    }

    async setUsers(featureKey, userIds, actor = null) {
        return this._persistFeature(featureKey, { allowed_users: uniqueStrings(userIds) }, actor, "SET_USERS");
    }

    async addUser(featureKey, userId, actor = null) {
        await this._ensureFreshCache(true);
        const current = this.getFeature(featureKey);
        if (!current) throw new Error(`Función desconocida: ${featureKey}`);
        const users = uniqueStrings([...(current.allowed_users || []), userId]);
        return this._persistFeature(featureKey, { allowed_users: users }, actor, "ADD_USER");
    }

    async removeUser(featureKey, userId, actor = null) {
        await this._ensureFreshCache(true);
        const current = this.getFeature(featureKey);
        if (!current) throw new Error(`Función desconocida: ${featureKey}`);
        const users = (current.allowed_users || []).filter(u => u !== String(userId));
        return this._persistFeature(featureKey, { allowed_users: users }, actor, "REMOVE_USER");
    }

    /**
     * Asigna de golpe qué comandos puede ejecutar un Rol concreto en todo el bot (Role-First).
     */
    async setRoleCommands(roleId, commandKeys, actor = null) {
        const cleanRole = String(roleId || "").trim();
        if (!cleanRole) throw new Error("Rol inválido.");
        await this._ensureFreshCache(true);

        const targetKeys = new Set(
            (commandKeys || []).map(k => resolveCanonicalKey(k)).filter(k => DEFAULTS_MAP.has(k))
        );

        const updated = [];
        for (const feat of this.listAllFeatures()) {
            const hasNow = (feat.allowed_roles || []).includes(cleanRole);
            const shouldHave = targetKeys.has(feat.feature_key);

            if (hasNow && !shouldHave) {
                const nextRoles = feat.allowed_roles.filter(r => r !== cleanRole);
                updated.push(await this._persistFeature(feat.feature_key, { allowed_roles: nextRoles }, actor, "ROLE_MATRIX_REVOKE", { skipReload: true }));
            } else if (!hasNow && shouldHave) {
                const nextRoles = uniqueStrings([...(feat.allowed_roles || []), cleanRole]);
                updated.push(await this._persistFeature(feat.feature_key, { allowed_roles: nextRoles }, actor, "ROLE_MATRIX_GRANT", { skipReload: true }));
            }
        }

        if (updated.length > 0) {
            await this.reloadCache();
        }

        return {
            roleId: cleanRole,
            grantedKeys: Array.from(targetKeys),
            changedCount: updated.length
        };
    }

    async setCategory(featureKey, category, actor = null) {
        const norm = normalizeCategory(category, null);
        if (!norm) throw new Error(`Categoría inválida: ${category}`);
        return this._persistFeature(featureKey, { category: norm }, actor, "SET_CATEGORY");
    }

    async setEnabled(featureKey, enabled, actor = null) {
        return this._persistFeature(featureKey, { enabled: enabled ? 1 : 0 }, actor, enabled ? "ENABLE" : "DISABLE");
    }

    async setModuleRole(moduleName, roleId, action = "add", actor = null) {
        await this._ensureFreshCache(true);
        const modFeatures = this.listAllFeatures().filter(f => f.module_name === moduleName);
        if (!modFeatures.length) {
            throw new Error(`No existen comandos registrados en el módulo "${moduleName}".`);
        }

        const results = [];
        for (const feat of modFeatures) {
            if (action === "add") {
                results.push(await this.addRole(feat.feature_key, roleId, actor, { skipReload: true }));
            } else {
                results.push(await this.removeRole(feat.feature_key, roleId, actor, { skipReload: true }));
            }
        }
        await this.reloadCache();
        return results;
    }

    async resetFeature(featureKey, actor = null) {
        const canon = resolveCanonicalKey(featureKey);
        const def = DEFAULTS_MAP.get(canon);
        if (!def) throw new Error(`No existe configuración predeterminada para "${featureKey}".`);

        return this._persistFeature(canon, {
            category: def.category,
            allowed_roles: [...(def.allowed_roles || [])],
            allowed_users: [...(def.allowed_users || [])],
            require_institutional_role: 0,
            enabled: def.enabled ?? 1
        }, actor, "RESET");
    }

    async getAuditLogs(limit = 20) {
        if (!this.db) return [];
        return this.db.all(
            "SELECT * FROM permissions_audit_logs ORDER BY created_at DESC LIMIT ?",
            [Math.min(Math.max(Number(limit) || 20, 1), 100)]
        );
    }
}

module.exports = new PermissionManager();
