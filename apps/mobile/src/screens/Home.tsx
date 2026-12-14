import React from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "../api";
import { useAuth } from "../auth";
import { Card, ErrorBox, Loading, Muted, RowLine, Title } from "../components";
import { useLoad } from "../hooks";
import { colors, font } from "../theme";

export function HomeScreen() {
  const { me, queue, lastSyncNote } = useAuth();
  const { data, error, loading, reload } = useLoad(async () => {
    const [vehicles, tires, conflicts] = await Promise.all([
      api.vehicles(),
      api.tires(),
      api.conflicts().catch(() => []),
    ]);
    return { vehicles: vehicles.length, tires: tires.length, conflicts: conflicts.length };
  });

  if (loading && !data) return <Loading label="Carregando a visão geral…" />;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}
    >
      <View style={{ gap: 4 }}>
        <Title>Olá, {me?.name?.split(" ")[0] ?? ""}</Title>
        <Muted>
          {me?.org} · {me?.unit}
        </Muted>
      </View>
      {error ? <ErrorBox message={error} onRetry={() => void reload()} /> : null}
      <View style={styles.grid}>
        <View style={styles.metric}>
          <Text style={styles.metricValue}>{data?.vehicles ?? "—"}</Text>
          <Muted>Veículos</Muted>
        </View>
        <View style={styles.metric}>
          <Text style={styles.metricValue}>{data?.tires ?? "—"}</Text>
          <Muted>Pneus</Muted>
        </View>
        <View style={styles.metric}>
          <Text style={styles.metricValue}>{queue.length}</Text>
          <Muted>Na fila offline</Muted>
        </View>
        <View style={styles.metric}>
          <Text style={[styles.metricValue, (data?.conflicts ?? 0) > 0 && { color: colors.warning }]}>
            {data?.conflicts ?? "—"}
          </Text>
          <Muted>Conflitos p/ conferir</Muted>
        </View>
      </View>
      {lastSyncNote ? (
        <Card>
          <Text style={{ fontFamily: font.medium, color: colors.emeraldDark }}>{lastSyncNote}</Text>
        </Card>
      ) : null}
      <Card>
        <Text style={styles.cardTitle}>Operação no pátio</Text>
        <RowLine label="Aferir pneu" value="Aba Pneus → pneu → Nova aferição" />
        <RowLine label="Registrar KM" value="Aba Veículos → veículo → Hodômetro" />
        <RowLine label="Sem internet" value="Coleta normalmente; sincroniza depois" />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  metric: {
    flexBasis: "47%",
    flexGrow: 1,
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 4,
  },
  metricValue: { fontFamily: font.bold, fontSize: 30, color: colors.petrol },
  cardTitle: { fontFamily: font.bold, fontSize: 16, color: colors.text },
});
