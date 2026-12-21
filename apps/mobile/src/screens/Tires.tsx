import { Tread } from "../Tread";
import type { Round } from "../round";
import React, { useEffect, useRef, useState } from "react";
import { useWindowDimensions, FlatList, Keyboard, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {Scanner} from "../Scanner";
import { api, canCollect } from "../api";
import { useAuth } from "../auth";
import { Button, Card, Chip, Empty, ErrorBox, Field, Loading, Muted, RowLine } from "../components";
import { useLoad } from "../hooks";
import {useDraft} from "../draft";
import { enqueue } from "../queue";
import { useTheme, themed, font } from "../theme";
import { fmtCpk, fmtDate, fmtKm, num, text, type Row } from "../types";

type Nav = {
  replace: (screen:string,params:object)=>void;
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
function displayMeasurement(value: number | null, divisor: number, unit: string) {
  if (value === null) return "—";
  return (value / divisor).toLocaleString("pt-BR", {
    minimumFractionDigits: divisor === 10 ? 1 : 0,
    maximumFractionDigits: 1,
  }) + " " + unit;
}

function tireCpk(t: Row): number | null {
  return num(t, ["cpk_milli", "cpkMilli", "cpk"]);
}

export function TiresScreen({ navigation }: { navigation: Nav }) {
  const { colors } = useTheme();
  const styles = sheet(colors);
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
    <FlatList keyboardShouldPersistTaps="handled"
      style={styles.root}
      contentContainerStyle={styles.content}
      data={data ?? []}
      keyExtractor={(t) => t.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 4 }}>
          <Scanner open={(id,fireNumber)=>navigation.navigate("TireDetail",{id,fireNumber})}/>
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
          style={({pressed})=>({opacity: pressed ? 0.7 : 1})}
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
  const { colors } = useTheme();
  const styles = sheet(colors);
  const { me, queue, queueError } = useAuth();
  const { id } = route.params;
  const { data: result, error, loading, reload } = useLoad(() => api.tire(id), [id]);
  useEffect(() => navigation.addListener?.("focus", () => void reload()), [navigation, reload]);

  const data = result?.tire.id === id ? result : null;
  if (loading && !data) return <Loading label="Carregando pneu…" />;
  const tire = data?.tire;
  const version = num(tire, ["version"]);
  const status = text(tire, ["status"], "");
  const location = [text(tire, ["plate"], ""), text(tire, ["position", "position_code"], "")].filter(Boolean).join(" · ");
  const inspected = fmtDate(tire?.inspected_at);
  const pending = queue.filter((item) => item.kind === "afericao" && item.target === id);
  const canMeasure = !!me && canCollect(me.member) && !!tire && status !== "descartado" &&
    version !== null && Number.isInteger(version) && version > 0;
  const level = tire?.level === "critico" ? { label: "Sulco crítico", color: colors.danger } :
    tire?.level === "atencao" ? { label: "Em atenção", color: colors.warning } :
      tire?.level === "ok" ? { label: "Sulco OK", color: colors.emeraldDark } : null;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}
    >
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>FICHA DO PNEU</Text>
        <Text accessibilityRole="header" style={styles.heroTitle}>{route.params.fireNumber}</Text>
        <Text style={styles.heroDetail}>{tire ? tireSubtitle(tire) : "Detalhes da posição e das aferições"}</Text>
        {tire && <Text style={styles.heroDetail}>{statusLabel[status] ?? (status || "Situação indisponível")}{location ? " · " + location : ""}</Text>}
      </View>
      {error ? <ErrorBox message={error} onRetry={() => void reload()} /> : null}
      {tire ? (
        <>
          <Card>
            <View style={styles.cardHead}>
              <Text accessibilityRole="header" style={styles.cardHeading}>Última aferição da vida atual</Text>
              {level && <Text style={[styles.condition, { color: level.color }]}>{level.label}</Text>}
            </View>
            <View style={styles.metrics}>
              <View style={styles.metric}>
                <Muted>Menor sulco</Muted>
                <Text style={styles.metricNumber}>{displayMeasurement(num(tire, ["min_groove"]), 10, "mm")}</Text>
              </View>
              <View style={styles.metric}>
                <Muted>Pressão</Muted>
                <Text style={styles.metricNumber}>{displayMeasurement(num(tire, ["pressure_psi"]), 1, "psi")}</Text>
              </View>
            </View>
            <Muted>{inspected === "—" ? "Sem data de aferição disponível." : inspected}</Muted>
            {queueError ? <Muted>Não foi possível verificar a fila deste aparelho.</Muted> : pending.length > 0 &&
              <Text style={styles.pending}>Fila deste pneu: {pending.length}{pending.some((item) => item.lastError) ? " · confira os avisos em Envios" : " · veja o andamento em Envios"}</Text>}
            {canMeasure && <Button
              label="Nova aferição"
              onPress={() => navigation.navigate("Inspection", {
                id,
                fireNumber: route.params.fireNumber,
                baseVersion: version,
              })}
            />}
          </Card>
          <Card>
            <RowLine label="DOT" value={text(tire, ["dot"])} />
            <RowLine label="Vida atual" value={text(tire, ["life", "current_life"])} />
            {tire.cpk !== undefined && <RowLine label="CPK" value={fmtCpk(tireCpk(tire))} />}
            <RowLine label="KM acumulado" value={fmtKm(num(tire, ["total_km", "km", "km_total"]))} />
          </Card>
        </>
      ) : null}
      {data && (<>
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
              <RowLine label="Pressão" value={displayMeasurement(num(ins, ["pressure_psi", "pressurePsi"]), 1, "psi")} />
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
                value={[text(mov, ["plate"], ""), text(mov, ["to_position", "position", "from_position"], "")]
                  .filter((s) => s && s !== "—")
                  .join(" · ") || "—"}
              />
            </Card>
          ))
        )}
      </>)}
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

