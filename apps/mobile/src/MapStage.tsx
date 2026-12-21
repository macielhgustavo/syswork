import { Motion } from "./craft";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useRef, useState } from "react";
import {
  Animated,
  Modal,
  PanResponder,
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
}: {
  summary: string;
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
  const controls = useMemo(() => {
    let start = state.current,
      d = 0;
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
        start = state.current;
        d = span(e);
      },
      onPanResponderMove: (e, g) => {
        const next = span(e);
        if (next && !d) d = next;
        if (d && !next) return;
        const z = Math.min(4, Math.max(1, start.z * (d ? next / d : 1)));
        const [a, b] = e.nativeEvent.touches;
        if (a && b && d) {
          const x = (a.locationX + b.locationX - width) / 2;
          const y = (a.locationY + b.locationY - height) / 2;
          update(
            start.x + g.dx + (x - start.x) * (1 - z / start.z),
            start.y + g.dy + (y - start.y) * (1 - z / start.z),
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
          onLayout={(e) => set(e.nativeEvent.layout)}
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
        <Muted>{summary}</Muted>
        <Button label="Diagnóstico da posição" onPress={detail} />
      </SafeAreaView>
    </Modal>
  );
}
