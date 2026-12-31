import express from "express";
import AdmZip from "adm-zip";
import { parse } from "csv-parse/sync";
import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app=express(), PORT=process.env.PORT||3000;
const FEED_URL="https://gtfs.tpbi.ro/regional/BUCHAREST-REGION.zip";
const RT_URLS={
  vehicles:"https://gtfs.tpbi.ro/api/gtfs-rt/vehiclePositions",
  updates:"https://gtfs.tpbi.ro/api/gtfs-rt/tripUpdates",
  alerts:"https://gtfs.tpbi.ro/api/gtfs-rt/serviceAlerts"
};
let cache=null,loadedAt=0,loading=null,rtCache=null,rtLoadedAt=0,rtLoading=null;
const TTL=6*60*60*1000,RT_TTL=12*1000;
function csv(zip,name){const e=zip.getEntry(name);return e?parse(e.getData().toString("utf8").replace(/^\uFEFF/,""),{columns:true,skip_empty_lines:true,relax_quotes:true}):[];}
async function loadFeed(force=false){
 if(cache&&!force&&Date.now()-loadedAt<TTL)return cache;if(loading)return loading;
 loading=(async()=>{const r=await fetch(FEED_URL,{headers:{"User-Agent":"STB-Navigator/1.0"}});if(!r.ok)throw Error(`GTFS HTTP ${r.status}`);
 const zip=new AdmZip(Buffer.from(await r.arrayBuffer()));const data={routes:csv(zip,"routes.txt"),trips:csv(zip,"trips.txt"),stops:csv(zip,"stops.txt"),stopTimes:csv(zip,"stop_times.txt"),shapes:csv(zip,"shapes.txt"),agencies:csv(zip,"agency.txt")};cache=data;loadedAt=Date.now();return data;})();
 try{return await loading;}finally{loading=null;}
}
async function loadRealtime(force=false){
 if(rtCache&&!force&&Date.now()-rtLoadedAt<RT_TTL)return rtCache;if(rtLoading)return rtLoading;
 rtLoading=(async()=>{
   const decode=async url=>{const r=await fetch(url,{headers:{"User-Agent":"STB-Navigator/1.0"}});if(!r.ok)throw Error(`GTFS-RT HTTP ${r.status}`);return GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(await r.arrayBuffer()));};
   const [v,u,a]=await Promise.all([decode(RT_URLS.vehicles),decode(RT_URLS.updates),decode(RT_URLS.alerts)]);
   rtCache={vehicles:v.entity||[],updates:u.entity||[],alerts:a.entity||[],timestamp:Number(v.header?.timestamp||0)};rtLoadedAt=Date.now();return rtCache;
 })();try{return await rtLoading;}finally{rtLoading=null;}
}
const routeType=v=>({0:"TRAM",1:"METRO",11:"TROL"}[Number(v)]||"BUS");
app.get("/api/health",async(req,res)=>{try{const d=await loadFeed();res.json({ok:true,routes:d.routes.length,stops:d.stops.length,source:"TPBI GTFS",loadedAt:new Date(loadedAt).toISOString()});}catch(e){res.status(502).json({error:e.message});}});
app.get("/api/lines",async(req,res)=>{try{const d=await loadFeed();res.json({lines:d.routes.map(r=>({id:r.route_id,name:r.route_short_name||r.route_long_name||r.route_id,type:routeType(r.route_type),color:r.route_color?`#${r.route_color}`:"#2878d0",longName:r.route_long_name||"",agencyId:r.agency_id||""})).sort((a,b)=>a.name.localeCompare(b.name,"ro",{numeric:true}))});}catch(e){res.status(502).json({error:e.message});}});
app.get("/api/lines/:id/stops",async(req,res)=>{try{
 const d=await loadFeed(),routeId=req.params.id,trips=d.trips.filter(t=>t.route_id===routeId);if(!trips.length)return res.status(404).json({error:"Linia nu există în feedul GTFS."});
 const stopMap=new Map(d.stops.map(s=>[s.stop_id,s])),shapeMap=new Map();
 for(const s of d.shapes){if(!shapeMap.has(s.shape_id))shapeMap.set(s.shape_id,[]);shapeMap.get(s.shape_id).push({lat:+s.shape_pt_lat,lng:+s.shape_pt_lon,seq:+s.shape_pt_sequence});}
 const dirs={};for(const trip of trips){const dir=String(trip.direction_id??"0");if(!dirs[dir])dirs[dir]={direction:dir,headsign:trip.trip_headsign||"",stops:[],shape:[]};
 const times=d.stopTimes.filter(st=>st.trip_id===trip.trip_id).sort((a,b)=>+a.stop_sequence-+b.stop_sequence);
 if(times.length>dirs[dir].stops.length){dirs[dir].stops=times.map(st=>{const s=stopMap.get(st.stop_id);return s?{id:s.stop_id,name:s.stop_name,lat:+s.stop_lat,lng:+s.stop_lon,sequence:+st.stop_sequence,arrival:st.arrival_time||"",departure:st.departure_time||""}:null;}).filter(Boolean);dirs[dir].headsign=trip.trip_headsign||dirs[dir].headsign;}
 const shape=shapeMap.get(trip.shape_id)||[];if(shape.length>dirs[dir].shape.length)dirs[dir].shape=shape.sort((a,b)=>a.seq-b.seq).map(({lat,lng})=>({lat,lng}));
 }res.json({routeId,directions:Object.values(dirs)});
 }catch(e){res.status(502).json({error:e.message});}});
