import React, { useState } from "react";
import {
  Image,
  NativeModules,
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
import { colors, dark, font } from "../theme";

const localPreview = /^http:\/\/127\.0\.0\.1(?::\d+)?\//.test(API_URL);

export function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    if (!email.trim() || !password) {
      setError("Informe e-mail e senha.");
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
                style={{ width: 82, height: 82, marginLeft: -22 }}
                accessible={false}
              />
              <Text style={styles.logo}>Syswork</Text>
            </View>
            <Text style={styles.tagline}>
              Operação de pátio e gestão de pneus
            </Text>
            {process.env.EXPO_PUBLIC_REVISION && (
              <Text style={styles.preview}>
                HOMOLOGAÇÃO · {live ? "LIVE" : "RC.3"} · {process.env.EXPO_PUBLIC_REVISION.slice(0, 7)}
              </Text>
            )}
            {localPreview && (
              <Text style={styles.preview}>HOMOLOGAÇÃO LOCAL</Text>
            )}
          </View>
          <View style={styles.form}>
            <Text accessibilityRole="header" style={styles.formTitle}>
              Entrar no Syswork
            </Text>
            {live && <>
              <Muted>Primeiro, entre por e-mail na Vercel. Quando aparecer status ok, volte aqui.</Muted>
              <Button label="Acesso privado da Vercel" variant="ghost" onPress={() => NativeModules.LiveAccess.open()} />
              <Button label="Esquecer acesso da Vercel" variant="ghost" onPress={() => { NativeModules.LiveAccess.forget(); setPassword(""); }} />
            </>}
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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, padding: 16, justifyContent: "center", gap: 16 },
  hero: {
    gap: 8,
    padding: 22,
    borderRadius: 22,
    backgroundColor: colors.petrol,
    borderWidth: 1,
    borderColor: "#284D71",
  },
  logo: { fontFamily: font.bold, fontSize: 42, color: "#FFFFFF" },
  tagline: { fontFamily: font.regular, fontSize: 16, color: "#C1D7E9" },
  preview: {
    fontFamily: font.bold,
    color: "#A6D7FF",
    fontSize: 11,
    letterSpacing: 1.2,
    marginTop: 6,
  },
  form: {
    gap: 16,
    padding: 16,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  formTitle: { fontFamily: font.bold, color: colors.text, fontSize: 19 },
});
