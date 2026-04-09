import { useState, useEffect, useRef, useCallback } from "react";

const EVENT_TYPES = {
  reunion: { label: "Reunión", color: "#3b82f6", icon: "👥" },
  tarea: { label: "Tarea", color: "#f59e0b", icon: "📝" },
  exposicion: { label: "Exposición", color: "#8b5cf6", icon: "🎤" },
  examen: { label: "Examen", color: "#ef4444", icon: "📚" },
};

const MONTHS = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
const DAYS_FULL = ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"];
const DAYS_SHORT = ["D","L","M","X","J","V","S"];

function pad(n) { return String(n).padStart(2, "0"); }
function fmtDate(d) { return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; }
function fmtTime(d) { const h=d.getHours(),m=d.getMinutes(); return `${h%12||12}:${pad(m)} ${h>=12?"PM":"AM"}`; }
function fmtTimeInput(d) { return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function minDiff(a,b) { return Math.round((b-a)/60000); }
function getNow() { return new Date(); }
function roundNext15() {
  const d = new Date();
  const m = d.getMinutes();
  d.setMinutes(m + (15 - m % 15), 0, 0);
  return d;
}

function getCalDays(y, m) {
  const first = new Date(y,m,1), last = new Date(y,m+1,0), days = [];
  for (let i=0; i<first.getDay(); i++) days.push({ date: new Date(y,m,-first.getDay()+i+1), out:true });
  for (let i=1; i<=last.getDate(); i++) days.push({ date: new Date(y,m,i), out:false });
  while (days.length < 42) { const n=days.length-last.getDate()-first.getDay()+1; days.push({ date: new Date(y,m+1,n), out:true }); }
  return days;
}

// ============ SOUND ============
function playSound(type="normal") {
  const AC=window.AudioContext||window.webkitAudioContext; if(!AC) return;
  const ctx=new AC(), t=ctx.currentTime;
  const b=(f,s,dur,w="sine",v=0.3)=>{ const o=ctx.createOscillator(),g=ctx.createGain(); o.connect(g); g.connect(ctx.destination); o.type=w; o.frequency.value=f; g.gain.setValueAtTime(v,t+s); g.gain.exponentialRampToValueAtTime(0.001,t+s+dur); o.start(t+s); o.stop(t+s+dur+0.01); };
  if(type==="urgent"){ for(let i=0;i<14;i++) b(i%2?1100:880,i*0.18,0.14,"square",0.35); for(let i=0;i<10;i++) b(i%2?990:660,2.8+i*0.22,0.18,"sawtooth",0.25); for(let i=0;i<8;i++) b(i%2?800:1200,5.2+i*0.15,0.12,"square",0.3); }
  else if(type==="warning"){ for(let r=0;r<3;r++) [880,660,440].forEach((f,i)=>b(f,r*1.8+i*0.45,0.38,"sine",0.35)); }
  else { [523,659,784,1047].forEach((f,i)=>b(f,i*0.28,0.45,"sine",0.3)); }
  setTimeout(()=>ctx.close(),8000);
}

const SK="cal-events-v2";

// ============ HOOK: window size ============
function useWindowSize() {
  const [w, setW] = useState(typeof window!=="undefined"?window.innerWidth:1200);
  useEffect(()=>{ const h=()=>setW(window.innerWidth); window.addEventListener("resize",h); return ()=>window.removeEventListener("resize",h); },[]);
  return w;
}

export default function App() {
  const [events, setEvents] = useState([]);
  const [curDate, setCurDate] = useState(new Date());
  const [selDate, setSelDate] = useState(null);
  const [modal, setModal] = useState(false);
  const [view, setView] = useState("month");
  const [notifPerm, setNotifPerm] = useState("default");
  const [toast, setToast] = useState(null);
  const [editing, setEditing] = useState(null);
  const [alarm, setAlarm] = useState(null);
  const [showSidebar, setShowSidebar] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const timers = useRef([]);
  const fired = useRef(new Set());
  const width = useWindowSize();
  const isMobile = width < 768;

  // ===== PERSISTENT STORAGE =====
  useEffect(()=>{
    (async()=>{
      try {
        const r = await window.storage.get(SK);
        if(r && r.value) {
          const parsed = JSON.parse(r.value);
          if(Array.isArray(parsed)) setEvents(parsed.map(e=>({...e, datetime:new Date(e.datetime)})));
        }
      } catch(e){ console.log("No saved events yet"); }
      setLoaded(true);
    })();
  },[]);

  // Save events whenever they change (after initial load)
  useEffect(()=>{
    if(!loaded) return;
    (async()=>{
      try {
        await window.storage.set(SK, JSON.stringify(events.map(e=>({...e, datetime:e.datetime.toISOString()}))));
      } catch(e){ console.error("Save error",e); }
    })();
  },[events, loaded]);

  const updateEvents = useCallback((evts)=>{ setEvents(evts); },[]);

  useEffect(()=>{ if("Notification" in window) setNotifPerm(Notification.permission); },[]);
  const reqPerm=async()=>{ if("Notification" in window){ const p=await Notification.requestPermission(); setNotifPerm(p); if(p==="granted") playSound("normal"); }};

  // ===== ALARM SCHEDULER =====
  useEffect(()=>{
    timers.current.forEach(clearTimeout); timers.current=[];
    const now=Date.now();
    events.forEach(ev=>{
      [{m:15,s:"normal",l:"en 15 min"},{m:5,s:"warning",l:"en 5 min"},{m:1,s:"warning",l:"en 1 min"},{m:0,s:"urgent",l:"¡AHORA!"}].forEach(({m,s,l})=>{
        const ms=ev.datetime.getTime()-now-m*60000, k=`${ev.id}-${m}`;
        if(ms>0&&ms<86400000&&!fired.current.has(k)){
          timers.current.push(setTimeout(()=>{
            fired.current.add(k);
            const tp=EVENT_TYPES[ev.type];
            playSound(s);
            if(notifPerm==="granted") try{ const n=new Notification(`🚨 ${tp.icon} ${tp.label}: ${ev.title}`,{ body:`${l}\n${ev.datetime.toLocaleDateString("es")} — ${fmtTime(ev.datetime)}`, tag:k, requireInteraction:m<=1, silent:false }); n.onclick=()=>{window.focus();playSound(s);}; }catch{}
            setAlarm({event:ev,label:l,sound:s,type:ev.type});
            if(m>0) setTimeout(()=>setAlarm(a=>a?.event?.id===ev.id&&a?.label===l?null:a),20000);
          },ms));
        }
      });
    });
    return ()=>timers.current.forEach(clearTimeout);
  },[events,notifPerm]);

  useEffect(()=>{
    const iv=setInterval(()=>{
      const now=new Date();
      events.forEach(ev=>{
        const d=minDiff(now,ev.datetime), k=`${ev.id}-live`;
        if(d>=-0.2&&d<=0.5&&!fired.current.has(k)){ fired.current.add(k); playSound("urgent"); setAlarm({event:ev,label:"¡AHORA!",sound:"urgent",type:ev.type}); }
      });
    },10000);
    return ()=>clearInterval(iv);
  },[events]);

  const y=curDate.getFullYear(), m=curDate.getMonth();
  const calDays=getCalDays(y,m);
  const today=fmtDate(new Date());
  const evsFor=d=>events.filter(e=>fmtDate(e.datetime)===fmtDate(d));
  const openNew=d=>{ setSelDate(d||new Date()); setEditing(null); setModal(true); };
  const openEdit=ev=>{ setSelDate(ev.datetime); setEditing(ev); setModal(true); };
  const delEv=id=>updateEvents(events.filter(e=>e.id!==id));
  const upcoming=events.filter(e=>e.datetime>=new Date()).sort((a,b)=>a.datetime-b.datetime).slice(0,8);
  const getWeek=()=>{ const s=new Date(curDate); s.setDate(curDate.getDate()-curDate.getDay()); return Array.from({length:7},(_,i)=>{const d=new Date(s);d.setDate(s.getDate()+i);return d;}); };
  const test=t=>{ playSound(t); setToast({text:`🔊 ${t==="urgent"?"ALARMA URGENTE":t==="warning"?"Aviso":"Normal"}`,type:"reunion"}); setTimeout(()=>setToast(null),3000); };
  const dayLabels = isMobile ? DAYS_SHORT : DAYS_FULL;

  // ===== CLOCK =====
  const [clock, setClock] = useState(fmtTime(new Date()));
  useEffect(()=>{ const iv=setInterval(()=>setClock(fmtTime(new Date())),1000); return ()=>clearInterval(iv); },[]);

  return (
    <div style={{ minHeight:"100vh", background:"linear-gradient(135deg,#0f172a,#1e293b,#0f172a)", fontFamily:"'DM Sans','Segoe UI',sans-serif", color:"#e2e8f0", position:"relative" }}>
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet"/>

      {/* BG */}
      <div style={{position:"fixed",inset:0,pointerEvents:"none",zIndex:0}}>
        <div style={{position:"absolute",top:"-20%",right:"-10%",width:600,height:600,borderRadius:"50%",background:"radial-gradient(circle,rgba(59,130,246,0.08),transparent 70%)"}}/>
        <div style={{position:"absolute",bottom:"-10%",left:"-5%",width:500,height:500,borderRadius:"50%",background:"radial-gradient(circle,rgba(139,92,246,0.06),transparent 70%)"}}/>
      </div>

      {/* ALARM BANNER */}
      {alarm&&(
        <div style={{position:"fixed",top:0,left:0,right:0,zIndex:2000,padding:isMobile?"0 8px":"0 16px",animation:"alarmPulse .8s ease infinite"}}>
          <div style={{maxWidth:600,margin:"12px auto",borderRadius:16,padding:isMobile?"16px":"20px 24px",background:alarm.sound==="urgent"?"linear-gradient(135deg,#dc2626,#991b1b)":"linear-gradient(135deg,#f59e0b,#d97706)",boxShadow:alarm.sound==="urgent"?"0 8px 50px rgba(220,38,38,0.6)":"0 8px 40px rgba(245,158,11,0.4)",border:"2px solid rgba(255,255,255,0.25)"}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
              <div style={{flex:1,minWidth:180}}>
                <div style={{fontSize:12,fontWeight:700,opacity:0.9,textTransform:"uppercase",letterSpacing:1}}>{alarm.sound==="urgent"?"🚨 ¡ALARMA!":"⚠️ RECORDATORIO"}</div>
                <div style={{fontSize:isMobile?18:22,fontWeight:700,marginTop:4}}>{EVENT_TYPES[alarm.type].icon} {alarm.event.title}</div>
                <div style={{fontSize:13,marginTop:4,opacity:0.9}}>{alarm.label} — {fmtTime(alarm.event.datetime)}</div>
              </div>
              <div style={{display:"flex",gap:8}}>
                <button onClick={()=>playSound(alarm.sound)} style={{background:"rgba(255,255,255,0.2)",border:"1px solid rgba(255,255,255,0.3)",color:"#fff",padding:"8px 14px",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:600}}>🔊</button>
                <button onClick={()=>setAlarm(null)} style={{background:"rgba(255,255,255,0.9)",border:"none",color:"#1e293b",padding:"8px 16px",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:700}}>✓ OK</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TOAST */}
      {toast&&!alarm&&(
        <div style={{position:"fixed",top:20,left:"50%",transform:"translateX(-50%)",zIndex:1000,background:EVENT_TYPES[toast.type]?.color||"#3b82f6",color:"#fff",padding:"12px 24px",borderRadius:12,boxShadow:"0 8px 32px rgba(0,0,0,0.4)",fontSize:14,fontWeight:600,animation:"slideDown .4s ease"}}>{toast.text}</div>
      )}

      <div style={{position:"relative",zIndex:1,maxWidth:1200,margin:"0 auto",padding:isMobile?"12px 8px":"20px 16px"}}>
        {/* HEADER */}
        <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:10,marginBottom:isMobile?16:24}}>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <h1 style={{margin:0,fontSize:isMobile?20:28,fontWeight:700,fontFamily:"'Space Mono',monospace",letterSpacing:"-1px"}}>📅 Mi Calendario</h1>
            <div style={{fontSize:isMobile?14:16,color:"#60a5fa",fontFamily:"'Space Mono',monospace",fontWeight:700,background:"rgba(59,130,246,0.1)",padding:"4px 10px",borderRadius:8}}>{clock}</div>
          </div>
          <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
            {notifPerm!=="granted"?(
              <button onClick={reqPerm} style={{background:"linear-gradient(135deg,#f59e0b,#d97706)",border:"none",color:"#fff",padding:isMobile?"8px 12px":"10px 18px",borderRadius:10,cursor:"pointer",fontSize:isMobile?11:13,fontWeight:600,animation:"glowPulse 2s ease infinite"}}>🔔 Activar Alarmas</button>
            ):(
              <span style={{fontSize:11,color:"#4ade80",background:"rgba(74,222,128,0.1)",padding:"6px 10px",borderRadius:8}}>✅ Activas</span>
            )}
            {isMobile&&<button onClick={()=>setShowSidebar(!showSidebar)} style={{background:"rgba(255,255,255,0.08)",border:"1px solid rgba(255,255,255,0.1)",color:"#cbd5e1",padding:"8px 12px",borderRadius:10,cursor:"pointer",fontSize:13}}>☰</button>}
            <button onClick={()=>openNew(new Date())} style={{background:"linear-gradient(135deg,#3b82f6,#2563eb)",border:"none",color:"#fff",padding:isMobile?"8px 14px":"10px 20px",borderRadius:10,cursor:"pointer",fontSize:isMobile?12:14,fontWeight:600,boxShadow:"0 4px 16px rgba(59,130,246,0.3)"}}>+ Nuevo</button>
          </div>
        </header>

        {/* NAV */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:16,flexWrap:"wrap",gap:8}}>
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <button onClick={()=>setCurDate(new Date(y,m-1,1))} style={navBtn}>‹</button>
            <h2 style={{margin:0,fontSize:isMobile?16:20,fontWeight:600,minWidth:isMobile?140:200,textAlign:"center"}}>{MONTHS[m]} {y}</h2>
            <button onClick={()=>setCurDate(new Date(y,m+1,1))} style={navBtn}>›</button>
            <button onClick={()=>setCurDate(new Date())} style={{...navBtn,fontSize:11,padding:"6px 10px",background:"rgba(59,130,246,0.15)",color:"#60a5fa",width:"auto"}}>Hoy</button>
          </div>
          <div style={{display:"flex",gap:3,background:"rgba(255,255,255,0.05)",borderRadius:8,padding:2}}>
            {["month","week"].map(v=>(
              <button key={v} onClick={()=>setView(v)} style={{border:"none",padding:isMobile?"6px 12px":"8px 18px",borderRadius:6,cursor:"pointer",fontSize:12,fontWeight:600,background:view===v?"rgba(59,130,246,0.25)":"transparent",color:view===v?"#60a5fa":"#94a3b8"}}>{v==="month"?"Mes":"Semana"}</button>
            ))}
          </div>
        </div>

        <div style={{display:"grid",gridTemplateColumns:isMobile?"1fr":"1fr 280px",gap:16,alignItems:"start"}}>
          {/* CALENDAR */}
          <div style={{background:"rgba(255,255,255,0.03)",borderRadius:14,border:"1px solid rgba(255,255,255,0.06)",overflow:"hidden"}}>
            {view==="month"?(
              <>
                <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)"}}>
                  {dayLabels.map(d=><div key={d} style={{padding:isMobile?"8px 2px":"12px 4px",textAlign:"center",fontSize:isMobile?11:12,fontWeight:700,color:"#64748b",textTransform:"uppercase"}}>{d}</div>)}
                </div>
                <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:1}}>
                  {calDays.map((d,i)=>{
                    const k=fmtDate(d.date),isT=k===today,devs=evsFor(d.date);
                    return(
                      <div key={i} onClick={()=>openNew(d.date)} style={{minHeight:isMobile?60:90,padding:isMobile?3:6,cursor:"pointer",background:isT?"rgba(59,130,246,0.08)":d.out?"rgba(0,0,0,0.15)":"transparent",borderTop:isT?"2px solid #3b82f6":"1px solid rgba(255,255,255,0.04)"}}>
                        <div style={{fontSize:isMobile?11:13,fontWeight:isT?700:500,width:isMobile?22:28,height:isMobile?22:28,display:"flex",alignItems:"center",justifyContent:"center",borderRadius:"50%",background:isT?"#3b82f6":"transparent",color:isT?"#fff":d.out?"#475569":"#cbd5e1",marginBottom:2}}>{d.date.getDate()}</div>
                        {devs.slice(0,isMobile?2:3).map(ev=>(
                          <div key={ev.id} onClick={e=>{e.stopPropagation();openEdit(ev);}} style={{fontSize:isMobile?9:10,padding:"2px 4px",borderRadius:3,marginBottom:1,background:EVENT_TYPES[ev.type].color+"22",color:EVENT_TYPES[ev.type].color,fontWeight:600,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",borderLeft:`2px solid ${EVENT_TYPES[ev.type].color}`}}>
                            {isMobile?EVENT_TYPES[ev.type].icon:`${EVENT_TYPES[ev.type].icon} ${ev.title}`}
                          </div>
                        ))}
                        {devs.length>(isMobile?2:3)&&<div style={{fontSize:9,color:"#64748b"}}>+{devs.length-(isMobile?2:3)}</div>}
                      </div>
                    );
                  })}
                </div>
              </>
            ):(
              <div>
                <div style={{display:"grid",gridTemplateColumns:`50px repeat(7,1fr)`}}>
                  <div/>
                  {getWeek().map((d,i)=>{
                    const isT=fmtDate(d)===today;
                    return <div key={i} style={{textAlign:"center",padding:"8px 2px",borderBottom:"1px solid rgba(255,255,255,0.06)"}}>
                      <div style={{fontSize:10,color:"#64748b",fontWeight:700}}>{dayLabels[d.getDay()]}</div>
                      <div style={{fontSize:isMobile?14:18,fontWeight:700,width:isMobile?28:36,height:isMobile?28:36,margin:"2px auto",display:"flex",alignItems:"center",justifyContent:"center",borderRadius:"50%",background:isT?"#3b82f6":"transparent",color:isT?"#fff":"#cbd5e1"}}>{d.getDate()}</div>
                    </div>;
                  })}
                </div>
                <div style={{maxHeight:isMobile?400:500,overflowY:"auto"}}>
                  {Array.from({length:16},(_,i)=>i+6).map(hr=>(
                    <div key={hr} style={{display:"grid",gridTemplateColumns:`50px repeat(7,1fr)`,minHeight:44,borderBottom:"1px solid rgba(255,255,255,0.03)"}}>
                      <div style={{fontSize:10,color:"#64748b",padding:"4px 4px",textAlign:"right"}}>{hr%12||12}{hr<12?"a":"p"}</div>
                      {getWeek().map((d,di)=>{
                        const evs=evsFor(d).filter(e=>e.datetime.getHours()===hr);
                        return <div key={di} onClick={()=>{const nd=new Date(d);nd.setHours(hr,0);openNew(nd);}} style={{borderLeft:"1px solid rgba(255,255,255,0.03)",padding:1,cursor:"pointer"}}>
                          {evs.map(ev=><div key={ev.id} onClick={e=>{e.stopPropagation();openEdit(ev);}} style={{fontSize:10,padding:"2px 4px",borderRadius:4,background:EVENT_TYPES[ev.type].color+"33",color:EVENT_TYPES[ev.type].color,fontWeight:600,marginBottom:1,cursor:"pointer",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{EVENT_TYPES[ev.type].icon} {isMobile?"":ev.title}</div>)}
                        </div>;
                      })}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* SIDEBAR */}
          {(!isMobile||showSidebar)&&(
            <div style={{
              display:"flex",flexDirection:"column",gap:14,
              ...(isMobile?{position:"fixed",top:0,right:0,bottom:0,width:"85vw",maxWidth:320,background:"#1e293b",zIndex:1500,padding:16,overflowY:"auto",boxShadow:"-8px 0 40px rgba(0,0,0,0.5)",animation:"slideRight .3s ease"}:{})
            }}>
              {isMobile&&<button onClick={()=>setShowSidebar(false)} style={{alignSelf:"flex-end",background:"none",border:"none",color:"#64748b",fontSize:24,cursor:"pointer"}}>✕</button>}

              {/* Test sounds */}
              <div style={card}>
                <h3 style={cardTitle}>🔊 Probar Alarmas</h3>
                <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                  {[["normal","🔔 Normal","#3b82f6"],["warning","⚠️ Aviso","#f59e0b"],["urgent","🚨 Urgente","#ef4444"]].map(([t,l,c])=>(
                    <button key={t} onClick={()=>test(t)} style={{background:c+"22",border:`1px solid ${c}44`,color:c,padding:"6px 12px",borderRadius:8,cursor:"pointer",fontSize:11,fontWeight:600}}>{l}</button>
                  ))}
                </div>
                <p style={{fontSize:10,color:"#64748b",marginTop:6,lineHeight:1.4}}>Alarmas: 15min, 5min, 1min y al momento.</p>
              </div>

              {/* Types */}
              <div style={card}>
                <h3 style={cardTitle}>Tipos</h3>
                {Object.entries(EVENT_TYPES).map(([k,v])=><div key={k} style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}><div style={{width:8,height:8,borderRadius:"50%",background:v.color}}/><span style={{fontSize:12}}>{v.icon} {v.label}</span></div>)}
              </div>

              {/* Upcoming */}
              <div style={card}>
                <h3 style={cardTitle}>⏳ Próximos</h3>
                {upcoming.length===0?(
                  <p style={{fontSize:12,color:"#475569",textAlign:"center",padding:16}}>No hay eventos</p>
                ):upcoming.map(ev=>{
                  const tp=EVENT_TYPES[ev.type],df=minDiff(new Date(),ev.datetime),urg=df>=0&&df<=60;
                  return(
                    <div key={ev.id} onClick={()=>{openEdit(ev);if(isMobile)setShowSidebar(false);}} style={{padding:"8px 10px",borderRadius:8,cursor:"pointer",marginBottom:6,background:urg?tp.color+"22":"rgba(255,255,255,0.02)",border:urg?`1px solid ${tp.color}44`:"1px solid rgba(255,255,255,0.04)"}}>
                      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                        <span style={{fontSize:12,fontWeight:600}}>{tp.icon} {ev.title}</span>
                        <button onClick={e=>{e.stopPropagation();delEv(ev.id);}} style={{background:"none",border:"none",color:"#ef4444",cursor:"pointer",fontSize:12}}>✕</button>
                      </div>
                      <div style={{fontSize:10,color:"#64748b",marginTop:2}}>
                        {ev.datetime.toLocaleDateString("es")} · {fmtTime(ev.datetime)}
                        {urg&&<span style={{marginLeft:4,color:tp.color,fontWeight:700,animation:"blink 1s infinite"}}>🔴 ¡Pronto!</span>}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Stats */}
              <div style={card}>
                <h3 style={cardTitle}>📊 Este Mes</h3>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6}}>
                  {Object.entries(EVENT_TYPES).map(([k,v])=>{
                    const c=events.filter(e=>e.type===k&&e.datetime.getMonth()===m&&e.datetime.getFullYear()===y).length;
                    return <div key={k} style={{textAlign:"center",padding:8,borderRadius:8,background:v.color+"11"}}><div style={{fontSize:20,fontWeight:700,color:v.color}}>{c}</div><div style={{fontSize:10,color:"#64748b"}}>{v.label}s</div></div>;
                  })}
                </div>
              </div>
            </div>
          )}
          {isMobile&&showSidebar&&<div onClick={()=>setShowSidebar(false)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.5)",zIndex:1499}}/>}
        </div>
      </div>

      {/* MODAL */}
      {modal&&(
        <EventModal
          date={selDate}
          event={editing}
          isMobile={isMobile}
          onClose={()=>{setModal(false);setEditing(null);}}
          onSave={ev=>{
            if(editing) updateEvents(events.map(e=>e.id===editing.id?{...ev,id:editing.id}:e));
            else updateEvents([...events,{...ev,id:Date.now().toString()}]);
            setModal(false); setEditing(null); playSound("normal");
          }}
          onDelete={editing?()=>{delEv(editing.id);setModal(false);setEditing(null);}:null}
        />
      )}

      <style>{`
        @keyframes slideDown{from{transform:translateX(-50%) translateY(-30px);opacity:0}to{transform:translateX(-50%) translateY(0);opacity:1}}
        @keyframes fadeIn{from{opacity:0}to{opacity:1}}
        @keyframes scaleIn{from{transform:translate(-50%,-50%) scale(0.9);opacity:0}to{transform:translate(-50%,-50%) scale(1);opacity:1}}
        @keyframes alarmPulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:0.9;transform:scale(1.01)}}
        @keyframes glowPulse{0%,100%{box-shadow:0 0 8px rgba(245,158,11,0.3)}50%{box-shadow:0 0 24px rgba(245,158,11,0.6)}}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:0.2}}
        @keyframes slideRight{from{transform:translateX(100%)}to{transform:translateX(0)}}
        *{box-sizing:border-box}
        ::-webkit-scrollbar{width:5px}
        ::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.1);border-radius:3px}
        input[type="date"],input[type="time"]{color-scheme:dark}
      `}</style>
    </div>
  );
}

const navBtn={background:"rgba(255,255,255,0.05)",border:"1px solid rgba(255,255,255,0.08)",color:"#cbd5e1",width:32,height:32,borderRadius:8,cursor:"pointer",fontSize:16,display:"flex",alignItems:"center",justifyContent:"center"};
const card={background:"rgba(255,255,255,0.03)",borderRadius:12,border:"1px solid rgba(255,255,255,0.06)",padding:14};
const cardTitle={margin:"0 0 10px",fontSize:13,fontWeight:700,color:"#94a3b8"};

function EventModal({date,event,isMobile,onClose,onSave,onDelete}){
  // ===== DEFAULT: current date + next 15-min rounded time =====
  const defaultTime = event ? fmtTimeInput(event.datetime) : fmtTimeInput(roundNext15());
  const defaultDate = event ? fmtDate(event.datetime) : fmtDate(date || new Date());

  const [title,setTitle]=useState(event?.title||"");
  const [type,setType]=useState(event?.type||"reunion");
  const [dateStr,setDateStr]=useState(defaultDate);
  const [timeStr,setTimeStr]=useState(defaultTime);
  const [desc,setDesc]=useState(event?.description||"");

  const save=()=>{
    if(!title.trim()) return;
    const [yy,mm,dd]=dateStr.split("-").map(Number);
    const [hh,mn]=timeStr.split(":").map(Number);
    onSave({title:title.trim(),type,datetime:new Date(yy,mm-1,dd,hh,mn),description:desc});
  };

  const inp={width:"100%",padding:"10px 12px",borderRadius:10,fontSize:14,background:"rgba(255,255,255,0.05)",border:"1px solid rgba(255,255,255,0.1)",color:"#e2e8f0",outline:"none",fontFamily:"inherit"};

  return(
    <>
      <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.6)",zIndex:900,animation:"fadeIn .2s ease"}}/>
      <div style={{position:"fixed",top:"50%",left:"50%",transform:"translate(-50%,-50%)",width:isMobile?"94vw":"min(460px,92vw)",maxHeight:"90vh",overflowY:"auto",background:"#1e293b",borderRadius:18,padding:isMobile?20:28,zIndex:901,border:"1px solid rgba(255,255,255,0.08)",boxShadow:"0 24px 64px rgba(0,0,0,0.5)",animation:"scaleIn .25s ease"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
          <h2 style={{margin:0,fontSize:isMobile?18:20,fontWeight:700,fontFamily:"'Space Mono',monospace"}}>{event?"Editar":"Nuevo"} Evento</h2>
          <button onClick={onClose} style={{background:"none",border:"none",color:"#64748b",fontSize:22,cursor:"pointer"}}>✕</button>
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:12}}>
          <input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Título del evento..." style={inp} autoFocus/>
          <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:6}}>
            {Object.entries(EVENT_TYPES).map(([k,v])=>(
              <button key={k} onClick={()=>setType(k)} style={{padding:"8px 2px",borderRadius:8,cursor:"pointer",fontSize:isMobile?10:12,fontWeight:600,border:type===k?`2px solid ${v.color}`:"2px solid rgba(255,255,255,0.06)",background:type===k?v.color+"22":"rgba(255,255,255,0.02)",color:type===k?v.color:"#94a3b8",lineHeight:1.3}}>
                {v.icon}<br/>{v.label}
              </button>
            ))}
          </div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
            <div>
              <label style={{fontSize:11,fontWeight:600,color:"#64748b",marginBottom:3,display:"block"}}>📅 Fecha</label>
              <input type="date" value={dateStr} onChange={e=>setDateStr(e.target.value)} style={inp}/>
            </div>
            <div>
              <label style={{fontSize:11,fontWeight:600,color:"#64748b",marginBottom:3,display:"block"}}>🕐 Hora</label>
              <input type="time" value={timeStr} onChange={e=>setTimeStr(e.target.value)} style={inp}/>
            </div>
          </div>
          <div style={{background:"rgba(59,130,246,0.08)",borderRadius:8,padding:"6px 10px",fontSize:11,color:"#60a5fa"}}>
            ℹ️ Hora actual: {fmtTime(new Date())} — {new Date().toLocaleDateString("es",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}
          </div>
          <div>
            <label style={{fontSize:11,fontWeight:600,color:"#64748b",marginBottom:3,display:"block"}}>📝 Descripción (opcional)</label>
            <textarea value={desc} onChange={e=>setDesc(e.target.value)} placeholder="Detalles, ubicación..." style={{...inp,minHeight:60,resize:"vertical"}}/>
          </div>
          <div style={{display:"flex",gap:8,marginTop:2}}>
            {onDelete&&<button onClick={onDelete} style={{flex:"0 0 auto",background:"rgba(239,68,68,0.1)",border:"1px solid rgba(239,68,68,0.2)",color:"#ef4444",padding:"10px 14px",borderRadius:10,cursor:"pointer",fontSize:13,fontWeight:600}}>🗑</button>}
            <button onClick={save} style={{flex:1,background:"linear-gradient(135deg,#3b82f6,#2563eb)",border:"none",color:"#fff",padding:"12px 20px",borderRadius:10,cursor:"pointer",fontSize:15,fontWeight:700,boxShadow:"0 4px 16px rgba(59,130,246,0.3)"}}>{event?"Guardar":"Crear"} ✓</button>
          </div>
        </div>
      </div>
    </>
  );
}