import React, { useEffect, useState } from "react";
import { Alert, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, canCollect } from "../api";
import { useAuth } from "../auth";
import { Button, Card, Chip, Empty, ErrorBox, Field, Loading, Muted, RowLine, Title } from "../components";
import { useLoad } from "../hooks";
import { enqueue } from "../queue";
import { colors, font } from "../theme";
import { fmtCpk, fmtDate, fmtKm, num, text, type Row } from "../types";

type Nav = { navigate: (screen: string, params?: object) => void; goBack: () => void };

const statusLabel: Record<string, string> = {
  estoque: "Em estoque",
  montado: "Montado",
  recapagem: "Em recapagem",
  descartado: "Descartado",
};
const movementLabel: Record<string, string> = {
  montagem: "Montagem",
  rodizio: "Rodízio",
  retirada: "Retirada",
  envio_recapagem: "Envio para recapagem",
  retorno_recapagem: "Retorno da recapagem",
  conserto: "Conserto",
  descarte: "Descarte",
};

export function tireTitle(t: Row): string {
  return text(t, ["fire_number", "fireNumber"], "Pneu");
}
function tireSubtitle(t: Row): string {
  const parts = [
    text(t, ["brand_name", "brand"], ""),
    text(t, ["model_name", "model"], ""),
    text(t, ["size_name", "size"], ""),
  ].filter((s) => s && s !== "—");
  return parts.join(" · ") || "—";
}
function tireCpk(t: Row): number | null {
  return num(t, ["cpk_milli", "cpkMilli", "cpk"]);
}

export function TiresScreen({ navigation }: { navigation: Nav }) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 400);
    return () => clearTimeout(t);
  }, [query]);
  const { data, error, loading, reload } = useLoad(
    () => api.tires(debounced, status),
    [debounced, status],
  );

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={data ?? []}
      keyExtractor={(t) => t.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 4 }}>
          <Title>Pneus</Title>
          <Field
            label="Buscar por número de fogo"
            value={query}
            onChangeText={setQuery}
            autoCapitalize="characters"
            placeholder="Ex.: 1234"
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            <Chip label="Todos" active={!status} onPress={() => setStatus("")} />
            {Object.entries(statusLabel).map(([value, label]) => (
              <Chip key={value} label={label} active={status === value} onPress={() => setStatus(value)} />
            ))}
          </ScrollView>
          {error ? <ErrorBox message={error} onRetry={() => void reload()} /> : null}
          {loading && !data ? <Loading label="Carregando pneus…" /> : null}
        </View>
      }
      ListEmptyComponent={
        error || loading ? undefined : (
          <Empty title="Nenhum pneu encontrado" hint="Confira a busca ou o filtro de situação." />
        )
      }
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            navigation.navigate("TireDetail", { id: item.id, fireNumber: tireTitle(item) })
          }
        >
          <Card>
            <View style={styles.cardHead}>
              <Text style={styles.fire}>{tireTitle(item)}</Text>
              <Text style={styles.status}>
                {statusLabel[text(item, ["status"], "")] ?? text(item, ["status"])}
              </Text>
            </View>
            <Muted>{tireSubtitle(item)}</Muted>
            {item.cpk !== undefined && <RowLine label="CPK" value={fmtCpk(tireCpk(item))} />}
            <RowLine
              label="Posição"
              value={
                [text(item, ["plate"], ""), text(item, ["position", "position_code"], "")]
                  .filter((s) => s && s !== "—")
                  .join(" · ") || "—"
              }
            />
          </Card>
        </Pressable>
      )}
    />
  );
}

