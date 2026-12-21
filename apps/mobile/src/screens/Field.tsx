import { useFocusEffect } from "@react-navigation/native";
import { LinkRow, Kicker } from "../craft";
import React, { useRef, useState } from "react";
import {
  BackHandler,
  Alert,
  ScrollView,
  RefreshControl,
  Text,
  View,
  Image,
} from "react-native";
import * as Picker from "expo-image-picker";
import {
  missing,
  type Check,
  type Template,
  type Shift,
} from "../../../../packages/contracts/operations";
import { api } from "../api";
import { useAuth } from "../auth";
import { useDraft } from "../draft";
import { enqueue } from "../queue";
import { useLoad } from "../hooks";
import {
  Card,
  Title,
  Muted,
  Chip,
  Button,
  Field,
  ErrorBox,
  Loading,
} from "../components";
import { useTheme, font } from "../theme";

async function takePhoto(setPhoto: (value: string) => void) {
  try {
    if (!(await Picker.requestCameraPermissionsAsync()).granted)
      return Alert.alert("Permita o uso da câmera para anexar a evidência.");
    const result = await Picker.launchCameraAsync({
      base64: true,
      quality: 0.35,
      mediaTypes: ["images"],
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (
      !asset.base64 ||
      asset.base64.length > 1400000 ||
      asset.height * asset.width > 16000000
    )
      return Alert.alert(
        "Foto muito grande",
        "Reduza a resolução da câmera e tente novamente.",
      );
    setPhoto(asset.base64);
  } catch {
    Alert.alert("Câmera indisponível. Tente novamente.");
  }
}
function Capture({ s, t, done }: { s: Shift; t: Template; done: () => void }) {
  const { colors } = useTheme();
  const { me, refreshQueue, syncNow } = useAuth();
  const [answers, setAnswers] = useState<Record<number, string | boolean>>({});
  const [issue, setIssue] = useState(""),
    [severity, setLevel] = useState<Check["severity"]>("media");
  const [photo, setPhoto] = useState<string>(),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const update = (i: number, v: string | boolean) =>
    setAnswers((old) => ({ ...old, [i]: v }));
  const capture = () => takePhoto(setPhoto);
  const draft = useDraft(
    "check/" + s.id + "/" + t.id,
    { answers, issue, severity, photo },
    (saved) => {
      setAnswers(saved.answers);
      setIssue(saved.issue);
      setLevel(saved.severity);
      setPhoto(saved.photo);
    },
  );
  if (draft.gate) return draft.gate;
  async function submit() {
    if (!me || lock.current) return;
    const values = t.questions.map((q, i) => {
      const value = answers[i];
      if (typeof value === "boolean") return value;
      if (!value?.trim()) return null;
      if (q.type === "numero") {
        const n = Number(value.replace(",", "."));
        return Number.isFinite(n) ? n : null;
      }
      return value.trim();
    });
    if (values.some((v) => v === null))
      return Alert.alert("Complete todos os itens com respostas válidas.");
    lock.current = true;
    setBusy(true);
    try {
      await draft.submit((key) =>
        enqueue(
          me.member,
          {
            kind: "check",
            target: s.vehicle,
            shift: s.id,
            template: t.id,
            label: s.plate + " · " + t.name + " v" + t.version,
            answers: values as Check["answers"],
            issue,
            severity,
            photo,
          },
          key,
        ),
      );
      await refreshQueue();
      await syncNow();
      Alert.alert(
        "Inspeção salva no aparelho",
        "Confira em Envios para verificar pendências.",
      );
      done();
    } catch {
      Alert.alert(
        "Não foi possível confirmar a gravação",
        "Consulte a fila antes de tentar novamente.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        padding: 18,
        gap: 16,
        backgroundColor: colors.bg,
      }}
    >
      {draft.warning}
      <Title>
        {s.plate} · {t.name}
      </Title>
      <Muted>
        {s.driver_name} · Versão {t.version} · {Object.keys(answers).length} de{" "}
        {t.questions.length}
      </Muted>
      {t.questions.map((q, i) => (
        <Card key={i}>
          <Text style={{ color: colors.text, fontFamily: font.bold }}>
            {i + 1}. {q.label}
          </Text>
          {q.type === "sim" ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              {[true, false].map((value) => (
                <Chip
                  key={String(value)}
                  active={answers[i] === value}
                  label={value ? "Conforme" : "Falha"}
                  onPress={() => update(i, value)}
                />
              ))}
            </View>
          ) : (
            <Field
              label={q.type === "numero" ? "Valor medido" : "Observação"}
              maxLength={500}
              value={String(answers[i] ?? "")}
              onChangeText={(v) => update(i, v)}
              keyboardType={q.type === "numero" ? "decimal-pad" : "default"}
            />
          )}
        </Card>
      ))}
      <Field
        label="Problema mecânico adicional"
        maxLength={500}
        value={issue}
        onChangeText={setIssue}
      />
      {!!issue.trim() && (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 6,
          }}
        >
          {(["baixa", "media", "critica"] as const).map((level, i) => (
            <Chip
              key={level}
              active={severity === level}
              label={["Baixa", "Média", "Crítica"][i]}
              onPress={() => setLevel(level)}
            />
          ))}
        </View>
      )}
      {photo && (
        <>
          <Image
            source={{ uri: "data:image/jpeg;base64," + photo }}
            style={{ height: 160 }}
            accessibilityLabel="Evidência da inspeção"
          />
          <Button
            variant="ghost"
            label="Remover foto"
            onPress={() => setPhoto(undefined)}
          />
        </>
      )}
      <Button
        variant="ghost"
        label={photo ? "Refazer foto" : "Fotografar evidência"}
        onPress={() => void capture()}
      />
      <Button
        label={busy ? "Salvando…" : "Concluir inspeção"}
        disabled={busy}
        onPress={() => void submit()}
      />
      <Button
        variant="ghost"
        disabled={busy}
        label="Voltar e manter rascunho"
        onPress={done}
      />
    </ScrollView>
  );
}