const measurementFields = ["ext", "center", "int", "pressure", "odometer"] as const;
type MeasurementField = (typeof measurementFields)[number];
type MeasurementValues = Record<MeasurementField, string>;
const measurementLabels: Record<MeasurementField, string> = {
  ext: "Externo",
  center: "Central",
  int: "Interno",
  pressure: "Pressão (psi)",
  odometer: "Hodômetro (km, opcional)",
};

function measureErrors(values: MeasurementValues): Partial<Record<MeasurementField, string>> {
  const errors: Partial<Record<MeasurementField, string>> = {};
  for (const key of ["ext", "center", "int"] as const) {
    if (parseGroove(values[key]) === null) errors[key] = "Use 0 a 30 mm, com até uma decimal.";
  }
  if (!/^\d+$/.test(values.pressure.trim()) || Number(values.pressure) > 200)
    errors.pressure = "Informe um número inteiro de 0 a 200.";
  if (values.odometer.trim() && (!/^\d+$/.test(values.odometer.trim()) || Number(values.odometer) > 10_000_000))
    errors.odometer = "Informe o KM inteiro ou deixe em branco.";
  return errors;
}

type InspectionProps = {
  navigation: Nav;
  route: { params: { id: string; fireNumber: string; baseVersion?: number; round?: Round } };
};
export function InspectionScreen(props: InspectionProps) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const {id,baseVersion,round}=props.route.params;
  // A aba pode continuar montada ao iniciar a sequência de outro veículo.
  return <InspectionForm key={[id,baseVersion,round?.index,round?.plate].join("/")} {...props} />;
}

