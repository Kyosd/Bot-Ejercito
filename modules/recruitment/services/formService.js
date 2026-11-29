// modules/recruitment/services/formService.js
"use strict";

const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require("discord.js");
const config = require("../config");

module.exports = {
    /**
     * Construye el modal de Discord correspondiente a una fase
     */
    buildPhaseModal(phase, processId) {
        const formConfig = config.PHASE_FORMS[phase];
        if (!formConfig) {
            throw new Error(`No existe configuración de formulario para la Fase ${phase}`);
        }

        const modal = new ModalBuilder()
            .setCustomId(`RECRUIT_MODAL_SUBMIT:${phase}:${processId}`)
            .setTitle(formConfig.title.substring(0, 45)); // Máximo 45 caracteres en Discord

        // Discord permite máximo 5 ActionRows en un modal
        const rows = formConfig.fields.slice(0, 5).map(f => {
            const input = new TextInputBuilder()
                .setCustomId(f.id)
                .setLabel(f.label.substring(0, 45))
                .setStyle(f.style === "PARAGRAPH" ? TextInputStyle.Paragraph : TextInputStyle.Short)
                .setPlaceholder(f.placeholder ? f.placeholder.substring(0, 100) : "")
                .setRequired(f.required !== false);

            if (f.maxLength) {
                input.setMaxLength(f.maxLength);
            }

            return new ActionRowBuilder().addComponents(input);
        });

        modal.addComponents(...rows);
        return modal;
    },

    /**
     * Extrae y estructura las respuestas recibidas en el modal submission
     */
    extractAnswers(modalInteraction, phase) {
        const formConfig = config.PHASE_FORMS[phase];
        if (!formConfig) return [];

        const answers = [];
        for (const field of formConfig.fields) {
            const rawValue = modalInteraction.fields.getTextInputValue(field.id) || "";
            answers.push({
                field_id: field.id,
                label: field.label,
                value: rawValue.trim()
            });
        }
        return answers;
    }
};
