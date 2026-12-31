
import React,{useEffect,useMemo,useRef,useState} from "react";
import{createRoot}from"react-dom/client";
import L from"leaflet";
import"leaflet/dist/leaflet.css";
import"./style.css";

const API="/api";

async function get(path){
  const r=await fetch(API+path);
  if(!r.ok){
    let d={};
    try{d=await r.json()}catch{}
    throw Error(d.error||`API ${r.status}`);
  }
  return r.json();
}

function normalizeLines(d){
  return(d.lines||[]).map(x=>({
    ...x,
    id:x.id??x.route_id,
    name:String(x.name??x.number??x.route_short_name??"—"),
    type:String(x.type??x.route_type??"").toUpperCase(),
    color:x.color||"#2878d0"
  })).filter(x=>x.id!=null);
}

// GTFS-Realtime transmite viteza în metri/secundă.
function formatSpeed(speed){
  if(speed===null||speed===undefined||speed===""){
    return "Viteză indisponibilă";
  }

  const value=Number(speed);

  if(!Number.isFinite(value)||value<0){
    return "Viteză indisponibilă";
  }

  return `${(value*3.6).toFixed(1).replace(".",",")} km/h`;
}

// Cele trei stări ale vehiculului.
function getBusStopStatus(bus,stops){
  const speed=Number(bus.speed);

  if(
    bus.speed===null||
    bus.speed===undefined||
    bus.speed===""||
    !Number.isFinite(speed)
  ){
    return "⚪ STATUS INDISPONIBIL";
  }

  // Vehiculul se deplasează.
  if(speed>0.3){
    return "🔵 ÎN DEPLASARE";
  }

  const busLat=Number(bus.lat);
  const busLng=Number(bus.lng??bus.lon);

  if(!Number.isFinite(busLat)||!Number.isFinite(busLng)){
    return "🟡 OPRIT · POZIȚIE INDISPONIBILĂ";
  }

  let nearestStop=null;
  let minDistance=Infinity;

  for(const stop of stops||[]){
    const lat=Number(stop.lat);
    const lng=Number(stop.lng??stop.lon);

    if(!Number.isFinite(lat)||!Number.isFinite(lng)){
      continue;
    }

    const distance=L.latLng(busLat,busLng).distanceTo(
      L.latLng(lat,lng)
    );

    if(distance<minDistance){
      minDistance=distance;
      nearestStop=stop;
    }
  }

  // Vehicul oprit în apropierea unei stații.
  if(nearestStop&&minDistance<=80){
    const name=String(nearestStop.name||"Necunoscută")
      .replace(/[<>]/g,"");

    return `🟢 OPRIT LA STAȚIA ${name}`;
  }

  // Vehicul oprit în afara stațiilor.
  return "🔵 ÎN DEPLASARE";
}

