import { NextRequest, NextResponse } from "next/server";
import { geolocation, ipAddress } from "@vercel/functions";

const COOKIE_NAME = "pv_notified";
const COOKIE_MAX_AGE = 60 * 30; // one notification per visitor per 30 minutes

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
// visitor's IP — this is what can reveal "visited from X Corp's network".
async function lookupIsp(ip?: string): Promise<{ org?: string; hostname?: string }> {
    if (!ip || ip === "127.0.0.1" || ip === "::1") return {};
    try {
        const res = await fetch(`https://ipinfo.io/${ip}/json`, { signal: AbortSignal.timeout(2500) });
        if (!res.ok) return {};
        const data = await res.json();
        return { org: data.org, hostname: data.hostname };
    } catch {
        return {};
    }
}

async function sendTelegram(text: string): Promise<string | undefined> {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (!token || !chatId) return undefined;
    try {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, text, parse_mode: "Markdown" }),
        });
        const data = await res.json();
        return data?.result?.message_id ? String(data.result.message_id) : undefined;
    } catch {
        return undefined;
    }
}

async function editTelegram(messageId: string, text: string) {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (!token || !chatId) return;
    try {
        await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, message_id: messageId, text, parse_mode: "Markdown" }),
        });
    } catch {
        // ignore — never surface a tracking error to the visitor
    }
}

/**
 * One call per page load. Sends ONE Telegram message (never more than one
 * per visitor per 30 min — same de-dupe cookie as before). The client
 * calls this immediately on load; if it then also gets GPS permission
 * (asked immediately, not gated on a click), it calls this same route
 * again with lat/lon + the messageId it got back, and that EDITS the
 * same message in place to add the precise location — Telegram still
 * only ever shows one message for the visit.
 */
export async function POST(req: NextRequest) {
    const body = await req.json().catch(() => ({}));
    const { path, documentReferrer, messageId, lat, lon, accuracy } = body as {
        path?: string;
        documentReferrer?: string;
        messageId?: string;
        lat?: number;
        lon?: number;
        accuracy?: number;
    };

    // --- Edit path: GPS came through after the initial message already sent ---
    if (messageId && typeof lat === "number" && typeof lon === "number") {
        const mapLink = `https://www.google.com/maps?q=${lat},${lon}`;
        const preciseLine =
            `\n📍 *Precise (GPS, visitor granted):* ${lat.toFixed(5)}, ${lon.toFixed(5)}` +
            (typeof accuracy === "number" ? ` (±${Math.round(accuracy)}m)` : "") +
            ` — [map](${mapLink})`;
        await editTelegram(messageId, (body.originalText as string) + preciseLine);
        return NextResponse.json({ ok: true });
    }

    // --- Initial path: send the rough IP-based message, once per 30 min ---
    const alreadyNotified = req.cookies.get(COOKIE_NAME);
    if (alreadyNotified) {
        return NextResponse.json({ skipped: true });
    }

    const geo = geolocation(req);
    const ip = ipAddress(req);
    const ua = req.headers.get("user-agent") || "unknown";
    const referer = documentReferrer || "direct";
    const { org, hostname } = await lookupIsp(ip);

    const location = [geo.city, geo.countryRegion, geo.country].filter(Boolean).join(", ") || "Unknown location";
    const device = classifyDevice(ua);
    const browser = classifyBrowser(ua);
    const when = new Date().toLocaleString("en-US", { timeZone: "America/New_York" });
    const mapLink = geo.latitude && geo.longitude ? `https://www.google.com/maps?q=${geo.latitude},${geo.longitude}` : undefined;

    const lines = [
        `👀 *New portfolio visitor*`,
        `📄 Page: \`${path || "/"}\``,
        `📍 Location: ${location}${mapLink ? ` ([map](${mapLink}))` : ""}`,
        `🏢 Network: ${org || "unknown"}`,
    ];
    if (hostname) lines.push(`🌐 Hostname: ${hostname}`);
    lines.push(
        `🔗 Referrer: ${referer}`,
        `🖥 ${device} · ${browser}`,
        `📡 IP: ${ip || "unknown"}`,
        `🕐 ${when} (ET)`,
    );
    const text = lines.join("\n");

    const sentMessageId = await sendTelegram(text);

    const res = NextResponse.json({ ok: true, messageId: sentMessageId, originalText: text });
    res.cookies.set(COOKIE_NAME, "1", { maxAge: COOKIE_MAX_AGE, path: "/" });
    return res;
}
