import React, { useRef, useState } from "react";
import {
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
import { colors, font } from "../theme";

function Capture({ s, t, done }: { s: Shift; t: Template; done: () => void }) {
  const { me, refreshQueue, syncNow } = useAuth();
  const [answers, setAnswers] = useState<Record<number, string | boolean>>({});
  const [issue, setIssue] = useState(""),
    [severity, setLevel] = useState<Check["severity"]>("media");
  const [photo, setPhoto] = useState<string>(),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const update = (i: number, v: string | boolean) =>
    setAnswers((old) => ({ ...old, [i]: v }));
  async function capture() {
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
      await enqueue(me.member, {
        kind: "check",
        target: s.vehicle,
        shift: s.id,
        template: t.id,
        label: s.plate + " · " + t.name + " v" + t.version,
        answers: values as Check["answers"],
        issue,
        severity,
        photo,
      });
      await refreshQueue();
      await syncNow();
      Alert.alert(
        "Inspeção salva no aparelho",
        "Confira a aba Sincronizar para verificar pendências.",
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
      contentContainerStyle={{
        padding: 18,
        gap: 16,
        backgroundColor: colors.bg,
      }}
    >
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
            <View style={{ flexDirection: "row", gap: 12 }}>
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
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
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
        label="Cancelar"
        onPress={() =>
          Alert.alert("Descartar preenchimento?", undefined, [
            { text: "Continuar" },
            { text: "Descartar", onPress: done },
          ])
        }
      />
    </ScrollView>
  );
}

export function FieldScreen() {
  const { me, queue } = useAuth();
  const [selected, select] = useState<{ s: Shift; t: Template }>();
  const { data, error, loading, reload } = useLoad(api.operations, [
    queue.length,
  ]);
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
      <Title>{me?.name}</Title>
      <Muted>
        {me?.unit} · {queue.length} na fila
      </Muted>
      {error && <ErrorBox message={error} onRetry={() => void reload()} />}
      {data && (
        <>
          {data.shifts
            .filter((s) => !s.ended)
            .map((s) => (
              <Card key={s.id}>
                <Title>{s.plate}</Title>
                <Muted>{s.driver_name} · Em viagem</Muted>
              </Card>
            ))}
          {!data.shifts.some((s) => !s.ended) && (
            <Muted>
              Nenhuma escala. Solicite o vínculo ao gestor da filial.
            </Muted>
          )}
          <Title>Inspeções pendentes</Title>
          {!tasks.length && (
            <Muted>Nenhum modelo pendente nesta consulta.</Muted>
          )}
          {tasks.map(({ s, t }) => (
            <Card key={s.id + t.id}>
              <Muted>
                {s.plate} · {t.phase === "pre" ? "Pré-viagem" : "Pós-viagem"} ·
                v{t.version}
              </Muted>
              <Button label={t.name} onPress={() => select({ s, t })} />
            </Card>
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
