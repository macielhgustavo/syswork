import { roundSteps } from "../round";
import { VehicleMap } from "../VehicleMap";
import React, { useState } from "react";
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { api, canCollect } from "../api";
import { useAuth } from "../auth";
import {
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Muted,
  RowLine,
  Title,
} from "../components";
import { useLoad } from "../hooks";
import { useDraft } from "../draft";
import { enqueue } from "../queue";
import { useTheme, themed, font } from "../theme";
import { fmtKm, num, text, type Row } from "../types";

type Nav = { navigate: (screen: string, params?: object) => void };

const kindLabel: Record<string, string> = {
  cavalo: "Cavalo mecânico",
  carreta: "Carreta",
  truck: "Caminhão rígido",
};

export function vehicleTitle(v: Row): string {
  return text(v, ["plate", "placa"], "Veículo");
}
export function vehicleSubtitle(v: Row): string {
  const kind =
    kindLabel[text(v, ["kind", "type"], "")] ?? text(v, ["kind", "type"], "");
  const model = [text(v, ["brand"], ""), text(v, ["model"], "")]
    .filter((s) => s && s !== "—")
    .join(" ");
  return [kind, model].filter(Boolean).join(" · ") || "—";
}
export function vehicleKm(v: Row): number | null {
  return num(v, ["odometer_km", "odometerKm", "last_km", "current_km", "km"]);
}

export function VehiclesScreen({ navigation }: { navigation: Nav }) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const { data, error, loading, reload } = useLoad(() => api.vehicles());
  const [query, setQuery] = useState("");
  const rows = React.useMemo(() => {
    const clean = (s: string) => s.replace(/[-\s]/g, "").toUpperCase();
    const term = clean(query);
    return term ? data?.filter(row => clean(vehicleTitle(row)).includes(term)) : data;
  }, [data, query]);
  if (loading && !data) return <Loading label="Carregando veículos…" />;
  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      data={rows ?? []}
      keyExtractor={(v) => v.id}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void reload()} />
      }
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 4 }}>
          <Field label="Buscar placa" value={query} onChangeText={setQuery}
            autoCorrect={false} autoCapitalize="characters" placeholder="Placa completa ou parcial" />
          {!!data && <Muted>{rows?.length ?? 0} de {data.length} veículos · Mapa e hodômetro</Muted>}
          {error ? (
            <ErrorBox message={error} onRetry={() => void reload()} />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        error ? undefined : query.trim() && data?.length ? (
          <Button variant="ghost" label="Nenhuma placa encontrada · Limpar busca" onPress={() => setQuery("")} />
        ) : (
          <Empty
            title="Nenhum veículo nesta unidade"
            hint="Cadastre a frota no Syswork web; ela aparece aqui automaticamente."
          />
        )
      }
      renderItem={({ item }) => (
        <Pressable
          style={({pressed})=>({ opacity: pressed ? 0.68 : 1 })}
          accessibilityRole="button"
          onPress={() =>
            navigation.navigate("VehicleDetail", {
              id: item.id,
              plate: vehicleTitle(item),
            })
          }
        >
          <Card>
            <View style={styles.cardHead}>
              <Text style={styles.plate}>{vehicleTitle(item)}</Text>
              <Text style={styles.km}>{fmtKm(vehicleKm(item))}</Text>
            </View>
            <Muted>{vehicleSubtitle(item)}</Muted>
          </Card>
        </Pressable>
      )}
    />
  );
}

