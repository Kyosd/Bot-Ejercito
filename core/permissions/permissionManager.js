// core/permissions/permissionManager.js
"use strict";

const { PermissionFlagsBits } = require("discord.js");
const coreConfig = require("../config");
const { CATEGORIES, DEFAULT_PERMISSIONS } = require("./permissionDefaults");

function normalizeText(text) {
    return String(text || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
}

// Mapeo jerárquico de herencia de permisos (Funcionalidad hija -> Funcionalidad padre)
const FEATURE_PARENT_MAP = {
    // Reclutamiento y Citas
    "reclutamiento_iniciar": "reclutamiento",
    "reclutamiento_fase": "reclutamiento",
    "reclutamiento_estado": "reclutamiento",
    "reclutamiento_cancelar": "reclutamiento",
    "reclutamiento_finalizar": "reclutamiento",
    "recruitment_appointment_manage": "reclutamiento",
    "cita_consultar": "reclutamiento",

    // Sanciones
    "sancionar_roles": "sancionar",
    "sanctions_manage": "sancionar",

    // Personal
    "personal_baja": "personal",
    "personal_veto": "personal",
    "personal_consultar": "personal",
    "personal_gestionar": "personal",

    // Ascensos
    "ascensos_panel": "ascensos",
    "ascensos_ventana": "ascensos",
    "ascensos_canal": "ascensos",
    "ascensos_gestionar": "ascensos",
    "ascensos_consultar": "ascensos",

    // Horas
    "hours_admin": "horas",
    "horas_consultar": "horas",

    // Tickets
    "ticketpanel": "panel",
    "crearticketseccion": "panel",
    "ticket_manage": "panel"
};

class PermissionManager {
    constructor() {
        this.bot = null;
        this.cache = new Map(); // featureKey -> FeatureConfig object
        this.initialized = false;
    }

    /**
     * Inicializa el servicio de permisos, sincroniza esquemas y carga configuraciones en memoria.
     */
    async init(bot) {
        this.bot = bot;
        await this._syncDefaults();
        await this.reloadCache();
        this.initialized = true;
        console.log(`[PERMISSIONS] ✅ Sistema de permisos centralizado inicializado (${this.cache.size} funcionalidades registradas).`);
    }

    /**
     * Sincroniza las funcionalidades por defecto en la base de datos sin sobreescribir configuraciones ya existentes.
     */
    async _syncDefaults() {
        if (!this.bot?.db) return;
        const now = Date.now();

        for (const [key, def] of Object.entries(DEFAULT_PERMISSIONS)) {
            const existing = await this.bot.db.get(
                "SELECT id FROM permissions_config WHERE feature_key = ?",
                [key]
            );

            if (!existing) {
                await this.bot.db.run(
                    `
                    INSERT INTO permissions_config (
                        feature_key, module_name, name, description, category,
                        allowed_roles, allowed_users, require_institutional_role,
                        enabled, updated_by, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYSTEM_INIT', ?)
                    `,
                    [
                        key,
                        def.module,
                        def.name,
                        def.description,
                        def.category,
                        JSON.stringify(def.allowed_roles || []),
                        JSON.stringify(def.allowed_users || []),
                        def.require_institutional_role ? 1 : 0,
                        def.enabled ? 1 : 0,
                        now
                    ]
                );
            }
        }

        // Limpieza automática de IDs de roles de prueba obsoletos de SYSTEM_INIT
        try {
            const legacyTestRoles = ["1398040795491336302", "1398131944872480890", "1420882354775527484", "1396673898984112168", "1398131935808585759", "1359765875653214266"];
            const rows = await this.bot.db.all("SELECT id, allowed_roles FROM permissions_config WHERE updated_by = 'SYSTEM_INIT'");
            for (const row of rows) {
                let roles = [];
                try { roles = JSON.parse(row.allowed_roles || "[]"); } catch (_) {}
                const cleaned = roles.filter(r => !legacyTestRoles.includes(r));
                if (cleaned.length !== roles.length) {
                    await this.bot.db.run("UPDATE permissions_config SET allowed_roles = ? WHERE id = ?", [JSON.stringify(cleaned), row.id]);
                }
            }
        } catch (_) {}
    }

    /**
     * Recarga toda la configuración desde la base de datos a la memoria.
     */
    async reloadCache() {
        if (!this.bot?.db) return;
        const rows = await this.bot.db.all("SELECT * FROM permissions_config");

        this.cache.clear();
        for (const row of rows) {
            let allowedRoles = [];
            let allowedUsers = [];

            try { allowedRoles = JSON.parse(row.allowed_roles || "[]"); } catch (_) {}
            try { allowedUsers = JSON.parse(row.allowed_users || "[]"); } catch (_) {}

            this.cache.set(row.feature_key, {
                id: row.id,
                feature_key: row.feature_key,
                module_name: row.module_name,
                name: row.name,
                description: row.description,
                category: row.category,
                allowed_roles: Array.isArray(allowedRoles) ? allowedRoles : [],
                allowed_users: Array.isArray(allowedUsers) ? allowedUsers : [],
                require_institutional_role: Boolean(row.require_institutional_role),
                enabled: Boolean(row.enabled),
                updated_by: row.updated_by,
                updated_at: Number(row.updated_at)
            });
        }
    }

    /**
     * Obtiene la configuración de una funcionalidad (desde cache, BD o default seguro).
     */
    getFeature(featureKey) {
        if (this.cache.has(featureKey)) {
            return this.cache.get(featureKey);
        }

        if (DEFAULT_PERMISSIONS[featureKey]) {
            const def = DEFAULT_PERMISSIONS[featureKey];
            return {
                feature_key: featureKey,
                module_name: def.module,
                name: def.name,
                description: def.description,
                category: def.category,
                allowed_roles: [...(def.allowed_roles || [])],
                allowed_users: [...(def.allowed_users || [])],
                require_institutional_role: def.require_institutional_role,
                enabled: def.enabled,
                updated_by: "SYSTEM_DEFAULT",
                updated_at: 0
            };
        }

        return null;
    }

    /**
     * Obtiene todas las funcionalidades registradas.
     */
    getAllFeatures() {
        if (this.cache.size > 0) {
            return Array.from(this.cache.values());
        }
        return Object.entries(DEFAULT_PERMISSIONS).map(([key, def]) => ({
            feature_key: key,
            module_name: def.module,
            name: def.name,
            description: def.description,
            category: def.category,
            allowed_roles: def.allowed_roles || [],
            allowed_users: def.allowed_users || [],
            require_institutional_role: def.require_institutional_role,
            enabled: def.enabled,
            updated_by: "SYSTEM_DEFAULT",
            updated_at: 0
        }));
    }

    /**
     * Obtiene lista única de módulos disponibles.
     */
    getModules() {
        const features = this.getAllFeatures();
        const set = new Set(features.map(f => f.module_name));
        return Array.from(set).sort();
    }

    /**
     * Obtiene funcionalidades de un módulo específico.
     */
    getFeaturesByModule(moduleName) {
        return this.getAllFeatures().filter(f => f.module_name.toLowerCase() === String(moduleName).toLowerCase());
    }

    /**
     * Determina si el miembro posee el rol institucional general @EjercitoNacional.
     */
    hasInstitutionalRole(member) {
        if (!member) return false;

        const roleIds = member.roles?.cache
            ? Array.from(member.roles.cache.keys())
            : (Array.isArray(member.roles) ? member.roles : []);

        // 1. Por ID directo en coreConfig
        if (coreConfig.roles?.ejercitoNacional && roleIds.includes(coreConfig.roles.ejercitoNacional)) {
            return true;
        }

        // 2. Por IDs de roles verificados
        if (Array.isArray(coreConfig.roles?.verifiedRoleIds) && coreConfig.roles.verifiedRoleIds.length > 0) {
            const hasVerified = coreConfig.roles.verifiedRoleIds.some(rId => roleIds.includes(rId));
            if (hasVerified) return true;
        }

        // 3. Por IDs de roles institucionales
        if (Array.isArray(coreConfig.roles?.institutionalRoleIds) && coreConfig.roles.institutionalRoleIds.length > 0) {
            const hasInst = coreConfig.roles.institutionalRoleIds.some(rId => roleIds.includes(rId));
            if (hasInst) return true;
        }

        // 4. Por coincidencia exacta o parcial de nombre de rol (si roles.cache existe)
        if (member.roles?.cache) {
            const rolesArr = typeof member.roles.cache.some === "function"
                ? member.roles.cache
                : Array.from(member.roles.cache.values());

            const found = rolesArr.some(r => {
                const norm = normalizeText(r?.name || "").replace(/\s+/g, "");
                return norm === "ejercitonacional" || norm.includes("ejercitonacional") || norm.includes("ejercito") || norm.includes("militar");
            });
            if (found) return true;
        }

        // 5. Fallback seguro: Si en el servidor no se ha configurado ningún ID de rol institucional en .env,
        // no bloquear operativamente a los miembros.
        const hasAnyConfigured = Boolean(
            coreConfig.roles?.ejercitoNacional ||
            (Array.isArray(coreConfig.roles?.verifiedRoleIds) && coreConfig.roles.verifiedRoleIds.length > 0) ||
            (Array.isArray(coreConfig.roles?.institutionalRoleIds) && coreConfig.roles.institutionalRoleIds.length > 0)
        );

        if (!hasAnyConfigured) {
            return true;
        }

        return false;
    }

    /**
     * Comprueba si el usuario tiene privilegios de Alto Mando / Master Admin.
     */
    isMasterAdmin(memberOrUser) {
        if (!memberOrUser) return false;
        return coreConfig.isGeneral(memberOrUser);
    }

    /**
     * Evaluación centralizada de permisos para un usuario o miembro de Discord.
     * Retorna objeto con decisión detallada y justificación institucional.
     */
    async checkPermission(memberOrUser, featureKey, context = {}) {
        const member = memberOrUser?.roles ? memberOrUser : null;
        const user = memberOrUser?.user || (memberOrUser?.id ? memberOrUser : null);
        const userId = user?.id || member?.id;

        const feature = this.getFeature(featureKey);

        // ========================================================
        // POLÍTICA SEGURA ANTE FUNCIONALIDAD NO EXISTENTE
        // ========================================================
        if (!feature) {
            // Comprobar si existe mapeo de herencia hacia el padre
            const parentKey = FEATURE_PARENT_MAP[featureKey];
            if (parentKey && this.getFeature(parentKey)) {
                return this.checkPermission(memberOrUser, parentKey, context);
            }

            return {
                allowed: false,
                reason: `La funcionalidad '${featureKey}' no está registrada en el sistema de permisos (política segura: acceso denegado).`,
                category: CATEGORIES.ADMINISTRATIVO,
                featureKey,
                featureName: featureKey,
                requireInstitutional: false,
                hasInstitutional: false
            };
        }

        // ========================================================
        // COMPROBACIÓN DE ACTIVACIÓN
        // ========================================================
        if (!feature.enabled) {
            return {
                allowed: false,
                reason: `La función '${feature.name}' se encuentra temporalmente deshabilitada en el sistema.`,
                category: feature.category,
                featureKey,
                featureName: feature.name,
                requireInstitutional: feature.require_institutional_role,
                hasInstitutional: this.hasInstitutionalRole(member)
            };
        }

        const isMaster = this.isMasterAdmin(memberOrUser);

        // ========================================================
        // PRIVILEGIO MAESTRO DE ALTO MANDO / ADMINISTRACIÓN
        // (Los administradores y generales tienen acceso universal)
        // ========================================================
        if (isMaster) {
            return {
                allowed: true,
                reason: `Acceso concedido por jerarquía de Alto Mando / Administración del servidor.`,
                category: feature.category,
                featureKey,
                featureName: feature.name,
                requireInstitutional: feature.require_institutional_role,
                hasInstitutional: true
            };
        }

        // ========================================================
        // REGLA 1: ACCESO POR USUARIO INDIVIDUAL DIRECTO
        // ========================================================
        if (userId && Array.isArray(feature.allowed_users) && feature.allowed_users.includes(userId)) {
            return {
                allowed: true,
                reason: `Autorizado individualmente por asignación directa de usuario.`,
                category: feature.category,
                featureKey,
                featureName: feature.name,
                requireInstitutional: feature.require_institutional_role,
                hasInstitutional: true
            };
        }

        // ========================================================
        // REGLA 2: ACCESO POR ROLES AUTORIZADOS ESPECÍFICOS
        // ========================================================
        const roleIds = member?.roles?.cache
            ? Array.from(member.roles.cache.keys()).map(String)
            : (Array.isArray(member?.roles) ? member.roles.map(r => String(r?.id || r)) : []);

        if (member && Array.isArray(feature.allowed_roles) && feature.allowed_roles.length > 0) {
            const matchedRoleId = feature.allowed_roles.find(rId => roleIds.includes(String(rId).trim()));
            if (matchedRoleId) {
                const roleName = member.roles?.cache?.get?.(matchedRoleId)?.name || "Rol autorizado";
                return {
                    allowed: true,
                    reason: `Autorizado mediante el rol configurado: '${roleName}'.`,
                    category: feature.category,
                    featureKey,
                    featureName: feature.name,
                    requireInstitutional: feature.require_institutional_role,
                    hasInstitutional: true
                };
            }
        }

        // ========================================================
        // REGLA 3: HERENCIA JERÁRQUICA DE ROLES DESDE EL COMANDO PADRE
        // ========================================================
        const parentKey = FEATURE_PARENT_MAP[featureKey];
        if (parentKey) {
            const parentFeature = this.getFeature(parentKey);
            if (parentFeature && Array.isArray(parentFeature.allowed_roles) && parentFeature.allowed_roles.length > 0) {
                const matchedParentRoleId = parentFeature.allowed_roles.find(rId => roleIds.includes(String(rId).trim()));
                if (matchedParentRoleId) {
                    const roleName = member?.roles?.cache?.get?.(matchedParentRoleId)?.name || "Rol autorizado";
                    return {
                        allowed: true,
                        reason: `Autorizado mediante herencia del comando principal '${parentFeature.name}' (Rol: '${roleName}').`,
                        category: feature.category,
                        featureKey,
                        featureName: feature.name,
                        requireInstitutional: feature.require_institutional_role,
                        hasInstitutional: true
                    };
                }
            }

            // También comprobar si el usuario está autorizado en el padre
            if (userId && Array.isArray(parentFeature?.allowed_users) && parentFeature.allowed_users.includes(userId)) {
                return {
                    allowed: true,
                    reason: `Autorizado por asignación en el comando principal '${parentFeature.name}'.`,
                    category: feature.category,
                    featureKey,
                    featureName: feature.name,
                    requireInstitutional: feature.require_institutional_role,
                    hasInstitutional: true
                };
            }
        }

        // Si la función (o su padre) tenía roles configurados expresamente pero el usuario no tiene ninguno de ellos
        const hasExplicitRolesConfigured = (Array.isArray(feature.allowed_roles) && feature.allowed_roles.length > 0) ||
            (parentKey && Array.isArray(this.getFeature(parentKey)?.allowed_roles) && this.getFeature(parentKey).allowed_roles.length > 0);

        if (hasExplicitRolesConfigured) {
            return {
                allowed: false,
                reason: `No posees ninguno de los roles autorizados para utilizar esta función (${feature.category}).`,
                category: feature.category,
                featureKey,
                featureName: feature.name,
                requireInstitutional: feature.require_institutional_role,
                hasInstitutional: this.hasInstitutionalRole(member)
            };
        }

        // ========================================================
        // REGLA 4: REQUISITO DE PERTENENCIA INSTITUCIONAL (@EjercitoNacional)
        // (Aplica cuando no hay roles explícitos que otorguen acceso directo)
        // ========================================================
        const hasInstitutional = this.hasInstitutionalRole(member);
        if (feature.require_institutional_role && !hasInstitutional) {
            return {
                allowed: false,
                reason: `Esta función requiere pertenencia activa al Ejército Nacional (rol @EjercitoNacional).`,
                category: feature.category,
                featureKey,
                featureName: feature.name,
                requireInstitutional: true,
                hasInstitutional: false
            };
        }

        // ========================================================
        // EVALUACIÓN SEGÚN CATEGORÍA CUANDO NO HAY ROLES EXPLÍCITOS
        // ========================================================
        if (feature.category === CATEGORIES.OPERATIVO) {
            return {
                allowed: true,
                reason: `Función operativa de acceso general autorizada.`,
                category: feature.category,
                featureKey,
                featureName: feature.name,
                requireInstitutional: feature.require_institutional_role,
                hasInstitutional
            };
        }

        if (feature.category === CATEGORIES.CONSULTA) {
            return {
                allowed: true,
                reason: context.isSelf ? `Consulta personal autorizada para el titular.` : `Consulta informativa institucional autorizada.`,
                category: feature.category,
                featureKey,
                featureName: feature.name,
                requireInstitutional: feature.require_institutional_role,
                hasInstitutional
            };
        }

        if (feature.category === CATEGORIES.ADMINISTRATIVO) {
            return {
                allowed: false,
                reason: `Esta función administrativa está restringida exclusivamente al Alto Mando o roles autorizados mediante /permisos.`,
                category: feature.category,
                featureKey,
                featureName: feature.name,
                requireInstitutional: feature.require_institutional_role,
                hasInstitutional
            };
        }

        return {
            allowed: false,
            reason: `Función personalizada restringida sin asignación de roles activa.`,
            category: feature.category,
            featureKey,
            featureName: feature.name,
            requireInstitutional: feature.require_institutional_role,
            hasInstitutional
        };
    }

    /**
     * Validador rápido que retorna boolean y mensaje.
     */
    async canExecute(memberOrUser, featureKey, context = {}) {
        const res = await this.checkPermission(memberOrUser, featureKey, context);
        return { ok: res.allowed, reason: res.reason, details: res };
    }

    /**
     * Genera un reporte explicativo para el comando /permisos probar.
     */
    async explainPermission(memberOrUser, featureKey, context = {}) {
        const res = await this.checkPermission(memberOrUser, featureKey, context);
        const feature = this.getFeature(featureKey);

        const rolesList = (feature?.allowed_roles || []).length > 0
            ? feature.allowed_roles.map(r => `<@&${r}>`).join(", ")
            : "*Abierto o por jerarquía administrativa*";

        const usersList = (feature?.allowed_users || []).length > 0
            ? feature.allowed_users.map(u => `<@${u}>`).join(", ")
            : "*Sin autorizaciones individuales*";

        return {
            allowed: res.allowed,
            statusText: res.allowed ? "AUTORIZADO" : "DENEGADO",
            reason: res.reason,
            featureKey,
            featureName: feature?.name || featureKey,
            category: feature?.category || "DESCONOCIDO",
            requireInstitutional: feature?.require_institutional_role || false,
            hasInstitutional: res.hasInstitutional,
            rolesConfigured: rolesList,
            usersConfigured: usersList,
            enabled: feature?.enabled !== false
        };
    }

    // ========================================================
    // MUTACIONES Y GESTIÓN DESDE DISCORD
    // ========================================================

    async _recordAudit(action, actor, featureKey, oldConfig, newConfig) {
        if (!this.bot?.db) return;
        const now = Date.now();
        const actorId = actor?.id || (typeof actor === "string" ? actor : "SYSTEM");
        const actorTag = actor?.tag || actor?.username || actorId;
        const moduleName = newConfig?.module_name || oldConfig?.module_name || "permissions";

        await this.bot.db.run(
            `
            INSERT INTO permissions_audit_logs (
                feature_key, module_name, action, actor_id, actor_tag,
                old_config, new_config, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `,
            [
                featureKey,
                moduleName,
                action,
                actorId,
                actorTag,
                JSON.stringify(oldConfig || {}),
                JSON.stringify(newConfig || {}),
                now
            ]
        );
    }

    async addRole(featureKey, roleId, actor) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);

        const oldConfig = { ...feature };
        const roles = new Set(feature.allowed_roles || []);
        roles.add(roleId);
        const updatedRoles = Array.from(roles);

        const now = Date.now();
        await this.bot.db.run(
            `
            UPDATE permissions_config
            SET allowed_roles = ?, updated_by = ?, updated_at = ?
            WHERE feature_key = ?
            `,
            [JSON.stringify(updatedRoles), actor?.id || "ADMIN", now, featureKey]
        );

        feature.allowed_roles = updatedRoles;
        feature.updated_by = actor?.id || "ADMIN";
        feature.updated_at = now;
        this.cache.set(featureKey, feature);

        await this._recordAudit("ROLE_ADD", actor, featureKey, oldConfig, feature);
        return feature;
    }

    async removeRole(featureKey, roleId, actor) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);

        const oldConfig = { ...feature };
        const updatedRoles = (feature.allowed_roles || []).filter(id => id !== roleId);

        const now = Date.now();
        await this.bot.db.run(
            `
            UPDATE permissions_config
            SET allowed_roles = ?, updated_by = ?, updated_at = ?
            WHERE feature_key = ?
            `,
            [JSON.stringify(updatedRoles), actor?.id || "ADMIN", now, featureKey]
        );

        feature.allowed_roles = updatedRoles;
        feature.updated_by = actor?.id || "ADMIN";
        feature.updated_at = now;
        this.cache.set(featureKey, feature);

        await this._recordAudit("ROLE_REMOVE", actor, featureKey, oldConfig, feature);
        return feature;
    }

    async addUser(featureKey, userId, actor) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);

        const oldConfig = { ...feature };
        const users = new Set(feature.allowed_users || []);
        users.add(userId);
        const updatedUsers = Array.from(users);

        const now = Date.now();
        await this.bot.db.run(
            `
            UPDATE permissions_config
            SET allowed_users = ?, updated_by = ?, updated_at = ?
            WHERE feature_key = ?
            `,
            [JSON.stringify(updatedUsers), actor?.id || "ADMIN", now, featureKey]
        );

        feature.allowed_users = updatedUsers;
        feature.updated_by = actor?.id || "ADMIN";
        feature.updated_at = now;
        this.cache.set(featureKey, feature);

        await this._recordAudit("USER_ADD", actor, featureKey, oldConfig, feature);
        return feature;
    }

    async removeUser(featureKey, userId, actor) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);

        const oldConfig = { ...feature };
        const updatedUsers = (feature.allowed_users || []).filter(id => id !== userId);

        const now = Date.now();
        await this.bot.db.run(
            `
            UPDATE permissions_config
            SET allowed_users = ?, updated_by = ?, updated_at = ?
            WHERE feature_key = ?
            `,
            [JSON.stringify(updatedUsers), actor?.id || "ADMIN", now, featureKey]
        );

        feature.allowed_users = updatedUsers;
        feature.updated_by = actor?.id || "ADMIN";
        feature.updated_at = now;
        this.cache.set(featureKey, feature);

        await this._recordAudit("USER_REMOVE", actor, featureKey, oldConfig, feature);
        return feature;
    }

    async setCategory(featureKey, newCategory, actor) {
        const valid = Object.values(CATEGORIES);
        if (!valid.includes(newCategory)) {
            throw new Error(`Categoría inválida: ${newCategory}. Opciones válidas: ${valid.join(", ")}`);
        }

        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);

        const oldConfig = { ...feature };
        const now = Date.now();

        await this.bot.db.run(
            `
            UPDATE permissions_config
            SET category = ?, updated_by = ?, updated_at = ?
            WHERE feature_key = ?
            `,
            [newCategory, actor?.id || "ADMIN", now, featureKey]
        );

        feature.category = newCategory;
        feature.updated_by = actor?.id || "ADMIN";
        feature.updated_at = now;
        this.cache.set(featureKey, feature);

        await this._recordAudit("CATEGORY_CHANGE", actor, featureKey, oldConfig, feature);
        return feature;
    }

    async setRequireInstitutional(featureKey, requireBool, actor) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);

        const oldConfig = { ...feature };
        const now = Date.now();
        const val = requireBool ? 1 : 0;

        await this.bot.db.run(
            `
            UPDATE permissions_config
            SET require_institutional_role = ?, updated_by = ?, updated_at = ?
            WHERE feature_key = ?
            `,
            [val, actor?.id || "ADMIN", now, featureKey]
        );

        feature.require_institutional_role = Boolean(requireBool);
        feature.updated_by = actor?.id || "ADMIN";
        feature.updated_at = now;
        this.cache.set(featureKey, feature);

        await this._recordAudit("REQUIRE_INSTITUTIONAL_CHANGE", actor, featureKey, oldConfig, feature);
        return feature;
    }

    async setEnabled(featureKey, enabledBool, actor) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);

        const oldConfig = { ...feature };
        const now = Date.now();
        const val = enabledBool ? 1 : 0;

        await this.bot.db.run(
            `
            UPDATE permissions_config
            SET enabled = ?, updated_by = ?, updated_at = ?
            WHERE feature_key = ?
            `,
            [val, actor?.id || "ADMIN", now, featureKey]
        );

        feature.enabled = Boolean(enabledBool);
        feature.updated_by = actor?.id || "ADMIN";
        feature.updated_at = now;
        this.cache.set(featureKey, feature);

        await this._recordAudit(enabledBool ? "FEATURE_ENABLE" : "FEATURE_DISABLE", actor, featureKey, oldConfig, feature);
        return feature;
    }

    async resetFeature(featureKey, actor) {
        const def = DEFAULT_PERMISSIONS[featureKey];
        if (!def) throw new Error(`No existe configuración por defecto para: ${featureKey}`);

        const oldConfig = { ...this.getFeature(featureKey) };
        const now = Date.now();

        await this.bot.db.run(
            `
            UPDATE permissions_config
            SET category = ?, allowed_roles = ?, allowed_users = ?,
                require_institutional_role = ?, enabled = ?, updated_by = ?, updated_at = ?
            WHERE feature_key = ?
            `,
            [
                def.category,
                JSON.stringify(def.allowed_roles || []),
                JSON.stringify(def.allowed_users || []),
                def.require_institutional_role ? 1 : 0,
                def.enabled ? 1 : 0,
                actor?.id || "ADMIN",
                now,
                featureKey
            ]
        );

        const updated = {
            id: oldConfig?.id,
            feature_key: featureKey,
            module_name: def.module,
            name: def.name,
            description: def.description,
            category: def.category,
            allowed_roles: [...(def.allowed_roles || [])],
            allowed_users: [...(def.allowed_users || [])],
            require_institutional_role: def.require_institutional_role,
            enabled: def.enabled,
            updated_by: actor?.id || "ADMIN",
            updated_at: now
        };

        this.cache.set(featureKey, updated);
        await this._recordAudit("RESET", actor, featureKey, oldConfig, updated);
        return updated;
    }

    async resetModule(moduleName, actor) {
        const features = this.getFeaturesByModule(moduleName);
        const results = [];
        for (const f of features) {
            const res = await this.resetFeature(f.feature_key, actor);
            results.push(res);
        }
        return results;
    }
}

// Singleton export
module.exports = new PermissionManager();
