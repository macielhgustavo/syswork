import { missing } from "../../../../packages/contracts/operations";
import { can } from "../../../../packages/domain";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import React from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { PatioTabs } from "../../App";
import { api, canCollect } from "../api";
import { useAuth } from "../auth";
import { Button, Card, ErrorBox, Muted, RowLine } from "../components";
import { useLoad } from "../hooks";
import { PatioIcon, type PatioGlyph } from "../PatioIcon";
import { colors, font } from "../theme";
import { fmtCpk } from "../types";

type Action = {
  label: string;
  hint: string;
  icon: PatioGlyph;
  route: "Pneus" | "Veiculos" | "Campo";
};

function FieldAction({
  action,
  onPress,
}: {
  action: Action;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      accessibilityHint={action.hint}
      android_ripple={{ color: colors.border }}
      onPress={onPress}
      style={styles.action}
    >
      <View style={styles.actionIcon}>
        <PatioIcon name={action.icon} color={colors.emeraldDark} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.actionTitle}>{action.label}</Text>
        <Muted>{action.hint}</Muted>
      </View>
      <PatioIcon name="arrow" color={colors.muted} size={18} />
    </Pressable>
  );
}

function Priorities({ open }: { open: () => void }) {
  const { queue } = useAuth();
  const { data, error, loading, reload } = useLoad(async () => {
    const [ops, signals] = await Promise.all([api.operations(), api.signals()]);
    return { ops, signals };
  });
  const ops = data?.ops;
  const pending =
    ops &&
    missing(ops).filter(
      ({ s, t }) =>
        !queue.some(
          (q) =>
            q.kind === "check" &&
            q.shift === s.id &&
            ops.templates.some(
              (v) => v.id === q.template && v.series === t.series,
            ),
        ),
    ).length;
  return (
    <Card>
      <Text style={styles.sectionTitle}>Prioridades da filial</Text>
      {error ? (
        <ErrorBox message={error} onRetry={() => void reload()} />
      ) : data && ops ? (
        <>
          <RowLine label="Inspeções pendentes" value={String(pending)} />
          <RowLine
            label="Ordens em aberto"
            value={String(
              ops.orders.filter((o) => o.status !== "concluida").length,
            )}
          />
          <RowLine
            label="Planos vencidos"
            value={String(ops.plans.filter((p) => p.due).length)}
          />
          <RowLine
            label="Alertas não lidos"
            value={String(data.signals.unread)}
          />
          {data.signals.rows
            .filter((r) => !r.seen)
            .slice(0, 3)
            .map((r) => (
              <Muted key={r.id}>{r.title}</Muted>
            ))}
          <Button
            label="Ver inspeções e ocorrências"
            variant="ghost"
            onPress={open}
          />
        </>
      ) : null}
      {!error && (
        <Button
          label={loading ? "Consultando…" : "Atualizar prioridades"}
          variant="ghost"
          disabled={loading}
          onPress={() => void reload()}
        />
      )}
    </Card>
  );
}
export function HomeScreen({
  navigation,
}: BottomTabScreenProps<PatioTabs, "Inicio">) {
  const { me, queue, queueError, syncing, lastSyncNote } = useAuth();
  const { updated, data, error, loading, reload } = useLoad(api.summary);

  if (!me) return null;
  const canInspect = can(me.role, "inspect");
  const canRecordKm = canCollect(me.member);
  const openAction = ({ route }: Action) => {
    if (route === "Pneus") navigation.navigate("Pneus", { screen: "Tires" });
    else if (route === "Veiculos")
      navigation.navigate("Veiculos", { screen: "Vehicles" });
    else navigation.navigate("Campo");
  };
  const actions: Action[] = [
    {
      label: canInspect ? "Aferir pneu" : "Consultar pneus",
      hint: "Ler QR ou buscar por número de fogo",
      icon: "tire",
      route: "Pneus",
    },
    {
      label: canRecordKm ? "Registrar hodômetro" : "Consultar veículos",
      hint: "Buscar placa e abrir a ficha do veículo",
      icon: "vehicle",
      route: "Veiculos",
    },
  ];
  if (me.role === "admin" || me.role === "gestor_frota")
    actions.push({
      label: "Inspeções",
      hint: "Abrir coletas e checklists",
      icon: "inspection",
      route: "Campo",
    });

  const queueLabel = queueError
    ? "Fila indisponível"
    : syncing
      ? "Sincronizando…"
      : queue.length === 0
        ? "Nenhum envio pendente"
        : queue.length === 1
          ? "1 registro na fila"
          : queue.length + " registros na fila";

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void reload()} />
      }
    >
      <View style={styles.hero}>
        <View style={styles.heroHeading}>
          <Text style={styles.eyebrow}>SYSWORK / OPERAÇÃO DE FROTA</Text>
          <View style={styles.heroIcon}>
            <PatioIcon name="vehicle" color="#A6D7FF" size={24} />
          </View>
        </View>
        <Text accessibilityRole="header" style={styles.heading}>
          Operação no pátio
        </Text>
        <Text style={styles.unit}>
          {me.org} · {me.unit}
        </Text>
        {updated && (
          <Text style={styles.unit}>
            Resumo atualizado às {updated.toLocaleTimeString("pt-BR")}
          </Text>
        )}
        {canInspect && (
          <Pressable
            onPress={() => navigation.navigate("Sincronizar")}
            accessibilityRole="button"
            accessibilityHint="Abre o painel de sincronização"
            style={({ pressed }) => [styles.queue, pressed && styles.pressed]}
          >
            <PatioIcon name="sync" color="#A6D7FF" size={18} />
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.queueLabel, queueError && styles.queueWarning]}
            >
              {queueLabel}
            </Text>
            <PatioIcon name="arrow" color="#A6D7FF" size={16} />
          </Pressable>
        )}
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Ações rápidas
        </Text>
        <View style={styles.actionList}>
          {actions.map((action) => (
            <FieldAction
              key={action.route}
              action={action}
              onPress={() => openAction(action)}
            />
          ))}
        </View>
        {canInspect && (
          <Muted>
            Vai coletar offline? Abra as fichas online antes de ir pro pátio.
          </Muted>
        )}
      </View>

      <View style={styles.section}>
        {["admin", "gestor_frota"].includes(me.role) && (
          <Priorities open={() => navigation.navigate("Campo")} />
        )}
        <View style={styles.summaryHeading}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Resumo da filial
          </Text>
          {loading && !data && (
            <ActivityIndicator
              color={colors.emeraldDark}
              accessibilityLabel="Carregando resumo"
            />
          )}
        </View>
        {error && <ErrorBox message={error} onRetry={() => void reload()} />}
        <View style={styles.grid}>
          <Metric label="Veículos ativos" value={data?.active} />
          <Metric label="Pneus" value={data?.tires} />
          <Metric
            label="Sulco crítico · montados"
            value={data?.critical}
            tone={colors.danger}
          />
          <Metric
            label="Montados em atenção"
            value={data?.attention}
            tone={colors.warning}
          />
        </View>
        {data?.finance && (
          <Card>
            <RowLine label="CPK dos pneus" value={fmtCpk(data.finance.includedCost === 0 ? null : data.finance.cpk)} />
            <Muted>
              {data.finance.eligible} de {data.tires} com km válidos ·
              {data.finance.unpaid ? ` ${data.finance.unpaid} sem custo aprovado` : " apenas custos aprovados"}
            </Muted>
            <RowLine
              label="Custos pendentes"
              value={String(data.finance.pending)}
            />
          </Card>
        )}
        {canInspect && (
          <Card>
            <RowLine
              label="Conflitos em aberto"
              value={String(data?.conflicts ?? "—")}
            />
            {lastSyncNote && <Muted>{lastSyncNote}</Muted>}
          </Card>
        )}
      </View>
    </ScrollView>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value?: number;
  tone?: string;
}) {
  return (
    <View style={styles.metric}>
      <Text
        style={[
          styles.metricValue,
          value !== undefined && value > 0 && tone
            ? { color: tone }
            : undefined,
        ]}
      >
        {value ?? "—"}
      </Text>
      <Muted>{label}</Muted>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 28, gap: 24 },
  hero: {
    borderRadius: 22,
    padding: 18,
    gap: 8,
    backgroundColor: colors.petrol,
    borderWidth: 1,
    borderColor: "#284D71",
  },
  heroHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#173A57",
    alignItems: "center",
    justifyContent: "center",
  },
  eyebrow: {
    flexShrink: 1,
    fontFamily: font.bold,
    letterSpacing: 1.2,
    fontSize: 11,
    color: "#A6D7FF",
  },
  heading: { fontFamily: font.bold, color: "#FFFFFF", fontSize: 29 },
  unit: { fontFamily: font.medium, color: "#C1D7E9", fontSize: 14 },
  queue: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#3A5B7A",
  },
  pressed: { backgroundColor: "#173A57" },
  queueLabel: {
    flex: 1,
    fontFamily: font.medium,
    color: "#EAF4FD",
    fontSize: 14,
  },
  queueWarning: { color: "#FFD48C" },
  section: { gap: 10 },
  sectionTitle: { fontFamily: font.bold, fontSize: 18, color: colors.text },
  actionList: {
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
    gap: 1,
    backgroundColor: colors.border,
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 68,
    gap: 12,
    padding: 12,
    backgroundColor: colors.card,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  flex: { flex: 1 },
  actionTitle: {
    fontFamily: font.bold,
    fontSize: 15,
    color: colors.text,
    marginBottom: 2,
  },
  summaryHeading: { flexDirection: "row", alignItems: "center", gap: 10 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  metric: {
    flexBasis: "46%",
    flexGrow: 1,
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 4,
  },
  metricValue: {
    fontVariant: ["tabular-nums"],
    fontFamily: font.bold,
    fontSize: 26,
    color: colors.text,
  },
});