function MapView({stops,shape,vehicles,regional,onSelectStop}){
  const mapRef=useRef(null);
  const vehicleLayer=useRef(null);
  const vehicleMarkers=useRef(new Map());
  const animationRef=useRef(null);

  useEffect(()=>{
    const map=L.map("map").setView([44.4268,26.1025],12);
    mapRef.current=map;

    L.tileLayer(
      "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      {attribution:"&copy; OpenStreetMap"}
    ).addTo(map);

    const markers=[];

    stops.forEach(s=>{
      const lat=Number(s.lat);
      const lon=Number(s.lng??s.lon);

      if(Number.isFinite(lat)&&Number.isFinite(lon)){
        const m=L.circleMarker([lat,lon],{
          radius:6,
          color:"#155ca5",
          fillColor:"#fff",
          fillOpacity:1,
          weight:3
        })
        .bindTooltip(
          String(s.name||"Stație").replace(/[<>]/g,""),
          {direction:"top"}
        )
        .on("click",()=>onSelectStop?.(s))
        .addTo(map);

        markers.push(m);
      }
    });

    const coords=(shape||[])
      .map(s=>[
        Number(s.lat),
        Number(s.lng??s.lon)
      ])
      .filter(p=>Number.isFinite(p[0])&&Number.isFinite(p[1]));

    if(coords.length>1){
      L.polyline(coords,{
        color:"#2878d0",
        weight:5,
        opacity:.8
      }).addTo(map);
    }

    if(markers.length){
      map.fitBounds(
        L.featureGroup(markers).getBounds().pad(.15)
      );
    }

    vehicleLayer.current=L.layerGroup().addTo(map);

    return()=>{
      if(animationRef.current){
        cancelAnimationFrame(animationRef.current);
      }

      vehicleMarkers.current.clear();
      map.remove();
      mapRef.current=null;
      vehicleLayer.current=null;
    };
  },[stops,shape,onSelectStop]);

  useEffect(()=>{
    if(!vehicleLayer.current)return;

    const layer=vehicleLayer.current;
    const known=vehicleMarkers.current;
    const now=performance.now();

    const incoming=new Set(
      (vehicles||[]).map(v=>String(v.id))
    );

    for(const [id,item] of known){
      if(!incoming.has(id)){
        layer.removeLayer(item.marker);
        known.delete(id);
      }
    }

    (vehicles||[]).forEach(v=>{
      const lat=Number(v.lat);
      const lng=Number(v.lng??v.lon);

      if(!Number.isFinite(lat)||!Number.isFinite(lng)){
        return;
      }

      const id=String(v.id);
      const target=L.latLng(lat,lng);
      const item=known.get(id);

      const status=getBusStopStatus(v,stops);
      const speedText=formatSpeed(v.speed);

      const popupContent=`
        <div style="min-width:190px">
          <b style="font-size:15px">🚌 Vehicul în timp real</b>
          <br>
          <span>${String(v.label||v.id||"Autobuz STB").replace(/[<>]/g,"")}</span>
          <hr style="margin:7px 0">
          <div style="font-size:14px">
            <b>⚡ Viteză:</b> ${speedText}
          </div>
          <div style="font-size:13px;margin-top:8px">
            <b>${status}</b>
          </div>
        </div>
      `;

      if(!item){
        const icon=L.divIcon({
          className:regional
            ?"bus-marker regional-bus-marker"
            :"bus-marker",
          html:regional
            ?'<img src="/regional-bus.webp" alt="Autobuz regional"/>'
            :'<span class="busEmoji" role="img" aria-label="Autobuz STB">🚌</span>',
          iconSize:regional?[76,54]:[46,46],
          iconAnchor:regional?[38,27]:[23,23]
        });

        const marker=L.marker(target,{icon})
          .bindPopup(popupContent)
          .addTo(layer);

        known.set(id,{
          marker,
          from:target,
          to:target,
          start:now
        });
      }else{
        const current=item.marker.getLatLng();

        item.from=current;
        item.to=target;
        item.start=now;

        item.marker.setPopupContent(popupContent);
      }
    });

    if(animationRef.current){
      cancelAnimationFrame(animationRef.current);
    }

    const animate=()=>{
      let active=false;
      const t=performance.now();

      for(const item of known.values()){
        const p=Math.min(1,(t-item.start)/11000);
        const eased=p*p*(3-2*p);

        item.marker.setLatLng([
          item.from.lat+(item.to.lat-item.from.lat)*eased,
          item.from.lng+(item.to.lng-item.from.lng)*eased
        ]);

        if(p<1)active=true;
      }

      if(active){
        animationRef.current=requestAnimationFrame(animate);
      }
    };

    animationRef.current=requestAnimationFrame(animate);
  },[vehicles,regional,stops]);

  return <div id="map"/>;
}

