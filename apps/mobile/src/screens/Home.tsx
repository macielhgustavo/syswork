import { useNetInfo } from "@react-native-community/netinfo";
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
import { useTheme, themed, font } from "../theme";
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
  const { colors } = useTheme();
  const styles = sheet(colors);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      accessibilityHint={action.hint}
      android_ripple={{ color: colors.border }}
      onPress={onPress}
      style={({pressed})=> [styles.action, pressed && styles.pressed]}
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
  const { colors } = useTheme();
  const styles = sheet(colors);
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
  const { colors } = useTheme();
  const styles = sheet(colors);
  const { isConnected, isInternetReachable } = useNetInfo();
  const online = isConnected && isInternetReachable !== false;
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
      hint: "QR Code ou número de fogo",
      icon: "tire",
      route: "Pneus",
    },
    {
      label: canRecordKm ? "Registrar hodômetro" : "Consultar veículos",
      hint: "Placa, mapa e quilometragem",
      icon: "vehicle",
      route: "Veiculos",
    },
  ];
  if (me.role === "admin" || me.role === "gestor_frota")
    actions.push({
      label: "Inspeções",
      hint: "Checklists e ocorrências",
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
          <Text style={styles.eyebrow}>{me.org}</Text>
          <Text style={[styles.connection, online !== true && {color:colors.warning, backgroundColor:colors.warningBg}]}>
            {online == null ? "Verificando rede" : online ? "Online" : "Offline"}
          </Text>
        </View>
        <Text accessibilityRole="header" style={styles.heading}>{me.unit}</Text>
        <View style={styles.grid}>
          <Metric label="Veículos ativos" value={data?.active} />
          <Metric label="Pneus" value={data?.tires} />
        </View>
        {canInspect && (
          <Pressable
            onPress={() => navigation.navigate("Sincronizar")}
            accessibilityRole="button"
            accessibilityHint="Abre o painel de sincronização"
            style={({ pressed }) => [styles.queue, pressed && styles.pressed]}
          >
            <PatioIcon name="sync" color={colors.emeraldDark} size={18} />
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.queueLabel, (queueError || queue.length > 0) && styles.queueWarning]}
            >
              {queueLabel}
            </Text>
            <PatioIcon name="arrow" color={colors.emeraldDark} size={16} />
          </Pressable>
        )}
      </View>

      <View style={styles.section}>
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
            Para trabalhar offline, abra as fichas enquanto estiver conectado.
          </Muted>
        )}
      </View>

      <View style={styles.section}>

        <View style={styles.summaryHeading}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Pneus montados
          </Text>
          {loading && !data && (
            <ActivityIndicator
              color={colors.emeraldDark}
              accessibilityLabel="Carregando resumo"
            />
          )}
        </View>
        {error && <ErrorBox message={error} onRetry={() => void reload()} />}
        {updated && <Muted>Resumo atualizado às {updated.toLocaleTimeString("pt-BR")}</Muted>}
        <View style={styles.grid}>
          <Metric
            label="Sulco crítico"
            value={data?.critical}
            tone={colors.danger}
          />
          <Metric
            label="Em atenção"
            value={data?.attention}
            tone={colors.warning}
          />
        </View>
        {["admin", "gestor_frota"].includes(me.role) && (
          <Priorities open={() => navigation.navigate("Campo")} />
        )}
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
  const { colors } = useTheme();
  const styles = sheet(colors);
  return (
    <View style={[styles.metric, !!value && !!tone && {backgroundColor: tone === colors.danger ? colors.dangerBg : colors.warningBg}]}>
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

const sheet = themed(colors => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 32, gap: 18 },
  hero: { gap: 6 },
  heroHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  connection: { color: colors.success, backgroundColor: colors.successBg, fontFamily: font.bold,
    paddingVertical: 5, paddingHorizontal: 10, borderRadius: 10, fontSize: 12 },
  eyebrow: { flex: 1, fontFamily: font.bold, fontSize: 12, textTransform: "uppercase",
    color: colors.emeraldDark, letterSpacing: 1 },
  heading: { fontFamily: font.bold, color: colors.text, fontSize: 29, letterSpacing: -1 },
  queue: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10,
    paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.tint },
  pressed: { backgroundColor: colors.border },
  queueLabel: { flex: 1, fontFamily: font.medium, color: colors.emeraldDark, fontSize: 14 },
  queueWarning: { color: colors.warning },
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
    minHeight: 74,
    gap: 12,
    padding: 12,
    backgroundColor: colors.card,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.tint,
    alignItems: "center",
    justifyContent: "center",
  },
  flex: { flex: 1 },
  actionTitle: {
    fontFamily: font.bold,
    fontSize: 17,
    color: colors.text,
    marginBottom: 2,
  },
  summaryHeading: { flexDirection: "row", alignItems: "center", gap: 10 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 1, marginVertical: 4, overflow: "hidden", backgroundColor: colors.border, borderRadius: 14 },
  metric: {
    flexBasis: "46%",
    flexGrow: 1,
    backgroundColor: colors.card,
    paddingHorizontal: 14, paddingVertical: 10,
    gap: 4,
  },
  metricValue: {
    fontVariant: ["tabular-nums"],
    fontFamily: font.bold,
    fontSize: 26,
    color: colors.text,
  },
}));
