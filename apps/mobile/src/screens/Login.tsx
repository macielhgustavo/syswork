import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import { ApiError } from "../api";
import { useAuth } from "../auth";
import { Button, ErrorBox, Field, Muted } from "../components";
import { colors, font } from "../theme";

export function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!email.trim() || !password) {
      setError("Informe e-mail e senha.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 401
          ? "E-mail ou senha incorretos."
          : e instanceof ApiError
            ? e.message
            : "Não foi possível entrar. Tente de novo.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.root}
    >
      <View style={styles.hero}>
        <Text style={styles.logo}>syswork.</Text>
        <Text style={styles.tagline}>Cada pneu conta. Cada quilômetro importa.</Text>
      </View>
      <View style={styles.form}>
        <Field
          label="E-mail"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="username"
          placeholder="voce@transportadora.com.br"
        />
        <Field
          label="Senha"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          textContentType="password"
          placeholder="Sua senha"
          onSubmitEditing={() => void submit()}
        />
        {error ? <ErrorBox message={error} /> : null}
        <Button label={busy ? "Entrando…" : "Entrar"} onPress={() => void submit()} disabled={busy} />
        <Muted>A sessão dura 8 horas. Aferições e KM coletados sem internet ficam na fila do aparelho e sincronizam ao reconectar.</Muted>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, padding: 24, justifyContent: "center", gap: 28 },
  hero: { gap: 8 },
  logo: { fontFamily: font.bold, fontSize: 44, color: colors.petrol },
  tagline: { fontFamily: font.regular, fontSize: 16, color: colors.emeraldDark },
  form: { gap: 16 },
});
