// modules/permissions/commands/permisos.js
"use strict";

const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const coreConfig = require("../../../core/config");
const { CATEGORIES, permissionManager, diagnoseDiscordVisibility } = require("../../../core/permissions");
const ui = require("../ui");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("permisos")
        .setDescription("Sistema unificado de permisos por Rol y por Comando del Ejército Nacional")
        .addSubcommand(sub =>
            sub.setName("listar")
                .setDescription("Abre el panel principal para configurar permisos por rol o por comando")
                .addStringOption(opt =>
                    opt.setName("modulo")
                        .setDescription("Filtrar por módulo específico")
                        .setRequired(false)
                        .setAutocomplete(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("matriz")
                .setDescription("Elige un rol y marca directamente todos los comandos que puede usar")
                .addRoleOption(opt =>
                    opt.setName("rol").setDescription("Rol de Discord a configurar").setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("ver")
                .setDescription("Muestra el detalle de permisos de un comando específico")
                .addStringOption(opt =>
                    opt.setName("funcion")
                        .setDescription("Comando o función")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("probar")
                .setDescription("Diagnostica si un usuario tiene permiso real para usar un comando")
                .addUserOption(opt =>
                    opt.setName("usuario").setDescription("Usuario a diagnosticar").setRequired(true)
                )
                .addStringOption(opt =>
                    opt.setName("funcion")
                        .setDescription("Comando o función a probar")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("modulo")
                .setDescription("Asigna o retira un rol a todos los comandos de un módulo")
                .addStringOption(opt =>
                    opt.setName("modulo")
                        .setDescription("Nombre del módulo")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
                .addStringOption(opt =>
                    opt.setName("accion")
                        .setDescription("Agregar o quitar rol")
                        .setRequired(true)
                        .addChoices(
                            { name: "Agregar rol al módulo", value: "add" },
                            { name: "Quitar rol del módulo", value: "remove" }
                        )
                )
                .addRoleOption(opt =>
                    opt.setName("rol").setDescription("Rol de Discord").setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("rol")
                .setDescription("Agrega, quita o limpia roles permitidos para un comando específico")
                .addStringOption(opt =>
                    opt.setName("accion")
                        .setDescription("Acción")
                        .setRequired(true)
                        .addChoices(
                            { name: "Agregar rol", value: "add" },
                            { name: "Quitar rol", value: "remove" },
                            { name: "Limpiar todos los roles", value: "clear" }
                        )
                )
                .addStringOption(opt =>
                    opt.setName("funcion")
                        .setDescription("Comando o función")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
                .addRoleOption(opt =>
                    opt.setName("rol").setDescription("Rol de Discord (no requerido para limpiar)").setRequired(false)
                )
        )
        .addSubcommand(sub =>
            sub.setName("usuario")
                .setDescription("Agrega, quita o limpia usuarios permitidos para un comando")
                .addStringOption(opt =>
                    opt.setName("accion")
                        .setDescription("Acción")
                        .setRequired(true)
                        .addChoices(
                            { name: "Agregar usuario", value: "add" },
                            { name: "Quitar usuario", value: "remove" },
                            { name: "Limpiar usuarios", value: "clear" }
                        )
                )
                .addStringOption(opt =>
                    opt.setName("funcion")
                        .setDescription("Comando o función")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
                .addUserOption(opt =>
                    opt.setName("usuario").setDescription("Usuario de Discord").setRequired(false)
                )
        )
        .addSubcommand(sub =>
            sub.setName("categoria")
                .setDescription("Cambia la categoría de acceso de un comando")
                .addStringOption(opt =>
                    opt.setName("funcion")
                        .setDescription("Comando o función")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
                .addStringOption(opt =>
                    opt.setName("categoria")
                        .setDescription("Nueva categoría de acceso")
                        .setRequired(true)
                        .addChoices(
                            { name: "Público / Tropa General", value: CATEGORIES.OPEN },
                            { name: "Por Rol o Usuario", value: CATEGORIES.ROLE_SCOPED },
                            { name: "Alto Mando / Generales", value: CATEGORIES.ADMIN_RESTRICTED }
                        )
                )
        )
        .addSubcommand(sub =>
            sub.setName("auditoria")
                .setDescription("Muestra los últimos cambios realizados en los permisos del sistema")
        )
        .addSubcommand(sub =>
            sub.setName("restablecer")
                .setDescription("Restablece la configuración predeterminada de un comando")
                .addStringOption(opt =>
                    opt.setName("funcion")
                        .setDescription("Comando o función")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
        ),

    async autocomplete(bot, interaction) {
        const focused = interaction.options.getFocused(true);
        const query = String(focused.value || "").toLowerCase();

        if (focused.name === "funcion") {
            const list = permissionManager.listAllFeatures()
                .filter(f =>
                    f.feature_key.toLowerCase().includes(query) ||
                    f.name.toLowerCase().includes(query) ||
                    f.module_name.toLowerCase().includes(query)
                )
                .slice(0, 25)
                .map(f => ({
                    name: `${f.feature_key} — ${f.name}`.slice(0, 100),
                    value: f.feature_key
                }));
            return interaction.respond(list);
        }

        if (focused.name === "modulo") {
            const mods = permissionManager.getModules()
                .filter(m => m.toLowerCase().includes(query))
                .slice(0, 25)
                .map(m => ({ name: m, value: m }));
            return interaction.respond(mods);
        }

        return interaction.respond([]);
    },

    async execute(bot, interaction) {
        const sub = interaction.options.getSubcommand();
        await permissionManager.reloadCache();

        if (sub === "listar") {
            const mod = interaction.options.getString("modulo") || "ALL";
            return interaction.reply({
                ...ui.buildOverview(permissionManager, mod),
                ephemeral: true
            });
        }

        if (sub === "matriz") {
            const role = interaction.options.getRole("rol");
            return interaction.reply({
                ...ui.buildRoleMatrix(permissionManager, role),
                ephemeral: true
            });
        }

        if (sub === "ver") {
            const rawKey = interaction.options.getString("funcion");
            const cfg = permissionManager.getFeature(rawKey);
            if (!cfg) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> No existe ningún comando con clave \`${rawKey}\`.`,
                    ephemeral: true
                });
            }
            return interaction.reply({
                ...ui.buildFeatureDetail(permissionManager, cfg),
                ephemeral: true
            });
        }

        if (sub === "probar") {
            const targetUser = interaction.options.getUser("usuario");
            const rawKey = interaction.options.getString("funcion");
            const cfg = permissionManager.getFeature(rawKey);

            if (!cfg) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> La función \`${rawKey}\` no existe en el registro.`,
                    ephemeral: true
                });
            }

            await interaction.deferReply({ ephemeral: true });
            const targetMember = await interaction.guild.members.fetch({ user: targetUser.id, force: true }).catch(() => targetUser);
            const explain = await permissionManager.explainPermission(targetMember, cfg.feature_key, { guild: interaction.guild });
            const discordDiag = await diagnoseDiscordVisibility({
                client: bot.client,
                guild: interaction.guild,
                channel: interaction.channel,
                member: targetMember,
                commandName: cfg.feature_key
            }).catch(() => null);

            return interaction.editReply({
                embeds: [ui.buildTestResult(targetUser, explain, interaction.guild, discordDiag)]
            });
        }

        if (sub === "modulo") {
            await interaction.deferReply({ ephemeral: true });
            const modName = interaction.options.getString("modulo");
            const accion = interaction.options.getString("accion");
            const role = interaction.options.getRole("rol");

            try {
                const updated = await permissionManager.setModuleRole(modName, role.id, accion, interaction.user);
                return interaction.editReply({
                    content: `<a:check:1563959567191244892> Rol <@&${role.id}> ${accion === "add" ? "agregado a" : "retirado de"} **${updated.length}** comando(s) del módulo \`${modName}\`.`
                });
            } catch (err) {
                return interaction.editReply({
                    content: `<:forbidden:1568246186702274733> ${err.message}`
                });
            }
        }

        if (sub === "rol") {
            const accion = interaction.options.getString("accion");
            const rawKey = interaction.options.getString("funcion");
            const role = interaction.options.getRole("rol");

            const cfg = permissionManager.getFeature(rawKey);
            if (!cfg) {
                return interaction.reply({ content: `Comando \`${rawKey}\` no encontrado.`, ephemeral: true });
            }

            if ((accion === "add" || accion === "remove") && !role) {
                return interaction.reply({ content: "Debes indicar el `rol` para agregar o quitar.", ephemeral: true });
            }

            let updated;
            if (accion === "add") {
                updated = await permissionManager.addRole(cfg.feature_key, role.id, interaction.user);
            } else if (accion === "remove") {
                updated = await permissionManager.removeRole(cfg.feature_key, role.id, interaction.user);
            } else {
                updated = await permissionManager.setRoles(cfg.feature_key, [], interaction.user);
            }

            return interaction.reply({
                content: `<a:check:1563959567191244892> Roles actualizados para \`${updated.feature_key}\`.`,
                ...ui.buildFeatureDetail(permissionManager, updated),
                ephemeral: true
            });
        }

        if (sub === "usuario") {
            const accion = interaction.options.getString("accion");
            const rawKey = interaction.options.getString("funcion");
            const user = interaction.options.getUser("usuario");

            const cfg = permissionManager.getFeature(rawKey);
            if (!cfg) {
                return interaction.reply({ content: `Comando \`${rawKey}\` no encontrado.`, ephemeral: true });
            }

            if ((accion === "add" || accion === "remove") && !user) {
                return interaction.reply({ content: "Debes indicar el `usuario` para agregar o quitar.", ephemeral: true });
            }

            let updated;
            if (accion === "add") {
                updated = await permissionManager.addUser(cfg.feature_key, user.id, interaction.user);
            } else if (accion === "remove") {
                updated = await permissionManager.removeUser(cfg.feature_key, user.id, interaction.user);
            } else {
                updated = await permissionManager.setUsers(cfg.feature_key, [], interaction.user);
            }

            return interaction.reply({
                content: `<a:check:1563959567191244892> Usuarios actualizados para \`${updated.feature_key}\`.`,
                ...ui.buildFeatureDetail(permissionManager, updated),
                ephemeral: true
            });
        }

        if (sub === "categoria") {
            const rawKey = interaction.options.getString("funcion");
            const categoria = interaction.options.getString("categoria");
            const cfg = permissionManager.getFeature(rawKey);
            if (!cfg) {
                return interaction.reply({ content: `Comando \`${rawKey}\` no encontrado.`, ephemeral: true });
            }

            const updated = await permissionManager.setCategory(cfg.feature_key, categoria, interaction.user);
            return interaction.reply({
                content: `<a:check:1563959567191244892> Categoría actualizada a \`${categoria}\` para \`${updated.feature_key}\`.`,
                ...ui.buildFeatureDetail(permissionManager, updated),
                ephemeral: true
            });
        }

        if (sub === "auditoria") {
            const logs = await permissionManager.getAuditLogs(15);
            const embed = new EmbedBuilder()
                .setColor(coreConfig.colors?.militaryGold || "#d4af37")
                .setTitle("📜 Auditoría Reciente de Permisos")
                .setDescription(
                    logs.length
                        ? logs.map(l => `• <t:${Math.floor(Number(l.created_at) / 1000)}:R> **\`${l.feature_key}\`** — \`${l.action}\` por <@${l.actor_id}>`).join("\n").slice(0, 3800)
                        : "*No hay registros recientes en la auditoría.*"
                )
                .setTimestamp();
            coreConfig.applyInstitutionThumbnail(embed);
            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (sub === "restablecer") {
            const rawKey = interaction.options.getString("funcion");
            const cfg = permissionManager.getFeature(rawKey);
            if (!cfg) {
                return interaction.reply({ content: `Comando \`${rawKey}\` no encontrado.`, ephemeral: true });
            }
            const updated = await permissionManager.resetFeature(cfg.feature_key, interaction.user);
            return interaction.reply({
                content: `<a:check:1563959567191244892> Permisos de \`${updated.feature_key}\` restablecidos.`,
                ...ui.buildFeatureDetail(permissionManager, updated),
                ephemeral: true
            });
        }
    }
};
