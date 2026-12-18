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


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=25)


def find(label, field=None, tab=False):
    for _ in range(8):
        time.sleep(1)
        try:
            adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
            root = ET.fromstring(adb("exec-out", "cat", "/sdcard/ui.xml"))
            adb("shell", "rm", "-f", "/sdcard/ui.xml")
        except (ET.ParseError, subprocess.SubprocessError):
            continue
        fields = []
        for node in root.iter("node"):
            if node.get("class") == "android.widget.EditText":
                fields.append(node)
            if field is None and (not tab or int(re.findall(r"\d+",node.get("bounds"))[1])>1650) and any(re.search(label, node.get(k, "")) for k in ("text", "content-desc")):
                return node
        if field is not None and len(fields) > field:
            return fields[field]
    raise AssertionError("Elemento ausente: " + label)


def tap(node):
    a,b,c,d = map(int,re.findall(r"\d+",node.get("bounds")))
    adb("shell","input","tap",str((a+c)//2),str((b+d)//2))


def capture(name):
    time.sleep(1)
    (out / (name+".png")).write_bytes(adb("exec-out","screencap","-p"))


try:
    find("campo",1)
finally:
    capture("01-login")
password = next(line.split("=",1)[1] for line in Path(".env").read_text().splitlines() if line.startswith("DEMO_PASSWORD="))
for i, value in enumerate(["gestor@rotaazul.example", password]):
    tap(find("campo",i))
    time.sleep(1)
    # Não incluir o valor digitado nas exceções de subprocess.
    if subprocess.call(["adb","shell","input","text",value]):
        raise RuntimeError("Falha de digitação")
    time.sleep(1)
    if b"mInputShown=true" in adb("shell","dumpsys","input_method"):
        adb("shell","input","keyevent","4")
tap(find("^Entrar$"))
find("Central de operações" if before else "Operação no pátio")
capture("02-patio")
tap(find("Pneus",tab=True) if before else find("Aferir pneu"))
find("Buscar por número de fogo" if before else "Ler QR")
capture("03-pneus")
(out/"memoria.txt").write_bytes(adb("shell","dumpsys","meminfo","br.com.syswork.homolog"))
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
