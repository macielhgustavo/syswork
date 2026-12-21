import { Motion, useMotionPreference } from "./src/craft";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FieldScreen } from "./src/screens/Field";
import { can } from "../../packages/domain";
import {
  Geist_400Regular,
  Geist_500Medium,
  Geist_700Bold,
  useFonts,
} from "@expo-google-fonts/geist";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import {
  NavigationContainer,
  DarkTheme,
  DefaultTheme,
} from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "./src/auth";
import { Loading } from "./src/components";
import { HomeScreen } from "./src/screens/Home";
import { LoginScreen } from "./src/screens/Login";
import { SettingsScreen } from "./src/screens/Settings";
import { SyncScreen } from "./src/screens/Sync";
import {
  InspectionScreen,
  TireDetailScreen,
  TiresScreen,
} from "./src/screens/Tires";
import { VehicleDetailScreen, VehiclesScreen } from "./src/screens/Vehicles";
import { font, Theme, useAppearance, useTheme, themed } from "./src/theme";
import { PatioIcon, type PatioGlyph } from "./src/PatioIcon";

export type PatioTabs = {
  Inicio: undefined;
  Campo: undefined;
  Veiculos: undefined;
  Pneus: { unchecked: boolean; request: number } | undefined;
  Ajustes: undefined;
  Sincronizar: undefined;
};
type Routes = {
  Patio: undefined;
  VehicleDetail: { id: string; plate: string };
  TireDetail: { id: string; fireNumber: string };
  Inspection: {
    id: string;
    fireNumber: string;
    baseVersion?: number;
    round?: import("./src/round").Round;
    location?: string;
    fromMap?: boolean;
  };
  Sincronizar: undefined;
};
const Tab = createBottomTabNavigator<PatioTabs>();
const Stack = createNativeStackNavigator<Routes>();
const stackOptions = themed((colors) => ({
  animation: "slide_from_right" as const,
  headerStyle: { backgroundColor: colors.card },
  headerTintColor: colors.text,
  headerShadowVisible: false,
  headerTitleStyle: { fontFamily: font.bold },
  contentStyle: { backgroundColor: colors.bg },
}));

function tabIcon(name: PatioGlyph) {
  return ({ color }: { color: string }) => (
    <PatioIcon name={name} color={color} size={21} />
  );
}

function Root() {
  const motion = React.useContext(Motion);
  const { dark, colors } = useTheme();
  const base = dark ? DarkTheme : DefaultTheme;
  const { me, booting } = useAuth();
  if (booting) return <Loading label="Abrindo o Syswork…" />;
  if (!me) return <LoginScreen />;
  return (
    <NavigationContainer
      theme={{
        ...base,
        colors: {
          ...base.colors,
          background: colors.bg,
          card: colors.card,
          text: colors.text,
          primary: colors.emeraldDark,
          border: colors.border,
        },
      }}
      key={me.member + me.role}
    >
      <Stack.Navigator
        screenOptions={{
          ...stackOptions(colors),
          animation: motion ? "slide_from_right" : "none",
        }}
      >
        <Stack.Screen
          name="Patio"
          component={Tabs}
          options={{ headerShown: false }}
        />
        {can(me.role, "fleet_view") && (
          <>
            <Stack.Screen
              name="VehicleDetail"
              component={VehicleDetailScreen}
              options={({ route }) => ({ title: route.params.plate })}
            />
            <Stack.Screen
              name="TireDetail"
              component={TireDetailScreen}
              options={{ title: "Prontuário" }}
            />
          </>
        )}
        {can(me.role, "inspect") && (
          <Stack.Screen
            name="Inspection"
            component={InspectionScreen}
            options={{
              title: "Aferição",
              animation: motion ? "fade_from_bottom" : "none",
            }}
          />
        )}
        {can(me.role, "inspect") && me.role !== "motorista" && (
          <Stack.Screen
            name="Sincronizar"
            component={SyncScreen}
            options={{ title: "Envios" }}
          />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
function Tabs() {
  const { colors } = useTheme();
  const { me, queue } = useAuth();
  const inset = useSafeAreaInsets();
  const { fontScale, width } = useWindowDimensions();
  if (!me) return null;
  return (
    <Tab.Navigator
      backBehavior="history"
      initialRouteName={me.role === "motorista" ? "Campo" : "Inicio"}
      screenOptions={{
        headerStyle: { backgroundColor: colors.card },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        headerTitleStyle: { fontFamily: font.bold },
        tabBarActiveTintColor: colors.emeraldDark,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontFamily: font.medium, fontSize: 11 },
        tabBarShowLabel: width / fontScale >= 265,
        tabBarStyle: {
          height: inset.bottom + 62,
          paddingTop: 6,
          backgroundColor: colors.card,
          borderTopColor: colors.border,
        },
        tabBarHideOnKeyboard: true,
        tabBarBadgeStyle: { backgroundColor: colors.emerald, color: "#fff" },
        tabBarLabelPosition: "below-icon",
      }}
    >
      {me.role !== "motorista" && (
        <>
          <Tab.Screen
            name="Inicio"
            component={HomeScreen}
            options={{
              title: "Pátio",
              headerShown: false,
              tabBarLabel: "Pátio",
              tabBarBadge: queue.length || undefined,
              tabBarIcon: tabIcon("home"),
            }}
          />
          <Tab.Screen
            name="Veiculos"
            component={VehiclesScreen}
            options={{
              title: "Veículos",
              tabBarIcon: tabIcon("vehicle"),
            }}
          />
          <Tab.Screen
            name="Pneus"
            component={TiresScreen}
            options={{
              title: "Pneus",
              tabBarIcon: tabIcon("tire"),
            }}
          />
        </>
      )}
      {["admin", "gestor_frota", "motorista"].includes(me.role) && (
        <Tab.Screen
          name="Campo"
          component={FieldScreen}
          options={{
            title: "Inspeções",
            tabBarLabel: "Campo",
            tabBarIcon: tabIcon("inspection"),
          }}
        />
      )}
      {me.role === "motorista" && (
        <Tab.Screen
          name="Sincronizar"
          component={SyncScreen}
          options={{
            title: "Sincronização",
            tabBarLabel: "Envios",
            tabBarAccessibilityLabel: "Sincronização",
            tabBarIcon: tabIcon("sync"),
            tabBarBadge: queue.length > 0 ? queue.length : undefined,
          }}
        />
      )}
      <Tab.Screen
        name="Ajustes"
        component={SettingsScreen}
        options={{
          title: "Ajustes",
          tabBarLabel: "Ajustes",
          tabBarIcon: tabIcon("settings"),
        }}
      />
    </Tab.Navigator>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_700Bold,
  });
  const theme = useAppearance();
  const motion = useMotionPreference();
  if (!fontsLoaded || !theme) return null;
  return (
    <SafeAreaProvider>
      <Theme.Provider value={theme}>
        <StatusBar style={theme.dark ? "light" : "dark"} />
        <AuthProvider>
          <Motion.Provider value={motion}>
            <Root />
          </Motion.Provider>
        </AuthProvider>
      </Theme.Provider>
    </SafeAreaProvider>
  );
}
