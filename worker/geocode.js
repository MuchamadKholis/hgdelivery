// Pencarian alamat HGDelivery
// Urutan: lokasi tersimpan (preset) & riwayat order -> Geoapify -> Photon + Nominatim (cadangan)
// Termasuk: rapikan format alamat Indonesia, coba ulang bertahap, cache 7 hari,
// dan baca link Google Maps / koordinat yang ditempel customer.

const JABO = { minLon: 106.35, minLat: -6.80, maxLon: 107.20, maxLat: -5.95 };
const CENTER = { lon: 106.80, lat: -6.25 };
const ID_BOUNDS = { minLat: -11.5, maxLat: 6.5, minLon: 94.5, maxLon: 141.5 };
const UA = "HGDelivery/1.1 (address search)";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

/* ---------------------------- format alamat ---------------------------- */

const SINGKATAN = [
  [/\bjln?\.?\s+/gi, "Jalan "], [/\bgg\.?\s+/gi, "Gang "], [/\bkomp\.?\s+/gi, "Komplek "],
  [/\bperum\.?\s+/gi, "Perumahan "], [/\bkav\.?\s+/gi, "Kavling "], [/\bstst?\.?\s+/gi, "Stasiun "],
  [/\bjakbar\b/gi, "Jakarta Barat"], [/\bjaktim\b/gi, "Jakarta Timur"], [/\bjaksel\b/gi, "Jakarta Selatan"],
  [/\bjakut\b/gi, "Jakarta Utara"], [/\bjakpus\b/gi, "Jakarta Pusat"], [/\btangsel\b/gi, "Tangerang Selatan"],
  [/\bdki\b/gi, ""], [/\bdaerah khusus ibukota\b/gi, ""]
];

export function rapikan(q) {
  let s = " " + String(q || "") + " ";
  s = s.replace(/\bR\.?\s?T\.?\s*:?\s*\d+\s*(\/|,)?\s*(R\.?\s?W\.?\s*:?\s*\d+)?/gi, " ")
       .replace(/\bR\.?\s?W\.?\s*:?\s*\d+/gi, " ")
       .replace(/\b\d{5}\b/g, " ")                        // kode pos
       .replace(/\b(kel|kec|kab|desa|kelurahan|kecamatan|kabupaten)\.?\s+/gi, " ")
       .replace(/\b(blok|blk)\.?\s*([a-z0-9]+)/gi, "Blok $2");
  for (const [re, ganti] of SINGKATAN) s = s.replace(re, ganti);
  return s.replace(/\s*,\s*/g, ", ").replace(/(,\s*)+/g, ", ").replace(/\s+/g, " ")
          .replace(/^[\s,]+|[\s,]+$/g, "").slice(0, 180);
}

function varianSederhana(q) {
  const out = [];
  const tanpaNomor = q.replace(/\b(no|nomor|nmr)\.?\s*[\w\/-]+/gi, "").replace(/\s+,/g, ",").replace(/\s+/g, " ").trim();
  if (tanpaNomor && tanpaNomor !== q) out.push(tanpaNomor);
  const bagian = tanpaNomor.split(",").map(x => x.trim()).filter(Boolean);
  if (bagian.length > 2) out.push(bagian.slice(1).join(", "));         // buang nama gedung/patokan di depan
  if (bagian.length > 1) out.push(bagian.slice(0, 2).join(", "));      // jalan + area
  return [...new Set(out)].filter(x => x.length >= 3 && x !== q).slice(0, 2);
}

const dalamJabo = (lat, lon) => lat >= JABO.minLat && lat <= JABO.maxLat && lon >= JABO.minLon && lon <= JABO.maxLon;
const dalamIndonesia = (lat, lon) => lat >= ID_BOUNDS.minLat && lat <= ID_BOUNDS.maxLat && lon >= ID_BOUNDS.minLon && lon <= ID_BOUNDS.maxLon;
const jarakKasar = (lat, lon) => Math.hypot(lat - CENTER.lat, (lon - CENTER.lon) * Math.cos(CENTER.lat * Math.PI / 180));
const pola_koordinat = /^\s*\(?\s*(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)\s*\)?\s*$/;

