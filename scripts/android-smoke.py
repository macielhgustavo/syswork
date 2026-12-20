"""Smoke test para o emulador efêmero, sem registrar a senha ou salvar XML."""
from pathlib import Path
import sys
import re
import subprocess
import time
import xml.etree.ElementTree as ET

out = Path("captures") / sys.argv[1]
out.mkdir(exist_ok=True, parents=True)
before = sys.argv[1]=="antes"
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
find("Central de operações" if before else "Operação no pátio")
capture("02-patio")
if before:
    # Referência de 417592f: a terceira captura é apenas documental.
    # O alvo do ícone fica acima do rótulo junto à área de gestos do Android.
    tab = find("Pneus",tab=True)
    x, y, right, bottom = map(int, re.findall(r"\d+",tab.get("bounds")))
    adb("shell","input","tap",str((x+right)//2),str(y+(bottom-y)//3))
    time.sleep(4)
    ensure_foreground()
    capture("03-apos-toque-legado")
    sys.exit(0)
else:
    tap(find("Aferir pneu"))
    find("Ler QR")
try:
    find("TX-0101")
finally:
    capture("03-pneus")
(out/"memoria.txt").write_bytes(adb("shell","dumpsys","meminfo",package_name))
if not before:
    tap(find("Veículos",tab=True))
    tap(find("RTA1B23"))
    find("Mapa de pneus")
    capture("04-mapa")
    adb("shell","input","swipe","500","1650","500","480","500")
    tap(find("Mapa em tela cheia"))
    find("Diagnóstico da posição")
    capture("05-ampliado")
    tap(find("Diagnóstico da posição"))
    find("Voltar ao mapa")
    capture("06-diagnostico")
    tap(find("Simular rodízio"))
    time.sleep(1)
    try:
        axle=find("Eixo 1")
    except AssertionError:
        adb("shell","input","swipe","500","1520","500","950","700")
        axle=find("Eixo 1")
    tap(axle)
    adb("shell","input","swipe","500","1510","500","1130","650")
    find("Prévia de rodízio")
    capture("07-previa")


def restart():
    package = package_name
    adb("shell", "am", "force-stop", package)
    adb("shell", "am", "start", "-W", "-n", package + "/.MainActivity")
    find("Operação no pátio")


def count_readings():
    # Somente o PostgreSQL descartável da execução. A fila vazia por si
    # só não comprova que a leitura foi aplicada ao pneu correto.
    sql = """select count(*) from tire_inspections i join tires t on t.id=i.tire
             where t.fire_number='TX-0101' and i.groove_ext=70 and i.groove_center=60
             and i.groove_int=70 and i.pressure_psi=103"""
    return int(subprocess.check_output([
        "docker", "compose", "exec", "-T", "db", "psql", "-U", "syswork_owner",
        "-d", "syswork", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql
    ], timeout=15))


def check_recovery():
    initial = count_readings()
    restart()
    started = time.monotonic()
    tap(find("Aferir pneu"))
    tap(find("TX-0101"))
    tap(find("Nova aferição"))
    find("Externo")
    print("Ficha individual, pátio até formulário (3 toques)", time.monotonic()-started)
    adb("reverse", "--remove", "tcp:3000")
    try:
        for label, value in [("Externo", "7"), ("Central", "6"), ("Interno", "7")]:
            tap(find(label, edit=True))
            adb("shell", "input", "text", value)
        adb("shell", "input", "swipe", "520", "1750", "520", "450", "600")
        tap(find(r"Pressão \(psi\)", edit=True))
        adb("shell", "input", "text", "103")
        tap(find("Salvar aferição"))
        find("Aferição salva no aparelho")
        capture("08-salva-local")
        restart()
        tap(find("1 registro na fila"))
        find("Aferição pneu TX-0101")
        capture("09-fila-recuperada")
        if count_readings() != initial:
            raise AssertionError("Leitura aplicada antes da reconexão")
    finally:
        adb("reverse", "tcp:3000", "tcp:3101")
    tap(find("Sincronizar agora"))
    find("Fila vazia")
    capture("10-sincronizada")
    restart()
    find("Nenhum envio pendente")
    if count_readings() != initial + 1:
        raise AssertionError("Quantidade inesperada de aferições no PostgreSQL")
    # O segundo retorno da API não pode ressuscitar o lote já confirmado.
    adb("reverse", "--remove", "tcp:3000")
    try:
        restart()
        find("Nenhum envio pendente")
    finally:
        adb("reverse", "tcp:3000", "tcp:3101")
    restart()
    find("Nenhum envio pendente")
    if count_readings() != initial + 1:
        raise AssertionError("Duplicação após segunda reconexão")
    capture("11-segunda-reconexao")
    print("TX-0101 recuperado após encerramento e aplicado uma única vez em duas reconexões")


if not before:
    try:
        check_recovery()
    except Exception:
        capture("falha-recuperacao")
        raise

    started = time.monotonic()
    tap(find("Veículos",tab=True))
    tap(find("RTA1B23"))
    tap(find("Aferir em sequência"))
    find("Externo")
    print("Sequência, pátio até formulário (3 toques)", time.monotonic()-started)
    capture("12-sequencia")

    # Mesma tarefa nos dois caminhos. Cronometrar apenas a passagem de uma
    # confirmação local até o formulário seguinte, incluindo esperas do ADB.
    def save_first():
        for label, value in [("Externo", "7"), ("Central", "6"), ("Interno", "7")]:
            tap(find(label, edit=True))
            adb("shell", "input", "text", value)
        adb("shell", "input", "swipe", "520", "1750", "520", "300", "600")
        tap(find(r"Pressão \(psi\)", edit=True))
        adb("shell", "input", "text", "103")
        tap(find("Salvar aferição"))
        find("Aferição salva no aparelho")

    save_first()
    started = time.monotonic()
    tap(find("Próxima · 1D"))
    find("Externo")
    print("Sequência até segunda posição (1 toque)", time.monotonic()-started)
    find("TX-0102")
    capture("13-proxima")
    restart()
    tap(find("Aferir pneu"))
    tap(find("TX-0101"))
    tap(find("Nova aferição"))
    find("Externo")
    save_first()
    started = time.monotonic()
    tap(find("Voltar à ficha"))
    find("FICHA DO PNEU")
    adb("shell","input","keyevent","4")
    tap(find("TX-0102"))
    tap(find("Nova aferição"))
    find("Externo")
    print("Individual até segunda posição (4 toques)", time.monotonic()-started)
