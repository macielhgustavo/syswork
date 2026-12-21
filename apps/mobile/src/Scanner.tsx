import { Motion } from "./craft";
import { StatusBar } from "expo-status-bar";
import React, { useRef, useState } from "react";
import { Modal, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import { parseTireLabel } from "../../../packages/domain/tire-qr";
import { api } from "./api";
import { Button, Muted, Title, Loading, ErrorBox } from "./components";
import { useTheme } from "./theme";
export function Scanner({
  open,
}: {
  open: (id: string, fire: string) => void;
}) {
  const motion = React.useContext(Motion);
  const { colors, dark } = useTheme();
  const [permission, ask] = useCameraPermissions();
  const [show, set] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const epoch = useRef(0),
    locked = useRef(true);
  function close() {
    epoch.current++;
    locked.current = true;
    set(false);
    wait(false);
  }
  function start() {
    epoch.current++;
    locked.current = false;
    fail("");
    set(true);
  }
  async function scan({ data }: { data: string }) {
    if (locked.current) return;
    locked.current = true;
    const ticket = epoch.current;
    const id = parseTireLabel(data);
    if (!id) {
      fail(
        "Código inválido. Use uma etiqueta Syswork ou busque pelo número de fogo.",
      );
      return;
    }
    wait(true);
    try {
      const { tire } = await api.identify(id);
      if (ticket !== epoch.current) return;
      if (tire.id !== id || !tire.fire_number) throw Error();
      close();
      open(id, String(tire.fire_number));
    } catch {
      if (ticket === epoch.current) {
        wait(false);
        fail(
          "Não foi possível confirmar o pneu. Confira a conexão, a filial e o acesso.",
        );
      }
    }
  }
  return (
    <>
      <Button
        label="Ler QR do pneu"
        variant="ghost"
        icon="qr"
        onPress={async () => {
          try {
            if (permission?.granted || (await ask()).granted) start();
            else fail("Habilite a câmera nos ajustes ou use a busca manual.");
          } catch {
            fail("Câmera indisponível. Use o número de fogo.");
          }
        }}
      />
      {!show && !!error && <Muted>{error}</Muted>}
      <Modal
        visible={show}
        animationType={motion ? "slide" : "none"}
        onRequestClose={close}
      >
        <SafeAreaView
          style={{ backgroundColor: colors.bg, flex: 1, padding: 20, gap: 18 }}
        >
          {show && <StatusBar style={dark ? "light" : "dark"} />}
          <Title>Identificar pneu</Title>
          <Muted>
            Enquadre a etiqueta e confira o número de fogo na ficha.
          </Muted>
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              overflow: "hidden",
              borderRadius: 20,
            }}
          >
            {error ? (
              <ErrorBox message={error} onRetry={start} />
            ) : busy ? (
              <Loading label="Confirmando acesso…" />
            ) : show ? (
              <CameraView
                style={{ flex: 1 }}
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={scan}
                onMountError={() => fail("Câmera indisponível.")}
              />
            ) : null}
          </View>
          <Button
            label="Voltar à busca manual"
            variant="ghost"
            onPress={close}
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}
