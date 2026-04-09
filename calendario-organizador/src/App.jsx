import { useState, useEffect, useRef, useCallback } from "react";

const EVENT_TYPES = {
  reunion: { label: "Reunión", color: "#3b82f6", icon: "👥", bg: "#dbeafe" },
  tarea: { label: "Tarea", color: "#f59e0b", icon: "📝", bg: "#fef3c7" },
  exposicion: { label: "Exposición", color: "#8b5cf6", icon: "🎤", bg: "#ede9fe" },
  examen: { label: "Examen", color: "#ef4444", icon: "📚", bg: "#fee2e2" },
};

const MONTHS = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
const DAYS = ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"];

function pad(n) { return String(n).padStart(2, "0"); }
function formatDate(d) { return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; }
function formatTime(d) {
  const h = d.getHours(), m = d.getMinutes();
  return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`;
}
function minutesDiff(a, b) { return Math.round((b - a) / 60000); }

function getCalendarDays(year, month) {
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const days = [];
  for (let i = 0; i < first.getDay(); i++) days.push({ date: new Date(year, month, -first.getDay() + i + 1), outside: true });
  for (let i = 1; i <= last.getDate(); i++) days.push({ date: new Date(year, month, i), outside: false });
  const remaining = 42 - days.length;
  for (let i = 1; i <= remaining; i++) days.push({ date: new Date(year, month + 1, i), outside: true });
  return days;
}

// ============ ALARM SOUND SYSTEM (Web Audio API) ============
function playAlarmSound(type = "normal") {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  const ctx = new AC();
  const now = ctx.currentTime;

  const beep = (freq, start, dur, wave = "sine", vol = 0.3) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = wave;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, now + start);
    gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
    osc.start(now + start);
    osc.stop(now + start + dur + 0.01);
  };

  if (type === "urgent") {
    for (let i = 0; i < 14; i++) beep(i % 2 === 0 ? 880 : 1100, i * 0.18, 0.14, "square", 0.35);
    for (let i = 0; i < 10; i++) beep(i % 2 === 0 ? 660 : 990, 2.8 + i * 0.22, 0.18, "sawtooth", 0.25);
    for (let i = 0; i < 8; i++) beep(i % 2 === 0 ? 1200 : 800, 5.2 + i * 0.15, 0.12, "square", 0.3);
  } else if (type === "warning") {
    for (let r = 0; r < 3; r++) {
      [880, 660, 440].forEach((f, i) => beep(f, r * 1.8 + i * 0.45, 0.38, "sine", 0.35));
    }
  } else {
    [523, 659, 784, 1047].forEach((f, i) => beep(f, i * 0.28, 0.45, "sine", 0.3));
  }
  setTimeout(() => ctx.close(), 8000);
}

const STORAGE_KEY = "cal-events";

export default function CalendarApp() {
  const [events, setEvents] = useState([]);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [view, setView] = useState("month");
  const [notifPermission, setNotifPermission] = useState("default");
  const [toast, setToast] = useState(null);
  const [editingEvent, setEditingEvent] = useState(null);
  const [alarmActive, setAlarmActive] = useState(null);
  const notifTimers = useRef([]);
  const storageReady = useRef(false);
  const firedNotifs = useRef(new Set());

  useEffect(() => {
    (async () => {
      try {
        const result = await window.storage.get(STORAGE_KEY);
        if (result) setEvents(JSON.parse(result.value).map(e => ({ ...e, datetime: new Date(e.datetime) })));
      } catch {}
      storageReady.current = true;
    })();
  }, []);

  const persistEvents = useCallback(async (evts) => {
    setEvents(evts);
    if (storageReady.current) {
      try { await window.storage.set(STORAGE_KEY, JSON.stringify(evts.map(e => ({ ...e, datetime: e.datetime.toISOString() })))); } catch {}
    }
  }, []);

  useEffect(() => { if ("Notification" in window) setNotifPermission(Notification.permission); }, []);

  const requestNotifPermission = async () => {
    if ("Notification" in window) {
      const p = await Notification.requestPermission();
      setNotifPermission(p);
      if (p === "granted") playAlarmSound("normal");
    }
  };

  // ============ SCHEDULER: sound + Windows notification ============
  useEffect(() => {
    notifTimers.current.forEach(clearTimeout);
    notifTimers.current = [];
    const now = Date.now();

    events.forEach(ev => {
      [
        { mins: 15, sound: "normal", label: "en 15 minutos" },
        { mins: 5, sound: "warning", label: "en 5 minutos" },
        { mins: 1, sound: "warning", label: "en 1 minuto" },
        { mins: 0, sound: "urgent", label: "¡AHORA MISMO!" },
      ].forEach(({ mins, sound, label }) => {
        const ms = ev.datetime.getTime() - now - mins * 60000;
        const key = `${ev.id}-${mins}`;
        if (ms > 0 && ms < 86400000 && !firedNotifs.current.has(key)) {
          notifTimers.current.push(setTimeout(() => {
            firedNotifs.current.add(key);
            const type = EVENT_TYPES[ev.type];

            // 🔊 SOUND
            playAlarmSound(sound);

            // 📢 WINDOWS NOTIFICATION
            if (notifPermission === "granted") {
              try {
                const n = new Notification(`🚨 ${type.icon} ${type.label}: ${ev.title}`, {
                  body: `${label}\n${ev.datetime.toLocaleDateString("es")} a las ${formatTime(ev.datetime)}${ev.description ? "\n" + ev.description : ""}`,
                  tag: key,
                  requireInteraction: mins <= 1,
                  silent: false,
                });
                n.onclick = () => { window.focus(); playAlarmSound(sound); };
              } catch {}
            }

            // 🔔 IN-APP ALARM
            setAlarmActive({ event: ev, label, sound, type: ev.type });
            if (mins > 0) setTimeout(() => setAlarmActive(a => a?.event?.id === ev.id && a?.label === label ? null : a), 20000);
          }, ms));
        }
      });
    });
    return () => notifTimers.current.forEach(clearTimeout);
  }, [events, notifPermission]);

  // Live check every 10s
  useEffect(() => {
    const iv = setInterval(() => {
      const now = new Date();
      events.forEach(ev => {
        const diff = minutesDiff(now, ev.datetime);
        const key = `${ev.id}-live`;
        if (diff >= -0.2 && diff <= 0.5 && !firedNotifs.current.has(key)) {
          firedNotifs.current.add(key);
          playAlarmSound("urgent");
          setAlarmActive({ event: ev, label: "¡AHORA MISMO!", sound: "urgent", type: ev.type });
        }
      });
    }, 10000);
    return () => clearInterval(iv);
  }, [events]);

  const dismissAlarm = () => setAlarmActive(null);
  const year = currentDate.getFullYear(), month = currentDate.getMonth();
  const calendarDays = getCalendarDays(year, month);
  const today = formatDate(new Date());
  const eventsForDate = (d) => events.filter(e => formatDate(e.datetime) === formatDate(d));
  const openCreate = (date) => { setSelectedDate(date || new Date()); setEditingEvent(null); setShowModal(true); };
  const openEdit = (ev) => { setSelectedDate(ev.datetime); setEditingEvent(ev); setShowModal(true); };
  const deleteEvent = (id) => persistEvents(events.filter(e => e.id !== id));
  const upcomingEvents = events.filter(e => e.datetime >= new Date()).sort((a, b) => a.datetime - b.datetime).slice(0, 6);
  const getWeekDays = () => {
    const start = new Date(currentDate); start.setDate(currentDate.getDate() - currentDate.getDay());
    return Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  };
  const testAlarm = (type) => {
    playAlarmSound(type);
    setToast({ text: `🔊 ${type === "urgent" ? "ALARMA URGENTE" : type === "warning" ? "Aviso" : "Notificación"}`, type: "reunion" });
    setTimeout(() => setToast(null), 3000);
  };

  return (
    <div style={{ minHeight:"100vh", background:"linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)", fontFamily:"'DM Sans','Segoe UI',sans-serif", color:"#e2e8f0", position:"relative", overflow:"hidden" }}>
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet"/>
      <div style={{ position:"fixed", inset:0, pointerEvents:"none", zIndex:0 }}>
        <div style={{ position:"absolute", top:"-20%", right:"-10%", width:600, height:600, borderRadius:"50%", background:"radial-gradient(circle, rgba(59,130,246,0.08) 0%, transparent 70%)" }}/>
        <div style={{ position:"absolute", bottom:"-10%", left:"-5%", width:500, height:500, borderRadius:"50%", background:"radial-gradient(circle, rgba(139,92,246,0.06) 0%, transparent 70%)" }}/>
      </div>

      {/* ===== ALARM BANNER ===== */}
      {alarmActive && (
        <div style={{ position:"fixed", top:0, left:0, right:0, zIndex:2000, padding:"0 16px", animation:"alarmPulse 0.8s ease infinite" }}>
          <div style={{
            maxWidth:600, margin:"16px auto", borderRadius:16, padding:"20px 24px",
            background: alarmActive.sound === "urgent" ? "linear-gradient(135deg, #dc2626, #991b1b)" : "linear-gradient(135deg, #f59e0b, #d97706)",
            boxShadow: alarmActive.sound === "urgent" ? "0 8px 50px rgba(220,38,38,0.6), 0 0 100px rgba(220,38,38,0.15)" : "0 8px 40px rgba(245,158,11,0.4)",
            border:"2px solid rgba(255,255,255,0.25)"
          }}>
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:12 }}>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:13, fontWeight:700, opacity:0.9, marginBottom:4, textTransform:"uppercase", letterSpacing:1 }}>
                  {alarmActive.sound === "urgent" ? "🚨 ¡ALARMA!" : "⚠️ RECORDATORIO"}
                </div>
                <div style={{ fontSize:22, fontWeight:700 }}>{EVENT_TYPES[alarmActive.type].icon} {alarmActive.event.title}</div>
                <div style={{ fontSize:14, marginTop:6, opacity:0.9 }}>
                  {alarmActive.label} — {formatTime(alarmActive.event.datetime)}
                  {alarmActive.event.description && <div style={{ fontSize:12, marginTop:2, opacity:0.75 }}>{alarmActive.event.description}</div>}
                </div>
              </div>
              <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                <button onClick={() => playAlarmSound(alarmActive.sound)} style={{ background:"rgba(255,255,255,0.2)", border:"1px solid rgba(255,255,255,0.3)", color:"#fff", padding:"8px 16px", borderRadius:8, cursor:"pointer", fontSize:13, fontWeight:600 }}>🔊 Repetir</button>
                <button onClick={dismissAlarm} style={{ background:"rgba(255,255,255,0.9)", border:"none", color:"#1e293b", padding:"8px 16px", borderRadius:8, cursor:"pointer", fontSize:13, fontWeight:700 }}>✓ Entendido</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && !alarmActive && (
        <div style={{ position:"fixed", top:24, left:"50%", transform:"translateX(-50%)", zIndex:1000, background:EVENT_TYPES[toast.type]?.color||"#3b82f6", color:"#fff", padding:"14px 28px", borderRadius:14, boxShadow:"0 8px 32px rgba(0,0,0,0.4)", fontSize:15, fontWeight:600, animation:"slideDown .4s ease" }}>{toast.text}</div>
      )}

      <div style={{ position:"relative", zIndex:1, maxWidth:1200, margin:"0 auto", padding:"20px 16px" }}>
        {/* Header */}
        <header style={{ display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:12, marginBottom:24 }}>
          <div>
            <h1 style={{ margin:0, fontSize:28, fontWeight:700, fontFamily:"'Space Mono',monospace", letterSpacing:"-1px" }}>📅 Mi Calendario</h1>
            <p style={{ margin:"4px 0 0", fontSize:13, color:"#94a3b8" }}>Con alarmas sonoras y notificaciones de Windows</p>
          </div>
          <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
            {notifPermission !== "granted" ? (
              <button onClick={requestNotifPermission} style={{ background:"linear-gradient(135deg, #f59e0b, #d97706)", border:"none", color:"#fff", padding:"10px 18px", borderRadius:10, cursor:"pointer", fontSize:13, fontWeight:600, animation:"glowPulse 2s ease infinite" }}>
                🔔 Activar Alarmas + Notificaciones
              </button>
            ) : (
              <span style={{ fontSize:12, color:"#4ade80", background:"rgba(74,222,128,0.1)", padding:"6px 12px", borderRadius:8 }}>✅ Alarmas activas</span>
            )}
            <button onClick={() => openCreate(new Date())} style={{ background:"linear-gradient(135deg, #3b82f6, #2563eb)", border:"none", color:"#fff", padding:"10px 20px", borderRadius:10, cursor:"pointer", fontSize:14, fontWeight:600, boxShadow:"0 4px 16px rgba(59,130,246,0.3)" }}>+ Nuevo Evento</button>
          </div>
        </header>

        {/* Nav */}
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:20, flexWrap:"wrap", gap:12 }}>
          <div style={{ display:"flex", alignItems:"center", gap:12 }}>
            <button onClick={() => setCurrentDate(new Date(year, month-1, 1))} style={navBtn}>‹</button>
            <h2 style={{ margin:0, fontSize:20, fontWeight:600, minWidth:200, textAlign:"center" }}>{MONTHS[month]} {year}</h2>
            <button onClick={() => setCurrentDate(new Date(year, month+1, 1))} style={navBtn}>›</button>
            <button onClick={() => setCurrentDate(new Date())} style={{ ...navBtn, fontSize:12, padding:"6px 14px", background:"rgba(59,130,246,0.15)", color:"#60a5fa" }}>Hoy</button>
          </div>
          <div style={{ display:"flex", gap:4, background:"rgba(255,255,255,0.05)", borderRadius:10, padding:3 }}>
            {["month","week"].map(v => (
              <button key={v} onClick={() => setView(v)} style={{ border:"none", padding:"8px 18px", borderRadius:8, cursor:"pointer", fontSize:13, fontWeight:600, background:view===v?"rgba(59,130,246,0.25)":"transparent", color:view===v?"#60a5fa":"#94a3b8" }}>
                {v==="month"?"Mes":"Semana"}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display:"grid", gridTemplateColumns:"1fr 300px", gap:20, alignItems:"start" }}>
          {/* Calendar grid */}
          <div style={{ background:"rgba(255,255,255,0.03)", borderRadius:16, border:"1px solid rgba(255,255,255,0.06)", overflow:"hidden" }}>
            {view === "month" ? (
              <>
                <div style={{ display:"grid", gridTemplateColumns:"repeat(7,1fr)" }}>
                  {DAYS.map(d => <div key={d} style={{ padding:"12px 4px", textAlign:"center", fontSize:12, fontWeight:700, color:"#64748b", textTransform:"uppercase", letterSpacing:1 }}>{d}</div>)}
                </div>
                <div style={{ display:"grid", gridTemplateColumns:"repeat(7,1fr)", gap:1 }}>
                  {calendarDays.map((d, i) => {
                    const key = formatDate(d.date), isToday = key === today, dayEvents = eventsForDate(d.date);
                    return (
                      <div key={i} onClick={() => openCreate(d.date)} style={{
                        minHeight:90, padding:6, cursor:"pointer",
                        background: isToday ? "rgba(59,130,246,0.08)" : d.outside ? "rgba(0,0,0,0.15)" : "transparent",
                        borderTop: isToday ? "2px solid #3b82f6" : "1px solid rgba(255,255,255,0.04)"
                      }}>
                        <div style={{ fontSize:13, fontWeight:isToday?700:500, width:28, height:28, display:"flex", alignItems:"center", justifyContent:"center", borderRadius:"50%", background:isToday?"#3b82f6":"transparent", color:isToday?"#fff":d.outside?"#475569":"#cbd5e1", marginBottom:4 }}>{d.date.getDate()}</div>
                        {dayEvents.slice(0,3).map(ev => (
                          <div key={ev.id} onClick={e => { e.stopPropagation(); openEdit(ev); }} style={{ fontSize:10, padding:"2px 6px", borderRadius:4, marginBottom:2, background:EVENT_TYPES[ev.type].color+"22", color:EVENT_TYPES[ev.type].color, fontWeight:600, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis", borderLeft:`2px solid ${EVENT_TYPES[ev.type].color}` }}>
                            {EVENT_TYPES[ev.type].icon} {ev.title}
                          </div>
                        ))}
                        {dayEvents.length > 3 && <div style={{ fontSize:10, color:"#64748b" }}>+{dayEvents.length-3} más</div>}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div>
                <div style={{ display:"grid", gridTemplateColumns:"60px repeat(7,1fr)" }}>
                  <div/>
                  {getWeekDays().map((d, i) => {
                    const isT = formatDate(d) === today;
                    return <div key={i} style={{ textAlign:"center", padding:"12px 4px", borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
                      <div style={{ fontSize:11, color:"#64748b", fontWeight:700 }}>{DAYS[d.getDay()]}</div>
                      <div style={{ fontSize:18, fontWeight:700, width:36, height:36, margin:"4px auto", display:"flex", alignItems:"center", justifyContent:"center", borderRadius:"50%", background:isT?"#3b82f6":"transparent", color:isT?"#fff":"#cbd5e1" }}>{d.getDate()}</div>
                    </div>;
                  })}
                </div>
                <div style={{ maxHeight:500, overflowY:"auto" }}>
                  {Array.from({ length:16 }, (_,i) => i+6).map(hour => (
                    <div key={hour} style={{ display:"grid", gridTemplateColumns:"60px repeat(7,1fr)", minHeight:48, borderBottom:"1px solid rgba(255,255,255,0.03)" }}>
                      <div style={{ fontSize:11, color:"#64748b", padding:"4px 8px", textAlign:"right" }}>{hour%12||12}{hour<12?"am":"pm"}</div>
                      {getWeekDays().map((d, di) => {
                        const dayEvs = eventsForDate(d).filter(e => e.datetime.getHours() === hour);
                        return <div key={di} onClick={() => { const nd = new Date(d); nd.setHours(hour,0); openCreate(nd); }} style={{ borderLeft:"1px solid rgba(255,255,255,0.03)", padding:2, cursor:"pointer" }}>
                          {dayEvs.map(ev => <div key={ev.id} onClick={e => { e.stopPropagation(); openEdit(ev); }} style={{ fontSize:11, padding:"3px 6px", borderRadius:6, background:EVENT_TYPES[ev.type].color+"33", color:EVENT_TYPES[ev.type].color, fontWeight:600, marginBottom:2, cursor:"pointer" }}>{EVENT_TYPES[ev.type].icon} {ev.title}</div>)}
                        </div>;
                      })}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
            {/* Test sounds */}
            <div style={{ background:"rgba(255,255,255,0.03)", borderRadius:14, border:"1px solid rgba(255,255,255,0.06)", padding:16 }}>
              <h3 style={{ margin:"0 0 12px", fontSize:14, fontWeight:700, color:"#94a3b8" }}>🔊 Probar Alarmas</h3>
              <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                {[["normal","🔔 Normal","#3b82f6"],["warning","⚠️ Aviso","#f59e0b"],["urgent","🚨 Urgente","#ef4444"]].map(([t,l,c]) => (
                  <button key={t} onClick={() => testAlarm(t)} style={{ background:c+"22", border:`1px solid ${c}44`, color:c, padding:"6px 14px", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:600 }}>{l}</button>
                ))}
              </div>
              <p style={{ fontSize:11, color:"#64748b", marginTop:8, lineHeight:1.5 }}>Alarmas a los 15min, 5min, 1min y al momento del evento. Cada nivel suena diferente.</p>
            </div>

            {/* Types */}
            <div style={{ background:"rgba(255,255,255,0.03)", borderRadius:14, border:"1px solid rgba(255,255,255,0.06)", padding:16 }}>
              <h3 style={{ margin:"0 0 12px", fontSize:14, fontWeight:700, color:"#94a3b8" }}>Tipos de Evento</h3>
              {Object.entries(EVENT_TYPES).map(([k,v]) => <div key={k} style={{ display:"flex", alignItems:"center", gap:10, marginBottom:6 }}><div style={{ width:10, height:10, borderRadius:"50%", background:v.color }}/><span style={{ fontSize:13 }}>{v.icon} {v.label}</span></div>)}
            </div>

            {/* Upcoming */}
            <div style={{ background:"rgba(255,255,255,0.03)", borderRadius:14, border:"1px solid rgba(255,255,255,0.06)", padding:16 }}>
              <h3 style={{ margin:"0 0 12px", fontSize:14, fontWeight:700, color:"#94a3b8" }}>⏳ Próximos Eventos</h3>
              {upcomingEvents.length === 0 ? (
                <p style={{ fontSize:13, color:"#475569", textAlign:"center", padding:20 }}>No hay eventos próximos</p>
              ) : upcomingEvents.map(ev => {
                const type = EVENT_TYPES[ev.type], diff = minutesDiff(new Date(), ev.datetime), urgent = diff >= 0 && diff <= 60;
                return (
                  <div key={ev.id} onClick={() => openEdit(ev)} style={{ padding:"10px 12px", borderRadius:10, cursor:"pointer", marginBottom:8, background:urgent?type.color+"22":"rgba(255,255,255,0.02)", border:urgent?`1px solid ${type.color}44`:"1px solid rgba(255,255,255,0.04)" }}>
                    <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                      <span style={{ fontSize:13, fontWeight:600 }}>{type.icon} {ev.title}</span>
                      <button onClick={e => { e.stopPropagation(); deleteEvent(ev.id); }} style={{ background:"none", border:"none", color:"#ef4444", cursor:"pointer", fontSize:14 }}>✕</button>
                    </div>
                    <div style={{ fontSize:11, color:"#64748b", marginTop:4 }}>
                      {ev.datetime.toLocaleDateString("es")} · {formatTime(ev.datetime)}
                      {urgent && <span style={{ marginLeft:6, color:type.color, fontWeight:700, animation:"blink 1s infinite" }}>🔴 ¡Pronto!</span>}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Stats */}
            <div style={{ background:"rgba(255,255,255,0.03)", borderRadius:14, border:"1px solid rgba(255,255,255,0.06)", padding:16 }}>
              <h3 style={{ margin:"0 0 12px", fontSize:14, fontWeight:700, color:"#94a3b8" }}>📊 Este Mes</h3>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
                {Object.entries(EVENT_TYPES).map(([k,v]) => {
                  const count = events.filter(e => e.type===k && e.datetime.getMonth()===month && e.datetime.getFullYear()===year).length;
                  return <div key={k} style={{ textAlign:"center", padding:10, borderRadius:10, background:v.color+"11" }}><div style={{ fontSize:22, fontWeight:700, color:v.color }}>{count}</div><div style={{ fontSize:11, color:"#64748b" }}>{v.label}s</div></div>;
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {showModal && (
        <EventModal date={selectedDate} event={editingEvent}
          onClose={() => { setShowModal(false); setEditingEvent(null); }}
          onSave={(ev) => {
            if (editingEvent) persistEvents(events.map(e => e.id === editingEvent.id ? { ...ev, id: editingEvent.id } : e));
            else persistEvents([...events, { ...ev, id: Date.now().toString() }]);
            setShowModal(false); setEditingEvent(null);
            playAlarmSound("normal");
          }}
          onDelete={editingEvent ? () => { deleteEvent(editingEvent.id); setShowModal(false); setEditingEvent(null); } : null}
        />
      )}

      <style>{`
        @keyframes slideDown { from { transform:translateX(-50%) translateY(-30px); opacity:0; } to { transform:translateX(-50%) translateY(0); opacity:1; } }
        @keyframes fadeIn { from { opacity:0; } to { opacity:1; } }
        @keyframes scaleIn { from { transform:translate(-50%,-50%) scale(0.9); opacity:0; } to { transform:translate(-50%,-50%) scale(1); opacity:1; } }
        @keyframes alarmPulse { 0%,100% { opacity:1; transform:scale(1); } 50% { opacity:0.9; transform:scale(1.01); } }
        @keyframes glowPulse { 0%,100% { box-shadow:0 0 8px rgba(245,158,11,0.3); } 50% { box-shadow:0 0 24px rgba(245,158,11,0.6); } }
        @keyframes blink { 0%,100% { opacity:1; } 50% { opacity:0.2; } }
        * { box-sizing:border-box; }
        ::-webkit-scrollbar { width:6px; }
        ::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.1); border-radius:3px; }
      `}</style>
    </div>
  );
}

const navBtn = { background:"rgba(255,255,255,0.05)", border:"1px solid rgba(255,255,255,0.08)", color:"#cbd5e1", width:36, height:36, borderRadius:10, cursor:"pointer", fontSize:18, display:"flex", alignItems:"center", justifyContent:"center" };

function EventModal({ date, event, onClose, onSave, onDelete }) {
  const [title, setTitle] = useState(event?.title || "");
  const [type, setType] = useState(event?.type || "reunion");
  const [dateStr, setDateStr] = useState(formatDate(date));
  const [timeStr, setTimeStr] = useState(event ? `${pad(event.datetime.getHours())}:${pad(event.datetime.getMinutes())}` : "09:00");
  const [description, setDescription] = useState(event?.description || "");

  const handleSave = () => {
    if (!title.trim()) return;
    const [y, m, d] = dateStr.split("-").map(Number);
    const [h, min] = timeStr.split(":").map(Number);
    onSave({ title: title.trim(), type, datetime: new Date(y, m-1, d, h, min), description });
  };

  const inp = { width:"100%", padding:"10px 14px", borderRadius:10, fontSize:14, background:"rgba(255,255,255,0.05)", border:"1px solid rgba(255,255,255,0.1)", color:"#e2e8f0", outline:"none", fontFamily:"inherit" };
  const lbl = { fontSize:12, fontWeight:600, color:"#64748b", marginBottom:4, display:"block" };

  return (
    <>
      <div onClick={onClose} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:900, animation:"fadeIn .2s ease" }}/>
      <div style={{ position:"fixed", top:"50%", left:"50%", transform:"translate(-50%,-50%)", width:"min(460px,92vw)", background:"#1e293b", borderRadius:20, padding:28, zIndex:901, border:"1px solid rgba(255,255,255,0.08)", boxShadow:"0 24px 64px rgba(0,0,0,0.5)", animation:"scaleIn .25s ease" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20 }}>
          <h2 style={{ margin:0, fontSize:20, fontWeight:700, fontFamily:"'Space Mono',monospace" }}>{event ? "Editar Evento" : "Nuevo Evento"}</h2>
          <button onClick={onClose} style={{ background:"none", border:"none", color:"#64748b", fontSize:22, cursor:"pointer" }}>✕</button>
        </div>
        <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Título del evento..." style={inp} autoFocus />
          <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:8 }}>
            {Object.entries(EVENT_TYPES).map(([k,v]) => (
              <button key={k} onClick={() => setType(k)} style={{ padding:"10px 4px", borderRadius:10, cursor:"pointer", fontSize:12, fontWeight:600, border:type===k?`2px solid ${v.color}`:"2px solid rgba(255,255,255,0.06)", background:type===k?v.color+"22":"rgba(255,255,255,0.02)", color:type===k?v.color:"#94a3b8" }}>{v.icon}<br/>{v.label}</button>
            ))}
          </div>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
            <div><label style={lbl}>Fecha</label><input type="date" value={dateStr} onChange={e => setDateStr(e.target.value)} style={inp}/></div>
            <div><label style={lbl}>Hora</label><input type="time" value={timeStr} onChange={e => setTimeStr(e.target.value)} style={inp}/></div>
          </div>
          <div><label style={lbl}>Descripción (opcional)</label><textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Detalles, ubicación, notas..." style={{ ...inp, minHeight:70, resize:"vertical" }}/></div>
          <div style={{ display:"flex", gap:10, marginTop:4 }}>
            {onDelete && <button onClick={onDelete} style={{ flex:"0 0 auto", background:"rgba(239,68,68,0.1)", border:"1px solid rgba(239,68,68,0.2)", color:"#ef4444", padding:"12px 18px", borderRadius:10, cursor:"pointer", fontSize:14, fontWeight:600 }}>🗑 Eliminar</button>}
            <button onClick={handleSave} style={{ flex:1, background:"linear-gradient(135deg, #3b82f6, #2563eb)", border:"none", color:"#fff", padding:"12px 20px", borderRadius:10, cursor:"pointer", fontSize:15, fontWeight:700, boxShadow:"0 4px 16px rgba(59,130,246,0.3)" }}>{event ? "Guardar Cambios" : "Crear Evento"} ✓</button>
          </div>
        </div>
      </div>
    </>
  );
}
