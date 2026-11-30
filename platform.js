import {handleSystemUpdates} from './system-updates.js';
import {ensureInventoryMonths,inventoryMonthStatement,inventoryMonthHistory} from './inventory-monthly.js';
// Authentication and live shared state for the production Worker.
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
export const stateKeys=['corssen_programa_v2','corssen_stock_v2','corssen_fichas_v2','flota_vehiculos_v3','flota_maquinarias_v3','flota_cargas','flota_mantenciones_v3','flota_inventario_v3','corssen_tambores_aceite_v2','corssen_tambor_aceite_v1','corssen_historial_aceite_v1','corssen_tanque_combustible_v1','corssen_historial_recargas_comb_v1','corssen_kardex_v1'];
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
async function sessions(db){await db.prepare('CREATE TABLE IF NOT EXISTS app_sessions (token_hash TEXT PRIMARY KEY, usuario TEXT NOT NULL, expires INTEGER NOT NULL)').run();}

const AUDIT_MODULE_NAMES={
 'corssen_programa_v2':'Programa de mantención','corssen_stock_v2':'Inventario de repuestos','corssen_fichas_v2':'Fichas técnicas',
 'flota_vehiculos_v3':'Flota de vehículos','flota_maquinarias_v3':'Maquinaria pesada','flota_cargas':'Combustible y cargas',
 'flota_mantenciones_v3':'Gestión de mantenciones','flota_inventario_v3':'Inventario de flota',
 'corssen_tambores_aceite_v2':'Tambores de aceite','corssen_tambor_aceite_v1':'Tambor de aceite',
 'corssen_historial_aceite_v1':'Historial de aceite','corssen_tanque_combustible_v1':'Estanque de combustible',
 'corssen_historial_recargas_comb_v1':'Historial de combustible','corssen_kardex_v1':'Kardex de inventario'
};
async function ensureAuditLog(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS corssen_audit_log (id TEXT PRIMARY KEY, actor TEXT NOT NULL, actor_name TEXT, role TEXT, module_key TEXT NOT NULL, module_name TEXT NOT NULL, record_id TEXT NOT NULL, action TEXT NOT NULL, changed_fields_json TEXT NOT NULL, before_json TEXT, after_json TEXT, created_at INTEGER NOT NULL)').run();
 await db.prepare('CREATE INDEX IF NOT EXISTS idx_corssen_audit_created ON corssen_audit_log(created_at DESC)').run();
 await db.prepare('CREATE INDEX IF NOT EXISTS idx_corssen_audit_module ON corssen_audit_log(module_key, record_id, created_at DESC)').run();
 await db.prepare('CREATE INDEX IF NOT EXISTS idx_corssen_audit_role ON corssen_audit_log(role, created_at DESC)').run();
}
function auditRecordId(item,index){
 if(item&&typeof item==='object'){
  for(const key of ['cod','codigo','id','folioOT','folio','numeroMaquinaria','numeroVehiculo','patente','placa','codigoEquipo','numeroSerie']){
   const value=item[key];if(value!==undefined&&value!==null&&String(value).trim())return String(value).trim();
  }
 }
 return String(index);
}
function auditRecordMap(key,value){
 if(value===null||value===undefined)return new Map();
 if(Array.isArray(value))return new Map(value.map((item,index)=>[auditRecordId(item,index),item]));
 if(value&&typeof value==='object'){
  if(['corssen_fichas_v2','corssen_tambores_aceite_v2'].includes(key))return new Map(Object.entries(value));
  return new Map([['registro_principal',value]]);
 }
 return new Map([['registro_principal',value]]);
}
function auditDiff(key,beforeValue,afterValue){
 const before=auditRecordMap(key,beforeValue),after=auditRecordMap(key,afterValue),out=[];
 for(const id of new Set([...before.keys(),...after.keys()])){
  const oldValue=before.get(id),newValue=after.get(id);
  if(JSON.stringify(oldValue)===JSON.stringify(newValue))continue;
  const action=oldValue===undefined?'CREATE':newValue===undefined?'DELETE':'UPDATE';
  const oldObj=oldValue&&typeof oldValue==='object'?oldValue:{value:oldValue};
  const newObj=newValue&&typeof newValue==='object'?newValue:{value:newValue};
  const fields=[...new Set([...Object.keys(oldObj),...Object.keys(newObj)])].filter(field=>JSON.stringify(oldObj[field])!==JSON.stringify(newObj[field]));
  out.push({id,action,fields,before:oldValue===undefined?null:oldValue,after:newValue===undefined?null:newValue});
 }
 return out;
}
function auditInsertStatements(db,key,beforeValue,afterValue,user,createdAt,expectedVersion){
 const moduleName=AUDIT_MODULE_NAMES[key]||key,encoded=JSON.stringify(afterValue);
 const role=String(user.rol||'operador').toLowerCase().trim();
 return auditDiff(key,beforeValue,afterValue).map(change=>db.prepare('INSERT INTO corssen_audit_log (id,actor,actor_name,role,module_key,module_name,record_id,action,changed_fields_json,before_json,after_json,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM app_state WHERE key=? AND version=? AND value=?)').bind(
  crypto.randomUUID(),user.usuario,user.nombre||user.usuario,role,key,moduleName,change.id,change.action,JSON.stringify(change.fields),
  change.before===null?null:JSON.stringify(change.before),change.after===null?null:JSON.stringify(change.after),createdAt,key,expectedVersion,encoded
 ));
}
async function handleAuditGet(request,db){
 await ensureAuditLog(db);
 const params=new URL(request.url).searchParams,where=[],values=[];
 const moduleKey=params.get('module'),actor=params.get('actor'),role=params.get('role'),action=params.get('action'),recordId=params.get('record_id'),q=params.get('q');
 if(moduleKey){where.push('module_key=?');values.push(moduleKey);}
 if(actor){where.push('lower(actor)=?');values.push(String(actor).toLowerCase().trim());}
 if(role){where.push('lower(role)=?');values.push(String(role).toLowerCase().trim());}
 if(action){where.push('upper(action)=?');values.push(String(action).toUpperCase().trim());}
 if(recordId){where.push('record_id=?');values.push(recordId);}
 if(q&&q.trim()){
  const like='%'+q.trim().toLowerCase()+'%';
  where.push("(lower(actor) LIKE ? OR lower(COALESCE(actor_name,'')) LIKE ? OR lower(module_name) LIKE ? OR lower(record_id) LIKE ? OR lower(changed_fields_json) LIKE ?)");
  values.push(like,like,like,like,like);
 }
 const from=Number(params.get('from')),to=Number(params.get('to'));
 if(Number.isFinite(from)&&from>0){where.push('created_at>=?');values.push(from);}
 if(Number.isFinite(to)&&to>0){where.push('created_at<=?');values.push(to);}
 const clause=where.length?' WHERE '+where.join(' AND '):'';
 const isExport=params.get('export')==='1';
 const limit=isExport?Math.min(5000,Math.max(1,Number(params.get('limit'))||5000)):Math.min(100,Math.max(1,Number(params.get('limit'))||50));
 const offset=isExport?0:Math.max(0,Number(params.get('offset'))||0);
 const [rows,total,summaryRow,modFacets,actorFacets]=await Promise.all([
  db.prepare('SELECT id,actor,actor_name,role,module_key,module_name,record_id,action,changed_fields_json,before_json,after_json,created_at FROM corssen_audit_log'+clause+' ORDER BY created_at DESC LIMIT ? OFFSET ?').bind(...values,limit,offset).all(),
  db.prepare('SELECT COUNT(*) AS total FROM corssen_audit_log'+clause).bind(...values).first(),
  db.prepare("SELECT COUNT(*) AS total_all, SUM(CASE WHEN lower(COALESCE(role,''))='admin' THEN 1 ELSE 0 END) AS admin_count, SUM(CASE WHEN lower(COALESCE(role,''))='operador' THEN 1 ELSE 0 END) AS operador_count, MAX(created_at) AS last_event_at FROM corssen_audit_log").first(),
  db.prepare('SELECT DISTINCT module_key, module_name FROM corssen_audit_log ORDER BY module_name ASC').all(),
  db.prepare("SELECT actor, MAX(COALESCE(actor_name, actor)) AS actor_name, MAX(lower(COALESCE(role,'operador'))) AS role FROM corssen_audit_log GROUP BY lower(actor) ORDER BY actor_name ASC").all()
 ]);
 const knownModules=Object.entries(AUDIT_MODULE_NAMES).map(([module_key,module_name])=>({module_key,module_name}));
 const modMap=new Map(knownModules.map(m=>[m.module_key,m]));
 for(const m of (modFacets?.results||[]))if(m.module_key&&!modMap.has(m.module_key))modMap.set(m.module_key,m);
 return json({
  ok:true,
  total:Number(total?.total||0),
  summary:{
   total_all:Number(summaryRow?.total_all||0),
   admin_count:Number(summaryRow?.admin_count||0),
   operador_count:Number(summaryRow?.operador_count||0),
   last_event_at:summaryRow?.last_event_at||null
  },
  facets:{
   modules:[...modMap.values()],
   actors:actorFacets?.results||[]
  },
  events:(rows.results||[]).map(row=>({...row,changed_fields:JSON.parse(row.changed_fields_json||'[]'),before:row.before_json?JSON.parse(row.before_json):null,after:row.after_json?JSON.parse(row.after_json):null}))
 });
}

