import Text from "@/components/common/AppText";
import { AppAlert as Alert } from "@/lib/appAlert";
import { useAuth } from "@/contexts/AuthContext";
import {
  recordVisitDetectionSession,
  shouldIntroduceVisitDetection,
} from "@/lib/visitDetection/engagement";
import {
  disableVisitDetection,
  disableUnsupportedVisitDetection,
  enableVisitDetection,
  processForegroundVisitLocation,
  refreshVisitGeofences,
  suspendVisitDetection,
} from "@/lib/visitDetection/manager";
import { isVisitDetectionSupported } from "@/lib/visitDetection/platform";
import { logVisitDetectionDiagnostic } from "@/lib/visitDetection/diagnostics";
import {
  defaultVisitDetectionPreferences,
  getVisitDetectionPreferences,
  saveVisitDetectionPreferences,
  setActiveVisitDetectionUser,
} from "@/lib/visitDetection/storage";
import type { VisitDetectionPreferences } from "@findeat/types";
import * as Location from "expo-location";
import { usePathname } from "expo-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, Modal, Platform, TouchableOpacity, View } from "react-native";
import { MapPinIcon, ShieldCheckIcon, XIcon } from "phosphor-react-native";
import { useTranslation } from "react-i18next";

type VisitDetectionContextValue = {
  preferences: VisitDetectionPreferences;
  loading: boolean;
  enabling: boolean;
  showDisclosure: () => void;
  disable: () => Promise<void>;
  refresh: () => Promise<void>;
};

const VisitDetectionContext = createContext<VisitDetectionContextValue | null>(
  null,
);

export function useVisitDetection() {
  const value = useContext(VisitDetectionContext);
  if (!value) throw new Error("VisitDetectionProvider is missing");
  return value;
}

