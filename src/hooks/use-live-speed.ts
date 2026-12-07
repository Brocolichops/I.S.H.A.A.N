import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";

import { getSpeedKmh, type LocationSample } from "@/lib/geo";

// Ask the phone for a new location about once a second
const UPDATE_INTERVAL_MS = 1000;

// Ignore pairs of points that are too far apart in time
const MAX_GAP_MS = 5000;

// Skip readings that might be more than this many meters off
const MAX_ACCURACY_METERS = 20;

export type SpeedReading = {
    sample: LocationSample;
    speedKmh: number;
};

export function useLiveSpeed(
    isActive: boolean,
    onReading?: (reading: SpeedReading) => void,
) {
    const [speedKmh, setSpeedKmh] = useState<number | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const lastSample = useRef<LocationSample | null>(null);

    // Keep the latest callback without restarting the location watch
    const onReadingRef = useRef(onReading);
    onReadingRef.current = onReading;

    useEffect(() => {
        if (!isActive) {
            setSpeedKmh(null);
            lastSample.current = null;
            return;
        }

        let subscription: Location.LocationSubscription | null = null;
        let isCancelled = false;

        const handleLocation = (location: Location.LocationObject) => {
            const sample: LocationSample = {
                latitude: location.coords.latitude,
                longitude: location.coords.longitude,
                timestamp: location.timestamp,
                accuracy: location.coords.accuracy,
            };

            // A bad reading could make it look like the car jumped
            if (sample.accuracy !== null && sample.accuracy > MAX_ACCURACY_METERS) {
                return;
            }

            const previous = lastSample.current;
            lastSample.current = sample;

            // The first point has nothing to compare against
            if (!previous || sample.timestamp - previous.timestamp > MAX_GAP_MS) {
                return;
            }

            const speed = getSpeedKmh(previous, sample);
            if (speed === null) {
                return;
            }

            setSpeedKmh(speed);
            onReadingRef.current?.({ sample, speedKmh: speed });
        };

        const startWatching = async () => {
            try {
                const { status } = await Location.requestForegroundPermissionsAsync();
                if (status !== "granted") {
                    throw new Error("Location permission was not granted.");
                }

                const watch = await Location.watchPositionAsync(
                    {
                        accuracy: Location.Accuracy.BestForNavigation,
                        timeInterval: UPDATE_INTERVAL_MS,
                        distanceInterval: 0,
                    },
                    handleLocation,
                );

                // The trip may have stopped while we were waiting
                if (isCancelled) {
                    watch.remove();
                } else {
                    subscription = watch;
                }
            } catch (error) {
                if (!isCancelled) {
                    setErrorMessage(
                        error instanceof Error ? error.message : String(error),
                    );
                }
            }
        };

        setErrorMessage(null);
        void startWatching();

        // Stop listening when the trip ends or the screen closes
        return () => {
            isCancelled = true;
            subscription?.remove();
        };
    }, [isActive]);

    return { speedKmh, errorMessage };
}