export async function secureFetch(request,env,ctx,app){
 const url=new URL(request.url),path=url.pathname;
 if(/(?:^|\/)(?:usuarios\.json|server\.ts|worker\.js|platform\.js|support-chat\.js|[^/]+\.(?:sql|toml|env))$/i.test(path)||path.includes('/backups/'))return json({error:'Archivo no público'},403);
 const protectedPage=['/','/index.html','/usuarios','/usuarios.html','/public/index.html','/public/usuarios.html'].includes(path);
 if(!path.startsWith('/api/') && /\.(?:json|ts|sql|toml|env)$/i.test(path))return json({error:'Archivo no público'},403);
 if ((!path.startsWith('/api/') && !protectedPage) || path==='/api/health' || request.method==='OPTIONS') return app.fetch(request,env,ctx);
 if (!env.DB) return json({error:'Almacenamiento no disponible'},503);
 const db=env.DB.withSession?env.DB.withSession('first-primary'):env.DB;
 try {
  await sessions(db);
  if(path==='/api/login' && request.method==='POST'){
   const body=await request.clone().json().catch(()=>null);
   if(!body?.usuario || !body?.password) return json({mensaje:'Indica usuario y contraseña'},400);
   const response=await app.fetch(request,env,ctx);
   if(!response.ok)return response;
   const account=await response.clone().json();
   await db.prepare('DELETE FROM app_sessions WHERE expires<=?').bind(Date.now()).run();
   const token=crypto.randomUUID()+crypto.randomUUID();
   await db.prepare('INSERT INTO app_sessions(token_hash,usuario,expires) VALUES(?,?,?)').bind(await hash(token),account.usuario,Date.now()+12*60*60*1000).run();
   const headers=new Headers(response.headers);headers.set('Set-Cookie',`corssen_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200`);headers.set('Cache-Control','no-store');
   return new Response(response.body,{status:response.status,headers});
  }
  // The login page needs the public service/maintenance status before signing in.
  const publicStatus=request.method==='GET' && ['/api/servicio/estado','/api/mantenimiento/config'].includes(path);
  const token=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)corssen_session=([^;]+)/)?.[1];
  const session=token?await db.prepare('SELECT usuario FROM app_sessions WHERE token_hash=? AND expires>?').bind(await hash(token),Date.now()).first():null;
  const user=session?await db.prepare('SELECT usuario,nombre,rol,estado FROM usuarios WHERE lower(usuario)=?').bind(session.usuario).first():null;
  if(!user){if(protectedPage)return Response.redirect(new URL('/login.html',request.url),302);if(publicStatus){const headers=new Headers(request.headers);headers.delete('x-usuario');return app.fetch(new Request(request,{headers}),env,ctx);}return json({error:'SESION_REQUERIDA',mensaje:'Inicia sesión nuevamente'},401);}
  if(user.estado==='suspendido' && user.usuario!=='admin' && protectedPage)return Response.redirect(new URL('/login.html?suspendido=1',request.url),302);
  if(user.estado==='suspendido' && user.usuario!=='admin')return json({error:'USUARIO_SUSPENDIDO'},403);
  if(user.usuario!=='admin' && !['/api/logout','/api/session','/api/servicio/estado','/api/mantenimiento/config'].includes(path)){
   const service=await app.fetch(new Request(new URL('/api/servicio/estado',request.url)),env,ctx);
   const maintenance=await app.fetch(new Request(new URL('/api/mantenimiento/config',request.url)),env,ctx);
   if((await service.json()).estadoServicio==='suspendido'||(await maintenance.json()).mantenimientoActivo)return json({error:'ACCESO_SUSPENDIDO'},403);
  }
  if(path.startsWith('/api/usuarios/admin') && user.usuario!=='admin')return json({error:'Acceso exclusivo del administrador general'},403);
  const read=['GET','HEAD'].includes(request.method),admin=user.rol==='admin',general=user.usuario==='admin',progEditor=admin||String(user.usuario||'').toLowerCase().trim().startsWith('rodrigo')||String(user.nombre||'').toLowerCase().trim().startsWith('rodrigo');
  const origin=request.headers.get('Origin');
  if(!read && origin && origin!==url.origin)return json({error:'Origen no autorizado'},403);
  if(path==='/api/logout'){await db.prepare('DELETE FROM app_sessions WHERE token_hash=?').bind(await hash(token)).run();return new Response('{}',{headers:{'Content-Type':'application/json','Set-Cookie':'corssen_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'}});}
  if(path==='/api/session')return json({usuario:user.usuario,nombre:user.nombre,rol:user.rol});
  if(path==='/api/updates'||path==='/api/updates/read')return await handleSystemUpdates(request,db,user);
  if(path==='/api/inventory/monthly'){
   if(request.method!=='GET')return json({error:'Método no permitido'},405);
   return json(await inventoryMonthHistory(db));
  }
  if(path==='/api/audit'){
   if(!general)return json({error:'Acceso exclusivo del administrador general'},403);
   if(request.method!=='GET')return json({error:'Método no permitido'},405);
   return await handleAuditGet(request,db);
  }
  if(path==='/api/usuarios/claves' && !general)return json({error:'Acceso exclusivo del administrador general'},403);
  const ownAvatar=path==='/api/perfil/avatar'||path===`/api/usuarios/${encodeURIComponent(user.usuario)}/avatar`;
  if(path.startsWith('/api/usuarios') && !admin && !ownAvatar)return json({error:'Acceso exclusivo de administración'},403);
  if(!read && (path.startsWith('/api/programa')||path.startsWith('/api/fichas')||path==='/api/sync/fichas') && !(admin || (path.startsWith('/api/programa') && ['PUT','POST'].includes(request.method) && progEditor)))return json({error:'Acceso exclusivo de administración'},403);
  if((path.startsWith('/api/mantenimiento/')||path.startsWith('/api/servicio/')) && !read && !general)return json({error:'Acceso exclusivo del administrador general'},403);
  if(path==='/api/soporte/conversaciones'||path==='/api/soporte/marcar-leido'||path==='/api/backup/cron-ejecutar'){if(!general)return json({error:'Acceso exclusivo del administrador general'},403);}
  if(protectedPage){if(path.includes('usuarios')&&!admin)return Response.redirect(new URL('/',request.url),302);const headers=new Headers(request.headers);headers.set('x-usuario',user.usuario);return app.fetch(new Request(request,{headers}),env,ctx);}
  if(path==='/api/state')return liveState(request,db,user);
  if(path.startsWith('/api/programa')||path.startsWith('/api/fichas')||path==='/api/sync/fichas')return records(request,db,user,app,env,ctx);
  const headers=new Headers(request.headers);headers.set('x-usuario',user.usuario);
  const response=await app.fetch(new Request(request,{headers}),env,ctx);
  if((response.headers.get('Content-Type')||'').includes('text/html'))return json({error:'Ruta API no encontrada'},404);
  const outputHeaders=new Headers(response.headers);outputHeaders.set('Cache-Control','no-store');
  return new Response(response.body,{status:response.status,headers:outputHeaders});
 }catch(error){
  console.error('Platform request failed',error);
  const quota=/exceeded.*(?:daily|row read)|daily.*(?:limit|quota)|D1.*free tier/i.test(String(error?.message||error));
  return json(quota?{error:'CUPO_BASE_DATOS_AGOTADO',mensaje:'Cloudflare agotó el cupo diario de la base de datos. No es un error de contraseña. El servicio debe recuperar su cupo o ampliar el plan.'}:{error:'SERVICIO_NO_DISPONIBLE',mensaje:'No se pudo completar la operación con el servidor. Intenta nuevamente más tarde.'},503);
 }
}
async function liveState(request,db,user){
 await db.prepare('CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1)').run();
 // Initialize from a durable backup once, never from a browser's default dataset.
 await db.prepare('CREATE TABLE IF NOT EXISTS app_state_meta (id TEXT PRIMARY KEY)').run();
 if(!await db.prepare("SELECT id FROM app_state_meta WHERE id='initialized'").first()){
  const row=await db.prepare('SELECT data_json FROM corssen_backups ORDER BY timestamp DESC LIMIT 1').first();
  const data=row?.data_json?JSON.parse(row.data_json):{};
  // Preserve more recent individual equipment edits when initializing live state.
  const {results:program}=await db.prepare('SELECT * FROM corssen_programa').all();
  if(program.length){const items=new Map((data.corssen_programa_v2||[]).map(p=>[String(p.cod).toUpperCase(),p]));for(const row of program)items.set(String(row.cod).toUpperCase(),{...items.get(String(row.cod).toUpperCase()),...row});data.corssen_programa_v2=[...items.values()];}
  const {results:sheets}=await db.prepare('SELECT * FROM corssen_fichas').all();
  if(sheets.length){data.corssen_fichas_v2={...(data.corssen_fichas_v2||{})};for(const row of sheets){const details=row.especificaciones_json?JSON.parse(row.especificaciones_json):{};data.corssen_fichas_v2[row.cod]={...data.corssen_fichas_v2[row.cod],...details,codigo:row.cod,nombre:row.equipo||details.nombre||row.cod,filtros:row.filtros_json?JSON.parse(row.filtros_json):(details.filtros||[])};}}
  for(const key of stateKeys)if(data[key]!==undefined)await db.prepare('INSERT OR IGNORE INTO app_state(key,value) VALUES(?,?)').bind(key,JSON.stringify(data[key])).run();
  await db.prepare("INSERT OR IGNORE INTO app_state_meta(id) VALUES('initialized')").run();
 }
 if(request.method==='GET'){const {results}=await db.prepare('SELECT key,value,version FROM app_state').all();return json({ok:true,user:{usuario:user.usuario,nombre:user.nombre,rol:user.rol},entries:results.map(r=>({key:r.key,value:JSON.parse(r.value),version:r.version}))});}
 if(request.method!=='PUT')return json({error:'Método no permitido'},405);
 await ensureAuditLog(db);
 const body=await request.json();
 const changes=body.entries || [body];
 if(!Array.isArray(changes)||!changes.length||changes.length>stateKeys.length||new Set(changes.map(c=>c.key)).size!==changes.length)return json({error:'Cambios inválidos'},400);
 const statements=[],auditStatements=[],versions={},guard=crypto.randomUUID(),auditNow=Date.now();
 await db.prepare('CREATE TABLE IF NOT EXISTS app_state_guard (id TEXT PRIMARY KEY, valid INTEGER NOT NULL CHECK(valid=1))').run();
 for(const change of changes){
  const {key,value,version}=change;
  if(!stateKeys.includes(key)||value===undefined||!Number.isInteger(version)||version<0)return json({error:'Estado inválido'},400);
  if(value===null || typeof value!=='object')return json({error:'Datos del módulo inválidos'},400);
  const arrayKeys=['corssen_programa_v2','corssen_stock_v2','flota_vehiculos_v3','flota_maquinarias_v3','flota_cargas','flota_mantenciones_v3','flota_inventario_v3','corssen_historial_aceite_v1','corssen_historial_recargas_comb_v1'];
  if(arrayKeys.includes(key) && !Array.isArray(value))return json({error:'El módulo requiere una lista de registros'},400);
  if(!arrayKeys.includes(key) && Array.isArray(value))return json({error:'Estructura inválida del módulo'},400);
  if(key==='corssen_stock_v2' && value.some(r=>!Number.isFinite(Number(r.stock))||Number(r.stock)<0))return json({error:'El stock no puede ser negativo'},400);
  const tanks=key==='corssen_tambores_aceite_v2'?Object.values(value):['corssen_tanque_combustible_v1','corssen_tambor_aceite_v1'].includes(key)?[value]:[];
  if(tanks.some(t=>!t||!Number.isFinite(t.actual)||t.actual<0||(t.capacidad!==undefined&&t.actual>t.capacidad)))return json({error:'Saldo de combustible o aceite inválido'},400);
  const encoded=JSON.stringify(value);if(encoded.length>2000000)return json({error:'Datos demasiado grandes'},413);
  const current=await db.prepare('SELECT value,version FROM app_state WHERE key=?').bind(key).first();
  const canEditProg = user.rol==='admin' || String(user.usuario||'').toLowerCase().trim().startsWith('rodrigo') || String(user.nombre||'').toLowerCase().trim().startsWith('rodrigo');
  if(user.rol!=='admin' && ['corssen_programa_v2','corssen_fichas_v2','flota_vehiculos_v3','flota_maquinarias_v3'].includes(key) && !(key==='corssen_programa_v2' && canEditProg) && !allowedWorkOrderUpdate(key,current?JSON.parse(current.value):null,value,changes))return json({error:'Acceso exclusivo de administración'},403);
  if(current?.value===encoded){versions[key]=current.version;continue;}
  if((current?.version||0)!==version)return json({error:'CONFLICTO',mensaje:'Otro usuario modificó este módulo. Tus cambios se conservan en este dispositivo.'},409);
  auditStatements.push(...auditInsertStatements(db,key,current?JSON.parse(current.value):null,value,user,auditNow,version+1));
  const id=guard+key;
  statements.push(db.prepare('INSERT OR IGNORE INTO app_state(key,value,version) VALUES(?,?,0)').bind(key,encoded));
  statements.push(db.prepare('INSERT INTO app_state_guard(id,valid) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM app_state WHERE key=? AND version=?) THEN 1 ELSE 0 END').bind(id,key,version));
  statements.push(db.prepare('UPDATE app_state SET value=?,version=version+1 WHERE key=? AND version=?').bind(encoded,key,version));
  statements.push(db.prepare('DELETE FROM app_state_guard WHERE id=?').bind(id));
  versions[key]=version+1;
 }
 const trackInventory=changes.some(c=>['corssen_stock_v2','flota_inventario_v3'].includes(c.key));
 if(trackInventory && statements.length){await ensureInventoryMonths(db);const now=new Date();statements.unshift(inventoryMonthStatement(db,now,true));statements.push(inventoryMonthStatement(db,now));}
 const inlineAudit=auditStatements.slice(0,50),extraAudit=auditStatements.slice(50);
 try {
  if(statements.length)await db.batch([...statements,...inlineAudit]);
  for(let i=0;i<extraAudit.length;i+=80)await db.batch(extraAudit.slice(i,i+80));
 }
 catch(error){if(String(error).includes('CHECK constraint'))return json({error:'CONFLICTO'},409);throw error;}
 return json({ok:true,versions,version:body.key?versions[body.key]:undefined});
}
// Versioned editing used by the legacy fleet/sheet endpoints as well as live clients.
async function records(request,db,user,app,env,ctx){
 const path=new URL(request.url).pathname;
 const sheet=path.startsWith('/api/fichas')||path==='/api/sync/fichas';
 const key=sheet?'corssen_fichas_v2':'corssen_programa_v2';
 await liveState(new Request('https://test/api/state'),db,user);
 let row=await db.prepare('SELECT value,version FROM app_state WHERE key=?').bind(key).first();
 if(!row){
  const sourcePath=sheet?'/api/fichas':'/api/programa';
  const headers=new Headers(request.headers);headers.set('x-usuario',user.usuario);
  const source=await app.fetch(new Request(new URL(sourcePath,request.url),{headers}),env,ctx);
  if(!source.ok)return source;
  await db.prepare('INSERT OR IGNORE INTO app_state(key,value) VALUES(?,?)').bind(key,JSON.stringify(await source.json())).run();
  row=await db.prepare('SELECT value,version FROM app_state WHERE key=?').bind(key).first();
 }
 const value=JSON.parse(row.value),code=decodeURIComponent(path.split('/')[3]||'').trim().toUpperCase();
 if(request.method==='GET'){
  if(path==='/api/sync/fichas')return json({fichas:value});
  if(!code)return json(value);
  const item=sheet?value[code]:value.find(p=>String(p.cod).toUpperCase()===code);
  return item?json(item):json({error:'Registro no encontrado'},404);
 }
 if(!['PUT','POST','DELETE'].includes(request.method))return json({error:'Método no permitido'},405);
 const body=request.method==='DELETE'?null:await request.json();
 const beforeValue=JSON.parse(row.value);
 if(path==='/api/sync/fichas'){
  if(!body.fichas||typeof body.fichas!=='object'||Array.isArray(body.fichas))return json({error:'Fichas inválidas'},400);
  Object.assign(value,body.fichas);
 }else{
  if(!code)return json({error:'Falta el código del equipo'},400);
  if(sheet){if(body)value[code]={...value[code],...body,codigo:code};else delete value[code];}
  else{const index=value.findIndex(p=>String(p.cod).toUpperCase()===code);if(body){const next={...(value[index]||{}),...body,cod:code};if(index<0)value.push(next);else value[index]=next;}else if(index>=0)value.splice(index,1);}
 }
 await ensureAuditLog(db);
 const encoded=JSON.stringify(value),auditStatements=auditInsertStatements(db,key,beforeValue,value,user,Date.now(),row.version+1);
 const result=await db.batch([db.prepare('UPDATE app_state SET value=?,version=version+1 WHERE key=? AND version=?').bind(encoded,key,row.version),...auditStatements.slice(0,50)]);
 const updateResult=result?.[0];
 if(!updateResult?.meta?.changes&&!updateResult?.changes)return json({error:'CONFLICTO',mensaje:'Otra sesión modificó este módulo; vuelve a intentarlo'},409);
 for(let i=50;i<auditStatements.length;i+=80)await db.batch(auditStatements.slice(i,i+80));
 return json({ok:true,mensaje:'Registro guardado',version:row.version+1});
}
// Operators may update operational readings/history only together with work orders;
// they cannot create/delete equipment or alter its technical identity.
function allowedWorkOrderUpdate(key,before,after,changes){
 const orders=changes.find(c=>c.key==='flota_mantenciones_v3')?.value;
 if(!Array.isArray(orders)||!before)return false;
 const codes=new Set(orders.map(o=>String(o.codigoEquipo||o.patente||'').toUpperCase()));
 const allowed={corssen_programa_v2:['horometro','prox','estado','observaciones'],flota_vehiculos_v3:['kilometraje','estado'],flota_maquinarias_v3:['horometro','estado'],corssen_fichas_v2:['historial']}[key];
 const entries=value=>Array.isArray(value)?value.map(r=>[String(r.cod||r.codigo||r.numeroMaquinaria||r.id||r.patente).toUpperCase(),r]):Object.entries(value);
 const oldMap=new Map(entries(before)),newEntries=entries(after);
 if(oldMap.size!==newEntries.length)return false;
 const strip=obj=>Object.fromEntries(Object.entries(obj).filter(([k])=>!allowed.includes(k)));
 return newEntries.every(([code,item])=>{
  const old=oldMap.get(code);if(!old)return false;
  if(JSON.stringify(old)===JSON.stringify(item))return true;
  return codes.has(code.toUpperCase()) && JSON.stringify(strip(old))===JSON.stringify(strip(item));
 });
}
