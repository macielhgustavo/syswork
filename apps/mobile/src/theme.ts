import React from "react";
import * as SecureStore from "expo-secure-store";
import { Appearance } from "react-native";

export const font = {
  regular: "Geist_400Regular",
  medium: "Geist_500Medium",
  bold: "Geist_700Bold",
};

export const light = {
  petrol: "#102A48",
  petrolLight: "#173A57",
  emerald: "#065DDB",
  emeraldDark: "#0054C6",
  bg: "#F4F6F9",
  card: "#FFFFFF",
  text: "#101D30",
  muted: "#506075",
  border: "#DEE4EB",
  outline: "#778CA3",
  danger: "#AE281C",
  dangerBg: "#FFF0ED",
  warning: "#914800",
  warningBg: "#FFF4DE",
  success: "#096748",
  successBg: "#E4F7EF",
  tint: "#E6F0FF",
};
export type Palette = typeof light;
export const night: Palette = {
  ...light,
  bg: "#090F18",
  card: "#141F2D",
  text: "#F1F7FF",
  muted: "#B0C3D8",
  border: "#293746",
  outline: "#7189A3",
  emeraldDark: "#8CBEFF",
  tint: "#162F50",
  warning: "#FFD18A",
  warningBg: "#3A2A16",
  success: "#79E2B9",
  successBg: "#12392F",
  danger: "#FFABA0",
  dangerBg: "#41252B",
};

// Resolve once per palette, even inside long lists.
export function themed<T>(build: (palette: Palette) => T) {
  const day = build(light);
  const evening = build(night);
  return (palette: Palette) => (palette === night ? evening : day);
}

const key = "syswork.appearance.v1";
export const Theme = React.createContext({
  colors: light,
  dark: false,
  saving: false,
  failed: false,
  select: (_dark: boolean) => {},
});
export function useTheme() {
  return React.useContext(Theme);
}

export function useAppearance() {
  const [dark, setDark] = React.useState<boolean | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(key).then(
      (v) => {
        if (active) setDark(v === "dark");
      },
      () => {
        if (active) {
          setFailed(true);
          setDark(false);
        }
      },
    );
    return () => {
      active = false;
    };
  }, []);
  React.useEffect(() => {
    if (dark !== null) Appearance.setColorScheme(dark ? "dark" : "light");
  }, [dark]);
  const select = React.useCallback(
    (next: boolean) => {
      if (saving || (dark === next && !failed)) return;
      setDark(next);
      setSaving(true);
      setFailed(false);
      void SecureStore.setItemAsync(key, next ? "dark" : "light")
        .catch(() => setFailed(true))
        .finally(() => setSaving(false));
    },
    [dark, failed, saving],
  );
  return React.useMemo(
    () =>
      dark === null
        ? null
        : {
            colors: dark ? night : light,
            dark,
            saving,
            failed,
            select,
          },
    [dark, failed, saving, select],
  );
}
