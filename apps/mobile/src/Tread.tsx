import React from "react";
import Svg, { Path, Rect } from "react-native-svg";
import { useTheme } from "./theme";

// The same three zones as the manual tread-depth form. No inferred readings.
export function Tread({ zone }: { zone?: number }) {
  const { colors } = useTheme();
  return <Svg accessible={false} width="100%" height={52} viewBox="0 0 300 52" preserveAspectRatio="none">
    {[0,1,2].map(index => {
      const ink = zone === index ? colors.emeraldDark : colors.muted;
      const x = index * 101;
      return <React.Fragment key={index}>
        <Rect x={x} y={2} width={98} height={48} rx={6}
          fill={zone === index ? colors.tint : colors.bg} />
        {[0,1,2,3].map(i => {
          const y = 6 + i * 11;
          return <Path key={i} stroke={ink} strokeWidth={2} fill="none" strokeLinecap="round"
            opacity={zone === undefined ? 0.42 : zone === index ? 1 : 0.32}
            d={index === 1 ? `M110 ${y} l40 7 40 -7` :
              index === 0 ? `M5 ${y} h36 l20 7 h31` : `M295 ${y} h-36 l-20 7 h-31`} />;
        })}
      </React.Fragment>;
    })}
  </Svg>;
}
