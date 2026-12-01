// Edge Function: push upozornění do pokladny na novou rezervaci stromku.
// Volá ji databázový trigger (pg_net) po vložení rezervace. Ověření: hlavička x-push-secret
// musí odpovídat hodnotě v tabulce stromky_private_settings (čte jen service role).
// Klíče VAPID jsou ve stejné tabulce. Neplatné odběry (zrušené povolení) se mažou.
// Nasazeno v Supabase jako "stromky-push" s verify_jwt = false.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIZES: Record<string, string> = { s: "do 150 cm", m: "150–200 cm", l: "200–230 cm", xl: "nad 230 cm" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: rows } = await admin.from("stromky_private_settings").select("key, value");
    const s: Record<string, string> = Object.fromEntries((rows ?? []).map((r) => [r.key, r.value]));
    const given = req.headers.get("x-push-secret") ?? "";
    if (!s.push_secret || given.length !== s.push_secret.length || given !== s.push_secret) return json({ error: "forbidden" }, 403);

    const { reservation_id } = await req.json().catch(() => ({}));
    if (!UUID_RE.test(String(reservation_id ?? ""))) return json({ error: "id" }, 400);
    const { data: r } = await admin.from("stromky_reservations")
      .select("id, code, tree_type, size, pickup_day, name, note, extra").eq("id", reservation_id).single();
    if (!r) return json({ error: "not found" }, 404);

    const d = new Date(r.pickup_day + "T12:00:00");
    const den = d.toLocaleDateString("cs-CZ", { weekday: "short", day: "numeric", month: "numeric", timeZone: "Europe/Prague" });
    const strom = (r.tree_type === "smrk" ? "Smrk" : "Jedle") + " " + (SIZES[r.size] ?? "") + (r.extra ? " · ★ hustší a hezčí" : "");
    const zprava = JSON.stringify({
      title: "Nová rezervace " + r.code,
      body: strom + "\n" + den + " · " + r.name + (r.note ? "\n„" + String(r.note).slice(0, 80) + "“" : ""),
      tag: "rez-" + r.id,
      url: "./#rezervace",
    });

    webpush.setVapidDetails("mailto:vytvarimeaplikace@gmail.com", s.vapid_public, s.vapid_private);
    const { data: odbery } = await admin.from("stromky_push").select("endpoint, p256dh, auth");
    let odeslano = 0;
    const neplatne: string[] = [];
    await Promise.all((odbery ?? []).map(async (o) => {
      try {
        await webpush.sendNotification({ endpoint: o.endpoint, keys: { p256dh: o.p256dh, auth: o.auth } }, zprava, { TTL: 86400 });
        odeslano++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) neplatne.push(o.endpoint);
        else console.error("push selhal, status", status ?? "?");
      }
    }));
    if (neplatne.length) await admin.from("stromky_push").delete().in("endpoint", neplatne);
    return json({ odeslano });
  } catch (e) {
    console.error("stromky-push selhalo:", (e as Error)?.name);
    return json({ error: "failed" }, 500);
  }
});
