import { useState, useEffect, useRef, useCallback, useMemo } from "react";

// ═══════════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════════
const TYPES = {
  reunion:    { label:"Reunión",     icon:"👥", accent:"#4285f4" },
  tarea:      { label:"Tarea",       icon:"📝", accent:"#0d9488" },
  exposicion: { label:"Exposición",  icon:"🎤", accent:"#7c3aed" },
  examen:     { label:"Examen",      icon:"📚", accent:"#ea580c" },
  personal:   { label:"Personal",    icon:"🏠", accent:"#64748b" },
};

const PRIORITY = {
  alta:  { label:"Alta",  color:"#dc2626", bg:"#fef2f2", dot:"#dc2626", badge:"🔴" },
  media: { label:"Media", color:"#f59e0b", bg:"#fffbeb", dot:"#f59e0b", badge:"🟡" },
  baja:  { label:"Baja",  color:"#16a34a", bg:"#f0fdf4", dot:"#16a34a", badge:"🟢" },
};

// Smart reminders based on priority
const REMINDERS = {
  alta:  [{ m:1440, l:"mañana"  },{ m:300, l:"en 5 horas" },{ m:60, l:"en 1 hora" },{ m:15, l:"en 15 min" },{ m:0, l:"¡AHORA!" }],
  media: [{ m:1440, l:"mañana"  },{ m:300, l:"en 5 horas" },{ m:60, l:"en 1 hora" },{ m:15, l:"en 15 min" },{ m:0, l:"¡AHORA!" }],
  baja:  [{ m:300,  l:"en 5 horas" },{ m:60, l:"en 1 hora" },{ m:15, l:"en 15 min" },{ m:0, l:"¡AHORA!" }],
};

