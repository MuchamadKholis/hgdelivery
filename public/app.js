const $=s=>document.querySelector(s);let me=null;let publicPricing={};const maps={};const defaults={pickup:[-6.3422,106.7383],destination:[-6.2966,106.7124]};
async function api(path,opt={}){if(opt.method&&opt.method!=="GET"&&typeof _shared!=="undefined")_shared.clear();const r=await fetch(path,{...opt,credentials:"same-origin",headers:{"content-type":"application/json",...(opt.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok){const e=Error(d.error||"Permintaan gagal");e.diagnostic=d.diagnostic;throw e}return d}
async function loadPresetOptions(){try{const d=await api("/api/presets"),locations=d.locations||[];["pickup","destination"].forEach(key=>{const sel=$("#"+key+"Preset");if(!sel)return;sel.hidden=!locations.length;sel.replaceChildren(new Option("★ Lokasi tersimpan…",""));locations.forEach(loc=>sel.add(new Option(loc.name,loc.id)));sel.onchange=()=>{const loc=locations.find(x=>x.id===sel.value);sel.value="";if(!loc)return;pilihLokasi(key,{name:loc.name,display_name:loc.address,lat:loc.lat,lon:loc.lng})}})}catch{}}
function start(user){me=user;$("#login").hidden=true;$("#app").hidden=false;document.querySelectorAll("#app > section").forEach(s=>s.hidden=s.id!=="dashboard");document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.tab==="dashboard"));$("#welcomeName").textContent=user.name;$("#userbar").textContent=({ADMIN:"Admin",COURIER:"Kurir",CUSTOMER:"Customer"})[user.role]||user.role;$("#logout").hidden=false;$("#welcomeDate").textContent=new Date().toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long"}).toUpperCase();$("#profileName").value=user.name||"";$("#profilePhone").value=user.phone||"";$("#profileEmail").value=user.email||"";renderAccount();document.querySelectorAll(".admin-only").forEach(x=>x.hidden=user.role!=="ADMIN");setupHistoryLabels(user);$("#customerNameInput").value=user.name||"";$("#customerPhoneInput").value=user.phone||"";$("#customerEmailInput").value=user.email||"";if(user.role==="COURIER"){document.querySelector('[data-tab="new"]').hidden=true;$("#new").hidden=true;}setDefaultOrderDates();const dt=new Date(Date.now()+15*60000);dt.setMinutes(dt.getMinutes()-dt.getTimezoneOffset());$("#pickupDateTimeInput").value=dt.toISOString().slice(0,16);updateFare();loadAvailableCouriers();initMaps();loadPresetOptions();loadOrders();loadPublicPricing();loadRoleDashboard();if(user.role==="ADMIN"){applyPricingAccess();loadDashboard();loadPricing()}notifStart()}
function setupHistoryLabels(user){
 const admin=user.role==="ADMIN",tab=document.querySelector('[data-tab="orders"]');
 if(tab)tab.lastChild.textContent=admin?"Orders":"History";
 $("#ordersTitle").textContent=admin?"Orders":"History";
 $("#ordersSub").textContent=admin?"Pantau status pesanan dan tindak lanjuti order.":user.role==="COURIER"?"Tugas yang sedang berjalan dan yang sudah selesai.":"Order yang sedang berjalan dan yang sudah selesai. Beri rating untuk order yang selesai.";
 const v=document.querySelector(".admin-order-views");if(!v)return;
 if(!admin){v.classList.remove("admin-only");v.hidden=false;const all=v.querySelector('[data-order-view="ALL"]');if(all)all.hidden=true;v.querySelector('[data-order-view="ACTIVE"]').textContent="Aktif";v.querySelector('[data-order-view="HISTORY"]').textContent="Selesai";
  if(adminOrderView==="ALL")adminOrderView="ACTIVE";v.querySelectorAll("[data-order-view]").forEach(x=>x.classList.toggle("active",x.dataset.orderView===adminOrderView))}
}
function goHistory(view){adminOrderView=view;ordersPage=1;document.querySelectorAll("[data-order-view]").forEach(x=>x.classList.toggle("active",x.dataset.orderView===view));document.querySelector('[data-tab="orders"]')?.click()}
const COURIER_DONE=["TRIP_COMPLETED","PENDING_PAYMENT","SUCCESS","CANCEL"];
function isActiveFor(o,role){return role==="COURIER"?!COURIER_DONE.includes(o.status):!["SUCCESS","CANCEL"].includes(o.status)}
async function loadRoleDashboard(){
 const root=$("#roleDashboard"),history=$("#roleHistory");if(!root||me?.role==="ADMIN"){if(root)root.hidden=true;if(history)history.hidden=true;return}
 root.hidden=false;if(history)history.hidden=true;root.className="role-dash";
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const courier=me.role==="COURIER";
 try{
  const [d,ratings]=await Promise.all([apiShared("/api/orders"),courier?api("/api/account/ratings").catch(()=>null):Promise.resolve(null)]);
  const orders=d.orders||[],active=orders.filter(o=>isActiveFor(o,me.role)),done=orders.filter(o=>courier?COURIER_DONE.slice(0,3).includes(o.status):o.status==="SUCCESS");
  const month=todayWIB().slice(0,7),inMonth=o=>String(o.created_at||"").slice(0,7)===month;
  root.replaceChildren();
  // hero
  const hero=el("section","role-hero"),ht=el("div");
  if(courier){const today=active.filter(o=>String(o.pickup_datetime||"").slice(0,10)===todayWIB()).length;ht.append(el("small",null,tanggalID(todayWIB())),el("h2",null,active.length?active.length+" tugas aktif":"Belum ada tugas aktif"),el("p",null,active.length?(today?today+" jadwal jemput hari ini. ":"")+"Unggah foto bukti setelah setiap trip selesai.":"Tugas baru akan muncul di sini setelah admin menugaskanmu."));hero.append(ht);if(active.length){const go=el("button","primary","Lihat tugas");go.type="button";go.onclick=()=>goHistory("ACTIVE");hero.append(go)}}
  else{ht.append(el("small",null,"Halo, "+(me.name||"").split(" ")[0]),el("h2",null,"Mau pesan apa hari ini?"),el("p",null,"Antar orang dengan HG Ride atau kirim barang dengan HG Express."));const acts=el("div","hero-acts");[["RIDE","🛵 HG Ride"],["SEND","📦 HG Express"]].forEach(([t,lbl])=>{const b=el("button",t==="RIDE"?"primary":"secondary",lbl);b.type="button";b.onclick=()=>{document.querySelector('[data-tab="new"]')?.click();document.querySelector('[data-service="'+t+'"]')?.click()};acts.append(b)});hero.append(ht,acts)}
  root.append(hero);
  // KPI
  const kp=el("div","role-kpis");const tile=(label,value,note,onclick)=>{const c=el(onclick?"button":"article","role-kpi"+(onclick?" clickable":""));if(onclick){c.type="button";c.onclick=onclick}c.append(el("small",null,label),el("strong",null,value));if(note)c.append(el("span",null,note));kp.append(c)};
  if(courier){const earnM=done.filter(inMonth).reduce((a,o)=>a+Number(o.courier_share||0),0);tile("Tugas aktif",fmtN(active.length),"lihat di History",()=>goHistory("ACTIVE"));tile("Selesai bulan ini",fmtN(done.filter(inMonth).length),fmtN(done.length)+" total selesai",()=>goHistory("HISTORY"));tile("Pendapatan bulan ini",rupiah(earnM),"total "+rupiah(done.reduce((a,o)=>a+Number(o.courier_share||0),0)));tile("Rating kamu",ratings?.count?Number(ratings.avg).toLocaleString("id-ID",{maximumFractionDigits:1})+" ★":"—",ratings?.count?fmtN(ratings.count)+" ulasan":"belum ada ulasan")}
  else{const unrated=done.filter(o=>!o.rating);tile("Order aktif",fmtN(active.length),"lihat di History",()=>goHistory("ACTIVE"));tile("Order selesai",fmtN(done.length),fmtN(done.filter(inMonth).length)+" bulan ini",()=>goHistory("HISTORY"));tile("Total pembayaran",rupiah(done.reduce((a,o)=>a+Number(o.total_payment||o.price||0),0)),"order yang sudah lunas");tile("Belum dinilai",fmtN(unrated.length),unrated.length?"beri rating sekarang":"semua sudah dinilai 👍",unrated.length?()=>goHistory("HISTORY"):null)}
  root.append(kp);
  // order aktif
  const grid=el("div","role-grid");const act=el("section","dash-card");const ah=el("div","dash-card-head");ah.append(el("h3",null,courier?"Tugas aktif":"Order aktif"));if(active.length){const all=el("button","link-btn","Lihat semua");all.type="button";all.onclick=()=>goHistory("ACTIVE");ah.append(all)}act.append(ah);
  if(!active.length)act.append(el("p","muted",courier?"Tidak ada tugas yang sedang berjalan.":"Tidak ada order yang sedang berjalan."));
  active.slice(0,4).forEach(o=>{const it=el("article","mini-order");const top=el("div","mini-top");top.append(el("b",null,o.order_code),el("span","pill status-"+String(o.status).toLowerCase(),STATUS_LABEL[o.status]||o.status));it.append(top,el("small","muted",serviceName(o)+" · "+String(o.pickup_datetime||"").replace("T"," ")),addrLine(o,"mini-route"),orderTimeline(o));if(courier&&o.status==="ON_TRIP"){const acts=el("div","mini-acts");acts.append(navLinks(o));const up=el("button","primary compact","📷 Unggah bukti");up.type="button";up.onclick=e=>{e.stopPropagation();openProofDialog(o)};acts.append(up);it.append(acts)}it.onclick=()=>goHistory("ACTIVE");act.append(it)});
  grid.append(act);
  // panel kanan
  if(courier)grid.append(courierRatingCard(ratings));
  else{const unrated=done.filter(o=>!o.rating);const rc=el("section","dash-card");rc.append(el("h3",null,"Beri rating"));if(!unrated.length)rc.append(el("p","muted",done.length?"Terima kasih! Semua order selesai sudah kamu nilai.":"Order yang sudah selesai akan muncul di sini untuk dinilai."));unrated.slice(0,3).forEach(o=>{const it=el("article","mini-order");it.append(el("b",null,o.order_code),el("small","muted",serviceName(o)+(o.courier_name?" · kurir "+o.courier_name:"")),ratingBlock(o));rc.append(it)});if(unrated.length>3){const more=el("button","link-btn","Lihat "+(unrated.length-3)+" lainnya di History");more.type="button";more.onclick=()=>goHistory("HISTORY");rc.append(more)}grid.append(rc)}
  root.append(grid);
  if(!courier){NOTIF.alerts.unrated=done.filter(o=>!o.rating).length;notifRender()}
  promptPendingRating(orders);
 }catch(e){root.textContent="Ringkasan akun belum dapat dimuat."}
}
function ratingList(container,items,filterBar,showCourier){
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 container.replaceChildren();if(!items.length){container.append(el("p","muted","Tidak ada ulasan untuk filter ini."));return}
 items.forEach(x=>{const it=el("article","review");const h=el("div","review-head");h.append(el("span","rating-stars",stars(x.rating)),el("small","muted",x.order_code+(showCourier&&x.courier_name?" · kurir "+x.courier_name:"")));it.append(h,tagPills(x.tags));if(x.comment)it.append(el("p",null,"“"+x.comment+"”"));it.append(el("small","muted",(x.customer_name||"Customer")+(x.created_at?" · "+new Date(String(x.created_at).replace(" ","T")+"Z").toLocaleDateString("id-ID",{day:"numeric",month:"short",year:"numeric"}):"")));container.append(it)});
}
function starFilter(dist,count,onPick){
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const wrap=el("div"),rows=el("div","rating-dist"),chips=el("div","star-chips"),mx=Math.max(1,...Object.values(dist));let cur=0;
 const sync=()=>{rows.querySelectorAll(".dist-row").forEach(r=>r.classList.toggle("on",Number(r.dataset.star)===cur));rows.classList.toggle("filtered",!!cur);chips.querySelectorAll("button").forEach(b=>b.classList.toggle("active",Number(b.dataset.star)===cur))};
 const pick=k=>{cur=cur===k?0:k;sync();onPick(cur)};
 [5,4,3,2,1].forEach(k=>{const n=dist[k]||0;const r=el("button","dist-row");r.type="button";r.dataset.star=k;const bar=el("div","dist-bar");const fill=el("i");fill.style.width=(n/mx*100)+"%";bar.append(fill);r.append(el("span",null,k+" ★"),bar,el("b",null,fmtN(n)));r.title="Tampilkan ulasan "+k+" bintang ("+n+")";r.onclick=()=>pick(k);rows.append(r)});
 [[0,"Semua"],[5,"5 ★"],[4,"4 ★"],[3,"3 ★"],[2,"2 ★"],[1,"1 ★"]].forEach(([k,t])=>{const b=el("button",k===0?"active":"",t);b.type="button";b.dataset.star=k;b.onclick=()=>{cur=k;sync();onPick(cur)};chips.append(b)});
 wrap.append(rows,chips);return wrap;
}
function courierRatingCard(r){
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const card=el("section","dash-card");card.append(el("h3",null,"Rating dari customer"));
 if(!r||!r.count){card.append(el("p","muted","Belum ada rating. Rating muncul di sini setelah customer menilai order yang kamu selesaikan."));return card}
 const big=el("div","rating-big");big.append(el("strong",null,Number(r.avg).toLocaleString("id-ID",{maximumFractionDigits:1})),el("span","rating-stars",stars(r.avg)),el("small","muted",fmtN(r.count)+" ulasan"));card.append(big,tagSummary(r.tags));
 const list=el("div","reviews");card.append(starFilter(r.dist,r.count,k=>ratingList(list,k?r.items.filter(x=>x.rating===k):r.items)),el("h4",null,"Ulasan"),list);ratingList(list,r.items);
 return card;
}
async function openCourierDetail(id,from,to){
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const dlg=el("dialog","qris-dialog courier-dialog");const body=el("div","courier-body","Memuat data kurir…");const close=el("button","ghost compact dlg-close","✕");close.type="button";close.setAttribute("aria-label","Tutup");close.onclick=()=>dlg.close();
 dlg.append(close,body);document.body.append(dlg);dlg.addEventListener("close",()=>dlg.remove(),{once:true});dlg.addEventListener("click",e=>{if(e.target===dlg)dlg.close()});dlg.showModal();
 let d;try{d=await api("/api/admin/couriers/"+encodeURIComponent(id)+"/detail?from="+from+"&to="+to)}catch(e){body.textContent=e.message;return}
 body.replaceChildren();const c=d.courier,S=d.summary;
 const head=el("div","courier-head");head.append(el("h3",null,c.name),el("small","muted",[c.vehicle?COURIER_VEH[c.vehicle]:"Kendaraan ?",c.phone,c.deleted?"akun dihapus":"",tglRange(d.from,d.to)].filter(Boolean).join(" · ")));
 const kp=el("div","courier-kpis");[["Order",fmtN(S.orders)],["Selesai",fmtN(S.completed)],["Pendapatan",rupiah(S.earnings)],["Rating",S.count?Number(S.avg).toLocaleString("id-ID",{maximumFractionDigits:1})+" ★ ("+S.count+")":"—"]].forEach(([l,v])=>{const k=el("div");k.append(el("small",null,l),el("b",null,v));kp.append(k)});
 const tabs=el("div","segmented courier-tabs"),pane=el("div","courier-pane");
 const svcName={RIDE_BIKE:"HG Ride Bike",RIDE_CAR:"HG Ride Car",EXPRESS:"HG Express"};
 const showOrders=()=>{pane.replaceChildren();if(!d.orders.length){pane.append(el("p","muted","Tidak ada order di periode ini."));return}const t=el("div","table-wrap");t.innerHTML="<table class='courier-orders'><thead><tr><th>No. order</th><th>Tanggal</th><th>Layanan</th><th>Customer</th><th>Status</th><th>Pendapatan</th><th>Rating</th></tr></thead><tbody></tbody></table>";const tb=t.querySelector("tbody");d.orders.forEach(o=>{const tr=document.createElement("tr");[o.order_code,new Date(String(o.created_at).replace(" ","T")+"Z").toLocaleDateString("id-ID",{day:"numeric",month:"short"}),svcName[o.service]||o.service,o.customer_name||"-",STATUS_LABEL[o.status]||o.status,o.status==="SUCCESS"?rupiah(o.courier_share):"—",o.rating?stars(o.rating):"—"].forEach((v,i)=>{const td=document.createElement("td");td.textContent=v;if(i===6&&o.rating)td.className="rating-stars small";tr.append(td)});tb.append(tr)});pane.append(t)};
 const showRatings=()=>{pane.replaceChildren();const R=d.ratings;if(!R.count){pane.append(el("p","muted","Belum ada rating di periode ini."));return}pane.append(tagSummary(R.tags));const list=el("div","reviews");pane.append(starFilter(R.dist,R.count,k=>ratingList(list,k?R.items.filter(x=>x.rating===k):R.items)),list);ratingList(list,R.items)};
 [["Order ("+d.orders.length+")",showOrders],["Rating ("+d.ratings.count+")",showRatings]].forEach(([t,fn],i)=>{const b=el("button",i===0?"active":"",t);b.type="button";b.onclick=()=>{tabs.querySelectorAll("button").forEach(x=>x.classList.toggle("active",x===b));fn()};tabs.append(b)});
 body.append(head,kp,tabs,pane);showOrders();
}
async function exportOrders(){
 const msg=$("#exportMessage");msg.textContent="Menyiapkan file…";
 const from=$("#filterDateFrom").value,to=$("#filterDateTo").value,service=$("#filterService").value,status=$("#filterStatus").value;
 const params=new URLSearchParams();if(from)params.set("from",from);if(to)params.set("to",to);if(service!=="ALL")params.set("type",service);if(status!=="ALL")params.set("status",status);
 try{const res=await fetch("/api/admin/orders/export?"+params.toString(),{credentials:"same-origin"});if(!res.ok){const data=await res.json().catch(()=>({}));throw Error(data.error||"Export gagal")}
 const blob=await res.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="HGTrans_Orders_"+(from||"all")+"_"+(to||"all")+".csv";document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);msg.textContent="Export berhasil diunduh.";
 }catch(e){msg.textContent=e.message}
}
async function loadDashboard(){renderAvailabilityBanner();renderAdminDashboard();return;const root=$("#dashboardMetrics");try{const d=await api("/api/admin/dashboard"),m=d.metrics;root.replaceChildren();const items=[["Total order",m.total_orders],["Perlu ditinjau",m.waiting_orders],["Sedang berjalan",m.active_orders],["Selesai",m.completed_orders],["Kurir aktif",m.active_couriers],["Customer aktif",m.active_customers],["Total pendapatan",rupiah(m.total_revenue)],["Bayar kurir",rupiah(m.courier_payout)],["Bersih perusahaan",rupiah(m.company_net)]];items.forEach(([label,value])=>{const card=document.createElement("div");card.className="metric";const name=document.createElement("small");name.textContent=label;const number=document.createElement("strong");number.textContent=typeof value==="number"?value.toLocaleString("id-ID"):String(value??"0");card.append(name,number);root.append(card)})}catch(e){root.textContent="Ringkasan dashboard belum dapat dimuat: "+e.message}}
let activePin="pickup";

/* ---------- penyedia peta: Google Maps (jika key tersedia) atau OpenStreetMap/Leaflet ---------- */
let mapProvider="osm";
const PIN_COLOR={pickup:"#1f6b4f",destination:"#e8590c"};
function loadGoogleMaps(key){return new Promise((resolve,reject)=>{const cb="__hgGmapsReady";const t=setTimeout(()=>reject(new Error("timeout")),9000);window[cb]=()=>{clearTimeout(t);resolve()};window.gm_authFailure=()=>{console.error("Google Maps key ditolak (cek API yang aktif, billing, dan batasan domain). Beralih ke OpenStreetMap.");fallbackToOsm()};const s=document.createElement("script");s.src="https://maps.googleapis.com/maps/api/js?key="+encodeURIComponent(key)+"&v=weekly&libraries=places&language=id&region=ID&loading=async&callback="+cb;s.async=true;s.onerror=()=>{clearTimeout(t);reject(new Error("load"))};document.head.append(s)})}
let mapForceOsm=false;
async function fallbackToOsm(){if(mapProvider!=="google"&&maps.map)return;mapForceOsm=true;mapProvider="osm";document.body.classList.remove("gmaps");setAttribution();$("#map")?.replaceChildren();maps.map=null;maps.markers={};maps.loading=null;routeLine=null;await initMaps();["pickup","destination"].forEach(k=>{if(hasPoint(k))ensureMarker(k,Number($("#"+k+"Lat").value),Number($("#"+k+"Lng").value))});if(hasPoint("pickup")&&hasPoint("destination"))scheduleRouteEstimate()}
async function pickMapProvider(){if(mapForceOsm||typeof api!=="function")return;try{const c=await api("/api/config/maps");if(c.provider==="google"&&c.browser_key){await loadGoogleMaps(c.browser_key);if(window.google?.maps?.Map){mapProvider="google";document.body.classList.add("gmaps");setAttribution();return}}}catch(e){console.warn("Google Maps tidak dipakai:",e.message)}mapProvider="osm";setAttribution()}
function setAttribution(){const el=$("#mapAttribution");if(!el)return;if(mapProvider==="google")el.textContent="Peta, pencarian alamat & rute: Google Maps";else el.innerHTML='Pencarian alamat: <a href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a> · Peta © OpenStreetMap'}
const MapLib={
 map(id){
  if(mapProvider!=="google"){return L.map(id,{zoomControl:true})}
  const g=google.maps,gm=new g.Map(document.getElementById(id),{center:{lat:-6.22,lng:106.78},zoom:11,mapTypeControl:false,streetViewControl:false,fullscreenControl:false,clickableIcons:false,gestureHandling:"greedy"});
  return{gm,setView([lat,lng],z){gm.setCenter({lat,lng});if(z)gm.setZoom(z);return this},getZoom(){return gm.getZoom()||11},getCenter(){const c=gm.getCenter();return{lat:c.lat(),lng:c.lng()}},invalidateSize(){g.event.trigger(gm,"resize")},fitBounds(b,o){gm.fitBounds(b,o?.padding?.[0]??36)},removeLayer(l){l.remove()},on(ev,fn){if(ev==="click")gm.addListener("click",e=>fn({latlng:{lat:e.latLng.lat(),lng:e.latLng.lng()}}));return this}};
 },
 tiles(map){if(mapProvider!=="google")L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(map)},
 marker(key,lat,lng,onDrag,map){
  if(mapProvider!=="google"){const m=L.marker([lat,lng],{draggable:true,icon:pinIcon(key)}).addTo(map);m.on("dragend",()=>{const p=m.getLatLng();onDrag(p.lat,p.lng)});return m}
  const g=google.maps,{W,svg}=pinSvg(key);
  const m=new g.Marker({position:{lat,lng},map:map.gm,draggable:true,title:key==="pickup"?"Titik jemput":"Titik tujuan",icon:{url:"data:image/svg+xml;charset=UTF-8,"+encodeURIComponent(svg),scaledSize:new g.Size(W,42),anchor:new g.Point(W/2,40)}});
  m.addListener("dragend",()=>{const p=m.getPosition();onDrag(p.lat(),p.lng())});
  return{getLatLng(){const p=m.getPosition();return{lat:p.lat(),lng:p.lng()}},setLatLng([a,b]){m.setPosition({lat:a,lng:b})},remove(){m.setMap(null)}};
 },
 route(geometry,map){
  if(mapProvider!=="google"){const l=L.geoJSON(geometry,{style:{color:"#1f6b4f",weight:5,opacity:.9}});l.addTo(map);return l}
  const g=google.maps,path=(geometry?.coordinates||[]).map(([lng,lat])=>({lat,lng})),bounds=new g.LatLngBounds();path.forEach(p=>bounds.extend(p));
  const line=new g.Polyline({path,map:map.gm,strokeColor:"#1f6b4f",strokeWeight:5,strokeOpacity:.9});
  return{getBounds(){return bounds},remove(){line.setMap(null)}};
 }
};
async function googleSuggest(key,q){
 const st=searchState[key],{AutocompleteSuggestion,AutocompleteSessionToken}=await google.maps.importLibrary("places");
 if(!st.token)st.token=new AutocompleteSessionToken();
 const c=maps.map?.getCenter?.()||{lat:-6.22,lng:106.78};
 const {suggestions}=await AutocompleteSuggestion.fetchAutocompleteSuggestions({input:q,sessionToken:st.token,includedRegionCodes:["id"],language:"id",region:"id",locationBias:{center:c,radius:50000}});
 return(suggestions||[]).filter(s=>s.placePrediction).slice(0,6).map(s=>{const p=s.placePrediction;return{source:"Google",name:p.mainText?.text||p.text.text,address:p.secondaryText?.text||"",display_name:p.text.text,_pred:p}});
}
async function resolveGooglePlace(key,item){
 const place=item._pred.toPlace();await place.fetchFields({fields:["location","formattedAddress","displayName"]});searchState[key].token=null;
 return{...item,lat:place.location.lat(),lon:place.location.lng(),display_name:place.formattedAddress||item.display_name,name:place.displayName||item.name};
}
function pinSvg(key){const color=key==="pickup"?"#1f6b4f":"#e8590c",label=key==="pickup"?"Start":"Destination",W=key==="pickup"?64:104;return{W,svg:'<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="42" viewBox="0 0 '+W+' 42"><rect x="1.5" y="1.5" width="'+(W-3)+'" height="27" rx="13.5" fill="'+color+'" stroke="#fff" stroke-width="3"/><path d="M'+(W/2-7)+' 27 L'+(W/2)+' 39 L'+(W/2+7)+' 27 Z" fill="'+color+'" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/><rect x="'+(W/2-8)+'" y="24" width="16" height="4" fill="'+color+'"/><text x="'+(W/2)+'" y="19.5" text-anchor="middle" font-family="Arial,sans-serif" font-size="12.5" font-weight="700" fill="#fff">'+label+'</text></svg>'}}
const pinIcon=k=>{const {W,svg}=pinSvg(k);return L.divIcon({className:"hg-pin2",iconSize:[W,42],iconAnchor:[W/2,40],popupAnchor:[0,-38],html:'<img alt="" draggable="false" width="'+W+'" height="42" style="display:block;filter:drop-shadow(0 2px 3px rgba(0,0,0,.3))" src="data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(svg)+'">'})};
async function initMaps(){if(maps.map){maps.map.invalidateSize();return}if(maps.loading)return maps.loading;maps.loading=pickMapProvider();await maps.loading;const map=MapLib.map("map").setView([-6.22,106.78],11);MapLib.tiles(map);maps.map=map;maps.markers={};map.on("click",e=>setPoint(activePin,e.latlng.lat,e.latlng.lng,true));document.querySelectorAll("[data-pin-target]").forEach(b=>b.onclick=()=>setActivePin(b.dataset.pinTarget,true));$("#mapFullscreen")?.addEventListener("click",async()=>{const el=$("#map");if(!el)return;try{if(!document.fullscreenElement)await el.requestFullscreen();else await document.exitFullscreen()}catch{el.classList.toggle("map-fullscreen-fallback")}setTimeout(()=>map.invalidateSize(),120)});document.addEventListener("fullscreenchange",()=>setTimeout(()=>map.invalidateSize(),120))}
function setActivePin(key,focus){activePin=key;document.querySelectorAll("[data-pin-target]").forEach(x=>x.classList.toggle("active",x.dataset.pinTarget===key));document.querySelectorAll(".location-block").forEach(x=>x.classList.toggle("active",x.dataset.loc===key));const m=maps.markers?.[key];if(focus&&m)maps.map.setView(m.getLatLng(),Math.max(maps.map.getZoom(),16))}
function ensureMarker(key,lat,lng){if(!maps.map)return null;let m=maps.markers[key];if(!m){m=MapLib.marker(key,lat,lng,(a,b)=>setPoint(key,a,b,true),maps.map);maps.markers[key]=m}else m.setLatLng([lat,lng]);return m}
function hasPoint(key){return $("#"+key+"Lat").value!==""&&Number.isFinite(Number($("#"+key+"Lat").value))}
async function reverse(lat,lng){try{const d=await api("/api/geocode/reverse?lat="+encodeURIComponent(lat)+"&lon="+encodeURIComponent(lng));return d.display_name||lat.toFixed(6)+", "+lng.toFixed(6)}catch{return lat.toFixed(6)+", "+lng.toFixed(6)}}
async function setPoint(key,lat,lng,rev){routeQuoteId="";ensureMarker(key,lat,lng);$("#"+key+"Lat").value=lat;$("#"+key+"Lng").value=lng;$("#"+key+"Label").closest(".location-block")?.classList.add("filled");if(rev){$("#"+key+"Label").value="Mencari alamat titik…";$("#"+key+"Label").value=await reverse(lat,lng)}if(key==="pickup"&&!hasPoint("destination"))setActivePin("destination");if(hasPoint("pickup")&&hasPoint("destination"))scheduleRouteEstimate();else maps.map?.setView([lat,lng],Math.max(maps.map.getZoom(),15))}
const searchState={pickup:{seq:0,timer:null,items:[],idx:-1},destination:{seq:0,timer:null,items:[],idx:-1}};
const isLinkOrCoord=q=>/https?:\/\//i.test(q)||/^\s*\(?-?\d{1,2}\.\d+\s*[, ]\s*-?\d{1,3}\.\d+\)?\s*$/.test(q);
function resultsBox(key){return $("#"+key+"Results")}
function closeResults(key){const box=resultsBox(key);box.hidden=true;box.replaceChildren();$("#"+key+"Search").setAttribute("aria-expanded","false");searchState[key].items=[];searchState[key].idx=-1}
function showMessage(key,text,cls){const box=resultsBox(key);box.replaceChildren();const p=document.createElement("div");p.className="results-msg "+(cls||"");p.textContent=text;box.append(p);box.hidden=false}
async function pilihLokasi(key,item){if(item._pred&&item.lat==null){showMessage(key,"Mengambil titik lokasi…","loading");try{item=await resolveGooglePlace(key,item)}catch(e){showMessage(key,"Gagal mengambil titik dari Google. Coba lagi atau ketuk titik di peta.","warn");return}}const lat=Number(item.lat),lng=Number(item.lon);if(!Number.isFinite(lat)||!Number.isFinite(lng))return;closeResults(key);$("#"+key+"Search").value=item.name||"";setPoint(key,lat,lng,false);$("#"+key+"Label").value=item.display_name||item.name||"";maps.map?.setView([lat,lng],17)}
function renderResults(key,rows,info){const box=resultsBox(key),st=searchState[key];box.replaceChildren();st.items=rows;st.idx=-1;const icons={"Tersimpan":"★","Riwayat":"↺","Google Maps":"⌖","Koordinat":"⌖","Google":"📍"};rows.forEach((item,i)=>{const b=document.createElement("button");b.type="button";b.className="result";b.setAttribute("role","option");b.id=key+"-opt-"+i;const ic=document.createElement("span");ic.className="result-icon";ic.textContent=icons[item.source]||"⌾";const tx=document.createElement("span");tx.className="result-text";const nm=document.createElement("b");nm.textContent=item.name||item.display_name;const ad=document.createElement("small");ad.textContent=item.address&&item.address!==item.name?item.address:"";tx.append(nm,ad);b.append(ic,tx);if(item.source==="Tersimpan"||item.source==="Riwayat"){const tag=document.createElement("em");tag.className="result-tag";tag.textContent=item.source;b.append(tag)}else if(item.approx){const tag=document.createElement("em");tag.className="result-tag warn";tag.textContent="Perkiraan";b.append(tag)}b.onmousedown=e=>e.preventDefault();b.onclick=()=>pilihLokasi(key,item);box.append(b)});if(info){const p=document.createElement("div");p.className="results-msg small";p.textContent=info;box.append(p)}box.hidden=false;$("#"+key+"Search").setAttribute("aria-expanded","true")}
async function searchPlace(key,mode){const input=$("#"+key+"Search"),q=input.value.trim(),st=searchState[key];clearTimeout(st.timer);if(q.length<3){if(mode==="full")showMessage(key,"Ketik minimal 3 huruf alamat atau nama tempat.");else closeResults(key);return}const seq=++st.seq;const link=isLinkOrCoord(q)&&/https?:\/\//i.test(q);showMessage(key,link?"Membaca link Google Maps…":"Mencari…","loading");if(mapProvider==="google"&&!isLinkOrCoord(q)){try{const loc=await api("/api/geocode/search?local=1&q="+encodeURIComponent(q)).catch(()=>({results:[]}));if(seq!==st.seq)return;const lokal=loc.results||[];if(mode!=="full"&&lokal.length>=3){renderResults(key,lokal.slice(0,6),"Tidak ada yang cocok? Tekan Enter untuk mencari di Google.");return}const g=await googleSuggest(key,q);if(seq!==st.seq)return;const rows=lokal.slice(0,4).concat(g);if(rows.length){renderResults(key,rows,g.length?"Hasil alamat dari Google":"");return}showMessage(key,"Alamat belum ketemu. Coba nama jalan + kecamatan, tempel link Google Maps, atau ketuk titiknya di peta.","warn");return}catch(e){console.warn("Google Places gagal, pakai pencarian cadangan:",e.message);if(seq!==st.seq)return}}try{const d=await api(link?"/api/geocode/resolve?input="+encodeURIComponent(q):"/api/geocode/search?mode="+(mode==="full"?"full":"auto")+"&q="+encodeURIComponent(q));if(seq!==st.seq)return;const rows=d.results||[];if(rows.length===1&&(link||rows[0].source==="Koordinat")){pilihLokasi(key,rows[0]);return}if(!rows.length){if(d.status==="limit")showMessage(key,d.error,"warn");else if(d.status==="provider_error")showMessage(key,"Layanan peta sedang sibuk. Coba lagi sebentar, pilih lokasi tersimpan, atau ketuk titik di peta.","warn");else if(mode!=="full")showMessage(key,"Belum ketemu. Tekan Enter untuk pencarian lengkap.");else showMessage(key,d.error||"Alamat belum ketemu. Coba nama jalan + kecamatan, tempel link Google Maps, atau ketuk titiknya di peta.","warn");return}renderResults(key,rows,d.query_used?"Dicari sebagai: "+d.query_used:"")}catch(x){if(seq===st.seq)showMessage(key,x.message||"Pencarian gagal. Coba lagi.","warn")}}
function moveActive(key,dir){const st=searchState[key],box=resultsBox(key);if(box.hidden||!st.items.length)return false;st.idx=(st.idx+dir+st.items.length)%st.items.length;box.querySelectorAll(".result").forEach((b,i)=>b.classList.toggle("active",i===st.idx));const el=box.querySelectorAll(".result")[st.idx];el?.scrollIntoView({block:"nearest"});$("#"+key+"Search").setAttribute("aria-activedescendant",el?.id||"");return true}
["pickup","destination"].forEach(key=>{const input=$("#"+key+"Search");input.addEventListener("input",()=>{const st=searchState[key];clearTimeout(st.timer);const q=input.value.trim();st.timer=setTimeout(()=>searchPlace(key,"auto"),isLinkOrCoord(q)?150:450)});input.addEventListener("keydown",e=>{if(e.key==="ArrowDown"){if(moveActive(key,1))e.preventDefault()}else if(e.key==="ArrowUp"){if(moveActive(key,-1))e.preventDefault()}else if(e.key==="Enter"){e.preventDefault();const st=searchState[key];if(st.idx>=0&&st.items[st.idx])pilihLokasi(key,st.items[st.idx]);else searchPlace(key,"full")}else if(e.key==="Escape")closeResults(key)});input.addEventListener("focus",()=>setActivePin(key,false));input.addEventListener("blur",()=>setTimeout(()=>{if(!resultsBox(key).contains(document.activeElement))closeResults(key)},180))});
document.querySelectorAll("[data-search]").forEach(b=>b.onclick=()=>searchPlace(b.dataset.search,"full"));
document.querySelectorAll("[data-service]").forEach(b=>b.onclick=()=>{$("#serviceTypeInput").value=b.dataset.service;document.querySelectorAll("[data-service]").forEach(x=>{x.classList.toggle("active",x===b);x.setAttribute("aria-checked",x===b?"true":"false")});updateFare();loadAvailableCouriers()});
$("#swapLocations").onclick=()=>{const f=k=>({lat:$("#"+k+"Lat").value,lng:$("#"+k+"Lng").value,label:$("#"+k+"Label").value,search:$("#"+k+"Search").value});const a=f("pickup"),b=f("destination");const put=(k,v)=>{$("#"+k+"Lat").value=v.lat;$("#"+k+"Lng").value=v.lng;$("#"+k+"Label").value=v.label;$("#"+k+"Search").value=v.search;if(v.lat!=="")ensureMarker(k,Number(v.lat),Number(v.lng));else if(maps.markers[k]){maps.markers[k].remove();delete maps.markers[k]}};put("pickup",b);put("destination",a);routeQuoteId="";if(hasPoint("pickup")&&hasPoint("destination"))scheduleRouteEstimate()};
document.querySelectorAll("[data-gps]").forEach(b=>b.onclick=()=>{const k=b.dataset.gps;if(!navigator.geolocation)return alert("GPS tidak didukung di perangkat ini.");const old=b.textContent;b.textContent="Mencari lokasi…";b.disabled=true;navigator.geolocation.getCurrentPosition(p=>{b.textContent=old;b.disabled=false;const a=p.coords.latitude,o=p.coords.longitude;setActivePin(k);maps.map?.setView([a,o],17);$("#"+k+"Search").value="";setPoint(k,a,o,true)},()=>{b.textContent=old;b.disabled=false;alert("Lokasi tidak dapat diakses. Izinkan akses lokasi di browser, lalu coba lagi.")},{enableHighAccuracy:true,timeout:12000})});
$("#loginForm").onsubmit=async e=>{e.preventDefault();$("#loginError").textContent="";try{const d=await api("/api/auth/login",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});start(d.user)}catch(x){$("#loginError").textContent=x.message}};
$("#registerForm").onsubmit=async e=>{e.preventDefault();const msg=$("#registerMessage");msg.textContent="Membuat akun…";try{const d=await api("/api/auth/register",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});msg.textContent="Akun customer berhasil dibuat.";start(d.user)}catch(x){msg.textContent=x.message}};
$("#logout").onclick=async()=>{await api("/api/auth/logout",{method:"POST"});location.reload()};
document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));["dashboard","new","orders","users","pricing","account"].forEach(k=>{if($("#"+k))$("#"+k).hidden=b.dataset.tab!==k});if(b.dataset.tab==="new")setTimeout(()=>maps.map?.invalidateSize(),80);if(b.dataset.tab==="users")loadUsers();if(b.dataset.tab==="pricing")loadPricing();if(b.dataset.tab==="dashboard")loadRoleDashboard();if(b.dataset.tab==="orders")loadOrders()});
let routeLine=null,routeKm=0,routeQuoteId="";
function rupiah(n){return "Rp "+Math.round(Number(n)||0).toLocaleString("id-ID")}
function updateFare(){
 const type=$("#serviceTypeInput").value,vehicle=$("#vehicleTypeInput").value,km=routeKm;
 const key=type==="SEND"?"SEND":vehicle==="Mobil"?"RIDE_CAR":"RIDE_MOTOR",rule=publicPricing[key]||{},rate=Number(rule.rate_per_km??(type==="SEND"?2000:vehicle==="Mobil"?3500:1500)),minimum=Number(rule.minimum_price??(type==="SEND"?6000:5000));
 const total=km>0?Math.ceil(Math.max(minimum,km*rate)/100)*100:0;
 $("#fareServiceLabel").textContent=type==="SEND"?"TARIF HG EXPRESS":"TARIF HG RIDE";$("#customerNameLabel").textContent=type==="SEND"?"Nama Pengirim *":"Nama Pemesan / Penumpang *";
 $("#fareRateLabel").textContent=rupiah(rate)+" / km";
 $("#fareTotalDisplay").textContent=rupiah(total);
 $("#fareDistanceDisplay").textContent=km.toLocaleString("id-ID",{minimumFractionDigits:1,maximumFractionDigits:1})+" km";
 $("#fareBanner").classList.toggle("send",type==="SEND");
 $("#rideFields").hidden=type!=="RIDE";
 $("#sendFields").hidden=type!=="SEND";
 $("#rideFields").querySelectorAll("input,select").forEach(x=>x.disabled=type!=="RIDE");
 $("#sendFields").querySelectorAll("input,select").forEach(x=>x.disabled=type!=="SEND");
 $("#vehicleGroup").hidden=type!=="RIDE";
 const btn=$("#placeOrderButton");if(btn)btn.textContent=total>0?"Pesan Sekarang · "+rupiah(total):"Pesan Sekarang";
}
async function estimateRoute(){const button=$("#mapFullscreen"),box=$("#routeEstimate"),v=Object.fromEntries(new FormData($("#orderForm")));["pickup_lat","pickup_lng","destination_lat","destination_lng"].forEach(k=>v[k]=Number(v[k]));if(![v.pickup_lat,v.pickup_lng,v.destination_lat,v.destination_lng].every(Number.isFinite)){box.textContent="Pilih lokasi jemput dan tujuan terlebih dahulu.";return}if(button)button.disabled=true;box.className="route-note";box.textContent="Menghitung rute…";try{const d=await api("/api/route/estimate",{method:"POST",body:JSON.stringify(v)});routeKm=Number(d.distance_km)||0;routeQuoteId=d.quote_id||"";box.className="route-note ok";updateFare();box.textContent="± "+routeKm.toLocaleString("id-ID")+" km · ± "+d.duration_minutes.toLocaleString("id-ID")+" menit · Estimasi argo "+$("#fareTotalDisplay").textContent+". Jarak aktual bisa berubah sesuai kondisi jalan.";if(routeLine){routeLine.remove?routeLine.remove():maps.map.removeLayer(routeLine)}routeLine=MapLib.route(d.geometry,maps.map);maps.map.fitBounds(routeLine.getBounds(),{padding:[36,36]})}catch(x){routeKm=0;routeQuoteId="";updateFare();box.className="route-note warn";box.textContent=x.message}finally{if(button)button.disabled=false}};
let routeDebounce=null;function scheduleRouteEstimate(){clearTimeout(routeDebounce);routeDebounce=setTimeout(()=>estimateRoute(),650)}

