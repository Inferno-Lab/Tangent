// Where the test schools' bus stops are, near enough to look right on a street map: no file brings a stop's place, the transport
// office sets it on the route. One stop is left without, as a real school's often are.
import { call } from './session.mjs';

const PLACES = {
  'ITPL Main Gate': [12.9857, 77.7368], 'Hope Farm': [12.9845, 77.7517], Kadugodi: [12.9985, 77.761],
  'Varthur Kodi': [12.956, 77.747], Gunjur: [12.923, 77.735], Balagere: [12.938, 77.727], Panathur: [12.937, 77.702],
  'Marathahalli Bridge': [12.9563, 77.701], 'Kundalahalli Gate': [12.956, 77.715], 'Brookefield Mall': [12.966, 77.717], 'AECS Layout': [12.963, 77.712],
  'KR Puram Station': [13, 77.675], 'Tin Factory': [12.997, 77.669], 'Ramamurthy Nagar': [13.012, 77.678], 'Hoodi Circle': [12.992, 77.716],
  'Hoodi Junction': [12.9925, 77.7165], 'Graphite India': [12.979, 77.709], Mahadevapura: [12.991, 77.687], 'Garudachar Palya': [12.996, 77.7],
  'Brookefield Road': [12.9665, 77.718], Kundalahalli: [12.969, 77.7145], Siddapura: [12.959, 77.73], Thubarahalli: [12.955, 77.722],
  'Kothrud Depot': [18.508, 73.793], 'Paud Road': [18.509, 73.813], 'Karve Statue': [18.502, 73.815],
};

/** Puts each stop on the map, signed in as someone who may change transport. */
export async function placeStops(as) {
  for (const r of (await call('/v1/transport', as)).routes) {
    const stops = r.stops.map(({ id, name, pickup, dropTime, slab, lat, lng }) => ({ id, name, pickup, dropTime, slab, lat: PLACES[name]?.[0] ?? lat, lng: PLACES[name]?.[1] ?? lng }));
    await call(`/v1/transport/routes/${r.id}`, { method: 'PUT', body: { ...r, stops }, ...as });
  }
}
