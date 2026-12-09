import * as Location from "expo-location";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";

import { useLiveSpeed, type SpeedReading } from "@/hooks/use-live-speed";
import {
  applyDrivingEventPenalty,
  calculateAverageDriverRating,
  describeDrivingEvent,
  loadTripRatings,
  saveDrivingEvent,
  SpeedChangeDetector,
  SpeedingTracker,
  type DrivingEvent,
} from "@/lib/driving-events";
import { SpeedLimitLookup } from "@/lib/speed-limit";

import { useAuth } from "@/lib/auth";
import { getUserId, supabase } from "@/lib/supabase";

const RATING_RING_SIZE = 350;
const RATING_RING_STROKE = 10;
const RATING_RING_RADIUS = (RATING_RING_SIZE - RATING_RING_STROKE) / 2;
const RATING_RING_CIRCUMFERENCE = 2 * Math.PI * RATING_RING_RADIUS;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

function getRatingColor(rating: number): string {
  const clampedRating = Math.max(0, Math.min(100, rating));
  const lowerRating = clampedRating <= 50 ? 0 : 50;
  const upperRating = lowerRating + 50;
  const lowerColor = lowerRating === 0 ? [229, 57, 53] : [255, 193, 7];
  const upperColor = lowerRating === 0 ? [255, 193, 7] : [39, 245, 135];
  const progress = (clampedRating - lowerRating) / (upperRating - lowerRating);
  const channels = lowerColor.map((channel, index) =>
    Math.round(channel + (upperColor[index] - channel) * progress),
  );

  return `rgb(${channels.join(", ")})`;
}