app.get("/api/realtime",async(req,res)=>{try{
 const routeId=String(req.query.routeId||""),directionId=req.query.directionId==null?"":String(req.query.directionId);if(!routeId)return res.status(400).json({error:"Lipsește routeId"});
 const [d,rt]=await Promise.all([loadFeed(),loadRealtime()]),tripMap=new Map(d.trips.map(t=>[t.trip_id,{routeId:t.route_id,directionId:String(t.direction_id??"0")}]));
 const matches=tripId=>{const t=tripMap.get(tripId);return t&&t.routeId===routeId&&(directionId===""||t.directionId===directionId);};
 const vehicles=rt.vehicles.map(e=>{const v=e.vehicle,p=v?.position,t=v?.trip;if(!p||!t?.tripId||!matches(t.tripId))return null;return {id:v.vehicle?.id||e.id,tripId:t.tripId,lat:Number(p.latitude),lng:Number(p.longitude),bearing:Number(p.bearing||0),speed:Number(p.speed||0),timestamp:Number(v.timestamp||rt.timestamp),label:v.vehicle?.label||""};}).filter(v=>v&&Number.isFinite(v.lat)&&Number.isFinite(v.lng));
 const updates=[];for(const e of rt.updates){const u=e.tripUpdate;if(!u?.trip?.tripId||!matches(u.trip.tripId))continue;for(const st of (u.stopTimeUpdate||[])){const epoch=Number(st.arrival?.time||st.departure?.time||0);updates.push({tripId:u.trip.tripId,stopId:st.stopId,stopSequence:Number(st.stopSequence||0),arrival:epoch?new Date(epoch*1000).toISOString():null,delay:Number(st.arrival?.delay??st.departure?.delay??0),scheduleRelationship:st.scheduleRelationship||"SCHEDULED"});}}
 res.json({vehicles,updates,alerts:rt.alerts.length,feedTimestamp:rt.timestamp?new Date(rt.timestamp*1000).toISOString():null,fetchedAt:new Date(rtLoadedAt).toISOString(),refreshSeconds:12});
 }catch(e){res.status(502).json({error:`Datele în timp real nu sunt disponibile: ${e.message}`});}});
app.get("/api/lines/:id",async(req,res)=>{try{const d=await loadFeed(),r=d.routes.find(x=>x.route_id===req.params.id);if(!r)return res.status(404).json({error:"Linie negăsită"});res.json(r);}catch(e){res.status(502).json({error:e.message});}});
app.get("/api/stops/search",async(req,res)=>{try{const d=await loadFeed(),q=String(req.query.q||"").toLocaleLowerCase("ro");res.json({stops:d.stops.filter(s=>String(s.stop_name||"").toLocaleLowerCase("ro").includes(q)).slice(0,50).map(s=>({id:s.stop_id,name:s.stop_name,lat:+s.stop_lat,lng:+s.stop_lon}))});}catch(e){res.status(502).json({error:e.message});}});
app.get("/api/refresh",async(req,res)=>{try{const d=await loadFeed(true);rtCache=null;const rt=await loadRealtime(true);res.json({ok:true,routes:d.routes.length,stops:d.stops.length,realtimeVehicles:rt.vehicles.length});}catch(e){res.status(502).json({error:e.message});}});
const __dirname=path.dirname(fileURLToPath(import.meta.url));app.use(express.static(path.join(__dirname,"dist")));app.listen(PORT,()=>console.log(`STB Navigator API server: http://localhost:${PORT}`));
