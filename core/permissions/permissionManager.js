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

function normalizeIdList(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    for (const item of list) {
        const val = String(item?.id || item || "").trim();
        if (val) seen.add(val);
    }
    return Array.from(seen);
}

/**
 * Extrae todos los IDs de roles de un GuildMember, APIGuildMember o estructura parcial.
 */
function extractMemberRoleIds(memberOrUser) {
    if (!memberOrUser) return [];
    const ids = new Set();

    if (memberOrUser.roles?.cache) {
        for (const rId of memberOrUser.roles.cache.keys()) {
            if (rId) ids.add(String(rId).trim());
        }
    } else if (Array.isArray(memberOrUser.roles)) {
        for (const r of memberOrUser.roles) {
            const val = String(r?.id || r || "").trim();
            if (val) ids.add(val);
        }
    }

    if (Array.isArray(memberOrUser._roles)) {
        for (const rId of memberOrUser._roles) {
            if (rId) ids.add(String(rId).trim());
        }
    }

    return Array.from(ids);
}

// Mapeo jerárquico de herencia de permisos (Funcionalidad hija -> Funcionalidad padre)
const FEATURE_PARENT_MAP = {
    // Reclutamiento y Citas
    "reclutamiento_iniciar": "reclutamiento",
    "reclutamiento_fase": "reclutamiento",
    "reclutamiento_estado": "reclutamiento",
    "reclutamiento_cancelar": "reclutamiento",
    "reclutamiento_finalizar": "reclutamiento",
    "reclutamiento_canal_citas": "reclutamiento",
    "recruitment_appointment_manage": "cita",
    "cita_consultar": "cita",
    "cita": "reclutamiento",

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
    "ticket_manage": "ticket",
    "ticket_user": "ticket",
    "ticketpanel": "ticket",
    "panel": "ticket",
    "crearticketseccion": "ticket",

    // Verificación
    "verify_decision": "verificacionpanel",
    "verify_request": "verificacionpanel",
    "verificacion_limpiar": "verificacionpanel",
    "verificacion_canal_hilos": "verificacionpanel",
    "verificacion": "verificacionpanel",

    // Abastecimientos
    "abastecer_otro": "abastecer"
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
                allowed_roles: normalizeIdList(allowedRoles),
                allowed_users: normalizeIdList(allowedUsers),
                require_institutional_role: false,
                enabled: row.enabled !== 0 && row.enabled !== false,
                updated_by: row.updated_by,
                updated_at: Number(row.updated_at || 0)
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
     * Requisito de pertenencia institucional eliminado por directiva de mando.
     * Retorna siempre true por compatibilidad para evitar bloqueos en llamadas legadas.
     */
    hasInstitutionalRole(member) {
        return true;
    }

    /**
     * Comprueba si el usuario tiene privilegios de Alto Mando / Master Admin.
     */
    isMasterAdmin(memberOrUser) {
        if (!memberOrUser) return false;
        return coreConfig.isGeneral(memberOrUser);
    }

    /**
     * Obtiene los roles y usuarios heredados desde la cadena de comandos padre.
     */
    getInheritedPermissions(featureKey) {
        const roles = new Set();
        const users = new Set();
        const parentKeys = [];
        let currentParentKey = FEATURE_PARENT_MAP[featureKey];
        const visited = new Set([featureKey]);

        while (currentParentKey && !visited.has(currentParentKey)) {
            visited.add(currentParentKey);
            parentKeys.push(currentParentKey);
            const parentFeature = this.getFeature(currentParentKey);
            if (parentFeature) {
                for (const r of (parentFeature.allowed_roles || [])) roles.add(String(r).trim());
                for (const u of (parentFeature.allowed_users || [])) users.add(String(u).trim());
            }
            currentParentKey = FEATURE_PARENT_MAP[currentParentKey];
        }

        return {
            parentKeys,
            inheritedRoles: Array.from(roles),
            inheritedUsers: Array.from(users)
        };
    }

    /**
     * Evaluación centralizada de permisos para un usuario o miembro de Discord.
     * Retorna objeto con decisión detallada y justificación institucional.
     */
    async checkPermission(memberOrUser, featureKey, context = {}) {
        let member = memberOrUser?.roles || memberOrUser?._roles ? memberOrUser : null;
        const user = memberOrUser?.user || (memberOrUser?.id ? memberOrUser : null);
        const userId = user?.id || member?.id ? String(user?.id || member?.id) : null;

        // Extracción robusta de IDs de roles (GuildMember, _roles, APIGuildMember)
        let roleIds = extractMemberRoleIds(memberOrUser);

        // Si el miembro es parcial o solo tiene @everyone (o no hay roles.cache), intentar refrescar desde Discord
        const guild = context.guild || member?.guild || memberOrUser?.guild;
        if (guild && userId && (member?.partial || !member?.roles?.cache || roleIds.length <= 1)) {
            try {
                const fetchedMember = await guild.members.fetch(userId).catch(() => null);
                if (fetchedMember) {
                    member = fetchedMember;
                    const liveRoleIds = extractMemberRoleIds(fetchedMember);
                    if (liveRoleIds.length > roleIds.length) {
                        roleIds = liveRoleIds;
                    }
                }
            } catch (_) {}
        }

        const feature = this.getFeature(featureKey);

        // ========================================================
        // POLÍTICA SEGURA ANTE FUNCIONALIDAD NO EXISTENTE
        // ========================================================
        if (!feature) {
            const parentKey = FEATURE_PARENT_MAP[featureKey];
            if (parentKey && this.getFeature(parentKey)) {
                return this.checkPermission(member || memberOrUser, parentKey, context);
            }

            return {
                allowed: false,
                reason: `La funcionalidad '${featureKey}' no está registrada en el sistema de permisos (política segura: acceso denegado).`,
                category: CATEGORIES.ADMINISTRATIVO,
                featureKey,
                featureName: featureKey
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
                featureName: feature.name
            };
        }

        const isMaster = this.isMasterAdmin(member || memberOrUser);

        // ========================================================
        // PRIVILEGIO MAESTRO DE ALTO MANDO / ADMINISTRACIÓN
        // ========================================================
        if (isMaster) {
            return {
                allowed: true,
                reason: `Acceso concedido por jerarquía de Alto Mando / Administración del servidor.`,
                category: feature.category,
                featureKey,
                featureName: feature.name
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
                featureName: feature.name
            };
        }

        // ========================================================
        // REGLA 2: ACCESO POR ROLES AUTORIZADOS EN ESTA FUNCIONALIDAD
        // ========================================================
        if (Array.isArray(feature.allowed_roles) && feature.allowed_roles.length > 0) {
            const matchedRoleId = feature.allowed_roles.find(rId => roleIds.includes(String(rId).trim()));
            if (matchedRoleId) {
                const roleName = member?.roles?.cache?.get?.(matchedRoleId)?.name || guild?.roles?.cache?.get?.(matchedRoleId)?.name || "Rol autorizado";
                return {
                    allowed: true,
                    reason: `Autorizado mediante el rol configurado: '${roleName}'.`,
                    category: feature.category,
                    featureKey,
                    featureName: feature.name
                };
            }
        }

        // ========================================================
        // REGLA 3: HERENCIA JERÁRQUICA DESDE COMANDO PADRE / ANCESTROS
        // ========================================================
        let currentParentKey = FEATURE_PARENT_MAP[featureKey];
        const visitedParents = new Set([featureKey]);

        while (currentParentKey && !visitedParents.has(currentParentKey)) {
            visitedParents.add(currentParentKey);
            const parentFeature = this.getFeature(currentParentKey);

            if (parentFeature) {
                if (Array.isArray(parentFeature.allowed_roles) && parentFeature.allowed_roles.length > 0) {
                    const matchedParentRoleId = parentFeature.allowed_roles.find(rId => roleIds.includes(String(rId).trim()));
                    if (matchedParentRoleId) {
                        const roleName = member?.roles?.cache?.get?.(matchedParentRoleId)?.name || guild?.roles?.cache?.get?.(matchedParentRoleId)?.name || "Rol autorizado";
                        return {
                            allowed: true,
                            reason: `Autorizado mediante herencia del comando base '${parentFeature.name}' (Rol: '${roleName}').`,
                            category: feature.category,
                            featureKey,
                            featureName: feature.name
                        };
                    }
                }

                if (userId && Array.isArray(parentFeature.allowed_users) && parentFeature.allowed_users.includes(userId)) {
                    return {
                        allowed: true,
                        reason: `Autorizado por asignación en el comando base '${parentFeature.name}'.`,
                        category: feature.category,
                        featureKey,
                        featureName: feature.name
                    };
                }
            }

            currentParentKey = FEATURE_PARENT_MAP[currentParentKey];
        }

        // ========================================================
        // REGLA 4: RESTRICCIONES EXPLÍCITAS EN LA PROPIA FUNCIONALIDAD
        // ========================================================
        const hasDirectRules = (Array.isArray(feature.allowed_roles) && feature.allowed_roles.length > 0) ||
            (Array.isArray(feature.allowed_users) && feature.allowed_users.length > 0);

        if (hasDirectRules) {
            return {
                allowed: false,
                reason: `No posees ninguno de los roles autorizados para utilizar esta función (\`${featureKey}\`).`,
                category: feature.category,
                featureKey,
                featureName: feature.name
            };
        }

        // ========================================================
        // REGLA 5: EVALUACIÓN POR CATEGORÍA (SIN REGLAS DIRECTAS)
        // Las funciones OPERATIVO y CONSULTA son accesibles para todos si no tienen restricción directa,
        // evitando bloqueos accidentales al restringir comandos administrativos del mismo módulo.
        // ========================================================
        if (feature.category === CATEGORIES.OPERATIVO) {
            return {
                allowed: true,
                reason: `Función operativa de acceso general autorizada.`,
                category: feature.category,
                featureKey,
                featureName: feature.name
            };
        }

        if (feature.category === CATEGORIES.CONSULTA) {
            return {
                allowed: true,
                reason: context.isSelf ? `Consulta personal autorizada para el titular.` : `Consulta informativa institucional autorizada.`,
                category: feature.category,
                featureKey,
                featureName: feature.name
            };
        }

        if (feature.category === CATEGORIES.ADMINISTRATIVO) {
            const parentHint = FEATURE_PARENT_MAP[featureKey] ? ` o \`${FEATURE_PARENT_MAP[featureKey]}\`` : "";
            return {
                allowed: false,
                reason: `Esta función administrativa requiere autorización del Alto Mando o tener un rol asignado en \`${featureKey}\`${parentHint} mediante \`/permisos\`.`,
                category: feature.category,
                featureKey,
                featureName: feature.name
            };
        }

        return {
            allowed: false,
            reason: `Función personalizada restringida sin asignación de roles activa en \`${featureKey}\`.`,
            category: feature.category,
            featureKey,
            featureName: feature.name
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
        const inherited = this.getInheritedPermissions(featureKey);

        const ownRoles = (feature?.allowed_roles || []).map(r => `<@&${r}>`);
        const inhRoles = inherited.inheritedRoles
            .filter(r => !(feature?.allowed_roles || []).includes(r))
            .map(r => `<@&${r}> *(heredado)*`);
        const allRolesDisplay = [...ownRoles, ...inhRoles];

        const rolesList = allRolesDisplay.length > 0
            ? allRolesDisplay.join(", ")
            : (feature?.category === CATEGORIES.OPERATIVO || feature?.category === CATEGORIES.CONSULTA
                ? "*Acceso general abierto*"
                : "*Solo Alto Mando (sin roles asignados)*");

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

    /**
     * Persiste una actualización de configuración mediante UPSERT seguro (SQLite y PostgreSQL),
     * actualiza la caché en memoria y registra la auditoría correspondiente.
     */
    async _persistFeature(featureKey, updates, actor, auditAction) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);

        const oldConfig = { ...feature };
        const now = Date.now();
        const actorId = actor?.id || (typeof actor === "string" ? actor : "ADMIN");

        const nextFeature = {
            ...feature,
            ...updates,
            allowed_roles: normalizeIdList(updates.allowed_roles ?? feature.allowed_roles),
            allowed_users: normalizeIdList(updates.allowed_users ?? feature.allowed_users),
            require_institutional_role: false,
            updated_by: actorId,
            updated_at: now
        };

        await this.bot.db.run(
            `
            INSERT INTO permissions_config (
                feature_key, module_name, name, description, category,
                allowed_roles, allowed_users, require_institutional_role,
                enabled, updated_by, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
            ON CONFLICT(feature_key) DO UPDATE SET
                category = excluded.category,
                allowed_roles = excluded.allowed_roles,
                allowed_users = excluded.allowed_users,
                require_institutional_role = 0,
                enabled = excluded.enabled,
                updated_by = excluded.updated_by,
                updated_at = excluded.updated_at
            `,
            [
                featureKey,
                nextFeature.module_name,
                nextFeature.name,
                nextFeature.description || "",
                nextFeature.category,
                JSON.stringify(nextFeature.allowed_roles),
                JSON.stringify(nextFeature.allowed_users),
                nextFeature.enabled ? 1 : 0,
                actorId,
                now
            ]
        );

        this.cache.set(featureKey, nextFeature);
        await this._recordAudit(auditAction, actor, featureKey, oldConfig, nextFeature);
        return nextFeature;
    }

    async setRoles(featureKey, roleIds, actor) {
        return this._persistFeature(featureKey, { allowed_roles: normalizeIdList(roleIds) }, actor, "SET_ROLES");
    }

    async setUsers(featureKey, userIds, actor) {
        return this._persistFeature(featureKey, { allowed_users: normalizeIdList(userIds) }, actor, "SET_USERS");
    }

    async addRole(featureKey, roleId, actor) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);
        const roles = new Set(feature.allowed_roles || []);
        roles.add(String(roleId).trim());
        return this._persistFeature(featureKey, { allowed_roles: Array.from(roles) }, actor, "ROLE_ADD");
    }

    async removeRole(featureKey, roleId, actor) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);
        const targetId = String(roleId).trim();
        const updatedRoles = (feature.allowed_roles || []).filter(id => String(id).trim() !== targetId);
        return this._persistFeature(featureKey, { allowed_roles: updatedRoles }, actor, "ROLE_REMOVE");
    }

    async addUser(featureKey, userId, actor) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);
        const users = new Set(feature.allowed_users || []);
        users.add(String(userId).trim());
        return this._persistFeature(featureKey, { allowed_users: Array.from(users) }, actor, "USER_ADD");
    }

    async removeUser(featureKey, userId, actor) {
        const feature = this.getFeature(featureKey);
        if (!feature) throw new Error(`Funcionalidad no encontrada: ${featureKey}`);
        const targetId = String(userId).trim();
        const updatedUsers = (feature.allowed_users || []).filter(id => String(id).trim() !== targetId);
        return this._persistFeature(featureKey, { allowed_users: updatedUsers }, actor, "USER_REMOVE");
    }

    async setCategory(featureKey, newCategory, actor) {
        const valid = Object.values(CATEGORIES);
        if (!valid.includes(newCategory)) {
            throw new Error(`Categoría inválida: ${newCategory}. Opciones válidas: ${valid.join(", ")}`);
        }
        return this._persistFeature(featureKey, { category: newCategory }, actor, "CATEGORY_CHANGE");
    }

    async setRequireInstitutional(featureKey, requireBool, actor) {
        return this._persistFeature(featureKey, { require_institutional_role: false }, actor, "REQUIRE_INSTITUTIONAL_CHANGE");
    }

    async setEnabled(featureKey, enabledBool, actor) {
        return this._persistFeature(
            featureKey,
            { enabled: Boolean(enabledBool) },
            actor,
            enabledBool ? "FEATURE_ENABLE" : "FEATURE_DISABLE"
        );
    }

    /**
     * Asigna o retira un rol en las funcionalidades restringidas (Administrativas/Personalizadas) de un módulo.
     * No restringe funciones abiertas (OPERATIVO/CONSULTA) al agregar, para evitar bloquear a la tropa.
     */
    async setModuleRole(moduleName, action, roleId, actor) {
        const features = this.getFeaturesByModule(moduleName);
        if (!features.length) throw new Error(`Módulo no encontrado: ${moduleName}`);

        const results = [];
        for (const f of features) {
            if (action === "agregar") {
                const isRestricted = f.category === CATEGORIES.ADMINISTRATIVO || f.category === CATEGORIES.PERSONALIZADO || (f.allowed_roles && f.allowed_roles.length > 0);
                if (!isRestricted) continue;
                results.push(await this.addRole(f.feature_key, roleId, actor));
            } else {
                if ((f.allowed_roles || []).includes(String(roleId).trim())) {
                    results.push(await this.removeRole(f.feature_key, roleId, actor));
                }
            }
        }
        return results;
    }

    async resetFeature(featureKey, actor) {
        const def = DEFAULT_PERMISSIONS[featureKey];
        if (!def) throw new Error(`No existe configuración por defecto para: ${featureKey}`);
        return this._persistFeature(
            featureKey,
            {
                category: def.category,
                allowed_roles: [...(def.allowed_roles || [])],
                allowed_users: [...(def.allowed_users || [])],
                enabled: def.enabled !== false
            },
            actor,
            "RESET"
        );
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
