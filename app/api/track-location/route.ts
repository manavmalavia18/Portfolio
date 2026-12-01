import { NextRequest, NextResponse } from "next/server";

// Receives precise GPS coordinates the VISITOR explicitly granted via the
// browser's Geolocation permission prompt. This is opt-in only — if they
// decline, this route is never called and we fall back to the (much
// rougher) IP-based geolocation already handled in middleware.ts.
export async function POST(req: NextRequest) {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (!token || !chatId) return NextResponse.json({ ok: false }, { status: 200 });

    let body: { lat?: number; lon?: number; accuracy?: number; path?: string };
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ ok: false }, { status: 400 });
    }

    const { lat, lon, accuracy, path } = body;
    if (typeof lat !== "number" || typeof lon !== "number") {
        return NextResponse.json({ ok: false }, { status: 400 });
    }

    const mapLink = `https://www.google.com/maps?q=${lat},${lon}`;
    const text =
        `📍 *Precise location* (visitor granted GPS permission)\n` +
        `Page: \`${path ?? "unknown"}\`\n` +
        `Coordinates: ${lat.toFixed(5)}, ${lon.toFixed(5)}` +
        (typeof accuracy === "number" ? ` (±${Math.round(accuracy)}m)` : "") +
        `\n[Open in Google Maps](${mapLink})`;

    try {
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, text, parse_mode: "Markdown" }),
        });
    } catch {
        // swallow — never surface a tracking error to the visitor
    }

    return NextResponse.json({ ok: true });
}
