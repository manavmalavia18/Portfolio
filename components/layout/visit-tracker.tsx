"use client";

import { useEffect } from "react";

/**
 * Fires once per page load:
 * 1. Immediately POSTs to /api/notify-visit -> sends ONE Telegram message
 *    (rough IP-based location, deduped server-side to once per 30 min).
 * 2. In parallel, asks for GPS location right away (no click needed —
 *    the browser's native permission prompt fires on load). If granted,
 *    we POST again with the coordinates + the messageId from step 1, and
 *    the server EDITS that same message to swap in the precise location
 *    — Telegram only ever shows one message, with one location line.
 */
export function VisitTracker() {
    useEffect(() => {
        if (typeof window === "undefined") return;

        fetch("/api/notify-visit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                path: window.location.pathname,
                documentReferrer: document.referrer || undefined,
            }),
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
