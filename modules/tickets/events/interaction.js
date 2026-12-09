// modules/tickets/events/interaction.js
"use strict";

const {
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder,
    LabelBuilder,
    FileUploadBuilder
} = require("discord.js");

const service = require("../service");
const panelManager = require("../panelManager");
const { permissionMiddleware } = require("../../../core/permissions");

async function openDynamicOptionTicket(bot, interaction, option) {
    const form = await panelManager.getFormByOptionId(bot, option.id);
    const fields = form ? await panelManager.getFieldsByFormId(bot, form.id) : [];

    if (form && fields.length > 0) {
        const modal = new ModalBuilder()
            .setCustomId(`TICK_FORM_SUBMIT_${option.id}`)
            .setTitle((form.title || `Formulario de ${option.name}`).slice(0, 45));

        for (const f of fields.slice(0, 5)) {
            if (f.field_type === "FILE") {
                const maxFiles = Math.min(Math.max(Number(f.max_length) || 3, 1), 10);
                const minFiles = f.required ? Math.min(Math.max(Number(f.min_length) || 1, 1), maxFiles) : 0;

                const fileUpload = new FileUploadBuilder()
                    .setCustomId(`field_${f.id}`)
                    .setMinValues(minFiles)
                    .setMaxValues(maxFiles)
                    .setRequired(Boolean(f.required));

                const labelComp = new LabelBuilder()
                    .setLabel((f.label || "Adjuntar captura").slice(0, 45))
                    .setFileUploadComponent(fileUpload);

                if (f.placeholder && f.placeholder.trim()) {
                    labelComp.setDescription(f.placeholder.trim().slice(0, 100));
                }

                modal.addLabelComponents(labelComp);
                continue;
            }

            const textInput = new TextInputBuilder()
                .setCustomId(`field_${f.id}`)
                .setLabel((f.label || "Campo").slice(0, 45))
                .setStyle(f.field_type === "PARAGRAPH" ? TextInputStyle.Paragraph : TextInputStyle.Short)
                .setRequired(Boolean(f.required));

            if (f.placeholder) textInput.setPlaceholder(f.placeholder.slice(0, 100));
            if (f.min_length) textInput.setMinLength(f.min_length);
            if (f.max_length) textInput.setMaxLength(Math.min(f.max_length, 4000));

            modal.addComponents(new ActionRowBuilder().addComponents(textInput));
        }

        return interaction.showModal(modal);
    }

    await interaction.deferReply({ ephemeral: true });
    return service.createDynamicTicket(bot, interaction, option.id, []);
}