function hasil(name, address, lat, lon, source) {
  lat = Number(lat); lon = Number(lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  name = String(name || "").trim(); address = String(address || "").trim();
  const display = address && name && !address.toLowerCase().startsWith(name.toLowerCase()) ? name + ", " + address : (address || name);
  return { name: name || display.split(",")[0], address: address || display, display_name: display, lat: String(lat), lon: String(lon), source };
}

function urutkanUnik(list) {
  const seen = new Set(), out = [];
  for (const x of list) {
    if (!x) continue;
    const k = Number(x.lat).toFixed(4) + "," + Number(x.lon).toFixed(4) + "|" + x.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k); out.push(x);
  }
  return out;
}

/* ------------------------------ data lokal ------------------------------ */

function cocok(teks, tokens) { const t = teks.toLowerCase(); return tokens.every(k => t.includes(k)); }
function tokensDari(q) { return q.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(x => x.length >= 2).slice(0, 6); }

async function cariLokal(env, user, q) {
  const tokens = tokensDari(q);
  if (!tokens.length) return [];
  const out = [];
  try {
    const d = await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key LIKE 'preset_location:%'").all();
    for (const row of d.results || []) {
      let loc; try { loc = JSON.parse(row.setting_value); } catch { continue; }
      if (loc.active === false) continue;
      if (cocok(loc.name + " " + loc.address, tokens)) out.push(hasil(loc.name, loc.address, loc.lat, loc.lng, "Tersimpan"));
    }
  } catch (e) { console.error("LOCAL_PRESET_SEARCH_FAILED", String(e)); }
  try {
    // riwayat: customer hanya melihat alamat dari order miliknya sendiri
    const sendiri = user.role !== "ADMIN";
    const sql = "SELECT label,lat,lng FROM (" +
      "SELECT pickup_label label,pickup_lat lat,pickup_lng lng,created_at FROM orders" + (sendiri ? " WHERE customer_id=?1" : "") +
      " UNION ALL SELECT destination_label,destination_lat,destination_lng,created_at FROM orders" + (sendiri ? " WHERE customer_id=?1" : "") +
      ") ORDER BY created_at DESC LIMIT 1500";
    const stmt = env.DB.prepare(sql);
    const d = await (sendiri ? stmt.bind(user.id) : stmt).all();
    for (const row of d.results || []) {
      const label = String(row.label || "");
      if (!label || pola_koordinat.test(label)) continue;
      if (cocok(label, tokens)) out.push(hasil(label.split(",")[0], label, row.lat, row.lng, "Riwayat"));
      if (out.length >= 12) break;
    }
  } catch (e) { console.error("LOCAL_HISTORY_SEARCH_FAILED", String(e)); }
  return urutkanUnik(out).slice(0, 5);
}

/* ------------------------------ batas kuota ------------------------------ */

// Batas pencarian ke penyedia luar per hari. Hasil dari cache & data lokal tidak dihitung.
const BATAS_HARIAN = { ADMIN: 1000, COURIER: 200, CUSTOMER: 150 };
const BATAS_GEOAPIFY_GLOBAL = 2700;   // Geoapify Free: 3.000 kredit/hari, sisakan cadangan

// Mengembalikan { boleh, pakaiGeoapify }. Kalau tabel belum dibuat (migrasi belum jalan), tidak memblokir.
async function cekKuota(env, user) {
  const hari = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);   // tanggal WIB
  const sql = "INSERT INTO geocode_usage(user_id,day,count) VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET count=count+1 RETURNING count";
  try {
    const [a, b] = await env.DB.batch([env.DB.prepare(sql).bind(user.id, hari), env.DB.prepare(sql).bind("_semua", hari)]);
    const punyaUser = Number(a.results?.[0]?.count || 0), semua = Number(b.results?.[0]?.count || 0);
    return { boleh: punyaUser <= (BATAS_HARIAN[user.role] || 150), pakaiGeoapify: semua <= BATAS_GEOAPIFY_GLOBAL };
  } catch (e) {
    console.error("GEOCODE_QUOTA_CHECK_FAILED", String(e));
    return { boleh: true, pakaiGeoapify: true };
  }
}

