import React, { useState } from "react";
import {
  Dimensions,
  useWindowDimensions,
  Image,
  ImageBackground,
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { api, API_URL, ApiError, liveAccess as live } from "../api";
import { useAuth } from "../auth";
import { Button, ErrorBox, Field, Muted } from "../components";
import { Reveal, space, type, radius } from "../craft";
import { PatioIcon } from "../PatioIcon";
import { font, useTheme } from "../theme";

export function LoginScreen() {
  const { colors, dark, select, saving, failed } = useTheme();
  const { signIn } = useAuth();
  const inset = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  // A abertura do teclado e o retorno de validação não redimensionam a foto.
  const cover = Math.max(
    180,
    Math.min(
      380,
      width * 0.87,
      Dimensions.get("screen").height - 520 * Math.max(1, fontScale),
    ),
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [recover, recovery] = useState(false);
  const [error, fail] = useState("");
  const [changed, success] = useState(false);
  const [busy, wait] = useState(false);
  const secret = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const lock = React.useRef(false);
  function mode(next: boolean) {
    Keyboard.dismiss();
    recovery(next);
    setPassword("");
    setToken("");
    fail("");
    success(false);
  }
  async function submit() {
    if (lock.current) return;
    if (recover) {
      if (!/^[a-f0-9]{64}$/.test(token.trim()))
        return fail("Confira os 64 caracteres da chave.");
      if (password.length < 12 || password.length > 64)
        return fail("Use de 12 a 64 caracteres na nova senha.");
    } else if (!email.trim() || !password)
      return fail("Preencha o acesso e a senha.");
    Keyboard.dismiss();
    lock.current = true;
    wait(true);
    fail("");
    success(false);
    try {
      if (recover) {
        await api.recover(token.trim(), password);
        mode(false);
        success(true);
      } else
        await signIn(
          live && email.trim().toLowerCase() === "admin"
            ? "admin@rotaazul.example"
            : email,
          password,
        );
    } catch (e) {
      fail(
        e instanceof ApiError
          ? e.status === 401
            ? "Usuário ou senha incorretos. Confira os dados e tente novamente."
            : e.message
          : "Não foi possível confirmar o acesso. Tente novamente.",
      );
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const version = process.env.EXPO_PUBLIC_REVISION;
  return (
    <View style={{ flex: 1, backgroundColor: colors.card }}>
      <StatusBar style="light" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ flexGrow: 1 }}
      >
        <ImageBackground
          source={require("../../assets/cabine.jpg")}
          style={{
            paddingTop: inset.top + space.page,
            paddingHorizontal: space.section,
            minHeight: cover + inset.top,
            justifyContent: "space-between",
            paddingBottom: radius.sheet + 22,
          }}
        >
          <View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: "#06162F66",
            }}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Image
              accessible={false}
              source={require("../../assets/mark.png")}
              resizeMode="contain"
              style={{ width: 34, height: 49 }}
            />
            <Text
              style={{
                flex: 1,
                fontFamily: font.bold,
                fontSize: 30,
                letterSpacing: -1.5,
                color: "#fff",
              }}
            >
              Syswork
            </Text>
            <Pressable
              disabled={saving}
              accessibilityLabel={
                dark ? "Ativar tema claro" : "Ativar tema escuro"
              }
              accessibilityRole="button"
              onPress={() => select(!dark)}
              style={({ pressed }) => ({
                width: 48,
                height: 48,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 24,
                backgroundColor: pressed ? "#07162B" : "#081627AA",
              })}
            >
              <PatioIcon name={dark ? "sun" : "moon"} color="#fff" />
            </Pressable>
          </View>
          <Text
            style={{
              color: "#fff",
              fontSize: type.caption,
              fontFamily: font.bold,
              letterSpacing: 2,
            }}
          >
            FROTAS / PNEUS
          </Text>
        </ImageBackground>
        <View
          style={{
            backgroundColor: colors.card,
            marginTop: -radius.sheet,
            borderTopLeftRadius: radius.sheet,
            borderTopRightRadius: radius.sheet,
          }}
        >
          <Reveal
            key={String(recover)}
            style={{
              width: "100%",
              maxWidth: 500,
              alignSelf: "center",
              paddingHorizontal: space.section,
              paddingTop: 28,
              paddingBottom: inset.bottom + 16,
              gap: 16,
            }}
          >
            <View style={{ gap: 5 }}>
              <Text
                accessibilityRole="header"
                style={{
                  fontFamily: font.bold,
                  fontSize: type.display,
                  letterSpacing: -1.3,
                  color: colors.text,
                }}
              >
                {recover ? "Recuperar acesso" : "Entrar no Syswork"}
              </Text>
              <Muted>
                {recover
                  ? "Use sua chave de recuperação. A nova senha encerrará as sessões abertas."
                  : live
                    ? "Ambiente de testes · Dados sintéticos"
                    : "Use os dados da sua organização."}
              </Muted>
            </View>
            {failed && <Muted>Não foi possível salvar o tema.</Muted>}
            {changed && (
              <Text
                accessibilityLiveRegion="polite"
                style={{ color: colors.success, fontFamily: font.medium }}
              >
                Senha alterada. Entre com a nova senha.
              </Text>
            )}
            <Field
              label={
                recover
                  ? "Chave de recuperação"
                  : live
                    ? "Usuário ou e-mail"
                    : "E-mail"
              }
              value={recover ? token : email}
              editable={!busy}
              onChangeText={recover ? setToken : setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={recover}
              autoComplete={recover ? "off" : "username"}
              keyboardType={recover ? "default" : "email-address"}
              placeholder={recover ? "Cole sua chave" : "Seu acesso"}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => secret.current?.focus()}
            />
            <Field
              inputRef={secret}
              label={recover ? "Nova senha" : "Senha"}
              editable={!busy}
              value={password}
              onChangeText={setPassword}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              autoComplete={recover ? "new-password" : "current-password"}
              placeholder={recover ? "12 a 64 caracteres" : "Sua senha"}
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
            />
            {!!error && <ErrorBox message={error} />}
            <Button
              busy={busy}
              disabled={busy}
              label={busy ? "Aguarde…" : recover ? "Alterar senha" : "Entrar"}
              onPress={() => void submit()}
            />
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              style={{
                minHeight: 48,
                justifyContent: "center",
                alignItems: "center",
              }}
              onPress={() => mode(!recover)}
            >
              <Text
                style={{
                  fontFamily: font.medium,
                  color: colors.emeraldDark,
                  fontSize: 15,
                }}
              >
                {recover ? "Voltar ao login" : "Recuperar acesso"}
              </Text>
            </Pressable>
            <Text
              style={{
                color: colors.muted,
                textAlign: "center",
                fontSize: 12,
                fontFamily: font.medium,
                letterSpacing: 0.5,
              }}
            >
              {live
                ? "LIVE"
                : API_URL.startsWith("http://127.")
                  ? "HOMOLOGAÇÃO LOCAL"
                  : "SYSWORK"}
              {version ? "   ·   " + version.slice(0, 7) : ""}
            </Text>
          </Reveal>
        </View>
      </ScrollView>
    </View>
  );
}
