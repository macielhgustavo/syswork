import {
  parseGroove,
  measureErrors,
  measurementFields,
  measurementLabels,
  type MeasurementField,
  type MeasurementValues,
} from "../measurement";
import { can } from "../../../../packages/domain";
import { LEGAL_MIN_GROOVE, mm } from "../../../../packages/domain/frota";
import { Disclosure, LinkRow, Kicker, Reveal, feedback } from "../craft";
import { Tread } from "../Tread";
import type { Round } from "../round";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import React, { useEffect, useRef, useState } from "react";
import {
  useWindowDimensions,
  FlatList,
  Keyboard,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Scanner } from "../Scanner";
import { api, canCollect } from "../api";
import { useAuth } from "../auth";
import {
  Button,
  Card,
  Chip,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Muted,
  RowLine,
} from "../components";
import { useLoad } from "../hooks";
import { useDraft } from "../draft";
import { enqueue, observeReceipt } from "../queue";
import { useTheme, themed, font } from "../theme";
import { fmtCpk, fmtDate, fmtKm, num, text, type Row } from "../types";

type Nav = {
  replace: (screen: string, params: object) => void;
  navigate: (screen: string, params?: object) => void;
  goBack: () => void;
  addListener?: (event: "focus", listener: () => void) => () => void;
};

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
function displayMeasurement(
  value: number | null,
  divisor: number,
  unit: string,
) {
  if (value === null) return "—";
  return (
    (value / divisor).toLocaleString("pt-BR", {
      minimumFractionDigits: divisor === 10 ? 1 : 0,
      maximumFractionDigits: 1,
    }) +
    " " +
    unit
  );
}

function tireCpk(t: Row): number | null {
  return num(t, ["cpk_milli", "cpkMilli", "cpk"]);
}