$("#serviceTypeInput").onchange=updateFare;$("#vehicleTypeInput").onchange=updateFare;

updateFare();
$("#orderForm").onsubmit=async e=>{e.preventDefault();const msg=$("#orderMessage"),btn=$("#placeOrderButton");msg.className="form-message";if(!hasPoint("pickup")||!hasPoint("destination")){msg.classList.add("error");msg.textContent="Pilih lokasi jemput dan tujuan dulu (cari alamat atau ketuk peta).";$("#pickupSearch").scrollIntoView({behavior:"smooth",block:"center"});return}if(!(routeKm>0)){msg.classList.add("error");msg.textContent="Jarak rute belum terhitung. Tunggu sebentar atau geser pin ke jalan terdekat.";return}const v=Object.fromEntries(new FormData(e.target));["pickup_lat","pickup_lng","destination_lat","destination_lng"].forEach(k=>v[k]=Number(v[k]));v.distance_km=routeKm;v.route_quote_id=routeQuoteId;btn.disabled=true;try{const d=await api("/api/orders",{method:"POST",body:JSON.stringify(v)});msg.classList.add("success");msg.textContent="✓ Order berhasil dibuat: "+d.order_code+" · Total "+rupiah(d.total_payment)+". Cek status di menu Orders.";loadOrders()}catch(x){msg.classList.add("error");msg.textContent=x.message}finally{btn.disabled=false}};
async function loadSummary(){
 try{
  const d=await api("/api/admin/summary"),root=$("#dashboardSummary");root.replaceChildren();
  const items=[["Active Users",d.users],["Active Couriers",d.active_couriers],["Total Orders",d.orders],["Ongoing Orders",d.active_orders],["Completed",d.completed],["Cancelled",d.cancelled]];
  items.forEach(([label,value])=>{const el=document.createElement("article");el.className="metric";const title=document.createElement("small");title.textContent=label;const number=document.createElement("strong");number.textContent=Number(value).toLocaleString("id-ID");el.append(title,number);root.append(el)});
 }catch(e){$("#dashboardSummary").textContent=e.message}
}
let openOrderIds=new Set();
let adminOrderView='ACTIVE',ordersPage=1,ordersPageSize=10;
function setDefaultOrderDates(){const ft0=$("#filterDateTo");if(ft0&&!ft0.dataset.bound){ft0.dataset.bound="1";ft0.addEventListener("change",()=>{ft0.dataset.manual=ft0.value&&ft0.value<todayWIB()?"1":"0"})}const now=new Date(),today=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10),first=today.slice(0,8)+'01';if($('#filterDateFrom')&&!$('#filterDateFrom').value)$('#filterDateFrom').value=first;if($('#filterDateTo')&&!$('#filterDateTo').value)$('#filterDateTo').value=today;}

