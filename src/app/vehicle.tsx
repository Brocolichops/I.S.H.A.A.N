import { useFocusEffect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { getUserId, supabase } from "@/lib/supabase";

type Vehicle = {
  id: string;
  year: number | null;
  make: string;
  model: string;
  trim: string | null;
  color: string | null;
  license_plate: string | null;
  vin: string | null;
  odometer_km: number | null;
};

type VehicleForm = {
  year: string;
  make: string;
  model: string;
  trim: string;
  color: string;
  licensePlate: string;
  vin: string;
  odometerKm: string;
};

const emptyVehicle: VehicleForm = {
  year: "",
  make: "",
  model: "",
  trim: "",
  color: "",
  licensePlate: "",
  vin: "",
  odometerKm: "",
};

const vehicleFields =
  "id, year, make, model, trim, color, license_plate, vin, odometer_km";

export default function VehicleScreen() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(
    null,
  );
  const [form, setForm] = useState(emptyVehicle);
  const [isLoading, setIsLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [pendingDeleteVehicleId, setPendingDeleteVehicleId] = useState<
    string | null
  >(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const selectedVehicle = vehicles.find(
    (vehicle) => vehicle.id === selectedVehicleId,
  );

  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      const loadVehicles = async () => {
        setIsLoading(true);
        setErrorMessage(null);

        try {
          const userId = await getUserId();
          const { data, error } = await supabase
            .from("user_vehicles")
            .select(vehicleFields)
            .eq("user_id", userId)
            .order("created_at", { ascending: true });

          if (error) {
            throw error;
          }

          if (isActive) {
            const loadedVehicles: Vehicle[] = data ?? [];
            setVehicles(loadedVehicles);
            setSelectedVehicleId((currentId) =>
              loadedVehicles.some((vehicle) => vehicle.id === currentId)
                ? currentId
                : (loadedVehicles[0]?.id ?? null),
            );
          }
        } catch (error) {
          if (isActive) {
            setErrorMessage(
              `Unable to load your vehicles: ${getErrorMessage(error)}`,
            );
          }
        } finally {
          if (isActive) {
            setIsLoading(false);
          }
        }
      };

      void loadVehicles();
      return () => {
        isActive = false;
      };
    }, []),
  );

  const selectVehicle = (vehicleId: string) => {
    setSelectedVehicleId(vehicleId);
    setPendingDeleteVehicleId(null);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const startAddingVehicle = () => {
    setForm(emptyVehicle);
    setIsCreating(true);
    setIsEditing(true);
    setPendingDeleteVehicleId(null);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const startEditingVehicle = () => {
    if (!selectedVehicle) {
      return;
    }

    setForm(toVehicleForm(selectedVehicle));
    setIsCreating(false);
    setIsEditing(true);
    setPendingDeleteVehicleId(null);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const cancelEditing = () => {
    setIsEditing(false);
    setIsCreating(false);
    setPendingDeleteVehicleId(null);
    setErrorMessage(null);
  };

  const deleteVehicle = async (vehicleId: string) => {
    const vehicleToDelete = vehicles.find((vehicle) => vehicle.id === vehicleId);
    if (!vehicleToDelete) {
      return;
    }

    setIsDeleting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const userId = await getUserId();
      const { data, error } = await supabase
        .from("user_vehicles")
        .delete()
        .eq("id", vehicleToDelete.id)
        .eq("user_id", userId)
        .select("id")
        .single();

      if (error) {
        throw error;
      }
      if (!data) {
        throw new Error("Supabase did not return the deleted vehicle.");
      }

      const remainingVehicles = vehicles.filter(
        (vehicle) => vehicle.id !== vehicleToDelete.id,
      );
      setVehicles(remainingVehicles);
      if (selectedVehicleId === vehicleToDelete.id) {
        setSelectedVehicleId(remainingVehicles[0]?.id ?? null);
      }
      setPendingDeleteVehicleId(null);
      setSuccessMessage("Vehicle deleted.");
    } catch (error) {
      setErrorMessage(
        `Unable to delete your vehicle: ${getErrorMessage(error)}`,
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const updateField = (field: keyof VehicleForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const saveVehicle = async () => {
    const make = form.make.trim();
    const model = form.model.trim();
    const year = form.year.trim() ? Number(form.year) : null;
    const odometerKm = form.odometerKm.trim()
      ? Number(form.odometerKm)
      : null;

    if (!make || !model) {
      setErrorMessage("Enter the vehicle make and model to continue.");
      return;
    }

    if (
      year !== null &&
      (!Number.isInteger(year) || year < 1886 || year > 2200)
    ) {
      setErrorMessage("Enter a valid model year between 1886 and 2200.");
      return;
    }

    if (
      odometerKm !== null &&
      (!Number.isInteger(odometerKm) || odometerKm < 0)
    ) {
      setErrorMessage("Enter a valid odometer reading in kilometres.");
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const userId = await getUserId();
      const vehicleValues = {
        year,
        make,
        model,
        trim: form.trim.trim() || null,
        color: form.color.trim() || null,
        license_plate: form.licensePlate.trim() || null,
        vin: form.vin.trim() || null,
        odometer_km: odometerKm,
        updated_at: new Date().toISOString(),
      };

      let savedVehicle: Vehicle;
      if (isCreating) {
        const { data, error } = await supabase
          .from("user_vehicles")
          .insert({ ...vehicleValues, user_id: userId })
          .select(vehicleFields)
          .single();

        if (error) {
          throw error;
        }
        if (!data) {
          throw new Error("Supabase did not return the saved vehicle.");
        }

        savedVehicle = data;
        setVehicles((current) => [...current, savedVehicle]);
      } else {
        if (!selectedVehicleId) {
          throw new Error("Select a vehicle before saving changes.");
        }

        const { data, error } = await supabase
          .from("user_vehicles")
          .update(vehicleValues)
          .eq("id", selectedVehicleId)
          .eq("user_id", userId)
          .select(vehicleFields)
          .single();

        if (error) {
          throw error;
        }
        if (!data) {
          throw new Error("Supabase did not return the updated vehicle.");
        }

        savedVehicle = data;
        setVehicles((current) =>
          current.map((vehicle) =>
            vehicle.id === savedVehicle.id ? savedVehicle : vehicle,
          ),
        );
      }

      setSelectedVehicleId(savedVehicle.id);
      setIsEditing(false);
      setIsCreating(false);
      setSuccessMessage("Vehicle details saved.");
    } catch (error) {
      setErrorMessage(`Unable to save your vehicle: ${getErrorMessage(error)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const renderField = (
    label: string,
    field: keyof VehicleForm,
    options: {
      placeholder: string;
      keyboardType?: "default" | "number-pad" | "numeric";
      autoCapitalize?: "none" | "sentences" | "words" | "characters";
    },
  ) => (
    <View style={styles.field} key={field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize={options.autoCapitalize ?? "words"}
        editable={!isSaving}
        keyboardType={options.keyboardType ?? "default"}
        onChangeText={(value) => updateField(field, value)}
        placeholder={options.placeholder}
        placeholderTextColor={colors.placeholder}
        returnKeyType="next"
        style={styles.input}
        value={form[field]}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.keyboardAvoiding}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.heading}>
            <Text style={styles.title}>My Vehicle</Text>
            <Text style={styles.subtitle}>
              Select a vehicle or add another one.
            </Text>
          </View>

          {isLoading ? (
            <ActivityIndicator
              color={colors.orange}
              size="large"
              style={styles.loader}
            />
          ) : (
            <>
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Your vehicles</Text>
                {vehicles.length > 0 ? (
                  <View style={styles.vehicleList}>
                    {vehicles.map((vehicle) => {
                      const isSelected = vehicle.id === selectedVehicleId;
                      return (
                        <View key={vehicle.id} style={styles.vehicleListItem}>
                          <View style={styles.vehicleButtonRow}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{
                                disabled: isEditing || isDeleting,
                                selected: isSelected,
                              }}
                              disabled={isEditing || isDeleting}
                              onPress={() => selectVehicle(vehicle.id)}
                              style={({ pressed }) => [
                                styles.vehicleButton,
                                isSelected && styles.vehicleButtonSelected,
                                pressed && styles.vehicleButtonPressed,
                                (isEditing || isDeleting) &&
                                  styles.vehicleButtonDisabled,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.vehicleButtonTitle,
                                  isSelected &&
                                    styles.vehicleButtonTitleSelected,
                                ]}
                              >
                                {formatVehicleName(vehicle)}
                              </Text>
                              <Text
                                style={[
                                  styles.vehicleButtonSubtitle,
                                  isSelected &&
                                    styles.vehicleButtonSubtitleSelected,
                                ]}
                              >
                                {vehicle.year ? `${vehicle.year} · ` : ""}
                                {vehicle.color || "Vehicle details"}
                              </Text>
                            </Pressable>
                            <Pressable
                              accessibilityLabel={`Delete ${formatVehicleName(vehicle)}`}
                              accessibilityRole="button"
                              disabled={isEditing || isDeleting}
                              onPress={() => {
                                setPendingDeleteVehicleId(vehicle.id);
                                setErrorMessage(null);
                                setSuccessMessage(null);
                              }}
                              style={({ pressed }) => [
                                styles.listDeleteButton,
                                pressed && styles.deleteButtonPressed,
                                (isEditing || isDeleting) &&
                                  styles.buttonDisabled,
                              ]}
                            >
                              <Text style={styles.listDeleteButtonText}>
                                Delete
                              </Text>
                            </Pressable>
                          </View>
                          {pendingDeleteVehicleId === vehicle.id ? (
                            <View style={styles.deleteConfirmation}>
                              <Text style={styles.deleteConfirmationText}>
                                Delete {formatVehicleName(vehicle)}? This
                                cannot be undone.
                              </Text>
                              <View style={styles.actionRow}>
                                <Pressable
                                  accessibilityRole="button"
                                  disabled={isDeleting}
                                  onPress={() => {
                                    setPendingDeleteVehicleId(null);
                                    setErrorMessage(null);
                                  }}
                                  style={({ pressed }) => [
                                    styles.cancelButton,
                                    pressed &&
                                      styles.secondaryButtonPressed,
                                    isDeleting && styles.buttonDisabled,
                                  ]}
                                >
                                  <Text style={styles.cancelButtonText}>
                                    Cancel
                                  </Text>
                                </Pressable>
                                <Pressable
                                  accessibilityRole="button"
                                  disabled={isDeleting}
                                  onPress={() =>
                                    void deleteVehicle(vehicle.id)
                                  }
                                  style={({ pressed }) => [
                                    styles.deleteConfirmButton,
                                    pressed && styles.deleteButtonPressed,
                                    isDeleting && styles.buttonDisabled,
                                  ]}
                                >
                                  <Text
                                    style={styles.deleteConfirmButtonText}
                                  >
                                    {isDeleting ? "Deleting..." : "Delete"}
                                  </Text>
                                </Pressable>
                              </View>
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={styles.emptyText}>
                    You have not added a vehicle yet.
                  </Text>
                )}

                <Pressable
                  accessibilityRole="button"
                  disabled={isEditing || isSaving || isDeleting}
                  onPress={startAddingVehicle}
                  style={({ pressed }) => [
                    styles.addButton,
                    pressed && styles.secondaryButtonPressed,
                    (isEditing || isSaving || isDeleting) &&
                      styles.buttonDisabled,
                  ]}
                >
                  <Text style={styles.addButtonText}>+ Add a vehicle</Text>
                </Pressable>
                {successMessage ? (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={styles.successText}
                  >
                    {successMessage}
                  </Text>
                ) : null}
              </View>

              {isEditing ? (
                <View style={styles.sectionCard}>
                  <Text style={styles.sectionTitle}>
                    {isCreating ? "Add a vehicle" : "Modify vehicle"}
                  </Text>
                  <View style={styles.row}>
                    <View style={styles.yearField}>
                      {renderField("Year", "year", {
                        placeholder: "2024",
                        keyboardType: "number-pad",
                      })}
                    </View>
                    <View style={styles.flexField}>
                      {renderField("Make", "make", {
                        placeholder: "Toyota",
                      })}
                    </View>
                  </View>
                  {renderField("Model", "model", {
                    placeholder: "Corolla",
                  })}
                  {renderField("Trim", "trim", {
                    placeholder: "LE",
                  })}
                  {renderField("Color", "color", {
                    placeholder: "Silver",
                  })}
                  {renderField("License plate", "licensePlate", {
                    placeholder: "ABC 123",
                    autoCapitalize: "characters",
                  })}
                  {renderField("VIN", "vin", {
                    placeholder: "Vehicle identification number",
                    autoCapitalize: "characters",
                  })}
                  {renderField("Odometer (km)", "odometerKm", {
                    placeholder: "45000",
                    keyboardType: "number-pad",
                  })}

                  {errorMessage ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={styles.errorText}
                    >
                      {errorMessage}
                    </Text>
                  ) : null}

                  <View style={styles.actionRow}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={isSaving}
                      onPress={cancelEditing}
                      style={({ pressed }) => [
                        styles.cancelButton,
                        pressed && styles.secondaryButtonPressed,
                        isSaving && styles.buttonDisabled,
                      ]}
                    >
                      <Text style={styles.cancelButtonText}>Cancel</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={isSaving}
                      onPress={() => void saveVehicle()}
                      style={({ pressed }) => [
                        styles.saveButton,
                        pressed && styles.saveButtonPressed,
                        isSaving && styles.buttonDisabled,
                      ]}
                    >
                      <Text style={styles.saveButtonText}>
                        {isSaving
                          ? "Saving..."
                          : isCreating
                            ? "Add vehicle"
                            : "Save changes"}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : selectedVehicle ? (
                <View style={styles.sectionCard}>
                  <View style={styles.detailHeading}>
                    <View style={styles.detailTitleGroup}>
                      <Text style={styles.sectionTitle}>
                        {formatVehicleName(selectedVehicle)}
                      </Text>
                      {selectedVehicle.year ? (
                        <Text style={styles.detailSubtitle}>
                          Model year {selectedVehicle.year}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      disabled={isDeleting}
                      onPress={startEditingVehicle}
                      style={({ pressed }) => [
                        styles.modifyButton,
                        pressed && styles.secondaryButtonPressed,
                        isDeleting && styles.buttonDisabled,
                      ]}
                    >
                      <Text style={styles.modifyButtonText}>Modify</Text>
                    </Pressable>
                  </View>

                  <View style={styles.details}>
                    <VehicleDetail label="Trim" value={selectedVehicle.trim} />
                    <VehicleDetail
                      label="Color"
                      value={selectedVehicle.color}
                    />
                    <VehicleDetail
                      label="License plate"
                      value={selectedVehicle.license_plate}
                    />
                    <VehicleDetail label="VIN" value={selectedVehicle.vin} />
                    <VehicleDetail
                      label="Odometer"
                      value={
                        selectedVehicle.odometer_km === null
                          ? null
                          : `${selectedVehicle.odometer_km.toLocaleString()} km`
                      }
                    />
                  </View>
                </View>
              ) : null}

              {errorMessage && !isEditing ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={styles.loadError}
                >
                  {errorMessage}
                </Text>
              ) : null}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function VehicleDetail({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  if (!value) {
    return null;
  }

  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text selectable style={styles.detailValue}>
        {value}
      </Text>
    </View>
  );
}

function formatVehicleName(vehicle: Pick<Vehicle, "make" | "model">): string {
  return `${vehicle.make} ${vehicle.model}`;
}

function toVehicleForm(vehicle: Vehicle): VehicleForm {
  return {
    year: vehicle.year?.toString() ?? "",
    make: vehicle.make,
    model: vehicle.model,
    trim: vehicle.trim ?? "",
    color: vehicle.color ?? "",
    licensePlate: vehicle.license_plate ?? "",
    vin: vehicle.vin ?? "",
    odometerKm: vehicle.odometer_km?.toString() ?? "",
  };
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const colors = {
  background: "#F5F0E8",
  white: "#FFFFFF",
  text: "#211A16",
  muted: "#79695C",
  placeholder: "#A99A8D",
  orange: "#C8753D",
  darkOrange: "#A95B2D",
  error: "#A13C2F",
  success: "#287A4B",
  border: "#E8DED2",
  selected: "#F8E9DB",
  delete: "#A13C2F",
  deleteBackground: "#FCEDEA",
};

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.background,
    flex: 1,
  },
  keyboardAvoiding: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingBottom: 36,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  heading: {
    marginBottom: 24,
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
    marginTop: 6,
  },
  loader: {
    paddingVertical: 36,
  },
  sectionCard: {
    backgroundColor: colors.white,
    borderRadius: 18,
    marginBottom: 16,
    padding: 18,
    shadowColor: "#4A3324",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "700",
  },
  vehicleList: {
    gap: 9,
    marginTop: 14,
  },
  vehicleListItem: {
    gap: 8,
  },
  vehicleButtonRow: {
    alignItems: "stretch",
    flexDirection: "row",
    gap: 8,
  },
  vehicleButton: {
    backgroundColor: colors.white,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  vehicleButtonSelected: {
    backgroundColor: colors.selected,
    borderColor: colors.orange,
  },
  vehicleButtonPressed: {
    opacity: 0.8,
  },
  vehicleButtonDisabled: {
    opacity: 0.8,
  },
  vehicleButtonTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "600",
  },
  vehicleButtonTitleSelected: {
    color: colors.darkOrange,
  },
  vehicleButtonSubtitle: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 4,
  },
  vehicleButtonSubtitleSelected: {
    color: colors.darkOrange,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 10,
  },
  addButton: {
    alignItems: "center",
    borderColor: colors.orange,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  addButtonText: {
    color: colors.orange,
    fontSize: 14,
    fontWeight: "700",
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  row: {
    flexDirection: "row",
    gap: 12,
    marginTop: 16,
  },
  yearField: {
    width: 92,
  },
  flexField: {
    flex: 1,
  },
  field: {
    marginBottom: 16,
  },
  label: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 7,
  },
  input: {
    borderColor: colors.border,
    borderRadius: 11,
    borderWidth: 1,
    color: colors.text,
    fontSize: 15,
    minHeight: 48,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  detailHeading: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  detailTitleGroup: {
    flex: 1,
    marginRight: 12,
  },
  detailSubtitle: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 4,
  },
  modifyButton: {
    borderColor: colors.orange,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  modifyButtonText: {
    color: colors.orange,
    fontSize: 13,
    fontWeight: "700",
  },
  listDeleteButton: {
    alignItems: "center",
    borderColor: colors.delete,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  listDeleteButtonText: {
    color: colors.delete,
    fontSize: 12,
    fontWeight: "700",
  },
  deleteConfirmation: {
    backgroundColor: colors.deleteBackground,
    borderRadius: 12,
    marginTop: 0,
    padding: 14,
  },
  deleteConfirmationText: {
    color: colors.delete,
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 20,
  },
  deleteConfirmButton: {
    alignItems: "center",
    backgroundColor: colors.delete,
    borderRadius: 12,
    flex: 1.4,
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  deleteConfirmButtonText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: "700",
  },
  deleteButtonPressed: {
    opacity: 0.8,
  },
  details: {
    borderTopColor: colors.border,
    borderTopWidth: 1,
    gap: 13,
    marginTop: 18,
    paddingTop: 16,
  },
  detailRow: {
    gap: 4,
  },
  detailLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  detailValue: {
    color: colors.text,
    fontSize: 14,
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  cancelButton: {
    alignItems: "center",
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  cancelButtonText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "600",
  },
  saveButton: {
    alignItems: "center",
    backgroundColor: colors.orange,
    borderRadius: 12,
    flex: 1.4,
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  saveButtonPressed: {
    opacity: 0.82,
  },
  saveButtonText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: "700",
  },
  secondaryButtonPressed: {
    opacity: 0.75,
  },
  errorText: {
    color: colors.error,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 14,
  },
  loadError: {
    color: colors.error,
    fontSize: 13,
    lineHeight: 19,
    paddingHorizontal: 8,
    textAlign: "center",
  },
  successText: {
    color: colors.success,
    fontSize: 13,
    marginTop: 16,
  },
});
