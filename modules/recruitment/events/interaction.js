// modules/recruitment/events/interaction.js
"use strict";

const formService = require("../services/formService");
const recruitmentService = require("../services/recruitmentService");
const appointmentService = require("../services/appointmentService");
const { permissionManager } = require("../../../core/permissions");
const coreConfig = require("../../../core/config");
const config = require("../config");

async function checkInstructorPermission(member) {
    if (!member) return false;
    // 1. Alto mando / Administrador de Discord
    if (coreConfig.isGeneral(member)) return true;
    // 2. Roles configurados en config.instructorRoles
    if (Array.isArray(config.instructorRoles) && config.instructorRoles.length > 0) {
        const roleIds = member.roles?.cache
            ? Array.from(member.roles.cache.keys())
            : (Array.isArray(member.roles) ? member.roles : []);
        if (config.instructorRoles.some(r => roleIds.includes(r))) return true;
    }
    // 3. Sistema centralizado de permisos
    try {
        const auth = await permissionManager.canExecute(member, "recruitment_appointment_manage", { guild: member.guild });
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

                // A) Abrir modal de fase para el aspirante: RECRUIT_OPEN_MODAL:<phase>:<processId>
                if (customId.startsWith("RECRUIT_OPEN_MODAL:")) {
                    const parts = customId.split(":");
                    const phase = parseInt(parts[1], 10);
                    const processId = parseInt(parts[2], 10);

                    const process = await recruitmentService.getProcessById(bot.db, processId);
                    if (!process) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> Este expediente de reclutamiento ya no existe o fue archivado.",
                            ephemeral: true
                        });
                    }

                    if (process.applicant_id !== interaction.user.id) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> Solo el aspirante asignado (<@" + process.applicant_id + ">) puede completar este cuestionario.",
                            ephemeral: true
                        });
                    }

                    if (process.current_phase !== phase) {
                        return interaction.reply({
                            content: `<:forbidden:1568246186702274733> La fase actual en tu expediente es la Fase ${process.current_phase}. No puedes interactuar con un formulario anterior o futuro.`,
                            ephemeral: true
                        });
                    }

                    const modal = formService.buildPhaseModal(phase, processId);
                    return await interaction.showModal(modal);
                }

                // B) Botón ASIGNAR CITA (Instructores): RECRUIT_APPT_ASSIGN:<submissionId>
                if (customId.startsWith("RECRUIT_APPT_ASSIGN:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);

                    const canManage = await checkInstructorPermission(interaction.member);
                    if (!canManage) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos de Instructor o Alto Mando militar para gestionar citas.",
                            ephemeral: true
                        });
                    }

                    const modal = appointmentService.buildAssignModal(submissionId);
                    return await interaction.showModal(modal);
                }

                // C) Botón CONCLUIR CITA (Evaluada y Realizada): RECRUIT_APPT_COMPLETE:<submissionId>
                if (customId.startsWith("RECRUIT_APPT_COMPLETE:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);

                    const canManage = await checkInstructorPermission(interaction.member);
                    if (!canManage) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos de Instructor o Alto Mando militar para evaluar citas.",
                            ephemeral: true
                        });
                    }

                    const modal = appointmentService.buildCompleteModal(submissionId);
                    return await interaction.showModal(modal);
                }

                // D) Botón APLAZAR CITA: RECRUIT_APPT_POSTPONE:<submissionId>
                if (customId.startsWith("RECRUIT_APPT_POSTPONE:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);

                    const canManage = await checkInstructorPermission(interaction.member);
                    if (!canManage) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos de Instructor o Alto Mando militar para aplazar citas.",
                            ephemeral: true
                        });
                    }

                    const modal = appointmentService.buildPostponeModal(submissionId);
                    return await interaction.showModal(modal);
                }

                // E) Botón CANCELAR CITA: RECRUIT_APPT_CANCEL:<submissionId>
                if (customId.startsWith("RECRUIT_APPT_CANCEL:")) {
                    const submissionId = parseInt(customId.split(":")[1], 10);

                    const canManage = await checkInstructorPermission(interaction.member);
                    if (!canManage) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> No dispones de los permisos de Instructor o Alto Mando militar para cancelar citas.",
                            ephemeral: true
                        });
                    }

                    const modal = appointmentService.buildCancelModal(submissionId);
                    return await interaction.showModal(modal);
                }
            }

            // ========================================================
            // 2. GESTIÓN DE MODALES
            // ========================================================
            if (interaction.isModalSubmit()) {
                const customId = interaction.customId || "";

                // A) Enviar Formulario de Fase: RECRUIT_MODAL_SUBMIT:<phase>:<processId>
                if (customId.startsWith("RECRUIT_MODAL_SUBMIT:")) {
                    await interaction.deferReply({ ephemeral: true });

                    const parts = customId.split(":");
                    const phase = parseInt(parts[1], 10);
                    const processId = parseInt(parts[2], 10);

                    const answers = formService.extractAnswers(interaction, phase);

                    await recruitmentService.submitPhaseForm(bot, processId, phase, answers, interaction.user);

                    return await interaction.editReply({
                        content: `<:check:1563959567191244892> ¡Formulario de la **Fase ${phase}** entregado con éxito!\n` +
                            "Tus respuestas han sido transferidas al cuerpo de instructores en `gestion-de-citas`. Recibirás una notificación en este ticket cuando se agende tu cita."
                    });
                }

                // B) Modal Asignar Cita: RECRUIT_MODAL_ASSIGN:<submissionId>
                if (customId.startsWith("RECRUIT_MODAL_ASSIGN:")) {
                    await interaction.deferReply({ ephemeral: true });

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
                        content: `<:check:1563959567191244892> Cita asignada exitosamente para el día **${date}** a las **${time}**.\n` +
                            "El aspirante ha sido notificado automáticamente en su ticket privado."
                    });
                }

                // C) Modal Aplazar Cita: RECRUIT_MODAL_POSTPONE:<submissionId>
                if (customId.startsWith("RECRUIT_MODAL_POSTPONE:")) {
                    await interaction.deferReply({ ephemeral: true });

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
                        content: `⚠️ Cita reprogramada exitosamente para **${newDate} ${newTime}**.\n` +
                            "El historial de modificaciones y el ticket del aspirante han sido actualizados."
                    });
                }

                // D) Modal Cancelar Cita: RECRUIT_MODAL_CANCEL:<submissionId>
                if (customId.startsWith("RECRUIT_MODAL_CANCEL:")) {
                    await interaction.deferReply({ ephemeral: true });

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
                        content: `✖️ Cita cancelada correctamente. Se ha notificado al aspirante en su ticket y la solicitud quedó disponible para reasignación en \`gestion-de-citas\`.`
                    });
                }

                // E) Modal Concluir Cita: RECRUIT_MODAL_COMPLETE:<submissionId>
                if (customId.startsWith("RECRUIT_MODAL_COMPLETE:")) {
                    await interaction.deferReply({ ephemeral: true });

                    const canManage = await checkInstructorPermission(interaction.member);
                    if (!canManage) {
                        return await interaction.editReply({
                            content: "<:forbidden:1568246186702274733> No dispones de permisos de Instructor o Alto Mando militar para concluir citas."
                        });
                    }

                    const submissionId = parseInt(customId.split(":")[1], 10);
                    const observations = interaction.fields.getTextInputValue("observations") || "Cita de evaluación realizada con éxito.";

                    await appointmentService.completeAppointment(bot, submissionId, { observations }, interaction.member);

                    return await interaction.editReply({
                        content: `✅ Cita concluida y registrada formalmente como **REALIZADA**.\nSe ha notificado al aspirante en su ticket de atención.`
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