function FuelCapture({ s, done }: { s: Shift; done: () => void }) {
  const { colors } = useTheme();
  const { me, refreshQueue, syncNow } = useAuth();
  const [photo, setPhoto] = useState<string>(),
    [busy, setBusy] = useState(false),
    [full, setFull] = useState(false);
  const [v, set] = useState<Record<string, string>>({});
  const lock = useRef(false);
  const draft = useDraft("fuel/" + s.id, { v, photo, full }, (saved) => {
    set(saved.v);
    setPhoto(saved.photo);
    setFull(saved.full);
  });
  if (draft.gate) return draft.gate;
  const ml = Math.round(Number(v.l?.replace(",", ".")) * 1000),
    cents = Math.round(Number(v.total?.replace(",", ".")) * 100);
  async function save() {
    if (lock.current || !me) return;
    if (
      !/^\d{1,7}$/.test(v.km) ||
      !/^\d+([,.]\d{1,3})?$/.test(v.l) ||
      !/^\d+([,.]\d{1,2})?$/.test(v.total) ||
      !v.supplier?.trim() ||
      !v.receipt?.trim() ||
      ml <= 0 ||
      ml > 5000000 ||
      cents <= 0 ||
      cents > 100000000
    )
      return Alert.alert(
        "Confira os campos e use até três casas para litros e duas para reais.",
      );
    lock.current = true;
    setBusy(true);
    try {
      await draft.submit((key) =>
        enqueue(
          me.member,
          {
            kind: "fuel",
            target: s.vehicle,
            shift: s.id,
            label: s.plate + " · Abastecimento",
            ml,
            cents,
            km: Number(v.km),
            supplier: v.supplier,
            receipt: v.receipt,
            full,
            photo,
          },
          key,
        ),
      );
    } catch {
      lock.current = false;
      setBusy(false);
      return Alert.alert(
        "Gravação não confirmada. Confira a fila e o comprovante.",
      );
    }
    void refreshQueue()
      .then(() => syncNow())
      .catch(() => Alert.alert("Registro salvo. Sincronize quando possível."));
    Alert.alert("Abastecimento na fila", "Confira em Envios.");
    done();
  }
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        padding: 18,
        gap: 15,
        backgroundColor: colors.bg,
      }}
    >
      {draft.warning}
      <Title>{s.plate} · Abastecer</Title>
      <Muted>{s.driver_name}</Muted>
      {Object.entries({
        km: "Hodômetro (km)",
        l: "Litros",
        total: "Total (R$)",
        supplier: "Fornecedor",
        receipt: "Número do comprovante",
      }).map(([k, label], i) => (
        <Field
          key={k}
          label={label}
          value={v[k] ?? ""}
          maxLength={120}
          onChangeText={(x) => set({ ...v, [k]: x })}
          keyboardType={i < 3 ? "decimal-pad" : "default"}
        />
      ))}
      {ml > 0 && cents > 0 && (
        <Muted>R$ {((10 * cents) / ml).toFixed(3)} / L</Muted>
      )}
      <Button
        variant="ghost"
        label={
          full
            ? "Tanque cheio · mudar para parcial"
            : "Parcial · marcar tanque cheio"
        }
        onPress={() => setFull(!full)}
      />
      {photo && (
        <Image
          source={{ uri: "data:image/jpeg;base64," + photo }}
          style={{ height: 160 }}
          accessibilityLabel="Comprovante"
        />
      )}
      <Button
        variant="ghost"
        label={photo ? "Remover foto" : "Fotografar comprovante"}
        onPress={() => (photo ? setPhoto(undefined) : void takePhoto(setPhoto))}
      />
      <Button
        disabled={busy}
        onPress={() => void save()}
        label="Registrar abastecimento"
      />
      <Button
        disabled={busy}
        variant="ghost"
        label="Voltar e manter rascunho"
        onPress={done}
      />
    </ScrollView>
  );
}
export function FieldScreen({
  navigation,
}: {
  navigation: { navigate: (screen: string) => void };
}) {
  const { colors } = useTheme();
  const [trip, setTrip] = useState<Shift>();

  const { me, queue, queueError } = useAuth();
  const [selected, select] = useState<{ s: Shift; t: Template }>();
  const { data, error, loading, reload } = useLoad(api.operations, [
    queue.length,
  ]);
  useFocusEffect(
    React.useCallback(() => {
      if (!trip && !selected) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        setTrip(undefined);
        select(undefined);
        return true;
      });
      return () => sub.remove();
    }, [trip, selected]),
  );
  if (trip) return <FuelCapture s={trip} done={() => setTrip(undefined)} />;
  if (selected)
    return (
      <Capture
        {...selected}
        done={() => {
          select(undefined);
          void reload();
        }}
      />
    );
  if (loading && !data) return <Loading label="Buscando escala…" />;
  const tasks = data
    ? missing(data).filter(
        ({ s, t }) =>
          !queue.some(
            (q) =>
              q.kind === "check" &&
              q.shift === s.id &&
              data.templates.some(
                (version) =>
                  version.series === t.series && version.id === q.template,
              ),
          ),
      )
    : [];
  return (
    <ScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 18, gap: 14 }}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void reload()} />
      }
    >
      <View style={{ gap: 6 }}>
        <Text
          style={{
            fontFamily: font.bold,
            color: colors.emeraldDark,
            fontSize: 13,
          }}
        >
          {me?.unit} · {me?.name}
        </Text>
        <Title>
          {data && !error
            ? tasks.length === 1
              ? "1 inspeção pendente"
              : tasks.length + " inspeções pendentes"
            : "Operação em campo"}
        </Title>
        <LinkRow
          title={
            queueError
              ? "Fila indisponível"
              : queue.length + " na fila de envio"
          }
          icon="sync"
          onPress={() => navigation.navigate("Sincronizar")}
        />
      </View>
      {error && <ErrorBox message={error} onRetry={() => void reload()} />}
      {data && (
        <>
          {data.shifts
            .filter((s) => !s.ended)
            .map((s) => (
              <Card key={s.id}>
                <Title>{s.plate}</Title>
                <Muted>{s.driver_name} · Em viagem</Muted>
                <Button label="Abastecer" onPress={() => setTrip(s)} />
              </Card>
            ))}
          {!data.shifts.some((s) => !s.ended) && (
            <Muted>
              Nenhuma escala. Solicite o vínculo ao gestor da filial.
            </Muted>
          )}
          <Kicker>Inspeções pendentes</Kicker>
          {!tasks.length && (
            <Muted>Nenhum modelo pendente nesta consulta.</Muted>
          )}
          {tasks.map(({ s, t }) => (
            <View key={s.id + t.id}>
              <Muted>
                {s.plate} · {t.phase === "pre" ? "Pré-viagem" : "Pós-viagem"} ·
                v{t.version}
              </Muted>
              <LinkRow
                title={t.name}
                icon="inspection"
                onPress={() => select({ s, t })}
              />
            </View>
          ))}
          <Title>Ocorrências</Title>
          {data.offline ? (
            <Muted>
              Cópia offline da escala. Reconecte para atualizar as ocorrências.
            </Muted>
          ) : !data.orders.length ? (
            <Muted>Nenhuma ocorrência disponível.</Muted>
          ) : (
            data.orders.map((o) => (
              <Card key={o.id}>
                <Title>{o.plate}</Title>
                <Muted>
                  {o.severity} · {o.status}
                </Muted>
                <Text style={{ color: colors.text }}>{o.title}</Text>
              </Card>
            ))
          )}
        </>
      )}
    </ScrollView>
  );
}
