// modules/promotions/events/interaction.js
"use strict";

const coreConfig = require("../../../core/config");
const { permissionManager } = require("../../../core/permissions");
const { resolveMemberRank } = require("../../../core/identity");
const promotionsService = require("../services/promotionsService");
const embeds = require("../embeds");

// Memoria volátil para selecciones temporales de roles en el panel de gestión del Alto Mando
// Clave: `${userId}:${requestId}` -> { newRoleId, removeRoleId, timestamp }
const pendingSelections = new Map();

// Limpieza periódica de sesiones incompletas (más de 30 minutos)
const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, value] of pendingSelections.entries()) {
        if (now - value.timestamp > 30 * 60 * 1000) {
            pendingSelections.delete(key);
        }
    }
}, 10 * 60 * 1000);
cleanupInterval.unref?.();

async function checkManagePermission(member, guild = null) {
    if (!member) return false;
    if (coreConfig.isGeneral(member)) return true;
    const auth = await permissionManager.canExecute(member, "ascensos", { guild: guild || member.guild });
    return auth.ok;
}

module.exports = {
    name: "interactionCreate",

    async execute(bot, interaction) {
        try {
            // ========================================================
            // 1. INTERACCIONES DE BOTONES
            // ========================================================
            if (interaction.isButton()) {
                const customId = interaction.customId;

                // A. BOTÓN PÚBLICO: SOLICITAR REFLEJO DE ASCENSO
                if (customId === "PROMO_SOLICITAR_ASCENSO") {
                    const isOpen = await promotionsService.isWindowOpen(bot.db);
                    if (!isOpen) {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> **La recepción de solicitudes de ascensos está CERRADA.**\n" +
                                "El sistema solo se habilita tras la culminación de una Ceremonia Militar Oficial por orden del Alto Mando.",
                            ephemeral: true
                        });
                    }

                    const active = await promotionsService.getActiveRequest(bot.db, interaction.user.id);
                    if (active) {
                        return await interaction.reply({
                            content: `<:forbidden:1568246186702274733> Ya cuentas con la solicitud de ascenso **#${active.id}** en estado **PENDIENTE** de revisión por el Alto Mando.`,
                            ephemeral: true
                        });
                    }

                    const resolvedRank = resolveMemberRank(interaction.member);
                    const modal = embeds.buildPromotionModal(resolvedRank?.rank || "Soldado");
                    return await interaction.showModal(modal);
                }

                // B. BOTÓN DE ALTO MANDO: GESTIONAR ASCENSO
                if (customId.startsWith("PROMO_MANAGE:")) {
                    const canManage = await checkManagePermission(interaction.member);
                    if (!canManage) {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos del Alto Mando para gestionar ascensos.",
                            ephemeral: true
                        });
                    }

                    const requestId = parseInt(customId.split(":")[1], 10);
                    const request = await promotionsService.getRequestById(bot.db, requestId);

                    if (!request) {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> La solicitud de ascenso no existe en los registros.",
                            ephemeral: true
                        });
                    }

                    if (request.status !== "PENDIENTE") {
                        return await interaction.reply({
                            content: `<:forbidden:1568246186702274733> Esta solicitud ya fue resuelta con estado: **${request.status}**.`,
                            ephemeral: true
                        });
                    }

                    const targetMember = await interaction.guild.members.fetch(request.user_id).catch(() => null);
                    const resolvedRank = targetMember ? resolveMemberRank(targetMember) : null;

                    // Inicializar selección temporal
                    const sessionKey = `${interaction.user.id}:${requestId}`;
                    pendingSelections.set(sessionKey, {
                        newRoleId: null,
                        removeRoleId: resolvedRank?.role?.id || null, // Sugerir el rol actual detectado
                        timestamp: Date.now()
                    });

                    const controls = embeds.buildManagementControls(request, resolvedRank);
                    return await interaction.reply({
                        embeds: [controls.embed],
                        components: controls.components,
                        ephemeral: true
                    });
                }

                // C. BOTÓN DE ALTO MANDO: CONFIRMAR Y APLICAR ASCENSO
                if (customId.startsWith("PROMO_CONFIRM_APPLY:")) {
                    const canManage = await checkManagePermission(interaction.member);
                    if (!canManage) {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos requeridos.",
                            ephemeral: true
                        });
                    }

                    const requestId = parseInt(customId.split(":")[1], 10);
                    const sessionKey = `${interaction.user.id}:${requestId}`;
                    const selection = pendingSelections.get(sessionKey);

                    if (!selection?.newRoleId) {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> Debes seleccionar al menos el **Nuevo Rol de Rango** en el menú desplegable antes de confirmar.",
                            ephemeral: true
                        });
                    }

                    await interaction.deferReply({ ephemeral: true });

                    const result = await promotionsService.approvePromotion(
                        bot,
                        requestId,
                        {
                            newRoleId: selection.newRoleId,
                            removeRoleId: selection.removeRoleId
                        },
                        interaction.member
                    );

                    pendingSelections.delete(sessionKey);

                    let summary = `<:check:1563959567191244892> **Ascenso Aprobado y Aplicado Exitosamente**\n\n` +
                        `• **Efectivo:** <@${result.request.user_id}>\n` +
                        `• **Nuevo Rango Asignado:** **${result.newRoleName}** (<@&${selection.newRoleId}>)\n`;

                    if (result.removedRoleName) {
                        summary += `• **Rango Anterior Retirado:** **${result.removedRoleName}**\n`;
                    }

                    summary += `• **Ficha Militar:** Actualizada en \`soldier_profiles\`.\n` +
                        `• **Notificación:** Enviada al efectivo militar.`;

                    return await interaction.editReply({ content: summary });
                }

                // D. BOTÓN DE ALTO MANDO: CANCELAR GESTIÓN
                if (customId.startsWith("PROMO_CANCEL_MANAGE:")) {
                    const canManage = await checkManagePermission(interaction.member, interaction.guild);
                    if (!canManage) {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de permisos para cancelar la gestión de ascensos.",
                            ephemeral: true
                        });
                    }
                    const requestId = parseInt(customId.split(":")[1], 10);
                    pendingSelections.delete(`${interaction.user.id}:${requestId}`);
                    return await interaction.update({
                        content: "Operación de gestión de ascenso cancelada.",
                        embeds: [],
                        components: []
                    });
                }

                // E. BOTÓN DE ALTO MANDO: RECHAZAR SOLICITUD
                if (customId.startsWith("PROMO_REJECT:")) {
                    const canManage = await checkManagePermission(interaction.member);
                    if (!canManage) {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos del Alto Mando para rechazar ascensos.",
                            ephemeral: true
                        });
                    }

                    const requestId = parseInt(customId.split(":")[1], 10);
                    const request = await promotionsService.getRequestById(bot.db, requestId);

                    if (!request || request.status !== "PENDIENTE") {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> La solicitud no existe o ya fue procesada.",
                            ephemeral: true
                        });
                    }

                    const modal = embeds.buildRejectModal(requestId);
                    return await interaction.showModal(modal);
                }
            }

            // ========================================================
            // 2. INTERACCIONES DE MENÚS DESPLEGABLES (ROLES / PENDIENTES)
            // ========================================================
            if (interaction.isStringSelectMenu() && interaction.customId === "PROMO_PICK_PENDING") {
                const canManage = await checkManagePermission(interaction.member, interaction.guild);
                if (!canManage) {
                    return await interaction.reply({
                        content: "<:forbidden:1568246186702274733> No dispones de permisos para gestionar ascensos.",
                        ephemeral: true
                    });
                }

                const requestId = parseInt(interaction.values[0], 10);
                const request = await promotionsService.getRequestById(bot.db, requestId);
                if (!request) {
                    return await interaction.reply({
                        content: "<:forbidden:1568246186702274733> La solicitud no fue encontrada.",
                        ephemeral: true
                    });
                }

                const targetMember = await interaction.guild.members.fetch(request.user_id).catch(() => null);
                const resolvedRank = targetMember ? resolveMemberRank(targetMember) : null;
                const { embed, components } = embeds.buildDispatchEmbed(request, resolvedRank);

                return await interaction.reply({
                    embeds: [embed],
                    components: request.status === "PENDIENTE" ? components : [],
                    ephemeral: true
                });
            }

            if (interaction.isRoleSelectMenu()) {
                const customId = interaction.customId;

                // A. SELECCIÓN DE NUEVO ROL DE RANGO
                if (customId.startsWith("PROMO_SELECT_NEW:")) {
                    const canManage = await checkManagePermission(interaction.member, interaction.guild);
                    if (!canManage) {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de permisos para gestionar ascensos.",
                            ephemeral: true
                        });
                    }

                    const requestId = parseInt(customId.split(":")[1], 10);
                    const sessionKey = `${interaction.user.id}:${requestId}`;
                    let currentSession = pendingSelections.get(sessionKey);
                    if (!currentSession) {
                        const req = await promotionsService.getRequestById(bot.db, requestId);
                        const tm = req ? await interaction.guild.members.fetch(req.user_id).catch(() => null) : null;
                        const rr = tm ? resolveMemberRank(tm) : null;
                        currentSession = {
                            newRoleId: null,
                            removeRoleId: rr?.role?.id || null,
                            timestamp: Date.now()
                        };
                    }

                    const selectedRoleId = interaction.values[0];
                    currentSession.newRoleId = selectedRoleId;
                    currentSession.timestamp = Date.now();
                    pendingSelections.set(sessionKey, currentSession);

                    const role = interaction.guild.roles.cache.get(selectedRoleId);

                    return await interaction.reply({
                        content: `<:check:1563959567191244892> Nuevo rol de rango seleccionado: **${role?.name || selectedRoleId}** (<@&${selectedRoleId}>).`,
                        ephemeral: true
                    });
                }

                // B. SELECCIÓN DE ROL ANTERIOR A RETIRAR
                if (customId.startsWith("PROMO_SELECT_REMOVE:")) {
                    const canManage = await checkManagePermission(interaction.member, interaction.guild);
                    if (!canManage) {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de permisos para gestionar ascensos.",
                            ephemeral: true
                        });
                    }

                    const requestId = parseInt(customId.split(":")[1], 10);
                    const sessionKey = `${interaction.user.id}:${requestId}`;
                    const currentSession = pendingSelections.get(sessionKey) || { timestamp: Date.now() };

                    const selectedRoleId = interaction.values[0] || null;
                    currentSession.removeRoleId = selectedRoleId;
                    currentSession.timestamp = Date.now();
                    pendingSelections.set(sessionKey, currentSession);

                    if (selectedRoleId) {
                        const role = interaction.guild.roles.cache.get(selectedRoleId);
                        return await interaction.reply({
                            content: `🔄 Rol anterior para retirar seleccionado: **${role?.name || selectedRoleId}** (<@&${selectedRoleId}>).`,
                            ephemeral: true
                        });
                    } else {
                        return await interaction.reply({
                            content: `ℹ️ No se retirará ningún rol anterior.`,
                            ephemeral: true
                        });
                    }
                }
            }

            // ========================================================
            // 3. INTERACCIONES DE MODALES
            // ========================================================
            if (interaction.isModalSubmit()) {
                const customId = interaction.customId;

                // A. MODAL DE SOLICITUD DE ASCENSO (SOLDADO)
                if (customId === "PROMO_MODAL_SOLICITUD") {
                    await interaction.deferReply({ ephemeral: true });

                    const claimedRank = interaction.fields.getTextInputValue("claimed_rank").trim();
                    const authorizedBy = interaction.fields.getTextInputValue("authorized_by").trim();
                    const ceremonyDate = interaction.fields.getTextInputValue("ceremony_date").trim();
                    const evidence = interaction.fields.getTextInputValue("evidence")?.trim() || null;

                    const resolvedRank = resolveMemberRank(interaction.member);

                    const request = await promotionsService.createPromotionRequest(
                        bot,
                        {
                            userId: interaction.user.id,
                            userTag: interaction.user.tag,
                            currentRank: resolvedRank?.rank || "Recluta",
                            claimedRank,
                            authorizedBy,
                            ceremonyDate,
                            evidence
                        },
                        interaction.guild
                    );

                    return await interaction.editReply({
                        content: `<:check:1563959567191244892> **Solicitud de Ascenso Radicada (#${request.id})**\n\n` +
                            `• **Rango Solicitado:** **${claimedRank}**\n` +
                            `• **Oficial Autorizante:** ${authorizedBy}\n` +
                            `• **Fecha Ceremonia:** ${ceremonyDate}\n\n` +
                            `Tu trámite ha sido despachado al canal de revisión del Alto Mando. Recibirás una notificación cuando sea resuelto.`
                    });
                }

                // B. MODAL DE RECHAZO DE ASCENSO (ALTO MANDO)
                if (customId.startsWith("PROMO_MODAL_REJECT:")) {
                    const canManage = await checkManagePermission(interaction.member);
                    if (!canManage) {
                        return await interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos necesarios.",
                            ephemeral: true
                        });
                    }

                    await interaction.deferReply({ ephemeral: true });

                    const requestId = parseInt(customId.split(":")[1], 10);
                    const reason = interaction.fields.getTextInputValue("reason").trim();

                    await promotionsService.rejectPromotion(bot, requestId, reason, interaction.member);

                    return await interaction.editReply({
                        content: `<:check:1563959567191244892> La solicitud **#${requestId}** ha sido **RECHAZADA** oficialmente.\nEl efectivo militar ha sido notificado con el motivo indicado.`
                    });
                }
            }

        } catch (err) {
            console.error("[promotions:interaction] Error en evento de interacción:", err);
            const msg = `<:forbidden:1568246186702274733> Error institucional: ${err.message}`;
            if (interaction.deferred) {
                await interaction.editReply({ content: msg });
            } else if (!interaction.replied) {
                await interaction.reply({ content: msg, ephemeral: true });
            }
        }
    }
};
