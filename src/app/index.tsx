import * as Location from "expo-location";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useLiveSpeed, type SpeedReading } from "@/hooks/use-live-speed";
import {
  applyDrivingEventPenalty,
  calculateDriverRating,
  describeDrivingEvent,
  saveDrivingEvent,
  SpeedChangeDetector,
} from "@/lib/driving-events";

import { useAuth } from "@/lib/auth";
import { getUserId, supabase } from "@/lib/supabase";

export default function App() {
  const { session, signOut } = useAuth();
  const [isStarted, setIsStarted] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isRestoring, setIsRestoring] = useState(true);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [driverRating, setDriverRating] = useState(100);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastEventText, setLastEventText] = useState<string | null>(null);
  const detector = useRef(new SpeedChangeDetector());

  // Check each speed reading for sudden changes and save any events
  const handleSpeedReading = (reading: SpeedReading) => {
    if (!activeSessionId) {
      return;
    }

    const event = detector.current.check(reading);
    if (!event) {
      return;
    }

    setLastEventText(describeDrivingEvent(event));
    saveDrivingEvent(activeSessionId, event)
      .then(() => {
        setDriverRating((rating) =>
          applyDrivingEventPenalty(rating, event.type),
        );
      })
      .catch((error) => {
        console.warn("Unable to save a driving event:", error);
        setLastEventText(`Event not saved: ${getErrorMessage(error)}`);
      });
  };

  const { speedKmh, errorMessage: speedError } = useLiveSpeed(
    isStarted,
    handleSpeedReading,
  );

  // Start each trip with a clean detector
  useEffect(() => {
    detector.current.reset();
    setLastEventText(null);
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

        let ratingSession = activeSession;
        if (!ratingSession) {
          const { data: latestSession, error: latestSessionError } =
            await supabase
              .from("driver_sessions")
              .select("id")
              .eq("user_id", userId)
              .order("started_at", { ascending: false })
              .limit(1)
              .maybeSingle();

          if (latestSessionError) {
            throw latestSessionError;
          }
          ratingSession = latestSession;
        }

        if (isMounted) {
          setActiveSessionId(activeSession?.id ?? null);
          setDriverRating(100);
        }

        let restoredRating = 100;
        let ratingError: string | null = null;
        if (ratingSession) {
          const { data: events, error: eventsError } = await supabase
            .from("driving_events")
            .select("event_type")
            .eq("session_id", ratingSession.id);

          if (eventsError) {
            ratingError = eventsError.message;
          } else {
            restoredRating = calculateDriverRating(
              (events ?? []).map((event) => ({ type: event.event_type })),
            );
          }
        }

        if (isMounted) {
          setDriverRating(restoredRating);
          setIsStarted(activeSession !== null);
          if (ratingError) {
            setErrorMessage(
              `Unable to restore the trip rating: ${ratingError}`,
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
        setDriverRating(100);
        setIsStarted(true);
      } else {
        if (!activeSessionId) {
          throw new Error("No active session was found to stop.");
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
          <Text style={styles.circleRatingText}>{driverRating.toFixed(1)}</Text>
          <Text style={styles.circleText}>Trip Driver Rating</Text>
        </View>
      </View>

      {isStarted ? (
        <Text style={styles.speedText}>
          {speedKmh === null ? "-- km/h" : `${Math.round(speedKmh)} km/h`}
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
    borderWidth: 10,
    borderColor: "#27F587",
    
    alignItems: 'center',
    justifyContent: 'center'
  },
  circleRatingText: {
    color: '#27F587',
    fontWeight: 'bold',
    fontSize: 50
  },
  circleText: {
    color: '#27F587',
  },
  speedText: {
    color: "white",
    fontSize: 32,
    fontWeight: "bold",
    marginBottom: 24,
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