export function TireDetailScreen({
  navigation,
  route,
}: {
  navigation: Nav;
  route: { params: { id: string; fireNumber: string } };
}) {
  const {me}=useAuth();
  const { id } = route.params;
  const { data, error, loading, reload } = useLoad(() => api.tire(id), [id]);
  if (loading && !data) return <Loading label="Carregando pneu…" />;
  const tire = data?.tire;
  const version = tire ? num(tire, ["version"]) : null;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}
    >
      <Title>Pneu {route.params.fireNumber}</Title>
      {error ? <ErrorBox message={error} onRetry={() => void reload()} /> : null}
      {tire ? (
        <Card>
          <RowLine label="Situação" value={statusLabel[text(tire, ["status"], "")] ?? text(tire, ["status"])} />
          <RowLine label="Modelo" value={tireSubtitle(tire)} />
          <RowLine label="DOT" value={text(tire, ["dot"])} />
          <RowLine label="Vida atual" value={text(tire, ["life", "current_life"])} />
          {tire.cpk !== undefined && <RowLine label="CPK" value={fmtCpk(tireCpk(tire))} />}
          <RowLine label="KM acumulado" value={fmtKm(num(tire, ["total_km", "km", "km_total"]))} />
        </Card>
      ) : null}
      {me && canCollect(me.member) && version!==null && <Button
        label="Nova aferição"
        onPress={() =>
          navigation.navigate("Inspection", {
            id,
            fireNumber: route.params.fireNumber,
            baseVersion: version ?? undefined,
          })
        }
      />}
      <Text style={styles.section}>Vidas</Text>
      {(data?.lives ?? []).length === 0 ? (
        <Muted>Nenhuma vida registrada.</Muted>
      ) : (
        data!.lives.map((life, i) => (
          <Card key={i}>
            <RowLine label="Vida" value={text(life, ["life"], String(i))} />
            <RowLine label="KM" value={fmtKm(num(life, ["km", "total_km"]))} />
            {life.cpk !== undefined && <RowLine label="CPK da vida" value={fmtCpk(num(life, ["cpk_milli", "cpkMilli", "cpk"]))} />}
          </Card>
        ))
      )}
      <Text style={styles.section}>Aferições recentes</Text>
      {(data?.inspections ?? []).length === 0 ? (
        <Muted>Nenhuma aferição registrada ainda.</Muted>
      ) : (
        data!.inspections.slice(0, 10).map((ins, i) => (
          <Card key={text(ins, ["id"], String(i))}>
            <RowLine label="Data" value={fmtDate(ins.observed_at ?? ins.created_at ?? ins.at)} />
            <RowLine
              label="Sulco (ext/cent/int)"
              value={[ins.groove_ext ?? ins.grooveExt, ins.groove_center ?? ins.grooveCenter, ins.groove_int ?? ins.grooveInt]
                .map((v) => (typeof v === "number" ? `${(v / 10).toFixed(1).replace(".", ",")} mm` : "—"))
                .join(" · ")}
            />
            <RowLine label="Pressão" value={text(ins, ["pressure_psi", "pressurePsi"]) + " psi"} />
          </Card>
        ))
      )}
      <Text style={styles.section}>Movimentações</Text>
      {(data?.movements ?? []).length === 0 ? (
        <Muted>Nenhuma movimentação registrada.</Muted>
      ) : (
        data!.movements.slice(0, 10).map((mov, i) => (
          <Card key={text(mov, ["id"], String(i))}>
            <RowLine
              label={movementLabel[text(mov, ["type"], "")] ?? text(mov, ["type"], "Movimentação")}
              value={fmtDate(mov.created_at ?? mov.at)}
            />
            <RowLine
              label="Posição"
              value={[text(mov, ["plate"], ""), text(mov, ["position"], "")]
                .filter((s) => s && s !== "—")
                .join(" · ") || "—"}
            />
          </Card>
        ))
      )}
    </ScrollView>
  );
}

// Sulco é coletado em mm com uma casa e enviado em décimos de mm (inteiro),
// conforme packages/domain/frota.ts. Pressão em psi inteiro.
function parseGroove(value: string): number | null {
  if(!/^\d+([.,]\d)?$/.test(value.trim()))return null;
  const n = Number(value.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 30) return null;
  return Math.round(n * 10);
}

