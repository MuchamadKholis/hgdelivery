import{geocodeSearch,geocodeReverse,geocodeResolve}from"./geocode.js";
import{notifyNewOrder,handleNotifyAdmin}from"./notify.js";
import{mapsConfig,googleRoute}from"./google.js";
import{handleCouriers,validatePreferredCourier,vehicleMismatch}from"./couriers.js";
import{handleAnalytics}from"./analytics.js";
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}});
const uid=()=>crypto.randomUUID(),hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
async function sha(s){return hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))}
async function hashPass(p,salt=uid()){const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(p),"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(salt),iterations:100000,hash:"SHA-256"},k,256);return salt+":"+hex(bits)}
async function validPass(p,h){const [salt,want]=h.split(":");return (await hashPass(p,salt)).split(":")[1]===want}
async function body(r){try{return await r.json()}catch{return null}}
const validEmail=e=>typeof e==="string"&&e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
async function loginAllowed(env,email,ip){
  const now=Math.floor(Date.now()/1000),windowSeconds=15*60;
  const keys=[{key:await sha(email.toLowerCase()+"|"+ip),limit:5},{key:await sha("ip|"+ip),limit:30}];
  for(const item of keys){
    const row=await env.DB.prepare("SELECT window_started_at,attempts FROM auth_login_limits WHERE limit_key=?").bind(item.key).first();
    if(row&&now-row.window_started_at<windowSeconds&&row.attempts>=item.limit)return false;
  }
  for(const item of keys){
    await env.DB.prepare("INSERT INTO auth_login_limits(limit_key,window_started_at,attempts) VALUES(?,?,1) ON CONFLICT(limit_key) DO UPDATE SET window_started_at=CASE WHEN excluded.window_started_at-auth_login_limits.window_started_at>=900 THEN excluded.window_started_at ELSE auth_login_limits.window_started_at END,attempts=CASE WHEN excluded.window_started_at-auth_login_limits.window_started_at>=900 THEN 1 ELSE auth_login_limits.attempts+1 END,updated_at=CURRENT_TIMESTAMP").bind(item.key,now).run();
  }
  return true;
}
async function clearLoginLimit(env,email,ip){
  const key=await sha(email.toLowerCase()+"|"+ip);
  await env.DB.prepare("DELETE FROM auth_login_limits WHERE limit_key=?").bind(key).run();
}
const cookie=(v,n)=>"hg_session="+v+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+n;
const ownerEmails=env=>String(env.OWNER_EMAIL||"").toLowerCase().split(/[,\s]+/).filter(Boolean);
const isOwner=(env,u)=>u?.role==="ADMIN"&&ownerEmails(env).includes(String(u.email||"").toLowerCase());
async function userFrom(r,env){const t=(r.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("hg_session="))?.slice(11);if(!t)return null;const h=await sha(t),now=new Date().toISOString();let u;try{u=await env.DB.prepare("SELECT u.id,u.name,u.email,u.phone,u.role,u.can_manage_pricing FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1").bind(h,now).first()}catch{u=await env.DB.prepare("SELECT u.id,u.name,u.email,u.phone,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1").bind(h,now).first()}if(!u)return null;const owner=isOwner(env,u);u.is_owner=owner;u.can_manage_pricing=u.role==="ADMIN"&&(owner||Number(u.can_manage_pricing)===1);return u}

const DRIVE_API="https://www.googleapis.com/drive/v3";
// token akses Google disimpan di memori worker (berlaku ±1 jam) supaya tidak meminta token baru di setiap foto
let _gToken=null;
async function googleAccessToken(env){
  if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||!env.GOOGLE_REFRESH_TOKEN)throw new Error("Google Drive belum dikonfigurasi");
  if(_gToken&&_gToken.exp>Date.now()&&_gToken.rt===env.GOOGLE_REFRESH_TOKEN)return _gToken.v;
  const form=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,refresh_token:env.GOOGLE_REFRESH_TOKEN,grant_type:"refresh_token"});
  const res=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:form});
  const data=await res.json();if(!res.ok||!data.access_token){_gToken=null;throw new Error("Gagal memperoleh akses Google Drive")}
  _gToken={v:data.access_token,rt:env.GOOGLE_REFRESH_TOKEN,exp:Date.now()+Math.max(60,Number(data.expires_in||3600)-300)*1000};return data.access_token;
}
async function driveRequest(env,path,options={}){
  const token=await googleAccessToken(env);
  return fetch(DRIVE_API+path,{...options,headers:{authorization:"Bearer "+token,...(options.headers||{})}});
}
async function driveProofFolder(env){
  const row=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='google_drive_proofs_folder_id'").first();
  if(row?.setting_value)return row.setting_value;
  const res=await driveRequest(env,"/files?fields=files(id,name,mimeType)&pageSize=100&q="+encodeURIComponent("mimeType='application/vnd.google-apps.folder' and name='HGDelivery Proofs' and trashed=false"));
  const data=await res.json();if(!res.ok)throw new Error("Tidak bisa mencari folder Google Drive");
  let folder=data.files?.[0];
  if(!folder){
    const made=await driveRequest(env,"/files?fields=id,name",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"HGDelivery Proofs",mimeType:"application/vnd.google-apps.folder"})});
    folder=await made.json();if(!made.ok||!folder.id)throw new Error("Tidak bisa membuat folder bukti HGDelivery");
  }
  await env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES('google_drive_proofs_folder_id',?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=CURRENT_TIMESTAMP").bind(folder.id).run();
  return folder.id;
}
async function uploadDriveProof(env,file,orderId){
  const folderId=await driveProofFolder(env),token=await googleAccessToken(env);
  const safeName=(file.name||"proof").replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,100);
  const name=orderId+"_"+Date.now()+"_"+safeName;
  const init=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json","x-upload-content-type":file.type,"x-upload-content-length":String(file.size)},body:JSON.stringify({name,mimeType:file.type,parents:[folderId]})});
  const session=init.headers.get("location");if(!init.ok||!session)throw new Error("Google Drive menolak memulai upload");
  const sent=await fetch(session,{method:"PUT",headers:{"content-type":file.type},body:file.stream()});
  const meta=await sent.json();if(!sent.ok||!meta.id)throw new Error("Upload foto ke Google Drive gagal");return meta;
}

