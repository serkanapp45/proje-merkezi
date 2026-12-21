"""Sistemin hafızası: portal verisi (durum.json) ve gruptaki mesajlar (mesajlar.db).

Claude'un önerdiği işlemler burada veriye uygulanır, sonra veri docs/veri.json'a
aktarılıp GitHub'a gönderilir.
"""

import copy
import json
import os
import shutil
import sqlite3
import subprocess
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent
VERI = KOK / "veri"
DURUM_DOSYASI = VERI / "durum.json"
PORTAL_VERI = KOK / "docs" / "veri.json"
TR = timezone(timedelta(hours=3))  # Türkiye saati (yaz saati uygulaması yok)

RENKLER = ["#4f46e5", "#0891b2", "#db2777", "#16a34a", "#ea580c", "#7c3aed",
           "#ca8a04", "#0d9488", "#dc2626", "#2563eb", "#9333ea", "#65a30d",
           "#c026d3", "#0284c7", "#b45309"]


def simdi():
    return datetime.now(TR)


def simdi_metin():
    return simdi().strftime("%Y-%m-%dT%H:%M:%S")


# ---------- Mesajlar ----------

@contextmanager
def db():
    """Veritabanını açar, iş bitince kaydedip kapatır."""
    VERI.mkdir(exist_ok=True)
    baglanti = sqlite3.connect(VERI / "mesajlar.db")
    baglanti.row_factory = sqlite3.Row
    try:
        baglanti.execute("""CREATE TABLE IF NOT EXISTS mesajlar (
            no INTEGER PRIMARY KEY AUTOINCREMENT,
            tg_id INTEGER, kisi TEXT, ad TEXT, metin TEXT, zaman TEXT,
            yanit TEXT, dosya_adi TEXT, link TEXT, islendi INTEGER DEFAULT 0)""")
        # Konulu (forum) gruplarda mesajın yazıldığı konu
        sutunlar = {r[1] for r in baglanti.execute("PRAGMA table_info(mesajlar)")}
        if "konu_id" not in sutunlar:
            baglanti.execute("ALTER TABLE mesajlar ADD COLUMN konu_id INTEGER")
            baglanti.execute("ALTER TABLE mesajlar ADD COLUMN konu_adi TEXT")
        yield baglanti
        baglanti.commit()
    finally:
        baglanti.close()


def mesaj_kaydet(**alanlar):
    alanlar = {"konu_id": None, "konu_adi": None, **alanlar}
    with db() as b:
        b.execute("INSERT INTO mesajlar (tg_id, kisi, ad, metin, zaman, yanit, dosya_adi, link, konu_id, konu_adi) "
                  "VALUES (:tg_id, :kisi, :ad, :metin, :zaman, :yanit, :dosya_adi, :link, :konu_id, :konu_adi)", alanlar)


def islenmemis_mesajlar():
    with db() as b:
        return [dict(r) for r in b.execute("SELECT * FROM mesajlar WHERE islendi = 0 ORDER BY no")]


def onceki_mesajlar(adet=15):
    with db() as b:
        satirlar = b.execute("SELECT * FROM mesajlar WHERE islendi = 1 ORDER BY no DESC LIMIT ?", (adet,))
        return [dict(r) for r in satirlar][::-1]


def bot_mesaji_kaydet(metin, konu_id=None):
    """Botun kendi yazdıklarını (araştırma sonuçları) sonraki analizlere bağlam olsun diye işlenmiş olarak saklar."""
    with db() as b:
        b.execute("INSERT INTO mesajlar (kisi, ad, metin, zaman, konu_id, islendi) VALUES ('bot', 'Köle (bot)', ?, ?, ?, 1)",
                  (metin[:1500], simdi_metin(), konu_id))


def islendi_isaretle(son_no):
    with db() as b:
        b.execute("UPDATE mesajlar SET islendi = 1 WHERE no <= ?", (son_no,))


def mesaj_getir(no):
    with db() as b:
        r = b.execute("SELECT * FROM mesajlar WHERE no = ?", (no,)).fetchone()
        return dict(r) if r else None


# ---------- Portal verisi ----------

def bos_durum():
    return {"guncelleme": simdi_metin(), "kisiler": [], "projeler": [], "isler": [],
            "hatirlatmalar": [], "akis": [], "ayarlar": {}}


def yukle():
    if DURUM_DOSYASI.exists():
        return json.loads(DURUM_DOSYASI.read_text(encoding="utf-8"))
    return bos_durum()


