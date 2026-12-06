// Average radius of the Earth in meters
const EARTH_RADIUS_METERS = 6371000;

export type LocationSample = {
    latitude: number;
    longitude: number;
    // Time of the reading in milliseconds
    timestamp: number;
    // How far off the reading might be, in meters
    accuracy: number | null;
};

function toRadians(degrees: number): number {
    return (degrees * Math.PI) / 180;
}

// Distance in meters between two points on the map
export function getDistanceMeters(a: LocationSample, b: LocationSample): number {
    const latA = toRadians(a.latitude);
    const latB = toRadians(b.latitude);
    const deltaLat = toRadians(b.latitude - a.latitude);
    const deltaLon = toRadians(b.longitude - a.longitude);

    const h =
        Math.sin(deltaLat / 2) ** 2 +
        Math.cos(latA) * Math.cos(latB) * Math.sin(deltaLon / 2) ** 2;

    return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(h));
}

// Speed in km/h from the distance and time between two points
export function getSpeedKmh(a: LocationSample, b: LocationSample): number | null {
    const seconds = (b.timestamp - a.timestamp) / 1000;
    if (seconds <= 0) {
        return null;
    }

    const metersPerSecond = getDistanceMeters(a, b) / seconds;
    // 1 m/s is 3.6 km/h
    return metersPerSecond * 3.6;
}