async function api(r,env,ctx){const u=new URL(r.url),p=u.pathname;
if(!["GET","HEAD","OPTIONS"].includes(r.method)){
  const origin=r.headers.get("Origin");
  if(!origin||origin!==u.origin)return json({error:"Permintaan lintas situs ditolak"},403);
}
if(r.method==="POST"&&p==="/api/auth/bootstrap"){
 const b=await body(r);
 if(!env.BOOTSTRAP_ADMIN_PASSWORD||typeof b?.bootstrapPassword!=="string"||b.bootstrapPassword!==env.BOOTSTRAP_ADMIN_PASSWORD)return json({error:"Bootstrap tidak valid"},403);
 if(typeof b.name!=="string"||typeof b.email!=="string"||typeof b.password!=="string"||b.name.trim().length<2||b.name.length>100||!validEmail(b.email.trim())||b.password.length<12||b.password.length>1024)return json({error:"Nama, email, atau password tidak memenuhi ketentuan"},400);
 const email=b.email.trim().toLowerCase();
 let passwordHash;
 try{
  passwordHash=await hashPass(b.password);
 }catch(e){
  console.error("ADMIN_BOOTSTRAP_HASH_FAILED",e?.name||"Error",e?.message||String(e));
  return json({error:"Gagal memproses password admin",diagnostic:String(e?.message||e).slice(0,240)},500);
 }
 try{
  const made=await env.DB.prepare("INSERT INTO users(id,name,email,password_hash,role) SELECT ?,?,?,?,'ADMIN' WHERE NOT EXISTS (SELECT 1 FROM users WHERE role='ADMIN')").bind(uid(),b.name.trim(),email,passwordHash).run();
  if(!made.meta?.changes)return json({error:"Admin sudah dibuat"},409);
 }catch(e){
  console.error("ADMIN_BOOTSTRAP_INSERT_FAILED",e?.name||"Error",e?.message||String(e));
  return json({error:"Gagal menyimpan admin",diagnostic:String(e?.message||e).slice(0,240)},500);
 }
 await env.DB.prepare("INSERT INTO audit_logs(id,action,entity_type,detail) VALUES(?,'ADMIN_BOOTSTRAP','USER',?)").bind(uid(),email).run();
 return json({ok:true,message:"Admin berhasil dibuat. Hapus secret BOOTSTRAP_ADMIN_PASSWORD sekarang."},201);
}
if(r.method==="POST"&&p==="/api/auth/login"){
 const b=await body(r);if(!b?.email||!b?.password||typeof b.email!=="string"||typeof b.password!=="string")return json({error:"Email dan password wajib"},400);
 const email=b.email.trim().toLowerCase();if(email.length>254||b.password.length>1024)return json({error:"Data login tidak valid"},400);
 const ip=r.headers.get("CF-Connecting-IP")||"unknown";
 if(!(await loginAllowed(env,email,ip)))return json({error:"Terlalu banyak percobaan login. Coba lagi dalam 15 menit."},429,{"retry-after":"900"});
 const a=await env.DB.prepare("SELECT * FROM users WHERE (lower(email)=? OR phone=?) AND active=1").bind(email,b.email.trim()).first();
 if(!a||!(await validPass(b.password,a.password_hash)))return json({error:"Email atau password salah"},401);
 await clearLoginLimit(env,email,ip);
 const t=hex(crypto.getRandomValues(new Uint8Array(32))),exp=new Date(Date.now()+604800000).toISOString();
 await env.DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(await sha(t),a.id,exp).run();
 return json({user:{id:a.id,name:a.name,email:a.email,role:a.role}},200,{"set-cookie":cookie(t,604800)});
}
if(r.method==="POST"&&p==="/api/auth/register"){
 const b=await body(r);
 if(typeof b?.name!=="string"||typeof b?.email!=="string"||typeof b?.password!=="string"||b.name.trim().length<2||b.name.trim().length>100||!validEmail(b.email.trim())||b.password.length<12||b.password.length>1024)return json({error:"Nama, email, atau password tidak valid. Password minimal 12 karakter."},400);
 const email=b.email.trim().toLowerCase(),phone=typeof b.phone==="string"?b.phone.trim().slice(0,30):"",id=uid();
 try{await env.DB.prepare("INSERT INTO users(id,name,email,phone,password_hash,role) VALUES(?,?,?,?,?,'CUSTOMER')").bind(id,b.name.trim(),email,phone||null,await hashPass(b.password)).run()}
 catch(e){if(String(e?.message||e).includes("UNIQUE"))return json({error:"Email sudah terdaftar. Gunakan email lain atau masuk."},409);throw e}
 const token=hex(crypto.getRandomValues(new Uint8Array(32))),expires=new Date(Date.now()+604800000).toISOString();
 await env.DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(await sha(token),id,expires).run();
 await env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'CUSTOMER_REGISTERED','USER',?,'Pendaftaran customer mandiri')").bind(uid(),id,id).run();
 return json({ok:true,user:{id,name:b.name.trim(),email,phone,role:"CUSTOMER"}},201,{"set-cookie":cookie(token,604800)});
}
if(r.method==="POST"&&p==="/api/auth/logout"){const t=(r.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("hg_session="))?.slice(11);if(t)await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha(t)).run();return json({ok:true},200,{"set-cookie":cookie("",0)})}
const user=await userFrom(r,env);if(p==="/api/auth/me"&&r.method==="GET")return user?json({user}):json({error:"Unauthorized"},401);if(!user)return json({error:"Silakan login"},401);const ownerGuard=(target)=>isOwner(env,target)&&!user.is_owner?json({error:"Akun Pemilik hanya bisa diubah oleh Pemilik sendiri."},403):null;if(p==="/api/account/dashboard"&&r.method==="GET"){if(user.role==="COURIER"){const m=await env.DB.prepare("SELECT COUNT(*) total_orders,SUM(CASE WHEN status NOT IN ('SUCCESS','CANCEL') THEN 1 ELSE 0 END) active_orders,SUM(CASE WHEN status IN ('SUCCESS','CANCEL') THEN 1 ELSE 0 END) history_orders,COALESCE(SUM(CASE WHEN status='SUCCESS' THEN courier_share ELSE 0 END),0) total_income,(SELECT ROUND(AVG(rating),2) FROM order_ratings WHERE courier_id=?) avg_rating,(SELECT COUNT(*) FROM order_ratings WHERE courier_id=?) rating_count FROM orders WHERE courier_id=?").bind(user.id,user.id,user.id).first();return json({metrics:m})}if(user.role==="CUSTOMER"){const m=await env.DB.prepare("SELECT COUNT(*) total_orders,SUM(CASE WHEN status NOT IN ('SUCCESS','CANCEL') THEN 1 ELSE 0 END) active_orders,SUM(CASE WHEN status IN ('SUCCESS','CANCEL') THEN 1 ELSE 0 END) history_orders,COALESCE(SUM(CASE WHEN status='SUCCESS' THEN total_payment ELSE 0 END),0) total_payment FROM orders WHERE customer_id=?").bind(user.id).first();return json({metrics:m})}return json({error:"Dashboard khusus customer dan kurir"},403)};if(p==="/api/auth/profile"&&r.method==="PATCH"){const b=await body(r),name=String(b?.name||"").trim(),email=String(b?.email||"").trim().toLowerCase(),phone=typeof b?.phone==="string"?b.phone.trim().slice(0,30):"";if(name.length<2||name.length>100||!validEmail(email))return json({error:"Nama atau email tidak valid."},400);try{await env.DB.prepare("UPDATE users SET name=?,email=?,phone=? WHERE id=?").bind(name,email,phone||null,user.id).run()}catch{return json({error:"Email sudah digunakan akun lain."},409)}return json({ok:true,user:{...user,name,email,phone:phone||null}})}
if(p==="/api/geocode/search"&&r.method==="GET")return geocodeSearch(u,env,user);
if(p==="/api/geocode/reverse"&&r.method==="GET")return geocodeReverse(u,env);
if(p==="/api/geocode/resolve"&&r.method==="GET")return geocodeResolve(u,env,user);
if(r.method==="POST"&&p==="/api/route/estimate"){
 if(user.role!=="ADMIN"&&user.role!=="CUSTOMER")return json({error:"Fitur estimasi hanya untuk admin dan customer"},403);
 const b=await body(r),coords=[b?.pickup_lat,b?.pickup_lng,b?.destination_lat,b?.destination_lng];
 if(!b||!coords.every(v=>typeof v==="number"&&Number.isFinite(v))||Math.abs(b.pickup_lat)>90||Math.abs(b.destination_lat)>90||Math.abs(b.pickup_lng)>180||Math.abs(b.destination_lng)>180)return json({error:"Koordinat lokasi tidak valid"},400);
 if(Math.abs(b.pickup_lat-b.destination_lat)<0.000001&&Math.abs(b.pickup_lng-b.destination_lng)<0.000001)return json({error:"Lokasi jemput dan tujuan masih berada di titik yang sama. Geser salah satu pin."},400);
 const coordsText=b.pickup_lng+","+b.pickup_lat+";"+b.destination_lng+","+b.destination_lat;
 let routeData=await googleRoute(env,b),provider=routeData?"Google Maps":"OSRM";
 if(!routeData)try{const osrm=await fetch("https://router.project-osrm.org/route/v1/driving/"+coordsText+"?overview=full&geometries=geojson&steps=false");const od=await osrm.json().catch(()=>null);if(osrm.ok&&od?.code==="Ok"&&od.routes?.[0])routeData={distance:od.routes[0].distance,duration:od.routes[0].duration,geometry:od.routes[0].geometry};else console.error("OSRM_ROUTE_FAILED",osrm.status,od?.code||"unknown")}catch(e){console.error("OSRM_NETWORK_FAILED",String(e))}
 if(!routeData&&env.OPENROUTESERVICE_API_KEY){
  try{const ors=await fetch("https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson",{method:"POST",headers:{"authorization":env.OPENROUTESERVICE_API_KEY.trim(),"content-type":"application/json"},body:JSON.stringify({coordinates:[[b.pickup_lng,b.pickup_lat],[b.destination_lng,b.destination_lat]],instructions:false})});const od=await ors.json().catch(()=>null),summary=od?.features?.[0]?.properties?.summary;if(ors.ok&&summary){routeData={distance:summary.distance,duration:summary.duration,geometry:od.features[0].geometry};provider="HeiGIT OpenRouteService"}else console.error("HEIGIT_ROUTE_FAILED",ors.status,String(od?.error?.message||od?.message||"").slice(0,240))}catch(e){console.error("HEIGIT_ROUTE_NETWORK_FAILED",String(e))}
 }
 if(!routeData)return json({error:"Rute jalan belum berhasil ditemukan. Geser pin jemput/tujuan ke jalan terdekat lalu coba lagi."},502);
 const quotedDistance=Math.round(routeData.distance/100)/10,quoteId=uid(),expires=new Date(Date.now()+20*60*1000).toISOString();
 await env.DB.prepare("INSERT INTO route_quotes(id,user_id,pickup_lat,pickup_lng,destination_lat,destination_lng,distance_km,expires_at) VALUES(?,?,?,?,?,?,?,?)").bind(quoteId,user.id,b.pickup_lat,b.pickup_lng,b.destination_lat,b.destination_lng,quotedDistance,expires).run();
 return json({quote_id:quoteId,distance_km:quotedDistance,duration_minutes:Math.max(1,Math.round(routeData.duration/60)),geometry:routeData.geometry,provider,profile:"driving-car",note:"Estimasi jarak mengikuti rute jalan. Jarak aktual dapat berubah sesuai akses jalan dan kondisi lapangan.",attribution:"© OpenStreetMap contributors"});
}
const proofUploadParts=p.split("/");
if(proofUploadParts.length===5&&proofUploadParts[1]==="api"&&proofUploadParts[2]==="orders"&&proofUploadParts[4]==="proofs"&&r.method==="POST"){
 const orderId=proofUploadParts[3],order=await env.DB.prepare("SELECT id,customer_id,courier_id,status FROM orders WHERE id=?").bind(orderId).first();
 if(!order)return json({error:"Order tidak ditemukan"},404);
 if(user.role!=="COURIER"||order.courier_id!==user.id)return json({error:"Hanya kurir yang ditugaskan pada order ini yang dapat mengunggah bukti pembayaran"},403);
 const form=await r.formData(),file=form.get("file"),label=String(form.get("label")||"Bukti").slice(0,80);
 if(!file||typeof file.arrayBuffer!=="function")return json({error:"File foto wajib disertakan"},400);
 if(!["image/jpeg","image/png","image/webp"].includes(file.type))return json({error:"Format foto harus JPG, PNG, atau WebP"},415);
 if(file.size<1||file.size>8*1024*1024)return json({error:"Ukuran foto maksimal 8 MB"},413);
 const head=new Uint8Array(await file.slice(0,16).arrayBuffer());
 const jpeg=head[0]===0xff&&head[1]===0xd8&&head[2]===0xff;
 const png=head.length>=8&&head[0]===0x89&&head[1]===0x50&&head[2]===0x4e&&head[3]===0x47&&head[4]===0x0d&&head[5]===0x0a&&head[6]===0x1a&&head[7]===0x0a;
 const webp=head.length>=12&&String.fromCharCode(...head.slice(0,4))==="RIFF"&&String.fromCharCode(...head.slice(8,12))==="WEBP";
 if(!((file.type==="image/jpeg"&&jpeg)||(file.type==="image/png"&&png)||(file.type==="image/webp"&&webp)))return json({error:"Isi file tidak sesuai dengan format gambar yang diizinkan"},415);
 if(order.status!=="ON_TRIP")return json({error:"Bukti hanya dapat diunggah saat status On Trip."},409);
 const proofId=uid();let provider="D1",objectKey="d1:"+proofId,chunks=[];
 if(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.GOOGLE_REFRESH_TOKEN){try{const meta=await uploadDriveProof(env,file,orderId);provider="GOOGLE_DRIVE";objectKey=meta.id}catch(e){console.error("Drive upload gagal, simpan di D1:",String(e))}}
 if(provider==="D1"){if(file.size>3*1024*1024)return json({error:"Foto terlalu besar (maks 3 MB). Coba foto ulang dengan resolusi lebih kecil."},413);const buf=new Uint8Array(await file.arrayBuffer()),CH=512*1024;for(let i=0;i*CH<buf.length;i++)chunks.push(env.DB.prepare("INSERT INTO proof_chunks(proof_id,idx,data) VALUES(?,?,?)").bind(proofId,i,buf.slice(i*CH,(i+1)*CH)))}
 await env.DB.batch([
  env.DB.prepare("INSERT INTO order_proofs(id,order_id,uploaded_by,object_key,content_type,size_bytes,label,storage_provider,original_file_name) VALUES(?,?,?,?,?,?,?,?,?)").bind(proofId,orderId,user.id,objectKey,file.type,file.size,label,provider,String(file.name||"").slice(0,120)),
  ...chunks,
  env.DB.prepare("UPDATE orders SET status='TRIP_COMPLETED',completed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='ON_TRIP'").bind(orderId),
  env.DB.prepare("INSERT INTO order_events(id,order_id,actor_id,from_status,to_status,note) VALUES(?,?,?,'ON_TRIP','TRIP_COMPLETED',?)").bind(uid(),orderId,user.id,"Bukti pembayaran diunggah: "+label),
  env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'ORDER_PROOF_UPLOADED','ORDER',?,?)").bind(uid(),user.id,orderId,label+" · "+file.type+" · "+file.size+" bytes")
 ]);
 return json({ok:true,status:"TRIP_COMPLETED",proof:{id:proofId,label,content_type:file.type,size_bytes:file.size,created_at:new Date().toISOString()}},201);
}
const orderProofsMatch=p.match(/^\/api\/orders\/([\w-]+)\/proofs$/);
if(orderProofsMatch&&r.method==="GET"){
 const order=await env.DB.prepare("SELECT id,customer_id,courier_id FROM orders WHERE id=?").bind(orderProofsMatch[1]).first();
 if(!order)return json({error:"Order tidak ditemukan"},404);
 if(user.role!=="ADMIN"&&order.customer_id!==user.id&&order.courier_id!==user.id)return json({error:"Tidak berhak melihat bukti order ini"},403);
 const d=await env.DB.prepare("SELECT id,label,content_type,size_bytes,uploaded_by,created_at FROM order_proofs WHERE order_id=? ORDER BY created_at DESC").bind(order.id).all();
 return json({proofs:d.results});
}
const proofParts=p.split("/");
if(proofParts.length===4&&proofParts[1]==="api"&&proofParts[2]==="proofs"&&proofParts[3]&&r.method==="GET"){
 const proof=await env.DB.prepare("SELECT p.id,p.object_key,p.content_type,p.size_bytes,p.storage_provider,o.customer_id,o.courier_id FROM order_proofs p JOIN orders o ON o.id=p.order_id WHERE p.id=?").bind(proofParts[3]).first();
 if(!proof)return json({error:"Bukti tidak ditemukan"},404);
 if(user.role!=="ADMIN"&&proof.customer_id!==user.id&&proof.courier_id!==user.id)return json({error:"Tidak berhak melihat bukti ini"},403);
 if(proof.storage_provider==="D1"){const rows=(await env.DB.prepare("SELECT data FROM proof_chunks WHERE proof_id=? ORDER BY idx").bind(proof.id).all()).results||[];if(!rows.length)return json({error:"Foto bukti tidak ditemukan"},404);const parts=rows.map(x=>x.data instanceof ArrayBuffer?new Uint8Array(x.data):new Uint8Array(x.data)),len=parts.reduce((a,b)=>a+b.length,0),out=new Uint8Array(len);let o=0;for(const pt of parts){out.set(pt,o);o+=pt.length}return new Response(out,{headers:{"content-type":proof.content_type,"content-length":String(len),"cache-control":"private, max-age=604800, immutable","x-content-type-options":"nosniff","content-disposition":"inline"}})}
 const file=await driveRequest(env,"/files/"+encodeURIComponent(proof.object_key)+"?alt=media");
 if(!file.ok)return json({error:"Gagal mengambil foto dari Google Drive"},502);
 return new Response(file.body,{headers:{"content-type":proof.content_type,"content-length":String(proof.size_bytes),"cache-control":"private, max-age=604800, immutable","x-content-type-options":"nosniff","content-disposition":"inline"}});
}

