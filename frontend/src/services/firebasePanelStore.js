import { collection, doc, setDoc, addDoc, getDoc, getDocs, updateDoc, deleteDoc, query, where, orderBy, serverTimestamp, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";

const panelsRef = collection(db, "powerhouse_panels");
const routesRef = collection(db, "powerhouse_panel_routes");
const historyRef = collection(db, "powerhouse_panel_history");
const clean = (value) => { if (value === undefined) return null; if (value && typeof value.toDate === "function") return value.toDate().toISOString(); if (Array.isArray(value)) return value.map(clean); if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key,item]) => [key,clean(item)])); return value; };
const fromDoc = (snapshot) => ({ id: snapshot.id, ...clean(snapshot.data() || {}) });
const numericId = () => String(Date.now()) + String(Math.floor(Math.random() * 1000));

export async function listPanels({ includeDeleted = false } = {}) { const constraints = includeDeleted ? [] : [where("is_deleted", "!=", true)]; let snapshot; try { snapshot = await getDocs(query(panelsRef, ...constraints, orderBy("created_at", "desc"))); } catch { snapshot = await getDocs(panelsRef); } return snapshot.docs.map(fromDoc).filter(p => includeDeleted ? p.is_deleted === true : p.is_deleted !== true).sort((a,b) => String(b.created_at||"").localeCompare(String(a.created_at||""))); }
export async function getPanel(id) { const snapshot = await getDoc(doc(db, "powerhouse_panels", String(id))); return snapshot.exists() ? fromDoc(snapshot) : null; }

