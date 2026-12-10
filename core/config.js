// core/config.js
"use strict";

require("dotenv").config();
const { PermissionFlagsBits } = require("discord.js");

function splitIds(value) {
    return String(value || "")
        .split(",")
        .map(id => id.trim())
        .filter(Boolean);
}

const parsedGenerals = (process.env.GENERALS_IDS || process.env.ALTO_MANDO_IDS)
    ? splitIds(process.env.GENERALS_IDS || process.env.ALTO_MANDO_IDS)
    : [
        "1398131944872480890",
        "1420882354775527484",
        "1392985835355508766",
        "1396673898984112168",
        "434520425288957956"
    ];

// Canales principales resueltos con prioridad para nombres claros de entorno
const chHoursPanel = process.env.CHANNEL_HOURS_PANEL || process.env.CHANNEL_PRINCIPAL || "1398132225223950469";
const chWeeklyClosing = process.env.CHANNEL_WEEKLY_CLOSING || process.env.CHANNEL_REPORT || "1443688275608080394";
const chLogs = process.env.CHANNEL_LOGS || "1416997231499935875";
const chLiveStatus = process.env.CHANNEL_HOURS_LIVE_STATUS || process.env.CHANNEL_LIVE_STATUS || chHoursPanel;
const chSanctions = process.env.CHANNEL_SANCTIONS || "1518745086031298782";
const chSanctionsLogs = process.env.CHANNEL_SANCTIONS_LOGS || "1444087102701834280";
const chAuditBackups = process.env.CHANNEL_AUDIT_BACKUPS || process.env.CHANNEL_AUDIT || chLogs;
const chVerifyRequests = process.env.CHANNEL_VERIFY_REQUESTS || process.env.CHANNEL_VERIFICATION || chLogs;
const chVerifyPanel = process.env.CHANNEL_VERIFY_PANEL || process.env.CHANNEL_VERIFICATION_PANEL || chHoursPanel;
const chArrests = process.env.CHANNEL_ARRESTS || chSanctions;
const chSupplies = process.env.CHANNEL_SUPPLIES || null;
const chSuppliesThreads = process.env.CHANNEL_SUPPLIES_THREADS || chSupplies;
const chAbsencesPanel = process.env.CHANNEL_ABSENCES_PANEL || process.env.CHANNEL_ABSENCES || chHoursPanel;
const chVerifyRejections = process.env.CHANNEL_VERIFY_REJECTIONS || process.env.CHANNEL_VERIFICATION_REJECTIONS || null;
const chPersonnelPanel = process.env.CHANNEL_PERSONNEL_PANEL || null;
const chDischargesLogs = process.env.CHANNEL_DISCHARGES_LOGS || chSanctionsLogs || chLogs;
const chDischargesPublic = process.env.CHANNEL_DISCHARGES || process.env.CHANNEL_BAJAS || null;
const chVetoes = process.env.CHANNEL_VETOES || process.env.CHANNEL_VETOS || null;

const institutionShieldUrl = (process.env.INSTITUTION_SHIELD_URL || "").trim() || null;

const config = {
    token: process.env.DISCORD_TOKEN,
    guildId: process.env.GUILD_ID || "1359765875636310058",
    clientId: process.env.CLIENT_ID,
    databaseUrl: process.env.DATABASE_URL || null,

    // Identidad visual institucional centralizada (Fase 5)
    institutionShieldUrl,

    // Mandos y oficiales autorizados (IDs de roles o usuarios)
    generals: parsedGenerals,

    // Roles institucionales centrales
    roles: {
        verifiedRoleIds: splitIds(process.env.VERIFIED_ROLE_IDS),
        unverifiedRoleIds: splitIds(process.env.UNVERIFIED_ROLE_IDS),
        institutionalRoleIds: splitIds(process.env.INSTITUTIONAL_ROLE_IDS)
    },

    // Canales del servidor accesibles tanto por nombre tradicional como por nombre claro
    channels: {
        // Nombres claros recomendados
        hoursPanel: chHoursPanel,
        weeklyClosing: chWeeklyClosing,
        hoursLiveStatus: chLiveStatus,
        logs: chLogs,
        auditBackups: chAuditBackups,
        verifyPanel: chVerifyPanel,
        verifyRequests: chVerifyRequests,
        verifyRejections: chVerifyRejections,
        arrests: chArrests,
        supplies: chSupplies,
        suppliesThreads: chSuppliesThreads,
        sanctions: chSanctions,
        sanctionsLogs: chSanctionsLogs,
        absencesPanel: chAbsencesPanel,
        personnelPanel: chPersonnelPanel,
        dischargesLogs: chDischargesLogs,
        dischargesPublic: chDischargesPublic,
        vetoes: chVetoes,

        // Compatibilidad con código existente
        principal: chHoursPanel,
        report: chWeeklyClosing,
        liveStatus: chLiveStatus,
        auditBackup: chAuditBackups,
        verification: chVerifyRequests,
        verificationPanel: chVerifyPanel,
        absences: chAbsencesPanel
    },

    colors: {
        primary: "#2d5a27",
        ui: "#2d5a27",
        embed: "#3b6b34",
        log: "#1f2a1a",
        warning: "#c29d2a",
        danger: "#8b1e1e",
        success: "#4b8b3b",
        militaryGold: "#d4af37"
    },

    /**
     * Aplica el escudo oficial de la institución como thumbnail si está configurado en INSTITUTION_SHIELD_URL.
     */
    applyInstitutionThumbnail(embed) {
        if (embed && config.institutionShieldUrl) {
            embed.setThumbnail(config.institutionShieldUrl);
        }
        return embed;
    },

    // Verificador universal de permisos de Mando / General / Administrador
    isGeneral(memberOrUser) {
        if (!memberOrUser) return false;
        const id = typeof memberOrUser === "string" ? memberOrUser : (memberOrUser.id || memberOrUser.user?.id);
        if (!id) return false;

        // 1. Verificar por ID directo de usuario en lista de generales/alto mando
        if (config.generals.includes(id)) return true;

        // 2. Si es el propietario del servidor (Guild Owner)
        const guild = memberOrUser.guild;
        if (guild && guild.ownerId === id) return true;

        // 3. Si posee permisos nativos de Administrador o Gestionar Servidor en Discord
        const perms = memberOrUser.permissions;
        if (perms && typeof perms.has === "function") {
            try {
                if (perms.has(PermissionFlagsBits.Administrator) || perms.has(PermissionFlagsBits.ManageGuild)) {
                    return true;
                }
            } catch (_) {}
        }

        // 4. Verificar por roles (tanto GuildMember con .roles.cache como APIGuildMember con .roles como array)
        if (memberOrUser.roles) {
            const roleIds = memberOrUser.roles.cache
                ? Array.from(memberOrUser.roles.cache.keys())
                : (Array.isArray(memberOrUser.roles) ? memberOrUser.roles : []);

            if (roleIds.some(rId => config.generals.includes(rId))) {
                return true;
            }
        }

        return false;
    }
};

module.exports = config;