const orderPaymentsMatch=p.match(/^\/api\/orders\/([\w-]+)\/payments$/);
if(orderPaymentsMatch&&(r.method==="GET"||r.method==="POST"))return json({error:"Pencatatan nominal pembayaran tidak digunakan. Status pembayaran dikelola melalui Verified atau Pending."},410);
const alasan=b=>typeof b?.reason==="string"?b.reason.trim().slice(0,300):"";
const orderRescheduleMatch=p.match(/^\/api\/orders\/([\w-]+)\/reschedule$/);
if(orderRescheduleMatch&&r.method==="PATCH"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const b=await body(r);
 if(typeof b?.pickup_datetime!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.pickup_datetime))return json({error:"Pilih tanggal dan jam baru yang valid."},400);
 const old=await env.DB.prepare("SELECT status,pickup_datetime FROM orders WHERE id=?").bind(orderRescheduleMatch[1]).first();
 if(!old)return json({error:"Order tidak ditemukan"},404);
 if(!["NEW_ORDER","VERIFIED","RESCHEDULE","ON_TRIP"].includes(old.status))return json({error:"Order pada tahap ini tidak dapat dijadwalkan ulang."},409);
 const why=alasan(b);if(why.length<3)return json({error:"Tulis alasan reschedule (minimal 3 karakter)."},400);
 await env.DB.batch([
  env.DB.prepare("UPDATE orders SET pickup_datetime=?,status='RESCHEDULE',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(b.pickup_datetime,orderRescheduleMatch[1]),
  env.DB.prepare("INSERT INTO order_events(id,order_id,actor_id,from_status,to_status,note) VALUES(?,?,?,?,?,?)").bind(uid(),orderRescheduleMatch[1],user.id,old.status,"RESCHEDULE","Jadwal diubah ke "+b.pickup_datetime.replace("T"," ")+" · Alasan: "+why),
  env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'ORDER_RESCHEDULED','ORDER',?,?)").bind(uid(),user.id,orderRescheduleMatch[1],old.pickup_datetime+" -> "+b.pickup_datetime+" · "+why)
 ]);
 return json({ok:true,status:"RESCHEDULE",pickup_datetime:b.pickup_datetime});
}
const orderDistanceMatch=p.match(/^\/api\/orders\/([\w-]+)\/distance$/);
if(orderDistanceMatch&&r.method==="PATCH"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const b=await body(r),distance=Number(b?.distance_km);
 if(!Number.isFinite(distance)||distance<=0||distance>1000)return json({error:"Jarak harus lebih dari 0 dan maksimal 1.000 km."},400);
 const old=await env.DB.prepare("SELECT status,customer_rate_per_km,courier_rate_per_km,total_payment,distance_km,courier_share,price,minimum_price FROM orders WHERE id=?").bind(orderDistanceMatch[1]).first();
 if(!old)return json({error:"Order tidak ditemukan"},404);
 if(old.status==="SUCCESS"||old.status==="CANCEL")return json({error:"Order sudah final (lunas/dibatalkan), jarak tidak dapat diubah."},409);
 const customerRate=Number(old.customer_rate_per_km||0)||Math.round(Number(old.total_payment||old.price||0)/Math.max(Number(old.distance_km||0),0.1)),courierRate=Number(old.courier_rate_per_km||0)||Math.round(Number(old.courier_share||0)/Math.max(Number(old.distance_km||0),0.1));
 const total=Math.ceil(Math.max(Number(old.minimum_price||0),distance*customerRate)/100)*100,courier=Math.min(total,Math.round(distance*courierRate)),company=total-courier;
 await env.DB.batch([
  env.DB.prepare("UPDATE orders SET distance_km=?,total_payment=?,price=?,courier_share=?,company_share=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(distance,total,total,courier,company,orderDistanceMatch[1]),
  env.DB.prepare("INSERT INTO order_events(id,order_id,actor_id,from_status,to_status,note) VALUES(?,?,?,?,?,?)").bind(uid(),orderDistanceMatch[1],user.id,old.status,old.status,"Jarak dikoreksi "+Number(old.distance_km||0)+" → "+distance+" km; total "+total),
  env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'ORDER_DISTANCE_CORRECTED','ORDER',?,?)").bind(uid(),user.id,orderDistanceMatch[1],"Jarak menjadi "+distance+" km; total "+total)
 ]);
 return json({ok:true,distance_km:distance,total_payment:total});
}
const orderPaymentStatusMatch=p.match(/^\/api\/orders\/([\w-]+)\/payment-status$/);
if(orderPaymentStatusMatch&&r.method==="PATCH"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const b=await body(r),approved=b?.status;
 if(!["VERIFIED","PENDING"].includes(approved))return json({error:"Pilih Verified atau Pending."},400);
 const old=await env.DB.prepare("SELECT status,payment_status FROM orders WHERE id=?").bind(orderPaymentStatusMatch[1]).first();
 if(!old)return json({error:"Order tidak ditemukan"},404);
 if(old.status==="SUCCESS")return json({error:"Order Success terkunci permanen."},409);
 if(old.status!=="TRIP_COMPLETED"&&old.status!=="PENDING_PAYMENT")return json({error:"Pembayaran hanya dapat diverifikasi setelah trip selesai."},409);
 const next=approved==="VERIFIED"?"SUCCESS":"PENDING_PAYMENT",pay=approved==="VERIFIED"?"PAID":"PENDING";
 await env.DB.batch([
  env.DB.prepare("UPDATE orders SET status=?,payment_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(next,pay,orderPaymentStatusMatch[1]),
  env.DB.prepare("INSERT INTO order_events(id,order_id,actor_id,from_status,to_status,note) VALUES(?,?,?,?,?,?)").bind(uid(),orderPaymentStatusMatch[1],user.id,old.status,next,approved==="VERIFIED"?"Pembayaran diverifikasi, order selesai":"Bukti pembayaran ditolak"+(alasan(b)?" · Alasan: "+alasan(b):"")),
  env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)").bind(uid(),user.id,"PAYMENT_STATUS_CHANGED","ORDER",orderPaymentStatusMatch[1],old.status+" -> "+next)
 ]);
 return json({ok:true,status:next,payment_status:pay});
}
if(p==="/api/admin/orders/export"&&r.method==="GET"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const from=u.searchParams.get("from"),to=u.searchParams.get("to"),type=u.searchParams.get("type"),status=u.searchParams.get("status");
 const validStatuses=["NEW_ORDER","VERIFIED","PROCESS","ON_TRIP","TRIP_COMPLETED","PENDING_PAYMENT","SUCCESS","RESCHEDULE","CANCEL"];
 if(type&&!["RIDE","SEND"].includes(type))return json({error:"Filter layanan tidak valid."},400);
 if(status&&!validStatuses.includes(status))return json({error:"Filter status tidak valid."},400);
 if((from&&!/^\d{4}-\d{2}-\d{2}$/.test(from))||(to&&!/^\d{4}-\d{2}-\d{2}$/.test(to))||(from&&to&&from>to))return json({error:"Rentang tanggal tidak valid."},400);
 const clauses=[],args=[];
 if(from){clauses.push("date(o.created_at)>=date(?)");args.push(from)}
 if(to){clauses.push("date(o.created_at)<=date(?)");args.push(to)}
 if(type){clauses.push("o.type=?");args.push(type)}
 if(status){clauses.push("o.status=?");args.push(status)}
 const where=clauses.length?" WHERE "+clauses.join(" AND "):"";
 const data=await env.DB.prepare("SELECT o.order_code,o.type,o.created_at,o.pickup_datetime,o.customer_name,o.customer_phone,o.customer_email,o.pickup_label,o.destination_label,o.distance_km,o.vehicle,o.passenger_count,o.item_type,o.item_weight_kg,o.recipient_name,o.recipient_phone,o.delivery_speed,o.payment_method,o.total_payment,o.courier_share,o.company_share,o.courier_rate_per_km,o.customer_rate_per_km,o.status,o.payment_status,c.name courier_name,c.phone courier_phone,o.notes FROM orders o LEFT JOIN users c ON c.id=o.courier_id"+where+" ORDER BY o.created_at DESC").bind(...args).all();
 const cols=["order_code","type","created_at","pickup_datetime","customer_name","customer_phone","customer_email","pickup_label","destination_label","distance_km","vehicle","passenger_count","item_type","item_weight_kg","recipient_name","recipient_phone","delivery_speed","payment_method","total_payment","courier_share","company_share","courier_rate_per_km","customer_rate_per_km","status","payment_status","courier_name","courier_phone","notes"];
 const esc=v=>'"'+String(v??"").replaceAll('"','""')+'"';
 const csv=[cols.join(","),...(data.results||[]).map(row=>cols.map(k=>esc(row[k])).join(","))].join("\r\n");
 return new Response("\uFEFF"+csv,{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":"attachment; filename=HGTrans_orders_"+(from||"all")+"_"+(to||"all")+".csv","cache-control":"no-store"}});
}
if(p==="/api/admin/dashboard"&&r.method==="GET"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const d=await env.DB.prepare("SELECT (SELECT COUNT(*) FROM orders) total_orders,(SELECT COUNT(*) FROM orders WHERE status IN ('NEW_ORDER','VERIFIED','PENDING_PAYMENT')) waiting_orders,(SELECT COUNT(*) FROM orders WHERE status IN ('PROCESS','ON_TRIP','TRIP_COMPLETED','RESCHEDULE')) active_orders,(SELECT COUNT(*) FROM orders WHERE status='SUCCESS') completed_orders,(SELECT COUNT(*) FROM users WHERE role='COURIER' AND active=1) active_couriers,(SELECT COUNT(*) FROM users WHERE role='CUSTOMER' AND active=1) active_customers,(SELECT COALESCE(SUM(total_payment),0) FROM orders WHERE status='SUCCESS') total_revenue,(SELECT COALESCE(SUM(courier_share),0) FROM orders WHERE status='SUCCESS') courier_payout,(SELECT COALESCE(SUM(company_share),0) FROM orders WHERE status='SUCCESS') company_net").first();
 return json({metrics:d});
}
if(p==="/api/admin/summary"&&r.method==="GET"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const [users,orders,activeOrders,completed,cancelled,couriers]=await Promise.all([
  env.DB.prepare("SELECT COUNT(*) n FROM users WHERE active=1").first(),
  env.DB.prepare("SELECT COUNT(*) n FROM orders").first(),
  env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE status IN ('NEW_ORDER','VERIFIED','PENDING_PAYMENT','PROCESS','ON_TRIP','RESCHEDULE')").first(),
  env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE status IN ('TRIP_COMPLETED','SUCCESS')").first(),
  env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE status='CANCEL'").first(),
  env.DB.prepare("SELECT COUNT(*) n FROM users WHERE role='COURIER' AND active=1").first()
 ]);
 return json({users:users.n,orders:orders.n,active_orders:activeOrders.n,completed:completed.n,cancelled:cancelled.n,active_couriers:couriers.n});
}
if(p==="/api/admin/users"&&r.method==="GET"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 let d;try{d=await env.DB.prepare("SELECT id,name,email,phone,role,active,is_cp,courier_vehicle,can_manage_pricing,created_at FROM users WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 500").all()}catch{d=await env.DB.prepare("SELECT id,name,email,phone,role,active,created_at FROM users ORDER BY created_at DESC LIMIT 500").all()}
 const owners=ownerEmails(env);return json({users:(d.results||[]).map(x=>({...x,is_owner:x.role==="ADMIN"&&owners.includes(String(x.email||"").toLowerCase())}))});
}
if(p==="/api/admin/users"&&r.method==="POST"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const b=await body(r);
 if(typeof b?.name!=="string"||typeof b?.email!=="string"||typeof b?.password!=="string"||!["ADMIN","CUSTOMER","COURIER"].includes(b.role)||b.name.trim().length<2||b.name.length>100||!validEmail(b.email.trim())||b.password.length<12||b.password.length>1024)return json({error:"Nama, email, role, atau password tidak valid. Password minimal 12 karakter."},400);
 const id=uid(),email=b.email.trim().toLowerCase();
 try{
  await env.DB.prepare("INSERT INTO users(id,name,email,phone,password_hash,role) VALUES(?,?,?,?,?,?)").bind(id,b.name.trim(),email,typeof b.phone==="string"?b.phone.trim().slice(0,30):null,await hashPass(b.password),b.role).run();
 }catch{return json({error:"Email sudah digunakan atau data tidak valid"},409)}
 await env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'USER_CREATED','USER',?,?)").bind(uid(),user.id,id,b.role).run();
 return json({ok:true,user:{id,name:b.name.trim(),email,role:b.role,active:1}},201);
}
if(p==="/api/auth/password"&&r.method==="POST"){
 const b=await body(r),target=await env.DB.prepare("SELECT password_hash FROM users WHERE id=? AND active=1").bind(user.id).first();
 if(!target)return json({error:"Akun tidak ditemukan atau tidak aktif"},404);
 if(typeof b?.current_password!=="string"||typeof b?.new_password!=="string"||b.new_password.length<12||b.new_password.length>1024)return json({error:"Password baru minimal 12 karakter"},400);
 if(!(await validPass(b.current_password,target.password_hash)))return json({error:"Password saat ini salah"},401);
 if(b.current_password===b.new_password)return json({error:"Password baru harus berbeda"},400);
 const token=(r.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("hg_session="))?.slice(11)||"";
 await env.DB.prepare("UPDATE users SET password_hash=? WHERE id=?").bind(await hashPass(b.new_password),user.id).run();
 await env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").bind(user.id,await sha(token)).run();
 await env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'SELF_PASSWORD_CHANGED','USER',?,'Password diubah oleh pemilik akun')").bind(uid(),user.id,user.id).run();
 return json({ok:true,message:"Password berhasil diubah. Sesi perangkat lain telah dikeluarkan."});
}
const passwordMatch=p.match(/^\/api\/admin\/users\/([\w-]+)\/password$/);
if(passwordMatch&&r.method==="POST"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const b=await body(r),target=await env.DB.prepare("SELECT id,role,email,active FROM users WHERE id=?").bind(passwordMatch[1]).first();
 if(!target)return json({error:"Pengguna tidak ditemukan"},404);
 if(Number(target.active)===1){const g=ownerGuard(target);if(g)return json({error:"Password akun Pemilik yang aktif hanya bisa diubah oleh Pemilik sendiri (menu Akun)."},403)}
 if(typeof b?.password!=="string"||b.password.length<12||b.password.length>1024)return json({error:"Password baru minimal 12 karakter"},400);
 const currentToken=(r.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("hg_session="))?.slice(11);
 const currentHash=currentToken?await sha(currentToken):"";
 await env.DB.prepare("UPDATE users SET password_hash=? WHERE id=?").bind(await hashPass(b.password),target.id).run();
 await env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").bind(target.id,currentHash).run();
 await env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'USER_PASSWORD_RESET','USER',?,'Password direset oleh admin')").bind(uid(),user.id,target.id).run();
 return json({ok:true,message:"Password berhasil direset. Sesi perangkat lain telah dikeluarkan."});
}
const editUserMatch=p.match(/^\/api\/admin\/users\/([\w-]+)$/);
if(editUserMatch&&r.method==="PATCH"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const b=await body(r),target=await env.DB.prepare("SELECT id,name,email,phone,role,deleted_at FROM users WHERE id=?").bind(editUserMatch[1]).first();
 if(!target||target.deleted_at)return json({error:"Pengguna tidak ditemukan"},404);
 {const g=ownerGuard(target);if(g)return g}
 const name=typeof b?.name==="string"?b.name.trim():"",email=typeof b?.email==="string"?b.email.trim().toLowerCase():"",phone=typeof b?.phone==="string"?b.phone.trim():"";
 if(name.length<2||name.length>100)return json({error:"Nama 2–100 karakter."},400);
 if(!validEmail(email))return json({error:"Format email tidak valid."},400);
 if(phone&&(phone.length>30||phone.replace(/[^0-9]/g,"").length<8))return json({error:"Nomor telepon tidak valid."},400);
 if(isOwner(env,target)&&email!==String(target.email||"").toLowerCase())return json({error:"Email akun Pemilik tidak bisa diganti dari aplikasi, karena status Pemilik mengikuti email di secret OWNER_EMAIL."},400);
 const dup=await env.DB.prepare("SELECT id FROM users WHERE lower(email)=? AND id<>?").bind(email,target.id).first();
 if(dup)return json({error:"Email sudah dipakai akun lain."},409);
 await env.DB.batch([
  env.DB.prepare("UPDATE users SET name=?,email=?,phone=? WHERE id=?").bind(name,email,phone||null,target.id),
  env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)").bind(uid(),user.id,"USER_UPDATED","USER",target.id,"Data akun diubah: "+[target.name!==name?"nama":"",String(target.email||"").toLowerCase()!==email?"email":"",(target.phone||"")!==phone?"telepon":""].filter(Boolean).join(", "))
 ]);
 return json({ok:true});
}
const deleteUserMatch=p.match(/^\/api\/admin\/users\/([\w-]+)$/);
if(deleteUserMatch&&r.method==="DELETE"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const target=await env.DB.prepare("SELECT id,name,role,active,email,deleted_at FROM users WHERE id=?").bind(deleteUserMatch[1]).first();
 if(!target||target.deleted_at)return json({error:"Pengguna tidak ditemukan"},404);
 if(isOwner(env,target))return json({error:"Akun Pemilik tidak bisa dihapus. Ganti dulu email di secret OWNER_EMAIL kalau memang ingin memindahkan Pemilik."},400);
 if(target.id===user.id)return json({error:"Akun yang sedang digunakan tidak dapat dihapus"},400);
 if(target.role==="ADMIN"){
  const n=await env.DB.prepare("SELECT COUNT(*) n FROM users WHERE role='ADMIN' AND active=1").first();
  if(target.active&&n.n<=1)return json({error:"Admin aktif terakhir tidak dapat dihapus"},400);
 }
 const today=new Date(Date.now()+7*3600e3).toISOString().slice(0,10),rand=hex(crypto.getRandomValues(new Uint8Array(24)));
 await env.DB.batch([
  env.DB.prepare("UPDATE users SET active=0,deleted_at=CURRENT_TIMESTAMP,deleted_email=email,email=?,password_hash=?,is_cp=0,can_manage_pricing=0 WHERE id=?").bind("deleted+"+target.id+"@hgtrans.invalid","deleted:"+rand,target.id),
  env.DB.prepare("UPDATE orders SET preferred_courier_id=NULL WHERE preferred_courier_id=? AND status IN ('NEW_ORDER','VERIFIED','RESCHEDULE')").bind(target.id),
  env.DB.prepare("DELETE FROM courier_availability WHERE courier_id=? AND day>=?").bind(target.id,today),
  env.DB.prepare("DELETE FROM route_quotes WHERE user_id=?").bind(target.id),
  env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(target.id)
 ]);
 await env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'USER_DELETED','USER',?,?)").bind(uid(),user.id,target.id,"Akun dihapus: "+target.name+" ("+target.email+"); riwayat order tetap tersimpan").run();
 return json({ok:true});
}
if(p==="/api/contacts"&&r.method==="GET"){
 try{const d=await env.DB.prepare("SELECT id,name,phone FROM users WHERE role='ADMIN' AND active=1 AND is_cp=1 AND phone IS NOT NULL AND TRIM(phone)<>'' ORDER BY name").all();return json({admins:d.results||[]})}
 catch(e){console.error("CONTACTS_FAILED",String(e));return json({admins:[]})}
}
const paMatch=p.match(/^\/api\/admin\/users\/([\w-]+)\/pricing-access$/);
if(paMatch&&r.method==="PATCH"){
 if(!user.is_owner)return json({error:"Hanya Pemilik yang bisa memberi atau mencabut izin Kelola Tarif."},403);
 const b=await body(r),target=await env.DB.prepare("SELECT id,name,email,role FROM users WHERE id=?").bind(paMatch[1]).first();
 if(!target)return json({error:"Pengguna tidak ditemukan"},404);
 if(target.role!=="ADMIN")return json({error:"Izin tarif hanya untuk akun admin"},400);
 if(isOwner(env,target))return json({error:"Pemilik selalu punya izin tarif."},400);
 if(typeof b?.allow!=="boolean")return json({error:"Status izin tidak valid"},400);
 await env.DB.batch([
  env.DB.prepare("UPDATE users SET can_manage_pricing=? WHERE id=?").bind(b.allow?1:0,target.id),
  env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)").bind(uid(),user.id,b.allow?"PRICING_ACCESS_GRANTED":"PRICING_ACCESS_REVOKED","USER",target.id,(b.allow?"Izin tarif diberikan: ":"Izin tarif dicabut: ")+target.name)
 ]);
 return json({ok:true});
}
const cpMatch=p.match(/^\/api\/admin\/users\/([\w-]+)\/cp$/);
if(cpMatch&&r.method==="PATCH"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const b=await body(r),target=await env.DB.prepare("SELECT id,name,role,phone FROM users WHERE id=?").bind(cpMatch[1]).first();
 if(!target)return json({error:"Pengguna tidak ditemukan"},404);
 if(target.role!=="ADMIN")return json({error:"Hanya akun admin yang bisa dijadikan CP"},400);
 if(typeof b?.is_cp!=="boolean")return json({error:"Status CP tidak valid"},400);
 if(b.is_cp&&String(target.phone||"").replace(/[^0-9]/g,"").length<9)return json({error:"Admin ini belum punya nomor telepon yang valid. Isi nomornya dulu di menu Akun milik admin tersebut."},400);
 await env.DB.prepare("UPDATE users SET is_cp=? WHERE id=?").bind(b.is_cp?1:0,target.id).run();
 await env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)").bind(uid(),user.id,b.is_cp?"USER_CP_ON":"USER_CP_OFF","USER",target.id,(b.is_cp?"Dijadikan CP: ":"CP dilepas: ")+target.name).run();
 return json({ok:true});
}
const activeMatch=p.match(/^\/api\/admin\/users\/([\w-]+)\/active$/);
if(activeMatch&&r.method==="PATCH"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const b=await body(r),target=await env.DB.prepare("SELECT id,role,active,email FROM users WHERE id=?").bind(activeMatch[1]).first();
 if(!target)return json({error:"Pengguna tidak ditemukan"},404);
 if(b?.active===false){const g=ownerGuard(target);if(g)return g}
 if(target.id===user.id&&b?.active===false)return json({error:"Akun admin yang sedang digunakan tidak dapat dinonaktifkan"},400);
 if(typeof b?.active!=="boolean")return json({error:"Status aktif tidak valid"},400);
 if(target.role==="ADMIN"&&b.active===false){
  const n=await env.DB.prepare("SELECT COUNT(*) n FROM users WHERE role='ADMIN' AND active=1").first();
  if(n.n<=1)return json({error:"Minimal harus ada satu admin aktif"},400);
 }
 await env.DB.prepare("UPDATE users SET active=? WHERE id=?").bind(b.active?1:0,target.id).run();
 if(!b.active)await env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(target.id).run();
 await env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)").bind(uid(),user.id,b.active?"USER_ACTIVATED":"USER_DEACTIVATED","USER",target.id,target.role).run();
 return json({ok:true});
}
const assignMatch=p.match(/^\/api\/orders\/([\w-]+)\/assign$/);
if(assignMatch&&r.method==="PATCH"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const b=await body(r),courier=await env.DB.prepare("SELECT id,name,courier_vehicle FROM users WHERE id=? AND role='COURIER' AND active=1").bind(b?.courierId).first();
 if(!courier)return json({error:"Pilih akun kurir aktif yang valid"},400);
 const order=await env.DB.prepare("SELECT id,courier_id,status,type,vehicle FROM orders WHERE id=?").bind(assignMatch[1]).first();
 if(!order)return json({error:"Order tidak ditemukan"},404);
 {const mm=vehicleMismatch(courier,order);if(mm)return json({error:mm},400)}
 if(!["NEW_ORDER","VERIFIED","RESCHEDULE","ON_TRIP"].includes(order.status))return json({error:"Kurir hanya dapat ditugaskan pada order yang belum menyelesaikan trip."},409);
 const previous=order.status;
 await env.DB.batch([
  env.DB.prepare("UPDATE orders SET assigned_at=CASE WHEN status IN ('NEW_ORDER','VERIFIED','RESCHEDULE') OR courier_id IS NOT ? THEN CURRENT_TIMESTAMP ELSE assigned_at END,courier_id=?,status='ON_TRIP',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=?").bind(courier.id,courier.id,order.id,previous),
  env.DB.prepare("INSERT INTO order_events(id,order_id,actor_id,from_status,to_status,note) VALUES(?,?,?,?,?,?)").bind(uid(),order.id,user.id,previous,"ON_TRIP",previous==="ON_TRIP"?"Kurir diganti ke "+courier.name:previous==="NEW_ORDER"?"Order dikonfirmasi, kurir ditugaskan: "+courier.name:"Kurir ditugaskan: "+courier.name),
  env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)").bind(uid(),user.id,previous==="ON_TRIP"?"COURIER_REASSIGNED":"COURIER_ASSIGNED","ORDER",order.id,courier.id)
 ]);
 return json({ok:true,status:"ON_TRIP"});
}
{const nr=await handleNotifyAdmin(r,p,env,user,body);if(nr)return nr}
{const cr=await handleCouriers(r,p,u,env,user,body);if(cr)return cr}
{const ar=await handleAnalytics(r,p,u,env,user,body);if(ar)return ar}
if(p==="/api/config/maps"&&r.method==="GET")return mapsConfig(env);
if(p==="/api/presets"&&r.method==="GET"){
 const d=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key LIKE 'preset_location:%' ORDER BY setting_key").all();
 const locations=(d.results||[]).map(x=>{try{return JSON.parse(x.setting_value)}catch{return null}}).filter(x=>x&&x.active!==false);
 return json({locations});
}
if(p==="/api/admin/presets"&&r.method==="GET"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const d=await env.DB.prepare("SELECT setting_key,setting_value FROM app_settings WHERE setting_key LIKE 'preset_location:%' ORDER BY setting_key").all();
 return json({locations:(d.results||[]).map(x=>{try{return JSON.parse(x.setting_value)}catch{return null}}).filter(Boolean)});
}
if(p==="/api/admin/presets/bulk"&&r.method==="POST"){if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);const b=await body(r),items=Array.isArray(b?.locations)?b.locations:[];if(!items.length||items.length>500)return json({error:"CSV harus berisi 1 sampai 500 lokasi per unggahan."},400);const now=new Date().toISOString(),prepared=[];for(const item of items){const name=String(item?.name||"").trim(),address=String(item?.address||"").trim(),lat=Number(item?.lat),lng=Number(item?.lng);if(!name||name.length>80||!address||address.length>300||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return json({error:"Ada baris CSV tidak valid. Periksa nama, alamat, latitude, longitude."},400);const id=uid(),value={id,name,address,lat,lng,active:true,created_at:now};prepared.push(env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES(?,?)").bind("preset_location:"+id,JSON.stringify(value)))}for(let i=0;i<prepared.length;i+=100)await env.DB.batch(prepared.slice(i,i+100));return json({ok:true,imported:prepared.length},201)}if(p==="/api/admin/presets"&&r.method==="POST"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const b=await body(r),name=String(b?.name||"").trim(),address=String(b?.address||"").trim(),lat=Number(b?.lat),lng=Number(b?.lng);
 if(!name||name.length>80||!address||address.length>300||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return json({error:"Nama, alamat, atau koordinat lokasi tidak valid."},400);
 const id=uid(),value={id,name,address,lat,lng,active:true,created_at:new Date().toISOString()};
 await env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES(?,?)").bind("preset_location:"+id,JSON.stringify(value)).run();
 await env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'PRESET_LOCATION_CREATED','SETTING',?,?)").bind(uid(),user.id,id,name).run();
 return json({ok:true,location:value},201);
}
const presetDelete=p.match(/^\/api\/admin\/presets\/([\w-]+)$/);
if(presetDelete&&r.method==="PUT"){if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);const b=await body(r),name=String(b?.name||"").trim(),address=String(b?.address||"").trim(),lat=Number(b?.lat),lng=Number(b?.lng),key="preset_location:"+presetDelete[1],row=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key=?").bind(key).first();if(!row)return json({error:"Lokasi preset tidak ditemukan"},404);if(!name||name.length>80||!address||address.length>300||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return json({error:"Data lokasi tidak valid."},400);const value={...JSON.parse(row.setting_value),name,address,lat,lng,updated_at:new Date().toISOString()};await env.DB.prepare("UPDATE app_settings SET setting_value=? WHERE setting_key=?").bind(JSON.stringify(value),key).run();return json({ok:true,location:value})}if(presetDelete&&r.method==="PATCH"){if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);const b=await body(r),key="preset_location:"+presetDelete[1],row=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key=?").bind(key).first();if(!row)return json({error:"Lokasi preset tidak ditemukan"},404);const value={...JSON.parse(row.setting_value),active:b?.active===true,updated_at:new Date().toISOString()};await env.DB.prepare("UPDATE app_settings SET setting_value=? WHERE setting_key=?").bind(JSON.stringify(value),key).run();return json({ok:true,location:value})}if(presetDelete&&r.method==="DELETE"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const key="preset_location:"+presetDelete[1],row=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key=?").bind(key).first();
 if(!row)return json({error:"Lokasi preset tidak ditemukan"},404);
 await env.DB.prepare("DELETE FROM app_settings WHERE setting_key=?").bind(key).run();
 await env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'PRESET_LOCATION_DELETED','SETTING',?,?)").bind(uid(),user.id,presetDelete[1],"Preset lokasi dihapus").run();
 return json({ok:true});
}
if(p==="/api/pricing"&&r.method==="GET"){
 const d=await env.DB.prepare("SELECT service_type,rate_per_km,minimum_price FROM pricing_rules WHERE active=1 ORDER BY effective_from DESC").all();
 const latest={};for(const row of d.results||[])if(!latest[row.service_type])latest[row.service_type]=row;
 return json({rules:Object.values(latest)});
}
if(p==="/api/admin/pricing"&&r.method==="GET"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 const d=await env.DB.prepare("SELECT id,service_type,rate_per_km,courier_rate_per_km,minimum_price,effective_from FROM pricing_rules WHERE active=1 ORDER BY service_type").all();
 return json({rules:d.results});
}
if(p==="/api/admin/pricing"&&r.method==="POST"){
 if(user.role!=="ADMIN")return json({error:"Hanya admin"},403);
 if(!user.can_manage_pricing)return json({error:"Akun ini tidak punya izin mengubah tarif. Minta Pemilik memberi izin Kelola Tarif."},403);
 const b=await body(r),types=["RIDE_MOTOR","RIDE_CAR","SEND"];
 if(!types.includes(b?.service_type)||!Number.isSafeInteger(b.rate_per_km)||!Number.isSafeInteger(b.courier_rate_per_km)||!Number.isSafeInteger(b.minimum_price)||b.rate_per_km<0||b.rate_per_km>10000000||b.courier_rate_per_km<0||b.courier_rate_per_km>b.rate_per_km||b.rate_per_km%50!==0||b.courier_rate_per_km%50!==0||b.minimum_price<0||b.minimum_price>100000000)return json({error:"Tarif customer/kurir tidak valid. Tarif per km harus kelipatan Rp 50, dan tarif kurir tidak boleh melebihi tarif customer."},400);
 const id=uid();
 await env.DB.batch([
  env.DB.prepare("UPDATE pricing_rules SET active=0 WHERE service_type=? AND active=1").bind(b.service_type),
  env.DB.prepare("INSERT INTO pricing_rules(id,service_type,rate_per_km,courier_rate_per_km,minimum_price,active) VALUES(?,?,?,?,?,1)").bind(id,b.service_type,b.rate_per_km,b.courier_rate_per_km,b.minimum_price),
  env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'PRICING_UPDATED','PRICING',?,?)").bind(uid(),user.id,id,b.service_type+" rate="+b.rate_per_km+" minimum="+b.minimum_price)
 ]);
 return json({ok:true,id},201);
}
if(p==="/api/orders"&&r.method==="GET"){let q=user.role==="ADMIN"?(()=>{const v=u.searchParams.get("view"),f=u.searchParams.get("from"),t=u.searchParams.get("to"),ty=u.searchParams.get("type"),st=u.searchParams.get("status"),day=x=>/^\d{4}-\d{2}-\d{2}$/.test(x||"");const base="SELECT o.*,c.name AS courier_name,c.phone AS courier_phone,(SELECT e.note FROM order_events e WHERE e.order_id=o.id AND e.to_status=o.status AND o.status IN ('CANCEL','RESCHEDULE','PENDING_PAYMENT') ORDER BY e.created_at DESC,e.rowid DESC LIMIT 1) AS status_note,pc.name AS preferred_courier_name,rt.rating AS rating,rt.comment AS rating_comment,rt.tags AS rating_tags FROM orders o LEFT JOIN users c ON c.id=o.courier_id LEFT JOIN users pc ON pc.id=o.preferred_courier_id LEFT JOIN order_ratings rt ON rt.order_id=o.id ";
 // admin: filter tab, tanggal (WIB), layanan, dan status dikerjakan di server; maks 200 order (+1 untuk tahu masih ada lagi)
 if(!["ACTIVE","HISTORY","ALL"].includes(v))return env.DB.prepare(base+"ORDER BY o.created_at DESC LIMIT 200");
 const w=[],a=[];if(v==="ACTIVE")w.push("o.status NOT IN ('SUCCESS','CANCEL')");else{if(v==="HISTORY")w.push("o.status IN ('SUCCESS','CANCEL')");if(day(f)&&day(t)){w.push("o.created_at >= datetime(?,'-7 hours') AND o.created_at < datetime(?,'+1 day','-7 hours')");a.push(f,t)}}
 if(ty==="RIDE"||ty==="SEND"){w.push("o.type=?");a.push(ty)}if(/^[A-Z_]{3,20}$/.test(st||"")){w.push("o.status=?");a.push(st)}
 return env.DB.prepare(base+(w.length?"WHERE "+w.join(" AND ")+" ":"")+"ORDER BY o.created_at DESC LIMIT 201").bind(...a)})():user.role==="COURIER"?env.DB.prepare("SELECT o.*,c.name AS courier_name,c.phone AS courier_phone,(SELECT e.note FROM order_events e WHERE e.order_id=o.id AND e.to_status=o.status AND o.status IN ('CANCEL','RESCHEDULE','PENDING_PAYMENT') ORDER BY e.created_at DESC,e.rowid DESC LIMIT 1) AS status_note,pc.name AS preferred_courier_name,rt.rating AS rating,rt.comment AS rating_comment,rt.tags AS rating_tags FROM orders o LEFT JOIN users c ON c.id=o.courier_id LEFT JOIN users pc ON pc.id=o.preferred_courier_id LEFT JOIN order_ratings rt ON rt.order_id=o.id WHERE o.courier_id=? ORDER BY o.created_at DESC LIMIT 200").bind(user.id):env.DB.prepare("SELECT o.*,c.name AS courier_name,c.phone AS courier_phone,(SELECT e.note FROM order_events e WHERE e.order_id=o.id AND e.to_status=o.status AND o.status IN ('CANCEL','RESCHEDULE','PENDING_PAYMENT') ORDER BY e.created_at DESC,e.rowid DESC LIMIT 1) AS status_note,pc.name AS preferred_courier_name,rt.rating AS rating,rt.comment AS rating_comment,rt.tags AS rating_tags FROM orders o LEFT JOIN users c ON c.id=o.courier_id LEFT JOIN users pc ON pc.id=o.preferred_courier_id LEFT JOIN order_ratings rt ON rt.order_id=o.id WHERE o.customer_id=? ORDER BY o.created_at DESC LIMIT 100").bind(user.id);const d=await q.all();const orders=d.results||[];let more=false;if(orders.length>200){orders.length=200;more=true}if(user.role==="CUSTOMER")for(const o of orders){delete o.company_share;delete o.courier_share;delete o.courier_rate_per_km;delete o.customer_rate_per_km;delete o.created_by_id;}else if(user.role==="COURIER")for(const o of orders){delete o.company_share;delete o.customer_rate_per_km;delete o.created_by_id;}return json(more?{orders,more:true}:{orders})}
