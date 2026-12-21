import { Kicker, Disclosure, Reveal } from "../craft";
import NetInfo from "@react-native-community/netinfo";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
import { Button, Card, ErrorBox, Muted, RowLine, Title } from "../components";
import { PatioIcon } from "../PatioIcon";
import { useLoad } from "../hooks";
import { removeFromQueue } from "../queue";
import { useTheme, themed, font } from "../theme";
import { fmtDate, text } from "../types";

export function SyncScreen() {
  const { colors } = useTheme();
  const inset = useSafeAreaInsets();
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
      setOnline(s.isConnected && s.isInternetReachable !== false),
    );
    return unsub;
  }, []);

  const unreachable = online && !!conflicts.error;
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
      contentContainerStyle={[
        styles.content,
        { paddingBottom: 28 + inset.bottom },
      ]}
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
          <View style={{ gap: 6, paddingVertical: 6 }}>
            <Text
              style={{
                fontFamily: font.bold,
                color: online && !unreachable ? colors.success : colors.warning,
                letterSpacing: 1,
                fontSize: 12,
              }}
            >
              {unreachable
                ? "SERVIDOR SEM CONFIRMAÇÃO"
                : online === null
                  ? "VERIFICANDO REDE"
                  : online
                    ? "ONLINE"
                    : "OFFLINE"}
            </Text>
            <Title>
              {queueError
                ? "Fila indisponível"
                : syncing
                  ? "Enviando registros…"
                  : queue.length === 0
                    ? "Nenhum envio pendente"
                    : queue.length === 1
                      ? "1 envio pendente"
                      : queue.length + " envios pendentes"}
            </Title>
            {online === false && (
              <Muted>
                Mantenha os dados do aplicativo até reconectar e conferir os
                envios.
              </Muted>
            )}
          </View>
          {queueError && (
            <ErrorBox
              message="Falha ao ler a fila. Preserve os dados do aplicativo."
              onRetry={() => void refreshQueue()}
            />
          )}
          <Kicker>{me?.unit}</Kicker>
          {!!lastSyncNote && (
            <Reveal key={lastSyncNote}>
              <Text
                accessibilityLiveRegion="polite"
                style={{ fontFamily: font.medium, color: colors.text }}
              >
                {lastSyncNote}
              </Text>
            </Reveal>
          )}
          {queue.length > 0 && (
            <Card>
              <Muted>
                {queue.some((r) => r.lastError)
                  ? "Há envios sem confirmação. Confira o motivo antes de repetir."
                  : "Salvo neste aparelho. Aguardando confirmação do servidor."}
              </Muted>
              <Button
                label={syncing ? "Sincronizando…" : "Sincronizar agora"}
                onPress={() => void syncNow().then(() => conflicts.reload())}
                icon="sync"
                busy={syncing}
                disabled={queueError || syncing || queue.length === 0}
              />
            </Card>
          )}
        </View>
      }
      ListEmptyComponent={
        queueError ? undefined : (
          <Reveal
            style={{ paddingVertical: 24, alignItems: "center", gap: 10 }}
          >
            <View
              style={{
                backgroundColor: colors.successBg,
                borderRadius: 32,
                padding: 16,
              }}
            >
              <PatioIcon name="check" color={colors.success} size={30} />
            </View>
            <Text style={styles.section}>Fila vazia</Text>
            <Muted>Nenhum registro local pendente.</Muted>
          </Reveal>
        )
      }
      ListFooterComponent={
        me?.role === "motorista" ? undefined : (
          <View style={{ gap: 12, marginTop: 12 }}>
            <Text style={styles.section}>Conflitos para conferência</Text>
            {conflicts.loading ? (
              <Muted>Consultando servidor…</Muted>
            ) : conflicts.error ? (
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
          <Text
            style={{
              fontFamily: font.medium,
              color: item.lastError ? colors.warning : colors.emeraldDark,
            }}
          >
            {item.lastError ? "Verificar envio" : "Somente no aparelho"}
          </Text>
          <Text style={styles.itemTitle}>{item.label}</Text>
          <RowLine label="Coletado em" value={fmtDate(item.observedAt)} />
          <RowLine label="Tentativas" value={String(item.attempts)} />
          {item.lastError ? (
            <Text style={{ color: colors.warning, fontFamily: font.regular }}>
              {item.lastError}
            </Text>
          ) : null}
          <Disclosure title="Opções da leitura">
            <Button
              label="Descartar leitura"
              disabled={syncing}
              variant="danger"
              onPress={() => void discard(item.mutationId, item.label)}
            />
          </Disclosure>
        </Card>
      )}
    />
  );
}

const sheet = themed((colors) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 20, gap: 12 },
    section: { fontFamily: font.bold, fontSize: 17, color: colors.text },
    itemTitle: { fontFamily: font.bold, fontSize: 16, color: colors.text },
  }),
);
