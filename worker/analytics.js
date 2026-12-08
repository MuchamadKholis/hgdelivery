// Rating customer per order + data dashboard admin (perbandingan layanan, tren, kurir teratas, rating).

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const uid = () => crypto.randomUUID();
const isDay = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + "T00:00:00Z"));
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const todayWIB = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
// tanggal order dihitung dalam WIB dari created_at (UTC)
const DAY = "date(datetime(o.created_at,'+7 hours'))";
const SERVICE = "CASE WHEN o.type='SEND' THEN 'EXPRESS' WHEN o.vehicle='Mobil' THEN 'RIDE_CAR' ELSE 'RIDE_BIKE' END";

function summarize(items) {
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  for (const x of items) { dist[x.rating] = (dist[x.rating] || 0) + 1; sum += Number(x.rating); }
  return { count: items.length, avg: items.length ? Math.round(sum / items.length * 100) / 100 : null, dist, items };
}
function rangeOf(u) {
  const to = u.searchParams.get("to") || todayWIB(), from = u.searchParams.get("from") || addDays(to, -29);
  if (!isDay(from) || !isDay(to) || to < from) return { error: "Rentang tanggal tidak valid" };
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 400) return { error: "Rentang terlalu panjang" };
  return { from, to };
}
export async function handleAnalytics(r, p, u, env, user, body) {
  // ---- rating dari customer ----
  const rm = p.match(/^\/api\/orders\/([\w-]+)\/rating$/);
  if (rm && r.method === "POST") {
    if (user.role !== "CUSTOMER") return json({ error: "Rating hanya bisa diberikan oleh customer." }, 403);
    const b = await body(r), rating = Number(b?.rating), comment = typeof b?.comment === "string" ? b.comment.trim().slice(0, 500) : "";
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return json({ error: "Pilih 1 sampai 5 bintang." }, 400);
    const o = await env.DB.prepare("SELECT id,order_code,customer_id,courier_id,status FROM orders WHERE id=?").bind(rm[1]).first();
    if (!o || o.customer_id !== user.id) return json({ error: "Order tidak ditemukan" }, 404);
    if (o.status !== "SUCCESS") return json({ error: "Rating bisa diberikan setelah order selesai." }, 409);
    const exist = await env.DB.prepare("SELECT 1 x FROM order_ratings WHERE order_id=?").bind(o.id).first();
    if (exist) return json({ error: "Order ini sudah diberi rating." }, 409);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO order_ratings(order_id,customer_id,courier_id,rating,comment) VALUES(?,?,?,?,?)").bind(o.id, user.id, o.courier_id, rating, comment || null),
      env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)").bind(uid(), user.id, "ORDER_RATED", "ORDER", o.id, o.order_code + " · " + rating + " bintang")
    ]);
    return json({ ok: true });
  }

  // ---- rating untuk kurir (dirinya sendiri) ----
  if (p === "/api/account/ratings" && r.method === "GET") {
    if (user.role !== "COURIER") return json({ error: "Khusus kurir" }, 403);
    const items = (await env.DB.prepare("SELECT o.order_code,o.type,o.vehicle,rt.rating,rt.comment,rt.created_at,o.customer_name FROM order_ratings rt JOIN orders o ON o.id=rt.order_id WHERE rt.courier_id=? ORDER BY rt.created_at DESC,rt.rowid DESC LIMIT 300").bind(user.id).all()).results || [];
    return json(summarize(items));
  }
  // ---- daftar rating untuk admin (bisa difilter bintang) + unduh CSV ----
  if ((p === "/api/admin/ratings" || p === "/api/admin/ratings/export") && r.method === "GET") {
    if (user.role !== "ADMIN") return json({ error: "Hanya admin" }, 403);
    const q = rangeOf(u); if (q.error) return json({ error: q.error }, 400);
    const star = Number(u.searchParams.get("rating") || 0), lim = p.endsWith("export") ? 5000 : Math.min(200, Number(u.searchParams.get("limit") || 50));
    const courier = u.searchParams.get("courier_id");
    let sql = "SELECT rt.created_at,o.order_code," + SERVICE + " service,o.customer_name,c.name courier_name,rt.rating,rt.comment FROM order_ratings rt JOIN orders o ON o.id=rt.order_id LEFT JOIN users c ON c.id=rt.courier_id WHERE " + DAY + " BETWEEN ? AND ?";
    const args = [q.from, q.to];
    if (star >= 1 && star <= 5) { sql += " AND rt.rating=?"; args.push(star); }
    if (courier) { sql += " AND rt.courier_id=?"; args.push(courier); }
    sql += " ORDER BY rt.created_at DESC,rt.rowid DESC LIMIT " + lim;
    const items = (await env.DB.prepare(sql).bind(...args).all()).results || [];
    if (p.endsWith("export")) {
      const svc = { RIDE_BIKE: "HG Ride Bike", RIDE_CAR: "HG Ride Car", EXPRESS: "HG Express" };
      const esc = v => { const t = String(v ?? ""); return /[",\n;]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
      const wib = t => t ? new Date(Date.parse(String(t).replace(" ", "T") + "Z") + 7 * 3600e3).toISOString().slice(0, 16).replace("T", " ") : "";
      const rows = [["Tanggal rating (WIB)", "No. order", "Layanan", "Customer", "Kurir", "Bintang", "Komentar"], ...items.map(x => [wib(x.created_at), x.order_code, svc[x.service] || x.service, x.customer_name, x.courier_name, x.rating, x.comment])];
      const csv = "﻿" + rows.map(rw => rw.map(esc).join(",")).join("\r\n");
      return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=HGTrans_rating_" + q.from + "_" + q.to + (star ? "_" + star + "bintang" : "") + ".csv", "cache-control": "no-store" } });
    }
    return json({ from: q.from, to: q.to, rating: star || null, items });
  }
  // ---- detail kurir untuk popup dashboard ----
  const cm = p.match(/^\/api\/admin\/couriers\/([\w-]+)\/detail$/);
  if (cm && r.method === "GET") {
    if (user.role !== "ADMIN") return json({ error: "Hanya admin" }, 403);
    const q = rangeOf(u); if (q.error) return json({ error: q.error }, 400);
    const c = await env.DB.prepare("SELECT id,name,phone,courier_vehicle vehicle,deleted_at IS NOT NULL AS deleted,active FROM users WHERE id=? AND role='COURIER'").bind(cm[1]).first();
    if (!c) return json({ error: "Kurir tidak ditemukan" }, 404);
    const [orders, ratings] = await Promise.all([
      env.DB.prepare("SELECT o.id,o.order_code,o.created_at,o.pickup_datetime," + SERVICE + " service,o.status,o.total_payment,o.courier_share,o.customer_name,o.pickup_label,o.destination_label,rt.rating FROM orders o LEFT JOIN order_ratings rt ON rt.order_id=o.id WHERE o.courier_id=? AND " + DAY + " BETWEEN ? AND ? ORDER BY o.created_at DESC LIMIT 300").bind(c.id, q.from, q.to).all(),
      env.DB.prepare("SELECT o.order_code,o.customer_name,rt.rating,rt.comment,rt.created_at FROM order_ratings rt JOIN orders o ON o.id=rt.order_id WHERE rt.courier_id=? AND " + DAY + " BETWEEN ? AND ? ORDER BY rt.created_at DESC,rt.rowid DESC LIMIT 300").bind(c.id, q.from, q.to).all()
    ]);
    const os = orders.results || [], rs = summarize(ratings.results || []);
    const done = os.filter(o => o.status === "SUCCESS");
    return json({ from: q.from, to: q.to, courier: { ...c, deleted: !!c.deleted }, summary: { orders: os.filter(o => o.status !== "CANCEL").length, completed: done.length, cancelled: os.filter(o => o.status === "CANCEL").length, earnings: done.reduce((a, o) => a + Number(o.courier_share || 0), 0), avg: rs.avg, count: rs.count }, orders: os, ratings: rs });
  }

  // ---- data dashboard admin ----
  if (p === "/api/admin/analytics" && r.method === "GET") {
    if (user.role !== "ADMIN") return json({ error: "Hanya admin" }, 403);
    const to = u.searchParams.get("to") || todayWIB(), from = u.searchParams.get("from") || addDays(to, -29);
    if (!isDay(from) || !isDay(to) || to < from) return json({ error: "Rentang tanggal tidak valid" }, 400);
    const span = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
    if (span > 366) return json({ error: "Rentang maksimal 366 hari" }, 400);
    const pTo = addDays(from, -1), pFrom = addDays(from, -span);
    const totalsSql = "SELECT COUNT(*) orders,SUM(CASE WHEN o.status='SUCCESS' THEN 1 ELSE 0 END) completed,SUM(CASE WHEN o.status='CANCEL' THEN 1 ELSE 0 END) cancelled,COALESCE(SUM(CASE WHEN o.status='SUCCESS' THEN o.total_payment ELSE 0 END),0) revenue,COALESCE(SUM(CASE WHEN o.status='SUCCESS' THEN o.company_share ELSE 0 END),0) company_net,COALESCE(SUM(CASE WHEN o.status='SUCCESS' THEN o.courier_share ELSE 0 END),0) courier_payout FROM orders o WHERE " + DAY + " BETWEEN ? AND ?";
    const [totals, prev, bySvc, daily, couriers, rAgg, rDist, rRecent, live] = await Promise.all([
      env.DB.prepare(totalsSql).bind(from, to).first(),
      env.DB.prepare(totalsSql).bind(pFrom, pTo).first(),
      env.DB.prepare("SELECT " + SERVICE + " service,COUNT(*) orders,SUM(CASE WHEN o.status='SUCCESS' THEN 1 ELSE 0 END) completed,SUM(CASE WHEN o.status='CANCEL' THEN 1 ELSE 0 END) cancelled,COALESCE(SUM(CASE WHEN o.status='SUCCESS' THEN o.total_payment ELSE 0 END),0) revenue FROM orders o WHERE " + DAY + " BETWEEN ? AND ? GROUP BY 1").bind(from, to).all(),
      env.DB.prepare("SELECT " + DAY + " day," + SERVICE + " service,COUNT(*) orders,COALESCE(SUM(CASE WHEN o.status='SUCCESS' THEN o.total_payment ELSE 0 END),0) revenue FROM orders o WHERE " + DAY + " BETWEEN ? AND ? AND o.status<>'CANCEL' GROUP BY 1,2 ORDER BY 1").bind(from, to).all(),
      env.DB.prepare("SELECT c.id,c.name,c.courier_vehicle vehicle,c.deleted_at IS NOT NULL AS deleted,COUNT(*) orders,SUM(CASE WHEN o.status='SUCCESS' THEN 1 ELSE 0 END) completed,COALESCE(SUM(CASE WHEN o.status='SUCCESS' THEN o.courier_share ELSE 0 END),0) earnings,(SELECT ROUND(AVG(rt.rating),2) FROM order_ratings rt JOIN orders x ON x.id=rt.order_id WHERE rt.courier_id=c.id AND date(datetime(x.created_at,'+7 hours')) BETWEEN ? AND ?) avg_rating,(SELECT COUNT(*) FROM order_ratings rt JOIN orders x ON x.id=rt.order_id WHERE rt.courier_id=c.id AND date(datetime(x.created_at,'+7 hours')) BETWEEN ? AND ?) rating_count FROM orders o JOIN users c ON c.id=o.courier_id WHERE " + DAY + " BETWEEN ? AND ? AND o.status<>'CANCEL' GROUP BY c.id ORDER BY completed DESC,orders DESC,earnings DESC LIMIT 10").bind(from, to, from, to, from, to).all(),
      env.DB.prepare("SELECT COUNT(*) n,ROUND(AVG(rt.rating),2) avg FROM order_ratings rt JOIN orders o ON o.id=rt.order_id WHERE " + DAY + " BETWEEN ? AND ?").bind(from, to).first(),
      env.DB.prepare("SELECT rt.rating,COUNT(*) n FROM order_ratings rt JOIN orders o ON o.id=rt.order_id WHERE " + DAY + " BETWEEN ? AND ? GROUP BY 1").bind(from, to).all(),
      env.DB.prepare("SELECT o.order_code,rt.rating,rt.comment,rt.created_at,o.customer_name,c.name courier_name FROM order_ratings rt JOIN orders o ON o.id=rt.order_id LEFT JOIN users c ON c.id=rt.courier_id WHERE " + DAY + " BETWEEN ? AND ? ORDER BY rt.created_at DESC,rt.rowid DESC LIMIT 6").bind(from, to).all(),
      env.DB.prepare("SELECT SUM(CASE WHEN status IN ('NEW_ORDER','VERIFIED','RESCHEDULE') THEN 1 ELSE 0 END) need_action,SUM(CASE WHEN status IN ('ON_TRIP','PROCESS') THEN 1 ELSE 0 END) on_trip,SUM(CASE WHEN status IN ('TRIP_COMPLETED','PENDING_PAYMENT') THEN 1 ELSE 0 END) awaiting_payment FROM orders").first()
    ]);
    const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const x of rDist.results || []) dist[x.rating] = Number(x.n);
    const services = ["RIDE_BIKE", "RIDE_CAR", "EXPRESS"].map(s => {
      const row = (bySvc.results || []).find(x => x.service === s) || {};
      return { service: s, orders: Number(row.orders || 0), completed: Number(row.completed || 0), cancelled: Number(row.cancelled || 0), revenue: Number(row.revenue || 0) };
    });
    const num = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, Number(v || 0)]));
    return json({
      from, to, days: span, previous: { from: pFrom, to: pTo, ...num(prev) },
      totals: num(totals), services, live: num(live),
      daily: (daily.results || []).map(x => ({ day: x.day, service: x.service, orders: Number(x.orders), revenue: Number(x.revenue) })),
      top_couriers: (couriers.results || []).map(x => ({ ...x, deleted: !!x.deleted, orders: Number(x.orders), completed: Number(x.completed), earnings: Number(x.earnings), avg_rating: x.avg_rating == null ? null : Number(x.avg_rating), rating_count: Number(x.rating_count || 0) })),
      ratings: { count: Number(rAgg?.n || 0), avg: rAgg?.avg == null ? null : Number(rAgg.avg), dist, recent: rRecent.results || [] }
    });
  }
  return null;
}