export function TiresScreen({
  navigation,
  route,
}: {
  navigation: Nav;
  route: { params?: { unchecked?: boolean; request?: number } };
}) {
  const { colors } = useTheme();

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!route.params?.request) return;
    setStatus(route.params.unchecked ? "unchecked" : "");
    setQuery("");
    setDebounced("");
  }, [route.params?.request]);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 230);
    return () => clearTimeout(t);
  }, [query]);
  const { data, error, loading, reload } = useLoad(
    async () => ({
      status,
      query: debounced,
      rows: await api.tires(
        debounced,
        status === "unchecked" ? "montado" : status,
      ),
    }),
    [debounced, status],
  );

  const current =
    data?.status === status && data.query === query ? data.rows : null;
  const rows =
    status === "unchecked"
      ? current?.filter((t) => t.min_groove === null)
      : current;
  return (
    <FlatList
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      style={{ backgroundColor: colors.card }}
      contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
      initialNumToRender={10}
      data={rows ?? []}
      keyExtractor={(t) => t.id}
      refreshControl={
        <RefreshControl
          refreshing={loading && !!current}
          onRefresh={() => void reload()}
        />
      }
      ListHeaderComponent={
        <View style={{ gap: 10, paddingVertical: 10 }}>
          <Field
            search
            label="Buscar por fogo ou placa"
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            autoCapitalize="characters"
            placeholder="Número de fogo ou placa"
          />
          <Scanner
            open={(id, fireNumber) =>
              navigation.navigate("TireDetail", { id, fireNumber })
            }
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}
          >
            {Object.entries({
              "": "Todos",
              unchecked: "Sem aferição",
              ...statusLabel,
            }).map(([key, label]) => (
              <Chip
                key={key}
                label={label}
                active={status === key}
                onPress={() => setStatus(key)}
              />
            ))}
          </ScrollView>
          {error ? (
            <ErrorBox message={error} onRetry={() => void reload()} />
          ) : !current ? (
            <Loading label="Buscando pneus…" />
          ) : (
            <Muted>
              {rows?.length} resultados
              {current.length === 200
                ? " nos primeiros 200 pneus. Refine a busca."
                : ""}
            </Muted>
          )}
        </View>
      }
      ListEmptyComponent={
        error || !current ? undefined : (
          <Empty
            title="Nenhum resultado"
            hint="Confira a busca ou altere o filtro."
          />
        )
      }
      renderItem={({ item }) => {
        const location = [
          text(item, ["plate"], ""),
          text(item, ["position"], ""),
        ]
          .filter(Boolean)
          .join(" · ");
        const level = item.level;
        return (
          <LinkRow
            title={tireTitle(item)}
            detail={
              (location || statusLabel[String(item.status)] || "—") +
              "\n" +
              tireSubtitle(item)
            }
            metric={
              level === "critico"
                ? "Crítico"
                : level === "atencao"
                  ? "Atenção"
                  : displayMeasurement(num(item, ["min_groove"]), 10, "mm")
            }
            accent={
              level === "critico"
                ? colors.danger
                : level === "atencao"
                  ? colors.warning
                  : colors.muted
            }
            onPress={() =>
              navigation.navigate("TireDetail", {
                id: item.id,
                fireNumber: tireTitle(item),
              })
            }
          />
        );
      }}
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
  const { colors } = useTheme();
  const inset = useSafeAreaInsets();
  const styles = sheet(colors);
  const { me, queue, queueError } = useAuth();
  const { id } = route.params;
  const {
    data: result,
    error,
    loading,
    reload,
  } = useLoad(() => api.tire(id), [id]);
  useEffect(
    () => navigation.addListener?.("focus", () => void reload()),
    [navigation, reload],
  );

  const data = result?.tire.id === id ? result : null;
  if (loading && !data) return <Loading label="Carregando pneu…" />;
  const tire = data?.tire;
  const version = num(tire, ["version"]);
  const status = text(tire, ["status"], "");
  const location = [
    text(tire, ["plate"], ""),
    text(tire, ["position", "position_code"], ""),
  ]
    .filter(Boolean)
    .join(" · ");
  const inspected = fmtDate(tire?.inspected_at);
  const pending = queue.filter(
    (item) => item.kind === "afericao" && item.target === id,
  );
  const finance = !!me && can(me.role, "fleet_cost_view");
  const last = data?.inspections.find((row) => row.life === tire?.life);
  const canMeasure =
    !!me &&
    canCollect(me.member) &&
    !!tire &&
    status !== "descartado" &&
    version !== null &&
    Number.isInteger(version) &&
    version > 0;
  const level =
    tire?.level === "critico"
      ? { label: "Sulco crítico", color: colors.danger }
      : tire?.level === "atencao"
        ? { label: "Em atenção", color: colors.warning }
        : tire?.level === "ok"
          ? { label: "Sulco OK", color: colors.emeraldDark }
          : null;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: 28 + inset.bottom },
      ]}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void reload()} />
      }
    >
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>NÚMERO DE FOGO</Text>
        <Text accessibilityRole="header" style={styles.heroTitle}>
          {route.params.fireNumber}
        </Text>
        <Text style={styles.heroDetail}>
          {tire ? tireSubtitle(tire) : "Detalhes da posição e das aferições"}
        </Text>
        {tire && (
          <Text style={styles.heroDetail}>
            {statusLabel[status] ?? (status || "Situação indisponível")}
            {location ? " · " + location : ""}
          </Text>
        )}
      </View>
      {error ? (
        <ErrorBox message={error} onRetry={() => void reload()} />
      ) : null}
      {tire ? (
        <>
          <Card>
            <View style={styles.cardHead}>
              <Text accessibilityRole="header" style={styles.cardHeading}>
                Última aferição
              </Text>
              {level && (
                <Text style={[styles.condition, { color: level.color }]}>
                  {level.label}
                </Text>
              )}
            </View>
            <Tread
              readings={["groove_ext", "groove_center", "groove_int"].map(
                (key) => num(last, [key]),
              )}
            />
            <View style={styles.metrics}>
              <View style={styles.metric}>
                <Muted>Menor sulco</Muted>
                <Text style={styles.metricNumber}>
                  {displayMeasurement(num(tire, ["min_groove"]), 10, "mm")}
                </Text>
              </View>
              <View style={styles.metric}>
                <Muted>Pressão</Muted>
                <Text style={styles.metricNumber}>
                  {displayMeasurement(num(tire, ["pressure_psi"]), 1, "psi")}
                </Text>
              </View>
            </View>
            <Muted>
              {inspected === "—"
                ? "Sem data de aferição disponível."
                : inspected}
            </Muted>
            {level && tire.level !== "ok" && (
              <Text style={{ color: level.color, fontFamily: font.medium }}>
                {tire.level === "critico"
                  ? "Abaixo do limite legal de " + mm(LEGAL_MIN_GROOVE) + "."
                  : "Abaixo do alerta de sulco da filial."}
              </Text>
            )}
            {queueError ? (
              <Muted>Não foi possível verificar a fila deste aparelho.</Muted>
            ) : (
              pending.length > 0 && (
                <Text style={styles.pending}>
                  Fila deste pneu: {pending.length}
                  {pending.some((item) => item.lastError)
                    ? " · confira os avisos em Envios"
                    : " · veja o andamento em Envios"}
                </Text>
              )
            )}
            {canMeasure && (
              <Button
                label="Nova aferição"
                disabled={queueError}
                onPress={() =>
                  navigation.navigate("Inspection", {
                    id,
                    fireNumber: route.params.fireNumber,
                    baseVersion: version,
                    location,
                  })
                }
              />
            )}
          </Card>
          <Card>
            <RowLine label="DOT" value={text(tire, ["dot"])} />
            <RowLine
              label="Vida atual"
              value={text(tire, ["life", "current_life"])}
            />
            {finance && tire.cpk !== undefined && (
              <RowLine label="CPK" value={fmtCpk(tireCpk(tire))} />
            )}
            <RowLine
              label="KM acumulado"
              value={fmtKm(num(tire, ["total_km", "km", "km_total"]))}
            />
          </Card>
        </>
      ) : null}
      {data && (
        <>
          <Disclosure title="Vidas e quilometragem">
            {(data?.lives ?? []).length === 0 ? (
              <Muted>Nenhuma vida registrada.</Muted>
            ) : (
              data!.lives.map((life, i) => (
                <Card key={i}>
                  <RowLine label="Vida" value={text(life, ["life"])} />
                  <RowLine
                    label="KM"
                    value={fmtKm(num(life, ["km", "total_km"]))}
                  />
                  {finance && life.cpk !== undefined && (
                    <RowLine
                      label="CPK da vida"
                      value={fmtCpk(
                        num(life, ["cpk_milli", "cpkMilli", "cpk"]),
                      )}
                    />
                  )}
                </Card>
              ))
            )}
          </Disclosure>
          <Disclosure title="Aferições recentes">
            {(data?.inspections ?? []).length === 0 ? (
              <Muted>Nenhuma aferição registrada ainda.</Muted>
            ) : (
              data!.inspections.slice(0, 10).map((ins, i) => (
                <Card key={text(ins, ["id"], String(i))}>
                  <RowLine
                    label="Data"
                    value={fmtDate(ins.observed_at ?? ins.created_at ?? ins.at)}
                  />
                  <RowLine
                    label="Sulco (ext/cent/int)"
                    value={[
                      ins.groove_ext ?? ins.grooveExt,
                      ins.groove_center ?? ins.grooveCenter,
                      ins.groove_int ?? ins.grooveInt,
                    ]
                      .map((v) =>
                        typeof v === "number"
                          ? `${(v / 10).toFixed(1).replace(".", ",")} mm`
                          : "—",
                      )
                      .join(" · ")}
                  />
                  <RowLine
                    label="Pressão"
                    value={displayMeasurement(
                      num(ins, ["pressure_psi", "pressurePsi"]),
                      1,
                      "psi",
                    )}
                  />
                </Card>
              ))
            )}
          </Disclosure>
          <Disclosure title="Movimentações">
            {(data?.movements ?? []).length === 0 ? (
              <Muted>Nenhuma movimentação registrada.</Muted>
            ) : (
              data!.movements.slice(0, 10).map((mov, i) => (
                <Card key={text(mov, ["id"], String(i))}>
                  <RowLine
                    label={
                      movementLabel[text(mov, ["type"], "")] ??
                      text(mov, ["type"], "Movimentação")
                    }
                    value={fmtDate(mov.created_at ?? mov.at)}
                  />
                  <RowLine
                    label="Posição"
                    value={
                      [
                        text(mov, ["plate"], ""),
                        text(
                          mov,
                          ["to_position", "position", "from_position"],
                          "",
                        ),
                      ]
                        .filter((s) => s && s !== "—")
                        .join(" · ") || "—"
                    }
                  />
                </Card>
              ))
            )}
          </Disclosure>
        </>
      )}
    </ScrollView>
  );
}

