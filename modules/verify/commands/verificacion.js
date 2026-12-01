"use strict";

const { SlashCommandBuilder, ChannelType, EmbedBuilder } = require("discord.js");
const coreConfig = require("../../../core/config");
const config = require("../config");
const service = require("../service");
const suppliesService = require("../../supplies/service");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("verificacion")
        .setDescription("Administración integral del sistema de verificaciones y canal de hilos (Alto Mando)")
        .addSubcommand(sub =>
            sub.setName("limpiar")
                .setDescription("Borra todas las verificaciones y solicitudes para reiniciar el sistema desde cero")
                .addBooleanOption(opt =>
                    opt.setName("quitar_roles")
                        .setDescription("¿Retirar también los roles de verificado a los miembros actualmente verificados?")
                        .setRequired(false)
                )
        )
        .addSubcommand(sub =>
            sub.setName("canal-hilos")
                .setDescription("Configura el canal o foro donde se creará automáticamente la discusión privada al verificar")
                .addChannelOption(opt =>
                    opt.setName("canal")
                        .setDescription("Canal de texto o Canal de Foro (discusiones) establecido para los hilos")
                        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildForum, ChannelType.GuildAnnouncement)
                        .setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("estado")
                .setDescription("Muestra estadísticas y canales configurados del sistema de verificación")
        ),

    async execute(bot, interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === "limpiar") {
            await interaction.deferReply({ ephemeral: true });
            const removeRoles = interaction.options.getBoolean("quitar_roles") ?? false;

            const result = await service.clearAllVerifications(bot, interaction.guild, {
                removeVerifiedRoles: removeRoles
            });

            const embed = new EmbedBuilder()
                .setColor(config.colors.success)
                .setTitle("♻️ Verificaciones Reiniciadas")
                .setDescription(
                    "Se han eliminado todos los registros de verificación del sistema. Los efectivos podrán volver a solicitar su verificación."
                )
                .addFields(
                    { name: "Solicitudes eliminadas", value: `\`${result.deletedRequests}\``, inline: true },
                    { name: "Perfiles reiniciados", value: `\`${result.resetProfiles}\``, inline: true },
                    { name: "Hilos desvinculados", value: `\`${result.deletedThreads}\``, inline: true },
                    ...(removeRoles
                        ? [{ name: "Miembros sin rol de verificado", value: `\`${result.rolesRemovedCount}\``, inline: false }]
                        : [])
                )
                .setFooter({ text: `Ejecutado por ${interaction.user.tag} • Ejército Nacional` })
                .setTimestamp();

            coreConfig.applyInstitutionThumbnail(embed);
            return interaction.editReply({ embeds: [embed] });
        }

        if (sub === "canal-hilos") {
            await interaction.deferReply({ ephemeral: true });
            const channel = interaction.options.getChannel("canal");

            await suppliesService.setThreadsChannel(bot, channel.id);
            const tipoLabel = channel.type === ChannelType.GuildForum
                ? "Canal de Foro (creará discusiones)"
                : "Canal de Texto (creará hilos privados)";

            return interaction.editReply({
                content:
                    `<a:check:1563959567191244892> **Canal de hilos/discusiones de verificación configurado:** <#${channel.id}>\n` +
                    `• **Tipo detectado:** \`${tipoLabel}\`\n` +
                    `• Al aprobar una verificación, el bot creará automáticamente el espacio personal dentro de este canal.`
            });
        }

        if (sub === "estado") {
            await interaction.deferReply({ ephemeral: true });
            const pendingRow = await bot.db.get("SELECT COUNT(*) AS cnt FROM verification_requests WHERE status = 'PENDING'").catch(() => ({ cnt: 0 }));
            const approvedRow = await bot.db.get("SELECT COUNT(*) AS cnt FROM soldier_profiles WHERE verified_at IS NOT NULL").catch(() => ({ cnt: 0 }));
            const threadsRow = await bot.db.get("SELECT COUNT(*) AS cnt FROM supply_threads").catch(() => ({ cnt: 0 }));
            const threadChannelId = await suppliesService.getThreadsChannelId(bot);

            const embed = new EmbedBuilder()
                .setColor(config.colors.embed)
                .setTitle("📋 Estado del Sistema de Verificación")
                .addFields(
                    { name: "Solicitudes pendientes", value: `\`${pendingRow?.cnt || 0}\``, inline: true },
                    { name: "Efectivos verificados", value: `\`${approvedRow?.cnt || 0}\``, inline: true },
                    { name: "Hilos vinculados", value: `\`${threadsRow?.cnt || 0}\``, inline: true },
                    { name: "Canal de panel", value: config.panelChannel ? `<#${config.panelChannel}>` : "`No configurado`", inline: true },
                    { name: "Canal de solicitudes", value: config.requestsChannel ? `<#${config.requestsChannel}>` : "`No configurado`", inline: true },
                    { name: "Canal de hilos / foro", value: threadChannelId ? `<#${threadChannelId}>` : "`No configurado (usa /verificacion canal-hilos)`", inline: false }
                )
                .setTimestamp();

            coreConfig.applyInstitutionThumbnail(embed);
            return interaction.editReply({ embeds: [embed] });
        }
    }
};
