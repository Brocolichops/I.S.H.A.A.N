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

import { useAuth } from "@/lib/auth";
import { getUserId, supabase } from "@/lib/supabase";

const PHONE_PATTERN = /^[+\d\s().-]{7,30}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ProfileScreen() {
  const { session, signOut } = useAuth();
  const currentEmail = session?.user.email ?? "";
  const [fullName, setFullName] = useState("");
  const [savedFullName, setSavedFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [savedPhone, setSavedPhone] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      const loadProfile = async () => {
        setErrorMessage(null);
        try {
          const userId = await getUserId();
          const { data, error } = await supabase
            .from("profiles")
            .select("full_name, phone")
            .eq("id", userId)
            .maybeSingle();

          if (error) {
            throw error;
          }

          if (isActive) {
            setFullName(data?.full_name ?? "");
            setSavedFullName(data?.full_name ?? "");
            setEmail(currentEmail);
            setPhone(data?.phone ?? "");
            setSavedPhone(data?.phone ?? "");
          }
        } catch (error) {
          if (isActive) {
            setErrorMessage(`Unable to load profile: ${getErrorMessage(error)}`);
          }
        } finally {
          if (isActive) {
            setIsLoading(false);
          }
        }
      };

      void loadProfile();
      return () => {
        isActive = false;
      };
    }, [currentEmail]),
  );

  const handleSave = async () => {
    if (isSaving) {
      return;
    }

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();

    if (!cleanName) {
      setErrorMessage("Enter your full name.");
      setNoticeMessage(null);
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setErrorMessage("Enter a valid email address.");
      setNoticeMessage(null);
      return;
    }
    if (cleanName.length > 100) {
      setErrorMessage("Name must be 100 characters or fewer.");
      setNoticeMessage(null);
      return;
    }
    if (cleanPhone && !PHONE_PATTERN.test(cleanPhone)) {
      setErrorMessage("Enter a valid phone number, or leave it empty.");
      setNoticeMessage(null);
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);
    setNoticeMessage(null);

    try {
      const userId = await getUserId();
      const { error } = await supabase.from("profiles").upsert({
        id: userId,
        full_name: cleanName,
        phone: cleanPhone || null,
      });

      if (error) {
        throw error;
      }

      setFullName(cleanName);
      setSavedFullName(cleanName);
      setPhone(cleanPhone);
      setSavedPhone(cleanPhone);

      const emailChanged =
        cleanEmail !== currentEmail.trim().toLowerCase();
      if (emailChanged) {
        const { error: emailError } = await supabase.auth.updateUser({
          email: cleanEmail,
        });
        if (emailError) {
          setErrorMessage(
            `Profile saved, but unable to change email: ${getErrorMessage(emailError)}`,
          );
          return;
        }
      }

      setIsEditing(false);
      setNoticeMessage(
        emailChanged
          ? "Profile saved. Check your email for confirmation instructions to finish changing your email address."
          : "Profile saved.",
      );
    } catch (error) {
      setErrorMessage(`Unable to save profile: ${getErrorMessage(error)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut();
    } catch (error) {
      setErrorMessage(`Unable to sign out: ${getErrorMessage(error)}`);
    }
  };

  const handleCancelEdit = () => {
    setFullName(savedFullName);
    setEmail(currentEmail);
    setPhone(savedPhone);
    setErrorMessage(null);
    setNoticeMessage(null);
    setIsEditing(false);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <StatusBar style="light" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.title}>Profile</Text>

          {isLoading ? (
            <ActivityIndicator style={styles.loader} color="#27F587" />
          ) : (
            <View style={styles.form}>
              {isEditing ? (
                <>
                  <Text style={styles.label}>Full name</Text>
                  <TextInput
                    autoCapitalize="words"
                    autoComplete="name"
                    editable={!isSaving}
                    maxLength={100}
                    onChangeText={setFullName}
                    placeholder="Your full name"
                    placeholderTextColor="#6B7280"
                    style={styles.input}
                    textContentType="name"
                    value={fullName}
                  />

                  <Text style={styles.label}>Email</Text>
                  <TextInput
                    autoCapitalize="none"
                    autoComplete="email"
                    autoCorrect={false}
                    editable={!isSaving}
                    keyboardType="email-address"
                    onChangeText={setEmail}
                    placeholder="you@example.com"
                    placeholderTextColor="#6B7280"
                    style={styles.input}
                    textContentType="emailAddress"
                    value={email}
                  />

                  <Text style={styles.label}>Phone (optional)</Text>
                  <TextInput
                    autoComplete="tel"
                    editable={!isSaving}
                    keyboardType="phone-pad"
                    maxLength={30}
                    onChangeText={setPhone}
                    placeholder="+1 555 123 4567"
                    placeholderTextColor="#6B7280"
                    style={styles.input}
                    textContentType="telephoneNumber"
                    value={phone}
                  />
                </>
              ) : (
                <View style={styles.details}>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Full name</Text>
                    <Text style={styles.detailValue}>
                      {fullName || "Not provided"}
                    </Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Email</Text>
                    <Text style={styles.detailValue}>
                      {currentEmail || "Not available"}
                    </Text>
                  </View>
                  <View style={[styles.detailRow, styles.lastDetailRow]}>
                    <Text style={styles.detailLabel}>Phone</Text>
                    <Text style={styles.detailValue}>
                      {phone || "Not provided"}
                    </Text>
                  </View>
                </View>
              )}

              {errorMessage ? (
                <Text accessibilityLiveRegion="polite" style={styles.errorText}>
                  {errorMessage}
                </Text>
              ) : null}
              {noticeMessage ? (
                <Text accessibilityLiveRegion="polite" style={styles.noticeText}>
                  {noticeMessage}
                </Text>
              ) : null}

              {isEditing ? (
                <>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isSaving}
                    onPress={() => void handleSave()}
                    style={({ pressed }) => [
                      styles.saveButton,
                      pressed && styles.pressed,
                      isSaving && styles.disabled,
                    ]}
                  >
                    {isSaving ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={styles.saveText}>Save profile</Text>
                    )}
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isSaving}
                    onPress={handleCancelEdit}
                    style={styles.cancelButton}
                  >
                    <Text style={styles.cancelText}>Cancel</Text>
                  </Pressable>
                </>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setErrorMessage(null);
                    setNoticeMessage(null);
                    setIsEditing(true);
                  }}
                  style={({ pressed }) => [
                    styles.saveButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.saveText}>Edit profile</Text>
                </Pressable>
              )}

              <Pressable
                accessibilityRole="button"
                onPress={() => void handleSignOut()}
                style={styles.signOutButton}
              >
                <Text style={styles.signOutText}>Sign out</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  if (error && typeof error === "object") {
    const details = error as Record<string, unknown>;
    const message = [details.message, details.details, details.hint]
      .filter(
        (value): value is string =>
          typeof value === "string" && value.length > 0,
      )
      .join(" | ");
    if (message) {
      return message;
    }
    if (typeof details.code === "string") {
      return `Error code: ${details.code}`;
    }
  }
  return "An unexpected error occurred.";
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: "#000000" },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingVertical: 24 },
  title: { color: "#27F587", fontSize: 30, fontWeight: "bold" },
  loader: { marginTop: 48 },
  form: { alignSelf: "center", maxWidth: 420, marginTop: 12, width: "100%" },
  details: {
    backgroundColor: "#111418",
    borderColor: "#2A2F36",
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 12,
    paddingHorizontal: 16,
  },
  detailRow: {
    borderBottomColor: "#2A2F36",
    borderBottomWidth: 1,
    paddingVertical: 16,
  },
  lastDetailRow: { borderBottomWidth: 0 },
  detailLabel: { color: "#9CA3AF", fontSize: 13, marginBottom: 6 },
  detailValue: { color: "#FFFFFF", fontSize: 16 },
  label: {
    color: "#D1D5DB",
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 6,
    marginTop: 18,
  },
  input: {
    backgroundColor: "#111418",
    borderColor: "#2A2F36",
    borderRadius: 12,
    borderWidth: 1,
    color: "#FFFFFF",
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  errorText: { color: "#FF8A80", marginTop: 18, textAlign: "center" },
  noticeText: { color: "#27F587", marginTop: 18, textAlign: "center" },
  saveButton: {
    alignItems: "center",
    backgroundColor: "#27B4F5",
    borderRadius: 14,
    marginTop: 24,
    paddingVertical: 16,
  },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.6 },
  saveText: { color: "#FFFFFF", fontSize: 16, fontWeight: "600" },
  cancelButton: { alignItems: "center", marginTop: 10, paddingVertical: 12 },
  cancelText: { color: "#9CA3AF", fontSize: 15, fontWeight: "600" },
  signOutButton: { alignItems: "center", marginTop: 20, paddingVertical: 8 },
  signOutText: { color: "#FF8A80", fontSize: 14, fontWeight: "600" },
});