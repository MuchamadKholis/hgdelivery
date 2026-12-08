// Notifikasi WhatsApp ke admin lewat CallMeBot (gratis, penggunaan pribadi).
// Tiap nomor admin mendaftar sendiri ke bot CallMeBot dan mendapat API key masing-masing.
// Pengaturan disimpan di app_settings (key: notify_whatsapp). API key tidak pernah dikirim balik utuh ke browser.

const KEY = "notify_whatsapp";
const MAX_RECIPIENTS = 10;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function nomorWA(p) {
  let n = String(p || "").replace(/[^0-9]/g, "");
  if (n.startsWith("0")) n = "62" + n.slice(1);
  else if (n.startsWith("8")) n = "62" + n;
  return n;
}

async function bacaConfig(env) {
  try {
    const row = await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key=?").bind(KEY).first();
    const c = row?.setting_value ? JSON.parse(row.setting_value) : null;
    if (c && Array.isArray(c.recipients)) return { enabled: !!c.enabled, recipients: c.recipients, last: c.last || {} };
  } catch (e) { console.error("NOTIFY_CONFIG_READ_FAILED", String(e)); }
  return { enabled: false, recipients: [], last: {} };
}

async function simpanConfig(env, c) {
  await env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES(?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=CURRENT_TIMESTAMP")
    .bind(KEY, JSON.stringify(c)).run();
}

const samarkan = c => ({
  enabled: c.enabled,
  recipients: c.recipients.map(x => ({
    id: x.id, name: x.name, phone: x.phone, active: x.active !== false,
    has_key: !!x.apikey, key_hint: x.apikey ? "••••" + String(x.apikey).slice(-3) : "",
    last: c.last?.[x.id] || null
  }))
});

async function kirimCallMeBot(rcp, text) {
  const u = new URL("https://api.callmebot.com/whatsapp.php");
  u.search = new URLSearchParams({ phone: "+" + nomorWA(rcp.phone), text: text.slice(0, 1500), apikey: rcp.apikey }).toString();
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(u.toString(), { signal: ctl.signal, headers: { "User-Agent": "HGTrans/1.1 (order notify)" } });
    const body = (await r.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    const gagal = !r.ok || /invalid|error|not (allowed|activated)|wrong/i.test(body);
    return { ok: !gagal, msg: gagal ? (body || "HTTP " + r.status) : "Terkirim" };
  } catch (e) {
    return { ok: false, msg: e?.name === "AbortError" ? "Tidak ada respons dari CallMeBot" : String(e).slice(0, 200) };
  } finally { clearTimeout(t); }
}

async function kirimKeSemua(env, c, text) {
  const hasil = [];
  for (const rcp of c.recipients.filter(x => x.active !== false && x.apikey)) {
    const r = await kirimCallMeBot(rcp, text);
    hasil.push({ id: rcp.id, name: rcp.name, ...r });
    c.last[rcp.id] = { at: new Date().toISOString(), ok: r.ok, msg: r.msg };
    if (!r.ok) console.error("NOTIFY_SEND_FAILED", rcp.id, r.msg);
  }
  if (hasil.length) { try { await simpanConfig(env, c); } catch (e) { console.error("NOTIFY_LAST_SAVE_FAILED", String(e)); } }
  return hasil;
}

const rupiah = n => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");

export async function notifyNewOrder(env, o, origin) {
  const c = await bacaConfig(env);
  if (!c.enabled || !c.recipients.some(x => x.active !== false && x.apikey)) return;
  const lines = [
    "🔔 *ORDER BARU — " + (o.type === "RIDE" ? "HG RIDE" : "HG EXPRESS") + "*",
    "No: *" + o.order_code + "*",
    "Pemesan: " + (o.customer_name || "-") + (o.customer_phone ? " (" + o.customer_phone + ")" : ""),
    "Jadwal: " + String(o.pickup_datetime || "-").replace("T", " "),
    o.type === "RIDE" ? "Kendaraan: " + (o.vehicle === "Mobil" ? "Car" : "Bike") + " · " + (o.passenger_count || 1) + " org" : "Barang: " + (o.item_type || "-") + " → " + (o.recipient_name || "-"),
    "Jemput: " + o.pickup_label,
    "Tujuan: " + o.destination_label,
    "Jarak: " + Number(o.distance_km || 0).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " km · Total: " + rupiah(o.total),
    o.created_by === "ADMIN" ? "Dibuat oleh admin" : "",
    origin ? "Buka: " + origin + "/" : ""
  ].filter(Boolean);
  await kirimKeSemua(env, c, lines.join("\n"));
}

export async function handleNotifyAdmin(r, p, env, user, body) {
  if (p !== "/api/admin/notify" && p !== "/api/admin/notify/test") return null;
  if (user.role !== "ADMIN") return json({ error: "Hanya admin" }, 403);

  if (p === "/api/admin/notify" && r.method === "GET") return json(samarkan(await bacaConfig(env)));

  if (p === "/api/admin/notify" && r.method === "POST") {
    const b = await body(r), old = await bacaConfig(env);
    if (!b || !Array.isArray(b.recipients)) return json({ error: "Data pengaturan tidak valid." }, 400);
    if (b.recipients.length > MAX_RECIPIENTS) return json({ error: "Maksimal " + MAX_RECIPIENTS + " nomor admin." }, 400);
    const list = [];
    for (const x of b.recipients) {
      const name = String(x?.name || "").trim().slice(0, 60), phone = nomorWA(x?.phone);
      if (!name) return json({ error: "Nama penerima wajib diisi." }, 400);
      if (phone.length < 9 || phone.length > 15) return json({ error: "Nomor WhatsApp " + name + " tidak valid." }, 400);
      const prev = old.recipients.find(y => y.id === x.id);
      let apikey = String(x?.apikey || "").trim();
      if (!apikey && prev) apikey = prev.apikey;
      if (!/^[A-Za-z0-9_-]{3,64}$/.test(apikey)) return json({ error: "API key CallMeBot untuk " + name + " belum diisi atau tidak valid." }, 400);
      list.push({ id: prev ? prev.id : crypto.randomUUID(), name, phone, apikey, active: x.active !== false });
    }
    if (new Set(list.map(x => x.phone)).size !== list.length) return json({ error: "Ada nomor WhatsApp yang dobel." }, 400);
    const last = Object.fromEntries(Object.entries(old.last || {}).filter(([k]) => list.some(x => x.id === k)));
    const c = { enabled: !!b.enabled, recipients: list, last };
    await simpanConfig(env, c);
    await env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), user.id, "NOTIFY_SETTINGS_UPDATED", "SETTINGS", KEY, (c.enabled ? "aktif" : "nonaktif") + " · " + list.length + " penerima").run();
    return json({ ok: true, ...samarkan(c) });
  }

  if (p === "/api/admin/notify/test" && r.method === "POST") {
    const c = await bacaConfig(env);
    if (!c.recipients.some(x => x.active !== false && x.apikey)) return json({ error: "Belum ada nomor admin aktif. Tambah dan simpan dulu." }, 400);
    const hasil = await kirimKeSemua(env, c, "✅ Tes notifikasi HGTrans berhasil.\nNomor ini akan menerima pesan setiap ada order baru.");
    return json({ ok: hasil.every(x => x.ok), results: hasil });
  }
  return json({ error: "Metode tidak didukung" }, 405);
}