function waNumber(phone){let n=String(phone||"").replace(/[^0-9]/g,"");if(n.startsWith("0"))n="62"+n.slice(1);else if(n.startsWith("8"))n="62"+n;return n}
function bukaWA(phone,text){const n=waNumber(phone);if(!n){alert("Nomor WhatsApp belum tersedia.");return}window.open("https://wa.me/"+n+"?text="+encodeURIComponent(text),"_blank","noopener")}
const STATUS_LABEL={NEW_ORDER:"ORDER BARU",VERIFIED:"DIKONFIRMASI",RESCHEDULE:"DIJADWALKAN ULANG",PROCESS:"DIPROSES",ON_TRIP:"KURIR JALAN",TRIP_COMPLETED:"TRIP SELESAI",PENDING_PAYMENT:"MENUNGGU PEMBAYARAN",SUCCESS:"SELESAI",CANCEL:"DIBATALKAN"};
function orderTimeline(o){
 const wrap=document.createElement("div");
 if(o.status==="CANCEL"){wrap.className="order-timeline cancelled";wrap.textContent="✕ Order dibatalkan";}
 else{
  const steps=["Order masuk",o.status==="RESCHEDULE"?"Dijadwal":"Dikonfirmasi","Kurir jalan","Trip selesai","Lunas"];
  const at={NEW_ORDER:0,VERIFIED:1,RESCHEDULE:1,PROCESS:2,ON_TRIP:2,TRIP_COMPLETED:3,PENDING_PAYMENT:3,SUCCESS:4}[o.status]??0;
  wrap.className="order-timeline";
  steps.forEach((t,i)=>{const st=document.createElement("div");st.className="tl-step"+(i<at||o.status==="SUCCESS"?" done":i===at?" now":"");const dot=document.createElement("i");const lb=document.createElement("span");lb.textContent=t;st.append(dot,lb);wrap.append(st)});
 }
 const frag=document.createDocumentFragment();frag.append(wrap);
 if(o.status_note&&["CANCEL","RESCHEDULE","PENDING_PAYMENT"].includes(o.status)){const n=document.createElement("p");n.className="status-note";n.textContent=o.status_note;frag.append(n)}
 return frag;
}
function adminActions(o,couriers,waText,patch){
 const url=x=>"/api/orders/"+encodeURIComponent(o.id)+x;
 const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!=null)x.textContent=text;return x};
 const btn=(parent,label,cls,fn)=>{const b=el("button",cls,label);b.type="button";b.onclick=()=>fn(b);parent.append(b);return b};
 const need=o.type==="RIDE"?(o.vehicle==="Mobil"?"CAR":"BIKE"):null,pool=need?couriers.filter(x=>x.courier_vehicle===need):couriers;
 const courierSelect=(parent,current)=>{const s=el("select");s.setAttribute("aria-label","Pilih kurir");[["",pool.length?"Pilih kurir…":need?"Belum ada kurir "+COURIER_VEH[need]+" — atur di Users":"Belum ada kurir aktif"],...pool.map(x=>[x.id,x.name+" · "+(COURIER_VEH[x.courier_vehicle]||"kendaraan ?")+" · "+(x.phone||x.email)])].forEach(([v,t])=>s.add(new Option(t,v)));if(current&&pool.some(x=>x.id===current))s.value=current;parent.append(s);return s};
 const field=(parent,label,input)=>{const l=el("label","mini-field");l.append(el("span",null,label),input);parent.append(l);return input};
 const box=el("div","admin-actions-group");box.append(el("b",null,"TINDAKAN ADMIN"));
 const main=el("div","action-panel action-main");box.append(main);
 const s=o.status,courierName=o.courier_name||(couriers.find(x=>x.id===o.courier_id)||{}).name;
 if(["NEW_ORDER","VERIFIED","RESCHEDULE"].includes(s)){
  main.append(el("b",null,s==="NEW_ORDER"?"Konfirmasi & tugaskan kurir":s==="RESCHEDULE"?"Jadwal baru "+String(o.pickup_datetime||"").replace("T"," ")+" — tugaskan kurir":"Tugaskan kurir"));
  if(o.preferred_courier_id&&!o.courier_id)main.append(el("p","muted","Kurir pilihan customer: "+(o.preferred_courier_name||"-")+". Sudah terpilih di bawah, bisa diganti."));
  const row=el("div","assignline");main.append(row);const sel=courierSelect(row,o.courier_id||o.preferred_courier_id);
  btn(row,s==="NEW_ORDER"?"Konfirmasi & Tugaskan":"Tugaskan Kurir","primary compact",b=>{if(!sel.value){alert("Pilih kurir dulu.");return}patch(b,url("/assign"),{courierId:sel.value})});
  if(s!=="VERIFIED")btn(main,"Konfirmasi dulu, kurir menyusul","link-btn",b=>patch(b,url("/status"),{status:"VERIFIED"}));
 }else if(s==="ON_TRIP"||s==="PROCESS"){
  main.append(el("b",null,"Kurir "+(courierName||"")+" sedang jalan"),el("p","muted","Order otomatis pindah ke Trip Selesai setelah kurir mengunggah foto bukti."));
  const row=el("div","assignline");main.append(row);
  btn(row,"Kirim detail ke WA kurir","primary compact",()=>bukaWA(o.courier_phone||(couriers.find(x=>x.id===o.courier_id)||{}).phone,waText));
 }else if(s==="TRIP_COMPLETED"||s==="PENDING_PAYMENT"){
  main.append(el("b",null,s==="PENDING_PAYMENT"?"Menunggu pembayaran":"Cek foto bukti lalu tandai lunas"),el("p","muted",s==="PENDING_PAYMENT"?"Bukti sebelumnya ditolak. Tandai lunas setelah pembayaran diterima.":"Lihat foto bukti di bawah sebelum menandai lunas."));
  const row=el("div","assignline");main.append(row);
  btn(row,"✓ Lunas — Selesaikan Order","primary compact",b=>{if(confirm("Tandai order "+o.order_code+" lunas? Order akan terkunci."))patch(b,url("/payment-status"),{status:"VERIFIED"})});
  if(s==="TRIP_COMPLETED")btn(row,"Tolak bukti","danger-ghost compact",b=>{const r=prompt("Alasan bukti ditolak (opsional):","");if(r!==null)patch(b,url("/payment-status"),{status:"PENDING",reason:r})});
 }else{
  main.append(el("p","muted",s==="SUCCESS"?"Order selesai dan terkunci.":"Order dibatalkan."));
  return box;
 }
 // ---- menu Lainnya ----
 const more=el("details","more-actions");more.append(el("summary",null,"Lainnya"));const menu=el("div","more-menu");const form=el("div","more-form");more.append(menu,form);box.append(more);
 const open=(b,build)=>{menu.querySelectorAll("button").forEach(x=>x.classList.toggle("active",x===b));form.replaceChildren();build(form)};
 const canMove=["NEW_ORDER","VERIFIED","RESCHEDULE","ON_TRIP","PROCESS"].includes(s);
 if(canMove)btn(menu,"Reschedule","ghost compact",b=>open(b,f=>{
  const d=el("input");d.type="datetime-local";d.value=String(o.pickup_datetime||"").slice(0,16);field(f,"Jadwal baru",d);
  const r=el("input");r.maxLength=300;r.placeholder="contoh: customer minta mundur 1 jam";field(f,"Alasan *",r);
  btn(f,"Simpan jadwal","primary compact",x=>{if(!d.value)return alert("Pilih jadwal baru.");if(r.value.trim().length<3)return alert("Tulis alasan reschedule.");patch(x,url("/reschedule"),{pickup_datetime:d.value,reason:r.value})});
  if(s==="ON_TRIP")f.append(el("p","muted","Kurir saat ini tetap tercatat; tugaskan lagi saat jadwal baru tiba."));
 }));
 if(s==="ON_TRIP")btn(menu,"Ubah kurir","ghost compact",b=>open(b,f=>{
  const sel=courierSelect(f,o.courier_id);btn(f,"Simpan kurir","primary compact",x=>{if(!sel.value)return alert("Pilih kurir.");if(sel.value===o.courier_id)return alert("Kurir masih sama.");patch(x,url("/assign"),{courierId:sel.value})});
 }));
 btn(menu,"Ubah jarak","ghost compact",b=>open(b,f=>{
  const oldKm=Number(o.distance_km||0),oldTotal=Number(o.total_payment||o.price||0);
  const rate=Number(o.customer_rate_per_km||0)||Math.round(oldTotal/Math.max(oldKm,0.1)),min=Number(o.minimum_price||0);
  const inp=el("input");inp.type="number";inp.min="0.1";inp.max="1000";inp.step="0.1";inp.value=oldKm;field(f,"Jarak (km)",inp);
  const prev=el("p","fare-preview");f.append(prev);
  const calc=()=>{const km=Number(inp.value);if(!(km>0)){prev.textContent="Masukkan jarak yang valid.";return}const t=Math.ceil(Math.max(min,km*rate)/100)*100;prev.textContent="Tarif: "+rupiah(oldTotal)+" → "+rupiah(t)+(t!==oldTotal?(t>oldTotal?" (+":" (−")+rupiah(Math.abs(t-oldTotal))+")":"")};inp.oninput=calc;calc();
  btn(f,"Simpan jarak","primary compact",x=>{const km=Number(inp.value);if(!(km>0&&km<=1000))return alert("Jarak harus 0,1 – 1.000 km.");patch(x,url("/distance"),{distance_km:km})});
 }));
 if(canMove)btn(menu,"Batalkan order","danger-ghost compact",b=>open(b,f=>{
  const r=el("input");r.maxLength=300;r.placeholder="contoh: customer membatalkan";field(f,"Alasan pembatalan *",r);
  btn(f,"Batalkan order","danger compact",x=>{if(r.value.trim().length<3)return alert("Tulis alasan pembatalan.");if(confirm("Batalkan order "+o.order_code+"? Tindakan ini tidak bisa dibatalkan."))patch(x,url("/status"),{status:"CANCEL",reason:r.value})});
 }));
 return box;
}


const VEHICLE_NAME={Motor:"Bike",Mobil:"Car"};
const LEVEL_NAME={REGULAR:"Regular",SAMEDAY:"Sameday (maks 24 jam)",INSTANT:"Instant (maks 6 jam)"};
function vehicleName(v){return VEHICLE_NAME[v]||v||"Bike"}
function levelName(o){return LEVEL_NAME[o.service_level]||(o.delivery_speed==="KILAT"?LEVEL_NAME.INSTANT:o.delivery_speed==="SAME_DAY"?LEVEL_NAME.SAMEDAY:LEVEL_NAME.REGULAR)}
function serviceName(o){return o.type==="RIDE"?"HG Ride "+vehicleName(o.vehicle):"HG Express · "+levelName(o)}
function pickupTemplate(o,kind){
 const nama=(o.customer_name||"").trim()||"Customer",kurir=me?.name||"kurir",jadwal=String(o.pickup_datetime||"-").replace("T"," "),layanan=serviceName(o);
 if(kind==="arrived")return["Halo Kak "+nama+" 👋","Saya *"+kurir+"*, kurir HGTrans untuk order *"+o.order_code+"*.","","Saya *sudah sampai* di lokasi jemput:","📍 "+o.pickup_label,"",o.type==="RIDE"?"Mohon ditemui di titik jemput ya, Kak.":"Mohon serahkan barangnya ya, Kak.","Terima kasih 🙏"].join("\n");
 return["Halo Kak "+nama+" 👋","Saya *"+kurir+"*, kurir HGTrans untuk order *"+o.order_code+"* ("+layanan+").","","Saya sedang *menuju lokasi jemput*:","📍 "+o.pickup_label,"🕒 Jadwal jemput: "+jadwal,o.type==="RIDE"?"🏁 Tujuan: "+o.destination_label:"📦 Barang: "+(o.item_type||"-")+" → "+(o.recipient_name||"penerima")+", "+o.destination_label,"",o.type==="RIDE"?"Mohon bersiap di titik jemput ya, Kak.":"Mohon siapkan barangnya ya, Kak.","Kalau ada patokan tambahan, balas pesan ini saja. Terima kasih 🙏"].join("\n");
}
function openQris(o){
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const dlg=el("dialog","qris-dialog"),total=o.total_payment||o.price||0;
 const head=el("div","qris-head");head.append(el("h3",null,"Bayar dengan QRIS"),el("p","muted","Order "+o.order_code));
 const amount=el("div","qris-amount");amount.append(el("small",null,"Total yang dibayar"),el("b",null,rupiah(total)));
 const img=el("img","qris-img");img.src="/qris-hgtrans.png";img.alt="QRIS Healthy Go Delivery";img.width=600;img.height=834;
 const note=el("p","muted qris-note","Scan dengan aplikasi bank atau e-wallet, lalu masukkan nominal sesuai total di atas. Setelah membayar, simpan bukti transfer. Status order akan diperbarui admin setelah pembayaran dicek.");
 const actions=el("div","wa-dialog-actions"),close=el("button","ghost","Tutup"),dl=el("a","primary qris-download","Unduh QRIS");close.type="button";close.onclick=()=>dlg.close();
 dl.href="/qris-hgtrans.png";dl.download="QRIS-HGTrans-"+o.order_code+".png";
 actions.append(close,dl);dlg.append(head,amount,img,note,actions);document.body.append(dlg);dlg.addEventListener("close",()=>dlg.remove(),{once:true});dlg.addEventListener("click",e=>{if(e.target===dlg)dlg.close()});dlg.showModal();
}