export default function App() {
  const { session, signOut } = useAuth();
  const [isStarted, setIsStarted] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isRestoring, setIsRestoring] = useState(true);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [tripRatings, setTripRatings] = useState<Record<string, number>>({});
  const [areTripRatingsLoaded, setAreTripRatingsLoaded] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastEventText, setLastEventText] = useState<string | null>(null);
  const detector = useRef(new SpeedChangeDetector());
  const driverRating = useMemo(
    () => calculateAverageDriverRating(Object.values(tripRatings)),
    [tripRatings],
  );
  const tripCount = Object.keys(tripRatings).length;
  const ratingColor = getRatingColor(driverRating);
  const animatedRating = useSharedValue(0);
  const hasRestoredInitialRating = useRef(false);
  const ratingRingAnimatedProps = useAnimatedProps(() => ({
    strokeDashoffset:
      RATING_RING_CIRCUMFERENCE * (1 - animatedRating.value / 100),
  }));

  useEffect(() => {
    if (!areTripRatingsLoaded) {
      return;
    }

    if (!hasRestoredInitialRating.current) {
      animatedRating.value = driverRating;
      hasRestoredInitialRating.current = true;
      return;
    }

    animatedRating.value = withTiming(driverRating, {
      duration: 1200,
      easing: Easing.out(Easing.cubic),
    });
  }, [areTripRatingsLoaded, animatedRating, driverRating]);

  const speedingTracker = useRef(new SpeedingTracker());
  const speedLimitLookup = useRef(new SpeedLimitLookup());
  const [speedLimitKmh, setSpeedLimitKmh] = useState<number | null>(null);
  const [speedingSeconds, setSpeedingSeconds] = useState(0);

  // Shows an event on screen and saves it to Supabase
  const recordEvent = (sessionId: string, event: DrivingEvent) => {
    setLastEventText(describeDrivingEvent(event));

    const duration = event.durationSeconds;
    if (event.type === "speeding" && duration !== null) {
      setSpeedingSeconds((total) => total + duration);
    }

    saveDrivingEvent(sessionId, event).catch((error) => {
      console.warn("Unable to save a driving event:", error);
      setLastEventText(`Event not saved: ${getErrorMessage(error)}`);
    });
  };

  // Check each speed reading for events and save any that happen
  const handleSpeedReading = (reading: SpeedReading) => {
    if (!activeSessionId) {
      return;
    }

    // Look up the limit for the road the car is on
    speedLimitLookup.current.update(reading.sample, setSpeedLimitKmh);

    const changeEvent = detector.current.check(reading);
    if (changeEvent) {
      recordEvent(activeSessionId, changeEvent);
    }

    const speedingEvent = speedingTracker.current.check(
      reading,
      speedLimitLookup.current.getLimitKmh(),
    );
    if (speedingEvent) {
      recordEvent(activeSessionId, speedingEvent);
    }
  };

  const { speedKmh, errorMessage: speedError } = useLiveSpeed(
    isStarted,
    handleSpeedReading,
  );

    // Start each trip with a clean detector
  useEffect(() => {
    detector.current.reset();
    speedingTracker.current.reset();
    speedLimitLookup.current.reset();
    setLastEventText(null);
    setSpeedLimitKmh(null);
    setSpeedingSeconds(0);
  }, [isStarted]);

  useEffect(() => {
    let isMounted = true;

    const restoreActiveSession = async () => {
      try {
        const userId = await getUserId();
        const { data: activeSession, error: activeSessionError } =
          await supabase
            .from("driver_sessions")
            .select("id")
            .eq("user_id", userId)
            .is("stopped_at", null)
            .order("started_at", { ascending: false })
            .limit(1)
            .maybeSingle();

        if (activeSessionError) {
          throw activeSessionError;
        }

        if (isMounted) {
          setActiveSessionId(activeSession?.id ?? null);
        }

        let restoredRatings: Record<string, number> = {};
        let ratingError: string | null = null;
        try {
          restoredRatings = await loadTripRatings(userId);
        } catch (error) {
          ratingError = getErrorMessage(error);
        }

        if (isMounted) {
          if (!ratingError) {
            setTripRatings(restoredRatings);
            setAreTripRatingsLoaded(true);
          }
          setIsStarted(activeSession !== null);
          if (ratingError) {
            setErrorMessage(
              `Unable to load your average driver rating: ${ratingError}`,
            );
          }
        }
      } catch (error) {
        if (isMounted) {
          setErrorMessage(
            `Unable to connect to Supabase: ${getErrorMessage(error)}`,
          );
        }
      } finally {
        if (isMounted) {
          setIsRestoring(false);
        }
      }
    };

    void restoreActiveSession();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleToggle = async () => {
    if (isLocating || isRestoring) {
      return;
    }

    const action = isStarted ? "stop" : "start";
    setIsLocating(true);
    setErrorMessage(null);

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        throw new Error("Location permission was not granted.");
      }

      const { coords } = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      const userId = await getUserId();
      if (action === "start") {
        const { data, error } = await supabase
          .from("driver_sessions")
          .insert({
            user_id: userId,
            start_latitude: coords.latitude,
            start_longitude: coords.longitude,
            start_utc_offset_minutes: -new Date().getTimezoneOffset(),
          })
          .select("id")
          .single();

        if (error) {
          throw error;
        }
        if (!data) {
          throw new Error("Supabase did not return the new session ID.");
        }

        setActiveSessionId(data.id);
        setTripRatings((currentRatings) => ({
          ...currentRatings,
          [data.id]: 100,
        }));
        setIsStarted(true);
      } else {
        if (!activeSessionId) {
          throw new Error("No active session was found to stop.");
          }

          
        // Save any speeding that was still going when the trip stopped
        const openSpeeding = speedingTracker.current.finish();
        if (openSpeeding) {
          recordEvent(activeSessionId, openSpeeding);
        }

        const { error } = await supabase
          .from("driver_sessions")
          .update({
            stopped_at: new Date().toISOString(),
            stop_latitude: coords.latitude,
            stop_longitude: coords.longitude,
            stop_utc_offset_minutes: -new Date().getTimezoneOffset(),
          })
          .eq("id", activeSessionId)
          .eq("user_id", userId)
          .is("stopped_at", null)
          .select("id")
          .single();

        if (error) {
          throw error;
        }

        setActiveSessionId(null);
        setIsStarted(false);
      }
    } catch (error) {
      setErrorMessage(
        `Unable to ${action} the session: ${getErrorMessage(error)}`,
      );
    } finally {
      setIsLocating(false);
    }
  };