function InspectionForm({
  navigation,
  route,
}: InspectionProps) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const { me, queue, queueError, refreshQueue, syncNow } = useAuth();
  const [focused, focus] = useState<MeasurementField | null>(null);
  const { width, fontScale } = useWindowDimensions();
  const sideBySide = (width - 84) / fontScale >= 270;
  const [values, setValues] = useState<MeasurementValues>({ ext: "", center: "", int: "", pressure: "", odometer: "" });
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const inputs = useRef<Partial<Record<MeasurementField, { focus: () => void } | null>>>({});
  const submitting = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const errors = measureErrors(values);
  const { baseVersion, id, fireNumber, round } = route.params;
  const next = round?.steps[round.index + 1];
  const blocked = !!round && (queueError || queue.some(row => row.kind==="afericao" && row.target===id));
  const validVersion = typeof baseVersion === "number" && Number.isInteger(baseVersion) && baseVersion > 0;
  const permission = !!me && canCollect(me.member);
  const draft=useDraft("afericao/"+id+"/"+baseVersion,values,setValues);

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
    if (grooveExt === null || grooveCenter === null || grooveInt === null) return;
    submitting.current = true;
    setBusy(true);
    Keyboard.dismiss();
    try {
      await draft.submit(key=>enqueue(me.member, {
        kind: "afericao",
        target: id,
        label: `Aferição pneu ${fireNumber}`,
        baseVersion,
        grooveExt,
        grooveCenter,
        grooveInt,
        pressurePsi: Number(values.pressure),
        odometerKm: values.odometer.trim() ? Number(values.odometer) : undefined,
      },key));
    } catch {
      submitting.current = false;
      if (active.current) {
        setBusy(false);
        setFailure("Não foi possível confirmar a gravação no aparelho. Confira a fila em Envios antes de tentar novamente.");
      }
      return;
    }
    if (active.current) {
      setBusy(false);
      setSaved(true);
    }
    // A confirmação de gravação local não espera pela rede nem depende dela.
    void refreshQueue().then(() => syncNow()).catch(() => {});
  }

  function input(key: MeasurementField, placeholder: string, next?: MeasurementField) {
    const error = attempted ? errors[key] : undefined;
    const isGroove = key === "ext" || key === "center" || key === "int";
    return (
      <View style={[styles.inputGroup, sideBySide && isGroove && {flex: 1}]}>
        <Text style={styles.inputLabel}>{measurementLabels[key]}</Text>
        <TextInput
          ref={(node) => { inputs.current[key] = node; }}
          accessibilityLabel={measurementLabels[key] + (isGroove ? " em milímetros" : "")}
          accessibilityHint={error}
          value={values[key]}
          onChangeText={(value) => setValues((previous) => ({ ...previous, [key]: value }))}
          editable={!busy}
          keyboardType={isGroove ? "decimal-pad" : "number-pad"}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          returnKeyType={next ? "next" : "done"}
          submitBehavior={next ? "submit" : "blurAndSubmit"}
          onSubmitEditing={() => next ? inputs.current[next]?.focus() : Keyboard.dismiss()}
          onFocus={() => focus(key)}
          onBlur={() => focus(current => current === key ? null : current)}
          selectionColor={colors.emeraldDark}
          style={[styles.input, focused === key && {borderColor: colors.emeraldDark, backgroundColor: colors.tint}, error && styles.invalidInput]}
        />
        {error && <Text accessibilityLiveRegion="polite" style={styles.errorText}>{error}</Text>}
      </View>
    );
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>{round ? `${round.plate}  ·  ${round.steps[round.index].code}  ·  ${round.index+1} de ${round.steps.length}` : "COLETA NO PÁTIO"}</Text>
        <Text accessibilityRole="header" style={styles.heroTitle}>Pneu {fireNumber}</Text>
        {round && <View style={{height: 5, backgroundColor: colors.border, borderRadius: 3}}>
          <View style={{height: 5, borderRadius: 3, backgroundColor: colors.emerald,
            width: `${100 * (round.index + (saved ? 1 : 0)) / round.steps.length}%`}} />
        </View>}
        <Text style={styles.heroDetail}>Salva no aparelho, mesmo sem internet.</Text>
      </View>
      {draft.warning}
      {draft.gate??(saved ? (
        <Card>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.cardHeading}>Aferição salva no aparelho</Text>
          <Muted>Abra Envios para acompanhar o envio ou ver se a coleta precisa de revisão.</Muted>
          {round ? <>
            <Muted>{fireNumber} · {values.ext} / {values.center} / {values.int} mm · {values.pressure} psi</Muted>
            {next && <Button label={`Próxima · ${next.code} · ${next.fireNumber}`} onPress={() =>
              navigation.replace("Inspection", { ...next, round: {...round, index: round.index+1} })} />}
            <Button label="Conferir envios" onPress={()=>{ navigation.goBack(); navigation.navigate("Sincronizar"); }} />
          </> : <Button label="Voltar à ficha" onPress={() => navigation.goBack()} />}
        </Card>
      ) : (
        <>
          {blocked && <ErrorBox message="Confira Envios antes de continuar. Há uma pendência ou a fila está indisponível." />}
          {!validVersion && <ErrorBox message="A ficha está sem a versão do pneu. Volte à ficha e atualize os dados antes de coletar." />}
          {!permission && <ErrorBox message="A sessão não permite nova coleta. Confira seu acesso antes de registrar." />}
          <Card>
            <Text accessibilityRole="header" style={styles.cardHeading}>Sulcos · mm</Text>
            <Muted>Meça os três pontos. Pode usar vírgula ou ponto.</Muted>
            <Tread zone={focused ? measurementFields.indexOf(focused) : -1} />
            <View style={{flexDirection: sideBySide ? "row" : "column", gap: 8}}>
            {input("ext", "12,5", "center")}
            {input("center", "13,0", "int")}
            {input("int", "12,8", "pressure")}
            </View>
          </Card>
          <Card>
            <Text accessibilityRole="header" style={styles.cardHeading}>Pressão e quilometragem</Text>
            {input("pressure", "110", "odometer")}
            {input("odometer", "452310")}
          </Card>
          {round && <Card>
            <Text style={styles.cardHeading}>Confira {fireNumber} · {round.steps[round.index].code}</Text>
            <Muted>{[values.ext,values.center,values.int].map(x=>x||"—").join(" / ")} mm · {values.pressure || "—"} psi{values.odometer ? " · "+values.odometer+" km" : ""}</Muted>
          </Card>}
          {failure ? <ErrorBox message={failure} /> : null}
          <Button
            label={busy ? "Salvando no aparelho…" : "Salvar aferição"}
            onPress={() => void submit()}
            disabled={!!blocked || busy || !validVersion || !permission}
          />
        </>
      ))}
    </ScrollView>
  );
}

