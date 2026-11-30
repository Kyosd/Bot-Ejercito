// modules/promotions/config.js
"use strict";

module.exports = {
    // Canal oficial de despacho para revisión del Alto Mando
    dispatchChannelId: process.env.CHANNEL_ASCENSOS || process.env.CHANNEL_PROMOTIONS || null,

    // Paleta institucional
    colors: {
        primary: "#2d5a27",   // Verde militar oficial
        success: "#2ecc71",   // Ascenso aprobado y asignado
        warning: "#f1c40f",   // Solicitud pendiente de revisión
        danger: "#e74c3c",    // Rechazada / Ventana cerrada
        info: "#3498db"       // Informativo
    },

    // Escudo institucional
    shieldUrl: process.env.INSTITUTION_SHIELD_URL || "https://i.imgur.com/8Qp2z5A.png",

    // Estados de solicitudes de ascenso
    STATUS: {
        PENDIENTE: "PENDIENTE",
        APROBADO: "APROBADO",
        RECHAZADO: "RECHAZADO"
    }
};