/* ---------------------------- penyedia peta ---------------------------- */

async function ambil(url, init = {}, ms = 6000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}

async function geoapify(env, q, mode) {
  const u = new URL("https://api.geoapify.com/v1/geocode/" + (mode === "auto" ? "autocomplete" : "search"));
  u.search = new URLSearchParams({
    text: q, lang: "id", limit: "8", format: "json", filter: "countrycode:id",
    bias: `rect:${JABO.minLon},${JABO.minLat},${JABO.maxLon},${JABO.maxLat}|proximity:${CENTER.lon},${CENTER.lat}`,
    apiKey: env.GEOAPIFY_API_KEY.trim()
  }).toString();
  const r = await ambil(u.toString());
  if (!r.ok) throw new Error("GEOAPIFY_" + r.status);
  const d = await r.json();
  return (d.results || []).map(x => hasil(x.name || x.address_line1, x.formatted || x.address_line2, x.lat, x.lon, "Geoapify"));
}

async function photon(q) {
  const u = new URL("https://photon.komoot.io/api/");
  u.search = new URLSearchParams({ q, limit: "8", lat: String(CENTER.lat), lon: String(CENTER.lon),
    bbox: `${JABO.minLon},${JABO.minLat},${JABO.maxLon},${JABO.maxLat}` }).toString();
  const r = await ambil(u.toString(), { headers: { Accept: "application/geo+json", "User-Agent": UA } });
  if (!r.ok) throw new Error("PHOTON_" + r.status);
  const d = await r.json();
  return (d.features || []).map(f => {
    const p = f.properties || {};
    const alamat = [p.street && (p.street + (p.housenumber ? " No. " + p.housenumber : "")), p.district || p.locality, p.city || p.county, p.state]
      .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", ");
    return hasil(p.name || p.street, alamat, f.geometry.coordinates[1], f.geometry.coordinates[0], "OpenStreetMap");
  });
}

async function nominatim(q) {
  const u = new URL("https://nominatim.openstreetmap.org/search");
  u.search = new URLSearchParams({ format: "jsonv2", limit: "8", countrycodes: "id", "accept-language": "id", q,
    viewbox: `${JABO.minLon},${JABO.maxLat},${JABO.maxLon},${JABO.minLat}`, bounded: "0" }).toString();
  const r = await ambil(u.toString(), { headers: { "User-Agent": UA, "Accept-Language": "id" } });
  if (!r.ok) throw new Error("NOMINATIM_" + r.status);
  const rows = await r.json();
  return (Array.isArray(rows) ? rows : []).map(x => hasil(x.name || String(x.display_name).split(",")[0], x.display_name, x.lat, x.lon, "OpenStreetMap"));
}

async function cariEksternal(env, q, mode, pakaiGeoapify = true) {
  let rows = [], gagal = 0, dicoba = 0;
  const coba = async fn => { dicoba++; try { return (await fn()).filter(Boolean); } catch (e) { gagal++; console.error("GEOCODE_PROVIDER_FAILED", String(e)); return []; } };
  if (env.GEOAPIFY_API_KEY && pakaiGeoapify) rows = await coba(() => geoapify(env, q, mode));
  if (rows.length < (mode === "auto" ? 1 : 2)) {   // saat mengetik: cadangan hanya kalau Geoapify kosong/gagal
    const [a, b] = await Promise.all([coba(() => photon(q)), coba(() => nominatim(q))]);
    rows = rows.concat(a, b);
  }
  rows = rows.filter(x => dalamIndonesia(+x.lat, +x.lon));
  rows.sort((x, y) => (dalamJabo(+y.lat, +y.lon) - dalamJabo(+x.lat, +x.lon)) || 0);
  return { rows: urutkanUnik(rows), semuaGagal: dicoba > 0 && gagal === dicoba };
}

