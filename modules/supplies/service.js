// modules/supplies/service.js
"use strict";

const { ChannelType, ChannelFlags, PermissionFlagsBits, EmbedBuilder } = require("discord.js");
const coreConfig = require("../../core/config");

async function resolveParentChannel(bot, guild) {
    if (!guild) return null;

    // 1. Priorizar canal configurado dinámicamente desde Discord (/verificacion canal-hilos)
    if (bot?.db) {
        try {
            const row = await bot.db.get("SELECT value FROM hours_meta WHERE key = 'verify_threads_channelId'");
            if (row?.value) {
                const ch = guild.channels.cache.get(row.value)
                    || await guild.channels.fetch(row.value).catch(() => null);
                if (ch) return ch;
            }
        } catch (_) {}
    }

    // 2. Fallback a variables de entorno (.env)
    const channelId = coreConfig.channels.suppliesThreads || coreConfig.channels.supplies;
    if (!channelId) return null;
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
    async setThreadsChannel(bot, channelId) {
        if (!bot?.db || !channelId) return false;
        await bot.db.run(
            "INSERT INTO hours_meta (key, value) VALUES ('verify_threads_channelId', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [channelId]
        );
        return true;
    },

    async getThreadsChannelId(bot) {
        if (bot?.db) {
            const row = await bot.db.get("SELECT value FROM hours_meta WHERE key = 'verify_threads_channelId'").catch(() => null);
            if (row?.value) return row.value;
        }
        return coreConfig.channels.suppliesThreads || coreConfig.channels.supplies || null;
    },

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
            "SELECT display_name, plate, recruiting_officer FROM soldier_profiles WHERE user_id = ?",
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
        let welcomeAlreadySent = false;

        const welcomeEmbed = new EmbedBuilder()
            .setColor(coreConfig.colors.embed)
            .setTitle("🔒 HILO PERSONAL Y PRIVADO")
            .setDescription(
                `Este espacio pertenece exclusivamente a <@${userId}>.\n\n` +
                (profile?.recruiting_officer ? `• **Contratado por:** \`${profile.recruiting_officer}\`\n` : "") +
                `• **Privacidad:** Espacio de seguimiento personal junto al Alto Mando.\n` +
                `• **Uso:** Todos tus registros de \`/abastecer\` se publicarán automáticamente aquí para control y auditoría.`
            )
            .setFooter({ text: "Logística Militar • Ejército Nacional" })
            .setTimestamp();
        coreConfig.applyInstitutionThumbnail(welcomeEmbed);

        const isForumOrMedia = parentChannel.type === ChannelType.GuildForum || parentChannel.type === ChannelType.GuildMedia;

        // 1A. Si el canal configurado es un Canal de Foro / Discusiones (GuildForum)
        if (isForumOrMedia && parentChannel.threads?.create) {
            try {
                const forumPayload = {
                    name: threadName,
                    autoArchiveDuration: 10080,
                    message: {
                        content: `<@${userId}>`,
                        embeds: [welcomeEmbed]
                    },
                    reason: `Discusión personal de verificación para ${userId}`
                };

                // Si el foro exige etiqueta obligatoria, aplicar la primera disponible
                if (parentChannel.flags?.has?.(ChannelFlags.RequireTag) && parentChannel.availableTags?.length > 0) {
                    forumPayload.appliedTags = [parentChannel.availableTags[0].id];
                }

                target = await parentChannel.threads.create(forumPayload);
                if (target) {
                    mode = "forum";
                    welcomeAlreadySent = true;
                    await target.members?.add?.(userId).catch(() => null);
                }
            } catch (err) {
                console.warn(`[supplies] No se pudo crear discusión en Foro (${err.message}). Evaluando alternativa...`);
                target = null;
            }
        }

        // 1B. Si el canal padre es de Texto / Anuncios -> Crear Hilo Privado
        if (!target && !isForumOrMedia && parentChannel.threads?.create) {
            // Solo editar permisos si @everyone actualmente tiene ManageThreads permitido (evita esperas innecesarias)
            try {
                const everyoneOv = parentChannel.permissionOverwrites?.cache?.get(guild.roles.everyone.id);
                if (everyoneOv?.allow?.has(PermissionFlagsBits.ManageThreads)) {
                    await parentChannel.permissionOverwrites.edit(guild.roles.everyone, {
                        ManageThreads: false
                    }).catch(() => null);
                }
            } catch (_) {}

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
                    await target.members.add(userId).catch(() => null);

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

        // 2. Alternativa compatible si el canal padre no soporta hilos privados (canal con aislamiento estricto)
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

        if (!welcomeAlreadySent) {
            await target.send({ content: `<@${userId}>`, embeds: [welcomeEmbed] }).catch(() => null);
        }

        return { thread: target, created: true, mode };
    }
};
