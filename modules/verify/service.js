"use strict";

const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    PermissionFlagsBits
} = require("discord.js");

const config = require("./config");
const coreConfig = require("../../core/config");
const { rankCodeFor, buildNickname, resolveMemberRank, resolveMemberDivision } = require("../../core/identity");

async function fetchTextChannel(bot, channelId) {
    if (!channelId) return null;
    return bot.client.channels.fetch(channelId).catch(() => null);
}

async function generateUniquePlate(db) {
    for (let i = 0; i < 40; i++) {
        const plate = String(1000 + Math.floor(Math.random() * 9000));
        const exists = await db.get("SELECT user_id FROM soldier_profiles WHERE plate = ?", [plate]);
        if (!exists) return plate;
    }
    return String(Date.now()).slice(-4);
}

async function applyNicknameAndRoles(guild, member, plate, displayName, rankCode) {
    const nick = buildNickname(plate, displayName, rankCode);
    await member.setNickname(nick, "Verificación militar").catch(err => {
        console.warn("[verify] No se pudo cambiar el apodo (permisos/jerarquía):", err.message);
    });

    for (const roleId of config.verifiedRoleIds) {
        if (guild.roles.cache.has(roleId) || await guild.roles.fetch(roleId).catch(() => null)) {
            await member.roles.add(roleId, "Verificación militar").catch(err => {
                console.warn("[verify] No se pudo añadir rol", roleId, err.message);
            });
        }
    }

    for (const roleId of config.unverifiedRoleIds) {
        if (member.roles.cache.has(roleId)) {
            await member.roles.remove(roleId, "Verificación militar").catch(() => null);
        }
    }

    return nick;
}

function formatVetoBlockMessage(veto) {
    const vigencia = veto.veto_type === "PERMANENTE"
        ? "**Permanente**"
        : `hasta <t:${Math.floor(Number(veto.end_date) / 1000)}:F> (<t:${Math.floor(Number(veto.end_date) / 1000)}:R>)`;
    return (
        `<:forbidden:1568246186702274733> **Reincorporación Bloqueada por Veto Institucional**\n\n` +
        `• **Tipo:** \`${veto.veto_type}\`\n` +
        `• **Motivo:** ${veto.reason}\n` +
        `• **Vigencia:** ${vigencia}\n\n` +
        `No puedes verificarte mientras este veto siga activo.`
    );
}