module.exports = {
    name: "interactionCreate",

    async execute(bot, interaction) {
        try {
            // ========================================================
            // 1. SELECT MENUS: APERTURA MEDIANTE STRING SELECT MENU
            // ========================================================
            if (interaction.isStringSelectMenu()) {
                const customId = interaction.customId || "";

                // Menú desplegable institucional: PANEL_SELECT_{panelId}_{chunkIndex}
                if (customId.startsWith("PANEL_SELECT_")) {
                    const selectedValue = interaction.values?.[0] || "";
                    if (!selectedValue.startsWith("PANEL_OPT_")) return;

                    const optionId = parseInt(selectedValue.replace("PANEL_OPT_", ""), 10);
                    if (!optionId) return;

                    const option = await panelManager.getOptionById(bot, optionId);
                    if (!option) {
                        return interaction.reply({
                            content: "❌ La opción seleccionada ya no existe en el sistema.",
                            ephemeral: true
                        });
                    }

                    return await openDynamicOptionTicket(bot, interaction, option);
                }

                // Menú legado de multi-categorías (/ticketpanel tradicional)
                if (customId === "TICKET_SELECT_CATEGORY") {
                    const selectedValue = interaction.values?.[0] || "";
                    const categoryId = selectedValue.replace("ticket_cat_", "");

                    const option = await panelManager.getOptionByCustomId(bot, 1, categoryId);
                    if (option) {
                        return await openDynamicOptionTicket(bot, interaction, option);
                    }

                    return interaction.reply({
                        content: "⚠️ Este panel tradicional requiere usar los Paneles Institucionales actuales (`/panel`).",
                        ephemeral: true
                    });
                }

                return;
            }

            // ========================================================
            // 2. MODALES: RESPUESTAS DE FORMULARIOS DE TICKETS
            // ========================================================
            if (interaction.isModalSubmit()) {
                const customId = interaction.customId || "";

                if (customId.startsWith("TICK_FORM_SUBMIT_")) {
                    const optionId = parseInt(customId.replace("TICK_FORM_SUBMIT_", ""), 10);
                    if (!optionId) return;

                    const form = await panelManager.getFormByOptionId(bot, optionId);
                    const fields = form ? await panelManager.getFieldsByFormId(bot, form.id) : [];

                    const responses = [];
                    for (const f of fields.slice(0, 5)) {
                        const fieldKey = `field_${f.id}`;
                        if (f.field_type === "FILE") {
                            let uploaded = null;
                            try {
                                uploaded = interaction.fields.getUploadedFiles(fieldKey, false);
                            } catch (_) {
                                uploaded = null;
                            }

                            const attachments = uploaded
                                ? [...uploaded.values()].map(att => ({
                                    name: att.name || "captura.png",
                                    url: att.url,
                                    contentType: att.contentType || "",
                                    size: Number(att.size || 0)
                                }))
                                : [];

                            const summary = attachments.length > 0
                                ? attachments.map(a => `[${a.name}](${a.url})`).join("\n")
                                : "*Sin archivos adjuntos*";

                            responses.push({
                                field_id: f.id,
                                field_label: f.label,
                                field_type: "FILE",
                                response_value: summary,
                                attachments
                            });
                            continue;
                        }

                        let val = "";
                        try {
                            val = interaction.fields.getTextInputValue(fieldKey);
                        } catch (_) {
                            val = "";
                        }

                        responses.push({
                            field_id: f.id,
                            field_label: f.label,
                            field_type: f.field_type,
                            response_value: val || ""
                        });
                    }

                    await interaction.deferReply({ ephemeral: true });
                    return await service.createDynamicTicket(bot, interaction, optionId, responses);
                }

                return;
            }

            // ========================================================
            // 3. BOTONES: GESTIÓN DE TICKETS Y CONFIRMACIONES
            // ========================================================
            if (interaction.isButton()) {
                const id = interaction.customId || "";

                // Confirmación de eliminación de panel administrativo
                if (id.startsWith("PANEL_CONFIRM_DEL_")) {
                    const auth = await permissionMiddleware.guardInteraction(interaction, "tickets");
                    if (!auth.ok) return;

                    const panelId = parseInt(id.replace("PANEL_CONFIRM_DEL_", ""), 10);
                    const panel = await panelManager.getPanelById(bot, panelId);

                    await panelManager.deletePanel(bot, panelId);

                    return interaction.update({
                        content: `🗑️ El panel **${panel ? panel.name : panelId}** y sus opciones han sido eliminados de la base de datos.`,
                        components: []
                    });
                }

                if (id === "PANEL_CANCEL_DEL") {
                    const auth = await permissionMiddleware.guardInteraction(interaction, "tickets");
                    if (!auth.ok) return;

                    return interaction.update({
                        content: "❌ Eliminación cancelada.",
                        components: []
                    });
                }

                // Botones operativos dentro del ticket
                if (id === "TICK_CLOSE") {
                    return await service.requestClose(bot, interaction);
                }

                if (id === "TICK_CONFIRM_CLOSE") {
                    return await service.executeClose(bot, interaction);
                }

                if (id === "TICK_CANCEL_CLOSE") {
                    const ticket = await bot.db.get("SELECT * FROM tickets WHERE channel_id = ?", [interaction.channelId]);
                    if (ticket && !(await service._canAccessTicket(interaction, ticket))) {
                        return interaction.reply({
                            content: "<:forbidden:1568246186702274733> No tienes autorización para cancelar el cierre de este ticket.",
                            ephemeral: true
                        });
                    }
                    return await interaction.update({
                        content: "✅ Cierre cancelado. El ticket continuará activo.",
                        components: []
                    });
                }

                if (id === "TICK_CLAIM") {
                    return await service.claimTicket(bot, interaction);
                }

                if (id === "TICK_TRANSCRIPT") {
                    await interaction.deferReply({ ephemeral: true });
                    const ticket = await bot.db.get("SELECT * FROM tickets WHERE channel_id = ?", [interaction.channelId]);
                    if (!ticket) {
                        return interaction.editReply({
                            content: "<:forbidden:1568246186702274733> Este canal no figura como un ticket en la base de datos."
                        });
                    }
                    if (!(await service._canAccessTicket(interaction, ticket))) {
                        return interaction.editReply({
                            content: "<:forbidden:1568246186702274733> No tienes autorización para descargar la transcripción de este ticket."
                        });
                    }
                    const attachment = await service.generateTranscript(interaction.channel, ticket);
                    return await interaction.editReply({
                        content: "📋 **Copia de seguridad del ticket:**",
                        files: [attachment]
                    });
                }
            }
        } catch (err) {
            console.error("[tickets interactionCreate] Error:", err);
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({
                    content: "Ocurrió un error al procesar la interacción del sistema de tickets.",
                    ephemeral: true
                }).catch(() => null);
            } else {
                await interaction.followUp({
                    content: "Ocurrió un error al procesar la interacción.",
                    ephemeral: true
                }).catch(() => null);
            }
        }
    }
};