export function InspectionScreen({
  navigation,
  route,
}: {
  navigation: Nav;
  route: { params: { id: string; fireNumber: string; baseVersion?: number } };
}) {
  const { me, refreshQueue, syncNow } = useAuth();
  const [ext, setExt] = useState("");
  const [center, setCenter] = useState("");
  const [int, setInt] = useState("");
  const [pressure, setPressure] = useState("");
  const [odometer, setOdometer] = useState("");
  const submitting=React.useRef(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const grooveExt = parseGroove(ext);
    const grooveCenter = parseGroove(center);
    const grooveInt = parseGroove(int);
    const pressurePsi = Number(pressure);
    if (grooveExt === null || grooveCenter === null || grooveInt === null) {
      Alert.alert("Sulco inválido", "Informe os três pontos em mm, entre 0 e 30 (ex.: 12,5).");
      return;
    }
    if (!/^\d+$/.test(pressure.trim()) || !Number.isInteger(pressurePsi) || pressurePsi < 0 || pressurePsi > 200) {
      Alert.alert("Pressão inválida", "Informe a pressão em psi, entre 0 e 200.");
      return;
    }
    const odometerKm = odometer.trim() ? Number(odometer) : undefined;
    if (odometerKm !== undefined && (!/^\d+$/.test(odometer.trim()) || !Number.isInteger(odometerKm) || odometerKm > 10_000_000)) {
      Alert.alert("Hodômetro inválido", "Confira o KM informado ou deixe o campo vazio.");
      return;
    }
    if (!me) return;
    if(submitting.current)return;
    submitting.current=true;
    setBusy(true);
    try {
      await enqueue(me.member, {
        kind: "afericao",
        target: route.params.id,
        label: `Aferição pneu ${route.params.fireNumber}`,
        baseVersion: route.params.baseVersion,
        grooveExt,
        grooveCenter,
        grooveInt,
        pressurePsi,
        odometerKm,
      });
      await refreshQueue();
      await syncNow();
      Alert.alert(
        "Aferição registrada",
        "Se estiver sem internet, ela fica na fila com o horário da coleta e sincroniza ao reconectar.",
        [{ text: "OK", onPress: () => navigation.goBack() }],
      );
    } catch { Alert.alert("Leitura não confirmada","Confira a fila e o espaço disponível antes de tentar novamente.");
    } finally {
      submitting.current=false;
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Title>Aferição · pneu {route.params.fireNumber}</Title>
      <Muted>Meça o sulco nos três pontos (externo, central e interno) e a pressão atual.</Muted>
      <Card>
        <Field label="Sulco externo (mm)" value={ext} onChangeText={setExt} keyboardType="decimal-pad" placeholder="Ex.: 12,5" />
        <Field label="Sulco central (mm)" value={center} onChangeText={setCenter} keyboardType="decimal-pad" placeholder="Ex.: 13,0" />
        <Field label="Sulco interno (mm)" value={int} onChangeText={setInt} keyboardType="decimal-pad" placeholder="Ex.: 12,8" />
        <Field label="Pressão (psi)" value={pressure} onChangeText={setPressure} keyboardType="number-pad" placeholder="Ex.: 110" />
        <Field label="Hodômetro do veículo (opcional)" value={odometer} onChangeText={setOdometer} keyboardType="number-pad" placeholder="Ex.: 452310" />
        <Button label={busy ? "Registrando…" : "Registrar aferição"} onPress={() => void submit()} disabled={busy} />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 12 },
  cardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  fire: { fontFamily: font.bold, fontSize: 18, color: colors.text },
  status: { fontFamily: font.medium, fontSize: 14, color: colors.emeraldDark },
  section: { fontFamily: font.bold, fontSize: 17, color: colors.text, marginTop: 8 },
});