if(p==="/api/orders"&&r.method==="POST"){
 if(user.role!=="CUSTOMER"&&user.role!=="ADMIN")return json({error:"Hanya customer yang dapat membuat order"},403);
 const b=await body(r),coords=[b?.pickup_lat,b?.pickup_lng,b?.destination_lat,b?.destination_lng];
 if(!b||!["RIDE","SEND"].includes(b.type)||!coords.every(v=>typeof v==="number"&&Number.isFinite(v))||Math.abs(b.pickup_lat)>90||Math.abs(b.destination_lat)>90||Math.abs(b.pickup_lng)>180||Math.abs(b.destination_lng)>180||typeof b.pickup_label!=="string"||typeof b.destination_label!=="string"||!b.pickup_label.trim()||!b.destination_label.trim()||b.pickup_label.length>500||b.destination_label.length>500)return json({error:"Data order dan lokasi belum lengkap atau tidak valid"},400);
 const quote=typeof b.route_quote_id==="string"?await env.DB.prepare("SELECT * FROM route_quotes WHERE id=? AND user_id=? AND expires_at>?").bind(b.route_quote_id,user.id,new Date().toISOString()).first():null;
 if(!quote)return json({error:"Estimasi rute sudah kedaluwarsa atau belum dihitung. Hitung ulang jarak sebelum membuat order."},409);
 const same=(a,c)=>Math.abs(Number(a)-Number(c))<0.00001;
 if(!same(quote.pickup_lat,b.pickup_lat)||!same(quote.pickup_lng,b.pickup_lng)||!same(quote.destination_lat,b.destination_lat)||!same(quote.destination_lng,b.destination_lng))return json({error:"Lokasi berubah. Hitung ulang jarak rute."},409);
 const distance=Number(quote.distance_km);
 if(b.type==="SEND"&&(!String(b.item_type||"").trim()||!String(b.recipient_name||"").trim()||!String(b.recipient_phone||"").trim()))return json({error:"Jenis barang, nama penerima, dan nomor telepon penerima wajib diisi untuk HG Express."},400);
 if(b.type==="RIDE"&&(!Number.isInteger(Number(b.passenger_count))||Number(b.passenger_count)<1||Number(b.passenger_count)>4))return json({error:"Jumlah penumpang tidak valid."},400);
 if(typeof b.pickup_datetime!=="string"||!b.pickup_datetime.trim())return json({error:"Tanggal dan jam penjemputan wajib diisi."},400);
 const name=typeof b.customer_name==="string"&&b.customer_name.trim()?b.customer_name.trim():user.name;
 const phone=typeof b.customer_phone==="string"?b.customer_phone.trim().slice(0,30):(user.phone||"");
 const email=typeof b.customer_email==="string"?b.customer_email.trim().slice(0,254):user.email;
 const matchedCustomer=user.role==="ADMIN"&&email?await env.DB.prepare("SELECT id FROM users WHERE role='CUSTOMER' AND active=1 AND lower(email)=?").bind(email.toLowerCase()).first():null;
 const orderCustomerId=matchedCustomer?.id||user.id;
 if(name.length>100||phone.length>30||email.length>254)return json({error:"Data pemesan terlalu panjang."},400);
 const vehicle=b.type==="RIDE"?(["Motor","Mobil"].includes(b.vehicle)?b.vehicle:"Motor"):"Motor";
 const serviceKey=b.type==="RIDE"?(vehicle==="Mobil"?"RIDE_CAR":"RIDE_MOTOR"):"SEND";
 let preferredCourierId=null;
 if(b.type==="RIDE"&&typeof b.preferred_courier_id==="string"&&b.preferred_courier_id.trim()){const v=await validatePreferredCourier(env,b.preferred_courier_id.trim(),vehicle,b.pickup_datetime);if(v.error)return json({error:v.error},400);preferredCourierId=v.courier.id}
 const pricing=await env.DB.prepare("SELECT rate_per_km,minimum_price FROM pricing_rules WHERE service_type=? AND active=1 ORDER BY effective_from DESC LIMIT 1").bind(serviceKey).first();
 const rate=Number(pricing?.rate_per_km??(serviceKey==="RIDE_CAR"?3500:serviceKey==="SEND"?2000:1500));
 const courierRate=Number(pricing?.courier_rate_per_km??1000);
 const minimum=Number(pricing?.minimum_price??(b.type==="SEND"?6000:5000));
 const total=Math.ceil(Math.max(minimum,distance*rate)/100)*100;
 const courier=Math.min(total,Math.round(distance*courierRate)),company=total-courier;
 const level=b.type==="SEND"?(["REGULAR","SAMEDAY","INSTANT"].includes(b.service_level)?b.service_level:String(b.delivery_speed||"").toUpperCase()==="KILAT"?"INSTANT":String(b.delivery_speed||"").toUpperCase()==="SAME_DAY"?"SAMEDAY":"REGULAR"):null;
 const speed=level==="INSTANT"?"KILAT":level==="SAMEDAY"?"SAME_DAY":null;
 const oid=uid();
 const jakartaParts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Jakarta",year:"2-digit",month:"2-digit"}).formatToParts(new Date());
 const yy=jakartaParts.find(x=>x.type==="year")?.value,mm=jakartaParts.find(x=>x.type==="month")?.value;
 const prefix=(b.type==="RIDE"?"HGR":"HGE")+yy+mm,pad=b.type==="RIDE"?5:4;
 let code=null,inserted=false;
 for(let attempt=0;attempt<5&&!inserted;attempt++){
  const next=await env.DB.prepare("SELECT COALESCE(MAX(CAST(substr(order_code,8) AS INTEGER)),0)+1 AS n FROM orders WHERE order_code LIKE ?").bind(prefix+"%").first();
  const sequence=Number(next?.n||1);
  if(sequence>=10**pad)return json({error:"Nomor order bulan ini sudah mencapai batas."},409);
  code=prefix+String(sequence).padStart(pad,"0");
  try{
   await env.DB.prepare("INSERT INTO orders(id,order_code,type,customer_id,status,pickup_label,pickup_lat,pickup_lng,destination_label,destination_lat,destination_lng,distance_km,vehicle,notes,branch,customer_name,customer_phone,customer_email,pickup_datetime,passenger_count,item_description,item_type,item_weight_kg,delivery_speed,recipient_name,recipient_phone,payment_method,company_share,courier_share,total_payment,price) VALUES(?,?,?,?,'NEW_ORDER',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(
    oid,code,b.type,orderCustomerId,b.pickup_label.trim(),b.pickup_lat,b.pickup_lng,b.destination_label.trim(),b.destination_lat,b.destination_lng,distance,vehicle,typeof b.notes==="string"?b.notes.slice(0,1000):null,
    "Healthy Go",name,phone,email,typeof b.pickup_datetime==="string"?b.pickup_datetime.slice(0,40):null,
    b.type==="RIDE"?Math.max(1,Math.min(4,Number(b.passenger_count)||1)):null,
    b.type==="SEND"&&typeof b.item_type==="string"?b.item_type.trim().slice(0,120):null,
    b.type==="SEND"&&typeof b.item_type==="string"?b.item_type.trim().slice(0,120):null,
    b.type==="SEND"&&Number.isFinite(Number(b.item_weight_kg))?Math.max(0,Number(b.item_weight_kg)):null,
    speed,b.type==="SEND"&&typeof b.recipient_name==="string"?b.recipient_name.trim().slice(0,100):null,
    b.type==="SEND"&&typeof b.recipient_phone==="string"?b.recipient_phone.trim().slice(0,30):null,
    typeof b.payment_method==="string"?b.payment_method.slice(0,100):"Individual",company,courier,total,total
   ).run();
   inserted=true;
  }catch(e){if(!String(e?.message||e).includes("UNIQUE constraint failed: orders.order_code")||attempt===4)throw e}
 }
 if(!inserted)return json({error:"Gagal membuat nomor order. Silakan coba kembali."},409);
 await env.DB.batch([
  env.DB.prepare("UPDATE orders SET courier_rate_per_km=?,customer_rate_per_km=?,minimum_price=?,created_by_id=?,service_level=?,preferred_courier_id=? WHERE id=?").bind(courierRate,rate,minimum,user.id,level,preferredCourierId,oid),
  env.DB.prepare("INSERT INTO order_events(id,order_id,actor_id,to_status,note) VALUES(?,?,?,'NEW_ORDER','Order dibuat')").bind(uid(),oid,user.id),
  env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,'ORDER_CREATED','ORDER',?,?)").bind(uid(),user.id,oid,"Order "+code+" dibuat oleh "+user.role)
 ]);
 {const job=notifyNewOrder(env,{order_code:code,type:b.type,customer_name:name,customer_phone:phone,pickup_datetime:b.pickup_datetime,vehicle,passenger_count:b.passenger_count,item_type:b.item_type,recipient_name:b.recipient_name,pickup_label:b.pickup_label.trim(),destination_label:b.destination_label.trim(),distance_km:distance,total,created_by:user.role},u.origin).catch(e=>console.error("NOTIFY_NEW_ORDER_FAILED",String(e)));if(ctx?.waitUntil)ctx.waitUntil(job);else await job}
 return json({ok:true,order_code:code,total_payment:total,distance_km:distance},201);
}
const m=p.match(/^\/api\/orders\/([\w-]+)\/status$/);
if(m&&r.method==="PATCH"){
 const b=await body(r);
 if(user.role!=="ADMIN")return json({error:"Hanya admin yang dapat mengubah status order."},403);
 const old=await env.DB.prepare("SELECT status FROM orders WHERE id=?").bind(m[1]).first();
 if(!old)return json({error:"Order tidak ditemukan"},404);
 if(old.status==="SUCCESS"||old.status==="CANCEL")return json({error:"Order final tidak dapat diubah lagi."},409);
 const transitions={NEW_ORDER:["VERIFIED","CANCEL"],VERIFIED:["CANCEL"],RESCHEDULE:["VERIFIED","CANCEL"],ON_TRIP:["CANCEL"]};
 if(!(transitions[old.status]||[]).includes(b?.status))return json({error:"Perubahan status ini tidak diizinkan pada tahap sekarang."},409);
 const why=alasan(b)||(typeof b?.note==="string"?b.note.trim().slice(0,300):"");
 if(b.status==="CANCEL"&&why.length<3)return json({error:"Tulis alasan pembatalan (minimal 3 karakter)."},400);
 await env.DB.batch([
  env.DB.prepare("UPDATE orders SET status=?,updated_at=CURRENT_TIMESTAMP,cancelled_at=CASE WHEN ?='CANCEL' THEN CURRENT_TIMESTAMP ELSE cancelled_at END WHERE id=?").bind(b.status,b.status,m[1]),
  env.DB.prepare("INSERT INTO order_events(id,order_id,actor_id,from_status,to_status,note) VALUES(?,?,?,?,?,?)").bind(uid(),m[1],user.id,old.status,b.status,b.status==="CANCEL"?"Dibatalkan · Alasan: "+why:(why||"Order dikonfirmasi")),
  env.DB.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail) VALUES(?,?,?,?,?,?)").bind(uid(),user.id,"ORDER_STATUS_CHANGED","ORDER",m[1],old.status+" -> "+b.status+(why?" · "+why:""))
 ]);
 return json({ok:true});
}
return json({error:"Endpoint tidak ditemukan"},404)}
export default{async fetch(r,env,ctx){const u=new URL(r.url);if(u.pathname.startsWith("/api/")){try{return await api(r,env,ctx)}catch(e){return json({error:"Kesalahan server",detail:env.ENVIRONMENT==="development"?String(e):undefined},500)}}return env.ASSETS.fetch(r)}};