import React, { useMemo, useState } from "react";
import { MapStage } from "./MapStage";
import {
  Modal,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SvgXml } from "react-native-svg";
import { Motion, Reveal, feedback } from "./craft";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { axleLayouts } from "../../../packages/domain/frota";
import {
  arrange,
  WIDTH,
  TW,
  TH,
  chassis,
  tread,
  paints,
} from "../../../packages/domain/vehicle-art";
import { Button, Muted } from "./components";
import { PatioIcon } from "./PatioIcon";
import { useTheme, themed, font } from "./theme";
import { fmtDate, num, text, type Row, type VehicleDetail } from "./types";

const modes = ["Posição", "Sulcos", "Pressão"] as const;
type Mode = (typeof modes)[number];
type Position = VehicleDetail["positions"][number];

function axleOf(p: Position) {
  return Number(p.axle) || 0;
}

function toneOf(colors: import("./theme").Palette, tire?: Row) {
  if (!tire) return { label: "Livre", color: colors.muted };
  if (tire.level === "critico")
    return { label: "Sulco crítico", color: colors.danger };
  if (tire.level === "atencao")
    return { label: "Em atenção", color: colors.warning };
  if (tire.level === "ok") return { label: "Sulco OK", color: colors.success };
  return { label: "Sem classificação", color: colors.muted };
}

function reading(tire: Row | undefined, mode: Exclude<Mode, "Posição">) {
  const value = num(tire, [mode === "Pressão" ? "pressure_psi" : "min_groove"]);
  if (value === null) return "—";
  if (mode === "Pressão") return value.toLocaleString("pt-BR") + " psi";
  return (
    (value / 10).toLocaleString("pt-BR", { minimumFractionDigits: 1 }) + " mm"
  );
}

function Choice({
  label,
  hint,
  selected,
  wide,
  onPress,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  wide?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = mapStyles(colors);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={hint ? label + ", " + hint : label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        wide && styles.wide,
        selected && styles.selected,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.choiceLabel, selected && styles.selectedLabel]}>
        {label}
      </Text>
      {hint && (
        <Text style={[styles.choiceHint, selected && styles.selectedLabel]}>
          {hint}
        </Text>
      )}
    </Pressable>
  );
}

