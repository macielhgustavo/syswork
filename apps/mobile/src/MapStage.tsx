import { PatioIcon } from "./PatioIcon";
import { Motion } from "./craft";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useRef, useState } from "react";
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  View,
  type GestureResponderEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Muted } from "./components";
import { useTheme } from "./theme";

function span(e: GestureResponderEvent) {
  const [a, b] = e.nativeEvent.touches;
  return b && a ? Math.hypot(b.pageX - a.pageX, b.pageY - a.pageY) : 0;
}
const limit = (n: number, r: number) => Math.max(-r, Math.min(n, r));
export function MapStage({
  ratio,
  children,
  close,
  detail,
  summary,
  step,
}: {
  summary: string;
  step: (direction: number) => void;
  ratio: number;
  children: React.ReactNode;
  close: () => void;
  detail: () => void;
}) {
  const motion = React.useContext(Motion);
  const { colors, dark } = useTheme();
  const [box, set] = useState({ width: 0, height: 0 });
  const width = Math.min(box.width, box.height * ratio),
    height = width / ratio;
  const anim = useRef({
    x: new Animated.Value(0),
    y: new Animated.Value(0),
    zoom: new Animated.Value(1),
  }).current;
  const state = useRef({ x: 0, y: 0, z: 1 });
  const frame = useRef<React.ComponentRef<typeof View>>(null);
  const center = useRef({ x: 0, y: 0 });
  const controls = useMemo(() => {
    let start = state.current,
      d = 0;
    let focusX = 0,
      focusY = 0;
    // Coordenadas da tela independem do pneu ou da legenda sob cada dedo.
    function beginPinch(e: GestureResponderEvent) {
      const [a, b] = e.nativeEvent.touches;
      start = state.current;
      d = span(e);
      if (a && b) {
        focusX = (a.pageX + b.pageX) / 2 - center.current.x;
        focusY = (a.pageY + b.pageY) / 2 - center.current.y;
      }
    }
    function update(x: number, y: number, z: number) {
      z = Math.min(4, Math.max(1, z));
      x = limit(x, (width * (z - 1)) / 2);
      y = limit(y, (height * (z - 1)) / 2);
      state.current = { x, y, z };
      anim.x.setValue(x);
      anim.y.setValue(y);
      anim.zoom.setValue(z);
    }
    const pan = PanResponder.create({
      onMoveShouldSetPanResponderCapture: (e, g) =>
        span(e) > 0 || Math.hypot(g.dx, g.dy) > 6,
      onPanResponderGrant: (e) => {
        beginPinch(e);
      },
      onPanResponderMove: (e, g) => {
        const next = span(e);
        if (next && !d) beginPinch(e);
        if (d && !next) return;
        const z = Math.min(4, Math.max(1, start.z * (d ? next / d : 1)));
        const [a, b] = e.nativeEvent.touches;
        if (a && b && d) {
          const x = (a.pageX + b.pageX) / 2 - center.current.x;
          const y = (a.pageY + b.pageY) / 2 - center.current.y;
          update(
            x - ((focusX - start.x) * z) / start.z,
            y - ((focusY - start.y) * z) / start.z,
            z,
          );
        } else update(start.x + g.dx, start.y + g.dy, z);
      },
    });
    return {
      pan,
      reset: () => update(0, 0, 1),
      zoom: () => update(0, 0, state.current.z >= 4 ? 1 : state.current.z + 1),
    };
  }, [anim, height, width]);
  return (
    <Modal
      visible
      onRequestClose={close}
      animationType={motion ? "fade" : "none"}
    >
      <SafeAreaView
        style={{ flex: 1, backgroundColor: colors.bg, padding: 14, gap: 12 }}
      >
        <StatusBar style={dark ? "light" : "dark"} />
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "space-between",
          }}
        >
          <Button variant="ghost" label="Fechar" onPress={close} />
          <Button variant="ghost" label="Ampliar" onPress={controls.zoom} />
          <Button variant="ghost" label="Centrar" onPress={controls.reset} />
        </View>
        <Muted>Use dois dedos para ampliar e arraste para explorar.</Muted>
        <View
          ref={frame}
          onLayout={(e) => {
            set(e.nativeEvent.layout);
            frame.current?.measureInWindow((x, y, w, h) => {
              center.current = { x: x + w / 2, y: y + h / 2 };
            });
          }}
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            overflow: "hidden",
          }}
          {...controls.pan.panHandlers}
        >
          {width > 0 && (
            <Animated.View
              style={{
                width,
                height,
                transform: [
                  { translateX: anim.x },
                  { translateY: anim.y },
                  { scale: anim.zoom },
                ],
              }}
            >
              {children}
            </Animated.View>
          )}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Posição anterior"
            onPress={() => {
              controls.reset();
              step(-1);
            }}
            style={{ padding: 13, transform: [{ rotate: "180deg" }] }}
          >
            <PatioIcon name="chevron" color={colors.emeraldDark} />
          </Pressable>
          <View
            accessibilityLiveRegion="polite"
            style={{ flex: 1, alignItems: "center" }}
          >
            <Muted>{summary}</Muted>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Próxima posição"
            onPress={() => {
              controls.reset();
              step(1);
            }}
            style={{ padding: 13 }}
          >
            <PatioIcon name="chevron" color={colors.emeraldDark} />
          </Pressable>
        </View>
        <Button label="Diagnóstico da posição" onPress={detail} />
      </SafeAreaView>
    </Modal>
  );
}
