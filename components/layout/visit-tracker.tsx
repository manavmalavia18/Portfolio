"use client";

import { useEffect } from "react";

/**
 * Fires once per page load:
 * 1. Immediately POSTs to /api/notify-visit -> sends ONE Telegram message
 *    (rough IP-based location, deduped server-side to once per 30 min).
 * 2. In parallel, asks for GPS location right away (not gated on a click).
 *    If the visitor grants it, we POST again with the coordinates and the
 *    messageId from step 1 — the server EDITS that same message in place
 *    to add the precise location, so Telegram still only shows one
 *    message total. If they decline, nothing else happens.
 */
export function VisitTracker() {
    useEffect(() => {
        if (typeof window === "undefined") return;

        const payload = {
            path: window.location.pathname,
            documentReferrer: document.referrer || undefined,
        };

        fetch("/api/notify-visit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        })
            .then((r) => r.json())
            .then((data: { ok?: boolean; skipped?: boolean; messageId?: string; originalText?: string }) => {
                if (!data?.messageId || !("geolocation" in navigator)) return;

                navigator.geolocation.getCurrentPosition(
                    (position) => {
                        fetch("/api/notify-visit", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                messageId: data.messageId,
                                originalText: data.originalText,
                                lat: position.coords.latitude,
                                lon: position.coords.longitude,
                                accuracy: position.coords.accuracy,
                            }),
                        }).catch(() => {});
                    },
                    () => {
                        // Permission denied or unavailable — do nothing, no retry.
                    },
                    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
                );
            })
            .catch(() => {});
    }, []);

    return null;
}
