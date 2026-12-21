"""Smoke test para o emulador efêmero, sem registrar a senha ou salvar XML."""
from pathlib import Path
import sys
import re
import subprocess
import time
import xml.etree.ElementTree as ET

out = Path("captures") / sys.argv[1]
out.mkdir(exist_ok=True, parents=True)
package_name = "br.com.syswork.homolog"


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
        time.sleep(0.45)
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
    print("Captura",name,flush=True)
    time.sleep(0.6)
    (out / (name+".png")).write_bytes(adb("exec-out","screencap","-p"))


try:
    ensure_foreground()
    find("campo",1)
finally:
    capture("01-login")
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


def press(label, tab=False):
    tap(find(label, tab=tab))


def back():
    adb("shell","input","keyevent","4")
    time.sleep(0.9)


def scroll():
    adb("shell","input","swipe","510","1680","510","560","450")
    time.sleep(0.7)


def reveal(label, edit=False):
    for _ in range(4):
        time.sleep(0.5)
        try:
            root = hierarchy()
        except (ET.ParseError, subprocess.SubprocessError):
            continue
        for n in root.iter("node"):
            if edit and n.get("class") != "android.widget.EditText":
                continue
            if any(re.search(label,n.get(k,"")) for k in ("text","content-desc")):
                return n
        scroll()
    return find(label,edit=edit)


def restart():
    adb("shell","am","force-stop",package_name)
    result = adb("shell","am","start","-W","-n",package_name+"/.MainActivity")
    with (out/"abertura.txt").open("ab") as f:
        f.write(result)
    find("Aferir pneu")


def fill(old=False):
    for label,value in [("Externo","7"),("Central","6"),("Interno","7"),(r"Pressão \(psi\)","103")]:
        tap(reveal(label,edit=True))
        adb("shell","input","text",value)
    capture("preenchida")
    tap(reveal("Salvar aferição"))
    find("Aferição salva no aparelho" if old else "Aferição sincronizada")


def continuity():
    initial=count_readings()
    press("Aferir pneu")
    press("TX-0101")
    tap(reveal("Nova aferição"))
    find("Externo")
    adb("reverse","--remove","tcp:3000")
    try:
        fill(True)
        capture("salva-antes")
        adb("shell","am","force-stop",package_name)
        assert b"Success" in adb("install","-r","atual/app-release.apk")
        restart()
        press("1 registro na fila")
        find("Aferição pneu TX-0101")
        capture("fila-recuperada")
        assert initial==count_readings()
    finally:
        adb("reverse","tcp:3000","tcp:3101")
    press("Sincronizar agora")
    find("Fila vazia")
    capture("sincronizada")
    assert initial+1==count_readings()
    adb("reverse","--remove","tcp:3000")
    try:
        restart()
        find("Nenhum envio pendente")
    finally:
        adb("reverse","tcp:3000","tcp:3101")
    restart()
    find("Nenhum envio pendente")
    assert initial+1==count_readings()
    (out/"sql.txt").write_text(f"TX-0101 · antes {initial}, após atualização offline {initial}, duas reconexões {count_readings()}\n")
    press("Iniciar ronda")
    press("RTA1B23")
    press("Aferir em sequência")
    find("Externo")
    fill()
    capture("confirmacao")
    press("Próxima · 1D")
    find("TX-0102")
    find("Externo")
    capture("posicao-seguinte")


def record():
    return subprocess.Popen(["adb","shell","screenrecord","--size","544x1152","--bit-rate","3000000","--time-limit","135","/sdcard/operacao.mp4"])


def stop_recording(process):
    try:
        if process.poll() is None:
            adb("shell","pkill","-INT","screenrecord")
        process.wait(timeout=12)
        adb("pull","/sdcard/operacao.mp4",str(out/"operacao.mp4"))
    finally:
        if process.poll() is None:
            process.terminate()


def gallery(dark=False):
    global out
    out = Path("captures") / ("escuro" if dark else "claro")
    out.mkdir(exist_ok=True)
    find("Aferir pneu")
    capture("02-patio")
    if not dark:
        (out/"memoria-patio.txt").write_bytes(adb("shell","dumpsys","meminfo",package_name))
    press("Aferir pneu")
    find("TX-0101")
    capture("03-pneus")
    if not dark:
        tap(find("Buscar por fogo",edit=True))
        adb("shell","input","text","TX-0101")
        time.sleep(1)
        find("TX-0101")
        capture("busca")
        press("Limpar busca")
        time.sleep(1)
    press("TX-0101")
    tap_target=reveal("Nova aferição")
    capture("04-ficha")
    tap(tap_target)
    find("Externo")
    capture("05-afericao")
    back()
    find("Prontuário")
    back()
    press("Veículos",True)
    find("RTA1B23")
    capture("veiculos")
    if not dark:
        tap(find("Buscar placa",edit=True))
        adb("shell","input","text","RTA1")
        find("RTA1B23")
        capture("placa")
        press("Limpar busca")
    press("RTA1B23")
    find("Aferir em sequência")
    capture("06-mapa")
    press("Sulco · mm")
    capture("sulcos")
    press("Pressão · psi")
    capture("pressao")
    press("Mapa em tela cheia")
    find("Diagnóstico da posição")
    capture("ampliado")
    press("Próxima posição")
    capture("selecionada")
    press("Posição anterior")
    press("Ampliar")
    capture("zoom")
    press("Diagnóstico da posição")
    find("Abrir ficha do pneu")
    capture("diagnostico")
    back()
    press("Aferir em sequência")
    find("Externo")
    capture("07-sequencia")
    back()
    back()
    press("Campo|Inspeções", True)
    time.sleep(2)
    capture("08-campo")
    press("Ajustes",True)
    capture("10-ajustes")
    press("Sincronização")
    find("Fila vazia")
    capture("09-envios")
    back()
    (out/"memoria.txt").write_bytes(adb("shell","dumpsys","meminfo",package_name))
    (out/"quadros.txt").write_bytes(adb("shell","dumpsys","gfxinfo",package_name))


find("Aferir pneu")
try:
    adb("shell","settings","put","system","show_touches","1")
    adb("shell","dumpsys","gfxinfo",package_name,"reset")
    process=record()
    try:
        if sys.argv[1]=="continuidade":
            continuity()
        else:
            gallery()
    finally:
        stop_recording(process)
    if sys.argv[1]=="galeria":
        press("Escuro")
        time.sleep(1)
        restart()
        gallery(True)
        adb("shell","wm","size","720x1520")
        adb("shell","wm","density","320")
        adb("shell","settings","put","system","font_scale","1.3")
        time.sleep(3)
        restart()
        capture("compacto-patio")
        press("Iniciar ronda")
        press("RTA1B23")
        press("Aferir em sequência")
        find("Externo")
        capture("compacto-ronda")
except Exception:
    capture("falha")
    raise
