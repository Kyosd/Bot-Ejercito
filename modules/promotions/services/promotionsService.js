// modules/promotions/services/promotionsService.js
"use strict";

const config = require("../config");
const { rankCodeFor, resolveMemberRank } = require("../../../core/identity");

module.exports = {
    /**
     * Verifica si la ventana de solicitudes de ascensos está abierta tras la ceremonia.
     */
    async isWindowOpen(db) {
        if (!db) return false;
        try {
            const row = await db.get("SELECT value FROM hours_meta WHERE key = 'promotions_window_open'");
            return row?.value === "1";
        } catch (_) {
            return false;
        }
    },

    /**
     * Abre o cierra la ventana de solicitudes de ascensos.
     */
    async setWindowState(bot, isOpen) {
        if (!bot?.db) return false;
        const val = isOpen ? "1" : "0";
        await bot.db.run(`
            INSERT INTO hours_meta (key, value)
            VALUES ('promotions_window_open', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value;
        `, [val]);

        // Intentar actualizar el mensaje del panel público en vivo si existe
        try {
            const guilds = bot.client?.guilds?.cache ? Array.from(bot.client.guilds.cache.values()) : [];
            for (const guild of guilds) {
                await this.refreshPanelEmbed(bot, guild);
            }
        } catch (e) {
            console.warn("[promotions] Error al refrescar embed de panel tras cambio de ventana:", e.message);
        }

        return true;
    },

    /**
     * Localiza el canal donde el Alto Mando recibe y revisa solicitudes de ascensos.
     */
    async getDispatchChannel(guild, bot = null) {
        if (!guild) return null;

        // 1. Base de datos
        if (bot?.db) {
            try {
                const row = await bot.db.get("SELECT value FROM hours_meta WHERE key = 'promotions_dispatch_channelId'");
                if (row?.value) {
                    const ch = guild?.channels?.cache?.get?.(row.value) || await guild?.channels?.fetch?.(row.value).catch(() => null);
                    if (ch && typeof ch.isTextBased === "function" && ch.isTextBased()) return ch;
                }
            } catch (_) {}
        }

        // 2. Config / Env
        if (config.dispatchChannelId) {
            const ch = guild?.channels?.cache?.get?.(config.dispatchChannelId) ||
                await guild?.channels?.fetch?.(config.dispatchChannelId).catch(() => null);
            if (ch && typeof ch.isTextBased === "function" && ch.isTextBased()) return ch;
        }

        // 3. Búsqueda por nombre (priorizando canales de gestión/despacho)
        const channels = await (guild?.channels?.fetch ? guild.channels.fetch().catch(() => guild?.channels?.cache) : guild?.channels?.cache);
        const list = Array.isArray(channels) ? channels : (channels?.values ? Array.from(channels.values()) : []);
        const textChannels = list.filter(c => c && typeof c.isTextBased === "function" && c.isTextBased() && c.name);
        const found =
            textChannels.find(c => ["gestion-ascensos", "gestion_ascensos", "despacho-ascensos"].includes(c.name.toLowerCase())) ||
            textChannels.find(c => c.name.toLowerCase().includes("ascensos") && !c.name.toLowerCase().includes("solicitud") && !c.name.toLowerCase().includes("panel"));

        return found || null;
    },

    /**
     * Guarda el canal de despacho en base de datos.
     */
    async setDispatchChannel(bot, channelId) {
        if (!bot?.db) return false;
        await bot.db.run(`
            INSERT INTO hours_meta (key, value)
            VALUES ('promotions_dispatch_channelId', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value;
        `, [channelId]);
        return true;
    },

    /**
     * Guarda la referencia del mensaje del panel público de ascensos.
     */
    async savePanelMessage(bot, channelId, messageId) {
        if (!bot?.db) return false;
        await bot.db.run(`
            INSERT INTO hours_meta (key, value)
            VALUES ('promotions_panel_channelId', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value;
        `, [channelId]);

        await bot.db.run(`
            INSERT INTO hours_meta (key, value)
            VALUES ('promotions_panel_messageId', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value;
        `, [messageId]);
        return true;
    },

    /**
     * Obtiene el mensaje del panel público si fue guardado.
     */
    async getPanelMessage(bot, guild) {
        if (!bot?.db || !guild) return null;
        try {
            const chRow = await bot.db.get("SELECT value FROM hours_meta WHERE key = 'promotions_panel_channelId'");
            const msgRow = await bot.db.get("SELECT value FROM hours_meta WHERE key = 'promotions_panel_messageId'");
            if (!chRow?.value || !msgRow?.value) return null;

            const ch = guild?.channels?.cache?.get?.(chRow.value) || await guild?.channels?.fetch?.(chRow.value).catch(() => null);
            if (!ch) return null;

            const msg = await ch.messages?.fetch?.(msgRow.value).catch(() => null);
            return msg || null;
        } catch (_) {
            return null;
        }
    },

    /**
     * Refresca el embed del panel público con el estado actual de la ventana.
     */
    async refreshPanelEmbed(bot, guild) {
        const msg = await this.getPanelMessage(bot, guild);
        if (!msg) return;

        const embedsModule = require("../embeds");
        const isOpen = await this.isWindowOpen(bot.db);
        const { embed, components } = embedsModule.buildPromotionPublicPanel(isOpen);

        await msg.edit({ embeds: [embed], components }).catch(() => null);
    },

    /**
     * Retorna la solicitud activa (PENDIENTE) de un usuario si existe.
     */
    async getActiveRequest(db, userId) {
        if (!db) return null;
        return await db.get(
            "SELECT * FROM promotion_requests WHERE user_id = ? AND status = 'PENDIENTE'",
            [userId]
        );
    },

    /**
     * Retorna una solicitud por su ID numérico.
     */
    async getRequestById(db, requestId) {
        if (!db) return null;
        return await db.get("SELECT * FROM promotion_requests WHERE id = ?", [requestId]);
    },

    /**
     * Crea y despacha una nueva solicitud de ascenso al canal del Alto Mando.
     */
    async createPromotionRequest(bot, { userId, userTag, currentRank, claimedRank, authorizedBy, ceremonyDate, evidence }, guild) {
        const isOpen = await this.isWindowOpen(bot.db);
        if (!isOpen) {
            throw new Error("La ventana de ascensos se encuentra actualmente CERRADA por el Alto Mando.");
        }

        const active = await this.getActiveRequest(bot.db, userId);
        if (active) {
            throw new Error("Ya dispones de una solicitud de ascenso PENDIENTE de revisión por el Alto Mando.");
        }

        const dispatchChannel = await this.getDispatchChannel(guild, bot);
        if (!dispatchChannel) {
            throw new Error("No hay ningún canal configurado para recibir solicitudes de ascensos. Un mando debe configurar el canal con `/ascensos canal`.");
        }

        const now = Date.now();
        const res = await bot.db.run(`
            INSERT INTO promotion_requests (
                user_id, user_tag, current_rank, claimed_rank,
                authorized_by, ceremony_date, evidence, status,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDIENTE', ?, ?)
        `, [userId, userTag, currentRank || "No registrado", claimedRank, authorizedBy, ceremonyDate, evidence || null, now, now]);

        const requestId = res.lastID || (await bot.db.get("SELECT id FROM promotion_requests WHERE user_id = ? ORDER BY id DESC LIMIT 1", [userId]))?.id;
        const request = await this.getRequestById(bot.db, requestId);

        // Publicar en canal de despacho para Alto Mando
        try {
            const embedsModule = require("../embeds");
            const member = await guild?.members?.fetch?.(userId).catch(() => null);
            const resolvedCurrentRank = member ? resolveMemberRank(member) : null;

            const { embed, components } = embedsModule.buildDispatchEmbed(request, resolvedCurrentRank);
            const msg = await dispatchChannel.send({ embeds: [embed], components });

            await bot.db.run(`
                UPDATE promotion_requests
                SET dispatch_channel_id = ?, dispatch_message_id = ?
                WHERE id = ?
            `, [dispatchChannel.id, msg.id, requestId]);

            request.dispatch_channel_id = dispatchChannel.id;
            request.dispatch_message_id = msg.id;
        } catch (err) {
            await bot.db.run("DELETE FROM promotion_requests WHERE id = ?", [requestId]).catch(() => null);
            throw err;
        }

        return request;
    },

    /**
     * Aprueba la solicitud de ascenso, aplica los roles y actualiza los registros militares.
     */
    async approvePromotion(bot, requestId, { newRoleId, removeRoleId }, reviewerMember) {
        const request = await this.getRequestById(bot.db, requestId);
        if (!request) throw new Error("Solicitud de ascenso no encontrada.");
        if (request.status !== "PENDIENTE") {
            throw new Error(`Esta solicitud ya fue procesada anteriormente con estado: ${request.status}`);
        }

        const guild = reviewerMember.guild;
        const targetMember = await guild.members.fetch(request.user_id).catch(() => null);
        if (!targetMember) {
            throw new Error(`No se encontró al efectivo <@${request.user_id}> dentro del servidor. No se puede aprobar sin miembro activo.`);
        }

        let newRoleName = request.claimed_rank;
        let removedRoleName = null;

        // 1. Manejo estricto de roles en Discord
        if (newRoleId) {
            const roleToAdd = guild.roles.cache.get(newRoleId)
                || await guild.roles.fetch(newRoleId).catch(() => null);
            if (!roleToAdd) {
                throw new Error("El rol de ascenso seleccionado ya no existe en el servidor.");
            }
            newRoleName = roleToAdd.name;
            try {
                await targetMember.roles.add(newRoleId, `Ascenso aprobado por ${reviewerMember.user.tag}`);
            } catch (err) {
                throw new Error(`No se pudo asignar el rol "${roleToAdd.name}" (verifica que el rol del bot esté por encima en jerarquía): ${err.message}`);
            }
        }

        if (removeRoleId) {
            const roleToRemove = guild.roles.cache.get(removeRoleId)
                || await guild.roles.fetch(removeRoleId).catch(() => null);
            if (roleToRemove) {
                removedRoleName = roleToRemove.name;
                await targetMember.roles.remove(removeRoleId, `Ascenso aprobado por ${reviewerMember.user.tag}`).catch(err => {
                    console.warn("[promotions] No se pudo retirar rol anterior:", err.message);
                });
            }
        }

        // 2. Actualizar soldier_profiles
        try {
            const newRankCode = rankCodeFor(newRoleName);
            await bot.db.run(`
                INSERT INTO soldier_profiles (user_id, rank, rank_code)
                VALUES (?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    rank = excluded.rank,
                    rank_code = excluded.rank_code;
            `, [request.user_id, newRoleName, newRankCode]);
        } catch (e) {
            console.warn("[promotions] Error actualizando soldier_profiles:", e.message);
        }

        // 3. Registrar auditoría institucional
        try {
            await bot.db.run(`
                INSERT INTO personnel_audit_logs (
                    action, actor_id, actor_tag, target_user_id,
                    detail, metadata, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
            `, [
                "PROMOTION_APPROVED",
                reviewerMember.id,
                reviewerMember.user.tag,
                request.user_id,
                `Ascenso aprobado a ${newRoleName}. Rango anterior removido: ${removedRoleName || "Ninguno"}`,
                JSON.stringify({ requestId, newRoleId, removeRoleId }),
                Date.now()
            ]);
        } catch (_) {}

        // 4. Actualizar estado de la solicitud en base de datos
        const now = Date.now();
        await bot.db.run(`
            UPDATE promotion_requests
            SET status = 'APROBADO',
                reviewed_by = ?,
                reviewed_by_tag = ?,
                reviewed_at = ?,
                new_role_id = ?,
                removed_role_id = ?,
                updated_at = ?
            WHERE id = ?
        `, [reviewerMember.id, reviewerMember.user.tag, now, newRoleId || null, removeRoleId || null, now, requestId]);

        const updatedRequest = await this.getRequestById(bot.db, requestId);

        // 5. Actualizar embed del despacho en el canal de Alto Mando
        if (updatedRequest.dispatch_channel_id && updatedRequest.dispatch_message_id) {
            try {
                const ch = guild.channels.cache.get(updatedRequest.dispatch_channel_id) ||
                    await guild.channels.fetch(updatedRequest.dispatch_channel_id).catch(() => null);
                if (ch) {
                    const msg = await ch.messages.fetch(updatedRequest.dispatch_message_id).catch(() => null);
                    if (msg) {
                        const embedsModule = require("../embeds");
                        const resolvedRank = resolveMemberRank(targetMember);
                        const { embed, components } = embedsModule.buildDispatchEmbed(updatedRequest, resolvedRank, {
                            action: "APROBADO",
                            reviewer: reviewerMember,
                            newRoleName,
                            removedRoleName
                        });
                        await msg.edit({ embeds: [embed], components });
                    }
                }
            } catch (err) {
                console.warn("[promotions] Error actualizando mensaje de despacho:", err.message);
            }
        }

        // 6. Notificar al soldado por DM si es posible
        if (targetMember) {
            try {
                const embedsModule = require("../embeds");
                const dmEmbed = embedsModule.buildPromotionNotificationToSoldier(updatedRequest, "APROBADO", {
                    newRoleName,
                    reviewerTag: reviewerMember.user.tag
                });
                await targetMember.send({ embeds: [dmEmbed] }).catch(() => null);
            } catch (_) {}
        }

        return {
            request: updatedRequest,
            newRoleName,
            removedRoleName
        };
    },

    /**
     * Rechaza la solicitud de ascenso registrando el motivo oficial.
     */
    async rejectPromotion(bot, requestId, reason, reviewerMember) {
        const request = await this.getRequestById(bot.db, requestId);
        if (!request) throw new Error("Solicitud de ascenso no encontrada.");
        if (request.status !== "PENDIENTE") {
            throw new Error(`Esta solicitud ya fue procesada anteriormente con estado: ${request.status}`);
        }

        const now = Date.now();
        await bot.db.run(`
            UPDATE promotion_requests
            SET status = 'RECHAZADO',
                rejection_reason = ?,
                reviewed_by = ?,
                reviewed_by_tag = ?,
                reviewed_at = ?,
                updated_at = ?
            WHERE id = ?
        `, [reason, reviewerMember.id, reviewerMember.user.tag, now, now, requestId]);

        const updatedRequest = await this.getRequestById(bot.db, requestId);
        const guild = reviewerMember.guild;

        // Registrar auditoría
        try {
            await bot.db.run(`
                INSERT INTO personnel_audit_logs (
                    action, actor_id, actor_tag, target_user_id,
                    detail, metadata, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
            `, [
                "PROMOTION_REJECTED",
                reviewerMember.id,
                reviewerMember.user.tag,
                request.user_id,
                `Ascenso reclamado (${request.claimed_rank}) rechazado. Motivo: ${reason}`,
                JSON.stringify({ requestId, reason }),
                now
            ]);
        } catch (_) {}

        // Notificar al soldado
        const targetMember = await guild.members.fetch(request.user_id).catch(() => null);
        const resolvedRank = targetMember ? resolveMemberRank(targetMember) : null;

        // Actualizar despacho en Alto Mando
        if (updatedRequest.dispatch_channel_id && updatedRequest.dispatch_message_id) {
            try {
                const ch = guild.channels.cache.get(updatedRequest.dispatch_channel_id) ||
                    await guild.channels.fetch(updatedRequest.dispatch_channel_id).catch(() => null);
                if (ch) {
                    const msg = await ch.messages.fetch(updatedRequest.dispatch_message_id).catch(() => null);
                    if (msg) {
                        const embedsModule = require("../embeds");
                        const { embed, components } = embedsModule.buildDispatchEmbed(updatedRequest, resolvedRank, {
                            action: "RECHAZADO",
                            reviewer: reviewerMember,
                            reason
                        });
                        await msg.edit({ embeds: [embed], components });
                    }
                }
            } catch (err) {
                console.warn("[promotions] Error actualizando mensaje de despacho:", err.message);
            }
        }
        if (targetMember) {
            try {
                const embedsModule = require("../embeds");
                const dmEmbed = embedsModule.buildPromotionNotificationToSoldier(updatedRequest, "RECHAZADO", {
                    reason,
                    reviewerTag: reviewerMember.user.tag
                });
                await targetMember.send({ embeds: [dmEmbed] }).catch(() => null);
            } catch (_) {}
        }

        return updatedRequest;
    }
};
