import type { SpeedReading } from "@/hooks/use-live-speed";
import { supabase } from "@/lib/supabase";

// A change of this many km/h counts as harsh braking or rapid acceleration
const SPEED_CHANGE_KMH = 10;

// How far back to look when comparing speeds
const WINDOW_MS = 2000;

// Small extra time so a reading 2.1 s old still counts
const WINDOW_SLACK_MS = 500;

// Wait this long before saving the same kind of event again
const COOLDOWN_MS = 5000;
const RATING_QUERY_PAGE_SIZE = 500;

export type DrivingEventType =
  | "harsh_braking"
  | "rapid_acceleration"
  | "speeding";

export type DrivingEvent = {
  type: DrivingEventType;
  occurredAt: Date;
  latitude: number;
  longitude: number;
  speedKmh: number;
  speedChangeKmh: number | null;
  speedLimitKmh: number | null;
  durationSeconds: number | null;
};

const EVENT_PENALTIES: Record<DrivingEventType, number> = {
  harsh_braking: 1.2,
  rapid_acceleration: 0.6,
  speeding: 2,
};

export function getDrivingEventPenalty(eventType: DrivingEventType): number {
  return EVENT_PENALTIES[eventType];
}

export function applyDrivingEventPenalty(
  rating: number,
  eventType: DrivingEventType,
): number {
  return Math.max(
    0,
    Math.round((rating - getDrivingEventPenalty(eventType)) * 10) / 10,
  );
}

export function calculateDriverRating(
  events: readonly Pick<DrivingEvent, "type">[],
): number {
  return events.reduce(
    (rating, event) => applyDrivingEventPenalty(rating, event.type),
    100,
  );
}

export function calculateAverageDriverRating(
  tripRatings: readonly number[],
): number {
  if (tripRatings.length === 0) {
    return 100;
  }

  const total = tripRatings.reduce((sum, rating) => sum + rating, 0);
  return Math.round((total / tripRatings.length) * 10) / 10;
}

export async function loadTripRatings(
  userId: string,
): Promise<Record<string, number>> {
  const sessionIds: string[] = [];

  for (let offset = 0; ; offset += RATING_QUERY_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("driver_sessions")
      .select("id")
      .eq("user_id", userId)
      .order("started_at", { ascending: true })
      .range(offset, offset + RATING_QUERY_PAGE_SIZE - 1);

    if (error) {
      throw error;
    }

    const page = data ?? [];
    sessionIds.push(...page.map((session) => session.id));
    if (page.length < RATING_QUERY_PAGE_SIZE) {
      break;
    }
  }

  const ratings = new Map(sessionIds.map((sessionId) => [sessionId, 100]));
  if (ratings.size === 0) {
    return {};
  }

  for (let offset = 0; ; offset += RATING_QUERY_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("driving_events")
      .select("session_id, event_type")
      .eq("user_id", userId)
      .order("occurred_at", { ascending: true })
      .range(offset, offset + RATING_QUERY_PAGE_SIZE - 1);

    if (error) {
      throw error;
    }

    const page = data ?? [];
    for (const event of page) {
      const currentRating = ratings.get(event.session_id);
      if (currentRating !== undefined) {
        ratings.set(
          event.session_id,
          applyDrivingEventPenalty(currentRating, event.event_type),
        );
      }
    }

    if (page.length < RATING_QUERY_PAGE_SIZE) {
      break;
    }
  }

  return Object.fromEntries(ratings);
}

type TimedSpeed = {
  timestamp: number;
  speedKmh: number;
};

// Watches speed readings and spots sudden speed changes
export class SpeedChangeDetector {
  private rawSpeeds: TimedSpeed[] = [];
  private smoothedSpeeds: TimedSpeed[] = [];
  private lastEventTime: Partial<Record<DrivingEventType, number>> = {};

  reset() {
    this.rawSpeeds = [];
    this.smoothedSpeeds = [];
    this.lastEventTime = {};
  }

