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
 'corssen_historial_recargas_comb_v1':'Historial de combustible','corssen_kardex_v1':'Kardex de inventario',
 'corssen_backups':'Respaldos en la nube','soporte_chat':'Soporte interno','usuarios':'Gestión de usuarios'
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
function parseAuditTimeParts(rawTime){
 if(typeof rawTime!=='string')return null;
 const m=rawTime.trim().toLowerCase().match(/(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\s*\.?\s*m\.?)?/);
 if(!m)return null;
 let hh=Number(m[1]);const mi=Number(m[2]),ss=Number(m[3]||0);
 if(m[4]==='p'&&hh<12)hh+=12;
 if(m[4]==='a'&&hh===12)hh=0;
 if(hh>23||mi>59||ss>59)return null;
 return {hh,mi,ss};
}
function parseAuditTimestamp(rawDate,rawTime,fallback){
 if(typeof rawDate==='number'&&Number.isFinite(rawDate)&&rawDate>0)return rawDate<1e11?rawDate*1000:rawDate;
 const timeParts=parseAuditTimeParts(rawTime);
 if(typeof rawDate==='string'){
  const s=rawDate.trim();
  if(/^\d{10,13}$/.test(s)){const n=Number(s);return n<1e11?n*1000:n;}
  const dmy=s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if(dmy){
   const[,dd,mm,yyyy,hh,mi,ss]=dmy;
   const h=hh!==undefined?Number(hh):(timeParts?timeParts.hh:12);
   const m=mi!==undefined?Number(mi):(timeParts?timeParts.mi:0);
   const sec=ss!==undefined?Number(ss):(timeParts?timeParts.ss:0);
   const t=Date.UTC(Number(yyyy),Number(mm)-1,Number(dd),h,m,sec);
   if(Number.isFinite(t))return t;
  }
  const ym=s.match(/^(\d{4})-(\d{2})$/);
  if(ym){
   const t=Date.UTC(Number(ym[1]),Number(ym[2])-1,15,12,0,0);
   if(Number.isFinite(t))return t;
  }
  const iso=Date.parse(s.includes(' ')&&/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(s)?s.replace(' ','T')+'Z':s);
  if(Number.isFinite(iso))return iso;
 }
 if(typeof rawTime==='number'&&Number.isFinite(rawTime)&&rawTime>0)return rawTime<1e11?rawTime*1000:rawTime;
 return fallback;
}
function buildUserResolver(userRows){
 const list=(userRows||[]).map(u=>({usuario:String(u.usuario||'').toLowerCase().trim(),nombre:String(u.nombre||u.usuario||'').trim(),rol:String(u.rol||'operador').toLowerCase().trim()}));
 return (raw,fallbackRole='')=>{
  const text=String(raw||'').trim(),low=text.toLowerCase();
  if(!low||low.includes('sistema')||low.includes('cron')||low.includes('automático')||low.includes('automatico')){
   return {actor:'sistema',actor_name:text||'Sistema / Histórico',role:'sistema'};
  }
  for(const u of list){
   if(low===u.usuario||low===u.nombre.toLowerCase())return {actor:u.usuario,actor_name:u.nombre||u.usuario,role:u.rol};
  }
  if(low.includes('alexis')||low.includes('aron')||low==='administrador'||low.includes('administrador general')){
   const adm=list.find(u=>u.usuario==='admin')||{usuario:'admin',nombre:text||'Administrador General',rol:'admin'};
   return {actor:adm.usuario,actor_name:text||adm.nombre,role:adm.rol};
  }
  for(const u of list){
   const first=u.nombre.toLowerCase().split(/\s+/)[0];
   if(low.includes(u.usuario)||(first.length>=4&&low.includes(first)))return {actor:u.usuario,actor_name:text||u.nombre,role:u.rol};
  }
  if(low.includes('rodrigo'))return {actor:'rodrigo',actor_name:text,role:'operador'};
  if(low.includes('daniel'))return {actor:'daniel',actor_name:text,role:'admin'};
  const slug=low.replace(/[^a-z0-9._-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,40)||'historial';
  const roleHint=['admin','operador'].includes(String(fallbackRole||'').toLowerCase())?String(fallbackRole).toLowerCase():'sistema';
  return {actor:slug,actor_name:text,role:roleHint};
 };
}
function auditIgnoreStatement(db,id,actorInfo,key,recordId,action,fields,beforeObj,afterObj,createdAt){
 return db.prepare('INSERT OR IGNORE INTO corssen_audit_log (id,actor,actor_name,role,module_key,module_name,record_id,action,changed_fields_json,before_json,after_json,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(
  id,actorInfo.actor,actorInfo.actor_name,actorInfo.role,key,AUDIT_MODULE_NAMES[key]||key,String(recordId),action,
  JSON.stringify(fields||[]),beforeObj===null||beforeObj===undefined?null:JSON.stringify(beforeObj),
  afterObj===null||afterObj===undefined?null:JSON.stringify(afterObj),Number(createdAt)||Date.now()
 );
}
async function safeQueryAll(db,sqlText,...binds){
 try{const stmt=db.prepare(sqlText);return await (binds.length?stmt.bind(...binds):stmt).all();}
 catch(_){return {results:[]};}
}
async function safeQueryFirst(db,sqlText,...binds){
 try{const stmt=db.prepare(sqlText);return await (binds.length?stmt.bind(...binds):stmt).first();}
 catch(_){return null;}
}
async function ensureLiveStateInitialized(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1)').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS app_state_meta (id TEXT PRIMARY KEY)').run();
 if(!await db.prepare("SELECT id FROM app_state_meta WHERE id='initialized'").first()){
  const row=await safeQueryFirst(db,'SELECT data_json FROM corssen_backups ORDER BY timestamp DESC LIMIT 1');
  const data=row?.data_json?JSON.parse(row.data_json):{};
  const {results:program}=await safeQueryAll(db,'SELECT * FROM corssen_programa');
  if(program.length){const items=new Map((data.corssen_programa_v2||[]).map(p=>[String(p.cod).toUpperCase(),p]));for(const row of program)items.set(String(row.cod).toUpperCase(),{...items.get(String(row.cod).toUpperCase()),...row});data.corssen_programa_v2=[...items.values()];}
  const {results:sheets}=await safeQueryAll(db,'SELECT * FROM corssen_fichas');
  if(sheets.length){data.corssen_fichas_v2={...(data.corssen_fichas_v2||{})};for(const row of sheets){const details=row.especificaciones_json?JSON.parse(row.especificaciones_json):{};data.corssen_fichas_v2[row.cod]={...data.corssen_fichas_v2[row.cod],...details,codigo:row.cod,nombre:row.equipo||details.nombre||row.cod,filtros:row.filtros_json?JSON.parse(row.filtros_json):(details.filtros||[])};}}
  for(const key of stateKeys)if(data[key]!==undefined)await db.prepare('INSERT OR IGNORE INTO app_state(key,value) VALUES(?,?)').bind(key,JSON.stringify(data[key])).run();
  await db.prepare("INSERT OR IGNORE INTO app_state_meta(id) VALUES('initialized')").run();
 }
}
async function hydrateAuditHistory(db,env,forceSync=false){
 await ensureLiveStateInitialized(db);
 await ensureAuditLog(db);
 if(!forceSync && await db.prepare("SELECT id FROM app_state_meta WHERE id='audit_hydrated_v3'").first())return;
 const {results:userRows}=await safeQueryAll(db,'SELECT id,usuario,nombre,rol,estado,creado_en,actualizado_en FROM usuarios');
 const resolveActor=buildUserResolver(userRows);
 const pending=[];
 const now=Date.now();
 const hasStateKeys=obj=>Boolean(obj&&typeof obj==='object'&&stateKeys.some(k=>obj[k]!==undefined));
 const isCronMeta=m=>String(m?.tipo||'').toUpperCase().includes('CRON')||String(m?.usuario||'').toLowerCase().includes('cron');

 // 1. Scan ALL corssen_backups metadata across all months (including Oct/Nov), prioritizing manual backups + daily checkpoints.
 const {results:allBackupMeta}=await safeQueryAll(db,"SELECT id,timestamp,fecha,hora,motivo,tipo,usuario,creado_en,length(COALESCE(data_json,'')) AS data_len FROM corssen_backups ORDER BY timestamp ASC");
 const normalizedMetas=(allBackupMeta||[]).map(m=>{
  const ts=parseAuditTimestamp(m.timestamp,m.hora,0)||parseAuditTimestamp(m.fecha,m.hora,0)||parseAuditTimestamp(m.creado_en,null,now);
  return {...m,ts};
 }).sort((a,b)=>a.ts-b.ts);
 const seenBackupIds=new Set();
 const selectedForDiff=[];
 const cronByDay=new Map();
 for(const m of normalizedMetas){
  seenBackupIds.add(m.id);
  if(Number(m.data_len||0)<=35){
   if(!isCronMeta(m)){
    pending.push(auditIgnoreStatement(db,`hist:corssen_backups:${m.id}`,resolveActor(m.usuario),'corssen_backups',m.id,'CREATE',['motivo','tipo','fecha','hora','usuario'],null,{motivo:m.motivo,tipo:m.tipo,fecha:m.fecha,hora:m.hora,usuario:m.usuario},m.ts));
   }
   continue;
  }
  if(!isCronMeta(m))selectedForDiff.push(m);
  else{
   const dayKey=new Date(m.ts).toISOString().slice(0,10);
   cronByDay.set(dayKey,m);
  }
 }
 const cronList=[...cronByDay.values()];
 const maxDiffSnapshots=24;
 const manualOnly=[...selectedForDiff];
 let picked=manualOnly;
 if(manualOnly.length>18){
  const step=manualOnly.length/18;
  picked=[];
  for(let i=0;i<18;i++)picked.push(manualOnly[Math.min(manualOnly.length-1,Math.floor(i*step))]);
  for(const m of manualOnly){
   if(!picked.includes(m)){
    pending.push(auditIgnoreStatement(db,`hist:corssen_backups:${m.id}`,resolveActor(m.usuario),'corssen_backups',m.id,'CREATE',['motivo','tipo','fecha','hora','usuario'],null,{motivo:m.motivo,tipo:m.tipo,fecha:m.fecha,hora:m.hora,usuario:m.usuario},m.ts));
   }
  }
 }
 const remainingSlots=Math.max(0,maxDiffSnapshots-picked.length);
 if(cronList.length<=remainingSlots){
  picked=[...picked,...cronList];
 }else if(remainingSlots>0){
  const step=cronList.length/remainingSlots;
  for(let i=0;i<remainingSlots;i++)picked.push(cronList[Math.min(cronList.length-1,Math.floor(i*step))]);
 }
 picked.sort((a,b)=>a.ts-b.ts);

 let prevBackupData=null,lastBackupTs=0;
 for(const meta of picked){
  const fullRow=await safeQueryFirst(db,'SELECT data_json FROM corssen_backups WHERE id=?',meta.id);
  let parsed=null;if(fullRow?.data_json){try{parsed=JSON.parse(fullRow.data_json);}catch(_){}}
  const currData=(parsed&&parsed.data&&typeof parsed.data==='object'&&!hasStateKeys(parsed))?parsed.data:parsed;
  if(!hasStateKeys(currData)){
   if(!isCronMeta(meta))pending.push(auditIgnoreStatement(db,`hist:corssen_backups:${meta.id}`,resolveActor(meta.usuario),'corssen_backups',meta.id,'CREATE',['motivo','tipo','fecha','hora','usuario'],null,{motivo:meta.motivo,tipo:meta.tipo,fecha:meta.fecha,hora:meta.hora,usuario:meta.usuario},meta.ts));
   continue;
  }
  lastBackupTs=Math.max(lastBackupTs,meta.ts);
  let emittedDiffs=0;
  if(prevBackupData){
   const actorInfo=resolveActor(meta.usuario);
   for(const key of stateKeys){
    if(currData[key]===undefined)continue;
    for(const change of auditDiff(key,prevBackupData[key]??null,currData[key])){
     emittedDiffs++;
     pending.push(auditIgnoreStatement(db,`bkp:${meta.id}:${key}:${change.id}`,actorInfo,key,change.id,change.action,change.fields,change.before,change.after,meta.ts));
    }
   }
  }
  if(!isCronMeta(meta)&&emittedDiffs===0){
   pending.push(auditIgnoreStatement(db,`hist:corssen_backups:${meta.id}`,resolveActor(meta.usuario),'corssen_backups',meta.id,'CREATE',['motivo','tipo','fecha','hora','usuario'],null,{motivo:meta.motivo,tipo:meta.tipo,fecha:meta.fecha,hora:meta.hora,usuario:meta.usuario},meta.ts));
  }
  prevBackupData=currData;
 }
 if(env?.CORSSEN_STORAGE){
  try{
   const kvHist=await env.CORSSEN_STORAGE.get('corssen_backups_historial','json');
   const metas=Array.isArray(kvHist)?[...kvHist].sort((a,b)=>(a.timestamp||0)-(b.timestamp||0)).slice(-40):[];
   for(const meta of metas){
    if(!meta?.id||seenBackupIds.has(meta.id))continue;
    const snap=await env.CORSSEN_STORAGE.get(`backup_${meta.id}`,'json');
    const currData=snap?.data||snap;
    const ts=parseAuditTimestamp(snap?.timestamp||meta.timestamp,snap?.hora||meta.hora,0)||parseAuditTimestamp(snap?.fecha||meta.fecha,snap?.hora||meta.hora,now);
    if(!hasStateKeys(currData))continue;
    lastBackupTs=Math.max(lastBackupTs,ts);
    let emitted=0;
    if(prevBackupData){
     const actorInfo=resolveActor(snap?.usuario||meta.usuario);
     for(const key of stateKeys){
      if(currData[key]===undefined)continue;
      for(const change of auditDiff(key,prevBackupData[key]??null,currData[key])){
       emitted++;
       pending.push(auditIgnoreStatement(db,`kv:${meta.id}:${key}:${change.id}`,actorInfo,key,change.id,change.action,change.fields,change.before,change.after,ts));
      }
     }
    }
    if(!isCronMeta(meta)&&emitted===0){
     pending.push(auditIgnoreStatement(db,`hist:kv_backups:${meta.id}`,resolveActor(snap?.usuario||meta.usuario),'corssen_backups',meta.id,'CREATE',['motivo','tipo','fecha','hora','usuario'],null,{motivo:meta.motivo,tipo:meta.tipo,fecha:meta.fecha,hora:meta.hora,usuario:meta.usuario},ts));
    }
    prevBackupData=currData;
   }
  }catch(_){}
 }

 // 2. Reflect every saved historical entry inside app_state and ALL corssen_db operational tables.
 const {results:stateRows}=await safeQueryAll(db,'SELECT key,value FROM app_state');
 const stateMap=new Map();
 for(const r of (stateRows||[])){try{stateMap.set(r.key,JSON.parse(r.value));}catch(_){}}
 const eventListKeys=['flota_mantenciones_v3','flota_cargas','corssen_kardex_v1','corssen_historial_aceite_v1','corssen_historial_recargas_comb_v1','flota_inventario_v3'];
 for(const key of eventListKeys){
  const list=stateMap.get(key);
  if(!Array.isArray(list))continue;
  list.forEach((item,index)=>{
   if(!item||typeof item!=='object')return;
   const rid=auditRecordId(item,index);
   const ts=parseAuditTimestamp(item.fechaHora||item.fechaRegistro||item.timestamp||item.created_at||item.creadoEn||item.fecha,item.hora,lastBackupTs||now);
   const rawActor=item.usuario||item.responsable||item.tecnico||item.operador||item.conductor||item.mecanico||'';
   pending.push(auditIgnoreStatement(db,`hist:${key}:${rid}`,resolveActor(rawActor),key,rid,'CREATE',Object.keys(item),null,item,ts));
  });
 }

 // Technical sheets: both app_state.corssen_fichas_v2 AND direct D1 corssen_fichas rows
 const {results:d1Sheets}=await safeQueryAll(db,'SELECT cod,equipo,marca,modelo,motor,chasis_vin,numero_serie,capacidad,anio,ubicacion,observaciones,filtros_json,especificaciones_json,actualizado_en FROM corssen_fichas');
 const sheetD1Map=new Map();
 for(const r of (d1Sheets||[])){
  const codU=String(r.cod||'').toUpperCase();
  let specs={};try{if(r.especificaciones_json)specs=JSON.parse(r.especificaciones_json);}catch(_){}
  sheetD1Map.set(codU,{...r,specs});
 }
 const fichas=stateMap.get('corssen_fichas_v2');
 const seenFichas=new Set();
 if(fichas&&typeof fichas==='object'&&!Array.isArray(fichas)){
  for(const [cod,ficha] of Object.entries(fichas)){
   if(!ficha||typeof ficha!=='object')continue;
   const codU=String(cod).toUpperCase();
   seenFichas.add(codU);
   if(Array.isArray(ficha.historial)){
    ficha.historial.forEach((entry,idx)=>{
     if(!entry||typeof entry!=='object')return;
     const ts=parseAuditTimestamp(entry.fechaHora||entry.fechaRegistro||entry.timestamp||entry.fecha,entry.hora,lastBackupTs||now);
     const actorInfo=resolveActor(entry.usuario||entry.responsable||entry.tecnico||ficha.responsable||'');
     pending.push(auditIgnoreStatement(db,`hist:corssen_fichas_v2:${cod}:h:${idx}`,actorInfo,'corssen_fichas_v2',cod,'UPDATE',['historial'],null,{equipo:ficha.nombre||cod,registroHistorial:entry},ts));
    });
   }
   const d1Meta=sheetD1Map.get(codU);
   const rawTs=ficha.actualizado_en||d1Meta?.actualizado_en;
   if(rawTs){
    const ts=parseAuditTimestamp(rawTs,null,lastBackupTs||now);
    const actorInfo=resolveActor(ficha.responsable||ficha.usuario||d1Meta?.specs?.responsable||'');
    pending.push(auditIgnoreStatement(db,`hist:corssen_fichas_v2:${cod}:d1`,actorInfo,'corssen_fichas_v2',cod,'UPDATE',Object.keys(ficha),null,ficha,ts));
   }
  }
 }
 for(const [codU,d1Meta] of sheetD1Map.entries()){
  if(seenFichas.has(codU))continue;
  const specs=d1Meta.specs||{};
  if(Array.isArray(specs.historial)){
   specs.historial.forEach((entry,idx)=>{
    if(!entry||typeof entry!=='object')return;
    const ts=parseAuditTimestamp(entry.fechaHora||entry.fechaRegistro||entry.timestamp||entry.fecha,entry.hora,lastBackupTs||now);
    pending.push(auditIgnoreStatement(db,`hist:corssen_fichas_v2:${d1Meta.cod}:h:${idx}`,resolveActor(entry.usuario||entry.responsable||entry.tecnico||specs.responsable||''),'corssen_fichas_v2',d1Meta.cod,'UPDATE',['historial'],null,{equipo:d1Meta.equipo||d1Meta.cod,registroHistorial:entry},ts));
   });
  }
  if(d1Meta.actualizado_en){
   const ts=parseAuditTimestamp(d1Meta.actualizado_en,null,lastBackupTs||now);
   pending.push(auditIgnoreStatement(db,`hist:corssen_fichas_v2:${d1Meta.cod}:d1`,resolveActor(specs.responsable||specs.usuario||''),'corssen_fichas_v2',d1Meta.cod,'UPDATE',['equipo','marca','modelo','actualizado_en'],null,d1Meta,ts));
  }
 }

 // Maintenance program: both app_state.corssen_programa_v2 AND direct D1 corssen_programa rows
 const {results:d1Prog}=await safeQueryAll(db,'SELECT cod,equipo,marca,cat,estado,prioridad,horometro,frecuencia,prox,responsable,observaciones,actualizado_en FROM corssen_programa');
 const progD1Map=new Map((d1Prog||[]).map(r=>[String(r.cod||'').toUpperCase(),r]));
 const progList=stateMap.get('corssen_programa_v2');
 const seenProg=new Set();
 if(Array.isArray(progList)){
  progList.forEach((item,idx)=>{
   if(!item||typeof item!=='object')return;
   const rid=auditRecordId(item,idx);
   const ridU=rid.toUpperCase();
   seenProg.add(ridU);
   const d1Meta=progD1Map.get(ridU);
   const rawTs=item.actualizado_en||item.fechaActualizacion||item.fechaRegistro||item.fecha||d1Meta?.actualizado_en;
   if(!rawTs)return;
   const ts=parseAuditTimestamp(rawTs,null,lastBackupTs||now);
   const actorInfo=resolveActor(item.usuario||item.responsable||d1Meta?.responsable||'');
   pending.push(auditIgnoreStatement(db,`hist:corssen_programa_v2:${rid}`,actorInfo,'corssen_programa_v2',rid,'UPDATE',Object.keys(item),null,item,ts));
  });
 }
 for(const [ridU,d1Meta] of progD1Map.entries()){
  if(seenProg.has(ridU)||!d1Meta.actualizado_en)continue;
  const ts=parseAuditTimestamp(d1Meta.actualizado_en,null,lastBackupTs||now);
  pending.push(auditIgnoreStatement(db,`hist:corssen_programa_v2:${d1Meta.cod}`,resolveActor(d1Meta.responsable||''),'corssen_programa_v2',d1Meta.cod,'UPDATE',Object.keys(d1Meta),null,d1Meta,ts));
 }

 for(const key of ['corssen_stock_v2','flota_vehiculos_v3','flota_maquinarias_v3']){
  const list=stateMap.get(key);
  if(!Array.isArray(list))continue;
  list.forEach((item,idx)=>{
   if(!item||typeof item!=='object')return;
   const rawTs=item.actualizado_en||item.fechaActualizacion||item.fechaRegistro||item.fecha;
   if(!rawTs)return;
   const rid=auditRecordId(item,idx);
   const ts=parseAuditTimestamp(rawTs,null,lastBackupTs||now);
   pending.push(auditIgnoreStatement(db,`hist:${key}:${rid}`,resolveActor(item.usuario||item.responsable||''),key,rid,'UPDATE',Object.keys(item),null,item,ts));
  });
 }
 const drums=stateMap.get('corssen_tambores_aceite_v2');
 if(drums&&typeof drums==='object'&&!Array.isArray(drums)){
  for(const [did,drum] of Object.entries(drums)){
   if(!drum||typeof drum!=='object')continue;
   const rawTs=drum.actualizado_en||drum.fechaUltimaRecarga||drum.fechaApertura;
   if(!rawTs)continue;
   const ts=parseAuditTimestamp(rawTs,null,lastBackupTs||now);
   pending.push(auditIgnoreStatement(db,`hist:corssen_tambores_aceite_v2:${did}`,resolveActor(drum.responsable||drum.usuario||''),'corssen_tambores_aceite_v2',did,'CREATE',Object.keys(drum),null,drum,ts));
  }
 }
 const tank=stateMap.get('corssen_tanque_combustible_v1');
 if(tank&&typeof tank==='object'&&(tank.fechaUltimaRecarga||tank.actualizado_en)){
  const ts=parseAuditTimestamp(tank.actualizado_en||tank.fechaUltimaRecarga,null,lastBackupTs||now);
  pending.push(auditIgnoreStatement(db,'hist:corssen_tanque_combustible_v1:principal',resolveActor(tank.responsable||''),'corssen_tanque_combustible_v1','registro_principal','UPDATE',Object.keys(tank),null,tank,ts));
 }

 // Direct D1 corssen_stock, corssen_combustible, corssen_tambor_aceite tables
 const {results:d1Stock}=await safeQueryAll(db,'SELECT id,detalle,categoria,marca,modelo,medida,stock,stock_min,proveedor,compatible,costo,actualizado_en FROM corssen_stock');
 for(const s of (d1Stock||[])){
  if(!s.actualizado_en)continue;
  const ts=parseAuditTimestamp(s.actualizado_en,null,lastBackupTs||now);
  pending.push(auditIgnoreStatement(db,`hist:d1_stock:${s.id}`,resolveActor(''),'corssen_stock_v2',String(s.id),'UPDATE',Object.keys(s),null,s,ts));
 }
 const {results:d1Fuel}=await safeQueryAll(db,'SELECT id,capacidad_litros,litros_actuales,historial_cargas_json,actualizado_en FROM corssen_combustible');
 for(const f of (d1Fuel||[])){
  let list=[];try{if(f.historial_cargas_json)list=JSON.parse(f.historial_cargas_json);}catch(_){}
  if(Array.isArray(list)){
   list.forEach((item,idx)=>{
    if(!item||typeof item!=='object')return;
    const rid=auditRecordId(item,idx);
    const ts=parseAuditTimestamp(item.fechaHora||item.fechaRegistro||item.timestamp||item.fecha,item.hora,parseAuditTimestamp(f.actualizado_en,null,lastBackupTs||now));
    pending.push(auditIgnoreStatement(db,`hist:d1_comb:${f.id}:${rid}`,resolveActor(item.usuario||item.responsable||item.conductor||item.operador||''),'flota_cargas',rid,'CREATE',Object.keys(item),null,item,ts));
   });
  }
  if(f.actualizado_en){
   pending.push(auditIgnoreStatement(db,`hist:d1_comb_tank:${f.id}`,resolveActor(''),'corssen_tanque_combustible_v1',`tanque_${f.id}`,'UPDATE',['capacidad_litros','litros_actuales','actualizado_en'],null,{capacidad_litros:f.capacidad_litros,litros_actuales:f.litros_actuales,actualizado_en:f.actualizado_en},parseAuditTimestamp(f.actualizado_en,null,lastBackupTs||now)));
  }
 }
 const {results:d1Oil}=await safeQueryAll(db,'SELECT id,capacidad_litros,litros_actuales,historial_consumos_json,actualizado_en FROM corssen_tambor_aceite');
 for(const o of (d1Oil||[])){
  let list=[];try{if(o.historial_consumos_json)list=JSON.parse(o.historial_consumos_json);}catch(_){}
  if(Array.isArray(list)){
   list.forEach((item,idx)=>{
    if(!item||typeof item!=='object')return;
    const rid=auditRecordId(item,idx);
    const ts=parseAuditTimestamp(item.fechaHora||item.fechaRegistro||item.timestamp||item.fecha,item.hora,parseAuditTimestamp(o.actualizado_en,null,lastBackupTs||now));
    pending.push(auditIgnoreStatement(db,`hist:d1_aceite:${o.id}:${rid}`,resolveActor(item.usuario||item.responsable||item.tecnico||''),'corssen_historial_aceite_v1',rid,'CREATE',Object.keys(item),null,item,ts));
   });
  }
  if(o.actualizado_en){
   pending.push(auditIgnoreStatement(db,`hist:d1_aceite_drum:${o.id}`,resolveActor(''),'corssen_tambor_aceite_v1',`tambor_${o.id}`,'UPDATE',['capacidad_litros','litros_actuales','actualizado_en'],null,{capacidad_litros:o.capacidad_litros,litros_actuales:o.litros_actuales,actualizado_en:o.actualizado_en},parseAuditTimestamp(o.actualizado_en,null,lastBackupTs||now)));
  }
 }

 // Monthly inventory snapshots & ledger movements (inventory_months - Oct, Nov, etc.)
 const {results:invMonths}=await safeQueryAll(db,'SELECT month,stock_json,ledger_json,first_observed_at,observed_at FROM inventory_months ORDER BY month ASC');
 let prevMonthStock=null;
 for(const m of (invMonths||[])){
  const monthFallbackTs=parseAuditTimestamp(m.observed_at||m.first_observed_at||m.month,null,now);
  let ledger=[];try{if(m.ledger_json)ledger=JSON.parse(m.ledger_json);}catch(_){}
  if(Array.isArray(ledger)){
   ledger.forEach((mov,idx)=>{
    if(!mov||typeof mov!=='object')return;
    const rid=auditRecordId(mov,idx);
    const ts=parseAuditTimestamp(mov.fechaHora||mov.fechaRegistro||mov.timestamp||mov.fecha,mov.hora,monthFallbackTs);
    pending.push(auditIgnoreStatement(db,`hist:inv_mov:${m.month}:${rid}`,resolveActor(mov.usuario||mov.responsable||''),'flota_inventario_v3',rid,'CREATE',Object.keys(mov),null,mov,ts));
   });
  }
  let stockArr=null;try{if(m.stock_json)stockArr=JSON.parse(m.stock_json);}catch(_){}
  if(Array.isArray(stockArr)){
   if(prevMonthStock){
    for(const change of auditDiff('corssen_stock_v2',prevMonthStock,stockArr)){
     pending.push(auditIgnoreStatement(db,`hist:inv_stock:${m.month}:${change.id}`,resolveActor(''),'corssen_stock_v2',change.id,change.action,change.fields,change.before,change.after,monthFallbackTs));
    }
   }
   prevMonthStock=stockArr;
  }
  pending.push(auditIgnoreStatement(db,`hist:inv_month:${m.month}`,{actor:'sistema',actor_name:'Cierre / Snapshot Mensual',role:'sistema'},'flota_inventario_v3',`MES-${m.month}`,'UPDATE',['month','first_observed_at','observed_at'],null,{month:m.month,movimientos:Array.isArray(ledger)?ledger.length:0,items_stock:Array.isArray(stockArr)?stockArr.length:0,observed_at:m.observed_at},monthFallbackTs));
 }

 // Support chat messages in D1 (soporte_chat)
 const {results:chatRows}=await safeQueryAll(db,'SELECT id,usuario,destinatario,data,leido FROM soporte_chat ORDER BY rowid ASC');
 for(const r of (chatRows||[])){
  if(!r?.id||r.id==='MSG-INIT-001')continue;
  let m={};try{if(r.data)m=JSON.parse(r.data);}catch(_){}
  if(m.esBot||m.autoRespuesta||m.origen==='sistema')continue;
  const ts=parseAuditTimestamp(m.timestamp||m.fecha,m.hora,now);
  const actorInfo=resolveActor(m.nombre||m.usuario||r.usuario,m.rol);
  pending.push(auditIgnoreStatement(db,`hist:soporte:${r.id}`,actorInfo,'soporte_chat',r.id,'CREATE',['usuario','destinatario','texto','hora'],null,{usuario:m.usuario||r.usuario,destinatario:m.destinatario||r.destinatario,texto:m.texto,hora:m.hora,leido:Boolean(r.leido)},ts));
 }

 // User accounts metadata (usuarios)
 for(const u of (userRows||[])){
  const rawTs=u.actualizado_en||u.creado_en;
  if(!rawTs)continue;
  const ts=parseAuditTimestamp(rawTs,null,now);
  pending.push(auditIgnoreStatement(db,`hist:usr:${u.usuario}`,resolveActor(u.usuario,u.rol),'usuarios',u.usuario,'UPDATE',['usuario','nombre','rol','estado','actualizado_en'],null,{usuario:u.usuario,nombre:u.nombre,rol:u.rol,estado:u.estado||'activo',actualizado_en:rawTs},ts));
 }

 // 3. Also reflect unsnapshotted differences between latest backup and live app_state if not already audited live.
 if(prevBackupData){
  const {results:liveRows}=await safeQueryAll(db,"SELECT DISTINCT module_key, record_id FROM corssen_audit_log WHERE created_at>=? AND id NOT LIKE 'hist:%' AND id NOT LIKE 'bkp:%' AND id NOT LIKE 'kv:%' AND id NOT LIKE 'sync:%'",lastBackupTs||0);
  const liveAudited=new Set((liveRows||[]).map(r=>`${r.module_key}::${r.record_id}`));
  for(const [key,liveVal] of stateMap.entries()){
   for(const change of auditDiff(key,prevBackupData[key]??null,liveVal)){
    if(liveAudited.has(`${key}::${change.id}`))continue;
    pending.push(auditIgnoreStatement(db,`sync:${key}:${change.id}`,{actor:'sistema',actor_name:'Estado actual del módulo',role:'sistema'},key,change.id,change.action,change.fields,change.before,change.after,now));
   }
  }
 }
 for(let i=0;i<pending.length;i+=100)await db.batch(pending.slice(i,i+100));
 await db.prepare("INSERT OR IGNORE INTO app_state_meta(id) VALUES('audit_hydrated_v3')").run();
}
async function handleAuditGet(request,db,env){
 const params=new URL(request.url).searchParams;
 await hydrateAuditHistory(db,env,params.get('sync_history')==='1');
 const where=[],values=[];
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
  db.prepare("SELECT COUNT(*) AS total_all, SUM(CASE WHEN lower(COALESCE(role,''))='admin' THEN 1 ELSE 0 END) AS admin_count, SUM(CASE WHEN lower(COALESCE(role,''))='operador' THEN 1 ELSE 0 END) AS operador_count, SUM(CASE WHEN lower(COALESCE(role,''))='sistema' THEN 1 ELSE 0 END) AS sistema_count, MAX(created_at) AS last_event_at FROM corssen_audit_log").first(),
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
   sistema_count:Number(summaryRow?.sistema_count||0),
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
   return await handleAuditGet(request,db,env);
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
 await ensureLiveStateInitialized(db);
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