type InspectionProps = {
  navigation: Nav;
  route: {
    params: {
      id: string;
      fireNumber: string;
      baseVersion?: number;
      location?: string;
      fromMap?: boolean;
      round?: Round;
    };
  };
};
export function InspectionScreen(props: InspectionProps) {
  const { id, baseVersion, round } = props.route.params;
  // A aba pode continuar montada ao iniciar a sequência de outro veículo.
  return (
    <InspectionForm
      key={[id, baseVersion, round?.index, round?.plate].join("/")}
      {...props}
    />
  );
}

function InspectionForm({ navigation, route }: InspectionProps) {
  const { colors } = useTheme();
  const inset = useSafeAreaInsets();
  const styles = sheet(colors);
  const { me, queue, queueError, refreshQueue, syncNow, syncing } = useAuth();
  const [focused, focus] = useState<MeasurementField | null>(null);
  const { width, fontScale } = useWindowDimensions();
  const sideBySide = (width - 80) / fontScale >= 240;
  const [values, setValues] = useState<MeasurementValues>({
    ext: "",
    center: "",
    int: "",
    pressure: "",
    odometer: "",
  });
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const inputs = useRef<
    Partial<Record<MeasurementField, { focus: () => void } | null>>
  >({});
  const submitting = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const errors = measureErrors(values);
  const { baseVersion, id, fireNumber, round } = route.params;
  const next = round?.steps[round.index + 1];
  const blocked =
    queueError ||
    (!!round &&
      queue.some((row) => row.kind === "afericao" && row.target === id));
  const depths = [values.ext, values.center, values.int].map(parseGroove);
  const review =
    depths
      .map((n) => (n === null ? "—" : (n / 10).toFixed(1).replace(".", ",")))
      .join(" / ") +
    " mm · " +
    (values.pressure || "—") +
    " psi" +
    (values.odometer ? " · " + values.odometer + " km" : "");
  const critical = depths.some((n) => n !== null && n < LEGAL_MIN_GROOVE);
  const [receipt, setReceipt] = useState<"registrada" | "conflito">();
  const [mutation, setMutation] = useState("");
  const queued = queue.find((item) => item.mutationId === mutation);
  const savedId = useRef("");
  useEffect(
    () =>
      observeReceipt((member, id, state) => {
        if (member === me?.member && id === savedId.current) setReceipt(state);
      }),
    [me?.member],
  );

  const validVersion =
    typeof baseVersion === "number" &&
    Number.isInteger(baseVersion) &&
    baseVersion > 0;
  const permission = !!me && canCollect(me.member);
  const draft = useDraft(
    "afericao/" + id + "/" + baseVersion,
    values,
    setValues,
  );

  async function submit() {
    if (submitting.current) return;
    setFailure("");
    setAttempted(true);
    if (blocked || !me || !permission || !validVersion) return;
    const invalid = measurementFields.find((key) => errors[key]);
    if (invalid) {
      inputs.current[invalid]?.focus();
      return;
    }
    const grooveExt = parseGroove(values.ext);
    const grooveCenter = parseGroove(values.center);
    const grooveInt = parseGroove(values.int);
    if (grooveExt === null || grooveCenter === null || grooveInt === null)
      return;
    submitting.current = true;
    setBusy(true);
    Keyboard.dismiss();
    try {
      const batch = await draft.submit((key) =>
        enqueue(
          me.member,
          {
            kind: "afericao",
            target: id,
            label: `Aferição pneu ${fireNumber}`,
            baseVersion,
            grooveExt,
            grooveCenter,
            grooveInt,
            pressurePsi: Number(values.pressure),
            odometerKm: values.odometer.trim()
              ? Number(values.odometer)
              : undefined,
          },
          key,
        ),
      );
      if (active.current) {
        savedId.current = batch[batch.length - 1].mutationId;
        setMutation(savedId.current);
      }
    } catch {
      submitting.current = false;
      if (active.current) {
        setBusy(false);
        setFailure(
          "Não foi possível confirmar a gravação no aparelho. Confira a fila em Envios antes de tentar novamente.",
        );
      }
      return;
    }
    if (active.current) {
      setBusy(false);
      setSaved(true);
      feedback(true);
    }
    // A confirmação de gravação local não espera pela rede nem depende dela.
    void refreshQueue()
      .then(() => syncNow())
      .catch(() => {});
  }

  function input(
    key: MeasurementField,
    placeholder: string,
    next?: MeasurementField,
  ) {
    const error = attempted ? errors[key] : undefined;
    const isGroove = key === "ext" || key === "center" || key === "int";
    return (
      <View style={[styles.inputGroup, sideBySide && isGroove && { flex: 1 }]}>
        <Text style={styles.inputLabel}>{measurementLabels[key]}</Text>
        <TextInput
          ref={(node) => {
            inputs.current[key] = node;
          }}
          accessibilityLabel={
            measurementLabels[key] + (isGroove ? " em milímetros" : "")
          }
          accessibilityHint={error}
          value={values[key]}
          onChangeText={(value) =>
            setValues((previous) => ({ ...previous, [key]: value }))
          }
          editable={!busy}
          keyboardType={isGroove ? "decimal-pad" : "number-pad"}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          returnKeyType={next ? "next" : "done"}
          submitBehavior={next ? "submit" : "blurAndSubmit"}
          onSubmitEditing={() =>
            next ? inputs.current[next]?.focus() : Keyboard.dismiss()
          }
          onFocus={() => focus(key)}
          onBlur={() => focus((current) => (current === key ? null : current))}
          selectionColor={colors.emeraldDark}
          autoFocus={key === "ext" && !!round && round.index > 0}
          selectTextOnFocus
          style={[
            styles.input,
            isGroove && {
              fontSize: 22,
              fontVariant: ["tabular-nums"],
              textAlign: "center",
            },
            focused === key && {
              borderColor: colors.emeraldDark,
              backgroundColor: colors.tint,
            },
            error && styles.invalidInput,
          ]}
        />
        {error && (
          <Text accessibilityLiveRegion="polite" style={styles.errorText}>
            {error}
          </Text>
        )}
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: 28 + inset.bottom },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>
          {round
            ? `${round.plate}  ·  ${round.steps[round.index].code}  ·  ${round.index + 1} de ${round.steps.length}`
            : route.params.location || "COLETA INDIVIDUAL"}
        </Text>
        <Text accessibilityRole="header" style={styles.heroTitle}>
          Pneu {fireNumber}
        </Text>
        {round && (
          <View
            style={{
              height: 5,
              backgroundColor: colors.border,
              borderRadius: 3,
            }}
          >
            <View
              style={{
                height: 5,
                borderRadius: 3,
                backgroundColor: colors.emerald,
                width: `${(100 * (round.index + (saved ? 1 : 0))) / round.steps.length}%`,
              }}
            />
          </View>
        )}
        <Text style={styles.heroDetail}>
          {saved
            ? round && !next
              ? "Ronda concluída no aparelho"
              : "Leitura concluída"
            : "Em preenchimento · Salva primeiro no aparelho"}
        </Text>
      </View>
      {draft.warning}
      {draft.gate ??
        (saved ? (
          <Reveal
            style={{
              gap: 12,
              backgroundColor: colors.card,
              padding: 18,
              borderRadius: 18,
            }}
          >
            <Text
              accessibilityRole="header"
              accessibilityLiveRegion="polite"
              style={[
                styles.cardHeading,
                {
                  color:
                    receipt === "registrada"
                      ? colors.success
                      : receipt
                        ? colors.danger
                        : colors.text,
                },
              ]}
            >
              {receipt === "registrada"
                ? "Aferição sincronizada"
                : receipt
                  ? "Conflito de aferição"
                  : "Aferição salva no aparelho"}
            </Text>
            <Muted>
              {receipt === "registrada"
                ? "Recebimento confirmado pelo servidor."
                : receipt
                  ? "O servidor pediu revisão. Confira em Envios."
                  : queueError
                    ? "Fila indisponível. Preserve os dados do aplicativo."
                    : syncing
                      ? "Enviando. Ainda sem confirmação do servidor."
                      : queued?.lastError
                        ? "Envio não confirmado. Confira a pendência em Envios."
                        : "Sem confirmação do servidor. Confira em Envios."}
            </Muted>
            <Tread readings={depths} />
            <Muted>
              {values.pressure} psi
              {values.odometer ? " · " + values.odometer + " km" : ""}
            </Muted>
            {round ? (
              <>
                {next && (
                  <Button
                    label={`Próxima · ${next.code} · ${next.fireNumber}`}
                    onPress={() =>
                      navigation.replace("Inspection", {
                        ...next,
                        round: {
                          ...round,
                          index: round.index + 1,
                          saved: [...(round.saved ?? []), review],
                        },
                      })
                    }
                  />
                )}
                {!next && (
                  <Disclosure title="Conferir a ronda">
                    <Muted>
                      Leituras gravadas no aparelho. Consulte Envios para
                      acompanhar o recebimento.
                    </Muted>
                    {[...(round.saved ?? []), review].map((reading, i) => (
                      <RowLine
                        key={round.steps[i].id}
                        label={
                          round.steps[i].code +
                          " · " +
                          round.steps[i].fireNumber
                        }
                        value={reading}
                      />
                    ))}
                  </Disclosure>
                )}
                <Button
                  variant="ghost"
                  label="Voltar ao mapa"
                  onPress={() => navigation.goBack()}
                />
              </>
            ) : (
              <Button
                label={
                  route.params.fromMap ? "Voltar ao mapa" : "Voltar à ficha"
                }
                onPress={() => navigation.goBack()}
              />
            )}
            <Button
              variant="ghost"
              label="Conferir envios"
              onPress={() => navigation.navigate("Sincronizar")}
            />
          </Reveal>
        ) : (
          <>
            {!round &&
              queue.some(
                (row) => row.kind === "afericao" && row.target === id,
              ) && (
                <Text style={styles.pending}>
                  Já existe uma leitura deste pneu na fila. Confira em Envios
                  antes de repetir a coleta.
                </Text>
              )}
            {blocked && (
              <ErrorBox message="Confira Envios antes de continuar. Há uma pendência ou a fila está indisponível." />
            )}
            {!validVersion && (
              <ErrorBox message="A ficha está sem a versão do pneu. Volte à ficha e atualize os dados antes de coletar." />
            )}
            {!permission && (
              <ErrorBox message="A sessão não permite nova coleta. Confira seu acesso antes de registrar." />
            )}
            <Card>
              <Text accessibilityRole="header" style={styles.cardHeading}>
                Sulcos · mm
              </Text>

              <Tread
                zone={focused ? measurementFields.indexOf(focused) : -1}
                readings={depths}
                select={(i) => inputs.current[measurementFields[i]]?.focus()}
              />
              <View
                style={{ flexDirection: sideBySide ? "row" : "column", gap: 8 }}
              >
                {input("ext", "—", "center")}
                {input("center", "—", "int")}
                {input("int", "—", "pressure")}
              </View>
            </Card>
            <Card>
              {critical && (
                <Text
                  accessibilityLiveRegion="polite"
                  style={{ color: colors.danger, fontFamily: font.medium }}
                >
                  Sulco crítico · abaixo de {mm(LEGAL_MIN_GROOVE)}
                </Text>
              )}
              <View
                style={{
                  flexDirection: sideBySide ? "row" : "column",
                  gap: 12,
                }}
              >
                <View style={{ flex: sideBySide ? 1 : undefined }}>
                  {input("pressure", "—", "odometer")}
                </View>
                <View style={{ flex: sideBySide ? 1 : undefined }}>
                  {input("odometer", "Opcional")}
                </View>
              </View>
            </Card>
            <View style={{ gap: 4 }}>
              <Kicker>Confira · {fireNumber}</Kicker>
              <Muted>
                {depths.every((n) => n === null) && !values.pressure
                  ? "Use vírgula ou ponto para os sulcos. Informe a pressão em psi."
                  : review}
              </Muted>
            </View>
            {failure ? <ErrorBox message={failure} /> : null}
            <Button
              busy={busy}
              icon="check"
              label={busy ? "Salvando no aparelho…" : "Salvar aferição"}
              onPress={() => void submit()}
              disabled={!!blocked || busy || !validVersion || !permission}
            />
          </>
        ))}
    </ScrollView>
  );
}