  // Returns an event if this reading finishes a sudden change, or null
  check(reading: SpeedReading): DrivingEvent | null {
    const now = reading.sample.timestamp;

    // Average the last two readings to calm down GPS wobble
    this.rawSpeeds.push({ timestamp: now, speedKmh: reading.speedKmh });
    this.rawSpeeds = this.rawSpeeds.slice(-2);
    const smoothed =
      this.rawSpeeds.reduce((sum, item) => sum + item.speedKmh, 0) /
      this.rawSpeeds.length;

    // Keep only the readings inside the time window
    this.smoothedSpeeds.push({ timestamp: now, speedKmh: smoothed });
    this.smoothedSpeeds = this.smoothedSpeeds.filter(
      (item) => now - item.timestamp <= WINDOW_MS + WINDOW_SLACK_MS,
    );

    const highest = Math.max(...this.smoothedSpeeds.map((s) => s.speedKmh));
    const lowest = Math.min(...this.smoothedSpeeds.map((s) => s.speedKmh));

    let type: DrivingEventType | null = null;
    let change = 0;

    if (highest - smoothed >= SPEED_CHANGE_KMH) {
      type = "harsh_braking";
      change = smoothed - highest;
    } else if (smoothed - lowest >= SPEED_CHANGE_KMH) {
      type = "rapid_acceleration";
      change = smoothed - lowest;
    }

    if (type === null || !this.isCooledDown(type, now)) {
      return null;
    }

    this.lastEventTime[type] = now;

    // Start fresh so one stop is not counted twice
    this.smoothedSpeeds = [{ timestamp: now, speedKmh: smoothed }];

    return {
      type,
      occurredAt: new Date(now),
      latitude: reading.sample.latitude,
      longitude: reading.sample.longitude,
      speedKmh: smoothed,
      speedChangeKmh: change,
      speedLimitKmh: null,
      durationSeconds: null,
    };
  }

  private isCooledDown(type: DrivingEventType, now: number): boolean {
    const last = this.lastEventTime[type];
    return last === undefined || now - last >= COOLDOWN_MS;
  }
}

// Speeding only counts when this many km/h over the limit
const SPEEDING_MARGIN_KMH = 10;

// Ignore speeding shorter than this, like a quick GPS blip
const MIN_SPEEDING_SECONDS = 3;

// Tracks stretches of driving over the speed limit
export class SpeedingTracker {
  private start: SpeedReading | null = null;
  private lastTimestamp = 0;
  private topSpeedKmh = 0;
  private limitKmh = 0;

  reset() {
    this.start = null;
    this.lastTimestamp = 0;
    this.topSpeedKmh = 0;
    this.limitKmh = 0;
  }

  // Returns an event when a speeding stretch ends, or null
  check(reading: SpeedReading, limitKmh: number | null): DrivingEvent | null {
    // Roads with no known limit are skipped, not counted as speeding
    if (limitKmh === null || reading.speedKmh <= limitKmh + SPEEDING_MARGIN_KMH) {
      return this.finish();
    }

    if (this.start === null) {
      this.start = reading;
      this.topSpeedKmh = 0;
    }

    this.lastTimestamp = reading.sample.timestamp;
    this.topSpeedKmh = Math.max(this.topSpeedKmh, reading.speedKmh);
    this.limitKmh = limitKmh;
    return null;
  }

  // Ends any open stretch, for example when the trip stops
  finish(): DrivingEvent | null {
    const start = this.start;
    this.start = null;
    if (!start) {
      return null;
    }

    const seconds = Math.round((this.lastTimestamp - start.sample.timestamp) / 1000);
    if (seconds < MIN_SPEEDING_SECONDS) {
      return null;
    }

    return {
      type: "speeding",
      occurredAt: new Date(start.sample.timestamp),
      latitude: start.sample.latitude,
      longitude: start.sample.longitude,
      speedKmh: this.topSpeedKmh,
      speedChangeKmh: null,
      speedLimitKmh: this.limitKmh,
      durationSeconds: seconds,
    };
  }
}

// Saves one event to the driving_events table for the current trip
export async function saveDrivingEvent(
  sessionId: string,
  event: DrivingEvent,
): Promise<void> {
  const { data, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) {
    throw sessionError;
  }

  const userId = data.session?.user.id;
  if (!userId) {
    throw new Error("No signed in user was found.");
  }

  const { error } = await supabase.from("driving_events").insert({
    user_id: userId,
    session_id: sessionId,
    event_type: event.type,
    occurred_at: event.occurredAt.toISOString(),
    latitude: event.latitude,
    longitude: event.longitude,
    speed_kmh: Math.max(0, event.speedKmh),
    speed_change_kmh: event.speedChangeKmh,
    speed_limit_kmh: event.speedLimitKmh,
    duration_seconds: event.durationSeconds,
  });

  if (error) {
    throw error;
  }
}

// Short text for showing an event on screen
export function describeDrivingEvent(event: DrivingEvent): string {
  switch (event.type) {
    case "harsh_braking":
      return `Harsh braking: ${Math.round(Math.abs(event.speedChangeKmh ?? 0))} km/h drop`;
    case "rapid_acceleration":
      return `Rapid acceleration: ${Math.round(event.speedChangeKmh ?? 0)} km/h rise`;
    case "speeding":
      return `Speeding: up to ${Math.round(event.speedKmh)} in a ${Math.round(event.speedLimitKmh ?? 0)} zone for ${event.durationSeconds ?? 0} s`;
  }
}