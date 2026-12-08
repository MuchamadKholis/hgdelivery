// Kurir tersedia per tanggal + jenis kendaraan kurir (BIKE / CAR).
// - Admin mengatur kendaraan tiap kurir dan daftar kurir tersedia per tanggal.
// - Customer HG Ride melihat kurir tersedia di tanggal jemput yang kendaraannya sesuai (Bike ↔ Bike, Car ↔ Car).

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const uid = () => crypto.randomUUID();
const isDay = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + "T00:00:00Z"));
export const todayWIB = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
export const vehicleNeeded = v => (v === "Mobil" ? "CAR" : "BIKE");
const VEH_LABEL = { BIKE: "Bike", CAR: "Car" };

// Dipakai saat order dibuat: kurir pilihan customer harus aktif, kendaraannya cocok, dan tersedia di tanggal jemput.
export async function validatePreferredCourier(env, courierId, rideVehicle, pickupDatetime) {
  const day = String(pickupDatetime || "").slice(0, 10);
  if (!isDay(day)) return { error: "Tanggal jemput tidak valid." };
  const need = vehicleNeeded(rideVehicle);
  const row = await env.DB.prepare(
    "SELECT u.id,u.name,u.courier_vehicle FROM users u JOIN courier_availability a ON a.courier_id=u.id AND a.day=? WHERE u.id=? AND u.role='COURIER' AND u.active=1"
  ).bind(day, courierId).first();
  if (!row) return { error: "Kurir pilihan tidak tersedia di tanggal jemput itu. Pilih kurir lain atau biarkan admin yang memilihkan." };
  if (row.courier_vehicle !== need) return { error: "Kurir " + row.name + " membawa " + (VEH_LABEL[row.courier_vehicle] || "kendaraan lain") + ", tidak bisa dipilih untuk HG Ride " + VEH_LABEL[need] + "." };
  return { courier: row };
}

// Dipakai saat admin menugaskan kurir ke order HG Ride.
export function vehicleMismatch(courier, order) {
  if (order.type !== "RIDE") return null;
  const need = vehicleNeeded(order.vehicle);
  if (!courier.courier_vehicle) return "Jenis kendaraan kurir " + courier.name + " belum diatur. Atur dulu di menu Users → Kurir.";
  if (courier.courier_vehicle !== need) return "Kurir " + courier.name + " membawa " + VEH_LABEL[courier.courier_vehicle] + ", tidak bisa ditugaskan ke order HG Ride " + VEH_LABEL[need] + ".";
  return null;
}

export async function handleCouriers(r, p, u, env, user, body) {
  // daftar kurir tersedia untuk form order (semua pengguna yang login)
  if (p === "/api/couriers/available" && r.method === "GET") {
    const day = u.searchParams.get("date") || todayWIB(), veh = u.searchParams.get("vehicle");
    if (!isDay(day)) return json({ error: "Tanggal tidak valid" }, 400);
    if (!["BIKE", "CAR"].includes(veh)) return json({ error: "Jenis kendaraan tidak valid" }, 400);
    try {
      const d = await env.DB.prepare(
        "SELECT u.id,u.name,u.courier_vehicle AS vehicle FROM users u JOIN courier_availability a ON a.courier_id=u.id AND a.day=? WHERE u.role='COURIER' AND u.active=1 AND u.courier_vehicle=? ORDER BY u.name"
      ).bind(day, veh).all();
      return json({ date: day, couriers: d.results || [] });
    } catch (e) {
      console.error("AVAILABLE_COURIERS_FAILED", String(e));
      return json({ date: day, couriers: [] });
    }
  }

  if (p === "/api/admin/availability") {
    if (user.role !== "ADMIN") return json({ error: "Hanya admin" }, 403);
    if (r.method === "GET") {
      const day = u.searchParams.get("date") || todayWIB();
      if (!isDay(day)) return json({ error: "Tanggal tidak valid" }, 400);
      const d = await env.DB.prepare(
        "SELECT u.id,u.name,u.phone,u.courier_vehicle AS vehicle,CASE WHEN a.courier_id IS NULL THEN 0 ELSE 1 END AS available FROM users u LEFT JOIN courier_availability a ON a.courier_id=u.id AND a.day=? WHERE u.role='COURIER' AND u.active=1 ORDER BY u.name"
      ).bind(day).all();
      return json({ date: day, today: todayWIB(), couriers: d.results || [] });
    }
    if (r.method === "PUT") {
      const b = await body(r);
      if (!b || !isDay(b.date) || !Array.isArray(b.courier_ids)) return json({ error: "Data tidak valid" }, 400);
      if (b.date < todayWIB()) return json({ error: "Tanggal yang sudah lewat tidak bisa diubah." }, 400);
      const ids = [...new Set(b.courier_ids.map(String))].slice(0, 300);
      if (ids.length) {
        const ph = ids.map(() => "?").join(",");
        const ok = await env.DB.prepare("SELECT id,courier_vehicle FROM users WHERE role='COURIER' AND active=1 AND id IN (" + ph + ")").bind(...ids).all();
        const rows = ok.results || [];
        if (rows.length !== ids.length) return json({ error: "Ada kurir yang tidak valid atau sudah nonaktif. Muat ulang halaman." }, 400);
        if (rows.some(x => !x.courier_vehicle)) return json({ error: "Atur dulu jenis kendaraan (Bike/Car) semua kurir yang dipilih di menu Users → Kurir." }, 400);
      }
      await env.DB.batch([
        env.DB.prepare("DELETE FROM courier_availability WHERE day=?").bind(b.date),
        ...ids.map(id => env.DB.prepare("INSERT INTO courier_availability(day,courier_id,set_by) VALUES(?,?,?)").bind(b.date, id, user.id)),
        env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)").bind(uid(), user.id, "COURIER_AVAILABILITY_SET", "AVAILABILITY", b.date, ids.length + " kurir tersedia")
      ]);
      return json({ ok: true, date: b.date, count: ids.length });
    }
    return json({ error: "Metode tidak didukung" }, 405);
  }

  const vm = p.match(/^\/api\/admin\/users\/([\w-]+)\/vehicle$/);
  if (vm && r.method === "PATCH") {
    if (user.role !== "ADMIN") return json({ error: "Hanya admin" }, 403);
    const b = await body(r);
    if (!["BIKE", "CAR"].includes(b?.vehicle)) return json({ error: "Pilih Bike atau Car" }, 400);
    const t = await env.DB.prepare("SELECT id,name,role FROM users WHERE id=?").bind(vm[1]).first();
    if (!t) return json({ error: "Pengguna tidak ditemukan" }, 404);
    if (t.role !== "COURIER") return json({ error: "Jenis kendaraan hanya untuk akun kurir" }, 400);
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET courier_vehicle=? WHERE id=?").bind(b.vehicle, t.id),
      env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)").bind(uid(), user.id, "COURIER_VEHICLE_SET", "USER", t.id, t.name + " → " + VEH_LABEL[b.vehicle])
    ]);
    return json({ ok: true });
  }
  return null;
}
