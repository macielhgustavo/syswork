import NetInfo from "@react-native-community/netinfo";
import React, { useEffect, useState } from "react";
import {
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { api } from "../api";
import { useAuth } from "../auth";
import {
  Button,
  Card,
  Empty,
  ErrorBox,
  Muted,
  RowLine,
  Title,
} from "../components";
import { useLoad } from "../hooks";
import { removeFromQueue } from "../queue";
import { useTheme, themed, font } from "../theme";
import { fmtDate, text } from "../types";

export function SyncScreen() {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const {
    me,
    queue,
    queueError,
    syncing,
    syncNow,
    refreshQueue,
    lastSyncNote,
  } = useAuth();
  const [online, setOnline] = useState<boolean | null>(null);
  const conflicts = useLoad(() =>
    (me?.role === "motorista" ? Promise.resolve([]) : api.conflicts()).then(
      (rows) => rows.filter((r) => !r.resolved_at),
    ),
  );

  useEffect(() => {
    const unsub = NetInfo.addEventListener((s) =>
      setOnline(Boolean(s.isConnected)),
    );
    return unsub;
  }, []);

  async function discard(mutationId: string, label: string) {
    if (!me) return;
    Alert.alert(
      "Descartar registro?",
      `${label} será removida da fila sem sincronizar.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Descartar",
          style: "destructive",
          onPress: () =>
            void removeFromQueue(me.member, mutationId)
              .then(refreshQueue)
              .catch(() =>
                Alert.alert("Descarte não confirmado", "Confira a fila."),
              ),
        },
      ],
    );
  }

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={queue}
      keyExtractor={(i) => i.mutationId}
      refreshControl={
        <RefreshControl
          refreshing={syncing}
          onRefresh={() => {
            void refreshQueue();
            void conflicts.reload();
          }}
        />
      }
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 4 }}>
          <View style={{gap: 6, paddingVertical: 6}}>
            <Text style={{fontFamily: font.bold, color: colors.emeraldDark, letterSpacing: 1, fontSize: 12}}>
              {online === null ? "VERIFICANDO REDE" : online ? "ONLINE" : "OFFLINE"}
            </Text>
            <Title>{queueError ? "Fila indisponível" : syncing ? "Enviando registros…" :
              queue.length === 0 ? "Nenhum envio pendente" : queue.length === 1 ? "1 envio pendente" : queue.length + " envios pendentes"}</Title>
            {online === false && <Muted>Mantenha os dados do aplicativo até reconectar e conferir os envios.</Muted>}
          </View>
          {queueError && (
            <ErrorBox
              message="Falha ao ler a fila. Preserve os dados do aplicativo."
              onRetry={() => void refreshQueue()}
            />
          )}
          <Card>
            {lastSyncNote ? <Muted>{lastSyncNote}</Muted> : null}
            <Button
              label={syncing ? "Sincronizando…" : "Sincronizar agora"}
              onPress={() => void syncNow().then(() => conflicts.reload())}
              disabled={syncing || queue.length === 0}
            />
            <Muted>
              A fila é isolada por unidade, guarda o horário original da coleta
              e usa um identificador único por leitura — reenviar não duplica no
              servidor.
            </Muted>
          </Card>
          <Text style={styles.section}>Fila offline</Text>
        </View>
      }
      ListEmptyComponent={
        queueError ? undefined : (
          <Empty title="Fila vazia" hint="Nenhum registro local pendente." />
        )
      }
      ListFooterComponent={
        me?.role === "motorista" ? undefined : (
          <View style={{ gap: 12, marginTop: 12 }}>
            <Text style={styles.section}>Conflitos para conferência</Text>
            {conflicts.error ? (
              <ErrorBox
                message={conflicts.error}
                onRetry={() => void conflicts.reload()}
              />
            ) : (conflicts.data ?? []).length === 0 ? (
              <Muted>Nenhum conflito aguardando decisão do gestor.</Muted>
            ) : (
              conflicts.data!.map((c) => (
                <Card key={c.id}>
                  <RowLine
                    label="Tipo"
                    value={text(c.reading as Record<string, unknown>, ["kind"])}
                  />
                  <RowLine
                    label="Coletado em"
                    value={fmtDate(
                      (c.reading as Record<string, unknown>)?.observedAt,
                    )}
                  />
                  <RowLine label="Motivo" value={text(c, ["issue"])} />
                  <Muted>
                    A resolução (corrigir ou descartar) é feita pelo gestor no
                    Syswork web.
                  </Muted>
                </Card>
              ))
            )}
          </View>
        )
      }
      renderItem={({ item }) => (
        <Card>
          <Text style={styles.itemTitle}>{item.label}</Text>
          <RowLine label="Coletado em" value={fmtDate(item.observedAt)} />
          <RowLine label="Tentativas" value={String(item.attempts)} />
          {item.lastError ? (
            <Text style={{ color: colors.warning, fontFamily: font.regular }}>
              {item.lastError}
            </Text>
          ) : null}
          <Button
            label="Descartar leitura"
            disabled={syncing}
            variant="ghost"
            onPress={() => void discard(item.mutationId, item.label)}
          />
        </Card>
      )}
    />
  );
}

const sheet = themed(colors => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 12 },
  section: { fontFamily: font.bold, fontSize: 17, color: colors.text },
  itemTitle: { fontFamily: font.bold, fontSize: 16, color: colors.text },
}));
