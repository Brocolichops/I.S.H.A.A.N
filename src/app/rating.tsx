import { useFocusEffect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  calculateDriverRating,
  getDrivingEventPenalty,
  type DrivingEventType,
} from "@/lib/driving-events";
import { getUserId, supabase } from "@/lib/supabase";

type Trip = {
  id: string;
  started_at: string;
  stopped_at: string | null;
};

type RatingEvent = {
  id: string;
  event_type: DrivingEventType;
  occurred_at: string;
  speed_kmh: number | null;
  speed_change_kmh: number | null;
  speed_limit_kmh: number | null;
  duration_seconds: number | null;
};

export default function RatingScreen() {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [events, setEvents] = useState<RatingEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isFocused = useRef(false);
  const isRequestInFlight = useRef(false);
  const selectedTripIdRef = useRef<string | null>(null);

  const rating = useMemo(
    () =>
      calculateDriverRating(
        events.map((event) => ({ type: event.event_type })),
      ),
    [events],
  );
  const pointsLost = 100 - rating;

  const loadTripRating = useCallback(async (preferredTripId?: string) => {
    if (isRequestInFlight.current) {
      return;
    }

    isRequestInFlight.current = true;
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const userId = await getUserId();
      const { data: savedTrips, error: tripError } = await supabase
        .from("driver_sessions")
        .select("id, started_at, stopped_at")
        .eq("user_id", userId)
        .order("started_at", { ascending: false })
        .limit(50);

      if (tripError) {
        throw tripError;
      }

      const availableTrips: Trip[] = savedTrips ?? [];
      const selectedTrip =
        availableTrips.find((item) => item.id === preferredTripId) ??
        availableTrips.find((item) => item.id === selectedTripIdRef.current) ??
        availableTrips.find((item) => item.stopped_at === null) ??
        availableTrips[0] ??
        null;

      if (!selectedTrip) {
        if (isFocused.current) {
          setTrips([]);
          setTrip(null);
          selectedTripIdRef.current = null;
          setEvents([]);
        }
        return;
      }

      const { data: savedEvents, error: eventsError } = await supabase
        .from("driving_events")
        .select(
          "id, event_type, occurred_at, speed_kmh, speed_change_kmh, speed_limit_kmh, duration_seconds",
        )
        .eq("session_id", selectedTrip.id)
        .order("occurred_at", { ascending: true });

      if (eventsError) {
        throw eventsError;
      }

      if (isFocused.current) {
        setTrips(availableTrips);
        setTrip(selectedTrip);
        selectedTripIdRef.current = selectedTrip.id;
        setEvents(savedEvents ?? []);
      }
    } catch (error) {
      if (isFocused.current) {
        setErrorMessage(
          `Unable to load your trip rating: ${getErrorMessage(error)}`,
        );
      }
    } finally {
      isRequestInFlight.current = false;
      if (isFocused.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      isFocused.current = true;
      void loadTripRating();

      return () => {
        isFocused.current = false;
      };
    }, [loadTripRating]),
  );

  const renderEvent = ({ item, index }: { item: RatingEvent; index: number }) => (
    <View style={styles.eventCard}>
      <View style={styles.eventHeader}>
        <View style={styles.eventHeading}>
          <Text style={styles.eventNumber}>EVENT {index + 1}</Text>
          <Text style={styles.eventTitle}>{getEventTitle(item.event_type)}</Text>
        </View>
        <Text style={styles.penalty}>
          -{getDrivingEventPenalty(item.event_type).toFixed(1)} pts
        </Text>
      </View>
      <Text style={styles.eventDetails}>{getEventDetails(item)}</Text>
      <Text style={styles.eventTime}>{formatDateTime(item.occurred_at)}</Text>
    </View>
  );

  const listHeader = (
    <View>
      <View style={styles.pageHeading}>
        <Text style={styles.title}>Rating breakdown</Text>
        <Text style={styles.subtitle}>
          See which driving events affected your trip score.
        </Text>
      </View>

      {trips.length > 1 ? (
        <View style={styles.tripPicker}>
          <Text style={styles.tripPickerLabel}>CHOOSE A TRIP</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tripPickerOptions}
          >
            {trips.map((item) => {
              const isSelected = trip?.id === item.id;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  disabled={isLoading}
                  onPress={() => void loadTripRating(item.id)}
                  style={[
                    styles.tripChip,
                    isSelected && styles.tripChipSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.tripChipText,
                      isSelected && styles.tripChipTextSelected,
                    ]}
                  >
                    {formatTripChoice(item)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <View style={styles.ratingCard}>
        <Text style={styles.tripStatus}>
          {trip
            ? trip.stopped_at
              ? "COMPLETED TRIP"
              : "CURRENT TRIP"
            : "NO TRIPS YET"}
        </Text>
        <Text style={styles.ratingValue}>{rating.toFixed(1)}</Text>
        <Text style={styles.ratingLabel}>Trip rating</Text>
        {trip ? (
          <Text style={styles.tripDate}>
            Started {formatDateTime(trip.started_at)}
          </Text>
        ) : null}
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${rating}%` }]} />
        </View>
        <View style={styles.summaryRow}>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryValue}>{pointsLost.toFixed(1)}</Text>
            <Text style={styles.summaryLabel}>Points lost</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Text style={styles.summaryValue}>{events.length}</Text>
            <Text style={styles.summaryLabel}>Events recorded</Text>
          </View>
        </View>
      </View>

      <Text style={styles.scoringNote}>
        Each trip starts at 100. Listed events subtract their shown penalty, and
        the rating cannot drop below 0.
      </Text>
      <Text style={styles.sectionTitle}>Penalty details</Text>
      {errorMessage ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorText}>{errorMessage}</Text>
          <Pressable
            accessibilityRole="button"
            disabled={isLoading}
            onPress={() => void loadTripRating()}
            style={styles.retryButton}
          >
            <Text style={styles.retryButtonText}>
              {isLoading ? "Loading..." : "Try again"}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <StatusBar style="dark" />
      <FlatList
        contentContainerStyle={styles.listContent}
        data={events}
        keyExtractor={(item) => item.id}
        renderItem={renderEvent}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          isLoading ? (
            <ActivityIndicator
              style={styles.initialLoader}
              size="large"
              color={colors.orange}
            />
          ) : errorMessage ? undefined : (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>
                {trip ? "No penalties recorded" : "No trips yet"}
              </Text>
              <Text style={styles.emptyMessage}>
                {trip
                  ? "Your trip has no recorded events affecting its rating."
                  : "Start a trip to see its rating and event breakdown here."}
              </Text>
            </View>
          )
        }
        refreshControl={
          <RefreshControl
            refreshing={isLoading}
            onRefresh={() => void loadTripRating()}
            tintColor={colors.orange}
            colors={[colors.orange]}
          />
        }
      />
    </SafeAreaView>
  );
}

function getEventTitle(type: DrivingEventType): string {
  switch (type) {
    case "harsh_braking":
      return "Harsh braking";
    case "rapid_acceleration":
      return "Rapid acceleration";
    case "speeding":
      return "Speeding";
  }
}

function getEventDetails(event: RatingEvent): string {
  switch (event.event_type) {
    case "harsh_braking":
      return event.speed_change_kmh === null
        ? "A sudden speed drop was detected."
        : `Speed dropped ${Math.abs(event.speed_change_kmh).toFixed(1)} km/h to ${formatSpeed(event.speed_kmh)}.`;
    case "rapid_acceleration":
      return event.speed_change_kmh === null
        ? "A sudden speed increase was detected."
        : `Speed increased ${event.speed_change_kmh.toFixed(1)} km/h to ${formatSpeed(event.speed_kmh)}.`;
    case "speeding": {
      const speed = formatSpeed(event.speed_kmh);
      const limit =
        event.speed_limit_kmh === null
          ? null
          : `${Math.round(event.speed_limit_kmh)} km/h`;
      const duration =
        event.duration_seconds !== null && event.duration_seconds > 0
          ? ` for ${formatDuration(event.duration_seconds)}`
          : "";

      if (limit) {
        return `Traveling at ${speed} in a ${limit} zone${duration}.`;
      }
      return `Speeding detected at ${speed}${duration}.`;
    }
  }
}

function formatSpeed(speedKmh: number | null): string {
  return speedKmh === null ? "an unknown speed" : `${Math.round(speedKmh)} km/h`;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} sec`;
  }

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return remainingSeconds === 0
    ? `${minutes} min`
    : `${minutes} min ${remainingSeconds} sec`;
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatTripChoice(trip: Trip): string {
  const date = new Date(trip.started_at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return trip.stopped_at ? date : `Active · ${date}`;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const colors = {
  background: "#F5F0E8",
  white: "#FFFFFF",
  text: "#211A16",
  muted: "#79695C",
  orange: "#C8753D",
  paleOrange: "#F8E9DB",
  error: "#A13C2F",
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 36,
  },
  pageHeading: {
    marginBottom: 20,
  },
  tripPicker: {
    marginBottom: 20,
  },
  tripPickerLabel: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
    marginBottom: 8,
  },
  tripPickerOptions: {
    gap: 8,
  },
  tripChip: {
    backgroundColor: colors.white,
    borderColor: "#E8DED2",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  tripChipSelected: {
    backgroundColor: colors.orange,
    borderColor: colors.orange,
  },
  tripChipText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "600",
  },
  tripChipTextSelected: {
    color: colors.white,
  },
  title: {
    color: colors.text,
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 21,
    marginTop: 6,
  },
  ratingCard: {
    backgroundColor: colors.white,
    borderRadius: 20,
    marginBottom: 28,
    padding: 22,
    shadowColor: "#4A3324",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  tripStatus: {
    color: colors.orange,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
  },
  ratingValue: {
    color: colors.text,
    fontSize: 56,
    fontWeight: "700",
    letterSpacing: -2,
    marginTop: 10,
  },
  ratingLabel: {
    color: colors.muted,
    fontSize: 14,
    marginTop: -4,
  },
  tripDate: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 10,
  },
  progressTrack: {
    backgroundColor: colors.paleOrange,
    borderRadius: 5,
    height: 8,
    marginTop: 20,
    overflow: "hidden",
  },
  progressFill: {
    backgroundColor: colors.orange,
    borderRadius: 5,
    height: "100%",
  },
  summaryRow: {
    alignItems: "center",
    flexDirection: "row",
    marginTop: 20,
  },
  summaryItem: {
    flex: 1,
  },
  summaryDivider: {
    backgroundColor: "#E8DED2",
    height: 36,
    marginHorizontal: 16,
    width: 1,
  },
  summaryValue: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "700",
  },
  summaryLabel: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 3,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: "700",
    marginBottom: 12,
  },
  scoringNote: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 22,
    marginTop: -12,
  },
  eventCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    marginBottom: 12,
    padding: 16,
    shadowColor: "#4A3324",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 7,
    elevation: 1,
  },
  eventHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  eventHeading: {
    flex: 1,
  },
  eventNumber: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
  },
  eventTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "700",
    marginTop: 4,
  },
  penalty: {
    backgroundColor: colors.paleOrange,
    borderRadius: 10,
    color: colors.orange,
    fontSize: 14,
    fontWeight: "700",
    overflow: "hidden",
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  eventDetails: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 12,
  },
  eventTime: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 8,
  },
  initialLoader: {
    marginTop: 24,
  },
  emptyState: {
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "700",
    textAlign: "center",
  },
  emptyMessage: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 8,
    textAlign: "center",
  },
  errorCard: {
    backgroundColor: colors.white,
    borderRadius: 14,
    marginBottom: 12,
    padding: 16,
  },
  errorText: {
    color: colors.error,
    fontSize: 13,
    lineHeight: 19,
  },
  retryButton: {
    alignSelf: "flex-start",
    backgroundColor: colors.orange,
    borderRadius: 10,
    marginTop: 12,
    paddingHorizontal: 15,
    paddingVertical: 9,
  },
  retryButtonText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: "700",
  },
});
