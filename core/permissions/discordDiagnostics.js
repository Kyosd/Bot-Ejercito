// core/permissions/discordDiagnostics.js
"use strict";

const { PermissionFlagsBits, ApplicationCommandPermissionType } = require("discord.js");

const COMMAND_KEY_TO_DISCORD_NAMES = {
    tickets: ["ticket", "panel", "ticketpanel"],
    verificacion: ["verificacion", "verificacionpanel"],
    horas_admin: ["backup"],
    abastecer_otro: ["abastecer"]
};

/**
 * Evalúa si un miembro tiene bloqueos nativos en Discord (fuera del bot):
 * 1) Permiso "Usar comandos de aplicación" en el servidor o en el canal actual.
 * 2) Restricciones configuradas manualmente en Ajustes del Servidor -> Integraciones.
 */
async function diagnoseDiscordVisibility({ client, guild, channel, member, commandName }) {
    const result = {
        guildUseAppCmds: true,
        channelUseAppCmds: true,
        integrationOverridesCount: 0,
        integrationBlocked: false,
        integrationNotes: [],
        warnings: []
    };

    if (!guild || !member) return result;

    // 1. Verificar permiso nativo "Usar comandos de aplicación" en servidor y canal
    if (member.permissions && typeof member.permissions.has === "function") {
        result.guildUseAppCmds = member.permissions.has(PermissionFlagsBits.UseApplicationCommands);
        if (!result.guildUseAppCmds) {
            result.warnings.push(
                "El usuario NO tiene el permiso de Discord **Usar comandos de aplicación** en sus roles del servidor."
            );
        }
    }

    if (channel && typeof channel.permissionsFor === "function") {
        const chPerms = channel.permissionsFor(member);
        if (chPerms) {
            result.channelUseAppCmds = chPerms.has(PermissionFlagsBits.UseApplicationCommands);
            if (!result.channelUseAppCmds) {
                result.warnings.push(
                    `El canal <#${channel.id}> tiene **Usar comandos de aplicación** bloqueado para este usuario/rol.`
                );
            }
        }
    }

    // 2. Consultar overrides nativos en Ajustes del Servidor -> Integraciones
    try {
        const appId = client?.application?.id || client?.user?.id;
        const allOverwrites = await guild.commands.permissions.fetch({}).catch(() => null);

        if (allOverwrites && allOverwrites.size > 0) {
            result.integrationOverridesCount = allOverwrites.size;

            // Buscar comando(s) por nombre o alias consolidado
            const targetCmdNames = COMMAND_KEY_TO_DISCORD_NAMES[commandName] || (commandName ? [commandName] : []);
            const targetCmdEntries = [];
            if (targetCmdNames.length > 0) {
                const guildCmds = guild.commands.cache.size
                    ? guild.commands.cache
                    : await guild.commands.fetch().catch(() => null);
                for (const cname of targetCmdNames) {
                    const cmdObj = guildCmds?.find?.(c => c.name === cname);
                    if (cmdObj) targetCmdEntries.push({ id: cmdObj.id, name: cname });
                }
            }

            const roleIds = member.roles?.cache
                ? new Set(Array.from(member.roles.cache.keys()))
                : new Set(Array.isArray(member.roles) ? member.roles : []);

            const isAdmin = Boolean(
                member.permissions?.has?.(PermissionFlagsBits.Administrator) ||
                guild.ownerId === member.id
            );

            const checkPermArray = (label, perms) => {
                if (!Array.isArray(perms) || perms.length === 0) return;
                const everyoneDenied = perms.some(
                    p => p.type === ApplicationCommandPermissionType.Role && p.id === guild.id && p.permission === false
                );
                const userOverwrite = perms.find(
                    p => p.type === ApplicationCommandPermissionType.User && p.id === member.id
                );
                const allowedRole = perms.find(
                    p => p.type === ApplicationCommandPermissionType.Role && p.id !== guild.id && p.permission === true && roleIds.has(p.id)
                );
                const deniedRole = perms.find(
                    p => p.type === ApplicationCommandPermissionType.Role && p.id !== guild.id && p.permission === false && roleIds.has(p.id)
                );

                let channelDenied = false;
                if (channel) {
                    const chRule = perms.find(p => p.type === ApplicationCommandPermissionType.Channel && p.id === channel.id);
                    const allChannelsId = String(BigInt(guild.id) - 1n);
                    const allChRule = perms.find(p => p.type === ApplicationCommandPermissionType.Channel && p.id === allChannelsId);
                    if (chRule) channelDenied = chRule.permission === false;
                    else if (allChRule) channelDenied = allChRule.permission === false;
                }

                const blockedByRole = !isAdmin && (
                    deniedRole ||
                    (userOverwrite && userOverwrite.permission === false) ||
                    (everyoneDenied && !allowedRole && !(userOverwrite && userOverwrite.permission === true))
                );

                if (blockedByRole || (!isAdmin && channelDenied)) {
                    result.integrationBlocked = true;
                    result.integrationNotes.push(`${label}: bloqueado en Integraciones de Discord`);
                } else if (everyoneDenied || perms.length > 0) {
                    result.integrationNotes.push(`${label}: tiene ${perms.length} regla(s) manual(es) en Integraciones`);
                }
            };

            if (appId && allOverwrites.has(appId)) {
                checkPermArray("Global del Bot", allOverwrites.get(appId));
            }
            for (const entry of targetCmdEntries) {
                if (allOverwrites.has(entry.id)) {
                    checkPermArray(`Comando /${entry.name}`, allOverwrites.get(entry.id));
                }
            }

            if (result.integrationBlocked) {
                result.warnings.push(
                    "**Discord Integraciones** está ocultando/bloqueando el comando para este usuario. Ve a **Ajustes del Servidor → Integraciones → Ejército Nacional** y habilita `@everyone` / canales."
                );
            }
        }
    } catch (_) {
        // Ignorar si Discord no permite leer overrides en algún entorno
    }

    return result;
}

module.exports = { diagnoseDiscordVisibility };
