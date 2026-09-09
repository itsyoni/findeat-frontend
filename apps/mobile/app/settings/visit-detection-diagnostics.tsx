import Text from "@/components/common/AppText";
import SettingsHeader from "@/components/settings/SettingsHeader";
import { useAppTheme } from "@/contexts/ThemeContext";
import { AppAlert as Alert } from "@/lib/appAlert";
import {
  clearVisitDetectionDiagnostics,
  formatVisitDetectionDiagnostics,
  getVisitDetectionDiagnostics,
  isVisitDetectionDiagnosticInspectorEnabled,
  type VisitDetectionDiagnosticEntry,
  VISIT_DETECTION_DIAGNOSTIC_LIMIT,
} from "@/lib/visitDetection/diagnostics";
import * as Clipboard from "expo-clipboard";
import { Redirect, useFocusEffect } from "expo-router";
import {
  ArrowClockwiseIcon,
  CopyIcon,
  ShareNetworkIcon,
  TrashIcon,
} from "phosphor-react-native";
import { useCallback, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Share,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

function DiagnosticAction({
  icon,
  label,
  onPress,
  destructive = false,
}: {
  icon: ReactNode;
  label: string;
  onPress: () => void;
  destructive?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={`min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-xl ${
        destructive
          ? "bg-red-100 dark:bg-red-950"
          : "bg-gray-100 dark:bg-gray-900"
      }`}
    >
      {icon}
      <Text
        className={`text-sm font-bold ${
          destructive ? "text-red-600" : "text-ink dark:text-white"
        }`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export default function VisitDetectionDiagnosticsScreen() {
  const { isDark } = useAppTheme();
  const [entries, setEntries] = useState<VisitDetectionDiagnosticEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const color = isDark ? "#F5F2EC" : "#171717";
  const enabled = isVisitDetectionDiagnosticInspectorEnabled();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEntries(await getVisitDetectionDiagnostics());
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (enabled) void load();
    }, [enabled, load]),
  );

  if (!enabled) return <Redirect href="/settings" />;

  const formatted = formatVisitDetectionDiagnostics(entries);

  async function copyHistory() {
    await Clipboard.setStringAsync(formatted);
    Alert.alert("Copied", `${entries.length} diagnostic events copied.`);
  }

  async function shareHistory() {
    await Share.share({
      title: "FindEat Visit Detection diagnostics",
      message: formatted,
    });
  }

  function confirmClear() {
    Alert.alert(
      "Clear diagnostics?",
      "This removes the Visit Detection history stored on this device.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: () => {
            void clearVisitDetectionDiagnostics().then(load);
          },
        },
      ],
    );
  }

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: isDark ? "#0B0B0A" : "#FBFAF8" }}
    >
      <SettingsHeader title="Visit Detection diagnostics" />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 44 }}>
        <View className="rounded-2xl bg-gray-100 p-4 dark:bg-gray-900">
          <Text className="font-bold text-ink dark:text-white">
            {entries.length} of {VISIT_DETECTION_DIAGNOSTIC_LIMIT} events retained
          </Text>
          <Text className="mt-1 text-sm leading-5 text-gray-500">
            Stored only on this device. Exact coordinates are never retained and
            oldest events are discarded automatically.
          </Text>
        </View>

        <View className="mt-4 flex-row gap-2">
          <DiagnosticAction
            icon={<ArrowClockwiseIcon size={18} color={color} />}
            label="Refresh"
            onPress={() => void load()}
          />
          <DiagnosticAction
            icon={<CopyIcon size={18} color={color} />}
            label="Copy"
            onPress={() => void copyHistory()}
          />
          <DiagnosticAction
            icon={<ShareNetworkIcon size={18} color={color} />}
            label="Share"
            onPress={() => void shareHistory()}
          />
        </View>
        <View className="mt-2 flex-row">
          <DiagnosticAction
            destructive
            icon={<TrashIcon size={18} color="#DC2626" />}
            label="Clear history"
            onPress={confirmClear}
          />
        </View>

        {loading ? (
          <ActivityIndicator className="mt-10" color="#FF5B35" />
        ) : entries.length === 0 ? (
          <Text className="mt-10 text-center text-gray-500">
            No Visit Detection diagnostics have been recorded yet.
          </Text>
        ) : (
          <View className="mt-5 gap-3">
            {[...entries].reverse().map((entry, index) => (
              <View
                key={`${entry.timestamp}-${entry.event}-${index}`}
                className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-[#171719]"
              >
                <Text className="font-bold text-ink dark:text-white">
                  {entry.event}
                </Text>
                <Text className="mt-1 text-xs text-gray-500">
                  {new Date(entry.timestamp).toLocaleString()}
                </Text>
                <Text
                  selectable
                  className="mt-3 text-xs leading-5 text-gray-600 dark:text-gray-300"
                >
                  {JSON.stringify(entry.details, null, 2)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
