"""Smoke test para o emulador efêmero, sem registrar a senha ou salvar XML."""
from pathlib import Path
import sys
import re
import subprocess
import time
import xml.etree.ElementTree as ET

out = Path("captures") / sys.argv[1]
out.mkdir(exist_ok=True, parents=True)
before = False
external = sys.argv[1]=="rc3"
package_name = "br.com.syswork.rc3" if external else "br.com.syswork.homolog"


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


def find(label, field=None, tab=False, edit=False):
    for _ in range(8):
        time.sleep(1)
        try:
            root = hierarchy()
        except (ET.ParseError, subprocess.SubprocessError):
            continue
        if wait_for_launcher(root):
            continue
        if not any(node.get("package")==package_name for node in root.iter("node")):
            ensure_foreground()
            continue
        fields = []
        for node in root.iter("node"):
            if node.get("class") == "android.widget.EditText":
                fields.append(node)
            if edit and node.get("class") != "android.widget.EditText":
                continue
            if field is None and (not tab or int(re.findall(r"\d+",node.get("bounds"))[1])>1650) and any(re.search(label, node.get(k, "")) for k in ("text", "content-desc")):
                return node
        if field is not None and len(fields) > field:
            return fields[field]
    print("Janela em foco:", [line for line in adb("shell","dumpsys","window").decode().splitlines() if "mCurrentFocus=" in line][:1])
    if "root" in locals():
        for node in root.iter("node"):
            if node.get("class")=="android.widget.EditText":
                print("Campo",node.get("bounds"),"tamanho",len(node.get("text","")))
            elif node.get("class")=="android.widget.TextView" and node.get("package")==package_name:
                print("Rótulo",re.sub(r"[0-9a-f]{24,}","[oculto]",node.get("text",""))[:100])
    raise AssertionError("Elemento ausente: " + label)


def tap(node):
    a,b,c,d = map(int,re.findall(r"\d+",node.get("bounds")))
    adb("shell","input","tap",str((a+c)//2),str((b+d)//2))


def capture(name):
    time.sleep(1)
    (out / (name+".png")).write_bytes(adb("exec-out","screencap","-p"))


try:
    ensure_foreground()
    find("campo",1)
finally:
    capture("01-login")
if external:
    # Sem conta de demonstração ou segredo da prévia no runner.
    revision = Path("external/commit.txt").read_text().strip()
    find("HOMOLOGAÇÃO.*RC.3.*" + revision[:7])
    print("Login externo identificou a revisão", revision)
    sys.exit(0)

password = next(line.split("=",1)[1] for line in Path(".env").read_text().splitlines() if line.startswith("DEMO_PASSWORD="))
for i, value in enumerate(["gestor@rotaazul.example", password]):
    for attempt in range(3):
        ensure_foreground()
        tap(find("campo", i))
        focused = find("campo", i)
        if focused.get("focused") != "true":
            continue
        if attempt:
            # O teclado do AVD pode ter entregue somente parte da entrada.
            adb("shell", "input", "keyevent", "KEYCODE_MOVE_END", *(["KEYCODE_DEL"] * len(value)))
            if find("campo", i).get("focused") != "true":
                continue
        ensure_foreground()
        if subprocess.call(["adb","shell","input","text",value]):
            raise RuntimeError("Falha de digitação")
        time.sleep(1)
        field = find("campo", i)
        observed = field.get("text", "")
        complete = observed == value if i == 0 else len(observed) == len(value)
        if complete and field.get("focused") == "true":
            break
    else:
        raise AssertionError("O AVD não completou a entrada no campo " + str(i))
ensure_foreground()
adb("shell","input","keyevent","66")
time.sleep(3)
def gallery():
    find("Aferir pneu")
    capture("02-patio")
    (out/"memoria.txt").write_bytes(adb("shell","dumpsys","meminfo",package_name))
    tap(find("Aferir pneu"))
    find("TX-0101")
    capture("03-pneus")
    tap(find("TX-0101"))
    find("Nova aferição")
    capture("04-ficha")
    tap(find("Nova aferição"))
    find("Externo")
    capture("05-afericao")
    adb("shell","input","keyevent","4")
    time.sleep(1)
    tap(find("Veículos",tab=True))
    tap(find("RTA1B23"))
    find("Aferir em sequência")
    capture("06-mapa")
    tap(find("Aferir em sequência"))
    find("Externo")
    capture("07-sequencia")
    adb("shell","input","keyevent","4")
    time.sleep(1)
    for label, name in [("Campo|Inspeções","08-campo"),("Envios|Sincronização","09-envios"),("Ajustes|Configurações","10-ajustes")]:
        tap(find(label,tab=True))
        capture(name)

try:
    gallery()
except Exception:
    capture("falha")
    raise
