import { Tabs } from "expo-router";
import { ChefHat, ClipboardList, Grid2x2, MoreHorizontal, ShoppingBag } from "lucide-react-native";
import { View } from "react-native";

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#D96A1A",
        tabBarInactiveTintColor: "#737373",
        tabBarStyle: {
          height: 66,
          paddingBottom: 8,
          paddingTop: 6,
          backgroundColor: "#FFFFFF",
          borderTopColor: "#E5E5E5",
          borderTopWidth: 1,
        },
        tabBarLabelStyle: {
          fontFamily: "Geist_500Medium",
          fontSize: 11,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "POS",
          tabBarIcon: ({ color, focused }) => (
            <View className={`px-3 py-1 rounded-full ${focused ? "bg-saffron-light" : ""}`}>
              <ShoppingBag size={20} color={focused ? "#F07928" : color} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="tables"
        options={{
          title: "Tables",
          tabBarIcon: ({ color, focused }) => (
            <View className={`px-3 py-1 rounded-full ${focused ? "bg-saffron-light" : ""}`}>
              <Grid2x2 size={20} color={focused ? "#F07928" : color} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: "Orders",
          tabBarIcon: ({ color, focused }) => (
            <View className={`px-3 py-1 rounded-full ${focused ? "bg-saffron-light" : ""}`}>
              <ClipboardList size={20} color={focused ? "#F07928" : color} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="kds"
        options={{
          title: "KDS",
          tabBarIcon: ({ color, focused }) => (
            <View className={`px-3 py-1 rounded-full ${focused ? "bg-saffron-light" : ""}`}>
              <ChefHat size={20} color={focused ? "#F07928" : color} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: "More",
          tabBarIcon: ({ color, focused }) => (
            <View className={`px-3 py-1 rounded-full ${focused ? "bg-saffron-light" : ""}`}>
              <MoreHorizontal size={20} color={focused ? "#F07928" : color} />
            </View>
          ),
        }}
      />
    </Tabs>
  );
}
