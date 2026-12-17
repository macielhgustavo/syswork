import { Appearance } from "react-native";
export const dark = Appearance.getColorScheme() === "dark";
const light = {
  petrol: "#0B1C31",
  petrolLight: "#173A57",
  emerald: "#095FC5",
  emeraldDark: "#095F9F",
  bg: "#F2F5F9",
  card: "#FFFFFF",
  text: "#0B1C31",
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
      bg: "#081423",
      card: "#101F32",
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
