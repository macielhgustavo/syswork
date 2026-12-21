import React from "react";
import Svg, { Path, Rect } from "react-native-svg";
import { Pressable, Text, View } from "react-native";
import { font, useTheme } from "./theme";
import { LEGAL_MIN_GROOVE } from "../../../packages/domain/frota";

const labels = ["Externo", "Central", "Interno"];
export function Tread({
  zone,
  readings,
  select,
}: {
  zone?: number;
  readings: (number | null)[];
  select?: (index: number) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      {labels.map((label, i) => {
        const n = readings[i];
        const critical = n != null && n < LEGAL_MIN_GROOVE;
        const tint = critical
          ? colors.danger
          : zone === i
            ? colors.emeraldDark
            : colors.text;
        const value = n == null ? "—" : (n / 10).toFixed(1).replace(".", ",");
        const content = (
          <>
            <Svg
              width="100%"
              height={54}
              viewBox="0 0 100 54"
              preserveAspectRatio="none"
              accessible={false}
            >
              <Rect
                width="100"
                height="54"
                rx="7"
                fill={zone === i ? colors.emerald : "#233449"}
              />
              <Path d="M0 12H100 M0 42H100" stroke="#60718A" opacity=".55" />
              {[0, 1, 2, 3, 4].map((x) => (
                <Path
                  key={x}
                  d={
                    i === 1
                      ? "M0 0L7 27L0 54"
                      : i === 0
                        ? "M0 0V14L8 29V54"
                        : "M8 0V25L0 40V54"
                  }
                  transform={"translate(" + (x * 21 + 4) + " 0)"}
                  fill="none"
                  stroke="#091320"
                  strokeWidth={4}
                />
              ))}
              <Path
                d="M48 1H52V53H48Z"
                fill={critical ? "#FF8269" : zone === i ? "white" : "#83BDFF"}
              />
            </Svg>
            {!select && (
              <Text
                style={{
                  color: colors.muted,
                  fontFamily: font.medium,
                  fontSize: 13,
                }}
              >
                {label}
              </Text>
            )}
            {(!select || n != null) && (
              <Text
                style={{
                  fontFamily: font.bold,
                  fontVariant: ["tabular-nums"],
                  color: tint,
                  fontSize: 16,
                }}
              >
                {value}
                {n != null ? " mm" : ""}
              </Text>
            )}
          </>
        );
        const style = { flex: 1, gap: 5, alignItems: "center" as const };
        return select ? (
          <Pressable
            key={label}
            style={style}
            accessibilityRole="button"
            accessibilityLabel={
              label + ", " + value + " mm" + (critical ? ", crítico" : "")
            }
            accessibilityState={{ selected: zone === i }}
            onPress={() => select(i)}
          >
            {content}
          </Pressable>
        ) : (
          <View key={label} style={style}>
            {content}
          </View>
        );
      })}
    </View>
  );
}
