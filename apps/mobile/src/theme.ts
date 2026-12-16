import { Appearance } from "react-native";
export const dark = Appearance.getColorScheme() === "dark";
const light = {
  petrol: "#0A1E33",
  petrolLight: "#173A57",
  emerald: "#0B6CB8",
  emeraldDark: "#095F9F",
  bg: "#F2F8FD",
  card: "#FFFFFF",
  text: "#0A1E33",
  muted: "#54687B",
  border: "#D6EAF8",
  danger: "#B42318",
  warning: "#B54708",
  warningBg: "#FFFAEB",
  successBg: "#ECFDF3",
};

export const font = {
  regular: "Geist_400Regular",
  medium: "Geist_500Medium",
  bold: "Geist_700Bold",
};
export const colors = dark
  ? {
      ...light,
      bg: "#0A1A2B",
      card: "#10263B",
      text: "#EAF4FD",
      muted: "#A9BDD0",
      border: "#365472",
      emeraldDark: "#83C8FF",
      warning: "#FFD48C",
      warningBg: "#392B16",
      successBg: "#173A57",
      danger: "#FFA79F",
    }
  : light;
