"use client";

import { useEffect, useRef } from "react";

/**
 * Opt-in precise-location probe. Fires on the visitor's first click
 * anywhere on the page (a user gesture also makes the permission prompt
 * behave more reliably on mobile browsers than firing on load). Calls the
 * browser's native Geolocation API, which shows the standard "Allow this
 * site to know your location?" prompt. If they decline (most people
 * will), this silently does nothing — the rough IP-based location from
 * middleware.ts is still captured either way.
 */
export function GeoOptIn() {
    const firedRef = useRef(false);

    useEffect(() => {
        if (typeof window === "undefined" || !("geolocation" in navigator)) return;

        const requestLocation = () => {
            if (firedRef.current) return;
            firedRef.current = true;

            navigator.geolocation.getCurrentPosition(
                (position) => {
                    fetch("/api/track-location", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            lat: position.coords.latitude,
                            lon: position.coords.longitude,
                            accuracy: position.coords.accuracy,
                            path: window.location.pathname,
                        }),
                    }).catch(() => {});
                },
                () => {
                    // Permission denied or unavailable — do nothing, no retry.
                },
                { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
            );
        };

        window.addEventListener("click", requestLocation, { once: true });
        window.addEventListener("pointerdown", requestLocation, { once: true });

        return () => {
            window.removeEventListener("click", requestLocation);
            window.removeEventListener("pointerdown", requestLocation);
        };
    }, []);

    return null;
}