function App(){
  const[lines,setLines]=useState([]);
  const[query,setQuery]=useState("");
  const[kind,setKind]=useState("ALL");
  const[selected,setSelected]=useState(null);
  const[directions,setDirections]=useState([]);
  const[directionId,setDirectionId]=useState("");
  const[loading,setLoading]=useState(false);
  const[error,setError]=useState("");
  const[rtError,setRtError]=useState("");
  const[vehicles,setVehicles]=useState([]);
  const[updates,setUpdates]=useState([]);
  const[lastUpdate,setLastUpdate]=useState("");
  const[place,setPlace]=useState("");
  const[places,setPlaces]=useState([]);
  const[selectedStop,setSelectedStop]=useState(null);
  const[stopArrivals,setStopArrivals]=useState([]);
  const[stopLoading,setStopLoading]=useState(false);
  const[stopError,setStopError]=useState("");

  useEffect(()=>{
    get("/lines")
      .then(d=>setLines(normalizeLines(d)))
      .catch(e=>setError(e.message));
  },[]);

  const direction=directions.find(
    d=>String(d.direction)===directionId
  );

  const stops=direction?.stops||[];
  const shape=direction?.shape||[];

  async function choose(line){
    setSelected(line);
    setDirections([]);
    setDirectionId("");
    setVehicles([]);
    setUpdates([]);
    setError("");
    setLoading(true);

    try{
      const d=await get(
        `/lines/${encodeURIComponent(line.id)}/stops`
      );

      const dirs=(d.directions||[]).map(x=>({
        ...x,
        stops:x.stops||[]
      }));

      setDirections(dirs);

      if(dirs.length){
        setDirectionId(String(dirs[0].direction));
      }else{
        setError("Nu există sensuri pentru această linie.");
      }
    }catch(e){
      setError(e.message);
    }finally{
      setLoading(false);
    }
  }

  useEffect(()=>{
    if(!selected||!directionId)return;

    let active=true;

    const refresh=async()=>{
      try{
        const d=await get(
          `/realtime?routeId=${encodeURIComponent(selected.id)}&directionId=${encodeURIComponent(directionId)}`
        );

        if(!active)return;

        setVehicles(d.vehicles||[]);
        setUpdates(d.updates||[]);
        setLastUpdate(d.fetchedAt||"");
        setRtError("");
      }catch(e){
        if(active)setRtError(e.message);
      }
    };

    refresh();

    const id=setInterval(refresh,12000);

    return()=>{
      active=false;
      clearInterval(id);
    };
  },[selected,directionId]);

  useEffect(()=>{
    if(!selectedStop?.id){
      setStopArrivals([]);
      return;
    }

    let active=true;

    const refresh=async()=>{
      setStopLoading(true);

      try{
        const d=await get(
          `/stops/${encodeURIComponent(selectedStop.id)}/arrivals`
        );

        if(active){
          setStopArrivals(d.arrivals||[]);
          setStopError(d.message||"");
        }
      }catch(e){
        if(active){
          setStopArrivals([]);
          setStopError(e.message);
        }
      }finally{
        if(active)setStopLoading(false);
      }
    };

    refresh();

    const id=setInterval(refresh,12000);

    return()=>{
      active=false;
      clearInterval(id);
    };
  },[selectedStop?.id]);

  const filtered=useMemo(
    ()=>lines.filter(l=>
      (kind==="ALL"||l.type.includes(kind))&&
      l.name.toLowerCase().includes(query.toLowerCase())
    ),
    [lines,kind,query]
  );

  async function searchPlaces(v){
    setPlace(v);

    if(v.trim().length<2){
      setPlaces([]);
      return;
    }

    try{
      const d=await get(`/stops/search?q=${encodeURIComponent(v)}`);
      setPlaces(d.stops||[]);
    }catch{
      setPlaces([]);
    }
  }

  function close(){
    setSelected(null);
    setDirections([]);
    setDirectionId("");
    setVehicles([]);
    setUpdates([]);
  }

  function realtimeForStop(stop){
    const matches=updates.filter(
      u=>String(u.stopId)===String(stop.id)&&u.arrival
    );

    if(!matches.length)return [];

    return matches.map(u=>{
      const t=typeof u.arrival==="number"
        ?new Date(u.arrival*1000)
        :new Date(u.arrival);

      const mins=Math.max(
        0,
        Math.round((t-Date.now())/60000)
      );

      return{
        time:t.toLocaleTimeString("ro-RO",{
          hour:"2-digit",
          minute:"2-digit"
        }),
        mins
      };
    }).sort((a,b)=>a.mins-b.mins);
  }

  return <div className="app">
    <div className="snowLayer" aria-hidden="true">
      {Array.from({length:34},(_,i)=>
        <span
          key={i}
          style={{
            left:`${(i*37)%100}%`,
            animationDelay:`-${(i%13)*1.7}s`,
            animationDuration:`${9+(i%7)*2}s`,
            opacity:.25+(i%5)*.1,
            fontSize:`${5+(i%4)*2}px`
          }}
        >❄</span>
      )}
    </div>

    <header>
      <div className="brand">
        <img className="brandLogo" src="/logo-stb.png" alt="STB Navigator"/>
        <div>
          <b>STB Navigator</b>
          <small>București · Ilfov</small>
        </div>
      </div>
      <div className="status">
        <i className="liveDot"/> GTFS-RT · actualizare la 12 secunde
      </div>
    </header>

    <main>
      <aside>
        <div className="search">
          <input
            value={query}
            onChange={e=>setQuery(e.target.value)}
            placeholder="Caută linie (ex. 336, 41, 5)"
          />
          <div className="filters">
            {["ALL","BUS","TRAM","TROL","METRO"].map(k=>
              <button
                className={kind===k?"active":""}
                onClick={()=>setKind(k)}
                key={k}
              >
                {k==="ALL"?"Toate":
                 k==="BUS"?"Autobuze":
                 k==="TRAM"?"Tramvaie":
                 k==="TROL"?"Troleibuze":"Metrou"}
              </button>
            )}
          </div>
        </div>

        <div className="count">{filtered.length} linii găsite</div>
        {error&&<div className="error">{error}</div>}

        <div className="lines">
          {filtered.map(l=>
            <button
              className={"line "+(selected?.id===l.id?"chosen":"")}
              key={l.id}
              onClick={()=>choose(l)}
            >
              <span className="lineNo" style={{background:l.color}}>
                {l.name}
              </span>
              <span className="lineType">{l.type}</span>
              <span>›</span>
            </button>
          )}
        </div>

        <div className="placeSearch">
          <b>Caută o stație</b>
          <input
            value={place}
            onChange={e=>searchPlaces(e.target.value)}
            placeholder="Ex. Piața Victoriei"
          />
          {places.map((p,i)=>
            <button
              className="place"
              key={p.id||i}
              onClick={()=>setSelectedStop(p)}
            >
              {p.name}<span>Vezi sosiri ›</span>
            </button>
          )}
        </div>
      </aside>

      <section className="mapArea">
        <MapView
          stops={stops}
          shape={shape}
          vehicles={vehicles}
          onSelectStop={setSelectedStop}
          regional={/^[4-6]\d{2}$/.test(String(selected?.name||""))}
        />

        <div className="detail">
          {selected?
            <>
              <b>Linia {selected.name}</b>
              <span>
                {loading?"Se încarcă sensurile…":
                `${stops.length} stații pe sensul ales`}
              </span>
              <button onClick={close}>Închide</button>
            </>:
            <span>Selectează o linie pentru a vedea traseul și vehiculele.</span>
          }
        </div>

        {selected&&!loading&&directions.length>0&&
          <div className="stationPanel">
            <div className="panelHead">
              <b>Linia {selected.name}</b>
              <span>{vehicles.length} vehicule live</span>
            </div>

            <label className="directionLabel">
              Alege sensul de circulație
            </label>

            <select
              className="directionSelect"
              value={directionId}
              onChange={e=>setDirectionId(e.target.value)}
            >
              {directions.map((d,i)=>
                <option value={String(d.direction)} key={d.direction}>
                  Sens {d.direction} {d.headsign?`· ${d.headsign}`:`· ${i+1}`}
                </option>
              )}
            </select>

            <div className="liveStatus">
              {rtError?
                <span className="offline">{rtError}</span>:
                <>
                  <i className="liveDot"/>
                  În timp real
                  {lastUpdate?
                    ` · ${new Date(lastUpdate).toLocaleTimeString("ro-RO")}`:
                    " · se conectează…"}
                </>
              }
            </div>

            <ol className="stationList">
              {stops.map((s,j)=>{
                const real=realtimeForStop(s);

                return <li key={`${s.id}-${j}`}>
                  <button
                    className="stationTap"
                    onClick={()=>setSelectedStop(s)}
                  >
                    <span className="stationDot"/>
                    <span className="stationText">
                      <b>{s.name||"Stație fără nume"}</b>
                      <small>
                        {real.length?
                          `Următoarea sosire: ${real[0].mins===0?"acum":real[0].mins+" min"}`:
                          [s.arrival&&`Program ${s.arrival}`,
                           s.departure&&`Plecare ${s.departure}`]
                            .filter(Boolean).join(" · ")||`Stația ${j+1}`}
                      </small>
                    </span>
                    <span className="seq">Detalii ›</span>
                  </button>
                </li>;
              })}
            </ol>
          </div>
        }

        {selectedStop&&
          <div className="stopDetail">
            <button
              className="stopClose"
              onClick={()=>setSelectedStop(null)}
              aria-label="Închide"
            >×</button>

            <div className="stopEyebrow">STAȚIE · SOSIRI LIVE</div>
            <h2>{selectedStop.name}</h2>

            <p className="stopHint">
              {stopLoading?
                "Se actualizează sosirile…":
                "Sosiri INFO STB sau orar GTFS · actualizare automată la 12 secunde"}
            </p>

            {stopError&&<div className="noArrival">{stopError}</div>}

            {stopArrivals.length?
              <div className="arrivalList">
                {stopArrivals.map((a,i)=>
                  <div className="arrivalRow" key={`${a.tripId}-${i}`}>
                    <span><b>Linia {a.line}</b></span>
                    <strong>{a.mins<=0?"Acum":`${a.mins} min`}</strong>
                    <small>
                      {a.time?`Sosire estimată ${a.time}`:"Sosire estimată indisponibilă"}
                      {" · "}
                      {a.headsign||a.direction||"Sens necunoscut"}{" · "}{a.source||"orar"}
                    </small>
                  </div>
                )}
              </div>:
              !stopLoading&&!stopError?
                <div className="noArrival">
                  Momentan nu există estimări live raportate pentru această stație. Verifică din nou în câteva secunde.
                </div>:
                null
            }
          </div>
        }
      </section>
    </main>

    <footer>
      Date sursă: TPBI (Transport Public București-Ilfov) · GTFS + GTFS Realtime. Harta © OpenStreetMap.
    </footer>
  </div>;
}

createRoot(document.getElementById("root")).render(<App/>);