export async function createPanel(payload) {
  const code=String(payload?.panel_code||"").trim().toLowerCase();
  if(code){const existing=await listPanels();if(existing.some(x=>String(x.panel_code||"").trim().toLowerCase()===code))throw new Error("This panel code already exists. Use a different code.");}
  const id = numericId(); const now = serverTimestamp();
  const panel = { ...payload, id, is_deleted:false, deleted:0, is_archived:false, archived:0, created_at:now, updated_at:now, effective_status:payload.status || "unknown" };
  delete panel.deleted_at; delete panel.deleted_by; delete panel.deletion_reason;
  // Stable application id is now the Firestore document id, so direct retrieval works.
  await setDoc(doc(db, "powerhouse_panels", id), panel);
  if (Array.isArray(payload.cable_route_points) && payload.cable_route_points.length) await addDoc(routesRef, { panel_id:id, route_name:payload.route_name || `${payload.panel_name || "Panel"} Cable Route`, cable_tray_name:payload.cable_tray_name || "", route_points:payload.cable_route_points, points:payload.cable_route_points, created_at:now, updated_at:now });
  return getPanel(id);
}
async function findPanelDoc(id) { const direct = await getDoc(doc(db,"powerhouse_panels",String(id))); if (direct.exists()) return direct; const snapshot = await getDocs(query(panelsRef,where("id","==",String(id)))); return snapshot.docs[0] || null; }
export async function updatePanel(id,payload) { const target=await findPanelDoc(id); if(!target) throw new Error("Panel not found"); const {id:_pid,created_at:_pcreated,...cleanPayload}=payload||{};await updateDoc(target.ref,{...Object.fromEntries(Object.entries(cleanPayload).filter(([,v])=>v!==undefined)),updated_at:serverTimestamp()}); return fromDoc(await getDoc(target.ref)); }
export async function updatePanelStatus(id,status,reason="") { const target=await findPanelDoc(id); if(!target) throw new Error("Panel not found"); const previous=fromDoc(target); const nextReason=reason||`Panel changed to ${status}`; await updateDoc(target.ref,{status,effective_status:status,status_reason:nextReason,updated_at:serverTimestamp()}); await addDoc(historyRef,{panel_id:String(id),action:"status_updated",previous_status:previous.status||"unknown",new_status:status,reason:nextReason,created_at:serverTimestamp()}); return fromDoc(await getDoc(target.ref)); }
export async function archivePanel(id) { const target=await findPanelDoc(id); if(!target) throw new Error("Panel not found"); const panel=fromDoc(target); const now=new Date().toISOString(); await updateDoc(target.ref,{is_deleted:true,deleted:1,is_archived:true,archived:1,deleted_at:now,archived_at:now,updated_at:serverTimestamp()}); await addDoc(historyRef,{panel_id:String(id),action:"archived",panel_snapshot:panel,created_at:serverTimestamp()}); return {...panel,is_deleted:true,deleted_at:now}; }
export async function restorePanel(id) { const target=await findPanelDoc(id); if(!target) throw new Error("Panel not found"); await updateDoc(target.ref,{is_deleted:false,deleted:0,is_archived:false,archived:0,deleted_at:null,archived_at:null,updated_at:serverTimestamp()}); await addDoc(historyRef,{panel_id:String(id),action:"restored",created_at:serverTimestamp()}); return fromDoc(await getDoc(target.ref)); }
export async function permanentlyDeletePanel(id) { const target=await findPanelDoc(id); if(!target) throw new Error("Panel not found"); const routes=await getDocs(query(routesRef,where("panel_id","==",String(id)))); await Promise.all(routes.docs.map(item=>deleteDoc(item.ref))); await deleteDoc(target.ref); return {success:true}; }
export async function listRoutes() { const snapshot=await getDocs(routesRef); return snapshot.docs.map(fromDoc).sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||""))); }
const cleanRoutePoints=(points)=>(Array.isArray(points)?points:[]).map(p=>({x:Math.max(0,Math.min(100,Number(p?.x)||0)),y:Math.max(0,Math.min(100,Number(p?.y)||0))})).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
async function normalizeRoute(payload={}) {
  const route_points=cleanRoutePoints(payload.route_points||payload.points);
  const source_panel_id=payload.source_panel_id==null?"":String(payload.source_panel_id);
  const destination_panel_id=payload.destination_panel_id==null?"":String(payload.destination_panel_id);
  if(!source_panel_id||!destination_panel_id) throw new Error("Route needs a source panel and a destination panel.");
  if(source_panel_id===destination_panel_id) throw new Error("Source and destination panels must be different.");
  if(route_points.length<2) throw new Error("Route needs at least two points on the map.");
  const [source,destination]=await Promise.all([getPanel(source_panel_id),getPanel(destination_panel_id)]);
  if(!source) throw new Error("Source panel not found.");
  if(!destination) throw new Error("Destination panel not found.");
  // Keep both ends snapped to the panels so the saved route always joins them.
  route_points[0]={x:Number(source.x_position??route_points[0].x),y:Number(source.y_position??route_points[0].y)};
  route_points[route_points.length-1]={x:Number(destination.x_position??route_points[route_points.length-1].x),y:Number(destination.y_position??route_points[route_points.length-1].y)};
  const {id:_ignored,created_at:_created,updated_at:_updated,...restRaw}=payload;
  const rest=Object.fromEntries(Object.entries(restRaw).filter(([,v])=>v!==undefined));
  return {...rest,source_panel_id,destination_panel_id,source_panel_code:payload.source_panel_code||source.panel_code||"",destination_panel_code:payload.destination_panel_code||destination.panel_code||"",panel_id:destination_panel_id,route_points,points:route_points};
}
export async function createRoute(payload) { const route=await normalizeRoute(payload); const now=serverTimestamp(); const ref=await addDoc(routesRef,{...route,created_at:now,updated_at:now}); return fromDoc(await getDoc(ref)); }
async function findRouteDoc(id) { const direct=await getDoc(doc(db,"powerhouse_panel_routes",String(id))); if(direct.exists()) return direct; const snapshot=await getDocs(query(routesRef,where("id","==",String(id)))); return snapshot.docs[0]||null; }
export async function updateRoute(id,payload) { const target=await findRouteDoc(id); if(!target) throw new Error("Route not found."); const route=await normalizeRoute({...fromDoc(target),...payload}); await updateDoc(target.ref,{...route,updated_at:serverTimestamp()}); return fromDoc(await getDoc(target.ref)); }
export async function deleteRoute(id) { const target=await findRouteDoc(id); if(!target) throw new Error("Route not found."); await deleteDoc(target.ref); return {success:true}; }
export async function getPanelStats(id) { const panel=await getPanel(id); if(!panel) throw new Error("Panel not found"); const snapshot=await getDocs(query(historyRef,where("panel_id","==",String(id)))); const history=snapshot.docs.map(fromDoc); return {panel_id:String(id),status:panel.status||"unknown",effective_status:panel.effective_status||panel.status||"unknown",history_count:history.length,status_updates:history.filter(x=>x.action==="status_updated").length,last_activity:history.sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))[0]?.created_at||panel.updated_at||panel.created_at||null}; }
export function subscribeToPanels(callback) { return onSnapshot(panelsRef,snapshot=>callback(snapshot.docs.map(fromDoc).filter(p=>p.is_deleted!==true)),error=>console.error("Firestore panel subscription error:",error)); }

