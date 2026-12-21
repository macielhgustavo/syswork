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
  type NavigatorScreenParams,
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
  Veiculos: NavigatorScreenParams<VehicleParams> | undefined;
  Pneus: NavigatorScreenParams<TireParams> | undefined;
  Sincronizar: undefined;
  Ajustes: undefined;
};
const Tab = createBottomTabNavigator<PatioTabs>();
type VehicleParams = {
  Vehicles: undefined;
  VehicleDetail: { id: string; plate: string };
};
const VehicleStack = createNativeStackNavigator<VehicleParams>();
type TireParams = {
  Tires: undefined;
  TireDetail: { id: string; fireNumber: string };
  Inspection: { id: string; fireNumber: string; baseVersion?: number; round?: import("./src/round").Round };
};
const TireStack = createNativeStackNavigator<TireParams>();

const stackOptions = themed(colors => ({
  animation:"slide_from_right" as const,
  headerStyle: { backgroundColor: colors.card },
  headerTintColor: colors.text,
          headerShadowVisible: false,
  headerTitleStyle: { fontFamily: font.bold },
  contentStyle: { backgroundColor: colors.bg },
}));

function VehiclesTab() {
  return (
    <VehicleStack.Navigator screenOptions={stackOptions(useTheme().colors)}>
      <VehicleStack.Screen
        name="Vehicles"
        component={VehiclesScreen}
        options={{ title: "Veículos" }}
      />
      <VehicleStack.Screen
        name="VehicleDetail"
        component={VehicleDetailScreen}
        options={({ route }) => ({
          title: (route.params as { plate?: string })?.plate ?? "Veículo",
        })}
      />
    </VehicleStack.Navigator>
  );
}

function TiresTab() {
  return (
    <TireStack.Navigator screenOptions={stackOptions(useTheme().colors)}>
      <TireStack.Screen
        name="Tires"
        component={TiresScreen}
        options={{ title:"Pneus" }}
      />
      <TireStack.Screen
        name="TireDetail"
        component={TireDetailScreen}
        options={({ route }) => ({
          title: `Pneu ${(route.params as { fireNumber?: string })?.fireNumber ?? ""}`,
        })}
      />
      <TireStack.Screen
        name="Inspection"
        component={InspectionScreen}
        options={{ title: "Nova aferição" }}
      />
    </TireStack.Navigator>
  );
}

function tabIcon(name: PatioGlyph) {
  return ({ color }: { color: string }) => <PatioIcon name={name} color={color} size={21} />;
}

function Root() {
  const { dark, colors } = useTheme();
  const base = dark ? DarkTheme : DefaultTheme;
  const { me, booting, queue } = useAuth();
  if (booting) return <Loading label="Abrindo o Syswork…" />;
  if (!me) return <LoginScreen />;
  return (
    <NavigationContainer
      theme={{ ...base, colors: { ...base.colors, background: colors.bg, card: colors.card, text: colors.text, primary: colors.emeraldDark, border: colors.border } }}
      key={me.member + me.role}
    >
      <Tab.Navigator
        initialRouteName={me.role === "motorista" ? "Campo" : "Inicio"}
        screenOptions={{
          headerStyle: { backgroundColor: colors.card },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          headerTitleStyle: { fontFamily: font.bold },
          tabBarActiveTintColor: colors.emeraldDark,
          tabBarInactiveTintColor: colors.muted,
          tabBarLabelStyle: { fontFamily: font.medium, fontSize: 11 },
          tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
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
                tabBarLabel: "Início",
                tabBarIcon: tabIcon("home"),
              }}
            />
            <Tab.Screen
              name="Veiculos"
              component={VehiclesTab}
              options={{
                headerShown: false,
                tabBarLabel: "Veículos",
                tabBarIcon: tabIcon("vehicle"),
              }}
            />
            <Tab.Screen
              name="Pneus"
              component={TiresTab}
              options={{
                headerShown: false,
                tabBarLabel: "Pneus",
                tabBarIcon: tabIcon("tire"),
              }}
            />
          </>
        )}
        {["admin", "gestor_frota", "motorista"].includes(me.role) && (
          <Tab.Screen
            name="Campo"
            component={FieldScreen}
            options={{ title: "Inspeções", tabBarLabel: "Campo", tabBarIcon: tabIcon("inspection") }}
          />
        )}
        {(can(me.role, "inspect") || me.role === "motorista") && (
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
            title: "Configurações",
            tabBarLabel: "Ajustes",
            tabBarIcon: tabIcon("settings"),
          }}
        />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_700Bold,
  });
  const theme = useAppearance();
  if (!fontsLoaded || !theme) return null;
  return (
    <SafeAreaProvider>
      <Theme.Provider value={theme}>
      <StatusBar style={theme.dark ? "light" : "dark"} />
      <AuthProvider>
        <Root />
      </AuthProvider>
      </Theme.Provider>
    </SafeAreaProvider>
  );
}
