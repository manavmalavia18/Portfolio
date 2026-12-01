"use client";

import { useEffect } from "react";

/**
 * Fires once per page load: POSTs to /api/notify-visit, which sends ONE
 * Telegram message with the rough IP-based location (deduped server-side
 * to once per 30 min). No permission prompts, no GPS — just the invisible
 * IP-geolocation data Vercel already gives every request for free.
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
        }).catch(() => {});
    }, []);

    return null;
}
