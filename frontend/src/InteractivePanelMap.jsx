import React, { useEffect, useMemo, useRef, useState } from "react";
import factoryMap from "./assets/factory-map.svg";
import API from "./firebaseApi";
import { useNavigate } from "react-router-dom";
import { getUser } from "./utils/auth";
import {
  AlertTriangle, Cable, Expand, Map, Minus, Move, Plus,
  RefreshCw, Search, X, Zap, Undo2, Save, MousePointerClick, Navigation,
} from "lucide-react";
import { mapPoint, readLock, readViewport, writeViewport } from "./pages/panelMapUtils";

const STATUS = {
  live: { dot: "bg-green-500 text-white", icon: Zap },
  off: { dot: "bg-red-500 text-white", icon: AlertTriangle },
  maintenance: { dot: "bg-yellow-400 text-black", icon: AlertTriangle },
  affected: { dot: "bg-orange-500 text-white", icon: AlertTriangle },
};
const panelPos = (p) => ({ x: Number(p?.x_position ?? 50), y: Number(p?.y_position ?? 50) });

export default function InteractivePanelMap() {
  const [panels, setPanels] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState(false);
  const [locks, setLocks] = useState({});
  const [fullscreen, setFullscreen] = useState(false);
  const [viewport, setViewport] = useState(readViewport);
  // mode: "view" | "add" (click map to place a new panel) | "route" (click map to add cable waypoints)
  const [mode, setMode] = useState("view");
  const [draftPoint, setDraftPoint] = useState(null);
  const [form, setForm] = useState({ panel_code: "", panel_name: "", panel_type: "", status: "live" });
  const [routeForm, setRouteForm] = useState({ source: "", destination: "", route_name: "" });
  const [waypoints, setWaypoints] = useState([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const mapRef = useRef(null);
  const panRef = useRef(null);
  const navigate = useNavigate();

  const user = getUser();
  const role = String(user?.role || "").trim().toLowerCase();
  const email = String(user?.email || "").trim().toLowerCase();
  const isAdmin = ["admin", "superadmin"].includes(role) || email === "admin@powerhouse.com";

  const load = async () => {
    setLoading(true);
    try {
      const [a, b] = await Promise.all([API.get("/panels"), API.get("/panels/routes/all")]);
      setPanels(a.data?.panels || []);
      setRoutes(b.data?.routes || []);
    } catch (e) {
      console.error(e);
      setError("Panels load nahi hue. Refresh dabao.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
    const u = API.subscribeToPanels?.((items) => setPanels(items));
    return () => u?.();
  }, []);
  useEffect(() => {
    const x = {};
    panels.forEach((p) => { x[p.id] = readLock(p.id); });
    setLocks(x);
  }, [panels]);
  useEffect(() => writeViewport(viewport), [viewport]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return panels.filter((p) => !q || [p.panel_code, p.panel_name, p.panel_type, p.area, p.location]
      .filter(Boolean).join(" ").toLowerCase().includes(q));
  }, [panels, search]);

  const zoom = (d) => setViewport((v) => ({ ...v, scale: Math.max(0.6, Math.min(3, +(v.scale + d).toFixed(2))) }));

  const panStart = (e) => {
    if (moving || mode !== "view") return;
    panRef.current = { sx: e.clientX, sy: e.clientY, ox: viewport.x, oy: viewport.y };
    const move = (x) => setViewport((v) => ({ ...v, x: panRef.current.ox + x.clientX - panRef.current.sx, y: panRef.current.oy + x.clientY - panRef.current.sy }));
    const up = () => {
      panRef.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const mapClick = (e) => {
    if (!isAdmin || mode === "view" || moving) return;
    const q = mapPoint(e, e.currentTarget);
    if (mode === "add") {
      setDraftPoint(q);
      setMessage("Jagah select ho gayi. Ab code + name likh kr Save Panel dabao.");
      setError("");
    } else if (mode === "route") {
      if (waypoints.length < 2) { setError("Pehly source aur destination panel select kro, phir Start Route dabao."); return; }
      // Insert before the destination point so the cable never overshoots it.
      setWaypoints((w) => [...w.slice(0, -1), q, w[w.length - 1]]);
    }
  };

  const dragPanel = (e, p) => {
    if (!moving || locks[p.id]) return;
    e.stopPropagation();
    const map = e.currentTarget.closest("[data-map]");
    const move = (x) => {
      const q = mapPoint(x, map);
      setPanels((a) => a.map((v) => (String(v.id) === String(p.id) ? { ...v, x_position: q.x, y_position: q.y } : v)));
    };
    const up = async (x) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const q = mapPoint(x, map);
      try { await API.put(`/panels/${p.id}`, { x_position: q.x, y_position: q.y }); } catch { load(); }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const startAdd = () => { setMode("add"); setMoving(false); setDraftPoint(null); setMessage("Map pr click kr ke panel ki jagah chuno."); setError(""); };
  const startRouteMode = () => { setMode("route"); setMoving(false); setWaypoints([]); setMessage("Source aur destination panel select kro, phir Start Route dabao."); setError(""); };
  const cancelMode = () => { setMode("view"); setDraftPoint(null); setWaypoints([]); setMessage(""); setError(""); };

  const savePanel = async () => {
    const code = form.panel_code.trim();
    const name = form.panel_name.trim();
    if (!draftPoint) { setError("Pehly map pr click kr ke panel ki jagah chuno."); return; }
    if (!code || !name) { setError("Panel code aur name dono likho."); return; }
    if (panels.some((p) => String(p.panel_code || "").trim().toLowerCase() === code.toLowerCase())) {
      setError("Ye panel code pehly se mojood ha. Doosra code likho."); return;
    }
    setSaving(true); setError("");
    try {
      const res = await API.post("/panels", {
        panel_code: code, panel_name: name, panel_type: form.panel_type.trim(),
        status: form.status, x_position: draftPoint.x, y_position: draftPoint.y,
      });
      const saved = res.data?.panel;
      await load();
      setForm({ panel_code: "", panel_name: "", panel_type: "", status: "live" });
      setDraftPoint(null);
      setMessage(`Panel ${code} save ho gaya. Ab is ki cable route set kr sakte ho.`);
      // Jump straight into route building for the new panel.
      setMode("route");
      setWaypoints([]);
      if (saved?.id) setRouteForm((f) => ({ ...f, destination: String(saved.id), route_name: `${name} Cable Route` }));
    } catch (e) {
      setError(e?.message || "Panel save nahi hua. Dobara try kro.");
    } finally { setSaving(false); }
  };

  const beginRoute = () => {
    const source = panels.find((p) => String(p.id) === String(routeForm.source));
    const destination = panels.find((p) => String(p.id) === String(routeForm.destination));
    if (!source || !destination) { setError("Source aur destination dono panel select kro."); return; }
    if (String(source.id) === String(destination.id)) { setError("Source aur destination alag panel honay chahiye."); return; }
    setWaypoints([panelPos(source), panelPos(destination)]);
    setError("");
    setMessage("Route start ho gaya. Map pr click kr ke cable ke points lagao, phir Save Route dabao.");
  };

  const saveRoute = async () => {
    if (waypoints.length < 2) { setError("Pehly Start Route dabao, phir points lagao."); return; }
    setSaving(true); setError("");
    try {
      await API.post("/panels/routes", {
        source_panel_id: routeForm.source,
        destination_panel_id: routeForm.destination,
        route_name: routeForm.route_name.trim() || "Cable Route",
        route_points: waypoints,
      });
      await load();
      setWaypoints([]);
      setMode("view");
      setMessage("Cable route save ho gaya. Reload pr bhi yahi dikhe ga.");
    } catch (e) {
      setError(e?.message || "Route save nahi hua. Dobara try kro.");
    } finally { setSaving(false); }
  };

  const btn = "px-3.5 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 shrink-0";
  const input = "w-full bg-white/5 border border-white/15 rounded-xl px-3 py-2.5 text-xs text-white outline-none placeholder:text-slate-500";
  const select = "w-full bg-[#0b1220] border border-white/15 rounded-xl px-3 py-2.5 text-xs text-white outline-none";

  return (
    <div className="space-y-4">
      {/* Header + toolbar (always visible, never admin-hidden without a message) */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-yellow-500 text-black flex items-center justify-center"><Map size={24} /></div>
          <div>
            <h2 className="text-xl md:text-2xl font-black text-white">Interactive Panel Map</h2>
            <p className="text-yellow-400 text-xs font-black">Future Fashion (Pvt) Ltd — Power House</p>
            <p className="text-slate-400 text-xs">22-Km Ferozepur Road, 1-Km Small Rohi Nala Rd, Lahore • futurefashiontex.com</p>
            <p className="text-slate-500 text-xs">Panel add kro, cable route set kro, zoom/pan kr ke network dekho.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[160px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search panel" className={`${input} pl-9`} />
          </div>
          {isAdmin ? (
            <>
              <button onClick={startAdd} className={`${btn} ${mode === "add" ? "bg-white text-black" : "bg-green-500 text-black"}`}><Plus size={15} />Add Panel</button>
              <button onClick={startRouteMode} className={`${btn} ${mode === "route" ? "bg-white text-black" : "bg-yellow-500 text-black"}`}><Cable size={15} />Cable Route</button>
            </>
          ) : (
            <span className="px-3.5 py-2.5 rounded-xl bg-red-500/15 border border-red-400/40 text-red-300 text-xs font-bold">
              Panel add / cable route sirf admin kr sakta ha. Admin account se login kro.
            </span>
          )}
          <a href="https://maps.google.com/?q=31.400822,74.367490" target="_blank" rel="noreferrer" title="Google Maps pr asal location" className={`${btn} bg-sky-500 text-white`}><Navigation size={15} />Google Maps</a>
          <button onClick={load} title="Refresh" className="p-2.5 bg-white/10 border border-white/15 rounded-xl text-white"><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></button>
          <button onClick={() => { setMoving((v) => !v); setMode("view"); }} title="Move panels" className={`p-2.5 rounded-xl border ${moving ? "bg-yellow-500 text-black border-yellow-500" : "bg-white/10 text-white border-white/15"}`}><Move size={16} /></button>
          <button onClick={() => setFullscreen((v) => !v)} title="Fullscreen" className="p-2.5 bg-white/10 border border-white/15 rounded-xl text-white"><Expand size={16} /></button>
          <button onClick={() => zoom(0.15)} title="Zoom in" className="p-2.5 bg-white/10 border border-white/15 rounded-xl text-white"><Plus size={16} /></button>
          <button onClick={() => zoom(-0.15)} title="Zoom out" className="p-2.5 bg-white/10 border border-white/15 rounded-xl text-white"><Minus size={16} /></button>
          <button onClick={() => setViewport({ scale: 1, x: 0, y: 0 })} title="Reset view" className="px-3 py-2.5 bg-white/10 border border-white/15 rounded-xl text-white text-[11px] font-black">{Math.round(viewport.scale * 100)}%</button>
        </div>
      </div>

      {(message || error) && (
        <div className={`px-4 py-3 rounded-2xl text-xs font-bold border ${error ? "bg-red-500/15 border-red-400/40 text-red-200" : "bg-green-500/15 border-green-400/40 text-green-200"}`}>
          {error || message}
        </div>
      )}

      {/* Add panel form */}
      {isAdmin && mode === "add" && (
        <div className="bg-[#07101f] border border-green-400/30 rounded-3xl p-4 space-y-3">
          <p className="text-white text-sm font-black flex items-center gap-2"><MousePointerClick size={16} className="text-green-400" />
            Add Panel on Map {draftPoint ? <span className="text-green-400 text-xs">— jagah select ho gayi ✓</span> : <span className="text-slate-400 text-xs">— map pr click kr ke jagah chuno</span>}
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
            <input value={form.panel_code} onChange={(e) => setForm({ ...form, panel_code: e.target.value })} placeholder="Panel code (A-002)" className={input} />
            <input value={form.panel_name} onChange={(e) => setForm({ ...form, panel_name: e.target.value })} placeholder="Panel name" className={input} />
            <input value={form.panel_type} onChange={(e) => setForm({ ...form, panel_type: e.target.value })} placeholder="Type (LT / DB / MCC)" className={input} />
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={select}>
              <option value="live">Live</option><option value="off">Off</option>
              <option value="maintenance">Maintenance</option><option value="affected">Affected</option>
            </select>
            <div className="flex gap-2">
              <button onClick={savePanel} disabled={saving} className={`${btn} bg-green-500 text-black flex-1 justify-center disabled:opacity-50`}><Save size={15} />{saving ? "Saving…" : "Save Panel"}</button>
              <button onClick={cancelMode} className={`${btn} bg-white/10 text-white border border-white/15`}><X size={15} />Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Cable route form */}
      {isAdmin && mode === "route" && (
        <div className="bg-[#07101f] border border-yellow-400/30 rounded-3xl p-4 space-y-3">
          <p className="text-white text-sm font-black flex items-center gap-2"><Cable size={16} className="text-yellow-400" />
            Cable Route {waypoints.length >= 2
              ? <span className="text-yellow-300 text-xs">— map pr click kr ke points lagao ({waypoints.length} points)</span>
              : <span className="text-slate-400 text-xs">— source + destination select kr ke Start Route dabao</span>}
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <select value={routeForm.source} onChange={(e) => setRouteForm({ ...routeForm, source: e.target.value })} className={select}>
              <option value="">Source panel…</option>
              {panels.map((p) => <option key={p.id} value={p.id}>{p.panel_code} — {p.panel_name}</option>)}
            </select>
            <select value={routeForm.destination} onChange={(e) => setRouteForm({ ...routeForm, destination: e.target.value })} className={select}>
              <option value="">Destination panel…</option>
              {panels.map((p) => <option key={p.id} value={p.id}>{p.panel_code} — {p.panel_name}</option>)}
            </select>
            <input value={routeForm.route_name} onChange={(e) => setRouteForm({ ...routeForm, route_name: e.target.value })} placeholder="Route name" className={input} />
            <div className="flex gap-2 flex-wrap">
              <button onClick={beginRoute} className={`${btn} bg-white text-black`}>Start / Reset Route</button>
              <button onClick={() => setWaypoints((w) => (w.length > 2 ? [...w.slice(0, -2), w[w.length - 1]] : w))} disabled={waypoints.length <= 2} className={`${btn} bg-white/10 text-white border border-white/15 disabled:opacity-40`}><Undo2 size={14} />Undo Point</button>
              <button onClick={saveRoute} disabled={saving || waypoints.length < 2} className={`${btn} bg-yellow-500 text-black disabled:opacity-50`}><Save size={15} />{saving ? "Saving…" : "Save Route"}</button>
              <button onClick={cancelMode} className={`${btn} bg-white/10 text-white border border-white/15`}><X size={15} />Cancel</button>
            </div>
          </div>
          {panels.length < 2 && <p className="text-yellow-300 text-xs font-bold">Route ke liye kam az kam 2 panel chahiye. Pehly Add Panel se doosra panel banao.</p>}
        </div>
      )}

      {/* Map */}
      <div className={`${fullscreen ? "fixed inset-3 z-[80]" : "relative"} bg-[#dfe7ee] border border-white/10 rounded-3xl overflow-hidden shadow-2xl`}>
        <div data-map ref={mapRef} onPointerDown={panStart} onClick={mapClick}
          className={`${fullscreen ? "h-[calc(100vh-24px)]" : "h-[520px] md:h-[650px]"} relative select-none touch-none overflow-hidden ${mode !== "view" ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}`}
          style={{ backgroundColor: "#eef1e4", backgroundImage: "linear-gradient(rgba(100,116,139,.10) 1px, transparent 1px), linear-gradient(90deg, rgba(100,116,139,.10) 1px, transparent 1px)", backgroundSize: "44px 44px" }}>
          <div data-map-inner className="absolute inset-0" style={{ transform: `translate(${viewport.x}px,${viewport.y}px) scale(${viewport.scale})`, transformOrigin: "center" }}>
            {/* Real-map surroundings: roads along the factory edges (behind the floor plan) */}
            <div className="absolute left-0 right-0 bottom-0 h-[6.5%] pointer-events-none" style={{ background: "#f6c453", boxShadow: "0 -2px 0 #fff, 0 -4px 0 #d9a441" }}>
              <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-white/90" />
            </div>
            <div className="absolute left-0 top-0 bottom-0 w-[4%] pointer-events-none" style={{ background: "#e8e8e8", boxShadow: "2px 0 0 #fff, 4px 0 0 #cbd5e1" }}>
              <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 border-l-2 border-dashed border-slate-400/70" />
            </div>
            <img src={factoryMap} alt="Factory map" className="absolute inset-0 w-full h-full object-contain pointer-events-none" style={{ mixBlendMode: "multiply", filter: "contrast(1.18) saturate(.85)" }} />
            {/* Factory boundary: bold double line with corner ticks and a gate gap at the bottom */}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
              <rect x="5.2" y="3.2" width="92.6" height="89.6" fill="none" stroke="#334155" strokeWidth="2.6" vectorEffect="non-scaling-stroke" />
              <rect x="6.1" y="4.4" width="90.8" height="87.2" fill="none" stroke="#64748b" strokeWidth="1" strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />
              <line x1="46" y1="92.8" x2="54" y2="92.8" stroke="#eef1e4" strokeWidth="5" vectorEffect="non-scaling-stroke" />
              <line x1="46" y1="91.6" x2="46" y2="94" stroke="#334155" strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
              <line x1="54" y1="91.6" x2="54" y2="94" stroke="#334155" strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
            </svg>
            {/* Compass (north) — graphic only, no text over the map */}
            <svg viewBox="0 0 40 40" className="absolute top-3 right-3 w-10 h-10 pointer-events-none z-10" style={{ filter: "drop-shadow(0 2px 6px rgba(15,23,42,.35))" }}>
              <circle cx="20" cy="20" r="18" fill="rgba(255,255,255,.92)" stroke="#94a3b8" strokeWidth="1.5" />
              <polygon points="20,5 24,20 20,17 16,20" fill="#dc2626" />
              <polygon points="20,35 24,20 20,23 16,20" fill="#64748b" />
            </svg>
            {/* Scale bar — graphic only */}
            <div className="absolute bottom-[8%] right-3 z-10 pointer-events-none flex overflow-hidden rounded-sm border border-slate-600 shadow">
              <span className="block w-8 h-1.5 bg-slate-700" /><span className="block w-8 h-1.5 bg-white" /><span className="block w-8 h-1.5 bg-slate-700" /><span className="block w-8 h-1.5 bg-white" />
            </div>
            {routes.map((r) => (
              <svg key={r.id} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
                <polyline points={(r.route_points || r.points || []).map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#0891b2" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                <polyline points={(r.route_points || r.points || []).map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#22d3ee" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              </svg>
            ))}
            {waypoints.length >= 2 && (
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none z-10">
                <polyline points={waypoints.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#facc15" strokeWidth="2.5" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              </svg>
            )}
            {waypoints.map((p, i) => (
              <span key={i} style={{ left: `${p.x}%`, top: `${p.y}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-yellow-400 border-2 border-black z-20 pointer-events-none" />
            ))}
            {draftPoint && (
              <span style={{ left: `${draftPoint.x}%`, top: `${draftPoint.y}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-green-500 text-white border-2 border-white shadow-xl z-20 pointer-events-none flex items-center justify-center">
                <Plus size={13} />
              </span>
            )}
            {visible.map((p) => {
              const s = String(p.effective_status || p.status || "live").toLowerCase();
              const c = STATUS[s] || STATUS.live;
              const I = c.icon;
              return (
                <button key={p.id} type="button" title={`${p.panel_code || ""} ${p.panel_name || ""}`}
                  aria-label={`${p.panel_code || "Panel"} ${p.panel_name || ""}`}
                  onPointerDown={(e) => dragPanel(e, p)}
                  onClick={(e) => { e.stopPropagation(); if (!moving && mode === "view") { if (isAdmin) navigate(`/add-panel/${p.id}`); else setSelected(p); } }}
                  style={{ left: `${Number(p.x_position ?? 50)}%`, top: `${Number(p.y_position ?? 50)}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full ${c.dot} border-2 ${locks[p.id] ? "border-yellow-300" : "border-white"} shadow-[0_2px_8px_rgba(15,23,42,.45)] flex items-center justify-center z-20 transition-transform hover:scale-125 ${moving ? (locks[p.id] ? "cursor-not-allowed" : "cursor-grab") : "cursor-pointer"}`}>
                  <I size={12} />
                </button>
              );
            })}
          </div>
          {loading && <div className="absolute inset-0 bg-black/20 flex items-center justify-center z-40"><RefreshCw className="animate-spin text-yellow-500" /></div>}
        </div>

      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-2 px-4 py-3 rounded-2xl bg-[#07101f] border border-white/10 text-[11px] font-bold text-slate-300">
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-green-500 inline-block" /> Live panel</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-red-500 inline-block" /> Off</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-yellow-400 inline-block" /> Maintenance / Affected</span>
        <span className="flex items-center gap-1.5"><span className="w-6 border-t-[3px] border-cyan-400 inline-block" /> Cable route</span>
        <span className="flex items-center gap-1.5"><span className="w-6 border-t-[3px] border-dashed border-yellow-400 inline-block" /> New route (drawing)</span>
        <span className="flex items-center gap-1.5"><span className="w-5 h-3.5 border-2 border-slate-300 inline-block" /> Factory boundary</span>
        <span className="flex items-center gap-1.5"><span className="w-6 h-2 bg-[#f6c453] inline-block" /> Ferozepur Road</span>
        <span className="flex items-center gap-1.5"><span className="w-6 h-2 bg-slate-300 inline-block" /> Small Rohi Nala Rd</span>
        <span className="flex items-center gap-1.5"><span className="text-red-400 font-black">▲</span> North</span>
        <a href="https://maps.google.com/?q=31.400822,74.367490" target="_blank" rel="noreferrer" className="ml-auto text-sky-400 hover:text-sky-300">Future Fashion (Pvt) Ltd • 31.400822, 74.367490 — Google Maps ↗</a>
      </div>

      {selected && (
        <div className="fixed inset-0 z-[90] bg-black/80 p-4 overflow-auto" onClick={() => setSelected(null)}>
          <div className="max-w-2xl mx-auto my-8 bg-[#07101f] border border-white/10 rounded-3xl p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between">
              <div><p className="text-yellow-500 text-xs font-black">{selected.panel_code}</p><h3 className="text-2xl font-black text-white">{selected.panel_name}</h3></div>
              <button onClick={() => setSelected(null)} className="text-white"><X /></button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-5">
              {[["Type", selected.panel_type], ["Status", selected.status], ["Voltage", selected.voltage],
                ["Rated Current", selected.rated_current], ["Manufacturer", selected.manufacturer], ["Model", selected.model]]
                .map(([k, v]) => (
                  <div key={k} className="p-3 bg-white/5 rounded-xl">
                    <p className="text-[9px] text-slate-500 uppercase font-black">{k}</p>
                    <p className="text-sm font-bold mt-1 break-words text-white">{v || "N/A"}</p>
                  </div>
                ))}
            </div>
            {isAdmin && (
              <div className="flex gap-2 mt-5">
                <button onClick={() => { setSelected(null); startRouteMode(); setRouteForm((f) => ({ ...f, source: String(selected.id) })); }}
                  className={`${btn} bg-yellow-500 text-black`}><Cable size={15} />Is panel se Cable Route</button>
                <button onClick={() => navigate(`/add-panel/${selected.id}`)} className={`${btn} bg-white/10 text-white border border-white/15`}>Panel Details / Edit</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
