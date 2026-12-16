import { can } from "../../../../packages/domain";
import { fmtCpk } from "../types";
import React from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { api } from "../api";
import { useAuth } from "../auth";
import { Card, ErrorBox, Loading, Muted, RowLine, Title } from "../components";
import { useLoad } from "../hooks";
import { colors, font } from "../theme";

export function HomeScreen() {
  const { me, queue, queueError, lastSyncNote } = useAuth();
  const { data, error, loading, reload } = useLoad(api.summary);

  if (loading && !data) return <Loading label="Carregando a visão geral…" />;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void reload()} />
      }
    >
      <View style={{ gap: 4 }}>
        <Title>Central de operações</Title>
        <Muted>
          {me?.org} · {me?.unit}
        </Muted>
      </View>
      {error ? (
        <ErrorBox message={error} onRetry={() => void reload()} />
      ) : null}
      <View style={styles.grid}>
        <View style={styles.metric}>
          <Text style={styles.metricValue}>{data?.active ?? "—"}</Text>
          <Muted>Veículos ativos</Muted>
        </View>
        <View style={styles.metric}>
          <Text style={styles.metricValue}>{data?.tires ?? "—"}</Text>
          <Muted>Pneus</Muted>
        </View>
        <View style={styles.metric}>
          <Text style={styles.metricValue}>{data?.critical ?? "—"}</Text>
          <Muted>Sulco crítico · montados</Muted>
        </View>
        <View style={styles.metric}>
          <Text
            style={[
              styles.metricValue,
              (data?.attention ?? 0) > 0 && { color: colors.warning },
            ]}
          >
            {data?.attention ?? "—"}
          </Text>
          <Muted>Montados em atenção</Muted>
        </View>
      </View>
      {data?.finance && (
        <Card>
          <RowLine label="CPK dos pneus" value={fmtCpk(data.finance.cpk)} />
          <Muted>
            {data.finance.eligible} de {data.tires} com km válidos · apenas
            custos aprovados
          </Muted>
          <RowLine
            label="Custos pendentes"
            value={String(data.finance.pending)}
          />
        </Card>
      )}
      {me && can(me.role, "inspect") && (
        <Card>
          <RowLine
            label="Na fila offline"
            value={queueError ? "Indisponível" : String(queue.length)}
          />
          <RowLine
            label="Conflitos em aberto"
            value={String(data?.conflicts ?? "—")}
          />
        </Card>
      )}
      {lastSyncNote ? (
        <Card>
          <Text style={{ fontFamily: font.medium, color: colors.emeraldDark }}>
            {lastSyncNote}
          </Text>
        </Card>
      ) : null}
      {me && can(me.role, "inspect") && (
        <Card>
          <Text style={styles.cardTitle}>Operação no pátio</Text>
          <RowLine
            label="Aferir pneu"
            value="Aba Pneus → pneu → Nova aferição"
          />
          <RowLine
            label="Registrar KM"
            value="Aba Veículos → veículo → Hodômetro"
          />
          <RowLine
            label="Sem internet"
            value="Abra as fichas online antes da coleta offline"
          />
        </Card>
      )}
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
  metricValue: { fontFamily: font.bold, fontSize: 30, color: colors.text },
  cardTitle: { fontFamily: font.bold, fontSize: 16, color: colors.text },
});
