# STB Navigator – TPBI GTFS + GTFS Realtime

## Pornire pe Windows
1. Instalează Node.js LTS: https://nodejs.org/
2. Dezarhivează proiectul complet.
3. Dublu-click pe `PORNEȘTE SITE-UL.bat`.
4. La prima pornire se instalează automat pachetele necesare.

## Funcții
- Selectezi linia și apoi alegi manual sensul de circulație.
- Vezi stațiile în ordinea de pe sensul ales.
- Vehiculele care transmit poziția apar pe hartă ca autobuze live.
- Pozițiile și estimările GTFS-RT sunt reîmprospătate la 12 secunde.
- Dacă nu există date live pentru o cursă/stație, aplicația afișează programul static GTFS.

## API
- `/api/lines`
- `/api/lines/:route_id/stops`
- `/api/realtime?routeId=...&directionId=...`
- `/api/stops/search?q=...`

Feeduri oficiale TPBI:
- GTFS static: `https://gtfs.tpbi.ro/regional/BUCHAREST-REGION.zip`
- Vehicle Positions: `https://gtfs.tpbi.ro/api/gtfs-rt/vehiclePositions`
- Trip Updates: `https://gtfs.tpbi.ro/api/gtfs-rt/tripUpdates`
- Service Alerts: `https://gtfs.tpbi.ro/api/gtfs-rt/serviceAlerts`

Notă: timpul real depinde de vehiculele și cursele raportate efectiv de TPBI. Dacă un vehicul nu transmite poziția sau o stație nu are estimare GTFS-RT, aplicația nu inventează date și păstrează programul GTFS.


Pictogramă vehicule: liniile numerice 4xx–6xx folosesc fotografia autobuzului regional furnizată; celelalte linii păstrează pictograma standard. Poți schimba regula în `src/main.jsx` la prop-ul `regional` al componentei `MapView`.
