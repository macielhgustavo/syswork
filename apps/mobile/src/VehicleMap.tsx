import React, { useMemo, useState, useRef } from "react";
import {
  View,
  Pressable,
  Text,
  Animated,
  AccessibilityInfo,
  ScrollView,
} from "react-native";
import { SvgXml } from "react-native-svg";
import * as Haptics from "expo-haptics";
import { axleLayouts } from "../../../packages/domain/frota";
import {
  arrange,
  WIDTH,
  TW,
  TH,
  chassis,
  tread,
  paints,
} from "../../../packages/domain/vehicle-art";
import { colors, font } from "./theme";
import { Card, Title, Muted, Chip } from "./components";
import type { VehicleDetail, Row } from "./types";
export function VehicleMap({
  data,
  open,
}: {
  data: VehicleDetail;
  open: (id: string, fire: string) => void;
}) {
  const layout = String(data.vehicle.axle_layout);
  const [active, pick] = useState(""),
    [mode, set] = useState("Posição"),
    fade = useRef(new Animated.Value(1)).current;
  const positions = data.positions;
  const geom = useMemo(
    () =>
      axleLayouts[layout]
        ? arrange(
            layout,
            positions.map((p) => ({ code: p.code, axle: Number(p.axle) })),
          )
        : null,
    [layout, positions],
  );
  const picture = useMemo(
    () =>
      !geom
        ? ""
        : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${geom.height}"><defs>${paints}</defs>${chassis(layout)}${positions
            .map((p) => {
              const { x, y } = geom.spots.get(p.code)!;
              return `<g transform="translate(${x} ${y})" opacity="${p.tire ? 1 : 0.24}">${tread}</g>`;
            })
            .join("")}</svg>`,
    [geom, layout, positions],
  );
  if (!geom) return null;
  const chosen =
    positions.find((p) => p.code === active) ??
    positions.find((p) => (p.tire as Row)?.level === "critico") ??
    positions[0];
  const t = chosen?.tire as Row | undefined;
  function choose(code: string) {
    pick(code);
    void Haptics.selectionAsync().catch(() => {});
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!reduced) {
        fade.setValue(0.65);
        Animated.timing(fade, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }).start();
      }
    });
  }
  return (
    <Card>
      <Title>Mapa de eixos</Title>
      <Muted>Frente para cima · {axleLayouts[layout].label}</Muted>
      <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
        {["Posição", "Sulcos", "Pressão"].map((m) => (
          <Chip key={m} active={mode === m} label={m} onPress={() => set(m)} />
        ))}
      </ScrollView>
      <View
        style={{
          width: "100%",
          aspectRatio: WIDTH / geom.height,
          backgroundColor: colors.bg,
          borderRadius: 12,
        }}
      >
        <SvgXml xml={picture} width="100%" height="100%" />
        {positions.map((p) => {
          const tire = p.tire as Row | undefined,
            { x, y } = geom.spots.get(p.code)!;
          const value =
            mode === "Posição"
              ? p.code
              : mode === "Pressão"
                ? tire?.pressure_psi == null
                  ? "—"
                  : tire.pressure_psi + " psi"
                : tire?.min_groove == null
                  ? "—"
                  : Number(tire.min_groove) / 10 + " mm";
          const color = !tire
            ? colors.muted
            : tire.level === "critico"
              ? colors.danger
              : tire.level === "atencao"
                ? colors.warning
                : colors.emeraldDark;
          const on = chosen.code === p.code;
          const side = x + TW / 2 < WIDTH / 2,
            inner = p.code.endsWith("I");
          return (
            <React.Fragment key={p.code}>
              <Pressable
                accessible={false}
                onPress={() => choose(p.code)}
                style={{
                  position: "absolute",
                  top: ((y / geom.height) * 100 + "%") as `${number}%`,
                  left: ((x / WIDTH) * 100 + "%") as `${number}%`,
                  width: ((TW / WIDTH) * 100 + "%") as `${number}%`,
                  height: ((TH / geom.height) * 100 + "%") as `${number}%`,
                  borderWidth: on ? 3 : 1,
                  borderColor: color,
                  borderRadius: 5,
                }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  p.code + " " + (tire?.fire_number ?? "Livre") + " " + value
                }
                accessibilityState={{ selected: on }}
                onPress={() => choose(p.code)}
                style={{
                  position: "absolute",
                  left: side ? "1%" : "78%",
                  top: `${((y + TH / 2 + (p.axle && axleLayouts[layout].axles[Number(p.axle) - 1].dual ? (inner ? 26 : -26) : 0)) / geom.height) * 100}%`,
                  transform: [{ translateY: -12 }],
                  width: "21%",
                  minHeight: 24,
                  borderRadius: 6,
                  borderWidth: on ? 2 : 1,
                  borderColor: color,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: colors.card,
                }}
              >
                <Text style={{ fontFamily: font.bold, fontSize: 12, color }}>
                  {value}
                </Text>
              </Pressable>
            </React.Fragment>
          );
        })}
      </View>
      <Animated.View style={{ opacity: fade }}>
        <Pressable
          disabled={!t}
          accessibilityRole="button"
          onPress={() => t && open(String(t.id), String(t.fire_number))}
          style={{
            padding: 12,
            backgroundColor: colors.bg,
            borderRadius: 10,
            minHeight: 48,
          }}
        >
          <Text style={{ fontFamily: font.bold, color: colors.text }}>
            {chosen?.code} · {String(t?.fire_number ?? "Livre")}
          </Text>
          {!!t && (
            <Muted>
              {String(t.brand)} ·{" "}
              {t.min_groove == null ? "—" : Number(t.min_groove) / 10 + " mm"} ·{" "}
              {String(t.pressure_psi ?? "—")} psi · Abrir →
            </Muted>
          )}
        </Pressable>
      </Animated.View>
    </Card>
  );
}