const COURIER_VEH={BIKE:"Bike",CAR:"Car"};
const todayWIB=()=>new Date(Date.now()+7*3600e3).toISOString().slice(0,10);
const tanggalID=d=>new Date(d+"T00:00:00").toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
let availSeq=0;
async function loadAvailableCouriers(){
 const sel=$("#preferredCourierInput"),hint=$("#preferredCourierHint");if(!sel||!me)return;
 if($("#serviceTypeInput").value!=="RIDE")return;
 const day=($("#pickupDateTimeInput").value||"").slice(0,10),veh=$("#vehicleTypeInput").value==="Mobil"?"CAR":"BIKE",keep=sel.value,seq=++availSeq;
 if(!day){hint.textContent="Pilih tanggal jemput untuk melihat kurir yang tersedia.";return}
 hint.textContent="Memuat kurir yang tersedia…";
 let list=[];try{list=(await api("/api/couriers/available?date="+encodeURIComponent(day)+"&vehicle="+veh)).couriers||[]}catch{list=[]}
 if(seq!==availSeq)return;
 sel.replaceChildren(new Option("Biar admin yang pilihkan",""));list.forEach(c=>sel.add(new Option(c.name+" · "+COURIER_VEH[c.vehicle],c.id)));
 if(list.some(c=>c.id===keep))sel.value=keep;
 hint.textContent=list.length?list.length+" kurir "+COURIER_VEH[veh]+" tersedia pada "+tanggalID(day)+". Pilihanmu tetap dikonfirmasi admin.":"Belum ada kurir "+COURIER_VEH[veh]+" tersedia pada "+tanggalID(day)+". Admin akan memilihkan kurir.";
}
$("#vehicleTypeInput")?.addEventListener("change",loadAvailableCouriers);
{let t;$("#pickupDateTimeInput")?.addEventListener("change",()=>{clearTimeout(t);t=setTimeout(loadAvailableCouriers,250)})}
let availState={from:"",to:"",today:"",days:[],couriers:[],sel:{}};
const addDays=(d,n)=>new Date(Date.parse(d+"T00:00:00Z")+n*864e5).toISOString().slice(0,10);
const hariPendek=d=>new Date(d+"T00:00:00").toLocaleDateString("id-ID",{weekday:"short"});
const tglPendek=d=>new Date(d+"T00:00:00").toLocaleDateString("id-ID",{day:"numeric",month:"short"});
async function loadAvailability(){
 const f=$("#availabilityFrom"),t=$("#availabilityTo"),msg=$("#availabilityMessage"),root=$("#availabilityList");if(!f)return;
 if(!f.value){f.value=todayWIB();t.value=addDays(todayWIB(),6)}
 if(t.value<f.value)t.value=f.value;
 if(Date.parse(t.value)-Date.parse(f.value)>30*864e5){t.value=addDays(f.value,30);msg.textContent="Rentang maksimal 31 hari, tanggal akhir disesuaikan."}else msg.textContent="";
 root.textContent="Memuat kurir…";
 try{const d=await api("/api/admin/availability?from="+f.value+"&to="+t.value);availState={...d,sel:Object.fromEntries(d.days.map(x=>[x,new Set(d.available[x]||[])]))};renderAvailability()}catch(e){root.textContent=e.message}
}
function renderAvailability(){
 const root=$("#availabilityList");root.replaceChildren();const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const {days,couriers,today,sel}=availState;
 if(!couriers.length){root.innerHTML='<div class="empty">Belum ada akun kurir aktif.</div>';return}
 const dirty=()=>{$("#availabilityMessage").textContent="Belum disimpan."};
 const wrap=el("div","avail-scroll"),tbl=el("table","avail-grid"),thead=el("thead"),hr=el("tr");
 hr.append(el("th","avail-name","Kurir"));
 days.forEach(d=>{const th=el("th",d<today?"past":d===today?"today":"");const eligible=couriers.filter(c=>c.vehicle);const all=eligible.length&&eligible.every(c=>sel[d].has(c.id));
  const cb=el("input");cb.type="checkbox";cb.checked=!!all;cb.disabled=d<today||!eligible.length;cb.title="Centang semua kurir di tanggal ini";cb.setAttribute("aria-label","Semua kurir "+tanggalID(d));
  cb.onchange=()=>{eligible.forEach(c=>cb.checked?sel[d].add(c.id):sel[d].delete(c.id));renderAvailability();dirty()};
  th.append(el("small",null,hariPendek(d)),el("b",null,tglPendek(d)),cb);hr.append(th)});
 thead.append(hr);tbl.append(thead);const tb=el("tbody");
 [["BIKE","Bike"],["CAR","Car"],["","Kendaraan belum diatur"]].forEach(([veh,title])=>{
  const list=couriers.filter(c=>(c.vehicle||"")===veh);if(!list.length)return;
  const gr=el("tr","avail-group"),gt=el("th","avail-name",title),gf=el("td");gf.colSpan=days.length;gr.append(gt,gf);tb.append(gr);
  list.forEach(c=>{const tr=el("tr",veh?"":"off"),nm=el("th","avail-name");nm.append(el("span",null,c.name),el("small","muted",veh?c.phone||"":"atur di Users → Kurir"));tr.append(nm);
   days.forEach(d=>{const td=el("td",d<today?"past":d===today?"today":""),cb=el("input");cb.type="checkbox";cb.checked=sel[d].has(c.id);cb.disabled=!veh||d<today;cb.setAttribute("aria-label",c.name+" "+tanggalID(d));
    cb.onchange=()=>{cb.checked?sel[d].add(c.id):sel[d].delete(c.id);renderAvailability();dirty()};td.append(cb);tr.append(td)});
   tb.append(tr)})});
 const fr=el("tr","avail-total");fr.append(el("th","avail-name","Tersedia"));
 days.forEach(d=>{const ids=sel[d],bike=couriers.filter(c=>c.vehicle==="BIKE"&&ids.has(c.id)).length,car=couriers.filter(c=>c.vehicle==="CAR"&&ids.has(c.id)).length,td=el("td",(d<today?"past ":"")+(bike+car?"":"zero"));td.append(el("span",null,bike+" Bike"),el("span",null,car+" Car"));fr.append(td)});
 tb.append(fr);tbl.append(tb);wrap.append(tbl);root.append(wrap);
 const editable=days.filter(d=>d>=today);$("#availabilitySave").disabled=!editable.length;if(!editable.length)$("#availabilityMessage").textContent="Semua tanggal di rentang ini sudah lewat, hanya bisa dilihat.";
}
$("#availabilityFrom")?.addEventListener("change",loadAvailability);
$("#availabilityTo")?.addEventListener("change",loadAvailability);
$("#availabilityAll")?.addEventListener("click",()=>{availState.days.filter(d=>d>=availState.today).forEach(d=>availState.couriers.forEach(c=>{if(c.vehicle)availState.sel[d].add(c.id)}));renderAvailability();$("#availabilityMessage").textContent="Belum disimpan."});
$("#availabilityNone")?.addEventListener("click",()=>{availState.days.filter(d=>d>=availState.today).forEach(d=>availState.sel[d].clear());renderAvailability();$("#availabilityMessage").textContent="Belum disimpan."});
$("#availabilitySave")?.addEventListener("click",async e=>{const b=e.currentTarget,msg=$("#availabilityMessage"),days=availState.days.filter(d=>d>=availState.today);b.disabled=true;msg.textContent="Menyimpan…";try{const r=await api("/api/admin/availability",{method:"PUT",body:JSON.stringify({days:days.map(d=>({date:d,courier_ids:[...availState.sel[d]]}))})});msg.textContent="Tersimpan untuk "+r.days+" tanggal ("+tglPendek(days[0])+" – "+tglPendek(days.at(-1))+").";renderAvailabilityBanner()}catch(err){msg.textContent=err.message}finally{b.disabled=false}});
async function renderAvailabilityBanner(){
 const box=$("#availabilityBanner");if(box)box.hidden=true;if(me?.role!=="ADMIN")return;
 try{const d=await apiShared("/api/admin/availability?date="+todayWIB(),5000);NOTIF.alerts.availability=d.couriers.some(c=>c.available);notifRender()}catch{}
}

function applyPricingAccess(){const can=!!me?.can_manage_pricing;const add=$("#addPricingButton");if(add)add.hidden=!can;const f=$("#pricingForm");if(f&&!can)f.hidden=true;const n=$("#pricingLockNote");if(n)n.hidden=can}

function openUserEdit(u){
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const dlg=el("dialog","qris-dialog user-edit-dialog"),form=el("form");form.method="dialog";
 const field=(label,name,val,type,extra)=>{const l=el("label",null,label),i=el("input");i.name=name;i.value=val||"";if(type)i.type=type;Object.assign(i,extra||{});l.append(i);return l};
 const role={ADMIN:"Admin",COURIER:"Kurir",CUSTOMER:"Customer"}[u.role]||u.role;
 form.append(el("h3",null,"Edit akun "+role),field("Nama *","name",u.name,"text",{required:true,maxLength:100}),field("Email *","email",u.email,"email",{required:true,maxLength:254,readOnly:!!u.is_owner}),field("No. telepon / WhatsApp","phone",u.phone,"tel",{maxLength:30,placeholder:"0812xxxxxxxx"}));
 if(u.is_owner)form.append(el("p","muted","Email akun Pemilik mengikuti secret OWNER_EMAIL, jadi tidak bisa diganti di sini."));
 const msg=el("p","form-message");msg.setAttribute("role","status");
 const actions=el("div","wa-dialog-actions"),cancel=el("button","ghost","Batal"),save=el("button","primary","Simpan");cancel.type="button";save.type="submit";cancel.onclick=()=>dlg.close();
 actions.append(cancel,save);form.append(msg,actions);
 form.onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(form));save.disabled=true;msg.textContent="Menyimpan…";try{await api("/api/admin/users/"+encodeURIComponent(u.id),{method:"PATCH",body:JSON.stringify(v)});if(u.id===me.id){me.name=v.name.trim();me.phone=v.phone.trim();me.email=v.email.trim().toLowerCase();$("#welcomeName").textContent=me.name;typeof renderAccount==="function"&&renderAccount()}dlg.close();await loadUsers()}catch(err){msg.textContent=err.message;save.disabled=false}};
 dlg.append(form);document.body.append(dlg);dlg.addEventListener("close",()=>dlg.remove(),{once:true});dlg.showModal();form.querySelector("input").focus();
}

/* ---------- menu titik tiga ---------- */
function kebabMenu(items,label){
 const wrap=document.createElement("div");wrap.className="kebab";
 const btn=document.createElement("button");btn.type="button";btn.className="kebab-btn";btn.setAttribute("aria-haspopup","menu");btn.setAttribute("aria-label","Aksi untuk "+label);btn.textContent="⋮";
 const menu=document.createElement("div");menu.className="kebab-menu";menu.setAttribute("role","menu");menu.hidden=true;
 const rank=el=>{const t=el.textContent||"";const i=[/^Edit/,/^Reset/,/CP/,/tarif/,/^(Enable|Disable)/,/^Hapus/].findIndex(r=>r.test(t));return i<0?3.5:i};
 items=items.slice().sort((a,b)=>rank(a)-rank(b));
 items.forEach(el=>{if(/^Hapus/.test(el.textContent||""))menu.append(Object.assign(document.createElement("hr"),{className:"kebab-sep"}));el.classList.add("kebab-item");el.setAttribute("role","menuitem");if(el.tagName==="SELECT"){const l=document.createElement("label");l.className="kebab-item kebab-select";l.append(el);menu.append(l)}else menu.append(el);el.addEventListener("click",()=>{if(el.tagName==="BUTTON")close()})});
 const close=()=>{menu.hidden=true;btn.setAttribute("aria-expanded","false");document.removeEventListener("click",outside,true);window.removeEventListener("scroll",close,true)};
 const outside=e=>{if(!wrap.contains(e.target)&&!menu.contains(e.target))close()};
 btn.onclick=()=>{if(!menu.hidden)return close();document.querySelectorAll(".kebab-menu").forEach(m=>m.hidden=true);menu.hidden=false;btn.setAttribute("aria-expanded","true");const r=btn.getBoundingClientRect(),mw=menu.offsetWidth,mh=menu.offsetHeight;menu.style.left=Math.max(8,Math.min(innerWidth-mw-8,r.right-mw))+"px";menu.style.top=(r.bottom+mh+8>innerHeight?Math.max(8,r.top-mh-4):r.bottom+4)+"px";setTimeout(()=>{document.addEventListener("click",outside,true);window.addEventListener("scroll",close,true)});menu.querySelector("button:not(:disabled)")?.focus()};
 menu.addEventListener("keydown",e=>{if(e.key==="Escape"){close();btn.focus()}});
 wrap.append(btn);document.body.append(menu);
 new MutationObserver((_,ob)=>{if(!document.body.contains(wrap)){menu.remove();ob.disconnect()}}).observe(document.body,{childList:true,subtree:true});
 return wrap;
}
/* ---------- rating customer ---------- */
function stars(n){const r=Math.round(Number(n)||0);return "★".repeat(r)+"☆".repeat(5-r)}
const RATING_TAGS={TEPAT_WAKTU:["Tepat waktu",1],RAMAH:["Ramah",1],AMAN:["Berkendara aman",1],BERSIH:["Kendaraan bersih",1],BARANG_AMAN:["Barang aman",1],KOMUNIKATIF:["Komunikatif",1],TERLAMBAT:["Terlambat",0],KURANG_RAMAH:["Kurang ramah",0],UGAL:["Ugal-ugalan",0],RUTE:["Rute memutar",0],BARANG_RUSAK:["Barang rusak",0],SULIT_DIHUBUNGI:["Sulit dihubungi",0]};
const tagCodes=t=>String(t||"").split(",").filter(x=>RATING_TAGS[x]);
function tagPills(t){const w=document.createElement("div");w.className="tag-pills";tagCodes(t).forEach(c=>{const x=document.createElement("span");x.className="tag-pill "+(RATING_TAGS[c][1]?"pos":"neg");x.textContent=RATING_TAGS[c][0];w.append(x)});return w.childElementCount?w:document.createTextNode("")}
function tagSummary(tags){const e=Object.entries(tags||{}).filter(([k,n])=>RATING_TAGS[k]&&n>0).sort((a,b)=>b[1]-a[1]);if(!e.length)return document.createTextNode("");
 const box=document.createElement("div");box.className="tag-summary";
 [[1,"Paling sering dipuji"],[0,"Keluhan"]].forEach(([pos,title])=>{const items=e.filter(([k])=>RATING_TAGS[k][1]===pos);if(!items.length)return;const row=document.createElement("div");row.className="tag-sum-row";const h=document.createElement("small");h.textContent=title;const w=document.createElement("div");w.className="tag-pills";items.forEach(([k,n])=>{const x=document.createElement("span");x.className="tag-pill "+(pos?"pos":"neg");x.textContent=RATING_TAGS[k][0]+" ";const b=document.createElement("b");b.textContent="×"+n;x.append(b);w.append(x)});row.append(h,w);box.append(row)});
 return box}
function ratingForm(o,onDone){
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const box=el("div","rating-form");let val=0;const picked=new Set();
 const row=el("div","star-picker");row.setAttribute("role","radiogroup");row.setAttribute("aria-label","Pilih bintang");
 const hint=el("small","muted","Pilih 1–5 bintang"),tagWrap=el("div","tag-choices"),txt=el("textarea");txt.rows=2;txt.maxLength=500;txt.placeholder="Ceritakan pengalamanmu (opsional)";
 const renderTags=()=>{tagWrap.replaceChildren();if(!val)return;const pos=val>=4?1:0;tagWrap.append(el("small","tag-q",pos?"Apa yang paling kamu suka?":"Apa yang kurang?"));const w=el("div","tag-pills");Object.entries(RATING_TAGS).filter(([,v])=>v[1]===pos).forEach(([k,v])=>{const b=el("button","tag-choice "+(pos?"pos":"neg"),v[0]);b.type="button";b.setAttribute("aria-pressed",picked.has(k)?"true":"false");b.onclick=()=>{picked.has(k)?picked.delete(k):picked.add(k);b.setAttribute("aria-pressed",picked.has(k)?"true":"false")};w.append(b)});tagWrap.append(w)};
 const btns=[1,2,3,4,5].map(i=>{const b=el("button","star-btn","☆");b.type="button";b.setAttribute("aria-label",i+" bintang");b.onclick=()=>{const group=x=>x>=4?1:0;if(val&&group(val)!==group(i))picked.clear();val=i;btns.forEach((x,j)=>{x.textContent=j<i?"★":"☆";x.classList.toggle("on",j<i)});hint.textContent=["","Sangat kurang","Kurang","Cukup","Baik","Sangat baik"][i];renderTags()};row.append(b);return b});
 const send=el("button","primary compact","Kirim rating");send.type="button";const msg=el("small","form-message");
 send.onclick=async()=>{if(!val){msg.textContent="Pilih bintang dulu.";return}send.disabled=true;const tags=[...picked];try{await api("/api/orders/"+encodeURIComponent(o.id)+"/rating",{method:"POST",body:JSON.stringify({rating:val,tags,comment:txt.value})});o.rating=val;o.rating_tags=tags.join(",")||null;o.rating_comment=txt.value.trim()||null;onDone&&onDone(o)}catch(e){msg.textContent=e.message;send.disabled=false}};
 box.append(row,hint,tagWrap,txt,send,msg);return box}
function afterRated(){loadRoleDashboard();if(!$("#orders").hidden)loadOrders()}
function ratingBlock(o){
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const box=el("div","rating-box");
 if(o.rating){box.append(el("span","rating-stars",stars(o.rating)),tagPills(o.rating_tags),el("span","muted",o.rating_comment?"“"+o.rating_comment+"”":me.role==="CUSTOMER"?"Terima kasih atas penilaianmu":""));return box}
 if(me.role!=="CUSTOMER"){box.append(el("span","muted","Belum ada rating"));return box}
 const open=el("button","secondary compact","☆ Beri rating");open.type="button";box.append(open);
 open.onclick=()=>{box.replaceChildren(ratingForm(o,()=>{box.replaceWith(ratingBlock(o));afterRated()}))};
 return box;
}
// ajakan rating otomatis setelah order selesai (sekali per sesi, bisa "Nanti saja")
let ratingPrompted=false;
function ratingSkips(){try{return JSON.parse(localStorage.getItem("hg_rate_skip")||"[]")}catch{return []}}
function promptPendingRating(orders){
 if(ratingPrompted||me?.role!=="CUSTOMER"||document.querySelector("dialog[open]"))return;
 const skip=ratingSkips(),cut=Date.now()-14*864e5;
 const o=orders.filter(x=>x.status==="SUCCESS"&&!x.rating&&!skip.includes(x.id)&&Date.parse(String(x.updated_at||x.created_at||"").replace(" ","T")+"Z")>cut).sort((a,b)=>String(b.updated_at||"").localeCompare(String(a.updated_at||"")))[0];
 if(!o)return;ratingPrompted=true;
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const dlg=el("dialog","qris-dialog rate-dialog");const first=(o.courier_name||"kurir").split(" ")[0];
 dlg.append(el("span","rate-emoji",o.type==="SEND"?"📦":"🛵"),el("h3",null,o.type==="SEND"?"Bagaimana pengirimanmu bersama "+first+"?":"Bagaimana perjalananmu bersama "+first+"?"),el("small","muted",o.order_code+" · "+serviceName(o)+" · "+shortAddr(o.pickup_label)+" → "+shortAddr(o.destination_label)));
 const later=el("button","ghost compact","Nanti saja");later.type="button";later.onclick=()=>{try{localStorage.setItem("hg_rate_skip",JSON.stringify([...ratingSkips(),o.id].slice(-50)))}catch{}dlg.close()};
 dlg.append(ratingForm(o,()=>{dlg.replaceChildren(el("span","rate-emoji","🙏"),el("h3",null,"Terima kasih!"),el("small","muted","Penilaianmu membantu kami menjaga kualitas layanan."));setTimeout(()=>dlg.close(),1400);afterRated()}),later);
 document.body.append(dlg);dlg.addEventListener("close",()=>dlg.remove(),{once:true});dlg.showModal()}
