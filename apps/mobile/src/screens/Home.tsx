import React from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNetInfo } from "@react-native-community/netinfo";
import { can } from "../../../../packages/domain";
import { mm } from "../../../../packages/domain/frota";
import { missing } from "../../../../packages/contracts/operations";
import { api, canCollect } from "../api";
import { useAuth } from "../auth";
import { ErrorBox, Muted, Title } from "../components";
import { Kicker, LinkRow, Reveal, radius, space, type } from "../craft";
import { useLoad } from "../hooks";
import { PatioIcon } from "../PatioIcon";
import { useTheme, font } from "../theme";

type Nav = {
  navigate: (screen: string, params?: object) => void;
  addListener: (event: "focus", cb: () => void) => () => void;
};
function FieldTasks({ open, version }: { open: () => void; version: number }) {
  const { queue } = useAuth();
  const { data, error, reload } = useLoad(api.operations, [
    queue.length,
    version,
  ]);
  if (error) return <ErrorBox message={error} onRetry={() => void reload()} />;
  if (!data) return <Muted>Consultando escala…</Muted>;
  const tasks = missing(data).filter(
    ({ s, t }) =>
      !queue.some(
        (q) =>
          q.kind === "check" &&
          q.shift === s.id &&
          data.templates.some(
            (v) => v.id === q.template && v.series === t.series,
          ),
      ),
  );
  const pending = tasks.length;
  return (
    <LinkRow
      title={
        pending === 1 ? "1 inspeção pendente" : pending + " inspeções pendentes"
      }
      icon="inspection"
      detail={
        data.offline
          ? "Escala offline"
          : tasks[0]
            ? tasks[0].s.plate + " · " + tasks[0].t.name
            : data.orders.filter((o) => o.status !== "concluida").length +
              " ordens abertas"
      }
      onPress={open}
    />
  );
}
export function HomeScreen({ navigation }: { navigation: Nav }) {
  const { colors } = useTheme();
  const inset = useSafeAreaInsets();
  const { isConnected, isInternetReachable } = useNetInfo();
  const online = isConnected && isInternetReachable !== false;
  const { me, queue, queueError, syncing } = useAuth();
  const { data, updated, error, loading, reload } = useLoad(api.summary);
  const [revision, refresh] = React.useReducer((x) => x + 1, 0);
  const update = React.useCallback(() => {
    refresh();
    void reload();
  }, [reload]);
  React.useEffect(
    () => navigation.addListener("focus", update),
    [navigation, update],
  );
  if (!me) return null;
  const inspect = can(me.role, "inspect");
  const failed = queue.some((q) => q.lastError);
  const label = queueError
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
      style={{ backgroundColor: colors.card }}
      refreshControl={
        <RefreshControl refreshing={loading && !!data} onRefresh={update} />
      }
      contentContainerStyle={{
        paddingHorizontal: space.page,
        paddingTop: inset.top + 18,
        paddingBottom: inset.bottom + 24,
        gap: space.section,
      }}
    >
      <View style={{ gap: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Kicker>{me.org}</Kicker>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <View
              style={{
                height: 7,
                width: 7,
                borderRadius: 4,
                backgroundColor:
                  online && !error ? colors.success : colors.warning,
              }}
            />
            <Text
              style={{
                fontFamily: font.medium,
                fontSize: 13,
                color: online && !error ? colors.success : colors.warning,
              }}
            >
              {online == null
                ? "Verificando"
                : !online
                  ? "Offline"
                  : error
                    ? "Sem resposta"
                    : "Online"}
            </Text>
          </View>
        </View>
        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontFamily: font.bold,
            fontSize: type.display,
            letterSpacing: -1.25,
          }}
        >
          {me.unit}
        </Text>
        <Muted>
          {data?.active ?? "—"} veículos ativos · {data?.mounted ?? "—"} pneus
          montados
        </Muted>
      </View>
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
          {(
            [
              {
                name: "vehicle",
                title: canCollect(me.member) ? "Iniciar ronda" : "Ver veículos",
                hint: "Por placa",
                route: "Veiculos",
              },
              {
                name: "tire",
                title: inspect ? "Aferir pneu" : "Ver pneus",
                hint: "Fogo ou QR",
                route: "Pneus",
              },
            ] as const
          ).map((a, i) => (
            <Pressable
              key={a.route}
              accessibilityRole="button"
              onPress={() =>
                navigation.navigate(
                  a.route,
                  a.route === "Pneus"
                    ? { unchecked: false, request: Date.now() }
                    : undefined,
                )
              }
              style={({ pressed }) => ({
                flexGrow: 1,
                flexBasis: 126,
                borderRadius: radius.group,
                padding: 16,
                gap: 4,
                backgroundColor: i ? colors.bg : colors.petrol,
                opacity: pressed ? 0.78 : 1,
              })}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  marginBottom: 12,
                }}
              >
                <PatioIcon
                  name={a.name}
                  color={i ? colors.emeraldDark : "#91C7FF"}
                  size={26}
                />
                <PatioIcon
                  name="arrow"
                  size={18}
                  color={i ? colors.muted : "#BEDAFF"}
                />
              </View>
              <Text
                style={{
                  color: i ? colors.text : "#FFF",
                  fontFamily: font.bold,
                  fontSize: 17,
                }}
              >
                {a.title}
              </Text>
              <Text
                style={{
                  color: i ? colors.muted : "#CBDEEF",
                  fontFamily: font.regular,
                  fontSize: 14,
                }}
              >
                {a.hint}
              </Text>
            </Pressable>
          ))}
        </View>
        {inspect && (
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate("Sincronizar")}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              minHeight: 48,
            }}
          >
            {syncing ? (
              <ActivityIndicator color={colors.emeraldDark} />
            ) : (
              <PatioIcon name="sync" size={19} color={colors.muted} />
            )}
            <Text
              accessibilityLiveRegion="polite"
              style={{
                flex: 1,
                fontFamily: font.medium,
                color:
                  failed || queueError
                    ? colors.danger
                    : queue.length
                      ? colors.warning
                      : colors.muted,
              }}
            >
              {label}
              {failed ? " · Revisar" : ""}
              {data?.conflicts ? " · Conflitos: " + data.conflicts : ""}
            </Text>
            <PatioIcon name="chevron" color={colors.muted} size={16} />
          </Pressable>
        )}
      </View>
      <View style={{ gap: 14 }}>
        <Title>Prioridades do pátio</Title>
        {error && <ErrorBox message={error} onRetry={() => void reload()} />}
        {data && (
          <Reveal style={{ gap: 6 }}>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                rowGap: 12,
                paddingBottom: 16,
                borderBottomWidth: 1,
                borderColor: colors.border,
              }}
            >
              {(
                [
                  [
                    data.critical === 1 ? "Crítico" : "Críticos",
                    data.critical,
                    colors.danger,
                  ],
                  ["Atenção", data.attention, colors.warning],
                  ["Sem aferição", data.unchecked, colors.text],
                ] as const
              ).map(([label, n, tone]) => (
                <View
                  key={label}
                  style={{ flexBasis: 93, flexGrow: 1, gap: 2 }}
                >
                  <Text
                    style={{
                      fontFamily: font.bold,
                      fontVariant: ["tabular-nums"],
                      color: n ? tone : colors.muted,
                      fontSize: 28,
                    }}
                  >
                    {n}
                  </Text>
                  <Muted>{label}</Muted>
                </View>
              ))}
            </View>
            {data.priorities.map((p) => (
              <LinkRow
                key={p.id}
                title={p.plate ?? p.fire}
                detail={(p.plate ? p.fire + " · " : "") + "Sulco crítico"}
                icon="alert"
                metric={mm(p.groove)}
                accent={colors.danger}
                onPress={() =>
                  navigation.navigate("TireDetail", {
                    id: p.id,
                    fireNumber: p.fire,
                  })
                }
              />
            ))}
            {!data.critical && (
              <Muted>Nenhum pneu montado abaixo do limite legal.</Muted>
            )}
            {!!data.unchecked && (
              <LinkRow
                icon="gauge"
                title="Localizar sem aferição"
                detail="Pneus montados na vida atual"
                onPress={() =>
                  navigation.navigate("Pneus", {
                    unchecked: true,
                    request: Date.now(),
                  })
                }
              />
            )}
          </Reveal>
        )}
        {!data && loading && <ActivityIndicator color={colors.emeraldDark} />}
        {["gestor_frota", "admin"].includes(me.role) && (
          <FieldTasks
            version={revision}
            open={() => navigation.navigate("Campo")}
          />
        )}
        {updated && (
          <Muted>
            Última consulta às {updated.toLocaleTimeString("pt-BR")}
          </Muted>
        )}
      </View>
    </ScrollView>
  );
}
