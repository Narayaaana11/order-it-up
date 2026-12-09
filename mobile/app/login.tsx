import { useRouter } from "expo-router";
import { Check, Eye, EyeOff } from "lucide-react-native";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuthStore } from "../src/store/authStore";

const PILOT_ACCESS_URL =
  process.env.EXPO_PUBLIC_PILOT_ACCESS_URL || "https://orderitup.pages.dev/request-access/";

export default function LoginScreen() {
  const router = useRouter();
  const loginWithCredentials = useAuthStore((s) => s.loginWithCredentials);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      setLoginError("Please enter your email and password.");
      return;
    }
    setLoading(true);
    setLoginError(null);
    try {
      await loginWithCredentials(email.trim(), password);
      router.replace("/(tabs)");
    } catch (err: any) {
      const status = err?.status;
      if (status === 401) {
        setLoginError("Invalid email or password.");
      } else if (status === 429) {
        setLoginError("Too many attempts. Please try again in 15 minutes.");
      } else {
        setLoginError(err?.message || "Unable to connect to Order It Up Cloud.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView contentContainerClassName="flex-grow justify-center px-5 py-8">
          <View className="w-full max-w-md self-center">
            {/* Desktop-matched Logo & Header */}
            <View className="items-center mb-6">
              <Image
                source={require("../assets/logo.png")}
                style={{ width: 72, height: 72 }}
                resizeMode="contain"
              />
              <Text className="text-2xl font-sans-bold text-ink tracking-tight mt-3">
                Order It Up POS
              </Text>
              <Text className="text-sm font-sans text-ink-muted mt-1">
                Sign in to your store terminal
              </Text>
            </View>

            {/* Login Card */}
            <View className="bg-surface border border-border rounded-xl p-5 shadow-sm gap-4">
              <View className="gap-1.5">
                <Text className="text-sm font-sans-medium text-ink">Email</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  placeholder="you@restaurant.com"
                  placeholderTextColor="#737373"
                  className="h-11 px-3 rounded-lg border border-border bg-white text-sm text-ink"
                />
              </View>

              <View className="gap-1.5">
                <Text className="text-sm font-sans-medium text-ink">Password</Text>
                <View className="relative justify-center">
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPassword}
                    placeholder="••••••••"
                    placeholderTextColor="#737373"
                    className="h-11 pl-3 pr-11 rounded-lg border border-border bg-white text-sm text-ink"
                  />
                  <Pressable
                    onPress={() => setShowPassword((v) => !v)}
                    className="absolute right-0 h-11 w-11 items-center justify-center"
                    accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <EyeOff size={17} color="#737373" />
                    ) : (
                      <Eye size={17} color="#737373" />
                    )}
                  </Pressable>
                </View>
              </View>

              {/* Remember me */}
              <Pressable
                onPress={() => setRememberMe((v) => !v)}
                className="flex-row items-center gap-2.5 py-0.5"
              >
                <View
                  className={`w-4 h-4 rounded border items-center justify-center ${
                    rememberMe ? "bg-ink border-ink" : "bg-white border-border"
                  }`}
                >
                  {rememberMe ? <Check size={12} color="#FFFFFF" /> : null}
                </View>
                <Text className="text-sm text-ink-muted font-sans">Remember me</Text>
              </Pressable>

              {loginError ? (
                <Text className="text-sm text-destructive font-sans-medium text-center">
                  {loginError}
                </Text>
              ) : null}

              <Pressable
                onPress={handleLogin}
                disabled={loading}
                className="h-12 rounded-lg bg-ink items-center justify-center"
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-white font-sans-semibold text-sm">Sign In</Text>
                )}
              </Pressable>

              <Pressable
                onPress={() =>
                  Alert.alert(
                    "Password Recovery",
                    "Reset your password at app.orderitup.in/auth/recover or contact your store owner."
                  )
                }
                className="py-1 items-center"
              >
                <Text className="text-sm text-ink-muted font-sans">Forgot password?</Text>
              </Pressable>

              <View className="pt-4 border-t border-border items-center">
                <Text className="text-xs text-ink-muted font-sans">
                  Don&apos;t have a store account?{" "}
                  <Text
                    onPress={() => Linking.openURL(PILOT_ACCESS_URL)}
                    className="font-sans-semibold text-saffron"
                  >
                    Register here
                  </Text>
                </Text>
              </View>
            </View>

            {/* Footer */}
            <Text className="text-center text-[11px] text-ink-muted mt-6">
              Order It Up POS • Developed by{" "}
              <Text className="font-sans-semibold text-ink">IndentDev</Text>
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