export function VehicleMap({
  data,
  open,
  measure,
  pending,
}: {
  measure?: (id: string, fire: string, version: number, code: string) => void;
  pending: string[];
  data: VehicleDetail;
  open: (id: string, fire: string) => void;
}) {
  const { colors } = useTheme();
  const styles = mapStyles(colors);
  const motion = React.useContext(Motion);
  const insets = useSafeAreaInsets();
  const [pin, setPin] = useState("");
  const layout = String(data.vehicle.axle_layout);
  const geometryLayout = Object.hasOwn(axleLayouts, layout)
    ? axleLayouts[layout]
    : undefined;
  const positions = data.positions;
  const [full, expand] = useState(false),
    [sheet, show] = useState(false),
    [origin, preview] = useState("");
  const [active, setActive] = useState("");
  const [mode, setMode] = useState<Mode>("Posição");
  const geom = useMemo(
    () =>
      geometryLayout
        ? arrange(
            layout,
            positions.map((p) => ({ code: p.code, axle: axleOf(p) })),
          )
        : null,
    [geometryLayout, layout, positions],
  );
  const picture = useMemo(
    () =>
      geom
        ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${geom.height}"><defs>${paints}<g id="tirePattern">${tread}</g></defs>${chassis(layout)}${positions
            .map((p) => {
              const spot = geom.spots.get(p.code);
              if (!spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.y))
                return "";
              return `<g transform="translate(${spot.x} ${spot.y})" opacity="${p.tire ? 1 : 0.24}"><use href="#tirePattern"/></g>`;
            })
            .join("")}</svg>`
        : "",
    [geom, layout, positions],
  );
  const axleGroups = useMemo(() => {
    const groups = new Map<number, Position[]>();
    for (const p of positions) {
      const axle = axleOf(p);
      const group = groups.get(axle) ?? [];
      group.push(p);
      groups.set(axle, group);
    }
    return [...groups].sort(([a], [b]) => (a || Infinity) - (b || Infinity));
  }, [positions]);

  if (!geom || positions.length === 0) return null;
  const chosen =
    positions.find((p) => p.code === active) ??
    positions.find((p) => (p.tire as Row | undefined)?.level === "critico") ??
    positions.find((p) => p.tire) ??
    positions[0];
  const currentAxle = axleOf(chosen);
  const currentPositions =
    axleGroups.find(([axle]) => axle === currentAxle)?.[1] ?? [];
  const chosenTire = (chosen.tire ?? undefined) as Row | undefined;
  const chosenTone = toneOf(colors, chosenTire);
  const fire = text(chosenTire, ["fire_number", "fireNumber"], "");
  const inspected = fmtDate(chosenTire?.inspected_at);
  const model = [
    text(chosenTire, ["brand"], ""),
    text(chosenTire, ["model"], ""),
  ]
    .filter(Boolean)
    .join(" ");

  function choose(code: string) {
    if (code === chosen.code) return;
    setActive(code);
    feedback();
  }

  const pinned = positions.find((p) => p.code === pin)?.tire as Row | undefined;
  const version = num(chosenTire, ["version"]);
  const action =
    measure &&
    chosenTire?.id &&
    fire &&
    chosenTire.status === "montado" &&
    chosenTire.position === chosen.code &&
    version &&
    version > 0 &&
    Number.isSafeInteger(version) &&
    !pending.includes(chosenTire.id) ? (
      <Button
        label={"Aferir · " + chosen.code}
        icon="gauge"
        onPress={() => {
          expand(false);
          show(false);
          measure(chosenTire.id, fire, version, chosen.code);
        }}
      />
    ) : null;
  const diagram = (
    <View
      style={[styles.diagram, { aspectRatio: WIDTH / geom.height }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Drawing xml={picture} />
      {positions.map((p) => {
        const spot = geom.spots.get(p.code);
        if (!spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.y))
          return null;
        const selected = p.code === chosen.code;
        const tire = (p.tire ?? undefined) as Row | undefined;
        const { color } = toneOf(colors, tire);
        const leftSide = spot.x + TW / 2 < WIDTH / 2;
        const dual =
          (axleGroups.find(([axle]) => axle === axleOf(p))?.[1].length ?? 0) >
          2;
        const offset = dual ? (p.code.endsWith("I") ? 27 : -27) : 0;
        const value =
          mode === "Posição" ? p.code : reading(tire, mode).split(" ")[0];
        return (
          <React.Fragment key={p.code}>
            <Pressable
              hitSlop={{ left: 2, right: 2, top: 4, bottom: 4 }}
              accessible={false}
              onPress={() => {
                choose(p.code);
                if (!full && selected) show(true);
              }}
              style={[
                styles.marker,
                {
                  top: `${(spot.y / geom.height) * 100}%`,
                  left: `${(spot.x / WIDTH) * 100}%`,
                  width: `${(TW / WIDTH) * 100}%`,
                  height: `${(TH / geom.height) * 100}%`,
                  borderWidth: selected ? 2.5 : 1,
                  borderColor:
                    p.code === origin || p.code === pin
                      ? colors.warning
                      : selected
                        ? colors.emeraldDark
                        : color,
                  backgroundColor: selected
                    ? "#1F86FF60"
                    : tire?.level === "critico"
                      ? "#E64A3944"
                      : "transparent",
                },
              ]}
            />
            {!!axleOf(p) && (
              <Pressable
                accessible={false}
                onPress={() => {
                  choose(p.code);
                  if (!full && selected) show(true);
                }}
                style={[
                  styles.diagramValue,
                  leftSide ? styles.diagramValueLeft : styles.diagramValueRight,
                  {
                    top: `${((spot.y + TH / 2 + offset) / geom.height) * 100}%`,
                    borderColor: selected ? colors.emeraldDark : colors.border,
                    backgroundColor: selected ? colors.tint : colors.card,
                  },
                ]}
              >
                <Text
                  maxFontSizeMultiplier={1.25}
                  style={[
                    styles.diagramText,
                    { color: mode === "Pressão" ? colors.text : color },
                  ]}
                >
                  {mode !== "Pressão" && tire?.level === "critico" ? "! " : ""}
                  {value}
                </Text>
              </Pressable>
            )}
          </React.Fragment>
        );
      })}
    </View>
  );
  const source = positions.find((p) => p.code === origin)?.tire as
    Row | undefined;
  const diagnosis = (
    <>
      {source && (
        <View style={styles.diagnosis}>
          <Text style={styles.sectionTitle}>Prévia de rodízio</Text>
          <Muted>
            {origin === chosen.code
              ? "Selecione outra posição no mapa."
              : text(source, ["fire_number"]) +
                " → " +
                chosen.code +
                " · " +
                (chosenTire ? fire : "Livre") +
                " → " +
                origin}
          </Muted>
          <Muted>
            Simulação local. Confirme a operação no painel web online.
          </Muted>
          <Button
            label="Encerrar simulação"
            variant="ghost"
            onPress={() => preview("")}
          />
        </View>
      )}
      <View style={styles.diagnosis}>
        <View style={styles.diagnosisHeader}>
          <View style={styles.summary}>
            <Text style={styles.eyebrow}>POSIÇÃO {chosen.code}</Text>
            <Text accessibilityRole="header" style={styles.tireTitle}>
              {chosenTire
                ? fire
                  ? "Pneu " + fire
                  : "Pneu montado"
                : "Posição livre"}
            </Text>
          </View>
          <Text style={[styles.status, { color: chosenTone.color }]}>
            {chosenTone.label}
          </Text>
        </View>
        {chosenTire ? (
          <>
            {model ? <Muted>{model}</Muted> : null}
            <View style={styles.row}>
              <View style={styles.reading}>
                <Muted>Menor sulco</Muted>
                <Text style={styles.readingValue}>
                  {reading(chosenTire, "Sulcos")}
                </Text>
              </View>
              <View style={styles.reading}>
                <Muted>Pressão</Muted>
                <Text style={styles.readingValue}>
                  {reading(chosenTire, "Pressão")}
                </Text>
              </View>
            </View>
            <Muted>
              {inspected === "—"
                ? "Sem data de aferição disponível"
                : "Última aferição: " + inspected}
            </Muted>
            {chosenTire.id && fire ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  show(false);
                  expand(false);
                  open(chosenTire.id, fire);
                }}
                style={({ pressed }) => [
                  styles.open,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.openLabel}>Abrir ficha do pneu</Text>
                <PatioIcon name="arrow" color="#FFFFFF" size={17} />
              </Pressable>
            ) : null}
          </>
        ) : (
          <Muted>Nenhum pneu montado nesta posição.</Muted>
        )}
      </View>
    </>
  );
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.eyebrow}>MAPA DE PNEUS / FRENTE ↑</Text>

          <Muted>
            {geometryLayout?.label} · {positions.filter((p) => p.tire).length}{" "}
            de {positions.length} ocupadas
          </Muted>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mapa em tela cheia"
          style={{
            padding: 13,
            backgroundColor: colors.card,
            borderRadius: 12,
          }}
          onPress={() => expand(true)}
        >
          <PatioIcon name="expand" color={colors.emeraldDark} />
        </Pressable>
      </View>
      <View style={styles.row}>
        {modes.map((m) => (
          <Choice
            key={m}
            label={
              m === "Sulcos"
                ? "Sulco · mm"
                : m === "Pressão"
                  ? "Pressão · psi"
                  : m
            }
            wide
            selected={m === mode}
            onPress={() => setMode(m)}
          />
        ))}
      </View>

      {diagram}
      <Reveal
        key={chosen.code}
        style={{
          padding: 14,
          backgroundColor: colors.card,
          borderRadius: 16,
          gap: 12,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Abrir diagnóstico"
          style={styles.diagnosisHeader}
          onPress={() => show(true)}
        >
          <View style={styles.summary}>
            <Text accessibilityLiveRegion="polite" style={styles.tireTitle}>
              {chosen.code} {fire || chosenTone.label}
            </Text>
            <Text style={{ fontFamily: font.medium, color: chosenTone.color }}>
              {chosenTone.label} · {reading(chosenTire, "Sulcos")}
              <Text style={{ color: colors.text }}>
                {" "}
                / {reading(chosenTire, "Pressão")}
              </Text>
            </Text>
          </View>
          <PatioIcon name="chevron" color={colors.muted} />
        </Pressable>
        {pinned && (
          <Muted>
            {pin === chosen.code
              ? "Escolha outra posição para comparar."
              : "Referência " +
                pin +
                " · " +
                reading(pinned, "Sulcos") +
                " · " +
                reading(pinned, "Pressão")}
          </Muted>
        )}
        {action}
        {chosenTire && pending.includes(chosenTire.id) && (
          <Muted>Aferição na fila de envio.</Muted>
        )}
      </Reveal>
      {full && (
        <MapStage
          step={(direction) =>
            choose(
              positions[
                (positions.indexOf(chosen) + direction + positions.length) %
                  positions.length
              ].code,
            )
          }
          ratio={WIDTH / geom.height}
          summary={
            (mode === "Pressão"
              ? "Pressão (psi) · "
              : mode === "Sulcos"
                ? "Sulco (mm) · "
                : "") +
            chosen.code +
            " · " +
            (fire || "Livre") +
            " · " +
            reading(chosenTire, "Sulcos") +
            " · " +
            reading(chosenTire, "Pressão")
          }
          close={() => expand(false)}
          detail={() => {
            expand(false);
            show(true);
          }}
        >
          {diagram}
        </MapStage>
      )}
      <View style={styles.selector}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Selecionar eixo
        </Text>
        <View style={styles.row}>
          {axleGroups.map(([axle, group]) => (
            <Choice
              key={axle}
              label={axle ? "Eixo " + axle : "Estepe"}
              selected={currentAxle === axle}
              wide
              onPress={() =>
                currentAxle !== axle &&
                choose((group.find((p) => p.tire) ?? group[0]).code)
              }
            />
          ))}
        </View>
        <View style={styles.row}>
          {currentPositions.map((p) => {
            const tire = (p.tire ?? undefined) as Row | undefined;
            return (
              <Choice
                key={p.code}
                label={p.code}
                hint={
                  tire
                    ? mode === "Posição"
                      ? text(tire, ["fire_number", "fireNumber"], "Montado")
                      : reading(tire, mode)
                    : "Livre"
                }
                selected={p.code === chosen.code}
                wide
                onPress={() => choose(p.code)}
              />
            );
          })}
        </View>
      </View>

      {source && (
        <Muted>
          Prévia de rodízio · {origin} → {chosen.code}. Abra os detalhes para
          conferir.
        </Muted>
      )}
      {(chosenTire || pin) && (
        <Button
          variant="ghost"
          label={pin ? "Encerrar comparação" : "Comparar com " + chosen.code}
          onPress={() => setPin(pin ? "" : chosen.code)}
        />
      )}
      <Button
        label="Detalhes da posição"
        variant="ghost"
        onPress={() => show(true)}
      />
      <Modal
        visible={sheet}
        transparent
        animationType={motion ? "slide" : "none"}
        onRequestClose={() => show(false)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "flex-end",
            backgroundColor: "#04132770",
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fechar diagnóstico"
            style={{ flex: 1 }}
            onPress={() => show(false)}
          />
          <ScrollView
            style={{
              maxHeight: "78%",
              flexGrow: 0,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              backgroundColor: colors.card,
            }}
            contentContainerStyle={{
              padding: 20,
              paddingBottom: insets.bottom + 20,
              gap: 14,
            }}
          >
            {diagnosis}
            {action}
            {chosenTire && !origin && (
              <Button
                variant="ghost"
                label="Simular rodízio a partir daqui"
                onPress={() => {
                  preview(origin ? "" : chosen.code);
                  show(false);
                }}
              />
            )}
            <Button
              label="Voltar ao mapa"
              variant="ghost"
              onPress={() => show(false)}
            />
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const Drawing = React.memo(function Drawing({ xml }: { xml: string }) {
  return <SvgXml xml={xml} width="100%" height="100%" />;
});
const mapStyles = themed((colors) =>
  StyleSheet.create({
    eyebrow: {
      color: colors.emeraldDark,
      fontFamily: font.bold,
      fontSize: 10,
      letterSpacing: 1,
    },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    choice: {
      minHeight: 48,
      minWidth: 48,

      borderRadius: 10,
      paddingHorizontal: 8,
      paddingVertical: 7,
      alignItems: "center",
      justifyContent: "center",
      gap: 2,
      backgroundColor: colors.card,
    },
    wide: { flexGrow: 1 },
    selected: { backgroundColor: colors.petrolLight },
    pressed: { opacity: 0.72 },
    choiceLabel: {
      color: colors.text,
      fontFamily: font.bold,
      fontSize: 13,
      textAlign: "center",
    },
    choiceHint: {
      color: colors.muted,
      fontFamily: font.medium,
      fontSize: 12,
      textAlign: "center",
    },
    selectedLabel: { color: "#FFF" },
    diagram: {
      width: "100%",
      position: "relative",
      backgroundColor: colors.card,
      borderRadius: 14,
      overflow: "hidden",
    },
    marker: { position: "absolute", borderRadius: 5 },
    diagramValue: {
      position: "absolute",
      width: "22%",
      minHeight: 22,
      transform: [{ translateY: -11 }],
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.card,
      borderWidth: 1,
      borderRadius: 6,
    },
    diagramValueLeft: { left: "1%" },
    diagramValueRight: { right: "1%" },
    diagramText: {
      fontFamily: font.bold,
      textAlign: "center",
      fontSize: 12,
      fontVariant: ["tabular-nums"],
    },
    selector: { gap: 6 },
    sectionTitle: { color: colors.text, fontFamily: font.bold, fontSize: 14 },
    diagnosis: {
      padding: 14,
      borderRadius: 14,
      backgroundColor: colors.bg,
      borderColor: colors.border,
      borderWidth: 1,
      gap: 8,
    },
    diagnosisHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
    summary: { flex: 1, gap: 3 },
    tireTitle: { color: colors.text, fontFamily: font.bold, fontSize: 18 },
    status: {
      color: colors.text,
      fontFamily: font.medium,
      fontSize: 12,
      flexShrink: 1,
    },
    reading: {
      flexGrow: 1,
      minWidth: 96,
      backgroundColor: colors.card,
      borderRadius: 10,
      padding: 8,
      gap: 3,
    },
    readingValue: {
      color: colors.text,
      fontFamily: font.bold,
      fontSize: 19,
      fontVariant: ["tabular-nums"],
    },
    open: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      backgroundColor: colors.petrolLight,
      borderRadius: 10,
      paddingHorizontal: 12,
    },
    openLabel: {
      flex: 1,
      color: "#FFFFFF",
      fontFamily: font.bold,
      fontSize: 14,
    },
  }),
);
