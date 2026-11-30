// modules/supplies/service.js
"use strict";

const { ChannelType, PermissionFlagsBits, EmbedBuilder } = require("discord.js");
const coreConfig = require("../../core/config");

async function resolveParentChannel(bot, guild) {
    const channelId = coreConfig.channels.suppliesThreads || coreConfig.channels.supplies;
    if (!channelId || !guild) return null;
    return guild.channels.cache.get(channelId)
        || await guild.channels.fetch(channelId).catch(() => null);
}

async function resolveThreadOrChannel(guild, parentChannel, threadId) {
    if (!threadId || !guild) return null;
    const direct = guild.channels.cache.get(threadId)
        || await guild.channels.fetch(threadId).catch(() => null);
    if (direct) return direct;

    if (parentChannel?.threads?.fetch) {
        return parentChannel.threads.fetch(threadId).catch(() => null);
    }
    return null;
}

module.exports = {
    async getUserSupplyThreadRecord(bot, userId) {
        return bot.db.get("SELECT * FROM supply_threads WHERE user_id = ?", [userId]);
    },

    /**
     * Obtiene o crea el hilo privado (o canal privado alternativo) de abastecimientos de un soldado.
     * Detecta si fue eliminado y lo recrea sin duplicar registros.
     */
    async getOrCreateUserSupplyThread(bot, guild, userId, options = {}) {
        if (!guild || !userId) return { thread: null, created: false, mode: null, error: "Guild o usuario inválido" };

        const parentChannel = await resolveParentChannel(bot, guild);
        if (!parentChannel) {
            return {
                thread: null,
                created: false,
                mode: null,
                error: "No está configurado CHANNEL_SUPPLIES_THREADS ni CHANNEL_SUPPLIES."
            };
        }

        const existingRecord = await this.getUserSupplyThreadRecord(bot, userId);
        if (existingRecord?.thread_id) {
            const existingTarget = await resolveThreadOrChannel(guild, parentChannel, existingRecord.thread_id);
            if (existingTarget) {
                if (existingTarget.isThread?.()) {
                    if (existingTarget.archived) {
                        await existingTarget.setArchived(false, "Reactivación de hilo de abastecimiento").catch(() => null);
                    }
                    if (existingTarget.invitable) {
                        await existingTarget.setInvitable(false).catch(() => null);
                    }
                    await existingTarget.members.add(userId).catch(() => null);
                }
                return { thread: existingTarget, created: false, mode: existingRecord.mode || "thread" };
            }
        }

        const profile = await bot.db.get(
            "SELECT display_name, plate FROM soldier_profiles WHERE user_id = ?",
            [userId]
        );
        const member = guild.members.cache.get(userId)
            || await guild.members.fetch(userId).catch(() => null);
        const labelName = profile?.display_name || member?.displayName || member?.user?.username || userId;
        const threadName = (profile?.plate
            ? `abastecimiento-${profile.plate}-${labelName}`
            : `abastecimiento-${labelName}`)
            .toLowerCase()
            .replace(/[^a-z0-9\-_]/gi, "-")
            .replace(/-+/g, "-")
            .slice(0, 90);

        let target = null;
        let mode = "thread";

        // Asegurar que @everyone no tenga ManageThreads en el canal padre
        // para que nadie pueda ver los hilos privados de otros soldados
        if (parentChannel.permissionOverwrites?.edit) {
            try {
                await parentChannel.permissionOverwrites.edit(guild.roles.everyone, {
                    ManageThreads: false
                }).catch(() => null);

                if (bot.client?.user?.id) {
                    await parentChannel.permissionOverwrites.edit(bot.client.user.id, {
                        ViewChannel: true,
                        SendMessages: true,
                        ManageThreads: true,
                        CreatePrivateThreads: true,
                        SendMessagesInThreads: true,
                        ReadMessageHistory: true
                    }).catch(() => null);
                }
            } catch (_) {}
        }

        // 1. Intentar crear Hilo Privado en el canal padre
        if (parentChannel.threads?.create) {
            try {
                target = await parentChannel.threads.create({
                    name: threadName,
                    type: ChannelType.PrivateThread,
                    invitable: false,
                    autoArchiveDuration: 10080, // 7 días
                    reason: `Hilo estrictamente privado para ${userId}`
                });

                if (target) {
                    mode = "thread";
                    // Añadir exclusivamente al soldado verificado
                    await target.members.add(userId).catch(() => null);

                    // Añadir miembros del Alto Mando para supervisión institucional
                    for (const gId of coreConfig.generals) {
                        if (guild.members.cache.has(gId)) {
                            await target.members.add(gId).catch(() => null);
                        }
                    }
                }
            } catch (err) {
                console.warn(`[supplies] No se pudo crear PrivateThread (${err.message}). Evaluando alternativa privada...`);
                target = null;
            }
        }

        // 2. Alternativa compatible si el servidor/canal no soporta hilos privados (canal con aislamiento estricto)
        if (!target && guild.channels?.create) {
            try {
                const overwrites = [
                    {
                        id: guild.roles.everyone.id,
                        deny: [PermissionFlagsBits.ViewChannel]
                    },
                    {
                        id: userId,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.ReadMessageHistory,
                            PermissionFlagsBits.AttachFiles
                        ]
                    },
                    {
                        id: bot.client.user.id,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.ManageChannels,
                            PermissionFlagsBits.ReadMessageHistory
                        ]
                    }
                ];

                // Denegar explícitamente a todos los roles no administrativos para evitar herencias de categoría
                if (guild.roles?.cache) {
                    for (const role of guild.roles.cache.values()) {
                        if (role.id === guild.roles.everyone.id) continue;
                        if (coreConfig.generals.includes(role.id)) continue;
                        if (role.permissions.has(PermissionFlagsBits.Administrator)) continue;
                        overwrites.push({
                            id: role.id,
                            deny: [PermissionFlagsBits.ViewChannel]
                        });
                    }
                }

                for (const gId of coreConfig.generals) {
                    if (guild.roles.cache.has(gId) || guild.members.cache.has(gId)) {
                        overwrites.push({
                            id: gId,
                            allow: [
                                PermissionFlagsBits.ViewChannel,
                                PermissionFlagsBits.SendMessages,
                                PermissionFlagsBits.ReadMessageHistory
                            ]
                        });
                    }
                }

                target = await guild.channels.create({
                    name: threadName,
                    type: ChannelType.GuildText,
                    parent: parentChannel.parentId || null,
                    permissionOverwrites: overwrites,
                    reason: `Canal privado alternativo exclusivo para ${userId}`
                });
                mode = "channel";
            } catch (err) {
                console.error(`[supplies] Error creando canal privado alternativo:`, err.message);
                return { thread: null, created: false, mode: null, error: err.message };
            }
        }

        if (!target) {
            return { thread: null, created: false, mode: null, error: "No fue posible crear el hilo ni el canal privado." };
        }

        const now = Date.now();
        await bot.db.run(
            `
            INSERT INTO supply_threads (user_id, channel_id, thread_id, mode, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                channel_id = excluded.channel_id,
                thread_id = excluded.thread_id,
                mode = excluded.mode,
                status = 'ACTIVE',
                updated_at = excluded.updated_at
            `,
            [userId, parentChannel.id, target.id, mode, now, now]
        );

        const welcomeEmbed = new EmbedBuilder()
            .setColor(coreConfig.colors.embed)
            .setTitle("🔒 HILO PERSONAL Y PRIVADO")
            .setDescription(
                `Este espacio privado pertenece exclusivamente a <@${userId}>.\n\n` +
                `• **Privacidad:** Espacio visible únicamente para ti y el Alto Mando.\n` +
                `• **Uso:** Todos tus registros de \`/abastecer\` se publicarán automáticamente aquí para control y auditoría.`
            )
            .setFooter({ text: "Logística Militar • Ejército Nacional" })
            .setTimestamp(now);
        coreConfig.applyInstitutionThumbnail(welcomeEmbed);

        await target.send({ content: `<@${userId}>`, embeds: [welcomeEmbed] }).catch(() => null);

        return { thread: target, created: true, mode };
    }
};
