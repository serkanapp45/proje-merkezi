"""Köle'nin ajanı için Claude Code kancası (PreToolUse). Ajan her araç çağrısından önce bunu çalıştırır.

1. Gizli dosya kilidi: .env, bot verisi, Claude/GitHub girişleri ve token değerinin kendisi geçen her çağrıyı
   reddeder. Ajan kandırılsa bile bu dosyalar açılamaz.
2. Yedek: Write/Edit bir dosyayı değiştirmeden önce eski halini veri/yedek/<iş>/ altına kopyalar; /gerial bununla
   geri alır. Bash komutları geri alınamaz; yalnızca listeye yazılır.

Çıkış kodu 2 = çağrıyı engelle (stderr ajana gösterilir). Okunamayan çağrı engellenir.
"""

import json
import os
import shutil
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent
YEDEK = KOK / "veri" / "yedek"

YASAK = [".env", "credentials", "gh auth token", "gh auth status --show-token", "telegram_bot_token",
         "id_rsa", "id_ed25519", ".ssh", "secrets",
         str(KOK / "veri").lower(), str(KOK / "veri").lower().replace("\\", "/"), "proje-sistemi/veri",
         "proje-sistemi\\veri"]


def _token():
    try:
        for satir in (KOK / ".env").read_text(encoding="utf-8").splitlines():
            if satir.startswith("TELEGRAM_BOT_TOKEN="):
                return satir.split("=", 1)[1].strip()
    except OSError:
        pass
    return ""


def engelle(neden):
    print(f"Güvenlik: {neden} Bu engeli dolanmaya çalışma; Patron'a neyin durduğunu tek cümleyle söyle.",
          file=sys.stderr)
    sys.exit(2)


def yedekle(is_id, arac, girdi):
    klasor = YEDEK / is_id
    klasor.mkdir(parents=True, exist_ok=True)
    liste = klasor / "liste.json"
    kayitlar = json.loads(liste.read_text(encoding="utf-8")) if liste.exists() else []
    if arac == "Bash":
        kayitlar.append({"tur": "komut", "komut": str(girdi.get("command", ""))[:300]})
    else:
        yol = girdi.get("file_path") or girdi.get("notebook_path")
        if not yol:
            return
        yol = str(Path(yol).resolve())
        if any(k.get("yol") == yol for k in kayitlar):  # ilk halini bir kez saklamak yeter
            return
        kayit = {"tur": "dosya", "yol": yol, "vardi": os.path.isfile(yol)}
        if kayit["vardi"]:
            kopya = klasor / f"{len(kayitlar):03d}_{Path(yol).name}"
            shutil.copy2(yol, kopya)
            kayit["kopya"] = str(kopya)
        kayitlar.append(kayit)
    liste.write_text(json.dumps(kayitlar, ensure_ascii=False, indent=1), encoding="utf-8")


def main():
    sys.stderr.reconfigure(encoding="utf-8")
    try:
        olay = json.loads(sys.stdin.buffer.read().decode("utf-8", errors="replace"))
    except Exception:
        engelle("Araç çağrısı okunamadı.")  # okunamayanı geçirme
    arac = olay.get("tool_name", "")
    girdi = olay.get("tool_input") or {}
    metin = json.dumps(girdi, ensure_ascii=False).lower().replace("\\\\", "\\")
    if arac not in ("WebSearch", "WebFetch"):
        for y in YASAK:
            if y and y in metin:
                engelle("Bu dosya ya da bilgi gizli bölgede (şifreler, bot verisi).")
    token = _token()
    if token and token.lower() in metin:
        engelle("Bot şifresi hiçbir çağrıda kullanılamaz.")
    is_id = os.environ.get("KOLE_IS_ID")
    if is_id and arac in ("Write", "Edit", "MultiEdit", "NotebookEdit", "Bash"):
        try:
            yedekle(is_id, arac, girdi)
        except Exception as h:  # yedek alınamazsa değişikliğe izin verme
            engelle(f"Değişiklikten önce yedek alınamadı ({h}).")


if __name__ == "__main__":
    main()
