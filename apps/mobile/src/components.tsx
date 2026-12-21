import React from "react";
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { useTheme, themed, font } from "./theme";

export function Card({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  return <View style={styles.card}>{children}</View>;
}

export function Title({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  return <Text style={styles.title}>{children}</Text>;
}

export function Muted({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  return <Text style={styles.muted}>{children}</Text>;
}

export function Button({
  label,
  onPress,
  disabled,
  variant = "primary",
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: "primary" | "ghost" | "danger";
}) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === "ghost" && styles.buttonGhost,
        variant === "danger" && styles.buttonDanger,
        (pressed || disabled) && { opacity: 0.6 },
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          variant === "ghost" && { color: colors.emeraldDark },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const { label, ...rest } = props;
  const [focused, focus] = React.useState(false);
  const [revealed, reveal] = React.useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputShell, focused && {borderColor: colors.emeraldDark}]}>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        {...rest}
        secureTextEntry={props.secureTextEntry && !revealed}
        onFocus={e => { focus(true); props.onFocus?.(e); }}
        onBlur={e => { focus(false); props.onBlur?.(e); }}
        selectionColor={colors.emeraldDark}
        style={[styles.input, props.style]}
      />
      {props.secureTextEntry && <Pressable accessibilityRole="button"
        accessibilityLabel={revealed ? "Ocultar senha" : "Mostrar senha"}
        onPress={() => reveal(v => !v)} style={{padding: 12, minHeight: 48, justifyContent: "center"}}>
        <Text style={{fontFamily: font.bold, color: colors.emeraldDark}}>{revealed ? "Ocultar" : "Mostrar"}</Text>
      </Pressable>}
      </View>
    </View>
  );
}

export function Loading({ label = "Carregando…" }: { label?: string }) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const opacity = React.useRef(new Animated.Value(1)).current;
  React.useEffect(() => {
    let live = true;
    const loop = Animated.loop(
      Animated.sequence(
        [0.4, 1].map((toValue) =>
          Animated.timing(opacity, {
            toValue,
            duration: 620,
            useNativeDriver: true,
            isInteraction: false,
          }),
        ),
      ),
    );
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (live && !reduce) loop.start();
    });
    return () => {
      live = false;
      loop.stop();
    };
  }, [opacity]);
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <Animated.View style={{ width: "80%", gap: 9, opacity }}>
        {[100, 68, 83].map((n) => (
          <View
            key={n}
            style={{
              height: 14,
              width: `${n}%`,
              backgroundColor: colors.border,
              borderRadius: 5,
            }}
          />
        ))}
      </Animated.View>
      <Muted>{label}</Muted>
    </View>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  return (
    <View style={styles.center}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {hint ? <Muted>{hint}</Muted> : null}
    </View>
  );
}

export function ErrorBox({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  return (
    <View accessibilityRole="alert" style={{padding: 14, borderRadius: 12, gap: 10, backgroundColor: colors.dangerBg}}>
      <Text style={{ color: colors.danger, fontFamily: font.medium }}>
        {message}
      </Text>
      {onRetry ? (
        <Button label="Tentar de novo" variant="ghost" onPress={onRetry} />
      ) : null}
    </View>
  );
}

export function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text style={[styles.chipText, active && { color: "#fff" }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function RowLine({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  return (
    <View style={styles.rowLine}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const sheet = themed(colors => StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  title: { fontFamily: font.bold, fontSize: 21, letterSpacing: -0.5, color: colors.text },
  muted: { lineHeight: 20, fontFamily: font.regular, fontSize: 14, color: colors.muted },
  label: { fontFamily: font.medium, fontSize: 14, color: colors.text },
  inputShell: {
    flexDirection: "row", alignItems: "center", borderColor: colors.outline,
    borderWidth: 1.5, borderRadius: 12, backgroundColor: colors.card,
  },
  input: {
    flex: 1, minHeight: 50, borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: font.regular,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.card,
  },
  button: {
    backgroundColor: colors.emerald,
    borderRadius: 12,
    minHeight: 50, justifyContent: "center", paddingHorizontal: 14,
    paddingVertical: 13,
    alignItems: "center",
  },
  buttonGhost: {
    backgroundColor: colors.tint,
    borderColor: colors.border,
    borderWidth: 1,
  },
  buttonDanger: { backgroundColor: "#B42318" },
  buttonText: { textAlign: "center", fontFamily: font.bold, fontSize: 16, color: "#fff" },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 24,
  },
  emptyTitle: {
    fontFamily: font.bold,
    fontSize: 17,
    color: colors.text,
    textAlign: "center",
  },
  chip: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12, minHeight: 44, justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.card,
  },
  chipActive: { backgroundColor: colors.emerald, borderColor: colors.emeraldDark },
  chipText: { fontFamily: font.medium, fontSize: 14, color: colors.text },
  rowLine: { flexDirection: "row", justifyContent: "space-between", gap: 16 },
  rowValue: {
    fontFamily: font.medium,
    fontSize: 14,
    color: colors.text,
    flexShrink: 1,
    textAlign: "right",
  },
}));
