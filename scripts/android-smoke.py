"""Smoke test para o emulador efêmero, sem registrar a senha ou salvar XML."""
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

out = Path("captures")
out.mkdir(exist_ok=True)


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=25)


def find(label, field=None):
    for _ in range(8):
        time.sleep(1)
        adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
        root = ET.fromstring(adb("exec-out", "cat", "/sdcard/ui.xml"))
        fields = []
        for node in root.iter("node"):
            if node.get("class") == "android.widget.EditText":
                fields.append(node)
            if field is None and any(re.search(label, node.get(k, "")) for k in ("text", "content-desc")):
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


find("Entrar no Syswork")
capture("01-login")
password = next(line.split("=",1)[1] for line in Path(".env").read_text().splitlines() if line.startswith("DEMO_PASSWORD="))
for i, value in enumerate(["gestor@rotaazul.example", password]):
    tap(find("campo",i))
    time.sleep(1)
    # Não incluir o valor digitado nas exceções de subprocess.
    if subprocess.call(["adb","shell","input","text",value]):
        raise RuntimeError("Falha de digitação")
    time.sleep(1)
    adb("shell","input","keyevent","111")
tap(find("^Entrar$"))
find("Operação no pátio")
capture("02-patio")
tap(find("Aferir pneu"))
find("Ler QR")
capture("03-pneus")
(out/"memoria.txt").write_bytes(adb("shell","dumpsys","meminfo","br.com.syswork.homolog"))