def kaydet(d):
    VERI.mkdir(exist_ok=True)
    d["guncelleme"] = simdi_metin()
    d["akis"] = d["akis"][:200]
    gecici = DURUM_DOSYASI.with_suffix(".tmp")
    gecici.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    gecici.replace(DURUM_DOSYASI)


def kisi_guncelle(d, kisi_id, ad, kullanici):
    for k in d["kisiler"]:
        if k["id"] == kisi_id:
            k["ad"], k["kullanici"] = ad, kullanici
            return
    d["kisiler"].append({"id": kisi_id, "ad": ad, "kullanici": kullanici, "rol": "",
                         "renk": RENKLER[len(d["kisiler"]) % len(RENKLER)]})


def portala_aktar(d):
    """Portal verisini yazar ve değiştiyse GitHub'a gönderir. Hata metni döner, sorun yoksa None."""
    portal = {k: v for k, v in d.items() if k != "ayarlar"}
    PORTAL_VERI.write_text(json.dumps(portal, ensure_ascii=False, indent=1), encoding="utf-8")

    def git(*arg):
        return subprocess.run(["git", *arg], cwd=KOK, capture_output=True, text=True, encoding="utf-8",
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    git("add", "docs/veri.json")
    if git("diff", "--cached", "--quiet").returncode == 0:
        return None
    git("commit", "-m", f"Veri güncellemesi {simdi().strftime('%d.%m.%Y %H:%M')}")
    sonuc = git("push")
    return None if sonuc.returncode == 0 else sonuc.stderr.strip()[-300:]


# ---------- Claude'un işlemlerini uygulama ----------

def _bul(liste, kimlik):
    return next((x for x in liste if x.get("id") == kimlik), None)


def _yeni_id(d, istenen, onek):
    """Çakışmayan bir kimlik üretir."""
    mevcut = {p["id"] for p in d["projeler"]}
    mevcut |= {a["id"] for p in d["projeler"] for a in p.get("asamalar", [])}
    mevcut |= {g["id"] for g in tum_gorevler(d)}
    mevcut |= {h["id"] for h in d["hatirlatmalar"]}
    kimlik = istenen or f"{onek}{len(mevcut) + 1}"
    temel, i = kimlik, 2
    while kimlik in mevcut:
        kimlik, i = f"{temel}-{i}", i + 1
    return kimlik


def tum_gorevler(d):
    for p in d["projeler"]:
        for a in p.get("asamalar", []):
            yield from a.get("gorevler", [])
    yield from d["isler"]


def gorev_bul(d, kimlik):
    """(görev, içinde bulunduğu liste) döner."""
    for p in d["projeler"]:
        for a in p.get("asamalar", []):
            for g in a.get("gorevler", []):
                if g["id"] == kimlik:
                    return g, a["gorevler"]
    for g in d["isler"]:
        if g["id"] == kimlik:
            return g, d["isler"]
    return None, None


def _asama_bul(proje, asama):
    """Aşamayı kimliğiyle ya da adıyla bulur; verilmezse süren aşamayı seçer."""
    asamalar = proje.setdefault("asamalar", [])
    if asama:
        a = _bul(asamalar, asama) or next((x for x in asamalar if x["ad"].lower() == str(asama).lower()), None)
        if a:
            return a
    a = next((x for x in asamalar if x["durum"] == "devam"), None) \
        or next((x for x in asamalar if x["durum"] != "tamamlandi"), None)
    if not a:
        a = {"id": proje["id"] + "-genel", "ad": "Genel", "durum": "devam", "gorevler": []}
        asamalar.append(a)
    return a


def _guncelle(hedef, kaynak, alanlar):
    for alan in alanlar:
        if kaynak.get(alan) is not None:
            hedef[alan] = kaynak[alan]


def islem_uygula(d, i):
    tur = i.get("islem")
    if tur == "proje_ekle":
        pid = _yeni_id(d, i.get("id"), "p")
        proje = {"id": pid, "ad": i["ad"], "aciklama": i.get("aciklama", ""), "tur": i.get("tur", "buyuk"),
                 "durum": "aktif", "sorumlu": i.get("sorumlu"), "baslangic": i.get("baslangic") or simdi().strftime("%Y-%m-%d"),
                 "bitis": i.get("bitis"), "etiketler": i.get("etiketler", []), "asamalar": [], "dosyalar": []}
        for n, a in enumerate(i.get("asamalar", [])):
            proje["asamalar"].append({"id": _yeni_id(d, a.get("id"), "a"), "ad": a["ad"], "bitis": a.get("bitis"),
                                      "durum": "devam" if n == 0 else "bekliyor", "gorevler": []})
        d["projeler"].append(proje)
    elif tur == "proje_guncelle":
        p = _bul(d["projeler"], i["proje"])
        _guncelle(p, i, ["ad", "aciklama", "durum", "sorumlu", "bitis", "etiketler", "tur"])
    elif tur == "asama_ekle":
        p = _bul(d["projeler"], i["proje"])
        a = {"id": _yeni_id(d, i.get("id"), "a"), "ad": i["ad"], "bitis": i.get("bitis"),
             "durum": i.get("durum", "bekliyor"), "gorevler": []}
        sira = i.get("sira")
        p.setdefault("asamalar", []).insert(sira if isinstance(sira, int) else len(p["asamalar"]), a)
    elif tur == "asama_guncelle":
        a = _asama_bul(_bul(d["projeler"], i["proje"]), i["asama"])
        _guncelle(a, i, ["ad", "durum", "bitis"])
    elif tur == "gorev_ekle":
        g = {"id": _yeni_id(d, i.get("id"), "g"), "baslik": i["baslik"], "sorumlu": i.get("sorumlu"),
             "durum": i.get("durum", "yapilacak"), "bitis": i.get("bitis"),
             "altgorevler": [{"baslik": b, "durum": "yapilacak"} for b in i.get("altgorevler", [])]}
        proje = _bul(d["projeler"], i.get("proje")) if i.get("proje") else None
        (_asama_bul(proje, i.get("asama"))["gorevler"] if proje else d["isler"]).append(g)
    elif tur == "gorev_guncelle":
        g, liste = gorev_bul(d, i["gorev"])
        _guncelle(g, i, ["baslik", "sorumlu", "durum", "bitis"])
        if i.get("asama") and i.get("proje"):
            liste.remove(g)
            _asama_bul(_bul(d["projeler"], i["proje"]), i["asama"])["gorevler"].append(g)
    elif tur == "gorev_sil":
        g, liste = gorev_bul(d, i["gorev"])
        liste.remove(g)
    elif tur == "proje_sil":
        p = next(p for p in d["projeler"] if p["id"] == i["proje"])
        d["projeler"].remove(p)
        d["hatirlatmalar"] = [h for h in d["hatirlatmalar"] if h.get("proje") != p["id"]]
    elif tur == "altgorev_ekle":
        g, _ = gorev_bul(d, i["gorev"])
        g.setdefault("altgorevler", []).append({"baslik": i["baslik"], "durum": "yapilacak"})
    elif tur == "altgorev_guncelle":
        g, _ = gorev_bul(d, i["gorev"])
        alt = next(a for a in g.get("altgorevler", []) if a["baslik"].lower() == i["baslik"].lower())
        alt["durum"] = i.get("durum", "tamamlandi")
    elif tur == "hatirlatma_ekle":
        d["hatirlatmalar"].append({"id": _yeni_id(d, i.get("id"), "h"), "metin": i["metin"], "zaman": i["zaman"],
                                   "proje": i.get("proje"), "kisi": i.get("kisi"), "gonderildi": False})
    elif tur == "hatirlatma_sil":
        d["hatirlatmalar"] = [h for h in d["hatirlatmalar"] if h["id"] != i["hatirlatma"]]
    elif tur == "dosya_ekle":
        m = mesaj_getir(i["mesaj"])
        p = _bul(d["projeler"], i["proje"])
        p.setdefault("dosyalar", []).append({"ad": m["dosya_adi"] or "dosya", "ekleyen": m["kisi"],
                                             "tarih": m["zaman"][:10], "link": m["link"]})
    elif tur == "kisi_guncelle":
        k = _bul(d["kisiler"], i["kisi"])
        _guncelle(k, i, ["rol"])
    else:
        raise ValueError(f"bilinmeyen işlem: {tur}")


def islemleri_uygula(d, islemler):
    """Her işlemi ayrı dener; uygulanamayanları hata listesi olarak döner."""
    hatalar = []
    for i in islemler:
        try:
            islem_uygula(d, i)
        except Exception as e:  # tek bir hatalı işlem diğerlerini engellemesin
            hatalar.append(f"{i.get('islem')}: {type(e).__name__} {e}")
    return hatalar


# ---------- Geri alma geçmişi (/gerial) ----------

GECMIS = VERI / "gecmis"
GECMIS_LISTE = VERI / "gecmis.json"
YEDEK = VERI / "yedek"


def gecmis():
    try:
        return json.loads(GECMIS_LISTE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def _gecmis_yaz(liste):
    GECMIS.mkdir(parents=True, exist_ok=True)
    tut, at = liste[-30:], liste[:-30]
    for k in at:  # eski kayıtların kopyalarını da temizle
        (GECMIS / f"{k['id']}.json").unlink(missing_ok=True)
        if k["tur"] == "is":
            shutil.rmtree(YEDEK / k["id"], ignore_errors=True)
    GECMIS_LISTE.write_text(json.dumps(tut, ensure_ascii=False, indent=1), encoding="utf-8")


def gecmis_ekle(tur, aciklama, kayit_id=None, onceki_durum=None):
    """tur: "portal" (onceki_durum = değişiklikten önceki veri) ya da "is" (ajan işi; dosya yedekleri kancada)."""
    kayit_id = kayit_id or uuid.uuid4().hex[:8]
    if tur == "portal":
        GECMIS.mkdir(parents=True, exist_ok=True)
        (GECMIS / f"{kayit_id}.json").write_text(json.dumps(onceki_durum, ensure_ascii=False), encoding="utf-8")
    liste = gecmis()
    liste.append({"id": kayit_id, "tur": tur, "aciklama": aciklama[:120], "zaman": simdi_metin(), "geri_alindi": False})
    _gecmis_yaz(liste)
    return kayit_id


def geri_al(kayit_id):
    """Döner: (portal değişti mi, Patron'a gösterilecek açıklama)."""
    liste = gecmis()
    k = next((k for k in liste if k["id"] == kayit_id), None)
    if not k:
        return False, "Bu kayıt artık geçmişte yok."
    if k["geri_alindi"]:
        return False, "Bu zaten geri alınmış."
    if k["tur"] == "portal":
        eski = json.loads((GECMIS / f"{kayit_id}.json").read_text(encoding="utf-8"))
        d = yukle()
        for alan in ("projeler", "isler", "hatirlatmalar", "akis"):
            d[alan] = eski.get(alan, [])
        kaydet(d)
        sonrakiler = sum(1 for x in liste[liste.index(k) + 1:] if x["tur"] == "portal" and not x["geri_alindi"])
        for x in liste[liste.index(k):]:  # bundan sonraki portal değişiklikleri de geri alınmış olur
            if x["tur"] == "portal":
                x["geri_alindi"] = True
        _gecmis_yaz(liste)
        ek = f" Sonrasındaki {sonrakiler} portal değişikliği de geri alındı." if sonrakiler else ""
        return True, f"Portal, \"{k['aciklama']}\" öncesindeki haline döndü.{ek}"
    # Ajan işi: kancanın yedeklerinden dosyaları eski haline getir
    dosya = YEDEK / kayit_id / "liste.json"
    kayitlar = json.loads(dosya.read_text(encoding="utf-8")) if dosya.exists() else []
    donen, silinen, komutlar, hatalar = 0, 0, [], []
    for r in reversed(kayitlar):
        try:
            if r["tur"] == "komut":
                komutlar.append(r["komut"])
            elif r["vardi"]:
                shutil.copy2(r["kopya"], r["yol"])
                donen += 1
            elif os.path.exists(r["yol"]):
                os.remove(r["yol"])
                silinen += 1
        except OSError as h:
            hatalar.append(f"{r.get('yol')}: {h}")
    k["geri_alindi"] = True
    _gecmis_yaz(liste)
    parcalar = []
    if donen:
        parcalar.append(f"{donen} dosya eski haline döndü")
    if silinen:
        parcalar.append(f"işin oluşturduğu {silinen} dosya silindi")
    metin = ("; ".join(parcalar) + ".") if parcalar else "Bu işte geri alınacak dosya değişikliği yoktu."
    if komutlar:
        metin += "\nŞu komutlar geri alınamaz, etkilerine bakmak gerekebilir:\n" + "\n".join(
            f"• {c[:150]}" for c in komutlar[::-1][:8])
    if hatalar:
        metin += "\nGeri alınamayanlar:\n" + "\n".join(f"• {h}" for h in hatalar[:5])
    return False, metin
