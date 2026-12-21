"""Confere a entrada direta do Live em Android 14, sem enviar credenciais."""
from pathlib import Path
import time
import subprocess
import re
import xml.etree.ElementTree as ET

package_name = "br.com.syswork.live"
# Mesma preparação e recuperação do launcher usada pelos testes de campo.
def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=25)


def hierarchy():
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    try:
        return ET.fromstring(adb("exec-out", "cat", "/sdcard/ui.xml"))
    finally:
        adb("shell", "rm", "-f", "/sdcard/ui.xml")


def wait_for_launcher(root):
    # No primeiro boot do AVD o Pixel Launcher pode cobrir até a tela de login.
    # Nunca dispensar um ANR do próprio app ou de origem desconhecida.
    button = next((n for n in root.iter("node")
                   if n.get("resource-id") == "android:id/aerr_wait"), None)
    if button is None:
        return False
    if not any(n.get("text", "").startswith("Pixel Launcher ")
               for n in root.iter("node")):
        raise AssertionError("ANR fora do Pixel Launcher durante o ensaio")
    # "Aguardar" rearma o mesmo diálogo durante a digitação. Encerrar
    # apenas o launcher identificado, apenas no emulador descartável.
    if adb("shell","getprop","ro.kernel.qemu").strip() != b"1":
        raise AssertionError("Não reiniciar o launcher fora de um AVD")
    print("Encerrando Pixel Launcher travado no AVD")
    adb("shell","am","force-stop","com.google.android.apps.nexuslauncher")
    adb("shell","am","start","-W","-n",package_name + "/.MainActivity")
    return True


def ensure_foreground():
    # O launcher e a configuração inicial podem tomar o foco em um AVD recém-iniciado.
    for _ in range(4):
        window = adb("shell","dumpsys","window","windows").decode()
        if not any("mCurrentFocus=" in line for line in window.splitlines()):
            window = adb("shell","dumpsys","window").decode()
        if any("mCurrentFocus=" in line and package_name in line for line in window.splitlines()):
            return
        try:
            if wait_for_launcher(hierarchy()):
                time.sleep(2)
                continue
        except (ET.ParseError, subprocess.SubprocessError):
            pass
        adb("shell","am","start","-W","-n",package_name + "/.MainActivity")
        time.sleep(2)
    raise AssertionError("O Android não manteve o aplicativo em primeiro plano")


def wait_for(text):
    for _ in range(18):
        time.sleep(2)
        try:
            root = hierarchy()
            if wait_for_launcher(root):
                continue
        except (ET.ParseError, subprocess.SubprocessError):
            continue
        for node in root.iter("node"):
            if any(text.lower() in node.get(k, "").lower() for k in ("text","content-desc")):
                return node
    raise AssertionError("Não encontrou " + text)


def tap(label):
    button = wait_for(label)
    x, y, a, b = map(int, re.findall(r"\d+", button.get("bounds")))
    assert a > x and b > y
    adb("shell", "input", "tap", str((x+a)//2), str((y+b)//2))


ensure_foreground()
wait_for("Entrar no Syswork")
wait_for("Usuário ou e-mail")
wait_for("Senha")
root = hierarchy()
assert "vercel" not in ET.tostring(root, encoding="unicode").lower()
fields = [n for n in root.iter("node") if n.get("class") == "android.widget.EditText"]
assert len(fields) == 2 and fields[-1].get("password") == "true"
Path("entrada.png").write_bytes(adb("exec-out", "screencap", "-p"))
tap("Ativar tema escuro")
wait_for("Ativar tema claro")
Path("escuro.png").write_bytes(adb("exec-out", "screencap", "-p"))
adb("shell", "am", "force-stop", package_name)
adb("shell", "am", "start", "-W", "-n", package_name + "/.MainActivity")
wait_for("Ativar tema claro")
tap("Ativar tema claro")
wait_for("Ativar tema escuro")
tap("Mostrar senha")
wait_for("Ocultar senha")
tap("Ocultar senha")
wait_for("Mostrar senha")
# Validação local. Nenhum dado é submetido ao servidor.
login = next(n for n in hierarchy().iter("node") if
             any(n.get(k, "") == "Entrar" for k in ("text", "content-desc")))
x, y, a, b = map(int, re.findall(r"\d+", login.get("bounds")))
adb("shell", "input", "tap", str((x+a)//2), str((y+b)//2))
wait_for("Preencha o acesso e a senha")
Path("validacao.png").write_bytes(adb("exec-out", "screencap", "-p"))
print("Entrada direta, máscara de senha e validação local confirmadas.")