async function denganCache(key, ttl, fn) {
  const cache = caches.default, req = new Request("https://geocode-cache.hgdelivery.internal/" + encodeURIComponent(key));
  try { const hit = await cache.match(req); if (hit) return await hit.json(); } catch {}
  const val = await fn();
  if (val && !val.jangan_cache) {
    try { await cache.put(req, new Response(JSON.stringify(val), { headers: { "cache-control": "public, max-age=" + (val.ttl || ttl) } })); } catch {}
  }
  return val;
}

/* ------------------------------ endpoint ------------------------------ */

export async function geocodeSearch(u, env, user) {
  const asli = (u.searchParams.get("q") || "").trim();
  const mode = u.searchParams.get("mode") === "auto" ? "auto" : "full";
  if (asli.length < 3 || asli.length > 300) return json({ error: "Ketik minimal 3 karakter alamat." }, 400);

  const m = asli.match(pola_koordinat);
  if (m) {
    const lat = +m[1], lon = +m[2];
    if (dalamIndonesia(lat, lon)) return json({ status: "ok", results: [hasil("Titik koordinat", await alamatDariTitik(env, lat, lon), lat, lon, "Koordinat")] });
  }

  const q = rapikan(asli);
  const lokal = await cariLokal(env, user, q);
  if (lokal.length >= 5 || u.searchParams.get("local") === "1") return json({ status: lokal.length ? "ok" : "empty", results: lokal });

  const ext = await denganCache("s:" + mode + ":" + q.toLowerCase(), 604800, async () => {
    const kuota = await cekKuota(env, user);
    if (!kuota.boleh) return { rows: [], terbatas: true, jangan_cache: true };
    let r = await cariEksternal(env, q, mode, kuota.pakaiGeoapify);
    if (!r.rows.length && mode === "full") {
      for (const v of varianSederhana(q)) {
        const r2 = await cariEksternal(env, v, mode, kuota.pakaiGeoapify);
        if (r2.rows.length) { r = { rows: r2.rows.map(x => ({ ...x, approx: true })), semuaGagal: false }; break; }
        r.semuaGagal = r.semuaGagal && r2.semuaGagal;
      }
    }
    if (r.semuaGagal) return { rows: [], semuaGagal: true, jangan_cache: true };
    return { rows: r.rows.slice(0, 8), ttl: r.rows.length ? 604800 : 3600 };
  });

  const results = urutkanUnik(lokal.concat(ext.rows || [])).slice(0, 10);
  const status = results.length ? "ok" : ext.terbatas ? "limit" : ext.semuaGagal ? "provider_error" : "empty";
  return json({ status, results, query_used: q !== asli ? q : undefined,
    error: !results.length && ext.terbatas ? "Batas pencarian alamat hari ini sudah tercapai. Geser pin di peta atau tempel link Google Maps." : undefined });
}

export async function alamatDariTitik(env, lat, lon) {
  const key = "r:" + lat.toFixed(5) + "," + lon.toFixed(5);
  const v = await denganCache(key, 2592000, async () => {
    if (env.GEOAPIFY_API_KEY) {
      try {
        const u = new URL("https://api.geoapify.com/v1/geocode/reverse");
        u.search = new URLSearchParams({ lat: String(lat), lon: String(lon), lang: "id", format: "json", apiKey: env.GEOAPIFY_API_KEY.trim() }).toString();
        const r = await ambil(u.toString());
        if (r.ok) { const d = await r.json(); const x = d.results?.[0]; if (x?.formatted) return { display_name: x.formatted }; }
      } catch (e) { console.error("GEOAPIFY_REVERSE_FAILED", String(e)); }
    }
    try {
      const u = new URL("https://nominatim.openstreetmap.org/reverse");
      u.search = new URLSearchParams({ format: "jsonv2", lat: String(lat), lon: String(lon), zoom: "18", "accept-language": "id" }).toString();
      const r = await ambil(u.toString(), { headers: { "User-Agent": UA, "Accept-Language": "id" } });
      if (r.ok) { const d = await r.json(); if (d?.display_name) return { display_name: d.display_name }; }
    } catch (e) { console.error("NOMINATIM_REVERSE_FAILED", String(e)); }
    return { display_name: "", jangan_cache: true };
  });
  return v.display_name || lat.toFixed(6) + ", " + lon.toFixed(6);
}

