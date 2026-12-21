import React from "react";
import Svg, { Path } from "react-native-svg";

const paths = {
  moon: "M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z",
  sun: "M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4L19 5",
  home: "M3 12l9-8 9 8M5.5 10v10h13V10M10 20v-6h4v6",
  vehicle: "M2 6h12v11H2zM14 9h4l4 4v4h-8M5 17a2 2 0 1 0 4 0m8 0a2 2 0 1 0 4 0",
  tire: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 3v4m-2-2h4",
  inspection: "M8 5H5v16h14V5h-3M9 3h6v4H9zM8 13l3 3 5-5",
  sync: "M19 8a8 8 0 0 0-13-2L3 9m0-5v5h5m-3 7a8 8 0 0 0 13 2l3-3m0 5v-5h-5",
  settings: "M3 6h18M3 12h18M3 18h18M8 4v4m8 2v4m-6 2v4",
  arrow: "M5 12h14m-6-6 6 6-6 6",
} as const;

export type PatioGlyph = keyof typeof paths;

export function PatioIcon({ name, color, size = 22 }: {
  name: PatioGlyph;
  color: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path d={paths[name]} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
