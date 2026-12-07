import { getDistanceMeters, type LocationSample } from "@/lib/geo";

// Free OpenStreetMap service that can search roads near a point
const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

// Look for roads within this many meters of the phone
const SEARCH_RADIUS_METERS = 25;

// Only look up the limit again after moving this far
const MIN_MOVE_METERS = 100;

// Never ask the service more often than this
const MIN_LOOKUP_INTERVAL_MS = 10000;

// Give up on a lookup that takes longer than this
const REQUEST_TIMEOUT_MS = 8000;

// 1 mph is about 1.609 km/h
const KMH_PER_MPH = 1.609;

// Turns an OpenStreetMap maxspeed value like "50" or "30 mph" into km/h
export function parseMaxSpeed(value: string): number | null {
  // Some roads list more than one limit, so use the first one
  const first = value.split(";")[0].trim().toLowerCase();

  const match = first.match(/^(\d+(?:\.\d+)?)\s*(mph|km\/h|kmh|kph)?$/);
  if (!match) {
    // Values like "none" or "walk" are not a number we can use
    return null;
  }

  const number = Number(match[1]);
  if (!(number > 0)) {
    return null;
  }

  return match[2] === "mph" ? number * KMH_PER_MPH : number;
}

// Asks OpenStreetMap for the posted limit on the road at this point
export async function fetchSpeedLimitKmh(
  latitude: number,
  longitude: number,
): Promise<number | null> {
  const query =
    `[out:json][timeout:10];` +
    `way(around:${SEARCH_RADIUS_METERS},${latitude},${longitude})[highway][maxspeed];` +
    `out tags;`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(OVERPASS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Speed limit lookup failed (${response.status}).`);
    }

    const json = (await response.json()) as {
      elements?: { tags?: { maxspeed?: string } }[];
    };

    const limits = (json.elements ?? [])
      .map((element) => element.tags?.maxspeed)
      .filter((value): value is string => typeof value === "string")
      .map(parseMaxSpeed)
      .filter((limit): limit is number => limit !== null);

    if (limits.length === 0) {
      return null;
    }

    // Near a corner two roads can match, so use the higher limit to be fair
    return Math.max(...limits);
  } finally {
    clearTimeout(timer);
  }
}

// Remembers the current limit and only asks again when the car has moved
export class SpeedLimitLookup {
  private limitKmh: number | null = null;
  private lastLookupSample: LocationSample | null = null;
  private lastLookupTime = 0;
  private isBusy = false;

  reset() {
    this.limitKmh = null;
    this.lastLookupSample = null;
    this.lastLookupTime = 0;
  }

  getLimitKmh(): number | null {
    return this.limitKmh;
  }

  // Starts a new lookup if needed, then calls onChange with the new limit
  update(sample: LocationSample, onChange: (limitKmh: number | null) => void) {
    if (this.isBusy || sample.timestamp - this.lastLookupTime < MIN_LOOKUP_INTERVAL_MS) {
      return;
    }

    const previous = this.lastLookupSample;
    if (previous && getDistanceMeters(previous, sample) < MIN_MOVE_METERS) {
      return;
    }

    this.isBusy = true;
    this.lastLookupTime = sample.timestamp;

    fetchSpeedLimitKmh(sample.latitude, sample.longitude)
      .then((limit) => {
        this.limitKmh = limit;
        this.lastLookupSample = sample;
        onChange(limit);
      })
      .catch((error) => {
        // Keep the old limit and try again on a later reading
        console.warn("Unable to look up the speed limit:", error);
      })
      .finally(() => {
        this.isBusy = false;
      });
  }
}