import { RefreshCw, Wifi, WifiOff } from "lucide-react-native";
import { Image, Pressable, Text, View } from "react-native";
import { useAuthStore } from "../store/authStore";

interface TopAppBarProps {
  title?: string;
  subtitle?: string;
  onSyncPress?: () => void;
  rightSlot?: React.ReactNode;
}

export function TopAppBar({ title, subtitle, onSyncPress, rightSlot }: TopAppBarProps) {
  const { user, businessName, mode, isOnline } = useAuthStore();
  const displayTitle = title || businessName || "Order It Up POS";
  const displaySubtitle = subtitle || (user ? `${user.name} • ${user.role}` : "Not signed in");

  return (
    <View className="h-14 bg-surface border-b border-border px-4 flex-row items-center justify-between">
      <View className="flex-row items-center gap-3 flex-1">
        <Image
          source={require("../../assets/logo.png")}
          style={{ width: 32, height: 32, borderRadius: 8 }}
          resizeMode="contain"
        />
        <View className="flex-1">
          <Text className="text-ink font-sans-semibold text-[15px]" numberOfLines={1}>
            {displayTitle}
          </Text>
          <Text className="text-ink-muted font-sans text-[11px]" numberOfLines={1}>
            {displaySubtitle}
          </Text>
        </View>
      </View>

      <View className="flex-row items-center gap-2">
        <Pressable
          onPress={onSyncPress}
          className={`flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-full min-h-[36px] ${
            isOnline ? "bg-success-light" : "bg-warning-light"
          }`}
        >
          {isOnline ? (
            <Wifi size={13} color="#047857" />
          ) : (
            <WifiOff size={13} color="#B45309" />
          )}
          <Text
            className={`font-sans-medium text-[11px] ${
              isOnline ? "text-success-text" : "text-warning-text"
            }`}
          >
            {isOnline ? (mode === "cloud" ? "Cloud Synced" : "LAN :3001") : "Offline"}
          </Text>
          {onSyncPress ? <RefreshCw size={11} color={isOnline ? "#047857" : "#B45309"} /> : null}
        </Pressable>
        {rightSlot}
      </View>
    </View>
  );
}
