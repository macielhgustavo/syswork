import React from "react";
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import { font, useTheme } from "./theme";
import { PatioIcon, type PatioGlyph } from "./PatioIcon";

export const space = { xs: 4, sm: 8, md: 12, lg: 16, page: 20, section: 24 };
export const radius = { control: 12, group: 18, sheet: 26 };
export const type = {
  caption: 12,
  body: 15,
  action: 16,
  title: 21,
  display: 31,
};
export const depth = { surface: 0, floating: 3, panel: 8 };
export const Motion = React.createContext(false);
export function useMotionPreference() {
  const [motion, allow] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (live) allow(!v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (v) =>
      allow(!v),
    );
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return motion;
}
export function feedback(success = false) {
  void Haptics.performAndroidHapticsAsync(
    success
      ? Haptics.AndroidHaptics.Confirm
      : Haptics.AndroidHaptics.Segment_Tick,
  ).catch(() => {});
}
export function Reveal({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  const enabled = React.useContext(Motion);
  const progress = React.useRef(new Animated.Value(enabled ? 0 : 1)).current;
  React.useEffect(() => {
    if (!enabled) {
      progress.setValue(1);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 155,
      isInteraction: false,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, enabled]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [6, 0],
              }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
export function Kicker({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <Text
      style={{
        fontFamily: font.bold,
        color: colors.muted,
        fontSize: type.caption,
        letterSpacing: 1.15,
        textTransform: "uppercase",
      }}
    >
      {children}
    </Text>
  );
}
export function LinkRow({
  title,
  detail,
  icon,
  onPress,
  accent,
  metric,
}: {
  title: string;
  detail?: string;
  icon?: PatioGlyph;
  onPress: () => void;
  accent?: string;
  metric?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      android_ripple={{ color: colors.border }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        minHeight: 64,
        paddingVertical: space.md,
        borderBottomWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed ? colors.bg : undefined,
      })}
    >
      {icon && (
        <PatioIcon name={icon} color={accent ?? colors.muted} size={23} />
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <Text
          style={{
            fontFamily: font.bold,
            fontSize: type.action,
            color: colors.text,
          }}
        >
          {title}
        </Text>
        {!!detail && (
          <Text
            style={{
              fontFamily: font.regular,
              color: colors.muted,
              fontSize: 14,
            }}
          >
            {detail}
          </Text>
        )}
      </View>
      {!!metric && (
        <Text
          style={{
            maxWidth: "42%",
            fontFamily: font.medium,
            color: accent ?? colors.text,
            fontVariant: ["tabular-nums"],
            fontSize: 15,
          }}
        >
          {metric}
        </Text>
      )}
      <PatioIcon name="chevron" color={colors.muted} size={16} />
    </Pressable>
  );
}
export function Disclosure({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const [open, toggle] = React.useState(false);
  const { colors } = useTheme();
  return (
    <View>
      <Pressable
        accessibilityState={{ expanded: open }}
        accessibilityRole="button"
        onPress={() => toggle(!open)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          minHeight: 56,
          borderTopWidth: 1,
          borderColor: colors.border,
        }}
      >
        <Text
          style={{
            flex: 1,
            fontFamily: font.bold,
            color: colors.text,
            fontSize: 17,
          }}
        >
          {title}
        </Text>
        <PatioIcon name={open ? "minus" : "plus"} color={colors.emeraldDark} />
      </Pressable>
      {open && (
        <Reveal style={{ gap: 10, paddingBottom: 12 }}>{children}</Reveal>
      )}
    </View>
  );
}
