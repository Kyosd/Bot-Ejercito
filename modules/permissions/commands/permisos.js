// modules/permissions/commands/permisos.js
"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { permissionManager, CATEGORIES } = require("../../../core/permissions");
const ui = require("../ui");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("permisos")
        .setDescription("Sistema centralizado de permisos y autorizaciones de Bot-Ejército")
        .addSubcommand(sub =>
            sub.setName("listar")
                .setDescription("Despliega el panel interactivo y listado de permisos del bot")
                .addStringOption(opt =>
                    opt.setName("modulo")
                        .setDescription("Filtrar por módulo específico")
                        .setRequired(false)
                        .setAutocomplete(true)
                )
                .addStringOption(opt =>
                    opt.setName("categoria")
                        .setDescription("Filtrar por categoría")
                        .setRequired(false)
                        .addChoices(
                            { name: "Administrativo", value: CATEGORIES.ADMINISTRATIVO },
                            { name: "Operativo", value: CATEGORIES.OPERATIVO },
                            { name: "Consulta", value: CATEGORIES.CONSULTA },
                            { name: "Personalizado", value: CATEGORIES.PERSONALIZADO }
                        )
                )
        )
        .addSubcommand(sub =>
            sub.setName("ver")
                .setDescription("Consulta los detalles de configuración de una funcionalidad")
                .addStringOption(opt =>
                    opt.setName("funcionalidad")
                        .setDescription("Clave de la funcionalidad (ej: arresto, reclutamiento, sancionar)")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("probar")
                .setDescription("Diagnostica si un usuario puede usar una función y explica el motivo")
                .addStringOption(opt =>
                    opt.setName("funcionalidad")
                        .setDescription("Clave de la función a evaluar")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
                .addUserOption(opt =>
                    opt.setName("usuario")
                        .setDescription("Usuario a evaluar (por defecto tú)")
                        .setRequired(false)
                )
        )
        .addSubcommand(sub =>
            sub.setName("rol")
                .setDescription("Agrega o quita un rol autorizado a una funcionalidad")
                .addStringOption(opt =>
                    opt.setName("accion")
                        .setDescription("Acción a realizar")
                        .setRequired(true)
                        .addChoices(
                            { name: "Agregar", value: "agregar" },
                            { name: "Quitar", value: "quitar" }
                        )
                )
                .addStringOption(opt =>
                    opt.setName("funcionalidad")
                        .setDescription("Clave de la funcionalidad")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
                .addRoleOption(opt =>
                    opt.setName("rol")
                        .setDescription("Rol de Discord")
                        .setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("usuario")
                .setDescription("Autoriza o desautoriza individualmente a un usuario para una función")
                .addStringOption(opt =>
                    opt.setName("accion")
                        .setDescription("Acción a realizar")
                        .setRequired(true)
                        .addChoices(
                            { name: "Agregar", value: "agregar" },
                            { name: "Quitar", value: "quitar" }
                        )
                )
                .addStringOption(opt =>
                    opt.setName("funcionalidad")
                        .setDescription("Clave de la funcionalidad")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
                .addUserOption(opt =>
                    opt.setName("usuario")
                        .setDescription("Usuario de Discord")
                        .setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("categoria")
                .setDescription("Modifica la clasificación de una funcionalidad")
                .addStringOption(opt =>
                    opt.setName("funcionalidad")
                        .setDescription("Clave de la funcionalidad")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
                .addStringOption(opt =>
                    opt.setName("categoria")
                        .setDescription("Nueva categoría")
                        .setRequired(true)
                        .addChoices(
                            { name: "Administrativo", value: CATEGORIES.ADMINISTRATIVO },
                            { name: "Operativo", value: CATEGORIES.OPERATIVO },
                            { name: "Consulta", value: CATEGORIES.CONSULTA },
                            { name: "Personalizado", value: CATEGORIES.PERSONALIZADO }
                        )
                )
        )
        .addSubcommand(sub =>
            sub.setName("configurar")
                .setDescription("Configura de forma completa una funcionalidad")
                .addStringOption(opt =>
                    opt.setName("funcionalidad")
                        .setDescription("Clave de la funcionalidad")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
                .addStringOption(opt =>
                    opt.setName("categoria")
                        .setDescription("Categoría")
                        .setRequired(false)
                        .addChoices(
                            { name: "Administrativo", value: CATEGORIES.ADMINISTRATIVO },
                            { name: "Operativo", value: CATEGORIES.OPERATIVO },
                            { name: "Consulta", value: CATEGORIES.CONSULTA },
                            { name: "Personalizado", value: CATEGORIES.PERSONALIZADO }
                        )
                )
                .addBooleanOption(opt =>
                    opt.setName("habilitado")
                        .setDescription("¿Estado habilitado o deshabilitado?")
                        .setRequired(false)
                )
        )
        .addSubcommand(sub =>
            sub.setName("modulo")
                .setDescription("Agrega o quita un rol autorizado a todas las funciones de un módulo completo")
                .addStringOption(opt =>
                    opt.setName("accion")
                        .setDescription("Acción a realizar")
                        .setRequired(true)
                        .addChoices(
                            { name: "Agregar", value: "agregar" },
                            { name: "Quitar", value: "quitar" }
                        )
                )
                .addStringOption(opt =>
                    opt.setName("modulo")
                        .setDescription("Nombre del módulo (ej: recruitment, sanctions, promotions, personnel)")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
                .addRoleOption(opt =>
                    opt.setName("rol")
                        .setDescription("Rol de Discord")
                        .setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("restablecer")
                .setDescription("Restaura la configuración por defecto de una funcionalidad")
                .addStringOption(opt =>
                    opt.setName("funcionalidad")
                        .setDescription("Clave de la funcionalidad a restablecer")
                        .setRequired(true)
                        .setAutocomplete(true)
                )
        ),

    async autocomplete(bot, interaction) {
        const focused = interaction.options.getFocused(true);
        const query = String(focused.value || "").toLowerCase().trim();

        if (focused.name === "funcionalidad") {
            const all = permissionManager.getAllFeatures();
            const filtered = all.filter(f =>
                f.feature_key.toLowerCase().includes(query) ||
                (f.name && f.name.toLowerCase().includes(query)) ||
                (f.module_name && f.module_name.toLowerCase().includes(query))
            ).slice(0, 25);

            return interaction.respond(
                filtered.map(f => ({
                    name: `${f.feature_key} — ${f.name || f.feature_key}`.slice(0, 100),
                    value: f.feature_key
                }))
            ).catch(() => null);
        }

        if (focused.name === "modulo") {
            const modules = permissionManager.getModules();
            const filtered = modules.filter(m => m.toLowerCase().includes(query)).slice(0, 25);
            return interaction.respond(
                filtered.map(m => ({
                    name: `Módulo: ${m.toUpperCase()}`,
                    value: m
                }))
            ).catch(() => null);
        }
    },

    async execute(bot, interaction) {
        // Doble validación de seguridad: solo administradores autorizados pueden usar /permisos
        const auth = await permissionManager.canExecute(interaction.member, "permisos", { guild: interaction.guild });
        if (!auth.ok) {
            return interaction.reply({
                content: `<:forbidden:1568246186702274733> **Acceso Denegado:** No tienes autorización para administrar los permisos del sistema.\n*Detalle:* ${auth.reason}`,
                ephemeral: true
            });
        }

        const sub = interaction.options.getSubcommand();

        // ----------------------------------------------------
        // /permisos listar
        // ----------------------------------------------------
        if (sub === "listar") {
            await interaction.deferReply({ ephemeral: true });
            const moduleFilter = interaction.options.getString("modulo");
            const catFilter = interaction.options.getString("categoria");
            const filters = {
                module: moduleFilter || "ALL",
                category: catFilter || "ALL"
            };

            const view = ui.buildOverview(permissionManager, filters);
            return interaction.editReply(view);
        }

        // ----------------------------------------------------
        // /permisos ver
        // ----------------------------------------------------
        if (sub === "ver") {
            const key = interaction.options.getString("funcionalidad").trim().toLowerCase();
            const feature = permissionManager.getFeature(key);

            if (!feature) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> No existe ninguna funcionalidad registrada con la clave \`${key}\`.`,
                    ephemeral: true
                });
            }

            const embed = ui.buildFeatureDetail(feature, permissionManager);
            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        // ----------------------------------------------------
        // /permisos probar
        // ----------------------------------------------------
        if (sub === "probar") {
            await interaction.deferReply({ ephemeral: true });
            const key = interaction.options.getString("funcionalidad").trim().toLowerCase();
            const targetUser = interaction.options.getUser("usuario") || interaction.user;
            const targetMember = interaction.guild?.members.cache.get(targetUser.id)
                || await interaction.guild?.members.fetch(targetUser.id).catch(() => null);

            const explanation = await permissionManager.explainPermission(targetMember || targetUser, key, { guild: interaction.guild });
            const embed = ui.buildTestResult(explanation, targetUser);
            return interaction.editReply({ embeds: [embed] });
        }

        // ----------------------------------------------------
        // /permisos modulo
        // ----------------------------------------------------
        if (sub === "modulo") {
            const accion = interaction.options.getString("accion");
            const modulo = interaction.options.getString("modulo").trim().toLowerCase();
            const role = interaction.options.getRole("rol");

            const features = permissionManager.getFeaturesByModule(modulo);
            if (!features.length) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> Módulo \`${modulo}\` no encontrado. Disponibles: \`${permissionManager.getModules().join(", ")}\`.`,
                    ephemeral: true
                });
            }

            await interaction.deferReply({ ephemeral: true });
            const updated = await permissionManager.setModuleRole(modulo, accion, role.id, interaction.user);
            const verb = accion === "agregar" ? "agregado a" : "retirado de";
            return interaction.editReply({
                content: `<a:check:1563959567191244892> **Permiso de módulo actualizado:** El rol ${role} fue ${verb} **${updated.length}** funcionalidades del módulo \`${modulo.toUpperCase()}\`.`
            });
        }

        // ----------------------------------------------------
        // /permisos rol
        // ----------------------------------------------------
        if (sub === "rol") {
            const accion = interaction.options.getString("accion");
            const key = interaction.options.getString("funcionalidad").trim().toLowerCase();
            const role = interaction.options.getRole("rol");

            const feature = permissionManager.getFeature(key);
            if (!feature) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> Funcionalidad \`${key}\` no encontrada.`,
                    ephemeral: true
                });
            }

            if (accion === "agregar") {
                await permissionManager.addRole(key, role.id, interaction.user);
                return interaction.reply({
                    content: `<a:check:1563959567191244892> **Rol agregado:** ${role} ha sido autorizado para utilizar \`${feature.name}\` (\`${key}\`).`,
                    ephemeral: true
                });
            } else {
                await permissionManager.removeRole(key, role.id, interaction.user);
                return interaction.reply({
                    content: `<a:check:1563959567191244892> **Rol retirado:** ${role} ya no está autorizado para \`${feature.name}\` (\`${key}\`).`,
                    ephemeral: true
                });
            }
        }

        // ----------------------------------------------------
        // /permisos usuario
        // ----------------------------------------------------
        if (sub === "usuario") {
            const accion = interaction.options.getString("accion");
            const key = interaction.options.getString("funcionalidad").trim().toLowerCase();
            const target = interaction.options.getUser("usuario");

            // Protección de auto-asignación por usuarios no administradores maestros
            if (target.id === interaction.user.id && !permissionManager.isMasterAdmin(interaction.member)) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> Por seguridad, no puedes asignarte permisos directamente a ti mismo.`,
                    ephemeral: true
                });
            }

            const feature = permissionManager.getFeature(key);
            if (!feature) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> Funcionalidad \`${key}\` no encontrada.`,
                    ephemeral: true
                });
            }

            if (accion === "agregar") {
                await permissionManager.addUser(key, target.id, interaction.user);
                return interaction.reply({
                    content: `<a:check:1563959567191244892> **Usuario autorizado:** <@${target.id}> ha sido autorizado directamente para \`${feature.name}\` (\`${key}\`).`,
                    ephemeral: true
                });
            } else {
                await permissionManager.removeUser(key, target.id, interaction.user);
                return interaction.reply({
                    content: `<a:check:1563959567191244892> **Autorización retirada:** <@${target.id}> ya no tiene permiso individual para \`${feature.name}\` (\`${key}\`).`,
                    ephemeral: true
                });
            }
        }

        // ----------------------------------------------------
        // /permisos categoria
        // ----------------------------------------------------
        if (sub === "categoria") {
            const key = interaction.options.getString("funcionalidad").trim().toLowerCase();
            const newCat = interaction.options.getString("categoria");

            const feature = permissionManager.getFeature(key);
            if (!feature) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> Funcionalidad \`${key}\` no encontrada.`,
                    ephemeral: true
                });
            }

            await permissionManager.setCategory(key, newCat, interaction.user);
            return interaction.reply({
                content: `<a:check:1563959567191244892> **Categoría actualizada:** \`${feature.name}\` clasificada ahora como **${newCat}**.`,
                ephemeral: true
            });
        }

        // ----------------------------------------------------
        // /permisos configurar
        // ----------------------------------------------------
        if (sub === "configurar") {
            const key = interaction.options.getString("funcionalidad").trim().toLowerCase();
            const feature = permissionManager.getFeature(key);
            if (!feature) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> Funcionalidad \`${key}\` no encontrada.`,
                    ephemeral: true
                });
            }

            const cat = interaction.options.getString("categoria");
            const enabled = interaction.options.getBoolean("habilitado");

            if (cat) await permissionManager.setCategory(key, cat, interaction.user);
            if (enabled !== null) await permissionManager.setEnabled(key, enabled, interaction.user);

            const updated = permissionManager.getFeature(key);
            return interaction.reply({
                content: `<a:check:1563959567191244892> **Configuración actualizada para \`${updated.name}\`:**\n• Categoría: **${updated.category}**\n• Estado: **${updated.enabled ? "HABILITADO" : "DESHABILITADO"}**`,
                ephemeral: true
            });
        }

        // ----------------------------------------------------
        // /permisos restablecer
        // ----------------------------------------------------
        if (sub === "restablecer") {
            const key = interaction.options.getString("funcionalidad").trim().toLowerCase();
            const feature = permissionManager.getFeature(key);
            if (!feature) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> Funcionalidad \`${key}\` no encontrada.`,
                    ephemeral: true
                });
            }

            await permissionManager.resetFeature(key, interaction.user);
            return interaction.reply({
                content: `♻️ **Configuración restablecida:** \`${feature.name}\` (\`${key}\`) ha vuelto a sus valores predeterminados seguros.`,
                ephemeral: true
            });
        }
    }
};
