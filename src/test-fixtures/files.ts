// Fichiers d'activité FICTIFS générés pour les tests (aucune donnée réelle).
import { Encoder, Profile } from '@garmin/fitsdk';
import { gzipSync, strToU8, zipSync } from 'fflate';

/** Trace en ligne droite vers le nord, à vitesse constante (m/s), un point toutes les 5 s. */
export function points(startIso: string, km: number, speed: number) {
  const n = Math.round((km * 1000) / speed / 5);
  const t0 = Date.parse(startIso);
  return Array.from({ length: n + 1 }, (_, i) => ({ t: t0 + i * 5000, lat: 47.2 + (i * 5 * speed) / 111_195, lon: -1.55, ele: 10 + (i % 40 < 20 ? i % 20 : 20 - (i % 20)) * 0.5, hr: 140 + (i % 10), cad: 85 }));
}

export function gpx(startIso: string, km: number, speed: number, type = 'running', name = 'Footing test') {
  const pts = points(startIso, km, speed)
    .map((p) => `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon}"><ele>${p.ele}</ele><time>${new Date(p.t).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${p.hr}</gpxtpx:hr><gpxtpx:cad>${p.cad}</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><gpx creator="test" version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><metadata><time>${startIso}</time></metadata><trk><name>${name}</name>${type ? `<type>${type}</type>` : ''}<trkseg>${pts}</trkseg></trk></gpx>`;
}

export function tcx(startIso: string, km: number, speed: number, sport = 'Running') {
  const pts = points(startIso, km, speed);
  const half = Math.floor(pts.length / 2);
  const lap = (slice: typeof pts, startDist: number) => {
    const d = (slice.length - 1) * 5 * speed;
    return `<Lap StartTime="${new Date(slice[0].t).toISOString()}"><TotalTimeSeconds>${(slice.length - 1) * 5}</TotalTimeSeconds><DistanceMeters>${d}</DistanceMeters><AverageHeartRateBpm><Value>145</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>150</Value></MaximumHeartRateBpm><Track>${slice
      .map((p, i) => `<Trackpoint><Time>${new Date(p.t).toISOString()}</Time><Position><LatitudeDegrees>${p.lat}</LatitudeDegrees><LongitudeDegrees>${p.lon}</LongitudeDegrees></Position><AltitudeMeters>${p.ele}</AltitudeMeters><DistanceMeters>${startDist + i * 5 * speed}</DistanceMeters><HeartRateBpm><Value>${p.hr}</Value></HeartRateBpm></Trackpoint>`)
      .join('')}</Track></Lap>`;
  };
  return `  <?xml version="1.0" encoding="UTF-8"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="${sport}"><Id>${startIso}</Id>${lap(pts.slice(0, half + 1), 0)}${lap(pts.slice(half), half * 5 * speed)}</Activity></Activities></TrainingCenterDatabase>`;
}

export function fit(startIso: string, km: number, speed: number, sport = 'running') {
  const pts = points(startIso, km, speed);
  const e = new Encoder();
  const start = new Date(startIso);
  e.onMesg(Profile.MesgNum.FILE_ID, <any>{ manufacturer: 'development', product: 0, timeCreated: start, type: 'activity' });
  pts.forEach((p, i) => e.onMesg(Profile.MesgNum.RECORD, <any>{ timestamp: new Date(p.t), distance: i * 5 * speed, heartRate: p.hr, cadence: p.cad, altitude: p.ele }));
  const total = (pts.length - 1) * 5;
  const end = new Date(pts[pts.length - 1].t);
  e.onMesg(Profile.MesgNum.LAP, <any>{ timestamp: end, startTime: start, totalElapsedTime: total / 2, totalTimerTime: total / 2, totalDistance: (km * 1000) / 2, avgHeartRate: 144 });
  e.onMesg(Profile.MesgNum.LAP, <any>{ timestamp: end, startTime: start, totalElapsedTime: total / 2, totalTimerTime: total / 2, totalDistance: (km * 1000) / 2, avgHeartRate: 146 });
  e.onMesg(Profile.MesgNum.SESSION, <any>{ timestamp: end, startTime: start, sport, totalElapsedTime: total, totalTimerTime: total, totalDistance: km * 1000, avgHeartRate: 145, maxHeartRate: 149, avgCadence: 85, totalAscent: 42 });
  e.onMesg(Profile.MesgNum.ACTIVITY, <any>{ timestamp: end, numSessions: 1, totalTimerTime: total });
  return e.close();
}

export const STRAVA_CSV_EN = [
  '"Activity ID","Activity Date","Activity Name","Activity Type","Activity Description","Elapsed Time","Distance","Max Heart Rate","Relative Effort","Commute","Activity Private Note","Activity Gear","Filename","Athlete Weight","Bike Weight","Elapsed Time","Moving Time","Distance","Max Speed","Average Speed","Elevation Gain","Elevation Loss","Average Heart Rate","Average Cadence"',
  '"1001","Oct 3, 2026, 7:12:45 AM","Footing du matin","Run","","3060","8.52","165.0","40","false","","","activities/1001.gpx","","","3060.0","3000.0","8520.0","3.9","2.84","35.0","34.0","148.0","84.0"',
  '"1002","Oct 4, 2026, 2:00:00 PM","Balade vélo","Ride","","5400","40.10","","","false","","","activities/1002.gpx","","","5400.0","5300.0","40100.0","12","7.5","300","300","",""',
  '"1003","Oct 5, 2026, 8:00:00 AM","Marche","Walk","","3600","4.10","","","false","","","","","","3600.0","3500.0","4100.0","1.4","1.2","10","10","",""',
  '"1004","Oct 6, 2026, 6:30:00 PM","Trail du soir","Trail Run","","4800","10.20","172","","false","","","activities/1004.fit.gz","","","4800.0","4500.0","10200.0","4","2.26","250","250","152","82"',
  '"1005","bad date","Course cassée","Run","","3000","8","","","false","","","","","","","","","","","","","",""',
].join('\n');

export const STRAVA_CSV_FR = [
  "\"ID de l'activité\",\"Date de l'activité\",\"Nom de l'activité\",\"Type d'activité\",\"Description de l'activité\",\"Temps écoulé\",\"Distance\",\"Fréquence cardiaque max.\",\"Nom du fichier\",\"Temps écoulé\",\"Temps de déplacement\",\"Distance\",\"Dénivelé positif\",\"Fréquence cardiaque moyenne\"",
  "\"2001\",\"3 oct. 2026, 07:12:45\",\"Sortie longue\",\"Course à pied\",\"\",\"6300\",\"18,02\",\"160\",\"\",\"6300\",\"6200\",\"18020\",\"80\",\"142\"",
  "\"2002\",\"4 oct. 2026, 18:00:00\",\"Vélotaf\",\"Vélo\",\"\",\"1800\",\"9,00\",\"\",\"\",\"1800\",\"1700\",\"9000\",\"20\",\"\"",
].join('\n');

export function stravaZip() {
  return zipSync({
    'export_123/activities.csv': strToU8(STRAVA_CSV_EN),
    'export_123/activities/1001.gpx': strToU8(gpx('2026-10-03T07:12:45Z', 8.52, 2.84)),
    'export_123/activities/1004.fit.gz': gzipSync(fit('2026-10-06T18:30:00Z', 10.2, 2.26)),
    'export_123/activities/9999.tcx.gz': gzipSync(strToU8(tcx('2026-10-08T12:00:00Z', 6, 3))),
    'export_123/media/photo.jpg': new Uint8Array([1, 2, 3]),
    'export_123/profile.csv': strToU8('a,b\n1,2'),
  });
}
