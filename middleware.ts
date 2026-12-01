import { NextRequest, NextResponse } from "next/server";
import { geolocation, ipAddress, waitUntil } from "@vercel/functions";

// Only run on actual page navigations — skip static assets, Next internals, and APIs.
export const config = {
    matcher: [
        "/((?!_next/static|_next/image|api|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|mjs|txt|xml|json|pdf|woff|woff2|ttf)$).*)",
    ],
};

const COOKIE_NAME = "pv_notified";
const COOKIE_MAX_AGE = 60 * 30; // re-notify at most once every 30 minutes per visitor

function classifyDevice(ua: string): string {
    if (/mobile/i.test(ua)) return "Mobile";
    if (/tablet|ipad/i.test(ua)) return "Tablet";
    if (/bot|crawl|spider|slurp|facebookexternalhit/i.test(ua)) return "Bot";
    return "Desktop";
}

function classifyBrowser(ua: string): string {
    if (/edg\//i.test(ua)) return "Edge";
    if (/chrome\//i.test(ua) && !/edg\//i.test(ua)) return "Chrome";
    if (/firefox\//i.test(ua)) return "Firefox";
    if (/safari\//i.test(ua) && !/chrome\//i.test(ua)) return "Safari";
    return "Other";
}

// Looks up the ISP/organization (and sometimes company name) that owns the
// visitor's IP. This is what can reveal "visited from X Corp's network".
async function lookupIsp(ip?: string): Promise<{ org?: string; hostname?: string }> {
    if (!ip || ip === "127.0.0.1" || ip === "::1") return {};
    try {
        const res = await fetch(`https://ipinfo.io/${ip}/json`, {
            signal: AbortSignal.timeout(2500),
        });
        if (!res.ok) return {};
        const data = await res.json();
        return { org: data.org, hostname: data.hostname };
    } catch {
        return {};
    }
}

async function notifyTelegram(info: {
    path: string;
    city?: string;
    region?: string;
    country?: string;
    latitude?: string;
    longitude?: string;
    referer: string;
    ua: string;
    ip?: string;
}) {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (!token || !chatId) return;

    const location = [info.city, info.region, info.country].filter(Boolean).join(", ") || "Unknown location";
    const device = classifyDevice(info.ua);
    const browser = classifyBrowser(info.ua);
    const when = new Date().toLocaleString("en-US", { timeZone: "America/New_York" });
    const { org, hostname } = await lookupIsp(info.ip);

    const mapLink =
        info.latitude && info.longitude
            ? `https://www.google.com/maps?q=${info.latitude},${info.longitude}`
            : undefined;

    const lines = [
        `👀 *New portfolio visitor*`,
        `📄 Page: \`${info.path}\``,
        `📍 Location: ${location}${mapLink ? ` ([map](${mapLink}))` : ""}`,
        `🏢 Network: ${org || "unknown"}`,
    ];
    if (hostname) lines.push(`🌐 Hostname: ${hostname}`);
    lines.push(
        `🔗 Referrer: ${info.referer}`,
        `🖥 ${device} · ${browser}`,
        `📡 IP: ${info.ip || "unknown"}`,
        `🕐 ${when} (ET)`,
    );

    const text = lines.join("\n");

    try {
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, text, parse_mode: "Markdown" }),
        });
    } catch {
        // never let a notification failure affect the visitor's page load
    }
}

export default function middleware(req: NextRequest) {
    const res = NextResponse.next();

    const alreadyNotified = req.cookies.get(COOKIE_NAME);
    if (!alreadyNotified) {
        res.cookies.set(COOKIE_NAME, "1", { maxAge: COOKIE_MAX_AGE, path: "/" });

        const geo = geolocation(req);
        const ip = ipAddress(req);
        const ua = req.headers.get("user-agent") || "unknown";
        const referer = req.headers.get("referer") || "direct";
        const path = req.nextUrl.pathname;

        // Don't block the visitor's response on Telegram/ISP lookup latency,
        // but DO keep the function alive until it finishes (waitUntil) —
        // a bare fire-and-forget call can get cut off the instant the
        // response is returned, which is why notifications were arriving
        // late or not at all.
        waitUntil(
            notifyTelegram({
                path,
                city: geo.city,
                region: geo.countryRegion,
                country: geo.country,
                latitude: geo.latitude,
                longitude: geo.longitude,
                referer,
                ua,
                ip,
            })
        );
    }

    return res;
}
