import { PatioIcon } from "../PatioIcon";
import { Tread } from "../Tread";
import React, { useState } from "react";
import {
  Image, Pressable,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { API_URL, ApiError, liveAccess as live } from "../api";
import { useAuth } from "../auth";
import { Button, ErrorBox, Field, Muted } from "../components";

import { StatusBar } from "expo-status-bar";
import { useTheme, themed, font } from "../theme";

const localPreview = /^http:\/\/127\.0\.0\.1(?::\d+)?\//.test(API_URL);

export function LoginScreen() {
  const { colors, dark, select, saving, failed } = useTheme();
  const styles = sheet(colors);
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    if (!email.trim() || !password) {
      setError("Preencha o acesso e a senha.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(live && email.trim().toLowerCase() === "admin" ? "admin@rotaazul.example" : email, password);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 401
          ? "E-mail ou senha incorretos."
          : e instanceof ApiError && e.status === 0
            ? localPreview
              ? "API local inacessível. Verifique o servidor e a conexão USB com adb reverse tcp:3000 tcp:3000."
              : "O app não conseguiu acessar o servidor. Tente de novo em instantes."
            : e instanceof ApiError
              ? e.message
              : "Não foi possível entrar. Tente de novo.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style={dark ? "light" : "dark"} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.root}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          <View style={styles.hero}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Image
                source={require("../../assets/splash.png")}
                style={{ width: 52, height: 52, marginRight: 12, borderRadius: 14 }}
                accessible={false}
              />
              <Text style={styles.logo}>Syswork</Text>
              <Pressable accessibilityRole="button" disabled={saving}
                accessibilityLabel={dark ? "Ativar tema claro" : "Ativar tema escuro"}
                style={({pressed})=>({width: 48, height: 48, justifyContent: "center", alignItems: "center",
                  borderRadius: 24, backgroundColor: pressed ? colors.border : colors.bg})}
                onPress={()=>select(!dark)}>
                <PatioIcon name={dark ? "sun" : "moon"} color={colors.emeraldDark} />
              </Pressable>
            </View>
            {failed && <Muted>Não foi possível salvar o tema neste aparelho.</Muted>}
            <Text style={styles.tagline}>
              Frotas e pneus
            </Text>
            {process.env.EXPO_PUBLIC_REVISION && (
              <Text style={styles.preview}>
                 {live ? "LIVE" : "RC.3"} · {process.env.EXPO_PUBLIC_REVISION.slice(0, 7)}
              </Text>
            )}
            {localPreview && (
              <Text style={styles.preview}>HOMOLOGAÇÃO LOCAL</Text>
            )}
          </View>
          <Tread />
          <View style={styles.form}>
            <Text accessibilityRole="header" style={styles.formTitle}>
              Entrar no Syswork
            </Text>
            <Muted>{live ? "Ambiente de testes com dados sintéticos." : "Use os dados da sua organização."}</Muted>
            <Field
              label={live ? "Usuário ou e-mail" : "E-mail"}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              keyboardType="email-address"
              textContentType="username"
              placeholder={live ? "admin" : "voce@transportadora.com.br"}
            />
            <Field
              label="Senha"
              value={password}
              onChangeText={setPassword}
              autoComplete="current-password"
              secureTextEntry
              textContentType="password"
              placeholder="Sua senha"
              onSubmitEditing={() => void submit()}
            />
            {error ? <ErrorBox message={error} /> : null}
            <Button
              label={busy ? "Entrando…" : "Entrar"}
              onPress={() => void submit()}
              disabled={busy}
            />
            <Muted>
              O primeiro acesso exige conexão. Depois, abra as fichas online
              antes da coleta offline.
            </Muted>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const sheet = themed(colors => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.card },
  content: { flexGrow: 1, justifyContent: "center", width: "100%", maxWidth: 480,
    alignSelf: "center", paddingHorizontal: 25, paddingVertical: 32, gap: 26 },
  hero: { gap: 6 },
  logo: { flex: 1, fontFamily: font.bold, fontSize: 31, color: colors.text, letterSpacing: -1.4 },
  tagline: { fontFamily: font.medium, fontSize: 16, color: colors.muted },
  preview: { fontFamily: font.bold, fontSize: 11, color: colors.emeraldDark, letterSpacing: 1.3 },
  form: { gap: 14 },
  formTitle: { fontFamily: font.bold, color: colors.text, fontSize: 26, letterSpacing: -0.85 },
}));
