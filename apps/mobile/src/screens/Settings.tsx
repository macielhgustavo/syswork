import React, { useState } from "react";
import {
  Pressable,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { can } from "../../../../packages/domain";
import { Disclosure, LinkRow, Kicker } from "../craft";
import { useLoad } from "../hooks";
import { api, API_URL, ApiError, liveAccess } from "../api";
import { useAuth } from "../auth";
import { ErrorBox, Button, Card, Chip, Muted, RowLine } from "../components";
import { useTheme, themed, font } from "../theme";

const roleLabel: Record<string, string> = {
  admin: "Administrador",
  gestor: "Gestor",
  gestor_frota: "Gestor de frota",
  borracheiro: "Borracheiro",
  motorista: "Motorista",
  financeiro: "Financeiro",
  atendimento: "Atendimento",
  tecnico: "Técnico",
};

function Devices() {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const { data, error, reload, loading } = useLoad(api.devices);
  const [busy, set] = useState(false);
  function confirm(id: string) {
    Alert.alert(
      "Encerrar outra sessão?",
      "O dispositivo perderá o acesso ao servidor. Uma autorização offline anterior pode durar até 4 horas.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Encerrar",
          style: "destructive",
          onPress: async () => {
            set(true);
            try {
              await api.revoke(id);
              await reload();
            } catch {
              Alert.alert("Não foi possível revogar. Atualize as sessões.");
            } finally {
              set(false);
            }
          },
        },
      ],
    );
  }
  return (
    <Card>
      <Text style={styles.section}>Sessões da conta</Text>
      {error && <ErrorBox message={error} onRetry={() => void reload()} />}
      {data?.map((d) => (
        <View key={d.id} style={{ gap: 6 }}>
          <Muted>
            {d.current ? "Neste dispositivo" : d.device} ·{" "}
            {new Date(d.issued).toLocaleString("pt-BR")}
          </Muted>
          {!d.current && (
            <Button
              label="Encerrar sessão"
              variant="ghost"
              disabled={busy || loading}
              onPress={() => confirm(d.id)}
            />
          )}
        </View>
      ))}
      <Button
        variant="ghost"
        label={loading ? "Consultando…" : "Atualizar sessões"}
        disabled={busy || loading}
        onPress={() => void reload()}
      />
    </Card>
  );
}
export function SettingsScreen({
  navigation,
}: {
  navigation: { navigate: (screen: string) => void };
}) {
  const { colors } = useTheme();
  const styles = sheet(colors);
  const { dark, select, saving, failed } = useTheme();
  const { me, queue, queueError, signOut, switchUnit } = useAuth();
  const [busy, setBusy] = useState(false);

  async function changeUnit(member: string) {
    if (!me || member === me.member) return;
    if (queue.length > 0) {
      Alert.alert(
        "Fila pendente nesta unidade",
        "As leituras na fila ficam guardadas para esta unidade e sincronizam quando você voltar para ela.",
      );
    }
    setBusy(true);
    try {
      await switchUnit(member);
    } catch (e) {
      Alert.alert(
        "Não foi possível trocar",
        e instanceof ApiError ? e.message : "Tente de novo.",
      );
    } finally {
      setBusy(false);
    }
  }

  function confirmSignOut() {
    Alert.alert(
      "Sair da conta?",
      queueError
        ? "Fila indisponível. Preserve os dados do app e retorne à mesma conta para conferir."
        : queue.length > 0
          ? `Há ${queue.length} leitura(s) na fila. Elas ficam no aparelho, isoladas por unidade, e sincronizam no próximo login.`
          : "Você precisará entrar novamente para usar o app.",
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Sair", style: "destructive", onPress: () => void signOut() },
      ],
    );
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={{ gap: 4, padding: 6 }}>
        <Kicker>{me?.org}</Kicker>
        <Text
          style={{
            fontFamily: font.bold,
            color: colors.text,
            fontSize: 25,
            letterSpacing: -0.7,
          }}
        >
          {me?.name}
        </Text>
        <Muted>
          {roleLabel[me?.role ?? ""] ?? me?.role} · {me?.unit}
        </Muted>
      </View>
      <Card>
        <Text style={styles.section}>Aparência</Text>
        <View style={{ flexDirection: "row", gap: 12 }}>
          {[false, true].map((night) => {
            const active = dark === night;
            const swatch = night ? "#141F2D" : "#FFFFFF";
            return (
              <Pressable
                key={String(night)}
                accessibilityRole="radio"
                accessibilityLabel={night ? "Escuro" : "Claro"}
                accessibilityState={{ checked: active, disabled: saving }}
                disabled={saving}
                onPress={() => select(night)}
                style={{
                  flex: 1,
                  gap: 8,
                  padding: 10,
                  borderRadius: 14,
                  borderWidth: 2,
                  borderColor: active ? colors.emeraldDark : colors.border,
                  backgroundColor: active ? colors.tint : colors.bg,
                }}
              >
                <View
                  accessible={false}
                  style={{
                    backgroundColor: swatch,
                    borderRadius: 8,
                    padding: 10,
                    gap: 6,
                  }}
                >
                  <View
                    style={{
                      width: "52%",
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: night ? "#EAF4FD" : "#102238",
                    }}
                  />
                  <View
                    style={{
                      height: 4,
                      borderRadius: 2,
                      backgroundColor: "#889CAF",
                    }}
                  />
                  <View
                    style={{
                      width: "70%",
                      height: 10,
                      borderRadius: 3,
                      backgroundColor: "#1265D8",
                    }}
                  />
                </View>
                <Text
                  style={{
                    fontFamily: font.bold,
                    color: active ? colors.emeraldDark : colors.text,
                  }}
                >
                  {night ? "Escuro" : "Claro"}
                  {active ? "  ✓" : ""}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {failed && (
          <Muted>
            Não foi possível acessar a preferência. Toque no tema para tentar
            salvar de novo.
          </Muted>
        )}
      </Card>
      {me && (can(me.role, "inspect") || me.role === "motorista") && (
        <LinkRow
          icon="sync"
          title="Sincronização"
          detail={
            queueError
              ? "Fila indisponível"
              : queue.length
                ? queue.length + " na fila"
                : "Nenhum envio pendente"
          }
          onPress={() => navigation.navigate("Sincronizar")}
        />
      )}
      <Disclosure title="Conta e filial">
        <Card>
          <RowLine label="Nome" value={me?.name ?? "—"} />
          <RowLine
            label="Perfil"
            value={roleLabel[me?.role ?? ""] ?? me?.role ?? "—"}
          />
          <RowLine label="Empresa" value={me?.org ?? "—"} />
          <RowLine label="Unidade atual" value={me?.unit ?? "—"} />
          <RowLine
            label="Sessão expira"
            value={me ? new Date(me.expires_at).toLocaleString("pt-BR") : "—"}
          />
        </Card>
      </Disclosure>
      {(me?.memberships.length ?? 0) > 1 ? (
        <Card>
          <Text style={styles.section}>Trocar de unidade</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {me!.memberships.map((m) => (
              <Chip
                key={m.id}
                label={`${m.org} · ${m.unit}`}
                active={m.id === me!.member}
                onPress={() => void changeUnit(m.id)}
              />
            ))}
          </View>
          {busy ? <Muted>Trocando…</Muted> : null}
        </Card>
      ) : null}
      <Disclosure title="Sessões">
        <Devices />
      </Disclosure>
      <Disclosure title="Sobre o Syswork">
        <Card>
          <RowLine label="Versão" value={liveAccess ? "0.2.0-live" : "0.1.0"} />
          {!!process.env.EXPO_PUBLIC_REVISION && (
            <RowLine
              label="Revisão"
              value={process.env.EXPO_PUBLIC_REVISION.slice(0, 7)}
            />
          )}
          <RowLine
            label="Servidor"
            value={API_URL.replace(/^https?:\/\//, "")}
          />
          <Muted>
            App operacional de frotas e pneus. Cadastros, custos e relatórios
            completos ficam no Syswork web.
          </Muted>
        </Card>
      </Disclosure>
      <Button label="Sair" variant="danger" onPress={confirmSignOut} />
    </ScrollView>
  );
}

const sheet = themed((colors) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 20, gap: 8 },
    section: { fontFamily: font.bold, fontSize: 16, color: colors.text },
  }),
);