// ---------- alamat ringkas, pesan lagi, navigasi, unggah bukti ----------
function shortAddr(s){const p=String(s||"").split(",").map(x=>x.trim()).filter(Boolean);return p.slice(0,2).join(", ")||"—"}
function addrLine(o,cls){const x=document.createElement("p");x.className=cls||"order-route";x.textContent=shortAddr(o.pickup_label)+" → "+shortAddr(o.destination_label);x.title=(o.pickup_label||"")+"\n→ "+(o.destination_label||"");return x}
function reorder(o){
 document.querySelector('[data-tab="new"]')?.click();document.querySelector('[data-service="'+(o.type==="SEND"?"SEND":"RIDE")+'"]')?.click();
 const f=$("#orderForm"),set=(name,v)=>{const x=f?.elements[name];if(x&&v!=null&&v!==""){x.value=v;x.dispatchEvent(new Event("change",{bubbles:true}))}};
 set("vehicle",o.vehicle);set("service_level",o.service_level);set("passenger_count",o.passenger_count);set("payment_method",o.payment_method);set("notes",o.notes);
 if(o.type==="SEND"){set("item_type",o.item_type);set("item_weight_kg",o.item_weight_kg);set("recipient_name",o.recipient_name);set("recipient_phone",o.recipient_phone)}
 setTimeout(async()=>{for(const k of ["pickup","destination"]){const lat=Number(o[k+"_lat"]),lng=Number(o[k+"_lng"]);if(!Number.isFinite(lat)||!Number.isFinite(lng))continue;await setPoint(k,lat,lng,false);$("#"+k+"Label").value=o[k+"_label"]||"";const sr=$("#"+k+"Search");if(sr)sr.value=shortAddr(o[k+"_label"])}$("#pickupDateTimeInput")?.focus()},150)}
function navLinks(o){const w=document.createElement("div");w.className="nav-links";[["pickup","🧭 Ke titik jemput"],["destination","🧭 Ke tujuan"]].forEach(([k,t])=>{const lat=o[k+"_lat"],lng=o[k+"_lng"];if(lat==null||lng==null)return;const a=document.createElement("a");a.className="secondary compact btn-link";a.href="https://www.google.com/maps/dir/?api=1&destination="+lat+","+lng+"&travelmode="+(o.vehicle==="Mobil"?"driving":"two-wheeler");a.target="_blank";a.rel="noopener";a.textContent=t;a.onclick=e=>e.stopPropagation();w.append(a)});return w}
async function uploadProof(o,file,label){_shared.clear();const fd=new FormData();const compressed=await compressProofImage(file);fd.append("file",compressed,"proof.jpg");fd.append("label",label||"Bukti");const r=await fetch("/api/orders/"+encodeURIComponent(o.id)+"/proofs",{method:"POST",credentials:"same-origin",body:fd});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"Upload gagal");return d}
function openProofDialog(o){
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const dlg=el("dialog","qris-dialog proof-dialog");const close=el("button","ghost compact dlg-close","✕");close.type="button";close.setAttribute("aria-label","Tutup");close.onclick=()=>dlg.close();
 const file=el("input");file.type="file";file.accept="image/jpeg,image/png,image/webp";file.capture="environment";file.id="proofDlgFile";
 const pick=el("label","proof-pick");pick.htmlFor="proofDlgFile";pick.append(el("span",null,"📷"),el("b",null,"Ambil / pilih foto"),el("small","muted","Foto bukti pembayaran atau serah terima"));
 const prev=el("img","proof-preview");prev.alt="";prev.hidden=true;
 const label=el("input");label.placeholder="Keterangan foto (opsional)";label.maxLength=80;
 const send=el("button","primary block","Unggah bukti & selesaikan trip");send.type="button";send.disabled=true;const msg=el("small","form-message");
 file.onchange=()=>{const f=file.files?.[0];send.disabled=!f;if(f){prev.src=URL.createObjectURL(f);prev.hidden=false;pick.classList.add("has-file")}};
 send.onclick=async()=>{send.disabled=true;send.textContent="Mengunggah…";msg.textContent="";try{await uploadProof(o,file.files[0],label.value);dlg.close();loadRoleDashboard();if(!$("#orders").hidden)loadOrders()}catch(e){msg.textContent=e.message;send.disabled=false;send.textContent="Unggah bukti & selesaikan trip"}};
 dlg.append(close,el("h3",null,"Unggah bukti · "+o.order_code),el("small","muted",shortAddr(o.pickup_label)+" → "+shortAddr(o.destination_label)),file,pick,prev,label,send,msg);
 document.body.append(dlg);dlg.addEventListener("close",()=>{if(prev.src)URL.revokeObjectURL(prev.src);dlg.remove()},{once:true});dlg.showModal()}
// ---------- lonceng notifikasi: order baru, perubahan status, peringatan (dicek tiap 1 menit) ----------
const NOTIF={since:null,items:[],alerts:{},timer:null,audio:null,baseTitle:"HGTrans",open:false};
const NOTIF_MSG={NEW_ORDER:"Order baru masuk",VERIFIED:"Order dikonfirmasi",RESCHEDULE:"Dijadwalkan ulang",PROCESS:"Sedang diproses",ON_TRIP:"Kurir sedang jalan",TRIP_COMPLETED:"Trip selesai",PENDING_PAYMENT:"Menunggu pembayaran",SUCCESS:"Order selesai",CANCEL:"Order dibatalkan"};
const CUST_MSG={VERIFIED:"Order kamu sudah dikonfirmasi",RESCHEDULE:"Jadwal order kamu diubah",ON_TRIP:"Kurir sedang menuju lokasimu",TRIP_COMPLETED:"Trip selesai, silakan selesaikan pembayaran",PENDING_PAYMENT:"Menunggu pembayaran",SUCCESS:"Order selesai, terima kasih! Yuk beri rating",CANCEL:"Order kamu dibatalkan"};
const notifKey=()=>"hg_notif_"+(me?.id||"x");
// notifikasi order hanya untuk hari ini (WIB): otomatis kosong saat ganti hari; peringatan tidak ikut terhapus
const wibToday=()=>new Date(Date.now()+7*3600e3).toISOString().slice(0,10);
const wibOf=ms=>new Date(ms+7*3600e3).toISOString().slice(0,10);
function notifPrune(){const d=wibToday(),n=NOTIF.items.length;NOTIF.items=NOTIF.items.filter(x=>wibOf(x.time)===d).slice(0,40);return NOTIF.items.length!==n}
function notifLoad(){try{NOTIF.items=JSON.parse(localStorage.getItem(notifKey())||"[]")}catch{NOTIF.items=[]}if(notifPrune())notifSave()}
function notifSave(){try{localStorage.setItem(notifKey(),JSON.stringify(NOTIF.items.slice(0,40)))}catch{}}
function notifStart(){if(!me)return;notifLoad();notifEnsureUI();clearInterval(NOTIF.timer);notifCheck();NOTIF.timer=setInterval(()=>{if(document.visibilityState==="visible")notifCheck()},60000);if(me.role==="ADMIN")renderAvailabilityBanner();notifRender()}
async function notifCheck(){try{const d=await api("/api/orders/changes"+(NOTIF.since?"?since="+encodeURIComponent(NOTIF.since):""));const first=!NOTIF.since;NOTIF.since=d.now;
 if(me.role==="ADMIN")NOTIF.alerts.stuck=d.stuck||[];
 let ding=false,added=0;const fresh=[];
 if(!first)for(const x of d.items||[]){const key=x.id+"|"+x.status+"|"+x.updated_at;if(NOTIF.items.some(n=>n.key===key))continue;
  const svc=serviceName(x),cust=me.role==="CUSTOMER";
  const title=x.is_new?(me.role==="COURIER"?"Tugas baru · "+x.order_code:"Order baru · "+x.order_code):cust?(CUST_MSG[x.status]||NOTIF_MSG[x.status]||x.status):x.order_code+" · "+(NOTIF_MSG[x.status]||x.status);
  const body=cust?x.order_code+" · "+svc+(x.courier_name&&x.status==="ON_TRIP"?" · "+x.courier_name:""):[x.customer_name,svc,me.role==="ADMIN"&&x.courier_name&&!x.is_new?"kurir "+x.courier_name:""].filter(Boolean).join(" · ");
  fresh.push({key,id:x.id,status:x.status,kind:x.is_new?"new":x.status==="CANCEL"?"cancel":x.status==="SUCCESS"?"done":"update",title,body,time:Date.now(),read:false});added++;if(x.is_new||cust)ding=true}
 if(notifPrune()&&!added)notifSave();
 if(added){NOTIF.items=[...fresh,...NOTIF.items];notifPrune();notifSave();if(ding)notifDing();notifRefreshViews()}
 notifRender()}catch{}}
function notifRefreshViews(){if(me.role==="ADMIN"){if(!$("#dashboard").hidden)loadDashboard()}else loadRoleDashboard();const ord=$("#orders");if(ord&&!ord.hidden&&!ord.contains(document.activeElement))loadOrders()}
function notifAlertList(){const a=[];
 if(me?.role==="ADMIN"){const st=NOTIF.alerts.stuck||[];if(st.length)a.push({icon:"⚠️",title:st.length+" order masih “Kurir jalan” lebih dari 24 jam",body:st.slice(0,3).map(o=>o.order_code+" ("+(o.courier_name||"tanpa kurir")+", sejak "+tglPendek(wibDay(o.updated_at))+")").join(", ")+(st.length>3?" +"+(st.length-3)+" lainnya":""),action:"Lihat",run:()=>{const fs=$("#filterStatus");if(fs)fs.value="ON_TRIP";goHistory("ACTIVE")}});
  if(NOTIF.alerts.availability===false)a.push({icon:"🗓️",title:"Kurir tersedia hari ini belum diatur",body:"Customer belum bisa memilih kurir.",action:"Atur",run:()=>{document.querySelector('[data-tab="pricing"]')?.click();document.querySelector('[data-settings-tab="availability"]')?.click()}})}
 if(me?.role==="CUSTOMER"&&NOTIF.alerts.unrated>0)a.push({icon:"⭐",title:NOTIF.alerts.unrated+" order belum kamu nilai",body:"Penilaianmu membantu kami menjaga kualitas layanan.",action:"Beri rating",run:()=>goHistory("HISTORY")});
 return a}
function notifEnsureUI(){if($("#bellBtn"))return;const acts=document.querySelector(".top-actions");if(!acts)return;
 const b=document.createElement("button");b.id="bellBtn";b.type="button";b.className="bell-btn";b.setAttribute("aria-label","Notifikasi");b.setAttribute("aria-haspopup","dialog");b.setAttribute("aria-expanded","false");
 b.innerHTML='<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg><span class="bell-badge" hidden></span>';
 b.onclick=e=>{e.stopPropagation();NOTIF.open?notifClose():notifOpen()};acts.prepend(b);
 const panel=document.createElement("div");panel.id="bellPanel";panel.className="bell-panel";panel.setAttribute("role","dialog");panel.setAttribute("aria-label","Notifikasi");panel.hidden=true;panel.onclick=e=>e.stopPropagation();document.body.append(panel);
 document.addEventListener("click",()=>{if(NOTIF.open)notifClose()});document.addEventListener("keydown",e=>{if(e.key==="Escape"&&NOTIF.open){notifClose();b.focus()}})}
function notifOpen(){NOTIF.open=true;$("#bellBtn")?.setAttribute("aria-expanded","true");if(me?.role==="ADMIN")renderAvailabilityBanner();notifRender();const p=$("#bellPanel");p.hidden=false;p.querySelector("button")?.focus({preventScroll:true})}
function notifClose(){NOTIF.open=false;$("#bellBtn")?.setAttribute("aria-expanded","false");const p=$("#bellPanel");if(p)p.hidden=true}
function timeAgo(t){const m=Math.max(0,Math.round((Date.now()-t)/60000));return m<1?"baru saja":m<60?m+" mnt lalu":m<1440?Math.round(m/60)+" jam lalu":new Date(t).toLocaleDateString("id-ID",{day:"numeric",month:"short"})}
function notifRender(){if(notifPrune())notifSave();const alerts=notifAlertList(),unread=NOTIF.items.filter(n=>!n.read).length,count=unread+alerts.length;
 const badge=document.querySelector("#bellBtn .bell-badge");if(badge){badge.hidden=!count;badge.textContent=count>9?"9+":String(count)}
 $("#bellBtn")?.setAttribute("aria-label",count?"Notifikasi, "+count+" baru":"Notifikasi");
 document.title=(unread?"("+unread+") ":"")+NOTIF.baseTitle;
 const p=$("#bellPanel");if(!p||p.hidden&&!NOTIF.open)return;
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 p.replaceChildren();const head=el("div","bell-head");head.append(el("b",null,"Notifikasi"));const hb=el("div","bell-head-acts");if(unread){const all=el("button","link-btn","Tandai dibaca");all.type="button";all.onclick=()=>{NOTIF.items.forEach(n=>n.read=true);notifSave();notifRender()};hb.append(all)}if(NOTIF.items.length){const clr=el("button","link-btn danger-link","Hapus semua");clr.type="button";clr.onclick=()=>{NOTIF.items=[];notifSave();notifRender()};hb.append(clr)}head.append(hb);p.append(head);
 const scroll=el("div","bell-scroll");p.append(scroll);
 if(alerts.length){scroll.append(el("small","bell-sec","Perlu perhatian"));alerts.forEach(a=>{const it=el("div","bell-alert");const tx=el("div");tx.append(el("b",null,a.title),el("small",null,a.body));const go=el("button","secondary compact",a.action);go.type="button";go.onclick=()=>{notifClose();a.run()};it.append(el("span","bell-ic",a.icon),tx,go);scroll.append(it)})}
 if(NOTIF.items.length){scroll.append(el("small","bell-sec","Hari ini"));NOTIF.items.forEach(n=>{const row=el("div","bell-row"+(n.read?"":" unread"));const it=el("button","bell-item k-"+n.kind);it.type="button";const tx=el("div");tx.append(el("b",null,n.title),el("small",null,n.body),el("time",null,timeAgo(n.time)));it.append(el("span","bell-ic",{new:"🆕",update:"🔄",done:"✅",cancel:"✖️"}[n.kind]||"🔔"),tx);it.onclick=()=>{n.read=true;notifSave();notifClose();notifRender();openOrderFromNotif(n)};const del=el("button","bell-del","✕");del.type="button";del.setAttribute("aria-label","Hapus notifikasi "+n.title);del.title="Hapus";del.onclick=e=>{e.stopPropagation();NOTIF.items=NOTIF.items.filter(x=>x!==n);notifSave();notifRender()};row.append(it,del);scroll.append(row)})}
 if(!alerts.length&&!NOTIF.items.length){const e=el("div","bell-empty");e.append(el("span",null,"🔔"),el("b",null,"Belum ada notifikasi"),el("small","muted",(me?.role==="CUSTOMER"?"Kabar status order kamu akan muncul di sini.":"Order baru dan perubahan status muncul di sini, dicek tiap 1 menit.")+" Notifikasi order dikosongkan otomatis setiap hari."));scroll.append(e)}}
