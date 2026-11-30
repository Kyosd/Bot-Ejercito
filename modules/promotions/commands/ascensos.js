// modules/promotions/commands/ascensos.js
"use strict";

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder } = require("discord.js");
const coreConfig = require("../../../core/config");
const { permissionManager } = require("../../../core/permissions");
const promotionsService = require("../services/promotionsService");
const embeds = require("../embeds");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("ascensos")
        .setDescription("Gestión institucional de ascensos militares y acreditación post-ceremonia")
        .setDefaultMemberPermissions(PermissionFlagsBits.SendMessages)
        // 1. PUBLICAR PANEL PÚBLICO
        .addSubcommand(sub =>
            sub
                .setName("panel")
                .setDescription("Despliega o actualiza el panel público oficial para solicitar ascensos")
                .addChannelOption(opt =>
                    opt
                        .setName("canal")
                        .setDescription("Canal donde publicar el panel (por defecto canal actual)")
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(false)
                )
        )
        // 2. ABRIR / CERRAR VENTANA POST-CEREMONIA
        .addSubcommand(sub =>
            sub
                .setName("ventana")
                .setDescription("Abre o cierra la recepción de solicitudes de ascensos tras la ceremonia militar")
                .addStringOption(opt =>
                    opt
                        .setName("estado")
                        .setDescription("Estado de la ventana de recepción")
                        .setRequired(true)
                        .addChoices(
                            { name: "Abrir recepción tras ceremonia", value: "ABRIR" },
                            { name: "Cerrar recepción de solicitudes", value: "CERRAR" }
                        )
                )
        )
        // 3. CONFIGURAR CANAL DE DESPACHO (ALTO MANDO)
        .addSubcommand(sub =>
            sub
                .setName("canal")
                .setDescription("Configura el canal oficial de despacho donde el Alto Mando revisa las solicitudes")
                .addChannelOption(opt =>
                    opt
                        .setName("canal")
                        .setDescription("Canal de texto oficial de gestión de ascensos")
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true)
                )
        )
        // 4. CONSULTAR ESTADO DE SOLICITUD
        .addSubcommand(sub =>
            sub
                .setName("consultar")
                .setDescription("Consulta el estado institucional de una solicitud de ascenso")
                .addUserOption(opt =>
                    opt
                        .setName("usuario")
                        .setDescription("Efectivo militar a consultar (opcional, por defecto tú mismo)")
                        .setRequired(false)
                )
                .addIntegerOption(opt =>
                    opt
                        .setName("id_solicitud")
                        .setDescription("Número de radicado de la solicitud")
                        .setRequired(false)
                )
        ),

    async execute(bot, interaction) {
        const subcmd = interaction.options.getSubcommand();
        const db = bot.db;

        try {
            // ========================================================
            // 1. SUBCOMANDO: PANEL
            // ========================================================
            if (subcmd === "panel") {
                const auth = await permissionManager.canExecute(interaction.member, "ascensos_panel");
                if (!auth.ok && !coreConfig.isGeneral(interaction.member)) {
                    return await interaction.reply({
                        content: "<:forbidden:1568246186702274733> No dispones de los permisos administrativos necesarios para desplegar el panel de ascensos.",
                        ephemeral: true
                    });
                }

                await interaction.deferReply({ ephemeral: true });

                const targetChannel = interaction.options.getChannel("canal") || interaction.channel;
                if (!targetChannel.isTextBased()) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> El canal seleccionado no es un canal de texto válido."
                    });
                }

                const isOpen = await promotionsService.isWindowOpen(db);
                const { embed, components } = embeds.buildPromotionPublicPanel(isOpen);

                const panelMsg = await targetChannel.send({ embeds: [embed], components });
                await promotionsService.savePanelMessage(bot, targetChannel.id, panelMsg.id);

                return await interaction.editReply({
                    content: `<:check:1563959567191244892> Panel institucional de ascensos publicado exitosamente en <#${targetChannel.id}>.`
                });
            }

            // ========================================================
            // 2. SUBCOMANDO: VENTANA
            // ========================================================
            if (subcmd === "ventana") {
                const auth = await permissionManager.canExecute(interaction.member, "ascensos_ventana");
                if (!auth.ok && !coreConfig.isGeneral(interaction.member)) {
                    return await interaction.reply({
                        content: "<:forbidden:1568246186702274733> No dispones de los permisos del Alto Mando para modificar la ventana de ascensos.",
                        ephemeral: true
                    });
                }

                await interaction.deferReply({ ephemeral: true });

                const accion = interaction.options.getString("estado");
                const shouldOpen = accion === "ABRIR";

                await promotionsService.setWindowState(bot, shouldOpen, interaction.user.tag);

                if (shouldOpen) {
                    return await interaction.editReply({
                        content: "<:check:1563959567191244892> **Ventana de Ascensos Militar ABIERTA.**\nLos efectivos militares ya pueden solicitar la asignación de sus nuevos roles tras la ceremonia. El panel público ha sido actualizado en vivo."
                    });
                } else {
                    return await interaction.editReply({
                        content: "🔒 **Ventana de Ascensos Militar CERRADA.**\nSe ha pausado la recepción de solicitudes. El panel público ha sido actualizado reflejando el cierre."
                    });
                }
            }

            // ========================================================
            // 3. SUBCOMANDO: CANAL
            // ========================================================
            if (subcmd === "canal") {
                const auth = await permissionManager.canExecute(interaction.member, "ascensos_canal");
                if (!auth.ok && !coreConfig.isGeneral(interaction.member)) {
                    return await interaction.reply({
                        content: "<:forbidden:1568246186702274733> No dispones de autorización para vincular canales de despacho militar.",
                        ephemeral: true
                    });
                }

                await interaction.deferReply({ ephemeral: true });

                const targetChannel = interaction.options.getChannel("canal");
                if (!targetChannel.isTextBased()) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> El canal seleccionado no es un canal de texto válido."
                    });
                }

                await promotionsService.setDispatchChannel(bot, targetChannel.id);

                return await interaction.editReply({
                    content: `<:check:1563959567191244892> Se ha configurado exitosamente el canal de despacho para el Alto Mando: <#${targetChannel.id}>.`
                });
            }

            // ========================================================
            // 4. SUBCOMANDO: CONSULTAR
            // ========================================================
            if (subcmd === "consultar") {
                await interaction.deferReply({ ephemeral: true });

                const targetUser = interaction.options.getUser("usuario") || interaction.user;
                const reqId = interaction.options.getInteger("id_solicitud");

                let request = null;
                if (reqId) {
                    request = await promotionsService.getRequestById(db, reqId);
                } else {
                    request = await promotionsService.getActiveRequest(db, targetUser.id) ||
                        await db.get("SELECT * FROM promotion_requests WHERE user_id = ? ORDER BY id DESC LIMIT 1", [targetUser.id]);
                }

                if (!request) {
                    return await interaction.editReply({
                        content: `<:forbidden:1568246186702274733> No se encontró ninguna solicitud de ascenso para <@${targetUser.id}>.`
                    });
                }

                const member = await interaction.guild.members.fetch(request.user_id).catch(() => null);
                const { resolveMemberRank } = require("../../../core/identity");
                const resolvedRank = member ? resolveMemberRank(member) : null;

                const { embed } = embeds.buildDispatchEmbed(request, resolvedRank);
                return await interaction.editReply({ embeds: [embed] });
            }

        } catch (err) {
            console.error("[promotions:command] Error ejecutando comando ascensos:", err);
            const msg = `<:forbidden:1568246186702274733> Error institucional: ${err.message}`;
            if (interaction.deferred) {
                await interaction.editReply({ content: msg });
            } else if (!interaction.replied) {
                await interaction.reply({ content: msg, ephemeral: true });
            }
        }
    }
};
