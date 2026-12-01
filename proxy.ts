import { NextRequest, NextResponse } from "next/server";
import { geolocation } from "@vercel/functions";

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

async function notifyTelegram(info: {
    path: string;
    city?: string;
    region?: string;
    country?: string;
    referer: string;
    ua: string;
}) {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (!token || !chatId) return;

    const location = [info.city, info.region, info.country].filter(Boolean).join(", ") || "Unknown location";
    const device = classifyDevice(info.ua);
    const browser = classifyBrowser(info.ua);
    const when = new Date().toLocaleString("en-US", { timeZone: "America/New_York" });

    const text =
        `👀 *New portfolio visitor*\n` +
        `📄 Page: \`${info.path}\`\n` +
        `📍 Location: ${location}\n` +
        `🔗 Referrer: ${info.referer}\n` +
        `🖥 ${device} · ${browser}\n` +
        `🕐 ${when} (ET)`;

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

export default function proxy(req: NextRequest) {
    const res = NextResponse.next();

    const alreadyNotified = req.cookies.get(COOKIE_NAME);
    if (!alreadyNotified) {
        res.cookies.set(COOKIE_NAME, "1", { maxAge: COOKIE_MAX_AGE, path: "/" });

        const geo = geolocation(req);
        const ua = req.headers.get("user-agent") || "unknown";
        const referer = req.headers.get("referer") || "direct";
        const path = req.nextUrl.pathname;

        // Fire-and-forget: don't block the visitor's response on Telegram's latency.
        void notifyTelegram({
            path,
            city: geo.city,
            region: geo.countryRegion,
            country: geo.country,
            referer,
            ua,
        });
    }

    return res;
}