const handleSignOut = async () => {
  try {
    await signOut();
  } catch (error) {
    setErrorMessage(`Unable to sign out: ${getErrorMessage(error)}`);
  }
};
  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <View style={styles.accountBar}>
        <Text numberOfLines={1} style={styles.accountEmail}>
          {session?.user.email}
          </Text>
          <Pressable
          accessibilityRole="button"
          disabled={isLocating}
          onPress={() => void handleSignOut()}
          >
            <Text style={styles.signOutText}>Sign out</Text>
            </Pressable>
            </View>

      <View style={styles.circleContainer}>
        <View style={styles.circle}>
          <Svg
            height={RATING_RING_SIZE}
            style={styles.ratingProgress}
            viewBox={`0 0 ${RATING_RING_SIZE} ${RATING_RING_SIZE}`}
            width={RATING_RING_SIZE}
          >
            <Circle
              cx={RATING_RING_SIZE / 2}
              cy={RATING_RING_SIZE / 2}
              fill="none"
              r={RATING_RING_RADIUS}
              stroke="#26322C"
              strokeWidth={RATING_RING_STROKE}
            />
            <AnimatedCircle
              animatedProps={ratingRingAnimatedProps}
              cx={RATING_RING_SIZE / 2}
              cy={RATING_RING_SIZE / 2}
              fill="none"
              r={RATING_RING_RADIUS}
              stroke={ratingColor}
              strokeDasharray={RATING_RING_CIRCUMFERENCE}
              strokeLinecap="round"
              strokeWidth={RATING_RING_STROKE}
            />
          </Svg>
          <Text style={[styles.circleRatingText, { color: ratingColor }]}>
            {areTripRatingsLoaded ? driverRating.toFixed(1) : "--"}
          </Text>
          <Text style={styles.circleText}>Average Driver Rating</Text>
          <Text style={styles.circleSubtext}>
            Across {tripCount} {tripCount === 1 ? "trip" : "trips"}
          </Text>
        </View>
      </View>

      {isStarted ? (
        <Text style={styles.speedText}>
          {speedKmh === null ? "-- km/h" : `${Math.round(speedKmh)} km/h`}
        </Text>
      ) : null}


            {isStarted ? (
        <Text style={styles.limitText}>
          {speedLimitKmh === null
            ? "Limit: unknown"
            : `Limit: ${Math.round(speedLimitKmh)} km/h`}
          {speedingSeconds > 0
            ? `  |  Speeding: ${formatSpeedingTime(speedingSeconds)}`
            : ""}
        </Text>
      ) : null}

      {isStarted && lastEventText ? (
        <Text style={styles.eventText}>{lastEventText}</Text>
      ) : null}

      <View style={styles.buttonContainer}>
        <Pressable
          accessibilityRole="button"
          disabled={isLocating || isRestoring}
          style={({ pressed }) => [
            styles.button,
            isStarted && styles.buttonStarted,
            pressed && styles.buttonPressed,
          ]}
          onPress={() => void handleToggle()}
        >
          <Text style={styles.buttonText}>
            {isRestoring
              ? "Connecting..."
              : isLocating
                ? "Saving..."
                : isStarted
                  ? "Stop"
                  : "Start"}
          </Text>
        </Pressable>
        {errorMessage ? (
          <Text accessibilityLiveRegion="polite" style={styles.errorText}>
            {errorMessage}
          </Text>
        ) : null}
        {speedError ? (
           <Text style={styles.errorText}>{speedError}</Text>
        ) : null}
      </View>
    </View>
  );
}


// Shows seconds as "1 min 20 s" or "45 s"
function formatSpeedingTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes} min ${seconds} s` : `${seconds} s`;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'column',
    backgroundColor: '#000000',
    alignItems: "center",
    justifyContent: "center"
  },
  accountBar: {
  alignItems: "center",
  flexDirection: "row",
  gap: 12,
  justifyContent: "space-between",
  left: 24,
  position: "absolute",
  right: 24,
  top: 56,
},
accountEmail: { color: "#9CA3AF", flex: 1, fontSize: 13 },
signOutText: { color: "#27B4F5", fontSize: 14, fontWeight: "600" },
  circleContainer: {
    marginBottom: 40
  },
  circle: {
    width: 350,
    height: 350,
    borderRadius: 175,
    alignItems: 'center',
    justifyContent: 'center',
    position: "relative",
  },
  ratingProgress: {
    left: 0,
    position: "absolute",
    top: 0,
    transform: [{ rotate: "-90deg" }],
  },
  circleRatingText: {
    fontWeight: 'bold',
    fontSize: 50,
  },
  circleText: {
    color: "#FFFFFF",
  },
  circleSubtext: {
    color: "#9CA3AF",
    fontSize: 13,
    marginTop: 6,
  },
  speedText: {
    color: "white",
    fontSize: 32,
    fontWeight: "bold",
    marginBottom: 24,
  },

    limitText: {
    color: "#9CA3AF",
    fontSize: 14,
    marginBottom: 16,
  },

    eventText: {
    color: "#FFC107",
    fontSize: 16,
    marginBottom: 16,
    textAlign: "center",
  },
  buttonContainer: {
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
  },
  button: {
    backgroundColor: '#27B4F5',
    paddingVertical: 20,
    paddingHorizontal: 40,
    borderRadius: 20,
    width: 180,
    alignItems: "center",
  },
  buttonStarted: {
    backgroundColor: "#E53935",
  },
  buttonPressed: {
    opacity: 0.8,
  },
  buttonText: {
    color: "white",
    textAlign: "center",
  },
  errorText: {
    color: "#FF8A80",
    marginHorizontal: 24,
    marginTop: 16,
    textAlign: "center",
  },
});