export function VisitDetectionProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const userCreatedAt = user?.createdAt;
  const { t, i18n } = useTranslation("visitDetection");
  const pathname = usePathname();
  const [preferences, setPreferences] = useState(
    defaultVisitDetectionPreferences,
  );
  const [loading, setLoading] = useState(true);
  const [enabling, setEnabling] = useState(false);
  const [prompt, setPrompt] = useState<"intro" | "disclosure" | null>(null);
  const lastUserIdRef = useRef<string | null>(null);
  const enablingRef = useRef(false);
  const hasStartedProviderRefreshRef = useRef(false);
  const supported = isVisitDetectionSupported(Platform.OS);

  useEffect(() => {
    let active = true;
    const preferencesPromise = userId
      ? supported
        ? getVisitDetectionPreferences(userId)
        : disableUnsupportedVisitDetection(userId)
      : Promise.resolve(defaultVisitDetectionPreferences);

    void preferencesPromise.then((stored) => {
      if (!active) return;
      setPreferences(stored);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [supported, userId]);

  useEffect(() => {
    if (!supported || !userId) return;
    void recordVisitDetectionSession(userId);
  }, [supported, userId]);

  useEffect(() => {
    if (
      !supported ||
      !userId ||
      !userCreatedAt ||
      loading ||
      preferences.enabled
    ) return;
    if (pathname.startsWith("/create") || pathname.startsWith("/settings")) return;
    let active = true;
    const timer = setTimeout(() => {
      void shouldIntroduceVisitDetection(userId, userCreatedAt).then(
        (eligible) => {
          if (active && eligible) setPrompt("intro");
        },
      );
    }, 1_500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loading, pathname, preferences.enabled, supported, userCreatedAt, userId]);

  useEffect(() => {
    if (!supported || !userId || !preferences.enabled) return;
    const initialReason = hasStartedProviderRefreshRef.current
      ? "provider-sync"
      : "provider-mount";
    hasStartedProviderRefreshRef.current = true;
    void setActiveVisitDetectionUser(userId, i18n.language);
    void refreshVisitGeofences(userId, { reason: initialReason })
      .then(setPreferences)
      .catch((error) =>
        console.warn("Could not refresh visit detection", error),
      );
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void refreshVisitGeofences(userId, { reason: "app-became-active" })
          .then(setPreferences)
          .catch((error) =>
            console.warn("Could not refresh visit detection", error),
          );
      }
    });
    return () => appState.remove();
  }, [i18n.language, preferences.enabled, supported, userId]);

  useEffect(() => {
    if (
      !supported ||
      !userId ||
      !preferences.enabled ||
      preferences.mode !== "FOREGROUND"
    ) {
      return;
    }
    let subscription: Location.LocationSubscription | null = null;
    let cancelled = false;
    logVisitDetectionDiagnostic("foreground-watch-start-requested", {
      mode: preferences.mode,
    });
    void Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Balanced,
        distanceInterval: 75,
        timeInterval: 60_000,
      },
      (location) => {
        void processForegroundVisitLocation(userId, {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
        });
      },
    ).then((result) => {
      if (cancelled) {
        result.remove();
        logVisitDetectionDiagnostic("foreground-watch-stopped", {
          mode: "FOREGROUND",
          reason: "effect-cancelled-before-start",
        });
      } else {
        subscription = result;
        logVisitDetectionDiagnostic("foreground-watch-started", {
          mode: "FOREGROUND",
        });
      }
    }).catch((error) =>
      console.warn("Could not start foreground visit detection", error),
    );
    return () => {
      cancelled = true;
      subscription?.remove();
      if (subscription) {
        logVisitDetectionDiagnostic("foreground-watch-stopped", {
          mode: "FOREGROUND",
          reason: "effect-cleanup",
        });
      }
    };
  }, [preferences.enabled, preferences.mode, supported, userId]);

  useEffect(() => {
    const previousUserId = lastUserIdRef.current;
    if (previousUserId && previousUserId !== userId) {
      void suspendVisitDetection(previousUserId, "account-change");
    }
    if (previousUserId !== userId) hasStartedProviderRefreshRef.current = false;
    lastUserIdRef.current = userId ?? null;
  }, [userId]);

  const enable = useCallback(async () => {
    if (!supported || !userId || enablingRef.current) return;
    enablingRef.current = true;
    setEnabling(true);
    try {
      const next = await enableVisitDetection(userId, i18n.language);
      setPreferences(next);
      setPrompt(null);
    } catch (error) {
      console.warn("Could not enable visit detection", error);
      Alert.alert(t("permissionErrorTitle"), t("permissionErrorBody"));
    } finally {
      enablingRef.current = false;
      setEnabling(false);
    }
  }, [i18n.language, supported, t, userId]);

  const dismissIntro = useCallback(async () => {
    if (!supported || !userId) return;
    const next = {
      ...preferences,
      promptSeen: true,
      promptDismissedAt: Date.now(),
    };
    setPreferences(next);
    setPrompt(null);
    await saveVisitDetectionPreferences(userId, next);
  }, [preferences, supported, userId]);

  const closePrompt = useCallback(() => {
    if (prompt === "intro") void dismissIntro();
    else setPrompt(null);
  }, [dismissIntro, prompt]);

  const disable = useCallback(async () => {
    if (!supported || !userId) return;
    setPreferences(await disableVisitDetection(userId));
  }, [supported, userId]);

  const refresh = useCallback(async () => {
    if (!supported || !userId) return;
    setPreferences(
      await refreshVisitGeofences(userId, {
        force: true,
        reason: "manual-refresh",
      }),
    );
  }, [supported, userId]);

  const value = useMemo(
    () => ({
      preferences,
      loading,
      enabling,
      showDisclosure: () => {
        if (supported) setPrompt("disclosure");
      },
      disable,
      refresh,
    }),
    [disable, enabling, loading, preferences, refresh, supported],
  );

  return (
    <VisitDetectionContext.Provider value={value}>
      {children}
      <Modal
        visible={supported && prompt !== null}
        transparent
        animationType="fade"
        onRequestClose={closePrompt}
      >
        <View className="flex-1 justify-end bg-[#171717]/45 px-4 pb-5">
          <View className="rounded-[28px] bg-[#FBFAF8] p-5 dark:bg-[#171719]">
            <TouchableOpacity
              onPress={closePrompt}
              className="absolute right-4 top-4 z-10 h-9 w-9 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800"
            >
              <XIcon size={18} color="#9CA3AF" weight="bold" />
            </TouchableOpacity>
            <View className="mb-4 h-14 w-14 items-center justify-center rounded-full bg-[#FFF0E6] dark:bg-[#3A211C]">
              {prompt === "disclosure" ? (
                <ShieldCheckIcon size={30} color="#FF5B35" weight="duotone" />
              ) : (
                <MapPinIcon size={30} color="#FF5B35" weight="fill" />
              )}
            </View>
            <Text className="pr-10 text-2xl font-bold text-[#171717] dark:text-[#F5F2EC]">
              {t(prompt === "disclosure" ? "disclosureTitle" : "introTitle")}
            </Text>
            <Text className="mt-2 text-base leading-6 text-gray-600 dark:text-gray-300">
              {t(prompt === "disclosure" ? "disclosureBody" : "introBody")}
            </Text>
            {prompt === "disclosure" ? (
              <View className="mt-4 rounded-2xl bg-gray-100 p-4 dark:bg-gray-800">
                <Text className="text-sm leading-5 text-gray-600 dark:text-gray-300">
                  {t("privacyPromise")}
                </Text>
              </View>
            ) : null}
            <TouchableOpacity
              disabled={enabling}
              onPress={() =>
                prompt === "intro" ? setPrompt("disclosure") : void enable()
              }
              className="mt-5 items-center rounded-2xl bg-[#171717] py-4 dark:bg-[#F5F2EC]"
            >
              <Text className="font-bold text-[#F5F2EC] dark:text-[#171717]">
                {enabling ? t("enabling") : t("enable")}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={enabling}
              onPress={() =>
                prompt === "intro" ? void dismissIntro() : setPrompt(null)
              }
              className="mt-2 items-center py-3"
            >
              <Text className="font-bold text-gray-500">
                {t(prompt === "intro" ? "maybeLater" : "cancel")}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </VisitDetectionContext.Provider>
  );
}