const sheet = themed(colors => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 28, gap: 12 },
  hero: { gap: 6, paddingVertical: 6 },
  eyebrow: { color: colors.emeraldDark, fontFamily: font.bold, fontSize: 12, letterSpacing: 1.2 },
  heroTitle: { color: colors.text, fontFamily: font.bold, fontSize: 29 },
  heroDetail: { color: colors.muted, fontFamily: font.medium, fontSize: 14 },
  cardHeading: { color: colors.text, fontFamily: font.bold, fontSize: 16, flexShrink: 1 },
  condition: { fontFamily: font.bold, fontSize: 13, flexShrink: 1, textAlign: "right" },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metric: { flexGrow: 1, minWidth: 96, padding: 12, borderRadius: 10, backgroundColor: colors.bg, gap: 4 },
  metricNumber: { color: colors.text, fontFamily: font.bold, fontSize: 20, fontVariant: ["tabular-nums"] },
  pending: { fontFamily: font.medium, fontSize: 13, color: colors.warning },
  inputGroup: { gap: 4 },
  inputLabel: { fontFamily: font.bold, fontSize: 14, color: colors.text },
  input: { minHeight: 49, paddingHorizontal: 12, paddingVertical: 8, fontFamily: font.medium, fontSize: 18, backgroundColor: colors.card, color: colors.text, borderColor: colors.outline, borderWidth: 1, borderRadius: 10 },
  invalidInput: { borderColor: colors.danger, borderWidth: 2 },
  errorText: { color: colors.danger, fontFamily: font.medium, fontSize: 12 },
  cardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  fire: { flexShrink: 1, fontFamily: font.bold, fontSize: 18, color: colors.text },
  status: { flexShrink: 1, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: colors.tint, fontFamily: font.medium, fontSize: 14, color: colors.emeraldDark },
  section: { fontFamily: font.bold, fontSize: 17, color: colors.text, marginTop: 8 },
}));