module.exports = {
    async deployPanel(bot, channel) {
        const embed = new EmbedBuilder()
            .setColor(config.colors.gold)
            .setTitle("<:verify:1568001868964167781> Verificación de personal")
            .setDescription(
                "Si ya perteneces a la unidad, verifica tu identidad para recibir **placa**, **apodo militar** y **roles de acceso**.\n\n" +
                "**Formato de identificación**\n" +
                "`[2004] Maximo Gutierrez ☆S☆`\n" +
                "• Placa aleatoria de 4 dígitos\n" +
                "• El nombre que indiques en el formulario\n" +
                "• Distintivo de rango según tus roles de Discord (`☆C☆`, `☆R☆`, …)\n\n" +
                "El Alto Mando revisará tu solicitud antes de activar el acceso."
            )
            .setFooter({ text: "Sistema de verificación • Ejército Nacional" });

        coreConfig.applyInstitutionThumbnail(embed);

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("VERIFY_OPEN")
                .setLabel("Verificarme")
                .setEmoji("<a:check:1563959567191244892>")
                .setStyle(ButtonStyle.Success)
        );

        const meta = await bot.db.get("SELECT value FROM hours_meta WHERE key = 'verify_panel_messageId'").catch(() => null);
        let existing = null;
        if (meta?.value) existing = await channel.messages.fetch(meta.value).catch(() => null);

        if (existing) {
            await existing.edit({ embeds: [embed], components: [row] });
            return existing;
        }

        const sent = await channel.send({ embeds: [embed], components: [row] });
        await bot.db.run(
            "INSERT INTO hours_meta (key, value) VALUES ('verify_panel_messageId', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [sent.id]
        );
        return sent;
    },

    async openModal(interaction, bot = null) {
        if (bot?.modules?.personnel?.service) {
            const veto = await bot.modules.personnel.service.getActiveVeto(bot, interaction.user.id);
            if (veto) {
                return interaction.reply({
                    content: formatVetoBlockMessage(veto),
                    ephemeral: true
                });
            }
        }

        const modal = new ModalBuilder()
            .setCustomId("VERIFY_MODAL")
            .setTitle("Solicitud de verificación");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("display_name")
                    .setLabel("Nombre y apellido (rol / Discord)")
                    .setPlaceholder("Ejemplo: Sebastian Duke")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setMaxLength(24)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("recruiting_officer")
                    .setLabel("Oficial que te contrató")
                    .setPlaceholder("Ejemplo: [1000] Maximo Gutierrez o nombre del oficial")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setMinLength(2)
                    .setMaxLength(100)
            )
        );

        return interaction.showModal(modal);
    },

    async submitRequest(bot, interaction) {
        await interaction.deferReply({ ephemeral: true });

        const displayName = interaction.fields.getTextInputValue("display_name").replace(/\s+/g, " ").trim();
        const recruitingOfficer = interaction.fields.getTextInputValue("recruiting_officer").replace(/\s+/g, " ").trim();
        const db = bot.db;
        const userId = interaction.user.id;

        // Comprobar vetos institucionales antes de permitir solicitud
        const personnelService = bot.modules?.personnel?.service;
        if (personnelService) {
            const veto = await personnelService.getActiveVeto(bot, userId);
            if (veto) {
                return interaction.editReply({
                    content: formatVetoBlockMessage(veto)
                });
            }
        }

        const profile = await db.get("SELECT * FROM soldier_profiles WHERE user_id = ?", [userId]);
        const isDischarged = profile && (profile.institutional_status === "BAJA" || profile.institutional_status === "INACTIVO");
        if (profile?.verified_at && !isDischarged) {
            return interaction.editReply({
                content: "Ya estás verificado. Si necesitas corregir tu placa o nombre, habla con el Alto Mando."
            });
        }

        const pending = await db.get(
            "SELECT id FROM verification_requests WHERE user_id = ? AND status = 'PENDING'",
            [userId]
        );
        if (pending) {
            return interaction.editReply({
                content: "Ya tienes una solicitud en revisión. Espera la decisión del Alto Mando."
            });
        }

        const channel = await fetchTextChannel(bot, config.requestsChannel);
        if (!channel?.isTextBased()) {
            return interaction.editReply({
                content: "No está configurado el canal de solicitudes de verificación (`CHANNEL_VERIFICATION` o `CHANNEL_VERIFY_REQUESTS`)."
            });
        }

        const memberForRank = interaction.member?.roles?.cache
            ? interaction.member
            : (await interaction.guild?.members?.fetch?.(userId).catch(() => null)) || interaction.member;
        const resolved = resolveMemberRank(memberForRank);
        const previewCode = resolved.code;

        const embed = new EmbedBuilder()
            .setColor(config.colors.embed)
            .setTitle("<:helper:1567962392921505963> Solicitud de verificación")
            .setDescription(
                `**Usuario:** <@${userId}> (\`${userId}\`)\n` +
                `**Nombre solicitado:** \`${displayName}\`\n` +
                `**Oficial que lo contrató:** \`${recruitingOfficer}\`\n` +
                `**Rango detectado (roles):** \`${resolved.rank}\` ${previewCode}\n` +
                `**Vista previa:** \`[????] ${displayName} ${previewCode}\`` +
                (isDischarged ? "\n\n⚠️ *Usuario con baja previa; solicita reincorporación.*" : "")
            )
            .setFooter({ text: "Solo el Alto Mando puede aprobar o rechazar" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId("VERIFY_APPROVE").setLabel("Aprobar").setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId("VERIFY_DENY").setLabel("Rechazar").setStyle(ButtonStyle.Danger)
        );

        const sent = await channel.send({ embeds: [embed], components: [row] });

        try {
            await db.run(
                `
                INSERT INTO verification_requests (user_id, display_name, recruiting_officer, channel_id, message_id, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'PENDING', ?)
                `,
                [userId, displayName, recruitingOfficer, sent.channel.id, sent.id, Date.now()]
            );
        } catch (err) {
            await sent.delete().catch(() => null);
            throw err;
        }

        return interaction.editReply({
            content: "Tu solicitud <a:send:1563959848914128937> fue enviada al Alto Mando. Te notificarán al verificarla."
        });
    },

    // ============================================================
    // MODAL PARA RECHAZAR SOLICITUD
    // ============================================================
    async openDenyModal(bot, interaction) {
        const { permissionMiddleware } = require("../../core/permissions");
        const auth = await permissionMiddleware.guardInteraction(interaction, "verificacion");
        if (!auth.ok) return;

        const request = await bot.db.get(
            "SELECT * FROM verification_requests WHERE message_id = ? AND status = 'PENDING'",
            [interaction.message.id]
        );

        if (!request) {
            return interaction.reply({
                content: "Esta solicitud ya no se encuentra pendiente.",
                ephemeral: true
            });
        }

        const modal = new ModalBuilder()
            .setCustomId(`VERIFY_DENY_MODAL_${interaction.message.id}`)
            .setTitle("Rechazar Solicitud de Verificación");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("deny_reason")
                    .setLabel("Motivo del rechazo (Opcional)")
                    .setPlaceholder("Ej: Nombre fuera de formato, roles no asignados, etc.")
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(false)
                    .setMaxLength(500)
            )
        );

        return interaction.showModal(modal);
    },

    // ============================================================
    // SUBMIT DEL RECHAZO
    // ============================================================
    async submitDeny(bot, interaction) {
        const { permissionMiddleware } = require("../../core/permissions");
        const auth = await permissionMiddleware.guardInteraction(interaction, "verificacion");
        if (!auth.ok) return;

        await interaction.deferReply({ ephemeral: true });

        const messageId = interaction.customId.replace("VERIFY_DENY_MODAL_", "");
        const reason = interaction.fields.getTextInputValue("deny_reason")?.trim() || "No cumple con los requisitos o formato solicitado.";
        const db = bot.db;

        const request = await db.get(
            "SELECT * FROM verification_requests WHERE message_id = ? AND status = 'PENDING'",
            [messageId]
        );

        if (!request) {
            return interaction.editReply({
                content: "Esta solicitud ya no se encuentra pendiente."
            });
        }

        const now = Date.now();

        await db.run(
            "UPDATE verification_requests SET status = 'DENIED', reviewed_by = ?, reviewed_at = ?, rejection_reason = ? WHERE id = ?",
            [interaction.user.id, now, reason, request.id]
        );

        const reqChannel = await fetchTextChannel(bot, request.channel_id);
        const originalMessage = reqChannel ? await reqChannel.messages.fetch(request.message_id).catch(() => null) : null;

        const deniedEmbed = EmbedBuilder.from(originalMessage?.embeds?.[0] || new EmbedBuilder())
            .setColor(config.colors.danger)
            .setTitle("<:forbidden:1568246186702274733> Solicitud de verificación rechazada")
            .addFields(
                { name: "Rechazado por", value: `<@${interaction.user.id}>`, inline: true },
                { name: "Motivo", value: reason, inline: false }
            );

        if (originalMessage) {
            await originalMessage.edit({
                content: `<:forbidden:1568246186702274733> Solicitud rechazada por <@${interaction.user.id}>.`,
                embeds: [deniedEmbed],
                components: []
            }).catch(() => null);
        }

        const rejectionsChannelId = config.rejectionsChannel || config.requestsChannel;
        const targetRejectionsChannel = await fetchTextChannel(bot, rejectionsChannelId);

        let notifiedChannel = false;
        if (targetRejectionsChannel?.isTextBased()) {
            const auditEmbed = new EmbedBuilder()
                .setColor(config.colors.danger)
                .setTitle("<:prohibition:1565457686806397093> VERIFICACIÓN MILITAR RECHAZADA")
                .setDescription(`Se ha denegado la solicitud de ingreso/verificación de un usuario.`)
                .addFields(
                    { name: "<:member:1565472624921018491> Usuario denegado", value: `<@${request.user_id}> (\`${request.user_id}\`)`, inline: true },
                    { name: "<a:write:1563959662003622014> Nombre solicitado", value: `\`${request.display_name}\``, inline: true },
                    { name: "🎖️ Oficial que lo contrató", value: `\`${request.recruiting_officer || "No especificado"}\``, inline: true },
                    { name: "<:rank:1565472624921018491> Oficial calificador", value: `<@${interaction.user.id}>`, inline: true },
                    { name: "<a:alert:1565453809038262432> Motivo oficial de rechazo", value: reason, inline: false }
                )
                .setFooter({ text: "Comando de Personal • Ejército Nacional" })
                .setTimestamp(now);

            coreConfig.applyInstitutionThumbnail(auditEmbed);

            if (config.rejectionsChannel || rejectionsChannelId !== request.channel_id) {
                const sentAudit = await targetRejectionsChannel.send({
                    content: `<a:alert:1565453809038262432> Atención <@${request.user_id}>: Tu solicitud de verificación ha sido rechazada.`,
                    embeds: [auditEmbed]
                }).catch(() => null);
                notifiedChannel = Boolean(sentAudit);
            }
        }

        const deniedUser = await bot.client.users.fetch(request.user_id).catch(() => null);
        await deniedUser?.send(
            `<:forbidden:1568246186702274733> **Tu solicitud de verificación en ${interaction.guild.name} fue rechazada.**\n\n` +
            `• **Motivo:** ${reason}\n` +
            `• **Revisado por:** <@${interaction.user.id}>\n\n` +
            `Por favor, corrige los datos necesarios y contacta al Alto Mando o vuelve a solicitarla cuando cumplas los requisitos.`
        ).catch(() => null);

        return interaction.editReply({
            content: notifiedChannel
                ? `<a:check:1563959567191244892> Solicitud de <@${request.user_id}> rechazada y notificada en <#${rejectionsChannelId}>.`
                : `<a:check:1563959567191244892> Solicitud de <@${request.user_id}> rechazada (notificada por MD si el usuario lo permite).`
        });
    },

    // ============================================================
    // APROBAR SOLICITUD
    // ============================================================
    async handleDecision(bot, interaction) {
        const { permissionMiddleware } = require("../../core/permissions");
        const auth = await permissionMiddleware.guardInteraction(interaction, "verificacion");
        if (!auth.ok) return;

        // Diferir inmediatamente para evitar timeout de 3 segundos mientras se asignan roles/apodo/hilo
        await interaction.deferUpdate();

        const db = bot.db;
        const request = await db.get(
            "SELECT * FROM verification_requests WHERE message_id = ? AND status = 'PENDING'",
            [interaction.message.id]
        );

        if (!request) {
            return interaction.followUp({
                content: "Esta solicitud ya no está pendiente.",
                ephemeral: true
            });
        }

        // Comprobar veto institucional antes de otorgar rol alguno
        const personnelService = bot.modules?.personnel?.service;
        if (personnelService) {
            const veto = await personnelService.getActiveVeto(bot, request.user_id);
            if (veto) {
                return interaction.followUp({
                    content: `⛔ No se puede aprobar la verificación porque <@${request.user_id}> posee un **${veto.veto_type}** activo (${veto.reason}).`,
                    ephemeral: true
                });
            }
        }

        const guild = interaction.guild;
        const member = await guild.members.fetch(request.user_id).catch(() => null);
        if (!member) {
            return interaction.followUp({
                content: "No se encontró al miembro en el servidor.",
                ephemeral: true
            });
        }

        const me = guild.members.me;
        if (!me?.permissions.has(PermissionFlagsBits.ManageNicknames) || !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
            return interaction.followUp({
                content: "El bot necesita permisos de **Gestionar apodos** y **Gestionar roles**, y su rol debe estar por encima de los roles a asignar.",
                ephemeral: true
            });
        }

        const resolved = resolveMemberRank(member);
        const resolvedDivision = resolveMemberDivision(member, config.defaultDivision);

        let profile = await db.get("SELECT * FROM soldier_profiles WHERE user_id = ?", [request.user_id]);
        const rank = resolved.role ? resolved.rank : config.defaultRank;
        const division = resolvedDivision || config.defaultDivision;
        const code = resolved.role ? resolved.code : rankCodeFor(rank);
        const plate = profile?.plate || await generateUniquePlate(db);
        const now = Date.now();

        await db.transaction(async (tx) => {
            await tx.run(
                `
                INSERT INTO soldier_profiles (
                    user_id, rank, division, joined_at, medals, display_name, plate, rank_code,
                    verified_at, verified_by, recruiting_officer, institutional_status, discharged_at, discharged_by, discharge_reason, discharge_type
                )
                VALUES (?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, 'ACTIVE', NULL, NULL, NULL, NULL)
                ON CONFLICT(user_id) DO UPDATE SET
                    display_name = excluded.display_name,
                    plate = COALESCE(soldier_profiles.plate, excluded.plate),
                    rank = excluded.rank,
                    division = excluded.division,
                    rank_code = excluded.rank_code,
                    verified_at = excluded.verified_at,
                    verified_by = excluded.verified_by,
                    recruiting_officer = COALESCE(excluded.recruiting_officer, soldier_profiles.recruiting_officer),
                    institutional_status = 'ACTIVE',
                    discharged_at = NULL,
                    discharged_by = NULL,
                    discharge_reason = NULL,
                    discharge_type = NULL
                `,
                [request.user_id, rank, division, now, request.display_name, plate, code, now, interaction.user.id, request.recruiting_officer || null]
            );

            // Limpiar bloqueos previos de baja/veto si ya fueron superados (sin restaurar roles antiguos)
            await tx.run(
                "DELETE FROM hours_blocked WHERE user_id = ? AND (reason LIKE 'BAJA %' OR reason LIKE 'VETO %' OR reason LIKE '%CORTE MARCIAL%')",
                [request.user_id]
            );

            await tx.run(
                "UPDATE verification_requests SET status = 'APPROVED', reviewed_by = ?, reviewed_at = ? WHERE id = ?",
                [interaction.user.id, now, request.id]
            );
        });

        const saved = await db.get("SELECT * FROM soldier_profiles WHERE user_id = ?", [request.user_id]);
        const nick = await applyNicknameAndRoles(guild, member, saved?.plate || plate, request.display_name, saved?.rank_code || code);

        // Crear automáticamente hilo/discusión personal en el canal configurado
        let supplyThreadInfo = null;
        try {
            const suppliesService = bot.modules?.supplies?.service || require("../supplies/service");
            if (suppliesService) {
                supplyThreadInfo = await suppliesService.getOrCreateUserSupplyThread(bot, guild, request.user_id);
            }
        } catch (err) {
            console.warn("[verify] Error creando hilo personal de abastecimientos:", err.message);
            supplyThreadInfo = { thread: null, error: err.message };
        }

        const resultEmbed = EmbedBuilder.from(interaction.message.embeds[0] || new EmbedBuilder())
            .setColor(config.colors.success)
            .setTitle("<a:check:1563959567191244892> Verificación aprobada")
            .addFields({ name: "Identificación asignada", value: `\`${nick}\``, inline: false });

        if (supplyThreadInfo?.thread) {
            resultEmbed.addFields({
                name: "🔒 Hilo privado / discusión personal",
                value: `<#${supplyThreadInfo.thread.id}>`,
                inline: false
            });
        } else if (supplyThreadInfo?.error) {
            resultEmbed.addFields({
                name: "⚠️ Aviso sobre hilo personal",
                value: `No se pudo crear automáticamente: \`${supplyThreadInfo.error}\`. Usa \`/verificacion canal-hilos\` para configurar el canal/foro.`,
                inline: false
            });
        }

        await interaction.editReply({
            content: `Aprobada por <@${interaction.user.id}>.`,
            embeds: [resultEmbed],
            components: []
        });

        await interaction.followUp({
            content:
                `<a:check:1563959567191244892> **Verificación aprobada exitosamente.**\n` +
                `• **Soldado:** <@${request.user_id}> (\`${nick}\`)\n` +
                (request.recruiting_officer ? `• **Contratado por:** \`${request.recruiting_officer}\`\n` : "") +
                (supplyThreadInfo?.thread
                    ? `• **Hilo / discusión creada:** <#${supplyThreadInfo.thread.id}>`
                    : `• ⚠️ **Hilo no creado:** ${supplyThreadInfo?.error || "Canal de hilos no configurado (usa `/verificacion canal-hilos`)."}`),
            ephemeral: true
        }).catch(() => null);

        await member.send(
            `<a:check:1563959567191244892> **Verificación completada.**\n` +
            `Tu identificación es: **${nick}**\n` +
            `Ya tienes acceso a los canales de la unidad.` +
            (supplyThreadInfo?.thread ? `\n🔒 Tu hilo personal y privado ha sido creado: <#${supplyThreadInfo.thread.id}> (exclusivo para ti y el Alto Mando).` : "")
        ).catch(() => null);
    },

    /**
     * Borra todas las solicitudes y registros de verificación para reiniciar el sistema limpiamente.
     */
    async clearAllVerifications(bot, guild, { removeVerifiedRoles = false } = {}) {
        const db = bot.db;
        const reqRow = await db.get("SELECT COUNT(*) AS cnt FROM verification_requests").catch(() => ({ cnt: 0 }));
        const profRow = await db.get("SELECT COUNT(*) AS cnt FROM soldier_profiles WHERE verified_at IS NOT NULL").catch(() => ({ cnt: 0 }));
        const threadRow = await db.get("SELECT COUNT(*) AS cnt FROM supply_threads").catch(() => ({ cnt: 0 }));

        const threadRows = await db.all("SELECT thread_id FROM supply_threads").catch(() => []);
        if (guild && threadRows.length > 0) {
            for (const row of threadRows) {
                const ch = guild.channels.cache.get(row.thread_id)
                    || await guild.channels.fetch(row.thread_id).catch(() => null);
                if (ch && typeof ch.setArchived === "function") {
                    await ch.setArchived(true, "Reinicio masivo de verificaciones").catch(() => null);
                }
            }
        }

        const verifiedUsers = removeVerifiedRoles
            ? await db.all("SELECT user_id FROM soldier_profiles WHERE verified_at IS NOT NULL").catch(() => [])
            : [];

        await db.transaction(async (tx) => {
            await tx.run("DELETE FROM verification_requests");
            await tx.run("DELETE FROM supply_threads");
            await tx.run(
                `UPDATE soldier_profiles
                 SET verified_at = NULL,
                     verified_by = NULL,
                     plate = NULL,
                     display_name = NULL,
                     recruiting_officer = NULL`
            );
        });

        let rolesRemovedCount = 0;
        if (removeVerifiedRoles && guild && config.verifiedRoleIds.length > 0 && verifiedUsers.length > 0) {
            for (const u of verifiedUsers) {
                const m = guild.members.cache.get(u.user_id) || await guild.members.fetch(u.user_id).catch(() => null);
                if (!m) continue;
                let removed = false;
                for (const roleId of config.verifiedRoleIds) {
                    if (m.roles.cache.has(roleId)) {
                        await m.roles.remove(roleId, "Reinicio masivo de verificaciones").catch(() => null);
                        removed = true;
                    }
                }
                if (removed) rolesRemovedCount++;
            }
        }

        return {
            deletedRequests: Number(reqRow?.cnt || 0),
            resetProfiles: Number(profRow?.cnt || 0),
            deletedThreads: Number(threadRow?.cnt || 0),
            rolesRemovedCount
        };
    },

    async syncNickname(guild, userId, profile) {
        if (!profile?.plate || !profile?.display_name) return;
        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) return;
        const resolved = resolveMemberRank(member);
        const code = resolved.code || profile.rank_code || rankCodeFor(profile.rank);
        const nick = buildNickname(profile.plate, profile.display_name, code);
        await member.setNickname(nick, "Actualización de rango / identidad").catch(() => null);
        return nick;
    }
};