const MONTHS=["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
const DAYS_F=["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];
const DAYS_M=["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"];
const DAYS_S=["D","L","M","X","J","V","S"];
const SK="cal-pro-v3";

// ═══════════════════════════════════════════
// UTILS
// ═══════════════════════════════════════════
const pad=n=>String(n).padStart(2,"0");
const fmtD=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const fmtT=d=>{const h=d.getHours(),m=d.getMinutes();return`${h%12||12}:${pad(m)} ${h>=12?"PM":"AM"}`};
const fmtTI=d=>`${pad(d.getHours())}:${pad(d.getMinutes())}`;
const minDiff=(a,b)=>Math.round((b-a)/60000);
const sameDay=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();

function getCalDays(y,m){
  const f=new Date(y,m,1),l=new Date(y,m+1,0),days=[];
  for(let i=0;i<f.getDay();i++) days.push({date:new Date(y,m,-f.getDay()+i+1),out:true});
  for(let i=1;i<=l.getDate();i++) days.push({date:new Date(y,m,i),out:false});
  while(days.length<42) days.push({date:new Date(y,m+1,days.length-l.getDate()-f.getDay()+1),out:true});
  return days;
}

function roundNext15(){const d=new Date();d.setMinutes(d.getMinutes()+(15-d.getMinutes()%15),0,0);return d;}

function relativeTime(dt){
  const now=new Date(),diff=dt.getTime()-now.getTime(),mins=Math.round(diff/60000);
  if(mins<0) return "Pasado";
  if(mins<60) return `En ${mins} min`;
  const hrs=Math.round(mins/60);
  if(hrs<24) return `En ${hrs}h`;
  const days=Math.round(hrs/24);
  if(days===1) return "Mañana";
  return `En ${days} días`;
}

// ═══════════════════════════════════════════
// SOUND
// ═══════════════════════════════════════════
function playSound(level="normal"){
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
  const ctx=new AC(),t=ctx.currentTime;
  const b=(f,s,dur,w="sine",v=0.25)=>{const o=ctx.createOscillator(),g=ctx.createGain();o.connect(g);g.connect(ctx.destination);o.type=w;o.frequency.value=f;g.gain.setValueAtTime(v,t+s);g.gain.exponentialRampToValueAtTime(0.001,t+s+dur);o.start(t+s);o.stop(t+s+dur+0.01);};
  if(level==="urgent"){for(let i=0;i<12;i++)b(i%2?1047:880,i*0.2,0.16,"square",0.3);for(let i=0;i<8;i++)b(i%2?988:660,2.6+i*0.25,0.2,"sawtooth",0.22);}
  else if(level==="warning"){for(let r=0;r<2;r++)[784,659,523].forEach((f,i)=>b(f,r*1.6+i*0.4,0.35,"sine",0.3));}
  else{[523,659,784,1047].forEach((f,i)=>b(f,i*0.25,0.4,"sine",0.25));}
  setTimeout(()=>ctx.close(),7000);
}

// ═══════════════════════════════════════════
// HOOKS
// ═══════════════════════════════════════════
function useWidth(){const[w,setW]=useState(typeof window!=="undefined"?window.innerWidth:1200);useEffect(()=>{const h=()=>setW(window.innerWidth);window.addEventListener("resize",h);return()=>window.removeEventListener("resize",h);},[]);return w;}

// ═══════════════════════════════════════════
// MAIN APP
// ═══════════════════════════════════════════
export default function CalendarPro(){
  const[events,setEvents]=useState([]);
  const[curDate,setCurDate]=useState(new Date());
  const[view,setView]=useState("month");
  const[modal,setModal]=useState(false);
  const[editing,setEditing]=useState(null);
  const[selDate,setSelDate]=useState(null);
  const[alarm,setAlarm]=useState(null);
  const[toast,setToast]=useState(null);
  const[sidebar,setSidebar]=useState(false);
  const[search,setSearch]=useState("");
  const[loaded,setLoaded]=useState(false);
  const[notifPerm,setNotifPerm]=useState("default");
  const[clock,setClock]=useState(new Date());
  const timers=useRef([]);
  const fired=useRef(new Set());
  const w=useWidth();
  const mob=w<768;

  // Clock
  useEffect(()=>{const iv=setInterval(()=>setClock(new Date()),1000);return()=>clearInterval(iv);},[]);

  // Load
  useEffect(()=>{
    (async()=>{
      try{const r=await window.storage.get(SK);if(r?.value){const p=JSON.parse(r.value);if(Array.isArray(p))setEvents(p.map(e=>({...e,datetime:new Date(e.datetime)})));}}catch{}
      setLoaded(true);
    })();
  },[]);

  // Save
  useEffect(()=>{
    if(!loaded)return;
    (async()=>{try{await window.storage.set(SK,JSON.stringify(events.map(e=>({...e,datetime:e.datetime.toISOString()}))));}catch(e){console.error(e);}})();
  },[events,loaded]);

  useEffect(()=>{if("Notification" in window)setNotifPerm(Notification.permission);},[]);
  const reqPerm=async()=>{if("Notification" in window){const p=await Notification.requestPermission();setNotifPerm(p);if(p==="granted"){playSound("normal");showToast("✅ Notificaciones activadas — recibirás alertas en tu dispositivo","#16a34a");}}};

  const showToast=(text,color="#4285f4")=>{setToast({text,color});setTimeout(()=>setToast(null),4000);};

  // ===== SMART SCHEDULER =====
  useEffect(()=>{
    timers.current.forEach(clearTimeout);timers.current=[];
    const now=Date.now();
    events.forEach(ev=>{
      const reminders=REMINDERS[ev.priority||"media"]||REMINDERS.media;
      reminders.forEach(({m,l})=>{
        const ms=ev.datetime.getTime()-now-m*60000;
        const k=`${ev.id}-${m}`;
        if(ms>0&&ms<172800000&&!fired.current.has(k)){
          timers.current.push(setTimeout(()=>{
            fired.current.add(k);
            const tp=TYPES[ev.type]||TYPES.personal;
            const pr=PRIORITY[ev.priority||"media"];
            const isUrgent=m<=15;
            const soundType=m===0?"urgent":m<=60?"warning":"normal";
            playSound(soundType);
            if(notifPerm==="granted"){
              try{
                const n=new Notification(`${pr.badge} ${tp.icon} ${ev.title} — ${l}`,{
                  body:`${tp.label} · Prioridad ${pr.label}\n${ev.datetime.toLocaleDateString("es",{weekday:"long",day:"numeric",month:"long"})} a las ${fmtT(ev.datetime)}${ev.description?"\n"+ev.description:""}`,
                  tag:k,
                  requireInteraction:isUrgent,
                  vibrate:isUrgent?[300,100,300,100,300]:[200,100,200],
                  silent:false,
                });
                n.onclick=()=>{window.focus();playSound(soundType);};
              }catch{}
            }
            setAlarm({event:ev,label:l,soundType,priority:ev.priority||"media"});
            if(m>15)setTimeout(()=>setAlarm(a=>a?.event?.id===ev.id&&a?.label===l?null:a),15000);
          },ms));
        }
      });
    });
    return()=>timers.current.forEach(clearTimeout);
  },[events,notifPerm]);

  // Live check
  useEffect(()=>{
    const iv=setInterval(()=>{
      const now=new Date();
      events.forEach(ev=>{
        const d=minDiff(now,ev.datetime),k=`${ev.id}-live`;
        if(d>=-0.3&&d<=0.5&&!fired.current.has(k)){fired.current.add(k);playSound("urgent");setAlarm({event:ev,label:"¡AHORA!",soundType:"urgent",priority:ev.priority||"media"});}
      });
    },10000);
    return()=>clearInterval(iv);
  },[events]);

  const y=curDate.getFullYear(),mo=curDate.getMonth();
  const calDays=getCalDays(y,mo);
  const todayStr=fmtD(new Date());
  const evsFor=d=>events.filter(e=>fmtD(e.datetime)===fmtD(d)).sort((a,b)=>a.datetime-b.datetime);
  const openNew=d=>{setSelDate(d||new Date());setEditing(null);setModal(true);};
  const openEdit=ev=>{setSelDate(ev.datetime);setEditing(ev);setModal(true);};
  const delEv=id=>{setEvents(p=>p.filter(e=>e.id!==id));showToast("🗑 Evento eliminado","#64748b");};

  const upcoming=useMemo(()=>events.filter(e=>e.datetime>=new Date()).sort((a,b)=>a.datetime-b.datetime).slice(0,10),[events]);

  const filtered=search?events.filter(e=>e.title.toLowerCase().includes(search.toLowerCase())):[];

  const getWeek=()=>{const s=new Date(curDate);s.setDate(curDate.getDate()-curDate.getDay());return Array.from({length:7},(_,i)=>{const d=new Date(s);d.setDate(s.getDate()+i);return d;});};

  // Today's events
  const todayEvents=evsFor(new Date());

  const dayLabels=mob?DAYS_S:DAYS_M;

  return(
    <div style={styles.root}>
      <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet"/>

      {/* ── ALARM OVERLAY ── */}
      {alarm&&<AlarmBanner alarm={alarm} mob={mob} onRepeat={()=>playSound(alarm.soundType)} onDismiss={()=>setAlarm(null)}/>}

      {/* ── TOAST ── */}
      {toast&&!alarm&&(
        <div style={{...styles.toast,background:toast.color}}>{toast.text}</div>
      )}

      <div style={{...styles.container,padding:mob?"10px":"20px 24px"}}>
        {/* ══════ HEADER ══════ */}
        <header style={{...styles.header,flexDirection:mob?"column":"row",gap:mob?12:0}}>
          <div style={{display:"flex",alignItems:"center",gap:14}}>
            <div style={{width:42,height:42,borderRadius:12,background:"#4285f4",display:"flex",alignItems:"center",justifyContent:"center",fontSize:22,boxShadow:"0 2px 8px rgba(66,133,244,0.3)"}}>📅</div>
            <div>
              <h1 style={styles.title}>Calendario</h1>
              <div style={{display:"flex",alignItems:"center",gap:8,marginTop:2}}>
                <span style={styles.clockText}>{DAYS_F[clock.getDay()]}, {clock.getDate()} de {MONTHS[clock.getMonth()]}</span>
                <span style={styles.clockBadge}>{fmtT(clock)}</span>
              </div>
            </div>
          </div>
          <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
            {/* Search */}
            <div style={{position:"relative"}}>
              <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar eventos..." style={styles.searchInput}/>
              {search&&filtered.length>0&&(
                <div style={styles.searchDrop}>
                  {filtered.slice(0,5).map(ev=>(
                    <div key={ev.id} onClick={()=>{openEdit(ev);setSearch("");}} style={styles.searchItem}>
                      <span style={{color:PRIORITY[ev.priority||"media"].color,fontSize:10}}>●</span>
                      <span>{TYPES[ev.type]?.icon} {ev.title}</span>
                      <span style={{fontSize:11,color:"#94a3b8",marginLeft:"auto"}}>{fmtD(ev.datetime)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {notifPerm!=="granted"?(
              <button onClick={reqPerm} style={styles.notifBtn}>
                <span style={{fontSize:16}}>🔔</span> {mob?"":"Activar Alertas"}
              </button>
            ):(
              <div style={styles.notifActive}>🔔 Activas</div>
            )}
            {mob&&<button onClick={()=>setSidebar(true)} style={styles.menuBtn}>☰</button>}
            <button onClick={()=>openNew(new Date())} style={styles.newBtn}>
              <span style={{fontSize:18,lineHeight:1}}>+</span> {mob?"":"Nuevo Evento"}
            </button>
          </div>
        </header>

        {/* ══════ NAV ══════ */}
        <div style={styles.nav}>
          <div style={{display:"flex",alignItems:"center",gap:6}}>
            <button onClick={()=>setCurDate(new Date(y,mo-1,1))} style={styles.navArrow}>‹</button>
            <h2 style={{...styles.monthTitle,fontSize:mob?17:22,minWidth:mob?130:200}}>{MONTHS[mo]} {y}</h2>
            <button onClick={()=>setCurDate(new Date(y,mo+1,1))} style={styles.navArrow}>›</button>
            <button onClick={()=>setCurDate(new Date())} style={styles.todayBtn}>Hoy</button>
          </div>
          <div style={styles.viewToggle}>
            {[{k:"month",l:"Mes"},{k:"week",l:"Semana"},{k:"day",l:"Día"}].map(({k,l})=>(
              <button key={k} onClick={()=>setView(k)} style={{...styles.viewBtn,...(view===k?styles.viewBtnActive:{})}}>{l}</button>
            ))}
          </div>
        </div>

        {/* ══════ BODY ══════ */}
        <div style={{display:"grid",gridTemplateColumns:mob?"1fr":"1fr 300px",gap:20,alignItems:"start"}}>

          {/* ── CALENDAR ── */}
          <div style={styles.calCard}>
            {view==="month"&&<MonthView calDays={calDays} today={todayStr} evsFor={evsFor} dayLabels={dayLabels} mob={mob} onDayClick={openNew} onEventClick={openEdit}/>}
            {view==="week"&&<WeekView getWeek={getWeek} today={todayStr} evsFor={evsFor} dayLabels={dayLabels} mob={mob} clock={clock} onSlotClick={openNew} onEventClick={openEdit}/>}
            {view==="day"&&<DayView date={curDate} events={evsFor(curDate)} clock={clock} onSlotClick={openNew} onEventClick={openEdit}/>}
          </div>

          {/* ── SIDEBAR ── */}
          {(!mob||sidebar)&&(
            <>
              {mob&&<div onClick={()=>setSidebar(false)} style={styles.overlay}/>}
              <div style={{...styles.sidebar,...(mob?styles.sidebarMob:{})}}>
                {mob&&<button onClick={()=>setSidebar(false)} style={{alignSelf:"flex-end",background:"none",border:"none",color:"#94a3b8",fontSize:22,cursor:"pointer",marginBottom:8}}>✕</button>}

                {/* Today summary */}
                <div style={styles.sideCard}>
                  <div style={styles.sideTitle}>📌 Hoy — {clock.getDate()} {MONTHS[clock.getMonth()]}</div>
                  {todayEvents.length===0?(
                    <p style={{fontSize:13,color:"#94a3b8",textAlign:"center",padding:"16px 0"}}>Sin eventos hoy</p>
                  ):todayEvents.map(ev=>{
                    const tp=TYPES[ev.type]||TYPES.personal,pr=PRIORITY[ev.priority||"media"];
                    return(
                      <div key={ev.id} onClick={()=>{openEdit(ev);mob&&setSidebar(false);}} style={{...styles.sideEvent,borderLeft:`3px solid ${pr.color}`}}>
                        <div style={{display:"flex",alignItems:"center",gap:6}}>
                          <span style={{fontSize:10,color:pr.color}}>●</span>
                          <span style={{fontSize:13,fontWeight:600,color:"#1e293b"}}>{tp.icon} {ev.title}</span>
                        </div>
                        <span style={{fontSize:11,color:"#64748b"}}>{fmtT(ev.datetime)}</span>
                      </div>
                    );
                  })}
                </div>

                {/* Upcoming */}
                <div style={styles.sideCard}>
                  <div style={styles.sideTitle}>⏳ Próximos</div>
                  {upcoming.length===0?(
                    <p style={{fontSize:13,color:"#94a3b8",textAlign:"center",padding:"16px 0"}}>Nada pendiente</p>
                  ):upcoming.slice(0,6).map(ev=>{
                    const tp=TYPES[ev.type]||TYPES.personal,pr=PRIORITY[ev.priority||"media"];
                    return(
                      <div key={ev.id} onClick={()=>{openEdit(ev);mob&&setSidebar(false);}} style={{...styles.sideEvent,borderLeft:`3px solid ${tp.accent}`}}>
                        <div style={{display:"flex",justifyContent:"space-between",alignItems:"start"}}>
                          <div>
                            <div style={{fontSize:12,fontWeight:600,color:"#1e293b"}}>{tp.icon} {ev.title}</div>
                            <div style={{fontSize:11,color:"#64748b",marginTop:2}}>{ev.datetime.toLocaleDateString("es",{weekday:"short",day:"numeric",month:"short"})} · {fmtT(ev.datetime)}</div>
                          </div>
                          <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:3}}>
                            <span style={{fontSize:9,fontWeight:700,color:pr.color,background:pr.bg,padding:"2px 6px",borderRadius:4}}>{pr.label}</span>
                            <span style={{fontSize:10,color:"#94a3b8"}}>{relativeTime(ev.datetime)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Priority legend */}
                <div style={styles.sideCard}>
                  <div style={styles.sideTitle}>🎯 Prioridades</div>
                  {Object.entries(PRIORITY).map(([k,v])=>(
                    <div key={k} style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}>
                      <div style={{width:10,height:10,borderRadius:"50%",background:v.color}}/>
                      <span style={{fontSize:12,color:"#475569"}}>{v.badge} {v.label}</span>
                      <span style={{fontSize:10,color:"#94a3b8",marginLeft:"auto"}}>
                        {k==="alta"?"1d, 5h, 1h, 15m":k==="media"?"1d, 5h, 1h, 15m":"5h, 1h, 15m"}
                      </span>
                    </div>
                  ))}
                  <p style={{fontSize:10,color:"#94a3b8",marginTop:8,lineHeight:1.5}}>Las alertas llegan según la prioridad. Alta y Media: 1 día antes, 5h, 1h, 15min. Baja: 5h, 1h, 15min. Todas suenan al momento.</p>
                </div>

                {/* Stats */}
                <div style={styles.sideCard}>
                  <div style={styles.sideTitle}>📊 {MONTHS[mo]}</div>
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6}}>
                    {Object.entries(TYPES).map(([k,v])=>{
                      const c=events.filter(e=>e.type===k&&e.datetime.getMonth()===mo&&e.datetime.getFullYear()===y).length;
                      return <div key={k} style={{textAlign:"center",padding:8,borderRadius:8,background:v.accent+"0a",border:`1px solid ${v.accent}15`}}>
                        <div style={{fontSize:18,fontWeight:700,color:v.accent}}>{c}</div>
                        <div style={{fontSize:10,color:"#64748b"}}>{v.label}</div>
                      </div>;
                    })}
                  </div>
                </div>

                {/* Test sounds */}
                <div style={styles.sideCard}>
                  <div style={styles.sideTitle}>🔊 Probar Sonidos</div>
                  <div style={{display:"flex",gap:6}}>
                    {[["normal","Suave","#4285f4"],["warning","Alerta","#f59e0b"],["urgent","Urgente","#dc2626"]].map(([t,l,c])=>(
                      <button key={t} onClick={()=>{playSound(t);showToast(`🔊 ${l}`);}} style={{flex:1,background:c+"0d",border:`1px solid ${c}22`,color:c,padding:"6px 8px",borderRadius:6,cursor:"pointer",fontSize:11,fontWeight:600}}>{l}</button>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ══════ MODAL ══════ */}
      {modal&&<EventModal date={selDate} event={editing} mob={mob} onClose={()=>{setModal(false);setEditing(null);}} onSave={ev=>{
        if(editing)setEvents(p=>p.map(e=>e.id===editing.id?{...ev,id:editing.id}:e));
        else setEvents(p=>[...p,{...ev,id:Date.now().toString(36)+Math.random().toString(36).slice(2,6)}]);
        setModal(false);setEditing(null);playSound("normal");showToast(editing?"✅ Evento actualizado":"✅ Evento creado");
      }} onDelete={editing?()=>{delEv(editing.id);setModal(false);setEditing(null);}:null}/>}

      <style>{`
        @keyframes fadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
        @keyframes fadeIn{from{opacity:0}to{opacity:1}}
        @keyframes scaleIn{from{transform:translate(-50%,-50%) scale(.95);opacity:0}to{transform:translate(-50%,-50%) scale(1);opacity:1}}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:.85}}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:.3}}
        @keyframes slideRight{from{transform:translateX(100%)}to{transform:translateX(0)}}
        @keyframes toastIn{from{transform:translateX(-50%) translateY(-20px);opacity:0}to{transform:translateX(-50%) translateY(0);opacity:1}}
        *{box-sizing:border-box;margin:0;padding:0}
        ::-webkit-scrollbar{width:5px}
        ::-webkit-scrollbar-thumb{background:#e2e8f0;border-radius:3px}
        input[type="date"],input[type="time"]{color-scheme:light}
      `}</style>
    </div>
  );
}

// ═══════════════════════════════════════════
// MONTH VIEW
// ═══════════════════════════════════════════
function MonthView({calDays,today,evsFor,dayLabels,mob,onDayClick,onEventClick}){
  return(
    <>
      <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",borderBottom:"1px solid #e2e8f0"}}>
        {dayLabels.map(d=><div key={d} style={{padding:mob?"8px 2px":"12px 8px",textAlign:"center",fontSize:11,fontWeight:600,color:"#94a3b8",textTransform:"uppercase",letterSpacing:".5px"}}>{d}</div>)}
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)"}}>
        {calDays.map((d,i)=>{
          const k=fmtD(d.date),isT=k===today,evs=evsFor(d.date);
          return(
            <div key={i} onClick={()=>onDayClick(d.date)} style={{
              minHeight:mob?58:92,padding:mob?3:6,cursor:"pointer",
              borderRight:i%7!==6?"1px solid #f1f5f9":"none",
              borderBottom:"1px solid #f1f5f9",
              background:isT?"#eff6ff":d.out?"#f8fafc":"#fff",
              transition:"background .15s"
            }}>
              <div style={{
                fontSize:mob?11:13,fontWeight:isT?700:400,
                width:mob?22:28,height:mob?22:28,
                display:"flex",alignItems:"center",justifyContent:"center",
                borderRadius:"50%",
                background:isT?"#4285f4":"transparent",
                color:isT?"#fff":d.out?"#cbd5e1":"#334155",
                margin:mob?"0 auto 2px":"0 0 4px",
                fontFamily:"'Outfit',sans-serif"
              }}>{d.date.getDate()}</div>
              {evs.slice(0,mob?2:3).map(ev=>{
                const tp=TYPES[ev.type]||TYPES.personal,pr=PRIORITY[ev.priority||"media"];
                return(
                  <div key={ev.id} onClick={e=>{e.stopPropagation();onEventClick(ev);}} style={{
                    fontSize:mob?9:11,padding:mob?"1px 3px":"2px 6px",borderRadius:4,marginBottom:1,
                    background:tp.accent+"12",color:tp.accent,fontWeight:500,
                    whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",
                    borderLeft:`2.5px solid ${pr.color}`,cursor:"pointer"
                  }}>
                    {mob?tp.icon:`${fmtT(ev.datetime).replace(/ [AP]M/,"")} ${ev.title}`}
                  </div>
                );
              })}
              {evs.length>(mob?2:3)&&<div style={{fontSize:9,color:"#94a3b8",textAlign:"center"}}>+{evs.length-(mob?2:3)} más</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}

// ═══════════════════════════════════════════
// WEEK VIEW
// ═══════════════════════════════════════════
function WeekView({getWeek,today,evsFor,dayLabels,mob,clock,onSlotClick,onEventClick}){
  const week=getWeek();
  const nowHr=clock.getHours()+clock.getMinutes()/60;
  return(
    <div>
      <div style={{display:"grid",gridTemplateColumns:`54px repeat(7,1fr)`,borderBottom:"1px solid #e2e8f0"}}>
        <div style={{borderRight:"1px solid #f1f5f9"}}/>
        {week.map((d,i)=>{
          const isT=fmtD(d)===today;
          return <div key={i} style={{textAlign:"center",padding:"10px 4px",borderRight:i<6?"1px solid #f1f5f9":"none"}}>
            <div style={{fontSize:10,color:"#94a3b8",fontWeight:600,textTransform:"uppercase"}}>{dayLabels[d.getDay()]}</div>
            <div style={{fontSize:mob?16:20,fontWeight:700,width:mob?30:36,height:mob?30:36,margin:"3px auto 0",display:"flex",alignItems:"center",justifyContent:"center",borderRadius:"50%",background:isT?"#4285f4":"transparent",color:isT?"#fff":"#334155",fontFamily:"'Outfit',sans-serif"}}>{d.getDate()}</div>
          </div>;
        })}
      </div>
      <div style={{maxHeight:mob?420:540,overflowY:"auto",position:"relative"}}>
        {Array.from({length:18},(_,i)=>i+5).map(hr=>(
          <div key={hr} style={{display:"grid",gridTemplateColumns:`54px repeat(7,1fr)`,minHeight:48,position:"relative"}}>
            <div style={{fontSize:11,color:"#94a3b8",padding:"2px 8px 0 0",textAlign:"right",borderRight:"1px solid #f1f5f9",borderBottom:"1px solid #f8fafc",fontFamily:"'JetBrains Mono',monospace",fontWeight:400}}>{pad(hr)}:00</div>
            {week.map((d,di)=>{
              const evs=evsFor(d).filter(e=>e.datetime.getHours()===hr);
              const isNow=fmtD(d)===today&&Math.floor(nowHr)===hr;
              return <div key={di} onClick={()=>{const nd=new Date(d);nd.setHours(hr,0);onSlotClick(nd);}} style={{
                borderRight:di<6?"1px solid #f1f5f9":"none",borderBottom:"1px solid #f8fafc",
                padding:2,cursor:"pointer",position:"relative",
                background:isNow?"#eff6ff":"transparent"
              }}>
                {evs.map(ev=>{
                  const tp=TYPES[ev.type]||TYPES.personal,pr=PRIORITY[ev.priority||"media"];
                  return <div key={ev.id} onClick={e=>{e.stopPropagation();onEventClick(ev);}} style={{
                    fontSize:10,padding:"3px 5px",borderRadius:5,
                    background:tp.accent+"18",borderLeft:`2.5px solid ${pr.color}`,
                    color:"#334155",fontWeight:500,marginBottom:1,cursor:"pointer",
                    overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"
                  }}>{tp.icon} {mob?"":ev.title}</div>;
                })}
              </div>;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════
// DAY VIEW
// ═══════════════════════════════════════════
function DayView({date,events,clock,onSlotClick,onEventClick}){
  const nowHr=clock.getHours()+clock.getMinutes()/60;
  const isToday=fmtD(date)===fmtD(new Date());
  return(
    <div style={{padding:0}}>
      <div style={{padding:"14px 16px",borderBottom:"1px solid #e2e8f0",background:"#f8fafc"}}>
        <span style={{fontSize:16,fontWeight:700,color:"#334155",fontFamily:"'Outfit',sans-serif"}}>{DAYS_F[date.getDay()]}, {date.getDate()} de {MONTHS[date.getMonth()]}</span>
        <span style={{marginLeft:10,fontSize:12,color:"#94a3b8"}}>{events.length} evento{events.length!==1?"s":""}</span>
      </div>
      <div style={{maxHeight:540,overflowY:"auto"}}>
        {Array.from({length:18},(_,i)=>i+5).map(hr=>{
          const hrEvs=events.filter(e=>e.datetime.getHours()===hr);
          const isNow=isToday&&Math.floor(nowHr)===hr;
          return(
            <div key={hr} onClick={()=>{const nd=new Date(date);nd.setHours(hr,0);onSlotClick(nd);}} style={{
              display:"grid",gridTemplateColumns:"60px 1fr",minHeight:52,
              borderBottom:"1px solid #f1f5f9",cursor:"pointer",
              background:isNow?"#eff6ff":"transparent"
            }}>
              <div style={{fontSize:12,color:"#94a3b8",padding:"8px 10px 0 0",textAlign:"right",fontFamily:"'JetBrains Mono',monospace",borderRight:"1px solid #f1f5f9"}}>{pad(hr)}:00</div>
              <div style={{padding:"4px 8px"}}>
                {hrEvs.map(ev=>{
                  const tp=TYPES[ev.type]||TYPES.personal,pr=PRIORITY[ev.priority||"media"];
                  return <div key={ev.id} onClick={e=>{e.stopPropagation();onEventClick(ev);}} style={{
                    padding:"8px 12px",borderRadius:8,marginBottom:4,cursor:"pointer",
                    background:tp.accent+"10",borderLeft:`3px solid ${pr.color}`,
                  }}>
                    <div style={{fontSize:13,fontWeight:600,color:"#1e293b"}}>{tp.icon} {ev.title}</div>
                    <div style={{fontSize:11,color:"#64748b",marginTop:2}}>{fmtT(ev.datetime)} · <span style={{color:pr.color,fontWeight:600}}>{pr.label}</span></div>
                    {ev.description&&<div style={{fontSize:11,color:"#94a3b8",marginTop:2}}>{ev.description}</div>}
                  </div>;
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════
// ALARM BANNER
// ═══════════════════════════════════════════
function AlarmBanner({alarm,mob,onRepeat,onDismiss}){
  const pr=PRIORITY[alarm.priority||"media"];
  const tp=TYPES[alarm.event.type]||TYPES.personal;
  const isUrgent=alarm.soundType==="urgent";
  return(
    <div style={{position:"fixed",top:0,left:0,right:0,zIndex:2000,padding:mob?"0 8px":"0 16px",animation:"pulse .9s ease infinite"}}>
      <div style={{
        maxWidth:560,margin:"14px auto",borderRadius:14,padding:mob?"16px":"18px 22px",
        background:isUrgent?"linear-gradient(135deg,#dc2626,#b91c1c)":"linear-gradient(135deg,"+tp.accent+","+tp.accent+"dd)",
        boxShadow:isUrgent?"0 8px 40px rgba(220,38,38,.45)":"0 8px 32px rgba(0,0,0,.2)",
        border:"1px solid rgba(255,255,255,.2)",color:"#fff"
      }}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
          <div style={{flex:1,minWidth:160}}>
            <div style={{fontSize:11,fontWeight:700,opacity:.85,textTransform:"uppercase",letterSpacing:1}}>
              {isUrgent?"🚨 ¡ALARMA!":"⏰ RECORDATORIO"} · Prioridad {pr.label}
            </div>
            <div style={{fontSize:mob?18:22,fontWeight:700,marginTop:4,fontFamily:"'Outfit',sans-serif"}}>{tp.icon} {alarm.event.title}</div>
            <div style={{fontSize:13,marginTop:4,opacity:.9}}>{alarm.label} — {fmtT(alarm.event.datetime)}</div>
          </div>
          <div style={{display:"flex",gap:8}}>
            <button onClick={onRepeat} style={{background:"rgba(255,255,255,.2)",border:"1px solid rgba(255,255,255,.3)",color:"#fff",padding:"8px 14px",borderRadius:8,cursor:"pointer",fontSize:15}}>🔊</button>
            <button onClick={onDismiss} style={{background:"#fff",border:"none",color:"#1e293b",padding:"8px 18px",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:700}}>✓ OK</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════
// EVENT MODAL
// ═══════════════════════════════════════════
function EventModal({date,event,mob,onClose,onSave,onDelete}){
  const def=roundNext15();
  const[title,setTitle]=useState(event?.title||"");
  const[type,setType]=useState(event?.type||"reunion");
  const[priority,setPriority]=useState(event?.priority||"media");
  const[dateStr,setDateStr]=useState(event?fmtD(event.datetime):fmtD(date||new Date()));
  const[timeStr,setTimeStr]=useState(event?fmtTI(event.datetime):fmtTI(def));
  const[desc,setDesc]=useState(event?.description||"");
  const[loc,setLoc]=useState(event?.location||"");

  const save=()=>{
    if(!title.trim())return;
    const[yy,mm,dd]=dateStr.split("-").map(Number);
    const[hh,mn]=timeStr.split(":").map(Number);
    onSave({title:title.trim(),type,priority,datetime:new Date(yy,mm-1,dd,hh,mn),description:desc,location:loc});
  };

  return(
    <>
      <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(15,23,42,.45)",zIndex:900,backdropFilter:"blur(4px)",animation:"fadeIn .2s ease"}}/>
      <div style={{
        position:"fixed",top:"50%",left:"50%",transform:"translate(-50%,-50%)",
        width:mob?"95vw":"min(500px,92vw)",maxHeight:"92vh",overflowY:"auto",
        background:"#fff",borderRadius:16,padding:mob?20:28,
        zIndex:901,boxShadow:"0 24px 64px rgba(15,23,42,.18)",
        animation:"scaleIn .2s ease"
      }}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20}}>
          <h2 style={{fontSize:mob?18:22,fontWeight:700,color:"#0f172a",fontFamily:"'Outfit',sans-serif"}}>{event?"Editar":"Nuevo"} Evento</h2>
          <button onClick={onClose} style={{background:"#f1f5f9",border:"none",width:32,height:32,borderRadius:8,color:"#64748b",fontSize:18,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
        </div>

        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {/* Title */}
          <input value={title} onChange={e=>setTitle(e.target.value)} placeholder="¿Qué tienes programado?" style={modalInput} autoFocus/>

          {/* Type */}
          <div>
            <label style={modalLabel}>Tipo de evento</label>
            <div style={{display:"grid",gridTemplateColumns:`repeat(${mob?3:5},1fr)`,gap:6}}>
              {Object.entries(TYPES).map(([k,v])=>(
                <button key={k} onClick={()=>setType(k)} style={{
                  padding:"8px 4px",borderRadius:8,cursor:"pointer",fontSize:11,fontWeight:600,
                  border:type===k?`2px solid ${v.accent}`:"2px solid #e2e8f0",
                  background:type===k?v.accent+"0d":"#fff",color:type===k?v.accent:"#64748b",
                  transition:"all .15s",lineHeight:1.3
                }}>{v.icon}<br/>{v.label}</button>
              ))}
            </div>
          </div>

          {/* Priority */}
          <div>
            <label style={modalLabel}>Prioridad (define cuándo te avisamos)</label>
            <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8}}>
              {Object.entries(PRIORITY).map(([k,v])=>(
                <button key={k} onClick={()=>setPriority(k)} style={{
                  padding:"10px 6px",borderRadius:10,cursor:"pointer",
                  border:priority===k?`2px solid ${v.color}`:"2px solid #e2e8f0",
                  background:priority===k?v.bg:"#fff",textAlign:"center",
                  transition:"all .15s"
                }}>
                  <div style={{fontSize:18}}>{v.badge}</div>
                  <div style={{fontSize:12,fontWeight:700,color:v.color,marginTop:2}}>{v.label}</div>
                  <div style={{fontSize:9,color:"#94a3b8",marginTop:2}}>
                    {k==="alta"?"1 día, 5h, 1h, 15m":k==="media"?"1 día, 5h, 1h, 15m":"5h, 1h, 15m"}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Date + Time */}
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
            <div>
              <label style={modalLabel}>📅 Fecha</label>
              <input type="date" value={dateStr} onChange={e=>setDateStr(e.target.value)} style={modalInput}/>
            </div>
            <div>
              <label style={modalLabel}>🕐 Hora</label>
              <input type="time" value={timeStr} onChange={e=>setTimeStr(e.target.value)} style={modalInput}/>
            </div>
          </div>

          {/* Current time hint */}
          <div style={{background:"#f0f9ff",borderRadius:8,padding:"8px 12px",display:"flex",alignItems:"center",gap:8}}>
            <span style={{fontSize:14}}>🕐</span>
            <span style={{fontSize:12,color:"#0369a1"}}>Ahora: {fmtT(new Date())} — {new Date().toLocaleDateString("es",{weekday:"long",day:"numeric",month:"long"})}</span>
          </div>

          {/* Location */}
          <div>
            <label style={modalLabel}>📍 Ubicación (opcional)</label>
            <input value={loc} onChange={e=>setLoc(e.target.value)} placeholder="Aula, edificio, link de Zoom..." style={modalInput}/>
          </div>

          {/* Description */}
          <div>
            <label style={modalLabel}>📝 Notas (opcional)</label>
            <textarea value={desc} onChange={e=>setDesc(e.target.value)} placeholder="Temas, materiales, instrucciones..." style={{...modalInput,minHeight:60,resize:"vertical"}}/>
          </div>

          {/* Actions */}
          <div style={{display:"flex",gap:8,marginTop:4}}>
            {onDelete&&<button onClick={onDelete} style={{padding:"12px 16px",borderRadius:10,cursor:"pointer",fontSize:13,fontWeight:600,background:"#fef2f2",border:"1px solid #fecaca",color:"#dc2626"}}>🗑 Eliminar</button>}
            <button onClick={save} style={{flex:1,background:"#4285f4",border:"none",color:"#fff",padding:"12px 20px",borderRadius:10,cursor:"pointer",fontSize:15,fontWeight:700,fontFamily:"'Outfit',sans-serif",boxShadow:"0 2px 12px rgba(66,133,244,.3)",transition:"background .15s"}}>
              {event?"Guardar cambios":"Crear evento"} ✓
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

const modalInput={width:"100%",padding:"10px 14px",borderRadius:10,fontSize:14,background:"#f8fafc",border:"1.5px solid #e2e8f0",color:"#0f172a",outline:"none",fontFamily:"'Outfit',sans-serif",transition:"border .15s"};
const modalLabel={fontSize:12,fontWeight:600,color:"#64748b",marginBottom:4,display:"block",fontFamily:"'Outfit',sans-serif"};

function roundNext15(){const d=new Date();d.setMinutes(d.getMinutes()+(15-d.getMinutes()%15),0,0);return d;}

// ═══════════════════════════════════════════
// STYLES
// ═══════════════════════════════════════════
const styles={
  root:{minHeight:"100vh",background:"#f8fafc",fontFamily:"'Outfit',sans-serif",color:"#334155"},
  container:{maxWidth:1280,margin:"0 auto"},
  header:{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"16px 0",borderBottom:"1px solid #e2e8f0",marginBottom:16},
  title:{fontSize:22,fontWeight:800,color:"#0f172a",letterSpacing:"-.5px",lineHeight:1},
  clockText:{fontSize:13,color:"#64748b",fontWeight:400},
  clockBadge:{fontSize:12,fontWeight:600,color:"#4285f4",background:"#eff6ff",padding:"3px 8px",borderRadius:6,fontFamily:"'JetBrains Mono',monospace"},
  searchInput:{padding:"8px 14px",borderRadius:8,border:"1.5px solid #e2e8f0",background:"#fff",fontSize:13,color:"#334155",outline:"none",width:180,fontFamily:"'Outfit',sans-serif"},
  searchDrop:{position:"absolute",top:"100%",left:0,right:0,background:"#fff",borderRadius:10,boxShadow:"0 8px 32px rgba(0,0,0,.12)",border:"1px solid #e2e8f0",zIndex:100,marginTop:4,overflow:"hidden"},
  searchItem:{padding:"10px 12px",cursor:"pointer",fontSize:12,display:"flex",alignItems:"center",gap:6,borderBottom:"1px solid #f1f5f9"},
  notifBtn:{background:"#fff",border:"1.5px solid #e2e8f0",color:"#334155",padding:"8px 14px",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:500,display:"flex",alignItems:"center",gap:6},
  notifActive:{fontSize:11,color:"#16a34a",background:"#f0fdf4",border:"1px solid #bbf7d0",padding:"6px 12px",borderRadius:8,fontWeight:600},
  menuBtn:{background:"#fff",border:"1.5px solid #e2e8f0",color:"#334155",padding:"8px 12px",borderRadius:8,cursor:"pointer",fontSize:16},
  newBtn:{background:"#4285f4",border:"none",color:"#fff",padding:"8px 18px",borderRadius:10,cursor:"pointer",fontSize:14,fontWeight:600,display:"flex",alignItems:"center",gap:6,boxShadow:"0 2px 8px rgba(66,133,244,.25)"},
  nav:{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:16,flexWrap:"wrap",gap:8},
  navArrow:{background:"#fff",border:"1.5px solid #e2e8f0",color:"#475569",width:34,height:34,borderRadius:8,cursor:"pointer",fontSize:18,display:"flex",alignItems:"center",justifyContent:"center"},
  monthTitle:{fontWeight:700,color:"#0f172a",textAlign:"center",letterSpacing:"-.3px",fontFamily:"'Outfit',sans-serif"},
  todayBtn:{background:"#fff",border:"1.5px solid #4285f4",color:"#4285f4",padding:"6px 14px",borderRadius:8,cursor:"pointer",fontSize:12,fontWeight:600,marginLeft:4},
  viewToggle:{display:"flex",gap:2,background:"#f1f5f9",borderRadius:8,padding:2},
  viewBtn:{border:"none",padding:"7px 16px",borderRadius:6,cursor:"pointer",fontSize:12,fontWeight:500,background:"transparent",color:"#64748b",transition:"all .15s"},
  viewBtnActive:{background:"#fff",color:"#0f172a",fontWeight:600,boxShadow:"0 1px 3px rgba(0,0,0,.08)"},
  calCard:{background:"#fff",borderRadius:14,border:"1px solid #e2e8f0",overflow:"hidden",boxShadow:"0 1px 3px rgba(0,0,0,.04)"},
  sidebar:{display:"flex",flexDirection:"column",gap:14},
  sidebarMob:{position:"fixed",top:0,right:0,bottom:0,width:"88vw",maxWidth:340,background:"#fff",zIndex:1500,padding:20,overflowY:"auto",boxShadow:"-8px 0 40px rgba(0,0,0,.15)",animation:"slideRight .25s ease"},
  overlay:{position:"fixed",inset:0,background:"rgba(15,23,42,.3)",zIndex:1499},
  sideCard:{background:"#fff",borderRadius:12,border:"1px solid #e2e8f0",padding:14,boxShadow:"0 1px 2px rgba(0,0,0,.03)"},
  sideTitle:{fontSize:13,fontWeight:700,color:"#334155",marginBottom:10},
  sideEvent:{padding:"8px 10px",borderRadius:8,cursor:"pointer",marginBottom:6,background:"#f8fafc",transition:"background .15s"},
  toast:{position:"fixed",top:16,left:"50%",transform:"translateX(-50%)",zIndex:3000,color:"#fff",padding:"10px 24px",borderRadius:10,fontSize:14,fontWeight:600,boxShadow:"0 4px 20px rgba(0,0,0,.2)",animation:"toastIn .3s ease",fontFamily:"'Outfit',sans-serif"},
};