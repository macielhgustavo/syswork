import React from "react";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { Motion, radius, type, space, depth } from "./craft";
import { PatioIcon, type PatioGlyph } from "./PatioIcon";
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
  icon,
  busy,
  variant = "primary",
}: {
  icon?: PatioGlyph;
  busy?: boolean;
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
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === "ghost" && styles.buttonGhost,
        variant === "danger" && styles.buttonDanger,
        (pressed || disabled) && { opacity: 0.6 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color="#fff" />
      ) : (
        icon && (
          <PatioIcon
            name={icon}
            color={variant === "ghost" ? colors.emeraldDark : "#fff"}
            size={20}
          />
        )
      )}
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

export function Field(
  props: TextInputProps & {
    label: string;
    search?: boolean;
    inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  },
) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const { label, search, inputRef, ...rest } = props;
  const [focused, focus] = React.useState(false);
  const [revealed, reveal] = React.useState(false);
  return (
    <View style={{ gap: 6 }}>
      {!search && <Text style={styles.label}>{label}</Text>}
      <View
        style={[
          styles.inputShell,
          search && { paddingLeft: 14 },
          focused && { borderColor: colors.emeraldDark },
        ]}
      >
        {search && <PatioIcon name="search" color={colors.muted} size={20} />}
        <TextInput
          ref={inputRef}
          returnKeyType={search ? "search" : undefined}
          accessibilityLabel={label}
          placeholderTextColor={colors.muted}
          {...rest}
          secureTextEntry={props.secureTextEntry && !revealed}
          onFocus={(e) => {
            focus(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            focus(false);
            props.onBlur?.(e);
          }}
          selectionColor={colors.emeraldDark}
          style={[styles.input, props.style]}
        />
        {search && !!props.value && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Limpar busca"
            style={{ padding: 14 }}
            onPress={() => props.onChangeText?.("")}
          >
            <PatioIcon name="close" color={colors.muted} size={20} />
          </Pressable>
        )}
        {props.secureTextEntry && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              (revealed ? "Ocultar " : "Mostrar ") + label.toLowerCase()
            }
            onPress={() => reveal((v) => !v)}
            style={{
              padding: 12,
              minWidth: 48,
              minHeight: 48,
              justifyContent: "center",
            }}
          >
            <PatioIcon name={revealed ? "hide" : "eye"} color={colors.muted} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function Loading({ label = "Carregando…" }: { label?: string }) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const motion = React.useContext(Motion);
  const opacity = React.useRef(new Animated.Value(1)).current;
  React.useEffect(() => {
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
    if (motion) loop.start();
    else opacity.setValue(1);
    return () => {
      loop.stop();
    };
  }, [opacity, motion]);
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
  return (
    <View
      accessibilityRole="alert"
      style={{
        padding: 14,
        borderRadius: radius.control,
        gap: 10,
        backgroundColor: colors.dangerBg,
      }}
    >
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

const sheet = themed((colors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      elevation: depth.surface,
      borderRadius: radius.group,
      padding: space.lg,
      gap: 10,
    },
    title: {
      fontFamily: font.bold,
      fontSize: type.title,
      letterSpacing: -0.5,
      color: colors.text,
    },
    muted: {
      lineHeight: 20,
      fontFamily: font.regular,
      fontSize: 14,
      color: colors.muted,
    },
    label: { fontFamily: font.medium, fontSize: 14, color: colors.text },
    inputShell: {
      flexDirection: "row",
      alignItems: "center",
      borderColor: colors.outline,
      borderWidth: 1,
      borderRadius: radius.control,
      backgroundColor: colors.card,
    },
    input: {
      flex: 1,
      minHeight: 50,
      borderRadius: radius.control,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontFamily: font.regular,
      fontSize: 16,
      color: colors.text,
      backgroundColor: colors.card,
    },
    button: {
      backgroundColor: colors.emerald,
      borderRadius: radius.control,
      flexDirection: "row",
      gap: 10,
      minHeight: 50,
      justifyContent: "center",
      paddingHorizontal: 14,
      paddingVertical: 13,
      alignItems: "center",
    },
    buttonGhost: {
      backgroundColor: colors.tint,
    },
    buttonDanger: { backgroundColor: "#B42318" },
    buttonText: {
      flexShrink: 1,
      textAlign: "center",
      fontFamily: font.bold,
      fontSize: 16,
      color: "#fff",
    },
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
      borderRadius: radius.control,
      minHeight: 48,
      justifyContent: "center",
      paddingHorizontal: 14,
      paddingVertical: 8,
      backgroundColor: colors.card,
    },
    chipActive: {
      backgroundColor: colors.petrolLight,
      borderColor: colors.emeraldDark,
    },
    chipText: { fontFamily: font.medium, fontSize: 14, color: colors.text },
    rowLine: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      columnGap: 12,
      rowGap: 4,
    },
    rowValue: {
      fontFamily: font.medium,
      fontSize: 14,
      color: colors.text,
      flexShrink: 1,
      textAlign: "right",
    },
  }),
);
