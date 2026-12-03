// modules/recruitment/events/interaction.js
"use strict";

const appointmentService = require("../services/appointmentService");
const { permissionManager } = require("../../../core/permissions");
const coreConfig = require("../../../core/config");
const config = require("../config");

async function checkInstructorPermission(member) {
    if (!member) return false;
    if (coreConfig.isGeneral(member)) return true;

    if (Array.isArray(config.instructorRoles) && config.instructorRoles.length > 0) {
        const roleIds = member.roles?.cache
            ? Array.from(member.roles.cache.keys())
            : (Array.isArray(member.roles) ? member.roles : []);
        if (config.instructorRoles.some(r => roleIds.includes(r))) return true;
    }

    try {
        const auth = await permissionManager.canExecute(member, "cita", { guild: member.guild });
        if (auth.ok) return true;
    } catch (_) {}

    return false;
}

module.exports = {
    name: "interactionCreate",

    async execute(bot, interaction) {
        try {
            // ========================================================
            // 1. GESTIÓN DE BOTONES INTERACTIVOS
            // ========================================================
            if (interaction.isButton()) {
                const customId = interaction.customId || "";

                if (customId.startsWith("RECRUIT_APPT_ASSIGN:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);
                    const canManage = await checkInstructorPermission(interaction.member);
                    if (!canManage) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos de Instructor o Alto Mando militar para gestionar citas.",
                            ephemeral: true
                        });
                    }
                    return await interaction.showModal(appointmentService.buildAssignModal(submissionId));
                }

                if (customId.startsWith("RECRUIT_APPT_COMPLETE:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);
                    const canManage = await checkInstructorPermission(interaction.member);
                    if (!canManage) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos de Instructor o Alto Mando militar para evaluar citas.",
                            ephemeral: true
                        });
                    }
                    return await interaction.showModal(appointmentService.buildCompleteModal(submissionId));
                }

                if (customId.startsWith("RECRUIT_APPT_POSTPONE:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);
                    const canManage = await checkInstructorPermission(interaction.member);
                    if (!canManage) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos de Instructor o Alto Mando militar para aplazar citas.",
                            ephemeral: true
                        });
                    }
                    return await interaction.showModal(appointmentService.buildPostponeModal(submissionId));
                }

                if (customId.startsWith("RECRUIT_APPT_CANCEL:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);
                    const canManage = await checkInstructorPermission(interaction.member);
                    if (!canManage) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos de Instructor o Alto Mando militar para cancelar citas.",
                            ephemeral: true
                        });
                    }
                    return await interaction.showModal(appointmentService.buildCancelModal(submissionId));
                }
            }

            // ========================================================
            // 2. GESTIÓN DE MODALES DE CITAS
            // ========================================================
            if (interaction.isModalSubmit()) {
                const customId = interaction.customId || "";
                if (!customId.startsWith("RECRUIT_MODAL_")) return;

                await interaction.deferReply({ ephemeral: true });
                const canManage = await checkInstructorPermission(interaction.member);
                if (!canManage) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> No dispones de permisos de Instructor o Alto Mando militar para gestionar citas."
                    });
                }

                if (customId.startsWith("RECRUIT_MODAL_ASSIGN:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);
                    const date = interaction.fields.getTextInputValue("appt_date");
                    const time = interaction.fields.getTextInputValue("appt_time");
                    const instructorName = interaction.fields.getTextInputValue("appt_instructor");
                    const location = interaction.fields.getTextInputValue("appt_location");
                    const observations = interaction.fields.getTextInputValue("appt_obs") || "";

                    await appointmentService.assignAppointment(bot, submissionId, {
                        date,
                        time,
                        instructorName,
                        location,
                        observations
                    }, interaction.member);

                    return await interaction.editReply({
                        content: `<:check:1563959567191244892> Cita asignada exitosamente para el día **${date}** a las **${time}**.\nEl aspirante ha sido notificado automáticamente en su ticket privado.`
                    });
                }

                if (customId.startsWith("RECRUIT_MODAL_POSTPONE:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);
                    const newDate = interaction.fields.getTextInputValue("new_date");
                    const newTime = interaction.fields.getTextInputValue("new_time");
                    const reason = interaction.fields.getTextInputValue("reason");
                    const observations = interaction.fields.getTextInputValue("observations") || "";

                    await appointmentService.postponeAppointment(bot, submissionId, {
                        newDate,
                        newTime,
                        reason,
                        observations
                    }, interaction.member);

                    return await interaction.editReply({
                        content: `⚠️ Cita reprogramada exitosamente para **${newDate} ${newTime}**.\nEl historial de modificaciones y el ticket del aspirante han sido actualizados.`
                    });
                }

                if (customId.startsWith("RECRUIT_MODAL_CANCEL:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);
                    const reason = interaction.fields.getTextInputValue("reason");
                    const confirmWord = (interaction.fields.getTextInputValue("confirm_word") || "").trim().toUpperCase();

                    if (confirmWord !== "CANCELAR") {
                        return await interaction.editReply({
                            content: "<:forbidden:1568246186702274733> Operación abortada: Debes escribir exactamente la palabra **CANCELAR** para confirmar."
                        });
                    }

                    await appointmentService.cancelAppointment(bot, submissionId, { reason }, interaction.member);

                    return await interaction.editReply({
                        content: "✖️ Cita cancelada correctamente. Se ha notificado al aspirante en su ticket y la solicitud quedó disponible para reasignación en `gestion-de-citas`."
                    });
                }

                if (customId.startsWith("RECRUIT_MODAL_COMPLETE:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);
                    const observations = interaction.fields.getTextInputValue("observations")?.trim() || "";

                    await appointmentService.completeAppointment(bot, submissionId, { observations }, interaction.member);

                    return await interaction.editReply({
                        content: "✅ Cita concluida y registrada formalmente como **REALIZADA**.\nSe ha notificado al aspirante en su ticket de atención."
                    });
                }
            }
        } catch (err) {
            console.error("[recruitment] Error procesando interacción:", err);
            const errMsg = `<:forbidden:1568246186702274733> ${err.message || "Ocurrió un error inesperado al procesar la solicitud."}`;

            if (interaction.deferred) {
                await interaction.editReply({ content: errMsg }).catch(() => null);
            } else if (!interaction.replied) {
                await interaction.reply({ content: errMsg, ephemeral: true }).catch(() => null);
            }
        }
    }
};
