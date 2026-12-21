import { LinkRow, Disclosure } from "../craft";
import { roundSteps } from "../round";
import { VehicleMap } from "../VehicleMap";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import React, { useState } from "react";
import {
  Alert,
  FlatList,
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
} from "../components";
import { useLoad } from "../hooks";
import { useDraft } from "../draft";
import { enqueue } from "../queue";
import { useTheme, themed, font } from "../theme";
import { fmtKm, num, text, type Row } from "../types";

type Nav = {
  addListener: (event: "focus", cb: () => void) => () => void;
  navigate: (screen: string, params?: object) => void;
};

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
  const inset = useSafeAreaInsets();
  const styles = sheet(colors);
  const { data, error, loading, reload } = useLoad(() => api.vehicles());
  const [query, setQuery] = useState("");
  const rows = React.useMemo(() => {
    const clean = (s: string) => s.replace(/[-\s]/g, "").toUpperCase();
    const term = clean(query);
    return term
      ? data?.filter((row) => clean(vehicleTitle(row)).includes(term))
      : data;
  }, [data, query]);
  if (loading && !data) return <Loading label="Carregando veículos…" />;
  return (
    <FlatList
      style={{ backgroundColor: colors.card }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: 28 + inset.bottom },
      ]}
      keyboardShouldPersistTaps="handled"
      data={rows ?? []}
      keyExtractor={(v) => v.id}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void reload()} />
      }
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 4 }}>
          <Field
            search
            label="Buscar placa"
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            autoCapitalize="characters"
            placeholder="Placa completa ou parcial"
          />
          {!!data && (
            <Muted>
              {rows?.length ?? 0} de {data.length} veículos · Mapa e hodômetro
            </Muted>
          )}
          {error ? (
            <ErrorBox message={error} onRetry={() => void reload()} />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        error ? undefined : query.trim() && data?.length ? (
          <Button
            variant="ghost"
            label="Nenhuma placa encontrada · Limpar busca"
            onPress={() => setQuery("")}
          />
        ) : (
          <Empty
            title="Nenhum veículo nesta unidade"
            hint="Cadastre a frota no Syswork web; ela aparece aqui automaticamente."
          />
        )
      }
      renderItem={({ item }) => (
        <LinkRow
          title={vehicleTitle(item)}
          icon="vehicle"
          detail={vehicleSubtitle(item)}
          metric={fmtKm(vehicleKm(item))}
          onPress={() =>
            navigation.navigate("VehicleDetail", {
              id: item.id,
              plate: vehicleTitle(item),
            })
          }
        />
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
  const inset = useSafeAreaInsets();
  const styles = sheet(colors);
  const { id } = route.params;
  const { me, queue, queueError, refreshQueue, syncNow } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api.vehicle(id), [id]);
  React.useEffect(
    () => navigation.addListener("focus", () => void reload()),
    [navigation, reload],
  );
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
        "Hodômetro salvo no aparelho",
        "Confira o recebimento e possíveis conflitos em Envios.",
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
      contentContainerStyle={[
        styles.content,
        { paddingBottom: 28 + inset.bottom },
      ]}
      data={data?.positions ?? []}
      keyExtractor={(p) => p.code}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void reload()} />
      }
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 4 }}>
          {error && <ErrorBox message={error} onRetry={() => void reload()} />}
          {vehicle && <Muted>{vehicleSubtitle(vehicle)}</Muted>}
          {me && canCollect(me.member) && !queueError && steps.length > 0 && (
            <Button
              icon="gauge"
              label={`Aferir em sequência · ${steps.length}`}
              onPress={() =>
                navigation.navigate("Inspection", {
                  ...steps[0],
                  round: { steps, index: 0, plate: route.params.plate },
                })
              }
            />
          )}
          {data && (
            <VehicleMap
              key={data.vehicle.id}
              data={data}
              measure={
                me && canCollect(me.member) && !queueError
                  ? (id, fireNumber, baseVersion, code) =>
                      navigation.navigate("Inspection", {
                        id,
                        fireNumber,
                        baseVersion,
                        fromMap: true,
                        location: route.params.plate + " · " + code,
                      })
                  : undefined
              }
              pending={queue
                .filter((q) => q.kind === "afericao")
                .map((q) => q.target)}
              open={(id, fireNumber) =>
                navigation.navigate("TireDetail", { id, fireNumber })
              }
            />
          )}
          {vehicle && (
            <RowLine label="Hodômetro" value={fmtKm(vehicleKm(vehicle))} />
          )}
          {vehicle && (
            <RowLine
              label="Configuração"
              value={text(vehicle, ["axle_layout", "axleLayout"])}
            />
          )}
          {me && canCollect(me.member) && (
            <Disclosure title="Registrar hodômetro">
              {draft.gate ?? (
                <Card>
                  {draft.warning}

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
              )}
            </Disclosure>
          )}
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
        return actual?.id && fire ? (
          <LinkRow
            title={item.code}
            detail={fire}
            metric={
              actual.level === "critico"
                ? "Crítico"
                : actual.level === "atencao"
                  ? "Atenção"
                  : undefined
            }
            onPress={() =>
              navigation.navigate("TireDetail", {
                id: actual.id,
                fireNumber: fire,
              })
            }
          />
        ) : (
          <RowLine label={item.code} value={fire || "Livre"} />
        );
      }}
    />
  );
}

const sheet = themed((colors) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 16, gap: 10 },
    cardTitle: { fontFamily: font.bold, fontSize: 16, color: colors.text },
  }),
);