export async function geocodeReverse(u, env) {
  const lat = Number(u.searchParams.get("lat")), lon = Number(u.searchParams.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: "Titik koordinat tidak valid." }, 400);
  return json({ display_name: await alamatDariTitik(env, lat, lon) });
}

/* --------------------------- link Google Maps --------------------------- */

const HOST_GOOGLE = /^(maps\.app\.goo\.gl|goo\.gl|g\.co|maps\.google\.[a-z.]+|(www\.)?google\.[a-z.]+)$/i;

function koordinatDariUrl(s) {
  const t = decodeURIComponent(s);
  let m = t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);                 // titik tempat (paling akurat)
  if (m) return { lat: +m[1], lon: +m[2] };
  m = t.match(/[?&](?:q|query|ll|destination|daddr|center)=(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (m) return { lat: +m[1], lon: +m[2] };
  m = t.match(/\/search\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/);
  if (m) return { lat: +m[1], lon: +m[2] };
  m = t.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);                           // tengah layar peta
  if (m) return { lat: +m[1], lon: +m[2] };
  return null;
}

function namaDariUrl(s) {
  const t = decodeURIComponent(s).replace(/\+/g, " ");
  const m = t.match(/\/place\/([^/@?]+)/) || t.match(/[?&]q=([^&]+)/);
  return m ? m[1].trim().slice(0, 150) : "";
}

export async function geocodeResolve(u, env, user) {
  const input = (u.searchParams.get("input") || "").trim().slice(0, 2000);
  const urlMatch = input.match(/https?:\/\/\S+/i);
  if (!urlMatch) return json({ error: "Tempel link Google Maps atau koordinat." }, 400);
  let url;
  try { url = new URL(urlMatch[0]); } catch { return json({ error: "Link tidak valid." }, 400); }
  if (!HOST_GOOGLE.test(url.hostname)) return json({ error: "Hanya link Google Maps yang didukung." }, 400);

  let koordinat = koordinatDariUrl(url.href), nama = namaDariUrl(url.href);
  for (let hop = 0; !koordinat && hop < 5; hop++) {
    let r;
    try { r = await ambil(url.href, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "id" } }, 6000); }
    catch (e) { console.error("MAPS_LINK_FETCH_FAILED", String(e)); break; }
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) {
      let next; try { next = new URL(loc, url); } catch { break; }
      if (!HOST_GOOGLE.test(next.hostname)) break;
      url = next; koordinat = koordinatDariUrl(url.href); nama = nama || namaDariUrl(url.href);
      continue;
    }
    if (r.ok) {   // kadang koordinat ada di isi halaman
      const html = (await r.text()).slice(0, 300000);
      koordinat = koordinatDariUrl(html.match(/https:\/\/www\.google\.[a-z.]+\/maps\/[^"'\s\\]+/)?.[0] || "") || koordinatDariUrl(html);
    }
    break;
  }

  if (koordinat && dalamIndonesia(koordinat.lat, koordinat.lon)) {
    const alamat = await alamatDariTitik(env, koordinat.lat, koordinat.lon);
    return json({ status: "ok", results: [hasil(nama || "Lokasi dari link Google Maps", alamat, koordinat.lat, koordinat.lon, "Google Maps")] });
  }
  if (nama) {  // link hanya berisi nama tempat: cari namanya
    const u2 = new URL("https://x/?q=" + encodeURIComponent(nama));
    return geocodeSearch(u2, env, user);
  }
  return json({ status: "empty", results: [], error: "Titik dari link belum terbaca. Buka link di Google Maps, tekan lama titiknya, lalu salin koordinatnya." });
}
