// modules/sanctions/service.js
"use strict";

const { EmbedBuilder } = require("discord.js");
const coreConfig = require("../../core/config");

module.exports = {
    async getWarnings(bot, soldierId) {
        const row = await bot.db.get(
            "SELECT warnings FROM soldier_warnings WHERE soldier_id = ?",
            [soldierId]
        );
        return row ? Number(row.warnings || 0) : 0;
    },

    async updateWarnings(bot, soldierId, soldierTag, warnings) {
        const timestamp = Date.now();

        await bot.db.run(
            `
            INSERT INTO soldier_warnings (soldier_id, soldier_tag, warnings, last_update)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(soldier_id) DO UPDATE SET 
                warnings = excluded.warnings,
                soldier_tag = excluded.soldier_tag,
                last_update = excluded.last_update
        `,
            [soldierId, soldierTag, warnings, timestamp]
        );
    },

    async addSanction(bot, data) {
        await bot.db.run(
            `
            INSERT INTO sanctions 
            (soldier_id, soldier_tag, reason, evidence, warning_number, issued_by, issued_by_tag, timestamp, status, sanction_type, observations)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
            [
                data.soldier_id,
                data.soldier_tag,
                data.reason,
                data.evidence || "No proporcionadas",
                data.warning_number,
                data.issued_by,
                data.issued_by_tag,
                data.timestamp,
                data.status || "ACTIVE",
                data.sanction_type || "WARNING",
                data.observations || null
            ]
        );
    },

    /**
     * Registra un llamado de atención preventivo (nivel 1). No suma advertencias ni provoca baja.
     */
    async recordCallOfAttention(bot, data) {
        const now = data.timestamp || Date.now();
        await bot.db.transaction(async (tx) => {
            await tx.run(
                `
                INSERT INTO sanctions 
                (soldier_id, soldier_tag, reason, evidence, warning_number, issued_by, issued_by_tag, timestamp, status, sanction_type, observations)
                VALUES (?, ?, ?, ?, 0, ?, ?, ?, 'ACTIVE', 'LLAMADO_ATENCION', ?)
                `,
                [
                    data.soldier_id,
                    data.soldier_tag,
                    data.reason,
                    data.evidence || "No proporcionadas",
                    data.issued_by,
                    data.issued_by_tag,
                    now,
                    data.observations || null
                ]
            );

            await tx.run(
                `
                INSERT INTO sanction_logs (action, general_id, target_soldier_id, detail, timestamp)
                VALUES (?, ?, ?, ?, ?)
                `,
                [
                    "llamado_atencion",
                    data.issued_by,
                    data.soldier_id,
                    `Llamado de atención: ${data.reason}${data.observations ? ` | Obs: ${data.observations}` : ""}`,
                    now
                ]
            );
        });
    },

    /**
     * Aplica una advertencia (1/3, 2/3, 3/3) de forma transaccional e idempotente.
     * Al alcanzar 3/3 ejecuta automáticamente la baja institucional y un veto temporal de 1 mes calendario exacto.
     */
    async applyWarningWithAutoDischarge(bot, options) {
        const {
            guild,
            soldierId,
            soldierTag,
            reason,
            evidence = "No proporcionadas",
            observations = null,
            issuedBy,
            issuedByTag
        } = options;

        const now = Date.now();

        const txRes = await bot.db.transaction(async (tx) => {
            const warnRow = await tx.get(
                "SELECT warnings FROM soldier_warnings WHERE soldier_id = ?",
                [soldierId]
            );
            const profileRow = await tx.get(
                "SELECT institutional_status FROM soldier_profiles WHERE user_id = ?",
                [soldierId]
            );

            const currentWarnings = warnRow ? Number(warnRow.warnings || 0) : 0;

            // Idempotencia: si ya tiene 3/3 y ya está dado de baja, evitar duplicar bajas o vetos
            if (currentWarnings >= 3 && profileRow?.institutional_status === "BAJA") {
                return { alreadyAtLimit: true, newWarning: currentWarnings };
            }

            const newWarning = Math.min(3, currentWarnings + 1);

            await tx.run(
                `
                INSERT INTO sanctions 
                (soldier_id, soldier_tag, reason, evidence, warning_number, issued_by, issued_by_tag, timestamp, status, sanction_type, observations)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 'WARNING', ?)
                `,
                [soldierId, soldierTag, reason, evidence, newWarning, issuedBy, issuedByTag, now, observations]
            );

            await tx.run(
                `
                INSERT INTO soldier_warnings (soldier_id, soldier_tag, warnings, last_update)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(soldier_id) DO UPDATE SET 
                    warnings = excluded.warnings,
                    soldier_tag = excluded.soldier_tag,
                    last_update = excluded.last_update
                `,
                [soldierId, soldierTag, newWarning, now]
            );

            return { alreadyAtLimit: false, newWarning };
        });

        if (txRes.alreadyAtLimit) {
            return {
                alreadyAtLimit: true,
                newWarning: txRes.newWarning,
                autoDischarged: false,
                vetoEndDate: null
            };
        }

        const { newWarning } = txRes;

        if (guild) {
            await this.syncWarningRoles(guild, soldierId, newWarning);
        }

        let autoDischarged = false;
        let vetoEndDate = null;

        if (newWarning >= 3) {
            const personnelService = bot.modules?.personnel?.service;
            if (personnelService) {
                const dischargeRes = await personnelService.executeDischarge(bot, {
                    guild,
                    targetUserId: soldierId,
                    actorId: issuedBy,
                    actorTag: issuedByTag,
                    reason: `Baja automática por acumulación de 3/3 advertencias disciplinarias. Última infracción: ${reason}`,
                    dischargeType: "AUTOMATICA_3_ADV",
                    skipNotify: true
                });

                if (!dischargeRes.alreadyDischarged) {
                    autoDischarged = true;
                    vetoEndDate = personnelService.addCalendarMonths(now, 1);

                    await personnelService.applyVeto(bot, {
                        guild,
                        targetUserId: soldierId,
                        actorId: issuedBy,
                        actorTag: issuedByTag,
                        vetoType: "TEMPORAL",
                        reason: "Veto automático de 1 mes calendario por acumulación de 3/3 advertencias disciplinarias.",
                        startDate: now,
                        endDate: vetoEndDate
                    });

                    // Notificar al usuario por DM
                    const targetUser = await bot.client.users.fetch(soldierId).catch(() => null);
                    await targetUser?.send(
                        `🚨 **BAJA AUTOMÁTICA Y VETO INSTITUCIONAL — EJÉRCITO NACIONAL**\n\n` +
                        `Has acumulado **3/3 advertencias disciplinarias**.\n` +
                        `• **Último motivo:** ${reason}\n` +
                        `• **Estado:** Dado de **BAJA** automáticamente (roles institucionales retirados)\n` +
                        `• **Veto temporal:** 1 mes calendario (hasta <t:${Math.floor(vetoEndDate / 1000)}:F>)\n` +
                        `• **Oficial instructor:** <@${issuedBy}>`
                    ).catch(() => null);

                    // Notificar a administradores responsables
                    const adminLogChannelId = coreConfig.channels.dischargesLogs || coreConfig.channels.sanctionsLogs || coreConfig.channels.logs;
                    if (adminLogChannelId) {
                        const adminCh = await bot.client.channels.fetch(adminLogChannelId).catch(() => null);
                        if (adminCh?.isTextBased()) {
                            const alertEmbed = new EmbedBuilder()
                                .setColor(coreConfig.colors.danger)
                                .setTitle("🚨 BAJA AUTOMÁTICA POR 3/3 ADVERTENCIAS")
                                .setDescription(
                                    `**Integrante:** <@${soldierId}> (\`${soldierId}\`)\n` +
                                    `**Última infracción:** ${reason}\n` +
                                    `**Oficial instructor:** <@${issuedBy}>\n` +
                                    `**Veto aplicado:** 1 mes calendario (hasta <t:${Math.floor(vetoEndDate / 1000)}:F>)\n` +
                                    `**Estado:** \`BAJA\``
                                )
                                .setFooter({ text: "Sistema Disciplinario • Baja Automática" })
                                .setTimestamp(now);
                            coreConfig.applyInstitutionThumbnail(alertEmbed);
                            await adminCh.send({ embeds: [alertEmbed] }).catch(() => null);
                        }
                    }
                }
            }
        }

        return {
            alreadyAtLimit: false,
            newWarning,
            autoDischarged,
            vetoEndDate
        };
    },

    async getLatestSanction(bot, soldierId) {
        return bot.db.get(
            `
            SELECT * FROM sanctions
            WHERE soldier_id = ? AND status = 'ACTIVE' AND (sanction_type IS NULL OR sanction_type = 'WARNING')
            ORDER BY id DESC LIMIT 1
        `,
            [soldierId]
        );
    },

    async getSanctionsList(bot) {
        return bot.db.all(`
            SELECT soldier_id, soldier_tag, warnings
            FROM soldier_warnings
            WHERE warnings > 0
            ORDER BY warnings DESC
        `);
    },

    async getHistory(bot, soldierId) {
        return bot.db.all(
            `
            SELECT * FROM sanctions WHERE soldier_id = ?
            ORDER BY id ASC
        `,
            [soldierId]
        );
    },

    /**
     * Anula la última advertencia activa sin borrar el historial (rectificación administrativa auditada).
     */
    async removeOneWarning(bot, soldierId, revokedBy = "SYSTEM", revokeReason = "Anulación administrativa de última advertencia") {
        const now = Date.now();
        await bot.db.transaction(async (tx) => {
            const warnRow = await tx.get("SELECT warnings FROM soldier_warnings WHERE soldier_id = ?", [soldierId]);
            const current = warnRow ? Number(warnRow.warnings || 0) : 0;

            const latest = await tx.get(
                "SELECT id FROM sanctions WHERE soldier_id = ? AND status = 'ACTIVE' AND (sanction_type IS NULL OR sanction_type = 'WARNING') ORDER BY id DESC LIMIT 1",
                [soldierId]
            );

            if (latest) {
                await tx.run(
                    "UPDATE sanctions SET status = 'REVOKED', revoked_by = ?, revoked_at = ?, revoke_reason = ? WHERE id = ?",
                    [revokedBy, now, revokeReason, latest.id]
                );
            }

            if (current > 1) {
                await tx.run(
                    `
                    UPDATE soldier_warnings 
                    SET warnings = warnings - 1,
                        last_update = ?
                    WHERE soldier_id = ?
                `,
                    [now, soldierId]
                );
            } else {
                await tx.run(
                    `
                    DELETE FROM soldier_warnings WHERE soldier_id = ?
                `,
                    [soldierId]
                );
            }
        });
    },

    /**
     * Anula las advertencias activas conservando todo el historial en la base de datos.
     */
    async removeAllWarnings(bot, soldierId, revokedBy = "SYSTEM", revokeReason = "Reseteo administrativo de advertencias") {
        const now = Date.now();
        await bot.db.transaction(async (tx) => {
            await tx.run(
                "DELETE FROM soldier_warnings WHERE soldier_id = ?",
                [soldierId]
            );
            await tx.run(
                `
                UPDATE sanctions
                SET status = 'REVOKED', revoked_by = ?, revoked_at = ?, revoke_reason = ?
                WHERE soldier_id = ? AND status = 'ACTIVE' AND (sanction_type IS NULL OR sanction_type = 'WARNING')
                `,
                [revokedBy, now, revokeReason, soldierId]
            );
        });
    },

    /**
     * Sincroniza los 3 roles de advertencia en el servidor según la cantidad de warnings del soldado.
     */
    async syncWarningRoles(guild, soldierId, warnings) {
        if (!guild || !soldierId) return;

        const config = require("./config");
        const role1Id = config.roleWarning1 || config.warningRoles[0] || null;
        const role2Id = config.roleWarning2 || config.warningRoles[1] || null;
        const role3Id = config.roleWarning3 || config.warningRoles[2] || null;

        const warningRoleIds = [role1Id, role2Id, role3Id].filter(Boolean);
        if (warningRoleIds.length === 0) return;

        const member = await guild.members.fetch(soldierId).catch(() => null);
        if (!member) return;

        let targetRoleId = null;
        if (warnings === 1) targetRoleId = role1Id;
        else if (warnings === 2) targetRoleId = role2Id;
        else if (warnings >= 3) targetRoleId = role3Id;

        for (const rId of warningRoleIds) {
            if (rId !== targetRoleId && member.roles.cache.has(rId)) {
                await member.roles.remove(rId, "Actualización disciplinaria (advertencias)").catch(err => {
                    console.warn(`[sanctions] No se pudo remover rol de advertencia ${rId}:`, err.message);
                });
            }
        }

        if (targetRoleId && !member.roles.cache.has(targetRoleId)) {
            await member.roles.add(targetRoleId, `Sanción militar: ${warnings} advertencia(s)`).catch(err => {
                console.warn(`[sanctions] No se pudo asignar rol de advertencia ${targetRoleId}:`, err.message);
            });
        }
    }
};