function openOrderFromNotif(n){openOrderIds.add(n.id);goHistory(isActiveFor({status:n.status},me?.role)?"ACTIVE":"HISTORY");let tries=0;const t=setInterval(()=>{const x=document.querySelector('.order-disclosure[data-order-id="'+CSS.escape(n.id)+'"]');if(x||++tries>20){clearInterval(t);x?.closest(".order-card")?.scrollIntoView({behavior:"smooth",block:"center"});x?.closest(".order-card")?.classList.add("flash")}},150)}
function notifDing(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;const ctx=NOTIF.audio||(NOTIF.audio=new C());if(ctx.state==="suspended")ctx.resume();const t0=ctx.currentTime;[[880,0],[1318.5,.16]].forEach(([f,d])=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type="sine";o.frequency.value=f;g.gain.setValueAtTime(0,t0+d);g.gain.linearRampToValueAtTime(.25,t0+d+.02);g.gain.exponentialRampToValueAtTime(.001,t0+d+.45);o.connect(g).connect(ctx.destination);o.start(t0+d);o.stop(t0+d+.5)})}catch{}}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&NOTIF.timer)notifCheck()});
document.addEventListener("pointerdown",()=>{try{if(NOTIF.audio?.state==="suspended")NOTIF.audio.resume()}catch{}},{passive:true});
function wibDay(t){const ms=Date.parse(String(t||"").replace(" ","T")+(String(t||"").includes("Z")?"":"Z"));return Number.isFinite(ms)?new Date(ms+7*3600e3).toISOString().slice(0,10):String(t||"").slice(0,10)}
/* ---------- dashboard admin ---------- */
const SVC=[{key:"RIDE_BIKE",label:"HG Ride Bike",short:"Bike",color:"var(--svc-bike)"},{key:"RIDE_CAR",label:"HG Ride Car",short:"Car",color:"var(--svc-car)"},{key:"EXPRESS",label:"HG Express",short:"Express",color:"var(--svc-express)"}];
let dashRange={preset:"30"};
const fmtN=n=>Number(n||0).toLocaleString("id-ID");
const fmtShort=n=>{n=Number(n)||0;return n>=1e9?(n/1e9).toLocaleString("id-ID",{maximumFractionDigits:1})+" M":n>=1e6?(n/1e6).toLocaleString("id-ID",{maximumFractionDigits:1})+" jt":n>=1e3?(n/1e3).toLocaleString("id-ID",{maximumFractionDigits:0})+" rb":String(n)};
const pct=(a,b)=>b?Math.round(a/b*100):0;
function dashDates(){const t=todayWIB();if(dashRange.preset==="custom")return[dashRange.from,dashRange.to];if(dashRange.preset==="month")return[t.slice(0,8)+"01",t];const n=Number(dashRange.preset);return[addDays(t,-(n-1)),t]}
async function renderAdminDashboard(){
 const root=$("#adminDashboard");if(!root||me?.role!=="ADMIN")return;root.hidden=false;["#dashboardMetrics","#dashboardSummary"].forEach(x=>{const e=$(x);if(e)e.hidden=true});
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 if(!root.querySelector(".dash-filters")){
  const f=el("div","dash-filters");const seg=el("div","segmented dash-presets");
  [["7","7 hari"],["30","30 hari"],["month","Bulan ini"],["90","90 hari"]].forEach(([v,t])=>{const b=el("button",v===dashRange.preset?"active":"",t);b.type="button";b.dataset.preset=v;b.onclick=()=>{dashRange={preset:v};seg.querySelectorAll("button").forEach(x=>x.classList.toggle("active",x===b));renderAdminDashboard()};seg.append(b)});
  const fr=el("input");fr.type="date";fr.setAttribute("aria-label","Dari tanggal");const to=el("input");to.type="date";to.setAttribute("aria-label","Sampai tanggal");
  const custom=()=>{if(fr.value&&to.value&&to.value>=fr.value){dashRange={preset:"custom",from:fr.value,to:to.value};seg.querySelectorAll("button").forEach(x=>x.classList.remove("active"));renderAdminDashboard()}};fr.onchange=to.onchange=custom;
  const cw=el("div","dash-custom");cw.append(fr,el("span","muted","–"),to);f.append(seg,cw);root.append(f,el("div","dash-body"));
 }
 const [from,to]=dashDates();root.querySelector(".dash-custom input:first-child").value=from;root.querySelectorAll(".dash-custom input")[1].value=to;
 const body=root.querySelector(".dash-body");body.classList.add("loading");
 let d;try{d=await api("/api/admin/analytics?from="+from+"&to="+to)}catch(e){body.textContent="Dashboard belum dapat dimuat: "+e.message;return}
 body.classList.remove("loading");body.replaceChildren();
 // status saat ini
 const live=el("div","dash-live");[["Perlu tindakan",d.live.need_action,"Order baru, dikonfirmasi, dijadwal ulang"],["Kurir jalan",d.live.on_trip,"Sedang dalam perjalanan"],["Menunggu pembayaran",d.live.awaiting_payment,"Trip selesai, belum lunas"]].forEach(([t,n,h])=>{const c=el("button","live-chip");c.type="button";c.title=h;c.append(el("b",null,fmtN(n)),el("span",null,t));c.onclick=()=>document.querySelector('[data-tab="orders"]')?.click();live.append(c)});
 body.append(live);
 // KPI
 const delta=(cur,prev,money)=>{const s=el("small","kpi-delta");if(!prev&&!cur){s.textContent="—";return s}if(!prev){s.textContent="Baru · periode lalu 0";s.classList.add("up");return s}const ch=Math.round((cur-prev)/prev*100);s.textContent=(ch>0?"▲ ":ch<0?"▼ ":"● ")+Math.abs(ch)+"% vs "+d.days+" hari sebelumnya";s.classList.add(ch>0?"up":ch<0?"down":"flat");s.title="Periode lalu: "+(money?rupiah(prev):fmtN(prev));return s};
 const kpis=el("div","dash-kpis"),T=d.totals,P=d.previous;
 const kpi=(label,value,sub,extra)=>{const c=el("article","kpi");c.append(el("small",null,label),el("strong",null,value));if(sub)c.append(sub);if(extra)c.append(el("small","kpi-note",extra));kpis.append(c)};
 kpi("Total order",fmtN(T.orders),delta(T.orders,P.orders),T.cancelled?fmtN(T.cancelled)+" dibatalkan":"");
 kpi("Revenue (lunas)",rupiah(T.revenue),delta(T.revenue,P.revenue,true),"Bersih perusahaan "+rupiah(T.company_net));
 kpi("Order selesai",pct(T.completed,T.orders)+"%",null,fmtN(T.completed)+" dari "+fmtN(T.orders)+" order");
 kpi("Rating customer",d.ratings.count?Number(d.ratings.avg).toLocaleString("id-ID",{maximumFractionDigits:1})+" ★":"—",null,d.ratings.count?fmtN(d.ratings.count)+" ulasan":"Belum ada ulasan di periode ini");
 body.append(kpis);
 // perbandingan layanan
 const svcSec=el("section","dash-card");svcSec.append(el("h3",null,"Perbandingan layanan"),el("p","muted dash-sub","Jumlah order dan revenue lunas per layanan, "+tglRange(from,to)+"."));
 const grid=el("div","svc-grid"),totO=d.services.reduce((a,x)=>a+x.orders,0),totR=d.services.reduce((a,x)=>a+x.revenue,0);
 SVC.forEach(sv=>{const x=d.services.find(y=>y.service===sv.key)||{orders:0,revenue:0,completed:0};const c=el("article","svc-card");c.style.setProperty("--c",sv.color);
  const h=el("div","svc-head");h.append(el("i","swatch"),el("b",null,sv.label));
  const share=(label,val,of,text)=>{const w=el("div","share");const top=el("div","share-top");top.append(el("span",null,label),el("b",null,text));const bar=el("div","share-bar");const fill=el("i");fill.style.width=pct(val,of)+"%";bar.append(fill);w.append(top,bar,el("small","muted",pct(val,of)+"% dari total"));w.title=label+" "+sv.label+": "+text+" ("+pct(val,of)+"%)";return w};
  c.append(h,share("Order",x.orders,totO,fmtN(x.orders)),share("Revenue",x.revenue,totR,rupiah(x.revenue)),el("small","muted",fmtN(x.completed)+" selesai"+(x.cancelled?" · "+fmtN(x.cancelled)+" batal":"")));grid.append(c)});
 svcSec.append(grid);body.append(svcSec);
 // tren harian (batang bertumpuk)
 const trend=el("section","dash-card");const th=el("div","dash-card-head");th.append(el("h3",null,"Order per hari"));const tgl=el("button","link-btn","Lihat tabel");tgl.type="button";th.append(tgl);trend.append(th);
 const legend=el("div","legend");SVC.forEach(sv=>{const l=el("span");l.style.setProperty("--c",sv.color);l.append(el("i","swatch"),document.createTextNode(sv.label));legend.append(l)});trend.append(legend);
 const days=[];for(let x=from;x<=to;x=addDays(x,1))days.push(x);
 const byDay=Object.fromEntries(days.map(x=>[x,{RIDE_BIKE:0,RIDE_CAR:0,EXPRESS:0,rev:0}]));d.daily.forEach(r=>{if(byDay[r.day]){byDay[r.day][r.service]+=r.orders;byDay[r.day].rev+=r.revenue}});
 const max=Math.max(1,...days.map(x=>SVC.reduce((a,sv)=>a+byDay[x][sv.key],0))),step=max<=5?1:max<=10?2:Math.ceil(max/4/5)*5,top=Math.ceil(max/step)*step;
 const chart=el("div","stack-chart");const plot=el("div","stack-plot");const axis=el("div","stack-axis");
 for(let v=0;v<=top;v+=step){const g=el("div","gridline");g.style.bottom=(v/top*100)+"%";g.append(el("span",null,fmtN(v)));plot.append(g)}
 const tip=el("div","viz-tip");tip.hidden=true;
 const every=Math.ceil(days.length/(innerWidth<640?6:12));
 days.forEach((x,i)=>{const col=el("div","stack-col");const tot=SVC.reduce((a,sv)=>a+byDay[x][sv.key],0);const stack=el("div","stack");stack.style.height=(tot/top*100)+"%";
  SVC.forEach(sv=>{const n=byDay[x][sv.key];if(!n)return;const seg=el("i");seg.style.background=sv.color;seg.style.flexGrow=n;stack.append(seg)});
  col.append(stack);const lab=el("span","stack-x",i%every===0||i===days.length-1?tglPendek(x):"");axis.append(lab);
  col.onmouseenter=col.onfocus=()=>{tip.replaceChildren(el("b",null,tanggalID(x)));SVC.forEach(sv=>{const r=el("div","tip-row");r.style.setProperty("--c",sv.color);r.append(el("i","swatch"),el("span",null,sv.label),el("b",null,fmtN(byDay[x][sv.key])));tip.append(r)});tip.append(el("div","tip-total","Total "+fmtN(tot)+" order · revenue "+rupiah(byDay[x].rev)));tip.hidden=false;const pr=chart.getBoundingClientRect(),cr=col.getBoundingClientRect();tip.style.left=Math.max(0,Math.min(pr.width-220,cr.left-pr.left+cr.width/2-110))+"px"};
  col.onmouseleave=col.onblur=()=>{tip.hidden=true};col.tabIndex=0;col.setAttribute("aria-label",tanggalID(x)+": "+tot+" order");plot.append(col)});
 chart.append(plot,axis,tip);trend.append(chart);
 const tbl=el("div","table-wrap dash-table");tbl.hidden=true;tbl.innerHTML="<table><thead><tr><th>Tanggal</th>"+SVC.map(sv=>"<th>"+sv.short+"</th>").join("")+"<th>Total</th><th>Revenue lunas</th></tr></thead><tbody>"+days.slice().reverse().map(x=>{const t=SVC.reduce((a,sv)=>a+byDay[x][sv.key],0);return "<tr><td>"+tglPendek(x)+"</td>"+SVC.map(sv=>"<td>"+fmtN(byDay[x][sv.key])+"</td>").join("")+"<td><b>"+fmtN(t)+"</b></td><td>"+rupiah(byDay[x].rev)+"</td></tr>"}).join("")+"</tbody></table>";
 tgl.onclick=()=>{tbl.hidden=!tbl.hidden;chart.hidden=!tbl.hidden;legend.hidden=!tbl.hidden;tgl.textContent=tbl.hidden?"Lihat tabel":"Lihat grafik"};trend.append(tbl);body.append(trend);
 // kurir teratas + rating
 const two=el("div","dash-two");
 const cs=el("section","dash-card");cs.append(el("h3",null,"Kurir dengan order terbanyak"),el("p","muted dash-sub","Diurutkan dari order selesai di periode ini."));
 if(!d.top_couriers.length)cs.append(el("p","muted","Belum ada order yang dikerjakan kurir di periode ini."));
 else{const maxC=Math.max(1,...d.top_couriers.map(c=>c.completed));const list=el("ol","leader");d.top_couriers.forEach((c,i)=>{const li=el("li");const rank=el("span","rank"+(i<3?" rank-top":""),String(i+1));const who=el("div","who");const nm=el("button","courier-link",c.name);nm.type="button";nm.title="Lihat detail order & rating "+c.name;nm.onclick=()=>openCourierDetail(c.id,from,to);who.append(nm);const meta=el("small","muted",(c.vehicle?(COURIER_VEH[c.vehicle]||c.vehicle):"Kendaraan ?")+(c.deleted?" · akun dihapus":""));who.append(meta);
  const bar=el("div","leader-bar");const fill=el("i");fill.style.width=(c.completed/maxC*100)+"%";bar.append(fill);who.append(bar);
  const nums=el("div","nums");nums.append(el("b",null,fmtN(c.completed)+" selesai"),el("small","muted",rupiah(c.earnings)),el("small","rating-mini",c.rating_count?Number(c.avg_rating).toLocaleString("id-ID",{maximumFractionDigits:1})+" ★ ("+c.rating_count+")":"belum dirating"));
  li.append(rank,who,nums);list.append(li)});cs.append(list)}
 const rs=el("section","dash-card");const rh=el("div","dash-card-head");rh.append(el("h3",null,"Rating customer"));const dl=el("button","secondary compact","⬇ Unduh CSV");dl.type="button";dl.title="Unduh rating untuk order yang dibuat di rentang tanggal ini";rh.append(dl);rs.append(rh);
 let star=0;dl.onclick=async()=>{const old=dl.textContent;dl.disabled=true;dl.textContent="Menyiapkan…";try{const res=await fetch("/api/admin/ratings/export?from="+from+"&to="+to+(star?"&rating="+star:""),{credentials:"same-origin",headers:{accept:"text/csv"}});if(!res.ok){const e=await res.json().catch(()=>({}));throw new Error(e.error||"Gagal mengunduh ("+res.status+")")}const name=(/filename="?([^";]+)/.exec(res.headers.get("content-disposition")||"")||[])[1]||"HGTrans_rating_"+from+"_"+to+".csv";const url=URL.createObjectURL(await res.blob()),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000)}catch(e){alert(e.message)}finally{dl.disabled=false;dl.textContent=old}};
 if(!d.ratings.count){rs.append(el("p","muted","Belum ada rating di periode ini. Customer bisa memberi rating dari History setelah order selesai."))}
 else{const big=el("div","rating-big");big.append(el("strong",null,Number(d.ratings.avg).toLocaleString("id-ID",{maximumFractionDigits:1})),el("span","rating-stars",stars(d.ratings.avg)),el("small","muted",fmtN(d.ratings.count)+" ulasan"));rs.append(big,tagSummary(d.ratings.tags));
  const rv=el("div","reviews"),title=el("h4",null,"Ulasan terbaru");
  const load=async k=>{star=k;title.textContent=k?"Ulasan "+k+" bintang":"Ulasan terbaru";dl.textContent=k?"⬇ Unduh CSV ("+k+" ★)":"⬇ Unduh CSV";rv.classList.add("loading");try{const r=await api("/api/admin/ratings?from="+from+"&to="+to+"&limit=50"+(k?"&rating="+k:""));ratingList(rv,r.items,null,true)}catch(e){rv.textContent=e.message}finally{rv.classList.remove("loading")}};
  rs.append(starFilter(d.ratings.dist,d.ratings.count,load),title,rv);ratingList(rv,d.ratings.recent,null,true)}
 two.append(cs,rs);body.append(two);
}
function tglRange(a,b){return a===b?tanggalID(a):tglPendek(a)+" – "+tglPendek(b)+" "+b.slice(0,4)}
let cpContactsCache=null;
async function cpContacts(){if(cpContactsCache)return cpContactsCache;try{const d=await api("/api/contacts");cpContactsCache=d.admins||[]}catch{cpContactsCache=[]}return cpContactsCache}
async function openWaDialog(o,couriers,text){
 const el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!=null)x.textContent=t;return x};
 const courierPhone=o.courier_phone||((couriers||[]).find(x=>x.id===o.courier_id)||{}).phone;
 const opts=me.role==="ADMIN"?[["courier","Kurir"],["customer","Customer"],["other","Lainnya (pilih kontak/grup)"]]:[["admin","Admin"],["customer","Customer"],["other","Lainnya (pilih kontak/grup)"]];
 const admins=me.role==="ADMIN"?[]:await cpContacts();
 const dlg=el("dialog","wa-recipient-dialog"),title=el("h3",null,"Kirim WhatsApp ke"),hint=el("p","muted","Pilih penerima pesan.");
 const target=el("select");target.setAttribute("aria-label","Penerima WhatsApp");opts.forEach(([v,t])=>target.add(new Option(t,v)));
 const tplSel=el("select");tplSel.setAttribute("aria-label","Template pesan");[["pickup","Template: sedang menuju lokasi jemput"],["arrived","Template: sudah sampai di lokasi jemput"],["detail","Detail order (tanpa template)"]].forEach(([v,t])=>tplSel.add(new Option(t,v)));tplSel.hidden=true;
 const cpSel=el("select");cpSel.setAttribute("aria-label","Pilih admin");admins.forEach(a=>cpSel.add(new Option(a.name+" · "+a.phone,a.id)));cpSel.hidden=true;
 const desc=()=>{const v=target.value;cpSel.hidden=!(v==="admin"&&admins.length>1);tplSel.hidden=!(me.role==="COURIER"&&v==="customer");
  hint.textContent=v==="other"?"WhatsApp akan dibuka agar kamu bisa memilih kontak atau grup tujuan.":v==="admin"?(admins.length?(admins.length>1?"Pilih admin yang dituju.":"Ke admin "+admins[0].name+"."):"Belum ada nomor admin yang ditetapkan sebagai kontak. Pilih Lainnya atau hubungi admin."):v==="courier"?(courierPhone?"Ke kurir "+(o.courier_name||"")+".":"Kurir belum ditugaskan."):(o.customer_phone?"Ke "+(o.customer_name||"customer")+" ("+o.customer_phone+").":"Nomor customer belum tersedia.")};
 target.onchange=desc;desc();
 const actions=el("div","wa-dialog-actions"),cancel=el("button","ghost","Batal"),go=el("button","primary","Lanjut ke WhatsApp");cancel.type=go.type="button";cancel.onclick=()=>dlg.close();
 go.onclick=()=>{const v=target.value;if(v==="other"){window.open("https://wa.me/?text="+encodeURIComponent(text),"_blank","noopener");dlg.close();return}
  const phone=v==="admin"?(admins.length>1?(admins.find(a=>a.id===cpSel.value)||{}).phone:admins[0]?.phone):v==="courier"?courierPhone:o.customer_phone;
  if(!waNumber(phone)){alert(v==="admin"?"Belum ada nomor admin yang ditetapkan sebagai kontak.":v==="courier"?"Nomor HP kurir belum tersedia atau kurir belum ditugaskan.":"Nomor HP customer belum tersedia.");return}
  bukaWA(phone,me.role==="COURIER"&&v==="customer"&&tplSel.value!=="detail"?pickupTemplate(o,tplSel.value):text);dlg.close()};
 actions.append(cancel,go);dlg.append(title,hint,target,tplSel,cpSel,actions);document.body.append(dlg);dlg.addEventListener("close",()=>dlg.remove(),{once:true});dlg.showModal();
}
let ordersRenderSequence=0;
// GET yang sama dalam waktu berdekatan cukup dikirim sekali (mis. dashboard & History saat aplikasi dibuka)
var _shared=new Map();
function apiShared(url,ttl=3000){const hit=_shared.get(url);if(hit&&Date.now()-hit.t<ttl)return hit.p;const p=api(url).catch(e=>{_shared.delete(url);throw e});_shared.set(url,{t:Date.now(),p});return p}
function apiSharedClear(prefix){for(const k of [..._shared.keys()])if(k.startsWith(prefix))_shared.delete(k)}
let _couriers=null;
async function activeCouriers(){if(_couriers&&Date.now()-_couriers.t<60000)return _couriers.list;const ud=await api("/api/admin/users");const list=(ud.users||[]).filter(x=>x.role==="COURIER"&&x.active);_couriers={t:Date.now(),list};return list}
async function loadOrders(){
 const renderId=++ordersRenderSequence,root=$("#orderList");
 [...root.querySelectorAll(".order-disclosure[open]")].forEach(x=>openOrderIds.add(x.dataset.orderId));
 try{
  {const ft=$("#filterDateTo"),tdy=todayWIB();if(ft&&ft.dataset.manual!=="1"&&ft.value&&ft.value<tdy)ft.value=tdy}
  let q="";if(me.role==="ADMIN"){const f0=$("#filterDateFrom")?.value||"",t0=$("#filterDateTo")?.value||"";const sf0=$("#filterService")?.value||"ALL",st0=$("#filterStatus")?.value||"ALL";q="?view="+adminOrderView+(adminOrderView!=="ACTIVE"&&f0&&t0?"&from="+f0+"&to="+t0:"")+(sf0!=="ALL"?"&type="+sf0:"")+(st0!=="ALL"?"&status="+encodeURIComponent(st0):"")}
  const d=await (q?api("/api/orders"+q):apiShared("/api/orders"));if(renderId!==ordersRenderSequence)return;
  let orders=d.orders||[];if(adminOrderView==='ACTIVE')orders=orders.filter(o=>isActiveFor(o,me?.role));else if(adminOrderView==='HISTORY')orders=orders.filter(o=>!isActiveFor(o,me?.role));const sf=$("#filterService")?.value||"ALL",st=$("#filterStatus")?.value||"ALL",from=$("#filterDateFrom")?.value||"",to=$("#filterDateTo")?.value||"";
  if(sf!=="ALL")orders=orders.filter(o=>o.type===sf);if(st!=="ALL")orders=orders.filter(o=>o.status===st);const useDate=adminOrderView!=="ACTIVE";const to2=$("#filterDateTo")?.value||"";["#filterDateFrom","#filterDateTo"].forEach(id=>{const f=$(id)?.closest("label")||$(id)?.parentElement;if(f)f.hidden=!useDate});if(useDate&&from)orders=orders.filter(o=>wibDay(o.created_at)>=from);if(useDate&&to2)orders=orders.filter(o=>wibDay(o.created_at)<=to2);
  let couriers=[];if(me.role==="ADMIN")couriers=await activeCouriers();if(renderId!==ordersRenderSequence)return;
  root.replaceChildren();if(d.more){const n=document.createElement("p");n.className="muted orders-more";n.textContent="Menampilkan 200 order terbaru. Persempit rentang tanggal atau filter untuk melihat order yang lebih lama.";root.append(n)}const totalPages=Math.max(1,Math.ceil(orders.length/ordersPageSize));ordersPage=Math.min(ordersPage,totalPages);const pageItems=orders.slice((ordersPage-1)*ordersPageSize,ordersPage*ordersPageSize);if(!orders.length){$('#orderPagination')?.replaceChildren();root.innerHTML='<div class="empty">Belum ada order untuk filter ini.</div>';return}
  const labels=STATUS_LABEL;
  const button=(parent,label,cls,fn)=>{const b=document.createElement("button");b.type="button";b.className=cls||"secondary";b.textContent=label;b.onclick=e=>fn(b,e);parent.append(b);return b};
  const line=parent=>{const x=document.createElement("div");x.className="assignline";parent.append(x);return x};
  const select=(parent,items,label)=>{const s=document.createElement("select");s.setAttribute("aria-label",label);items.forEach(([v,t])=>{const o=document.createElement("option");o.value=v;o.textContent=t;s.append(o)});parent.append(s);return s};
  const patch=async(btn,path,payload)=>{btn.disabled=true;try{await api(path,{method:"PATCH",body:JSON.stringify(payload)});await loadOrders()}catch(e){alert(e.message);btn.disabled=false}};
  pageItems.forEach(o=>{
   const card=document.createElement("article");card.className="order order-card";
   const head=document.createElement("div");head.className="orderhead";const code=document.createElement("b");code.textContent=o.order_code;const badge=document.createElement("span");badge.className="pill status-"+String(o.status).toLowerCase();badge.textContent=labels[o.status]||o.status;head.append(code,badge);card.append(head,addrLine(o));card.append(orderTimeline(o));if(me.role!=="ADMIN"&&o.status==="SUCCESS")card.append(ratingBlock(o));if(me.role==="COURIER"&&o.courier_id===me.id&&o.status==="ON_TRIP")card.append(navLinks(o));if(me.role==="CUSTOMER"&&["SUCCESS","CANCEL"].includes(o.status)){const ra=document.createElement("button");ra.type="button";ra.className="secondary compact reorder-btn";ra.textContent="↻ Pesan lagi";ra.onclick=()=>reorder(o);card.append(ra)}
   const people=document.createElement("div");people.className="order-people";
   const c=document.createElement("div");c.innerHTML="<small>CUSTOMER</small>";const cn=document.createElement("b");cn.textContent=o.customer_name||"—";c.append(cn);
   const k=document.createElement("div");k.innerHTML="<small>KURIR</small>";const kn=document.createElement("b");kn.textContent=o.courier_name||"Belum ditugaskan";k.append(kn);people.append(c,k);card.append(people);
   const details=document.createElement("details");details.className="order-disclosure";details.dataset.orderId=o.id;details.open=openOrderIds.has(o.id);details.addEventListener("toggle",()=>{if(details.open)openOrderIds.add(o.id);else openOrderIds.delete(o.id)});
   const sum=document.createElement("summary");sum.textContent=me.role==="ADMIN"?"Detail & tindakan":"Lihat detail";details.append(sum);
   const body=document.createElement("div");body.className="order-detail-body";const grid=document.createElement("div");grid.className="order-info-grid";
   const info=(name,value)=>{const x=document.createElement("div"),a=document.createElement("small"),b=document.createElement("span");a.textContent=name;b.textContent=value||"—";x.append(a,b);grid.append(x)};
   info("Layanan",serviceName(o));info("Jadwal",String(o.pickup_datetime||"").replace("T"," "));info("No. HP",o.customer_phone);info("Penerima",o.recipient_name);info("Jemput",o.pickup_label);info("Tujuan",o.destination_label);info("Jarak",Number(o.distance_km||0).toFixed(1)+" km");if(me.role!=="CUSTOMER")info("Tarif customer",rupiah(o.total_payment||o.price||0));if(me.role==="COURIER")info("Pendapatan kurir",rupiah(o.courier_share||0));if(me.role==="CUSTOMER")info("Total bayar",rupiah(o.total_payment||o.price||0));if(o.preferred_courier_id&&!o.courier_id)info("Kurir pilihan customer",(o.preferred_courier_name||"-")+(me.role==="CUSTOMER"?" (menunggu konfirmasi admin)":""));if(o.rating)info("Rating customer","★".repeat(o.rating)+"☆".repeat(5-o.rating)+(o.rating_comment?" · “"+o.rating_comment+"”":""));info("Metode bayar",o.payment_method);info("Dibuat",o.created_at?new Date(o.created_at+"Z").toLocaleString("id-ID"):"—");
   if(me.role==="ADMIN"){info("Bagian kurir",rupiah(o.courier_share||0));info("Bersih perusahaan",rupiah(o.company_share||0))}if(o.notes)info("Catatan",o.notes);body.append(grid);
   const waLines=o.type==="RIDE"?["*HG RIDE — DETAIL ORDER*","Order No: *"+o.order_code+"*","Customer: "+(o.customer_name||"")+" ("+(o.customer_phone||"-")+")","Jadwal: "+(o.pickup_datetime||"-"),"Kendaraan: "+vehicleName(o.vehicle)+" ("+(o.passenger_count||1)+" org)","Jemput: "+o.pickup_label,"Tujuan: "+o.destination_label,"Jarak: "+o.distance_km+" km","Total Argo: *"+rupiah(o.total_payment||o.price)+"* ("+(o.payment_method||"Individual")+")",o.notes?"Catatan: "+o.notes:""]:["*HG EXPRESS — DETAIL ORDER*","Order No: *"+o.order_code+"*","Jenis layanan: "+levelName(o),"Pengirim: "+(o.customer_name||"")+" ("+(o.customer_phone||"-")+")","Penerima: "+(o.recipient_name||"-")+" ("+(o.recipient_phone||"-")+")","Barang: "+(o.item_type||"-")+" ("+(o.item_weight_kg||"-")+" kg)","Jemput: "+o.pickup_label,"Tujuan: "+o.destination_label,"Jadwal: "+(o.pickup_datetime||"-"),"Jarak: "+o.distance_km+" km","Total Argo: "+rupiah(o.total_payment||o.price||0)];
   const wa=line(body);wa.classList.add("wa-actions");button(wa,"Salin teks","secondary",async b=>{try{await navigator.clipboard.writeText(waLines.filter(Boolean).join("\n"));b.textContent="Tersalin ✓"}catch{alert("Tidak dapat menyalin teks.")}});
   const send=document.createElement("button");send.type="button";send.className="secondary";send.textContent="Kirim WhatsApp";send.onclick=()=>openWaDialog(o,couriers,waLines.filter(Boolean).join("\n"));wa.append(send);
   if(me.role==="CUSTOMER"&&!["SUCCESS","CANCEL"].includes(o.status)){const pay=document.createElement("button");pay.type="button";pay.className="primary";pay.textContent="Bayar (QRIS)";pay.onclick=()=>openQris(o);wa.append(pay)}
   if(me.role==="ADMIN")body.append(adminActions(o,couriers,waLines.filter(Boolean).join("\n"),patch));
   const proof=document.createElement("div");proof.className="proof-box";const pt=document.createElement("b");pt.textContent="Foto bukti";proof.append(pt);const list=document.createElement("div");list.className="proof-list";list.textContent="Memuat bukti…";proof.append(list);body.append(proof);
   fetch("/api/orders/"+encodeURIComponent(o.id)+"/proofs",{credentials:"same-origin"}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||"Gagal memuat bukti");list.replaceChildren();if(!d.proofs?.length){list.textContent="Belum ada foto bukti.";return}d.proofs.forEach(pr=>{const item=document.createElement("div");item.className="proof-item";const url="/api/proofs/"+encodeURIComponent(pr.id),img=document.createElement("img");img.src=url;img.alt=pr.label||"Bukti pembayaran";img.loading="lazy";img.onclick=()=>{let dlg=document.querySelector("#proofLightbox");if(!dlg){dlg=document.createElement("dialog");dlg.id="proofLightbox";dlg.className="proof-lightbox";dlg.innerHTML='<form method="dialog"><button class="ghost">Close ✕</button></form><img alt="Foto bukti">';document.body.append(dlg);dlg.addEventListener("click",e=>{if(e.target===dlg)dlg.close()})}dlg.querySelector("img").src=url;dlg.showModal()};const cap=document.createElement("span");cap.textContent=(pr.label||"Bukti")+" · "+new Date(pr.created_at+"Z").toLocaleString("id-ID");item.append(img,cap);list.append(item)})}).catch(e=>{list.textContent=e.message});
   if(me.role==="COURIER"&&o.courier_id===me.id&&o.status==="ON_TRIP"){const up=document.createElement("div");up.className="proof-upload";const file=document.createElement("input");file.type="file";file.accept="image/jpeg,image/png,image/webp";file.capture="environment";const label=document.createElement("input");label.placeholder="Keterangan foto (opsional)";label.maxLength=80;const send=button(up,"Unggah bukti","primary compact",async b=>{if(!file.files?.[0]){alert("Pilih foto terlebih dahulu.");return}b.disabled=true;try{await uploadProof(o,file.files[0],label.value);await loadOrders();loadRoleDashboard()}catch(e){alert(e.message);b.disabled=false}});up.prepend(file,label);proof.append(up)}
   details.append(body);card.append(details);root.append(card);
  });
  const pager=$('#orderPagination');if(pager){pager.replaceChildren();const info=document.createElement('span');info.textContent='Halaman '+ordersPage+' dari '+totalPages+' · '+orders.length+' order';const prev=document.createElement('button');prev.className='secondary';prev.textContent='Sebelumnya';prev.disabled=ordersPage<=1;prev.onclick=()=>{ordersPage--;loadOrders()};const next=document.createElement('button');next.className='secondary';next.textContent='Berikutnya';next.disabled=ordersPage>=totalPages;next.onclick=()=>{ordersPage++;loadOrders()};pager.append(prev,info,next)}
 }catch(e){if(renderId===ordersRenderSequence)root.textContent=e.message}
}
async function compressProofImage(file){try{if(!("createImageBitmap" in window))return file;const bitmap=await createImageBitmap(file),scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext("2d");ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.78));return blob&&blob.size<file.size?new File([blob],"proof.jpg",{type:"image/jpeg"}):blob?new File([blob],"proof.jpg",{type:"image/jpeg"}):file}catch{return file}}
let activeUserRole="ADMIN";
async function loadUsers(){_couriers=null;
 try{
  const d=await api("/api/admin/users"),root=$("#userList");root.replaceChildren();
  const table=document.createElement("div");table.className="table-wrap";table.innerHTML="<table class=\"users-table\"><thead><tr><th>Nama</th><th>Email</th><th>Telepon</th>"+(activeUserRole==="COURIER"?"<th>Kendaraan</th>":"")+"<th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody></tbody></table>";root.append(table);
  const users=(d.users||[]).filter(u=>u.role===activeUserRole);
  if(!users.length){root.innerHTML='<div class="empty">Belum ada akun '+({ADMIN:"admin",COURIER:"kurir",CUSTOMER:"customer"}[activeUserRole])+".</div>";return}
  users.forEach(u=>{
   const el=document.createElement("tr");el.className="user-row";
   const nameCell=document.createElement("td");nameCell.textContent=u.name;
   const emailCell=document.createElement("td");emailCell.textContent=u.email||"-";
   const phoneCell=document.createElement("td");phoneCell.textContent=u.phone||"-";
   const roleCell=document.createElement("td");roleCell.textContent=({ADMIN:"Admin",COURIER:"Courier",CUSTOMER:"Customer"}[u.role]);
   const statusCell=document.createElement("td");const status=document.createElement("span");status.className="pill";status.textContent=u.active?"Aktif":"Nonaktif";statusCell.append(status);
   const actions=document.createElement("div");actions.className="user-actions";
   const toggle=document.createElement("button");toggle.type="button";toggle.className="secondary";toggle.textContent=u.active?"Disable":"Enable";toggle.disabled=u.id===me.id;
   toggle.onclick=async()=>{toggle.disabled=true;try{await api("/api/admin/users/"+encodeURIComponent(u.id)+"/active",{method:"PATCH",body:JSON.stringify({active:!u.active})});await loadUsers()}catch(e){alert(e.message);toggle.disabled=false}};
   const reset=document.createElement("button");reset.type="button";reset.className="secondary";reset.textContent="Reset Password";
   reset.onclick=async()=>{const password=prompt("Masukkan password baru (minimal 12 karakter) untuk "+u.name+":");if(password===null)return;if(password.length<12){alert("Password minimal 12 karakter.");return}const again=prompt("Ulangi password baru:");if(again===null)return;if(password!==again){alert("Konfirmasi password tidak sama.");return}reset.disabled=true;try{const result=await api("/api/admin/users/"+encodeURIComponent(u.id)+"/password",{method:"POST",body:JSON.stringify({password})});alert(result.message||"Password berhasil direset.")}catch(e){alert(e.message)}finally{reset.disabled=false}};
   const edit=document.createElement("button");edit.type="button";edit.className="secondary";edit.textContent="Edit";edit.onclick=()=>openUserEdit(u);
   const ownerLocked=u.is_owner&&!me.is_owner;if(ownerLocked){edit.disabled=true;edit.title="Akun Pemilik hanya bisa diubah oleh Pemilik sendiri";if(u.active){reset.disabled=true;toggle.disabled=true;reset.title=toggle.title="Akun Pemilik yang aktif hanya bisa diubah oleh Pemilik sendiri"}else{reset.title="Atur password awal Pemilik, lalu tekan Enable"}}
   const remove=document.createElement("button");remove.type="button";remove.className="danger";remove.textContent="Hapus akun";remove.disabled=u.id===me.id||!!u.is_owner;if(u.is_owner)remove.title="Akun Pemilik tidak bisa dihapus";
   remove.onclick=async()=>{if(!confirm("Hapus akun "+u.name+"? Akun tidak bisa dipakai login lagi dan hilang dari daftar. Riwayat order tetap tersimpan atas nama "+u.name+"."))return;remove.disabled=true;try{await api("/api/admin/users/"+encodeURIComponent(u.id),{method:"DELETE"});await loadUsers()}catch(e){alert(e.message);remove.disabled=false}};
   let vehCell=null;if(u.role==="COURIER"){vehCell=document.createElement("td");const vs=document.createElement("select");vs.className="veh-select"+(u.courier_vehicle?"":" veh-unset");vs.setAttribute("aria-label","Kendaraan kurir "+u.name);if(!u.courier_vehicle)vs.add(new Option("Belum diatur",""));vs.add(new Option("Bike","BIKE"));vs.add(new Option("Car","CAR"));vs.value=u.courier_vehicle||"";vs.onchange=async()=>{if(!vs.value)return;vs.disabled=true;try{await api("/api/admin/users/"+encodeURIComponent(u.id)+"/vehicle",{method:"PATCH",body:JSON.stringify({vehicle:vs.value})});await loadUsers()}catch(e){alert(e.message);vs.disabled=false}};vehCell.append(vs)}
   if(u.role==="ADMIN"){if(u.is_owner||u.can_manage_pricing){const pb=document.createElement("span");pb.className="pill tarif-pill";pb.textContent=u.is_owner?"Pemilik":"Kelola tarif";nameCell.append(" ",pb)}if(me.is_owner&&!u.is_owner){const pa=document.createElement("button");pa.type="button";pa.className=u.can_manage_pricing?"secondary":"ghost";pa.textContent=u.can_manage_pricing?"Cabut izin tarif":"Beri izin tarif";pa.onclick=async()=>{if(u.can_manage_pricing&&!confirm("Cabut izin ubah tarif dari "+u.name+"?"))return;pa.disabled=true;try{await api("/api/admin/users/"+encodeURIComponent(u.id)+"/pricing-access",{method:"PATCH",body:JSON.stringify({allow:!u.can_manage_pricing})});await loadUsers()}catch(e){alert(e.message);pa.disabled=false}};actions.append(pa)}}
   if(u.role==="ADMIN"){if(u.is_cp){const badge=document.createElement("span");badge.className="pill cp-pill";badge.textContent="CP WhatsApp";nameCell.append(" ",badge)}const cp=document.createElement("button");cp.type="button";cp.className=u.is_cp?"secondary":"ghost";cp.textContent=u.is_cp?"Lepas CP":"Jadikan CP";cp.title="CP = nomor admin yang muncul saat customer/kurir memilih Kirim WhatsApp ke Admin";cp.onclick=async()=>{cp.disabled=true;try{await api("/api/admin/users/"+encodeURIComponent(u.id)+"/cp",{method:"PATCH",body:JSON.stringify({is_cp:!u.is_cp})});cpContactsCache=null;await loadUsers()}catch(e){alert(e.message);cp.disabled=false}};actions.append(cp)}
   actions.append(edit,toggle,reset,remove);const actionCell=document.createElement("td");actionCell.className="kebab-cell";actionCell.append(kebabMenu([...actions.children],u.name));el.append(...[nameCell,emailCell,phoneCell,vehCell,roleCell,statusCell,actionCell].filter(Boolean));root.querySelector("tbody").append(el)
  })
 }catch(e){$("#userList").textContent=e.message}
}
document.querySelectorAll(".user-role-tab").forEach(button=>button.onclick=()=>{activeUserRole=button.dataset.role;$("#cpHint").hidden=activeUserRole!=="ADMIN";document.querySelectorAll(".user-role-tab").forEach(x=>x.classList.toggle("active",x===button));$("#userRoleInput").value=activeUserRole;$("#userFormTitle").textContent="Add "+({ADMIN:"Admin",COURIER:"Courier",CUSTOMER:"Customer"}[activeUserRole]);$("#createUserButton").textContent="Create "+({ADMIN:"Admin",COURIER:"Courier",CUSTOMER:"Customer"}[activeUserRole]);loadUsers()});
$("#userForm").onsubmit=async e=>{e.preventDefault();const msg=$("#userMessage"),v=Object.fromEntries(new FormData(e.target));v.role=activeUserRole;msg.textContent="";try{await api("/api/admin/users",{method:"POST",body:JSON.stringify(v)});e.target.reset();$("#userRoleInput").value=activeUserRole;msg.textContent=({ADMIN:"Admin",COURIER:"Courier",CUSTOMER:"Customer"}[activeUserRole])+" berhasil dibuat.";await loadUsers()}catch(x){msg.textContent=x.message}};
$("#refreshUsers").onclick=loadUsers;
$("#addUserButton").onclick=()=>{$("#userForm").hidden=false;$("#userForm").scrollIntoView({behavior:"smooth",block:"start"})};
$("#cancelUserForm").onclick=()=>{$("#userForm").hidden=true;$("#userForm").reset();$("#userRoleInput").value=activeUserRole;$("#userMessage").textContent=""};