const sheet = themed((colors) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 16, paddingBottom: 28, gap: 12 },
    hero: { gap: 6, paddingVertical: 6 },
    eyebrow: {
      color: colors.emeraldDark,
      fontFamily: font.bold,
      fontSize: 12,
      letterSpacing: 1.2,
    },
    heroTitle: { color: colors.text, fontFamily: font.bold, fontSize: 29 },
    heroDetail: { color: colors.muted, fontFamily: font.medium, fontSize: 14 },
    cardHeading: {
      color: colors.text,
      fontFamily: font.bold,
      fontSize: 16,
      flexShrink: 1,
    },
    condition: {
      fontFamily: font.bold,
      fontSize: 13,
      flexShrink: 1,
      textAlign: "right",
    },
    metrics: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    metric: {
      flexGrow: 1,
      minWidth: 96,
      padding: 12,
      borderRadius: 10,
      backgroundColor: colors.bg,
      gap: 4,
    },
    metricNumber: {
      color: colors.text,
      fontFamily: font.bold,
      fontSize: 20,
      fontVariant: ["tabular-nums"],
    },
    pending: { fontFamily: font.medium, fontSize: 13, color: colors.warning },
    inputGroup: { gap: 4 },
    inputLabel: { fontFamily: font.bold, fontSize: 14, color: colors.text },
    input: {
      minHeight: 49,
      paddingHorizontal: 12,
      paddingVertical: 8,
      fontFamily: font.medium,
      fontSize: 18,
      backgroundColor: colors.card,
      color: colors.text,
      borderColor: colors.outline,
      borderWidth: 1,
      borderRadius: 10,
    },
    invalidInput: { borderColor: colors.danger, borderWidth: 2 },
    errorText: { color: colors.danger, fontFamily: font.medium, fontSize: 12 },
    cardHead: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      gap: 8,
    },
    fire: {
      flexShrink: 1,
      fontFamily: font.bold,
      fontSize: 18,
      color: colors.text,
    },
    status: {
      flexShrink: 1,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
      backgroundColor: colors.tint,
      fontFamily: font.medium,
      fontSize: 14,
      color: colors.emeraldDark,
    },
    section: {
      fontFamily: font.bold,
      fontSize: 17,
      color: colors.text,
      marginTop: 8,
    },
  }),
);