export async function panelRequest(method,url,data) {
  const normalized=String(url||"").replace(/^\/api/,"").replace(/^\//,""); const parts=normalized.split("/").filter(Boolean); if(parts[0]!=="panels") return null;
  if(method==="GET"&&parts.length===1) return {panels:await listPanels()};
  if(method==="GET"&&parts[1]==="network"&&parts[2]==="status") return {panels:(await listPanels()).map(p=>({...p,effective_status:p.effective_status||p.status||"unknown"}))};
  if(method==="GET"&&parts[1]==="routes"&&parts[2]==="all") return {routes:await listRoutes()};
  if(method==="POST"&&parts[1]==="routes"&&parts.length===2) return {success:true,route:await createRoute(data||{})};
  if(method==="PUT"&&parts[1]==="routes"&&parts[2]) return {success:true,route:await updateRoute(parts[2],data||{})};
  if(method==="DELETE"&&parts[1]==="routes"&&parts[2]) return deleteRoute(parts[2]);
  if(method==="POST"&&parts.length===1) return {success:true,panel:await createPanel(data||{})};
  if(method==="GET"&&parts[1]==="history"&&parts[2]==="deleted"&&parts.length===3) return {panels:await listPanels({includeDeleted:true})};
  if(method==="GET"&&parts[1]==="history"&&parts[2]==="deleted"&&parts[3]) {const panel=await getPanel(parts[3]);return {panel,success:Boolean(panel)};}
  if(method==="PUT"&&parts[1]==="history"&&parts[2]==="deleted"&&parts[3]&&parts[4]==="restore") return {success:true,panel:await restorePanel(parts[3]),message:"Panel restored successfully."};
  if(method==="DELETE"&&parts[1]==="history"&&parts[2]==="deleted"&&parts[3]&&parts[4]==="permanent") return permanentlyDeletePanel(parts[3]);
  if(method==="GET"&&parts[1]&&parts[2]==="stats") return getPanelStats(parts[1]);
  if(method==="GET"&&parts[1]) { const panel=await getPanel(parts[1]); const all=panel?await listRoutes():[]; const incomingRoutes=all.filter(r=>String(r.destination_panel_id)===String(parts[1])||String(r.panel_id)===String(parts[1])); const outgoingRoutes=all.filter(r=>String(r.source_panel_id)===String(parts[1])); const histSnap=panel?await getDocs(query(historyRef,where("panel_id","==",String(parts[1])))):null; const history=histSnap?histSnap.docs.map(fromDoc).sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||""))):[]; return {panel,incomingRoutes,outgoingRoutes,routes:incomingRoutes,history}; }
  if(method==="PUT"&&parts[1]&&parts[2]==="status") return {success:true,panel:await updatePanelStatus(parts[1],data?.status,data?.reason)};
  if(method==="PUT"&&parts[1]) return {success:true,panel:await updatePanel(parts[1],data||{})};
  if(method==="DELETE"&&parts[1]) return {success:true,panel:await archivePanel(parts[1])};
  throw new Error(`Unsupported Firebase panel endpoint: ${method} ${url}`);
}