async function loadPublicPricing(){try{const d=await api("/api/pricing");publicPricing={};(d.rules||[]).forEach(r=>publicPricing[r.service_type]=r);updateFare()}catch{}}
function parsePresetCsv(text){const rows=[];let row=[],cell="",quoted=false;for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if(ch===","&&!quoted){row.push(cell.trim());cell=""}else if((ch==="\n"||ch==="\r")&&!quoted){if(ch==="\r"&&text[i+1]==="\n")i++;row.push(cell.trim());if(row.some(x=>x!==""))rows.push(row);row=[];cell=""}else cell+=ch}if(cell||row.length){row.push(cell.trim());rows.push(row)}const header=rows.shift()?.map(x=>x.toLowerCase().replace(/^\ufeff/,""))||[];const ix={name:header.indexOf("name"),address:header.indexOf("address"),lat:header.indexOf("lat"),lng:header.indexOf("lng")};if(Object.values(ix).some(x=>x<0))throw Error("Header CSV wajib: name,address,lat,lng");return rows.filter(r=>r.length).map(r=>({name:r[ix.name],address:r[ix.address],lat:Number(r[ix.lat]),lng:Number(r[ix.lng])}))}
let presetCache=[],presetPage=1;const PRESETS_PER_PAGE=10;
async function loadPresets(){
 const root=$("#presetList");if(!root)return;root.textContent="Memuat lokasi…";
 try{const d=await api("/api/admin/presets");presetCache=d.locations||[];renderPresets()}catch(e){root.textContent=e.message}
}
function renderPresets(){
 const root=$("#presetList"),pager=$("#presetPagination"),count=$("#presetCount");if(!root)return;
 const q=($("#presetSearch")?.value||"").trim().toLowerCase(),sf=$("#presetStatusFilter")?.value||"ALL";
 const tokens=q.split(/\s+/).filter(Boolean);
 const rows=presetCache.filter(l=>{const on=l.active!==false;if(sf==="ACTIVE"&&!on)return false;if(sf==="INACTIVE"&&on)return false;const t=(l.name+" "+l.address).toLowerCase();return tokens.every(k=>t.includes(k))});
 const pages=Math.max(1,Math.ceil(rows.length/PRESETS_PER_PAGE));presetPage=Math.min(Math.max(1,presetPage),pages);
 const items=rows.slice((presetPage-1)*PRESETS_PER_PAGE,presetPage*PRESETS_PER_PAGE);
 count.textContent=presetCache.length?(rows.length===presetCache.length?presetCache.length+" lokasi":rows.length+" dari "+presetCache.length+" lokasi cocok"):"";
 root.replaceChildren();pager.replaceChildren();
 if(!presetCache.length){root.innerHTML='<div class="empty">Belum ada lokasi tersimpan. Tambah satu per satu atau upload CSV.</div>';return}
 if(!rows.length){root.innerHTML='<div class="empty">Tidak ada lokasi yang cocok dengan pencarian.</div>';return}
 const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!=null)x.textContent=text;return x};
 const act=async(fn)=>{try{await fn();await loadPresets()}catch(e){alert(e.message)}};
 items.forEach(loc=>{
  const on=loc.active!==false,row=el("article","preset-row"+(on?"":" off"));
  const main=el("div","preset-main"),top=el("div","preset-top");top.append(el("b",null,loc.name),el("span","pill "+(on?"status-success":""),on?"Aktif":"Nonaktif"));
  const coords=Number(loc.lat).toFixed(6)+", "+Number(loc.lng).toFixed(6),map=el("a","preset-map",coords);map.href="https://www.google.com/maps?q="+encodeURIComponent(coords);map.target="_blank";map.rel="noopener";
  main.append(top,el("p",null,loc.address),map);
  const actions=el("div","preset-actions");
  const mk=(label,cls,fn)=>{const b=el("button",cls,label);b.type="button";b.onclick=fn;actions.append(b);return b};
  mk("Edit","secondary compact",()=>{if(row.querySelector(".preset-edit"))return;const f=el("form","preset-edit");
   const inp=(label,name,val,type)=>{const l=el("label",null,label),i=el("input");i.name=name;i.value=val;if(type){i.type=type;i.step="any"}i.required=true;l.append(i);return l};
   const g1=el("div","formgrid"),g2=el("div","formgrid");g1.append(inp("Nama lokasi","name",loc.name),inp("Alamat","address",loc.address));g2.append(inp("Latitude","lat",loc.lat,"number"),inp("Longitude","lng",loc.lng,"number"));
   const bar=el("div","preset-actions"),save=el("button","primary compact","Simpan"),cancel=el("button","ghost compact","Batal");save.type="submit";cancel.type="button";cancel.onclick=()=>f.remove();bar.append(save,cancel);
   f.append(g1,g2,bar);f.onsubmit=e=>{e.preventDefault();const v=Object.fromEntries(new FormData(f));save.disabled=true;act(()=>api("/api/admin/presets/"+encodeURIComponent(loc.id),{method:"PUT",body:JSON.stringify({name:v.name,address:v.address,lat:Number(v.lat),lng:Number(v.lng)})}))};
   row.append(f);f.querySelector("input").focus()});
  mk(on?"Nonaktifkan":"Aktifkan","ghost compact",()=>act(()=>api("/api/admin/presets/"+encodeURIComponent(loc.id),{method:"PATCH",body:JSON.stringify({active:!on})})));
  mk("Hapus","danger-ghost compact",()=>{if(confirm("Hapus lokasi "+loc.name+" secara permanen?"))act(()=>api("/api/admin/presets/"+encodeURIComponent(loc.id),{method:"DELETE"}))});
  row.append(main,actions);root.append(row);
 });
 if(pages>1){
  const go=n=>{presetPage=n;renderPresets();$("#settingsPresets")?.scrollIntoView({behavior:"smooth",block:"start"})};
  const nav=(label,n,dis,cur)=>{const b=el("button",cur?"page-num active":"secondary compact",label);b.type="button";b.disabled=dis;b.onclick=()=>go(n);pager.append(b)};
  nav("‹ Sebelumnya",presetPage-1,presetPage<=1);
  const from=Math.max(1,Math.min(presetPage-2,pages-4)),to=Math.min(pages,from+4);
  for(let n=from;n<=to;n++)nav(String(n),n,false,n===presetPage);
  nav("Berikutnya ›",presetPage+1,presetPage>=pages);
 }
}
{let t;$("#presetSearch")?.addEventListener("input",()=>{clearTimeout(t);t=setTimeout(()=>{presetPage=1;renderPresets()},150)});$("#presetStatusFilter")?.addEventListener("change",()=>{presetPage=1;renderPresets()})}
let notifyState={enabled:false,recipients:[]},notifyDirty=false;
async function loadNotify(){const msg=$("#notifyMessage");try{notifyState=await api("/api/admin/notify");notifyDirty=false;msg.textContent="";renderNotify()}catch(e){msg.textContent=e.message}}
function renderNotify(){
 const root=$("#notifyList");$("#notifyEnabled").checked=!!notifyState.enabled;root.replaceChildren();
 if(!notifyState.recipients.length){root.innerHTML='<div class="empty">Belum ada nomor admin. Tambahkan di bawah.</div>';return}
 const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!=null)x.textContent=text;return x};
 notifyState.recipients.forEach((r,i)=>{
  const row=el("article","preset-row"+(r.active?"":" off")),main=el("div","preset-main"),top=el("div","preset-top");
  top.append(el("b",null,r.name),el("span","pill "+(r.active?"status-success":""),r.active?"Aktif":"Nonaktif"));
  main.append(top,el("p",null,r.phone+(r.key_hint?" · API key "+r.key_hint:r.apikey?" · API key baru":"")));
  if(r.last){const t=new Date(r.last.at).toLocaleString("id-ID",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});main.append(el("small",r.last.ok?"notify-ok":"notify-fail",(r.last.ok?"✓ Terakhir terkirim ":"✕ Gagal ")+t+(r.last.ok?"":" — "+r.last.msg)))}
  const actions=el("div","preset-actions");
  const mk=(label,cls,fn)=>{const b=el("button",cls,label);b.type="button";b.onclick=fn;actions.append(b)};
  mk(r.active?"Nonaktifkan":"Aktifkan","ghost compact",()=>{r.active=!r.active;notifyDirty=true;renderNotify();$("#notifyMessage").textContent="Klik Simpan untuk menerapkan perubahan."});
  mk("Hapus","danger-ghost compact",()=>{if(!confirm("Hapus "+r.name+" dari penerima notifikasi?"))return;notifyState.recipients.splice(i,1);notifyDirty=true;renderNotify();$("#notifyMessage").textContent="Klik Simpan untuk menerapkan perubahan."});
  row.append(main,actions);root.append(row);
 });
}
$("#notifyEnabled")?.addEventListener("change",e=>{notifyState.enabled=e.target.checked;notifyDirty=true;$("#notifyMessage").textContent="Klik Simpan untuk menerapkan perubahan."});
$("#notifyAddForm")?.addEventListener("submit",e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target));if(notifyState.recipients.length>=10)return alert("Maksimal 10 nomor admin.");notifyState.recipients.push({name:v.name.trim(),phone:v.phone.trim(),apikey:v.apikey.trim(),active:true});if(notifyState.recipients.length===1)notifyState.enabled=true;notifyDirty=true;e.target.reset();renderNotify();$("#notifyMessage").textContent="Nomor ditambahkan. Klik Simpan, lalu Kirim tes."});
$("#notifySave")?.addEventListener("click",async e=>{const b=e.currentTarget,msg=$("#notifyMessage");b.disabled=true;msg.textContent="Menyimpan…";try{notifyState=await api("/api/admin/notify",{method:"POST",body:JSON.stringify({enabled:notifyState.enabled,recipients:notifyState.recipients.map(r=>({id:r.id,name:r.name,phone:r.phone,apikey:r.apikey||"",active:r.active}))})});notifyDirty=false;renderNotify();msg.textContent=notifyState.enabled?"Tersimpan. Notifikasi order baru aktif.":"Tersimpan. Notifikasi sedang nonaktif."}catch(err){msg.textContent=err.message}finally{b.disabled=false}});
$("#notifyTest")?.addEventListener("click",async e=>{const b=e.currentTarget,msg=$("#notifyMessage");if(notifyDirty)return msg.textContent="Simpan perubahan dulu sebelum kirim tes.";b.disabled=true;msg.textContent="Mengirim pesan tes…";try{const d=await api("/api/admin/notify/test",{method:"POST",body:"{}"});msg.textContent=d.results.map(x=>(x.ok?"✓ ":"✕ ")+x.name+": "+x.msg).join(" · ");await loadNotify();msg.textContent=d.results.map(x=>(x.ok?"✓ ":"✕ ")+x.name+": "+x.msg).join(" · ")}catch(err){msg.textContent=err.message}finally{b.disabled=false}});
function renderAccount(){
 if(!me)return;const nm=(me.name||"").trim();
 $("#accountAvatar").textContent=(nm.split(/\s+/).slice(0,2).map(w=>w[0]).join("")||"?").toUpperCase();
 $("#accountName").textContent=nm||"—";
 $("#accountRole").textContent=({ADMIN:"Admin",COURIER:"Kurir",CUSTOMER:"Customer"})[me.role]||me.role;
 $("#accountRole").dataset.role=me.role;
 $("#accountContact").textContent=[me.email,me.phone].filter(Boolean).join(" · ");
}
pwEnhance();
{const np=$("#newPassword"),cp=$("#confirmPassword");const upd=()=>{if(!np)return;const v=np.value;let sc=0;if(v.length>=12)sc++;if(v.length>=16)sc++;if(/[A-Z]/.test(v)&&/[a-z]/.test(v))sc++;if(/\d/.test(v))sc++;if(/[^A-Za-z0-9]/.test(v))sc++;const bar=$("#pwMeterBar");bar.style.width=(v?Math.max(10,sc*20):0)+"%";bar.dataset.level=sc<=1?"weak":sc<=3?"ok":"strong";$("#pwHint").textContent=!v?"Minimal 12 karakter. Campur huruf besar, angka, atau simbol agar lebih kuat.":v.length<12?"Kurang "+(12-v.length)+" karakter lagi.":sc<=3?"Cukup. Tambah angka/simbol agar lebih kuat.":"Password kuat.";const m=$("#pwMatch");m.textContent=cp.value?(cp.value===v?"✓ Password cocok":"✕ Belum sama"):"";m.dataset.ok=cp.value&&cp.value===v?"1":"0"};np?.addEventListener("input",upd);cp?.addEventListener("input",upd);$("#selfPasswordForm")?.addEventListener("reset",()=>setTimeout(upd))}
$("#accountLogout")?.addEventListener("click",()=>$("#logout")?.click());
$("#presetForm")?.addEventListener("submit",async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target));v.lat=Number(v.lat);v.lng=Number(v.lng);const msg=$("#presetMessage");msg.textContent="Menyimpan…";try{await api("/api/admin/presets",{method:"POST",body:JSON.stringify(v)});e.target.reset();msg.textContent="Preset lokasi berhasil ditambahkan.";await loadPresets();$("#presetForm").hidden=true}catch(err){msg.textContent=err.message}});
$("#refreshPresets")?.addEventListener("click",loadPresets);
document.querySelectorAll("[data-settings-tab]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-settings-tab]").forEach(x=>x.classList.toggle("active",x===b));$("#settingsPricing").hidden=b.dataset.settingsTab!=="pricing";$("#settingsPresets").hidden=b.dataset.settingsTab!=="presets";$("#settingsNotify").hidden=b.dataset.settingsTab!=="notify";$("#settingsAvailability").hidden=b.dataset.settingsTab!=="availability";if(b.dataset.settingsTab==="availability")loadAvailability();if(b.dataset.settingsTab==="presets")loadPresets();if(b.dataset.settingsTab==="notify")loadNotify()}));
async function loadPricing(){
 try{
  const d=await api("/api/admin/pricing"),root=$("#pricingList");window.adminPricing={};(d.rules||[]).forEach(r=>window.adminPricing[r.service_type]=r);updateFare();root.replaceChildren();
  if(!d.rules.length){root.innerHTML='<div class="empty">Belum ada tarif aktif.</div>';return}
  d.rules.forEach(r=>{const el=document.createElement("article");el.className="order";const b=document.createElement("b");b.textContent=({RIDE_MOTOR:"HG Ride Bike",RIDE_CAR:"HG Ride Car",SEND:"HG Express"})[r.service_type]||r.service_type;const p=document.createElement("p");p.textContent="Customer Rp "+Number(r.rate_per_km).toLocaleString("id-ID")+"/km · Kurir Rp "+Number(r.courier_rate_per_km||0).toLocaleString("id-ID")+"/km · Minimum Rp "+Number(r.minimum_price).toLocaleString("id-ID");el.append(b,p);root.append(el)})
 }catch(e){$("#pricingList").textContent=e.message}
}
$("#pricingForm").onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target));v.rate_per_km=Number(v.rate_per_km);v.courier_rate_per_km=Number(v.courier_rate_per_km);v.minimum_price=Number(v.minimum_price);const msg=$("#pricingMessage");msg.textContent="";try{await api("/api/admin/pricing",{method:"POST",body:JSON.stringify(v)});msg.textContent="Tarif berhasil disimpan.";await loadPricing();e.target.reset();$("#pricingForm").hidden=true}catch(x){msg.textContent=x.message}};
$("#refreshPricing").onclick=loadPricing;
$("#refresh").onclick=()=>{ordersPage=1;loadOrders()};document.querySelectorAll("[data-order-view]").forEach(b=>b.onclick=()=>{adminOrderView=b.dataset.orderView;ordersPage=1;document.querySelectorAll("[data-order-view]").forEach(x=>x.classList.toggle("active",x===b));loadOrders()});$("#filterService").onchange=()=>{ordersPage=1;loadOrders()};$("#filterStatus").onchange=()=>{ordersPage=1;loadOrders()};$("#filterDateFrom").onchange=()=>{ordersPage=1;loadOrders()};$("#filterDateTo").onchange=()=>{ordersPage=1;loadOrders()};$("#exportOrders").onclick=exportOrders;$("#addPricingButton")?.addEventListener("click",()=>{$("#pricingForm").hidden=false;$("#pricingForm").scrollIntoView({behavior:"smooth",block:"center"})});$("#addPresetButton")?.addEventListener("click",()=>{$("#presetForm").hidden=false;$("#presetForm").scrollIntoView({behavior:"smooth",block:"center"})});$("#presetCsvFile")?.addEventListener("change",async e=>{const file=e.target.files?.[0];if(!file)return;const msg=$("#presetMessage");msg.textContent="Membaca CSV…";try{const rows=parsePresetCsv(await file.text());if(!rows.length)throw Error("CSV tidak berisi data lokasi.");const result=await api("/api/admin/presets/bulk",{method:"POST",body:JSON.stringify({locations:rows})});msg.textContent=`Berhasil mengimpor ${result.imported} lokasi.`;await loadPresets()}catch(err){msg.textContent=err.message}finally{e.target.value=""}});$("#selfProfileForm")?.addEventListener("submit",async e=>{e.preventDefault();const msg=$("#selfProfileMessage");msg.textContent="Menyimpan profil…";try{const d=await api("/api/auth/profile",{method:"PATCH",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});me=d.user;$("#welcomeName").textContent=me.name;renderAccount();$("#customerNameInput").value=me.name||"";$("#customerPhoneInput").value=me.phone||"";$("#customerEmailInput").value=me.email||"";msg.textContent="Profil berhasil diperbarui."}catch(err){msg.textContent=err.message}});$("#selfPasswordForm")?.addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target),msg=$("#selfPasswordMessage");if(f.get("new_password")!==f.get("confirm_password")){msg.textContent="Konfirmasi password tidak sama.";return}msg.textContent="Menyimpan password…";try{await api("/api/auth/password",{method:"POST",body:JSON.stringify({current_password:f.get("current_password"),new_password:f.get("new_password")})});e.target.reset();msg.textContent="Password berhasil diubah. Sesi perangkat lain telah dikeluarkan."}catch(err){msg.textContent=err.message}});(async()=>{try{const d=await api("/api/auth/me");start(d.user)}catch{}})();
function pwEyeIcon(){return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'}
function pwEyeOffIcon(){return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.9 9.9 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>'}
function pwEnhance(root=document){root.querySelectorAll?.('input[type="password"]:not([data-pw])').forEach(i=>{i.dataset.pw="1";let wrap=i.parentElement?.classList.contains("pw-wrap")?i.parentElement:null;if(!wrap){wrap=document.createElement("span");wrap.className="pw-wrap";i.replaceWith(wrap);wrap.append(i)}let b=wrap.querySelector(".pw-toggle");if(!b){b=document.createElement("button");b.type="button";b.className="pw-toggle";wrap.append(b)}const set=show=>{i.type=show?"text":"password";b.innerHTML=show?pwEyeOffIcon():pwEyeIcon();b.setAttribute("aria-label",show?"Sembunyikan password":"Tampilkan password");b.title=show?"Sembunyikan password":"Tampilkan password";b.setAttribute("aria-pressed",show?"true":"false")};set(false);b.onclick=e=>{e.preventDefault();set(i.type==="password");i.focus({preventScroll:true})};i.form?.addEventListener("reset",()=>set(false))})}
pwEnhance();try{new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes)if(n.nodeType===1)pwEnhance(n.matches?.('input[type="password"]')?n.parentElement:n)}).observe(document.body,{childList:true,subtree:true})}catch{}