export function VehicleDetailScreen({
  route,
  navigation,
}: {
  navigation: Nav;
  route: { params: { id: string; plate: string } };
}) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const { id } = route.params;
  const { me, queue, queueError, refreshQueue, syncNow } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api.vehicle(id), [id]);
  const [kmInput, setKmInput] = useState("");
  const submitting = React.useRef(false);
  const [busy, setBusy] = useState(false);
  const draft = useDraft("km/" + id, { kmInput }, (saved) =>
    setKmInput(saved.kmInput),
  );

  async function submitKm() {
    const km = Number(kmInput);
    if (
      !me ||
      !/^\d+$/.test(kmInput.trim()) ||
      !Number.isInteger(km) ||
      km < 0 ||
      km > 10_000_000
    ) {
      Alert.alert(
        "Hodômetro inválido",
        "Informe o KM atual do veículo (número inteiro).",
      );
      return;
    }
    const current = data ? vehicleKm(data.vehicle) : null;
    if (current !== null && km < current) {
      Alert.alert(
        "KM menor que a última leitura",
        `A última leitura é ${fmtKm(current)}. Confira o hodômetro antes de registrar.`,
      );
      return;
    }
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await draft.submit((key) =>
        enqueue(
          me.member,
          {
            kind: "km",
            target: id,
            label: `Hodômetro ${route.params.plate}: ${fmtKm(km)}`,
            km,
          },
          key,
        ),
      );
      draft.reset({ kmInput: "" });
      await refreshQueue();
      setKmInput("");
      await syncNow();
      await reload();
      Alert.alert(
        "Leitura registrada",
        "Se estiver sem internet, ela fica na fila e sincroniza ao reconectar.",
      );
    } catch {
      Alert.alert(
        "Leitura não confirmada",
        "Confira a fila e o espaço disponível antes de tentar novamente.",
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading label="Carregando veículo…" />;
  const vehicle = data?.vehicle;
  const steps = roundSteps(data?.positions ?? [], queue);
  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={data?.positions ?? []}
      keyExtractor={(p) => p.code}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void reload()} />
      }
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 4 }}>
          <Title>{route.params.plate}</Title>
          {me && canCollect(me.member) && !queueError && steps.length > 0 && (
            <Button label={`Aferir em sequência · ${steps.length} em rodagem`} onPress={() =>
              navigation.navigate("Pneus", {
                screen: "Inspection", initial: false,
                params: { ...steps[0], round: { steps, index: 0, plate: route.params.plate } },
              })} />
          )}
          {error ? (
            <ErrorBox message={error} onRetry={() => void reload()} />
          ) : null}
          {vehicle ? (
            <Card>
              <RowLine label="Tipo" value={vehicleSubtitle(vehicle)} />
              <RowLine
                label="Configuração"
                value={text(vehicle, ["axle_layout", "axleLayout"])}
              />
              <RowLine label="Hodômetro" value={fmtKm(vehicleKm(vehicle))} />
            </Card>
          ) : null}
          {data && (
            <VehicleMap
              key={data.vehicle.id}
              data={data}
              open={(id, fireNumber) =>
                navigation.navigate("Pneus", {
                  screen: "TireDetail",
                  params: { id, fireNumber },
                })
              }
            />
          )}
          {me &&
            canCollect(me.member) &&
            (draft.gate ?? (
              <Card>
                {draft.warning}
                <Text style={styles.cardTitle}>Registrar hodômetro</Text>
                <Field
                  label="KM atual"
                  value={kmInput}
                  onChangeText={setKmInput}
                  keyboardType="number-pad"
                  placeholder="Ex.: 452310"
                />
                <Button
                  label={busy ? "Registrando…" : "Registrar KM"}
                  onPress={() => void submitKm()}
                  disabled={busy}
                />
                <Muted>
                  Funciona offline: a leitura guarda o horário da coleta e
                  sincroniza depois.
                </Muted>
              </Card>
            ))}
          <Text style={styles.cardTitle}>Posições</Text>
        </View>
      }
      ListEmptyComponent={
        <Empty
          title="Sem posições"
          hint="Este veículo ainda não tem mapa de eixos."
        />
      }
      renderItem={({ item }) => {
        const actual = item.tire as Row | undefined;
        const fire = text(
          actual,
          ["fire_number", "fireNumber", "tire_fire_number"],
          "",
        );
        const tireId = text(actual, ["id"], "");
        return (
          <Card>
            <View style={styles.cardHead}>
              <Text style={styles.plate}>{item.code}</Text>
              <Text style={fire ? styles.km : styles.free}>
                {fire || "Livre"}
              </Text>
            </View>
            <Muted>
              {text(item, ["kind_label", "kind"], "")}
              {tireId && tireId !== "—"
                ? ` · pneu ${fire || tireId.slice(0, 8)}`
                : ""}
            </Muted>
          </Card>
        );
      }}
    />
  );
}

const sheet = themed(colors => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 10 },
  cardHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  plate: { flexShrink: 1, letterSpacing: 0.7, fontFamily: font.bold, fontSize: 18, color: colors.text },
  km: { flexShrink: 1, fontFamily: font.medium, fontSize: 15, color: colors.emeraldDark },
  free: { fontFamily: font.medium, fontSize: 15, color: colors.muted },
  cardTitle: { fontFamily: font.bold, fontSize: 16, color: colors.text },
}));
