// modules/personnel/service.js
"use strict";

const { EmbedBuilder } = require("discord.js");
const coreConfig = require("../../core/config");
const {
    RANK_HIERARCHY,
    KNOWN_DIVISIONS,
    isSeparatorRole,
    cleanRoleDisplayName,
    classifySectionKind,
    parseGuildRoleStructure,
    resolveMemberRank,
    resolveMemberDivisionDetails,
    rankCodeFor
} = require("../../core/identity");

function normalizeText(text) {
    return String(text || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
}

/**
 * Suma meses calendario exactos a un timestamp en milisegundos.
 * Ej: 31 de enero + 1 mes calendario = 28/29 de febrero (no 30 días fijos).
 */
function addCalendarMonths(timestampMs, months = 1) {
    const base = new Date(Number(timestampMs) || Date.now());
    const day = base.getDate();
    const res = new Date(base.getTime());
    res.setDate(1);
    res.setMonth(res.getMonth() + months);
    const maxDay = new Date(res.getFullYear(), res.getMonth() + 1, 0).getDate();
    res.setDate(Math.min(day, maxDay));
    return res.getTime();
}

/**
 * Resuelve roles institucionales configurados en .env.
 */
async function resolveInstitutionalRole(guild) {
    if (!guild) return null;

    if (guild.roles.cache.size <= 1) {
        await guild.roles.fetch().catch(() => null);
    }

    const candidates = [
        ...(coreConfig.roles?.verifiedRoleIds || []),
        ...(coreConfig.roles?.institutionalRoleIds || [])
    ].filter(Boolean);

    for (const rId of candidates) {
        const role = guild.roles.cache.get(rId) || await guild.roles.fetch(rId).catch(() => null);
        if (role) return role;
    }

    return null;
}

/**
 * Determina todos los roles institucionales que posee un miembro y deben retirarse en una baja.
 */
async function collectInstitutionalRolesToRemove(guild, member, bot = null) {
    if (!guild || !member) return [];

    const sanctionRoles = [];
    try {
        const sanctionsCfg = require("../sanctions/config");
        const sRoles = await sanctionsCfg.getRoles(bot?.db);
        sanctionRoles.push(sRoles.separator, sRoles.call, sRoles.adv1, sRoles.adv2, sRoles.adv3);
    } catch (_) {}

    const configuredIds = new Set([
        ...(coreConfig.roles?.verifiedRoleIds || []),
        ...(coreConfig.roles?.institutionalRoleIds || []),
        ...sanctionRoles,
        process.env.ROLE_WARNING_SEPARATOR_ID,
        process.env.ROLE_SEPARATOR_WARNINGS,
        process.env.ROLE_WARNING_CALL_ID,
        process.env.ROLE_CALL_OF_ATTENTION_ID,
        process.env.ROLE_WARNING_1_ID,
        process.env.ROLE_WARNING_2_ID,
        process.env.ROLE_WARNING_3_ID
    ].filter(Boolean));

    // Identificar jerarquía completa del servidor (divisiones, rangos de división, áreas, cursos, medallas)
    // excluyendo facciones aliadas externas como Policía Nacional.
    const structure = parseGuildRoleStructure(guild, member.roles.cache);
    const externalFactionIds = new Set();
    for (const ext of (structure.externalFactions || [])) {
        if (ext.separatorRole?.id) externalFactionIds.add(ext.separatorRole.id);
        for (const r of (ext.roles || [])) {
            if (r?.id) externalFactionIds.add(r.id);
        }
    }

    const militaryStructureIds = new Set();
    for (const div of (structure.divisions || [])) {
        if (div.separatorRole?.id) militaryStructureIds.add(div.separatorRole.id);
        for (const r of (div.rankRoles || [])) {
            if (r?.id) militaryStructureIds.add(r.id);
        }
    }
    for (const area of (structure.areas || [])) {
        if (area.separatorRole?.id) militaryStructureIds.add(area.separatorRole.id);
        for (const r of (area.rankRoles || [])) {
            if (r?.id) militaryStructureIds.add(r.id);
        }
    }
    for (const r of [...(structure.courses || []), ...(structure.medals || [])]) {
        if (r?.id) militaryStructureIds.add(r.id);
    }

    const removableSeparatorKinds = new Set([
        "RANKS",
        "DIVISIONS_MASTER",
        "AREA",
        "COURSES",
        "MEDALS",
        "SANCTIONS"
    ]);

    const rankKeywords = RANK_HIERARCHY.flatMap(r => r.keywords.map(k => normalizeText(k)));
    const divKeywords = KNOWN_DIVISIONS.flatMap(d => d.keywords.map(k => normalizeText(k)));

    const toRemove = [];
    for (const role of member.roles.cache.values()) {
        if (role.id === guild.id || role.managed) continue;
        if (externalFactionIds.has(role.id)) continue;

        if (configuredIds.has(role.id) || militaryStructureIds.has(role.id)) {
            toRemove.push(role);
            continue;
        }

        const cleanNorm = normalizeText(cleanRoleDisplayName(role.name));
        if (isSeparatorRole(role.name)) {
            const sepKind = classifySectionKind(cleanNorm);
            if (removableSeparatorKinds.has(sepKind)) {
                toRemove.push(role);
            }
            continue;
        }

        if (/\bejercito\s*nacional\b/.test(cleanNorm) || /^verificad[oa]s?$/.test(cleanNorm)) {
            toRemove.push(role);
            continue;
        }

        const roleNorm = normalizeText(role.name);
        const matchesRank = rankKeywords.some(kw => {
            const regex = new RegExp(`(^|[\\s_\\-\\[\\](){}|/])${kw}([\\s_\\-\\[\\](){}|/]|$)`, "i");
            return regex.test(roleNorm) || roleNorm === kw;
        });
        const matchesDiv = divKeywords.some(kw => {
            const regex = new RegExp(`(^|[\\s_\\-\\[\\](){}|/])${kw}([\\s_\\-\\[\\](){}|/]|$)`, "i");
            return regex.test(roleNorm) || (kw.length >= 4 && roleNorm.includes(kw));
        });

        if (matchesRank || matchesDiv) {
            toRemove.push(role);
        }
    }

    return toRemove;
}

/**
 * Cierra y retira al usuario de todos los sistemas operativos activos dentro de una transacción SQL.
 */
async function purgeUserFromOperationalSystemsTx(tx, { targetUserId, actorId, actorTag, reason, now }) {
    const cleanReason = String(reason || "Baja institucional").slice(0, 300);

    // 1. Servicio de horas activo -> cerrar turno y guardarlo en historial
    let dutyClosed = 0;
    const active = await tx.get("SELECT * FROM hours_active WHERE user_id = ?", [targetUserId]).catch(() => null);
    if (active) {
        let totalPaused = Number(active.total_paused || 0);
        if (active.paused_at) {
            totalPaused += Math.max(0, now - Number(active.paused_at));
        }
        const minutes = Math.max(1, Math.floor((now - Number(active.start) - totalPaused) / 60000));
        await tx.run(
            'INSERT INTO hours_sessions (user_id, start, "end", duration) VALUES (?, ?, ?, ?)',
            [targetUserId, active.start, now, minutes]
        );
        await tx.run("DELETE FROM hours_active WHERE user_id = ?", [targetUserId]);
        dutyClosed = 1;
    }

    // 2. Ausencias activas -> finalizarlas para que no sigan contando en el panel
    const absRes = await tx.run(
        "UPDATE absences SET status = 'ENDED', ended_at = ? WHERE user_id = ? AND status = 'ACTIVE'",
        [now, targetUserId]
    ).catch(() => ({ changes: 0 }));
    const absencesClosed = Number(absRes?.changes || absRes?.rowCount || 0);

    // 3. Solicitudes de verificación pendientes
    const pendingVerifications = await tx.all(
        "SELECT * FROM verification_requests WHERE user_id = ? AND status = 'PENDING'",
        [targetUserId]
    ).catch(() => []);
    if (pendingVerifications.length > 0) {
        await tx.run(
            `
            UPDATE verification_requests
            SET status = 'DENIED', reviewed_by = ?, reviewed_at = ?, rejection_reason = ?
            WHERE user_id = ? AND status = 'PENDING'
            `,
            [actorId, now, `Cancelada por baja institucional: ${cleanReason}`, targetUserId]
        );
    }

    // 4. Solicitudes de ascenso pendientes
    const pendingPromotions = await tx.all(
        "SELECT * FROM promotion_requests WHERE user_id = ? AND status = 'PENDIENTE'",
        [targetUserId]
    ).catch(() => []);
    if (pendingPromotions.length > 0) {
        await tx.run(
            `
            UPDATE promotion_requests
            SET status = 'RECHAZADO',
                rejection_reason = ?,
                reviewed_by = ?,
                reviewed_by_tag = ?,
                reviewed_at = ?,
                updated_at = ?
            WHERE user_id = ? AND status = 'PENDIENTE'
            `,
            [`Cancelada por baja institucional: ${cleanReason}`, actorId, actorTag, now, now, targetUserId]
        );
    }

    // 5. Procesos de reclutamiento, entregas de fase y citas abiertas
    const activeProcesses = await tx.all(
        `
        SELECT * FROM recruitment_processes
        WHERE applicant_id = ? AND status NOT IN ('APROBADO', 'RECHAZADO', 'CANCELADO')
        `,
        [targetUserId]
    ).catch(() => []);
    if (activeProcesses.length > 0) {
        await tx.run(
            `
            UPDATE recruitment_processes
            SET status = 'CANCELADO', closed_at = ?, closed_by = ?, close_reason = ?, updated_at = ?
            WHERE applicant_id = ? AND status NOT IN ('APROBADO', 'RECHAZADO', 'CANCELADO')
            `,
            [now, actorId, `Baja institucional: ${cleanReason}`, now, targetUserId]
        );
    }

    const activeSubmissions = await tx.all(
        `
        SELECT * FROM recruitment_phase_submissions
        WHERE applicant_id = ? AND status IN ('PENDIENTE_ASIGNACION', 'CITA_ASIGNADA')
        `,
        [targetUserId]
    ).catch(() => []);
    if (activeSubmissions.length > 0) {
        await tx.run(
            `
            UPDATE recruitment_phase_submissions
            SET status = 'CANCELADO'
            WHERE applicant_id = ? AND status IN ('PENDIENTE_ASIGNACION', 'CITA_ASIGNADA')
            `,
            [targetUserId]
        );
    }

    await tx.run(
        `
        UPDATE recruitment_appointments
        SET status = 'CANCELADO', updated_at = ?
        WHERE applicant_id = ? AND status IN ('CITA_ASIGNADA', 'APLAZADA')
        `,
        [now, targetUserId]
    ).catch(() => null);

    // 6. Hilos personales de abastecimiento activos -> marcar INACTIVE
    const activeSupplyThreads = await tx.all(
        "SELECT * FROM supply_threads WHERE user_id = ? AND status = 'ACTIVE'",
        [targetUserId]
    ).catch(() => []);
    if (activeSupplyThreads.length > 0) {
        await tx.run(
            "UPDATE supply_threads SET status = 'INACTIVE', updated_at = ? WHERE user_id = ? AND status = 'ACTIVE'",
            [now, targetUserId]
        );
    }

    // 7. Permisos individuales concedidos al usuario
    const permRes = await tx.run(
        "DELETE FROM user_command_permissions WHERE user_id = ?",
        [targetUserId]
    ).catch(() => ({ changes: 0 }));
    const permissionsRevoked = Number(permRes?.changes || permRes?.rowCount || 0);

    return {
        dutyClosed,
        absencesClosed,
        verificationsClosed: pendingVerifications.length,
        promotionsClosed: pendingPromotions.length,
        recruitmentsClosed: activeProcesses.length,
        appointmentsClosed: activeSubmissions.length,
        supplyThreadsClosed: activeSupplyThreads.length,
        permissionsRevoked,
        canceledVerifications: pendingVerifications,
        canceledPromotions: pendingPromotions,
        canceledProcesses: activeProcesses,
        canceledSubmissions: activeSubmissions,
        supplyThreads: activeSupplyThreads
    };
}

/**
 * Sincroniza paneles en vivo, tarjetas de Discord, hilos y caché de permisos tras purgar los sistemas.
 */
async function syncExternalSystemsAfterPurge(bot, guild, { targetUserId, actorId, actorTag, reason, cleaned }) {
    const cleanReason = String(reason || "Baja institucional").slice(0, 400);

    // 1. Paneles en vivo de horas y ausencias
    try {
        await bot.modules?.hours?.livePanel?.update(bot);
    } catch (_) {}

    try {
        await bot.modules?.absences?.ui?.update(bot);
    } catch (_) {}

    // 2. Caché de permisos si se revocaron permisos individuales
    if (cleaned.permissionsRevoked > 0) {
        try {
            const pm = bot.permissionManager || require("../../core/permissions").permissionManager;
            await pm?.reloadCache?.();
        } catch (_) {}
    }

    // 3. Actualizar tarjetas pendientes de verificación en Discord
    for (const req of (cleaned.canceledVerifications || [])) {
        try {
            const ch = bot.client?.channels?.cache?.get?.(req.channel_id)
                || await bot.client?.channels?.fetch?.(req.channel_id).catch(() => null);
            if (!ch?.isTextBased?.()) continue;
            const msg = await ch.messages.fetch(req.message_id).catch(() => null);
            if (!msg) continue;

            const updatedEmbed = EmbedBuilder.from(msg.embeds?.[0] || new EmbedBuilder())
                .setColor(coreConfig.colors.danger)
                .setTitle("<:forbidden:1568246186702274733> Solicitud cancelada por baja institucional")
                .addFields(
                    { name: "Procesado por", value: `<@${actorId}>`, inline: true },
                    { name: "Motivo", value: cleanReason, inline: false }
                );

            await msg.edit({
                content: `<:forbidden:1568246186702274733> Solicitud cancelada automáticamente por baja institucional.`,
                embeds: [updatedEmbed],
                components: []
            }).catch(() => null);
        } catch (_) {}
    }

    // 4. Actualizar despachos de ascensos pendientes en Discord
    if ((cleaned.canceledPromotions || []).length > 0) {
        let embedsModule = null;
        try { embedsModule = require("../promotions/embeds"); } catch (_) {}

        for (const req of cleaned.canceledPromotions) {
            if (!req.dispatch_channel_id || !req.dispatch_message_id) continue;
            try {
                const ch = guild?.channels?.cache?.get?.(req.dispatch_channel_id)
                    || bot.client?.channels?.cache?.get?.(req.dispatch_channel_id)
                    || await bot.client?.channels?.fetch?.(req.dispatch_channel_id).catch(() => null);
                if (!ch?.isTextBased?.()) continue;
                const msg = await ch.messages.fetch(req.dispatch_message_id).catch(() => null);
                if (!msg) continue;

                const updatedReq = {
                    ...req,
                    status: "RECHAZADO",
                    rejection_reason: `Cancelada por baja institucional: ${cleanReason}`,
                    reviewed_by: actorId,
                    reviewed_by_tag: actorTag
                };
                if (embedsModule?.buildDispatchEmbed) {
                    const { embed, components } = embedsModule.buildDispatchEmbed(updatedReq, null, {
                        action: "RECHAZADO",
                        reviewer: { id: actorId, user: { tag: actorTag } },
                        reason: updatedReq.rejection_reason
                    });
                    await msg.edit({ embeds: [embed], components }).catch(() => null);
                } else {
                    await msg.edit({ components: [] }).catch(() => null);
                }
            } catch (_) {}
        }
    }

    // 5. Actualizar citas y tickets de reclutamiento cancelados
    if ((cleaned.canceledSubmissions || []).length > 0) {
        try {
            const appointmentService = require("../recruitment/services/appointmentService");
            for (const sub of cleaned.canceledSubmissions) {
                await appointmentService.refreshAppointmentMessage(bot, sub.id).catch(() => null);
            }
        } catch (_) {}
    }

    for (const proc of (cleaned.canceledProcesses || [])) {
        try {
            const ch = bot.client?.channels?.cache?.get?.(proc.channel_id)
                || await bot.client?.channels?.fetch?.(proc.channel_id).catch(() => null);
            if (ch?.isTextBased?.()) {
                await ch.send({
                    content: `⛔ **Proceso de reclutamiento cancelado automáticamente** por baja institucional de <@${targetUserId}> (**Motivo:** ${cleanReason}).`
                }).catch(() => null);
            }
        } catch (_) {}
    }

    // 6. Retirar acceso y archivar hilo/canal personal de abastecimientos sin borrar su historial
    for (const st of (cleaned.supplyThreads || [])) {
        if (!st?.thread_id) continue;
        try {
            const target = guild?.channels?.cache?.get?.(st.thread_id)
                || bot.client?.channels?.cache?.get?.(st.thread_id)
                || await bot.client?.channels?.fetch?.(st.thread_id).catch(() => null);
            if (!target) continue;

            if (target.isThread?.()) {
                await target.members?.remove?.(targetUserId).catch(() => null);
                await target.setLocked?.(true, `Baja institucional de ${targetUserId}`).catch(() => null);
                await target.setArchived?.(true, `Baja institucional de ${targetUserId}`).catch(() => null);
            } else if (target.permissionOverwrites?.edit) {
                await target.permissionOverwrites.edit(targetUserId, { ViewChannel: false }).catch(() => null);
            }
        } catch (_) {}
    }
}

function formatCleanedSystemsSummary(cleaned = {}, removedRolesCount = 0) {
    const parts = [];
    if (cleaned.dutyClosed) parts.push(`Turno activo cerrado (${cleaned.dutyClosed})`);
    if (cleaned.absencesClosed) parts.push(`Ausencias finalizadas (${cleaned.absencesClosed})`);
    if (cleaned.verificationsClosed) parts.push(`Verificaciones canceladas (${cleaned.verificationsClosed})`);
    if (cleaned.promotionsClosed) parts.push(`Ascensos cancelados (${cleaned.promotionsClosed})`);
    if (cleaned.recruitmentsClosed) parts.push(`Reclutamientos cancelados (${cleaned.recruitmentsClosed})`);
    if (cleaned.supplyThreadsClosed) parts.push(`Hilos de abastecimiento cerrados (${cleaned.supplyThreadsClosed})`);
    if (cleaned.permissionsRevoked) parts.push(`Permisos individuales revocados (${cleaned.permissionsRevoked})`);
    if (removedRolesCount > 0) parts.push(`Roles retirados (${removedRolesCount})`);
    return parts.length > 0 ? parts.join(" • ") : "Bloqueo operativo aplicado (sin registros activos pendientes)";
}

function getAuditLogChannelId() {
    return coreConfig.channels.dischargesLogs || coreConfig.channels.sanctionsLogs || coreConfig.channels.logs || null;
}

async function sendAuditEmbed(bot, embed) {
    const channelId = getAuditLogChannelId();
    if (!channelId) return;
    const channel = await bot.client.channels.fetch(channelId).catch(() => null);
    if (channel?.isTextBased()) {
        await channel.send({ embeds: [embed] }).catch(() => null);
    }
}

async function resolvePublicPersonnelChannel(bot, guild, { metaKey, envIds = [], exactNames = [], fallbackKeyword = "" }) {
    const targetGuild = guild || bot?.client?.guilds?.cache?.first?.() || null;

    if (bot?.db && metaKey) {
        try {
            const row = await bot.db.get("SELECT value FROM hours_meta WHERE key = ?", [metaKey]);
            if (row?.value) {
                const ch = targetGuild?.channels?.cache?.get?.(row.value)
                    || await bot.client?.channels?.fetch?.(row.value).catch(() => null);
                if (ch?.isTextBased?.()) return { channel: ch, source: "DB" };
            }
        } catch (_) {}
    }

    for (const envId of envIds) {
        if (!envId) continue;
        const ch = targetGuild?.channels?.cache?.get?.(envId)
            || await bot.client?.channels?.fetch?.(envId).catch(() => null);
        if (ch?.isTextBased?.()) return { channel: ch, source: "ENV" };
    }

    if (targetGuild?.channels) {
        const fetched = targetGuild.channels.fetch
            ? await targetGuild.channels.fetch().catch(() => targetGuild.channels.cache)
            : targetGuild.channels.cache;
        const list = fetched?.values ? Array.from(fetched.values()) : [];
        const textChannels = list.filter(c => c && c.isTextBased?.() && c.name);
        const exactSet = new Set(exactNames);
        const found = textChannels.find(c => exactSet.has(normalizeText(c.name)))
            || (fallbackKeyword ? textChannels.find(c => normalizeText(c.name).includes(fallbackKeyword)) : null);
        if (found) return { channel: found, source: "AUTO" };
    }

    return { channel: null, source: null };
}

function resolveVetoesChannel(bot, guild = null) {
    return resolvePublicPersonnelChannel(bot, guild, {
        metaKey: "personnel_vetoes_channelId",
        envIds: [process.env.CHANNEL_VETOES, process.env.CHANNEL_VETOS, coreConfig.channels.vetoes],
        exactNames: ["vetos", "vetados", "registro-vetos", "boletin-vetos", "vetos-institucionales", "lista-negra"],
        fallbackKeyword: "veto"
    });
}

function resolveDischargesChannel(bot, guild = null) {
    return resolvePublicPersonnelChannel(bot, guild, {
        metaKey: "personnel_discharges_channelId",
        envIds: [process.env.CHANNEL_DISCHARGES, process.env.CHANNEL_BAJAS, coreConfig.channels.dischargesPublic],
        exactNames: ["bajas", "bajas-institucionales", "registro-bajas", "boletin-bajas", "bajas-ejercito", "desvinculaciones"],
        fallbackKeyword: "baja"
    });
}

async function publishPublicPersonnelEmbed(bot, guild, resolveFn, embed) {
    const resolved = await resolveFn(bot, guild);
    if (!resolved.channel) return null;

    const auditId = getAuditLogChannelId();
    if (auditId && resolved.channel.id === auditId) {
        return resolved.channel.id;
    }

    const sent = await resolved.channel.send({ embeds: [embed] }).catch(() => null);
    return sent ? resolved.channel.id : null;
}

function publishPublicVetoEmbed(bot, guild, embed) {
    return publishPublicPersonnelEmbed(bot, guild, resolveVetoesChannel, embed);
}

function publishPublicDischargeEmbed(bot, guild, embed) {
    return publishPublicPersonnelEmbed(bot, guild, resolveDischargesChannel, embed);
}

module.exports = {
    addCalendarMonths,
    resolveInstitutionalRole,
    collectInstitutionalRolesToRemove,

    async setVetoesChannel(bot, channelId) {
        if (!bot?.db || !channelId) return false;
        await bot.db.run(
            "INSERT INTO hours_meta (key, value) VALUES ('personnel_vetoes_channelId', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [channelId]
        );
        return true;
    },

    async getVetoesChannelInfo(bot, guild = null) {
        return resolveVetoesChannel(bot, guild);
    },

    async setDischargesChannel(bot, channelId) {
        if (!bot?.db || !channelId) return false;
        await bot.db.run(
            "INSERT INTO hours_meta (key, value) VALUES ('personnel_discharges_channelId', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [channelId]
        );
        return true;
    },

    async getDischargesChannelInfo(bot, guild = null) {
        return resolveDischargesChannel(bot, guild);
    },

    /**
     * Expira de forma persistente los vetos temporales cuya fecha de finalización ya venció.
     */
    async expireVetoes(bot, userId = null) {
        const now = Date.now();
        if (userId) {
            await bot.db.run(
                `
                UPDATE institutional_vetoes
                SET status = 'EXPIRED'
                WHERE user_id = ? AND veto_type = 'TEMPORAL' AND status = 'ACTIVE' AND end_date IS NOT NULL AND end_date <= ?
                `,
                [userId, now]
            );
        } else {
            await bot.db.run(
                `
                UPDATE institutional_vetoes
                SET status = 'EXPIRED'
                WHERE veto_type = 'TEMPORAL' AND status = 'ACTIVE' AND end_date IS NOT NULL AND end_date <= ?
                `,
                [now]
            );
        }
    },

    /**
     * Obtiene el veto activo (si existe) tras verificar expiraciones persistentes.
     */
    async getActiveVeto(bot, userId) {
        await this.expireVetoes(bot, userId);
        return bot.db.get(
            `
            SELECT * FROM institutional_vetoes
            WHERE user_id = ? AND status = 'ACTIVE'
            ORDER BY id DESC LIMIT 1
            `,
            [userId]
        );
    },

    /**
     * Verifica si un usuario está impedido de realizar actividades institucionales (baja, veto o bloqueo).
     */
    async isBlockedFromActivity(bot, userId) {
        const veto = await this.getActiveVeto(bot, userId);
        if (veto) {
            const endInfo = veto.veto_type === "PERMANENTE"
                ? "Veto Permanente"
                : `Veto Temporal hasta <t:${Math.floor(Number(veto.end_date) / 1000)}:F>`;
            return {
                blocked: true,
                source: "VETO",
                reason: `${endInfo} — ${veto.reason}`
            };
        }

        const profile = await bot.db.get(
            "SELECT institutional_status, discharge_reason FROM soldier_profiles WHERE user_id = ?",
            [userId]
        );
        if (profile && (profile.institutional_status === "BAJA" || profile.institutional_status === "INACTIVO")) {
            return {
                blocked: true,
                source: "BAJA",
                reason: profile.discharge_reason || "Personal dado de baja / inactivo en la institución."
            };
        }

        const blocked = await bot.db.get("SELECT reason FROM hours_blocked WHERE user_id = ?", [userId]);
        if (blocked) {
            return {
                blocked: true,
                source: "HOURS_BLOCKED",
                reason: blocked.reason || "Bloqueado por el Alto Mando."
            };
        }

        return { blocked: false, source: null, reason: null };
    },

    /**
     * Lista a los integrantes militares activos o con rango/rol institucional.
     */
    async listFactionMembers(bot, guild, filters = {}) {
        if (!guild) return { role: null, members: [] };

        const role = await resolveInstitutionalRole(guild);
        await guild.members.fetch().catch(() => null);

        const profiles = await bot.db.all("SELECT * FROM soldier_profiles");
        const profileMap = new Map(profiles.map(p => [p.user_id, p]));

        const configuredRoleIds = new Set([
            ...(coreConfig.roles?.verifiedRoleIds || []),
            ...(coreConfig.roles?.institutionalRoleIds || []),
            ...(role ? [role.id] : [])
        ].filter(Boolean));

        const roleMembers = Array.from(guild.members.cache.values()).filter(m => {
            if (m.user.bot) return false;
            const p = profileMap.get(m.id);
            if (p?.institutional_status === "BAJA" || p?.institutional_status === "INACTIVO") return false;
            if (configuredRoleIds.size > 0 && m.roles.cache.some(r => configuredRoleIds.has(r.id))) return true;
            const resolvedRank = resolveMemberRank(m);
            if (resolvedRank?.role) return true;
            if (p && p.institutional_status === "ACTIVE") return true;
            return false;
        });

        const warningsRows = await bot.db.all("SELECT soldier_id, warnings FROM soldier_warnings");
        const warnMap = new Map(warningsRows.map(w => [w.soldier_id, Number(w.warnings || 0)]));

        const activeHours = await bot.db.all("SELECT user_id, paused_at FROM hours_active");
        const activeMap = new Map(activeHours.map(h => [h.user_id, h]));

        const absencesRows = await bot.db.all("SELECT user_id FROM absences WHERE status = 'ACTIVE'");
        const absenceSet = new Set(absencesRows.map(a => a.user_id));

        await this.expireVetoes(bot);
        const vetoesRows = await bot.db.all("SELECT user_id, veto_type FROM institutional_vetoes WHERE status = 'ACTIVE'");
        const vetoMap = new Map(vetoesRows.map(v => [v.user_id, v]));

        let list = roleMembers.map(member => {
            const p = profileMap.get(member.id);
            const resolvedRank = resolveMemberRank(member);
            const divDetails = resolveMemberDivisionDetails(member, "Sin división");
            const resolvedDiv = divDetails.division;
            const rankName = resolvedRank.role ? resolvedRank.rank : (p?.rank || "Sin rango");
            const rankCode = resolvedRank.role ? resolvedRank.code : (p?.rank_code || rankCodeFor(rankName, ""));

            let status = p?.institutional_status || "ACTIVO";
            if (vetoMap.has(member.id)) status = `VETADO (${vetoMap.get(member.id).veto_type})`;
            else if (status === "BAJA" || status === "INACTIVO") status = "BAJA / INACTIVO";
            else if (absenceSet.has(member.id)) status = "AUSENTE";
            else if (activeMap.has(member.id)) status = activeMap.get(member.id).paused_at ? "EN PAUSA" : "EN SERVICIO";
            else status = "ACTIVO";

            return {
                userId: member.id,
                username: member.user.username,
                tag: member.user.tag || member.user.username,
                displayName: p?.display_name || member.displayName || member.user.username,
                plate: p?.plate || null,
                division: resolvedDiv,
                divisionRank: divDetails.divisionRank,
                rank: rankName,
                rankLevel: resolvedRank.level || 10,
                rankCode,
                joinedAt: p?.joined_at || member.joinedTimestamp || null,
                status,
                warnings: warnMap.get(member.id) || 0
            };
        });

        if (filters.division && filters.division !== "ALL") {
            const divNorm = normalizeText(filters.division);
            list = list.filter(m => normalizeText(m.division) === divNorm);
        }

        if (filters.rank && filters.rank !== "ALL") {
            const rankNorm = normalizeText(filters.rank);
            list = list.filter(m => normalizeText(m.rank) === rankNorm);
        }

        if (filters.search) {
            const q = normalizeText(filters.search);
            list = list.filter(m =>
                normalizeText(m.username).includes(q) ||
                normalizeText(m.displayName).includes(q) ||
                normalizeText(m.plate || "").includes(q) ||
                m.userId.includes(q)
            );
        }

        list.sort((a, b) => b.rankLevel - a.rankLevel || a.displayName.localeCompare(b.displayName, "es"));

        return { role, members: list };
    },

    /**
     * Obtiene la ficha completa de un usuario (incluso si ya fue dado de baja).
     */
    async getMemberSnapshot(bot, guild, userId) {
        if (guild?.roles?.cache?.size <= 1) {
            await guild.roles.fetch().catch(() => null);
        }
        const user = await bot.client.users.fetch(userId).catch(() => null);
        const member = guild
            ? (guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null))
            : null;
        const profile = await bot.db.get("SELECT * FROM soldier_profiles WHERE user_id = ?", [userId]);
        const warnRow = await bot.db.get("SELECT warnings FROM soldier_warnings WHERE soldier_id = ?", [userId]);
        const activeVeto = await this.getActiveVeto(bot, userId);
        const mainRole = guild ? await resolveInstitutionalRole(guild) : null;
        const resolvedRank = member ? resolveMemberRank(member) : null;
        const divDetails = member ? resolveMemberDivisionDetails(member, "Sin división") : null;
        const hasInstitutionalRole = Boolean(
            member && (
                (mainRole && member.roles.cache.has(mainRole.id)) ||
                resolvedRank?.role
            )
        );

        const isPoliceAllyOnly = Boolean(member && !resolvedRank?.role && divDetails?.externalFactions?.length > 0);
        const rank = resolvedRank?.role
            ? resolvedRank.rank
            : (isPoliceAllyOnly ? "Policía Nacional (Aliado)" : (profile?.rank || "Sin rango"));
        const rankCode = resolvedRank?.role
            ? resolvedRank.code
            : (isPoliceAllyOnly ? "" : (profile?.rank_code || rankCodeFor(rank, "")));
        const division = divDetails ? divDetails.division : (profile?.division || "Sin división");

        return {
            userId,
            user,
            member,
            username: user?.username || profile?.display_name || userId,
            tag: user?.tag || user?.username || userId,
            displayName: profile?.display_name || member?.displayName || user?.username || "No registrado",
            plate: profile?.plate || null,
            rank,
            rankCode,
            division,
            divisionRank: divDetails?.divisionRank || null,
            medals: divDetails?.medals || [],
            joinedAt: profile?.joined_at || member?.joinedTimestamp || null,
            institutionalStatus: profile?.institutional_status || (hasInstitutionalRole ? "ACTIVE" : "INACTIVE"),
            warnings: Number(warnRow?.warnings || 0),
            activeVeto,
            profile
        };
    },

    /**
     * Ejecuta la baja institucional de un integrante de forma transaccional y segura.
     */
    async executeDischarge(bot, options) {
        const {
            guild,
            targetUserId,
            actorId,
            actorTag,
            reason,
            dischargeType = "ADMINISTRATIVA",
            skipNotify = false
        } = options;

        const now = Date.now();
        const snapshot = await this.getMemberSnapshot(bot, guild, targetUserId);
        const rolesToRemove = (guild && snapshot.member)
            ? await collectInstitutionalRolesToRemove(guild, snapshot.member, bot)
            : [];
        const removedRoleIds = rolesToRemove.map(r => r.id);

        const txResult = await bot.db.transaction(async (tx) => {
            const existingProfile = await tx.get(
                "SELECT * FROM soldier_profiles WHERE user_id = ?",
                [targetUserId]
            );

            // Idempotencia para baja automática por advertencias
            if ((dischargeType === "AUTOMATICA_3_ADV" || dischargeType === "AUTOMATICA_4_ADV") && existingProfile?.institutional_status === "BAJA") {
                return { alreadyDischarged: true, profile: existingProfile };
            }

            await tx.run(
                `
                INSERT INTO soldier_profiles (
                    user_id, rank, division, joined_at, medals, display_name, plate, rank_code,
                    institutional_status, discharged_at, discharged_by, discharge_reason, discharge_type
                )
                VALUES (?, ?, ?, ?, '[]', ?, ?, ?, 'BAJA', ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    institutional_status = 'BAJA',
                    discharged_at = excluded.discharged_at,
                    discharged_by = excluded.discharged_by,
                    discharge_reason = excluded.discharge_reason,
                    discharge_type = excluded.discharge_type
                `,
                [
                    targetUserId,
                    snapshot.rank,
                    snapshot.division,
                    snapshot.joinedAt || now,
                    snapshot.displayName,
                    snapshot.plate,
                    snapshot.rankCode,
                    now,
                    actorId,
                    reason,
                    dischargeType
                ]
            );

            await tx.run(
                `
                INSERT INTO hours_blocked (user_id, reason, blocked_by, blocked_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    reason = excluded.reason,
                    blocked_by = excluded.blocked_by,
                    blocked_at = excluded.blocked_at
                `,
                [targetUserId, `BAJA (${dischargeType}): ${reason}`, actorId, now]
            );

            // Cerrar y limpiar todos los sistemas operativos activos del integrante
            const cleaned = await purgeUserFromOperationalSystemsTx(tx, {
                targetUserId,
                actorId,
                actorTag,
                reason,
                now
            });

            await tx.run(
                `
                INSERT INTO institutional_discharges (
                    user_id, user_tag, display_name, plate, rank, division,
                    discharge_type, reason, issued_by, issued_by_tag, removed_roles, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                [
                    targetUserId,
                    snapshot.tag,
                    snapshot.displayName,
                    snapshot.plate,
                    snapshot.rank,
                    snapshot.division,
                    dischargeType,
                    reason,
                    actorId,
                    actorTag,
                    JSON.stringify(removedRoleIds),
                    now
                ]
            );

            await tx.run(
                `
                INSERT INTO personnel_audit_logs (action, actor_id, actor_tag, target_user_id, detail, metadata, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                `,
                [
                    "BAJA_INSTITUCIONAL",
                    actorId,
                    actorTag,
                    targetUserId,
                    `[${dischargeType}] ${reason}`,
                    JSON.stringify({
                        removedRoleIds,
                        rank: snapshot.rank,
                        division: snapshot.division,
                        cleanedSystems: {
                            dutyClosed: cleaned.dutyClosed,
                            absencesClosed: cleaned.absencesClosed,
                            verificationsClosed: cleaned.verificationsClosed,
                            promotionsClosed: cleaned.promotionsClosed,
                            recruitmentsClosed: cleaned.recruitmentsClosed,
                            supplyThreadsClosed: cleaned.supplyThreadsClosed,
                            permissionsRevoked: cleaned.permissionsRevoked
                        }
                    }),
                    now
                ]
            );

            return { alreadyDischarged: false, cleaned };
        });

        if (txResult.alreadyDischarged) {
            return { alreadyDischarged: true, removedRoleIds: [], snapshot, cleanedSystems: {} };
        }

        // Retirar roles de Discord fuera de la transacción SQL
        const actuallyRemoved = [];
        if (snapshot.member && rolesToRemove.length > 0) {
            for (const role of rolesToRemove) {
                try {
                    await snapshot.member.roles.remove(role.id, `Baja institucional (${dischargeType}): ${reason}`);
                    actuallyRemoved.push(role.id);
                } catch (err) {
                    console.warn(`[personnel] No se pudo retirar rol ${role.id} a ${targetUserId}:`, err.message);
                }
            }
        }

        // Sincronizar paneles en vivo, tarjetas, hilos y caché de permisos
        await syncExternalSystemsAfterPurge(bot, guild, {
            targetUserId,
            actorId,
            actorTag,
            reason,
            cleaned: txResult.cleaned
        });

        const cleanedSummary = formatCleanedSystemsSummary(txResult.cleaned, actuallyRemoved.length);

        // Notificar al integrante por DM
        if (!skipNotify && typeof snapshot.user?.send === "function") {
            await snapshot.user.send(
                `📋 **Notificación Institucional — Baja del Ejército Nacional**\n\n` +
                `Se ha procesado tu baja institucional.\n` +
                `• **Tipo de baja:** ${dischargeType}\n` +
                `• **Motivo:** ${reason}\n` +
                `• **Responsable:** <@${actorId}>\n` +
                `• **Fecha:** <t:${Math.floor(now / 1000)}:F>\n\n` +
                `Tus roles institucionales y accesos operativos activos han sido retirados. Tu expediente e historial permanecen archivados.`
            ).catch(() => null);
        }

        // Auditoría en canal
        const auditEmbed = new EmbedBuilder()
            .setColor(coreConfig.colors.danger)
            .setTitle("📤 BAJA INSTITUCIONAL EJECUTADA")
            .setDescription(
                `**Integrante:** <@${targetUserId}> (\`${targetUserId}\`)\n` +
                `**Identidad:** ${snapshot.plate ? `\`[${snapshot.plate}] ${snapshot.displayName} ${snapshot.rankCode}\`` : snapshot.displayName}\n` +
                `**Rango / División:** ${snapshot.rank} • ${snapshot.division}\n` +
                `**Tipo de Baja:** \`${dischargeType}\`\n` +
                `**Motivo:** ${reason}\n` +
                `**Roles retirados:** ${actuallyRemoved.length > 0 ? actuallyRemoved.map(id => `<@&${id}>`).join(", ") : "Ninguno / No disponible"}\n` +
                `**Sistemas limpiados:** ${cleanedSummary}\n` +
                `**Responsable:** <@${actorId}>`
            )
            .setFooter({ text: "Comando de Personal • Auditoría Institucional" })
            .setTimestamp(now);
        coreConfig.applyInstitutionThumbnail(auditEmbed);

        await sendAuditEmbed(bot, auditEmbed);

        const safeReason = String(reason || "Sin motivo especificado").slice(0, 1500);
        const icIdentity = snapshot.plate
            ? `[${snapshot.plate}] ${snapshot.displayName} ${snapshot.rankCode}`.trim()
            : snapshot.displayName;

        const publicDischargeEmbed = new EmbedBuilder()
            .setColor(coreConfig.colors.danger)
            .setTitle(`📤 BOLETÍN GENERAL DE BAJA — ${dischargeType}`)
            .setDescription(
                `Se informa al personal que <@${targetUserId}> (\`${icIdentity}\`) ha sido dado(a) de **BAJA** de la institución.\n\n` +
                `• **Rango / División:** ${snapshot.rank} • ${snapshot.division}\n` +
                `• **Tipo de Baja:** \`${dischargeType}\`\n` +
                `• **Motivo:** ${safeReason}\n` +
                `• **Emitido por:** <@${actorId}>\n` +
                `• **Fecha:** <t:${Math.floor(now / 1000)}:F>`
            )
            .setFooter({ text: "Comando de Personal • Visualización General de Bajas" })
            .setTimestamp(now);
        coreConfig.applyInstitutionThumbnail(publicDischargeEmbed);

        const publishedChannelId = await publishPublicDischargeEmbed(bot, guild, publicDischargeEmbed);

        return {
            alreadyDischarged: false,
            removedRoleIds: actuallyRemoved,
            cleanedSystems: txResult.cleaned,
            cleanedSummary,
            publishedChannelId,
            snapshot,
            timestamp: now
        };
    },

    /**
     * Aplica un veto institucional (TEMPORAL o PERMANENTE). Nunca banea del servidor.
     */
    async applyVeto(bot, options) {
        const {
            guild,
            targetUserId,
            actorId,
            actorTag,
            vetoType,
            reason,
            startDate = Date.now(),
            endDate = null
        } = options;

        const now = Date.now();
        const user = await bot.client.users.fetch(targetUserId).catch(() => null);
        const userTag = user?.tag || user?.username || targetUserId;

        const vetoTxResult = await bot.db.transaction(async (tx) => {
            // Expirar o reemplazar vetos previos activos al aplicar uno nuevo
            await tx.run(
                `
                UPDATE institutional_vetoes
                SET status = 'SUPERSEDED', lifted_by = ?, lifted_at = ?, lift_reason = 'Reemplazado por nuevo veto'
                WHERE user_id = ? AND status = 'ACTIVE'
                `,
                [actorId, now, targetUserId]
            );

            await tx.run(
                `
                INSERT INTO institutional_vetoes (
                    user_id, user_tag, veto_type, reason, start_date, end_date,
                    issued_by, issued_by_tag, status, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
                `,
                [targetUserId, userTag, vetoType, reason, startDate, endDate, actorId, actorTag, now]
            );

            await tx.run(
                `
                INSERT INTO hours_blocked (user_id, reason, blocked_by, blocked_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    reason = excluded.reason,
                    blocked_by = excluded.blocked_by,
                    blocked_at = excluded.blocked_at
                `,
                [targetUserId, `VETO ${vetoType}: ${reason}`, actorId, now]
            );

            const cleaned = await purgeUserFromOperationalSystemsTx(tx, {
                targetUserId,
                actorId,
                actorTag,
                reason: `Veto ${vetoType}: ${reason}`,
                now
            });

            await tx.run(
                `
                INSERT INTO personnel_audit_logs (action, actor_id, actor_tag, target_user_id, detail, metadata, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                `,
                [
                    `VETO_${vetoType}`,
                    actorId,
                    actorTag,
                    targetUserId,
                    reason,
                    JSON.stringify({ startDate, endDate }),
                    now
                ]
            );

            const record = await tx.get(
                "SELECT * FROM institutional_vetoes WHERE user_id = ? AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1",
                [targetUserId]
            );
            return { vetoRecord: record, cleaned };
        });

        const vetoRecord = vetoTxResult.vetoRecord;
        await syncExternalSystemsAfterPurge(bot, guild, {
            targetUserId,
            actorId,
            actorTag,
            reason: `Veto ${vetoType}: ${reason}`,
            cleaned: vetoTxResult.cleaned
        });

        const endText = vetoType === "PERMANENTE"
            ? "Permanente"
            : `<t:${Math.floor(Number(endDate) / 1000)}:F> (<t:${Math.floor(Number(endDate) / 1000)}:R>)`;

        if (typeof user?.send === "function") {
            await user.send(
                `⛔ **Veto Institucional Aplicado — Ejército Nacional**\n\n` +
                `• **Tipo:** ${vetoType}\n` +
                `• **Motivo:** ${reason}\n` +
                `• **Vigencia:** ${endText}\n` +
                `• **Responsable:** <@${actorId}>\n\n` +
                `No podrás reincorporarte mediante el sistema de verificación mientras el veto esté vigente.`
            ).catch(() => null);
        }

        const safeReason = String(reason || "Sin motivo especificado").slice(0, 1500);
        const profile = await bot.db.get(
            "SELECT display_name, plate FROM soldier_profiles WHERE user_id = ?",
            [targetUserId]
        ).catch(() => null);
        const icIdentity = profile?.display_name
            ? `${profile.plate ? `[${profile.plate}] ` : ""}${profile.display_name}`
            : userTag;

        const auditEmbed = new EmbedBuilder()
            .setColor(coreConfig.colors.danger)
            .setTitle(`🚫 VETO INSTITUCIONAL (${vetoType})`)
            .setDescription(
                `**Integrante:** <@${targetUserId}> (\`${targetUserId}\`)\n` +
                `**Identidad:** \`${icIdentity}\`\n` +
                `**Tipo:** \`${vetoType}\`\n` +
                `**Inicio:** <t:${Math.floor(Number(startDate) / 1000)}:F>\n` +
                `**Finalización:** ${endText}\n` +
                `**Motivo:** ${safeReason}\n` +
                `**Responsable:** <@${actorId}>`
            )
            .setFooter({ text: "Comando de Personal • Registro de Vetos" })
            .setTimestamp(now);
        coreConfig.applyInstitutionThumbnail(auditEmbed);

        await sendAuditEmbed(bot, auditEmbed);

        const publicVetoEmbed = new EmbedBuilder()
            .setColor(coreConfig.colors.danger)
            .setTitle(`⛔ BOLETÍN GENERAL DE VETO — ${vetoType}`)
            .setDescription(
                `Se informa al personal que el usuario <@${targetUserId}> (\`${icIdentity}\`) ha sido **VETADO** de la institución.\n\n` +
                `• **Estado:** \`VETO ${vetoType}\`\n` +
                `• **Inicio:** <t:${Math.floor(Number(startDate) / 1000)}:F>\n` +
                `• **Vigencia / Fin:** ${endText}\n` +
                `• **Motivo:** ${safeReason}\n` +
                `• **Emitido por:** <@${actorId}>`
            )
            .setFooter({ text: "Comando de Personal • Visualización General de Vetos" })
            .setTimestamp(now);
        coreConfig.applyInstitutionThumbnail(publicVetoEmbed);

        const publishedChannelId = await publishPublicVetoEmbed(bot, guild, publicVetoEmbed);
        if (vetoRecord) {
            vetoRecord.publishedChannelId = publishedChannelId;
        }

        return vetoRecord;
    },

    /**
     * Retira un veto activo de forma auditada. No restaura roles automáticamente.
     */
    async liftVeto(bot, options) {
        const { guild = null, targetUserId, actorId, actorTag, reason } = options;
        const now = Date.now();

        const active = await this.getActiveVeto(bot, targetUserId);
        if (!active) return { lifted: false, message: "El usuario no posee ningún veto activo." };

        await bot.db.transaction(async (tx) => {
            await tx.run(
                `
                UPDATE institutional_vetoes
                SET status = 'LIFTED', lifted_by = ?, lifted_at = ?, lift_reason = ?
                WHERE id = ?
                `,
                [actorId, now, reason, active.id]
            );

            await tx.run(
                "DELETE FROM hours_blocked WHERE user_id = ? AND reason LIKE 'VETO %'",
                [targetUserId]
            );

            await tx.run(
                `
                INSERT INTO personnel_audit_logs (action, actor_id, actor_tag, target_user_id, detail, metadata, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                `,
                [
                    "VETO_RETIRADO",
                    actorId,
                    actorTag,
                    targetUserId,
                    reason,
                    JSON.stringify({ vetoId: active.id, previousType: active.veto_type }),
                    now
                ]
            );
        });

        const safeReason = String(reason || "Sin motivo especificado").slice(0, 1500);
        const auditEmbed = new EmbedBuilder()
            .setColor(coreConfig.colors.success)
            .setTitle("✅ VETO INSTITUCIONAL RETIRADO")
            .setDescription(
                `**Usuario:** <@${targetUserId}> (\`${targetUserId}\`)\n` +
                `**Veto anterior:** \`${active.veto_type}\`\n` +
                `**Motivo del retiro:** ${safeReason}\n` +
                `**Responsable:** <@${actorId}>`
            )
            .setFooter({ text: "Comando de Personal • Auditoría de Vetos" })
            .setTimestamp(now);
        coreConfig.applyInstitutionThumbnail(auditEmbed);

        await sendAuditEmbed(bot, auditEmbed);

        const publicLiftEmbed = new EmbedBuilder()
            .setColor(coreConfig.colors.success)
            .setTitle("✅ ACTUALIZACIÓN DE VETO — LEVANTAMIENTO")
            .setDescription(
                `Se informa que el veto institucional de <@${targetUserId}> ha sido **RETIRADO**.\n\n` +
                `• **Veto anterior:** \`${active.veto_type}\`\n` +
                `• **Motivo del levantamiento:** ${safeReason}\n` +
                `• **Autorizado por:** <@${actorId}>`
            )
            .setFooter({ text: "Comando de Personal • Visualización General de Vetos" })
            .setTimestamp(now);
        coreConfig.applyInstitutionThumbnail(publicLiftEmbed);

        const publishedChannelId = await publishPublicVetoEmbed(bot, guild, publicLiftEmbed);

        return { lifted: true, previousVeto: active, publishedChannelId };
    },

    /**
     * Devuelve el historial completo de bajas, vetos, sanciones y auditoría de un usuario.
     */
    async getFullHistory(bot, userId) {
        await this.expireVetoes(bot, userId);

        const [discharges, vetoes, sanctions, auditLogs] = await Promise.all([
            bot.db.all("SELECT * FROM institutional_discharges WHERE user_id = ? ORDER BY created_at DESC", [userId]),
            bot.db.all("SELECT * FROM institutional_vetoes WHERE user_id = ? ORDER BY created_at DESC", [userId]),
            bot.db.all("SELECT * FROM sanctions WHERE soldier_id = ? ORDER BY id DESC", [userId]),
            bot.db.all("SELECT * FROM personnel_audit_logs WHERE target_user_id = ? ORDER BY created_at DESC LIMIT 20", [userId])
        ]);

        return { discharges, vetoes, sanctions, auditLogs };
    }
};
