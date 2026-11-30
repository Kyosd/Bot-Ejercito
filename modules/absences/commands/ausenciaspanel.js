// modules/absences/commands/ausenciaspanel.js
"use strict";

const { SlashCommandBuilder, ChannelType, PermissionFlagsBits } = require("discord.js");
const { permissionManager } = require("../../../core/permissions");
const ui = require("../ui");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("ausenciaspanel")
        .setDescription("Despliega el panel interactivo de ausencias e inactividades militares")
        .setDefaultMemberPermissions(PermissionFlagsBits.SendMessages)
        .addChannelOption(opt =>
            opt.setName("canal")
                .setDescription("Canal de destino (por defecto el canal actual)")
                .addChannelTypes(ChannelType.GuildText)
                .setRequired(false)
        ),

    async execute(bot, interaction) {
        const auth = await permissionManager.canExecute(interaction.member, "ausenciaspanel");
        if (!auth.ok) {
            return interaction.reply({
                content: `<a:warning:1565451290367107092> No tienes autorización para desplegar el panel de ausencias.\n*Detalle:* ${auth.reason}`,
                ephemeral: true
            });
        }

        const channel = interaction.options.getChannel("canal") || interaction.channel;
        await interaction.deferReply({ ephemeral: true });

        const sent = await ui.deploy(bot, channel);
        if (!sent) {
            return interaction.editReply({
                content: "<a:warning:1565451290367107092> No se pudo desplegar el panel. Verifica que el bot tenga permisos de 'Ver canal' y 'Enviar mensajes' en el canal indicado."
            });
        }

        return interaction.editReply({
            content: `<a:success:1563959567191244892> Panel de ausencias militares desplegado correctamente en <#${channel.id}>.`
        });
    }
};
