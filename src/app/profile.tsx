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

type Role = "driver" | "parent";

const ROLES: { value: Role; label: string }[] = [
  { value: "driver", label: "Driver" },
  { value: "parent", label: "Parent" },
];

const PHONE_PATTERN = /^[+\d\s().-]{7,30}$/;

export default function ProfileScreen() {
  const { session, signOut } = useAuth();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<Role>("driver");
  const [isLoading, setIsLoading] = useState(true);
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
            .select("full_name, phone, role")
            .eq("id", userId)
            .maybeSingle();

          if (error) {
            throw error;
          }

          if (isActive) {
            setFullName(data?.full_name ?? "");
            setPhone(data?.phone ?? "");
            setRole(data?.role === "parent" ? "parent" : "driver");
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
    }, []),
  );

  const handleSave = async () => {
    if (isSaving) {
      return;
    }

    const cleanName = fullName.trim();
    const cleanPhone = phone.trim();

    if (!cleanName) {
      setErrorMessage("Enter your full name.");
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
        role,
      });

      if (error) {
        throw error;
      }

      setFullName(cleanName);
      setPhone(cleanPhone);
      setNoticeMessage("Profile saved.");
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
          <Text style={styles.email}>{session?.user.email}</Text>

          {isLoading ? (
            <ActivityIndicator style={styles.loader} color="#27F587" />
          ) : (
            <View style={styles.form}>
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

              <Text style={styles.label}>I am a</Text>
              <View style={styles.roleRow}>
                {ROLES.map((option) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: role === option.value }}
                    disabled={isSaving}
                    key={option.value}
                    onPress={() => setRole(option.value)}
                    style={[
                      styles.roleButton,
                      role === option.value && styles.roleButtonSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.roleText,
                        role === option.value && styles.roleTextSelected,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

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
  return error instanceof Error ? error.message : String(error);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: "#000000" },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingVertical: 24 },
  title: { color: "#27F587", fontSize: 30, fontWeight: "bold" },
  email: { color: "#9CA3AF", fontSize: 14, marginTop: 6 },
  loader: { marginTop: 48 },
  form: { alignSelf: "center", maxWidth: 420, marginTop: 12, width: "100%" },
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
  roleRow: { flexDirection: "row", gap: 12 },
  roleButton: {
    alignItems: "center",
    borderColor: "#2A2F36",
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    paddingVertical: 13,
  },
  roleButtonSelected: { backgroundColor: "#27B4F5", borderColor: "#27B4F5" },
  roleText: { color: "#9CA3AF", fontSize: 15, fontWeight: "600" },
  roleTextSelected: { color: "#FFFFFF" },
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
  signOutButton: { alignItems: "center", marginTop: 20, paddingVertical: 8 },
  signOutText: { color: "#FF8A80", fontSize: 14, fontWeight: "600" },
});