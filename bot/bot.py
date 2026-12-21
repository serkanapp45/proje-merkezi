"""SA Proje Asistanı: Telegram grubunu dinler, konuşmaları Claude ile analiz edip
portalı günceller ve hatırlatma gönderir.

Çalıştırmak için: baslat.bat
"""

import asyncio
import os
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
import tempfile
import threading
import json
import re
import copy
import logging
import socket
import subprocess
import sys
from datetime import timedelta
from pathlib import Path

import html
import uuid

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, ReactionTypeEmoji, Update
from telegram.constants import ChatType, ParseMode
from telegram.ext import (Application, CallbackQueryHandler, CommandHandler, ContextTypes, MessageHandler,
                          filters)

import ajan
import depo
from analiz import analiz_et

depo.VERI.mkdir(exist_ok=True)
logging.basicConfig(format="%(asctime)s %(levelname)s %(message)s", level=logging.INFO,
                    handlers=[logging.FileHandler(depo.KOK / "veri" / "bot.log", encoding="utf-8"),
                              *([logging.StreamHandler()] if sys.stderr else [])])  # arka planda konsol yok
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("apscheduler").setLevel(logging.WARNING)
log = logging.getLogger("bot")


def ayarlari_oku():
    ayar = {"CLAUDE_MODEL": "sonnet", "ANALIZ_DAKIKA": "10", "BEKLEME_SANIYE": "10",
            "PORTAL_URL": "https://serkanapp45.github.io/proje-merkezi/", "BILDIRIM": "acik"}
    for satir in (depo.KOK / ".env").read_text(encoding="utf-8").splitlines():
        if "=" in satir and not satir.lstrip().startswith("#"):
            anahtar, deger = satir.split("=", 1)
            ayar[anahtar.strip()] = deger.strip()
    return ayar


AYAR = ayarlari_oku()
kilit = asyncio.Lock()  # veri dosyasına aynı anda tek iş yazsın
is_sirasi = asyncio.Semaphore(2)  # aynı anda en fazla iki iş (ajan) çalışır
GORDUM = set()  # 👀 bırakılmış, cevap bekleyen mesajlar
SAHIP_ID = AYAR.get("SAHIP_ID", "").strip()  # Patron'un Telegram kimliği


def grup_id():
    return depo.yukle().get("ayarlar", {}).get("grup_id")


def bizim_grup(update: Update):
    return update.effective_chat and update.effective_chat.id == grup_id()


# ---------- Konular (forum grubu) ----------

_konu_adlari = {}  # konu kimliği -> adı (gruptan öğrenilenler)


def konu_adi_ogren(konu_id, ad):
    if konu_id and ad:
        _konu_adlari[konu_id] = ad


def konu_adi(d, konu_id):
    if not konu_id:
        return None
    p = next((p for p in d["projeler"] if p.get("konu_id") == konu_id), None)
    if p:
        return f"{p['ad']} (proje id {p['id']})"
    return _konu_adlari.get(konu_id) or d.get("ayarlar", {}).get("konular", {}).get(str(konu_id))


async def konu_acildi(update: Update, context: ContextTypes.DEFAULT_TYPE):
    m = update.effective_message
    konu_adi_ogren(m.message_thread_id, m.forum_topic_created.name)


async def konu_ac_yetkisi(bot, gid):
    try:
        sohbet = await bot.get_chat(gid)
        if not sohbet.is_forum:
            return False
        uye = await bot.get_chat_member(gid, bot.id)
        return uye.status == "creator" or bool(getattr(uye, "can_manage_topics", False))
    except Exception:
        log.exception("Konu yetkisi kontrol edilemedi")
        return False


async def konulari_ac(bot, gid, d, istekler):
    """Konusu olmayan projelere ve açıkça istenen konulara Telegram konusu açar.
    Döner: (portal özetine eklenecek satırlar, ayrıca gruba yazılacak uyarı ya da None). d yerinde güncellenir."""
    projeler = [p for p in d["projeler"] if not p.get("konu_id") and p.get("durum") != "tamamlandi"]
    if not projeler and not istekler:
        return [], None
    if not await konu_ac_yetkisi(bot, gid):
        ayar = d.setdefault("ayarlar", {})
        if ayar.get("konu_uyarisi") and not istekler:
            return [], None
        ayar["konu_uyarisi"] = True
        return [], ("Projelere ayrı konu (topic) açabilmem için beni grupta yönetici yapıp "
                    "\"Konuları yönet\" iznini vermeniz gerekiyor. İzni verince konuları kendim açarım.")
    ayar = d.setdefault("ayarlar", {})
    ayar.pop("konu_uyarisi", None)
    bildirim = []
    for p in projeler:
        try:
            k = await bot.create_forum_topic(gid, p["ad"][:128])
            p["konu_id"] = k.message_thread_id
            await bot.send_message(gid, f"📁 {p['ad']} projesinin konusu. Bu projeyle ilgili her şeyi burada konuşabilirsiniz.",
                                   message_thread_id=k.message_thread_id)
            bildirim.append(f"'{p['ad']}' için konu açıldı")
        except Exception:
            log.exception("Konu açılamadı: %s", p["ad"])
    for i in istekler:
        p = next((p for p in d["projeler"] if p["id"] == i.get("proje")), None)
        if p and p.get("konu_id"):
            continue
        try:
            k = await bot.create_forum_topic(gid, str(i.get("ad") or (p and p["ad"]) or "Yeni konu")[:128])
            if p:
                p["konu_id"] = k.message_thread_id
            else:
                d.setdefault("ayarlar", {}).setdefault("konular", {})[str(k.message_thread_id)] = k.name
            bildirim.append(f"'{k.name}' konusu açıldı")
        except Exception:
            log.exception("Konu açılamadı: %s", i)
    return bildirim, None


async def gonder(bot, gid, metin, konu_id=None, **ek):
    if ek.get("reply_to_message_id"):
        ek.setdefault("allow_sending_without_reply", True)  # yanıtlanan mesaj silinmişse yine gönder
    else:
        ek.pop("reply_to_message_id", None)
    try:
        return await bot.send_message(gid, metin, message_thread_id=konu_id, **ek)
    except Exception:
        if konu_id is None:
            raise
        return await bot.send_message(gid, metin, **ek)  # konu kapanmış/silinmişse genele yaz


# ---------- Mesaj toplama ----------

async def grup_tasindi(update: Update, context: ContextTypes.DEFAULT_TYPE):
    """Telegram normal grubu süper gruba çevirince grubun kimliği değişir."""
    m = update.effective_message
    if m.chat.id != grup_id() or not m.migrate_to_chat_id:
        return
    async with kilit:
        d = depo.yukle()
        d["ayarlar"]["grup_id"] = m.migrate_to_chat_id
        depo.kaydet(d)
    log.info("Grup süper gruba taşındı, yeni kimlik: %s", m.migrate_to_chat_id)


_whisper = None
_whisper_kilit = threading.Lock()


def _sesi_coz(yol):
    """Ses dosyasını 16 kHz mono sayı dizisine çevirir (faster-whisper'ın kendi çözücüsü yeni PyAV ile uyumsuz)."""
    import av
    import numpy as np
    parcalar = []
    with av.open(str(yol)) as kap:
        donusturucu = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=16000)
        for kare in kap.decode(audio=0):
            parcalar += [k.to_ndarray() for k in donusturucu.resample(kare)]
        parcalar += [k.to_ndarray() for k in donusturucu.resample(None)]
    if not parcalar:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(parcalar, axis=1).flatten().astype(np.float32) / 32768.0


def _whisper_yukle():
    """Ses modelini bir kez yükler (ilk yükleme ~40 sn; bot açılırken arka planda yapılır)."""
    global _whisper
    with _whisper_kilit:
        if _whisper is None:
            try:
                from faster_whisper import WhisperModel
                _whisper = WhisperModel(AYAR.get("WHISPER_MODEL", "small"), device="cpu", compute_type="int8")
                log.info("Ses modeli hazır")
            except Exception:
                log.exception("Ses modeli yüklenemedi")
    return _whisper


def sesi_yaziya_cevir(yol):
    """Sesli mesajı bu bilgisayarda (ücretsiz, çevrimdışı) Türkçe yazıya çevirir."""
    model = _whisper_yukle()
    with _whisper_kilit:
        parcalar, _ = model.transcribe(_sesi_coz(yol), language="tr", vad_filter=True, beam_size=5)
        return " ".join(p.text.strip() for p in parcalar).strip()


async def ses_metni(bot, m):
    ses = m.voice or m.video_note or m.audio
    GORDUM.add(m.message_id)  # cevap verilince 👀 kalkar
    await tepki(bot, m.chat.id, m.message_id, "👀")
    await yaziyor(bot, m.chat.id, m.message_thread_id if m.is_topic_message else None)
    with tempfile.TemporaryDirectory() as klasor:
        yol = Path(klasor) / "ses.ogg"
        try:
            await (await ses.get_file()).download_to_drive(yol)
            yazi = await asyncio.to_thread(sesi_yaziya_cevir, yol)
        except Exception:
            log.exception("Sesli mesaj yazıya çevrilemedi")
            return "[sesli mesaj gönderdi; yazıya çevrilemedi]"
    log.info("Sesli mesaj çevrildi (%d sn): %s", getattr(ses, "duration", 0) or 0, yazi[:80])
    return f"[sesli mesaj] {yazi}" if yazi else "[sesli mesaj gönderdi; konuşma anlaşılamadı]"


async def mesaj_al(update: Update, context: ContextTypes.DEFAULT_TYPE):
    m = update.effective_message
    if not bizim_grup(update) or not m or not update.effective_user or update.effective_user.is_bot:
        return
    kisi = update.effective_user
    dosya_adi = None
    if m.document:
        dosya_adi = m.document.file_name
    elif m.photo:
        dosya_adi = f"fotograf-{m.message_id}.jpg"
    elif m.video:
        dosya_adi = m.video.file_name or f"video-{m.message_id}.mp4"
    metin = m.text or m.caption or ""
    if m.voice or m.video_note or (m.audio and not metin):
        metin = await ses_metni(context.bot, m)
    if dosya_adi:
        metin = f"[dosya paylaştı: {dosya_adi}] {metin}".strip()
    if not metin:
        return
    konu_id = m.message_thread_id if m.is_topic_message else None
    yanit = None
    r = m.reply_to_message
    if r and r.forum_topic_created:
        # Konudaki her mesaj teknik olarak konunun açılış mesajına yanıttır; konunun adını buradan öğreniriz.
        konu_adi_ogren(konu_id, r.forum_topic_created.name)
    elif r:
        yanit = f"{r.from_user.full_name if r.from_user else '?'}: {(r.text or r.caption or '')[:200]}"
    # Süper gruplarda mesaj linki yalnızca grup üyelerine açılır.
    link = f"https://t.me/c/{str(m.chat.id).removeprefix('-100')}/{m.message_id}" if dosya_adi else None

    async with kilit:
        d = depo.yukle()
        depo.kisi_guncelle(d, str(kisi.id), kisi.full_name, kisi.username)
        depo.kaydet(d)
        depo.mesaj_kaydet(tg_id=m.message_id, kisi=str(kisi.id), ad=kisi.full_name, metin=metin,
                          zaman=m.date.astimezone(depo.TR).strftime("%Y-%m-%dT%H:%M:%S"),
                          yanit=yanit, dosya_adi=dosya_adi, link=link,
                          konu_id=konu_id, konu_adi=konu_adi(d, konu_id))

    # Her mesajdan sonra kısa bir süre beklenir; o arada yeni mesaj gelirse süre baştan başlar.
    # Böylece art arda yazılan mesajlar tek seferde analiz edilir.
    # Köle'ye doğrudan seslenildiyse (adı, @etiketi ya da onun mesajına yanıt) neredeyse beklemeden cevap verilir.
    hitap = (patron_mu(kisi.id)  # Patron'un her mesajı Köle'ye sayılır
             or re.search(r"\bk[öo]le", metin, re.IGNORECASE) is not None
             or f"@{context.bot.username}".lower() in metin.lower()
             or bool(r and r.from_user and r.from_user.id == context.bot.id))
    bekleme = int(AYAR.get("HIZLI_BEKLEME_SANIYE", "2")) if hitap else int(AYAR["BEKLEME_SANIYE"])
    if hitap:
        GORDUM.add(m.message_id)
        await tepki(context.bot, m.chat.id, m.message_id, "👀")  # "gördüm, bakıyorum"
        await yaziyor(context.bot, m.chat.id, konu_id)
    for is_ in context.job_queue.get_jobs_by_name("mesaj-sonrasi-analiz"):
        is_.schedule_removal()
    context.job_queue.run_once(analiz_zamanlayici, bekleme, name="mesaj-sonrasi-analiz")


async def yaziyor(bot, gid, konu_id):
    try:
        await bot.send_chat_action(gid, "typing", message_thread_id=konu_id)
    except Exception:
        pass


async def yaziyor_dongusu(bot, gid, konu_id):
    """Analiz sürerken grupta "Köle yazıyor…" görünsün (Telegram göstergeyi 5 sn tutar)."""
    while True:
        await yaziyor(bot, gid, konu_id)
        await asyncio.sleep(4.5)


# ---------- Analiz ----------

async def analiz(context: ContextTypes.DEFAULT_TYPE, bos_ise_soyle=False):
    """Yeni mesajları analiz eder. bos_ise_soyle: /analiz ile istendiyse sonuç yoksa da gruba yazar."""
    gid = grup_id()
    async with kilit:
        yeni = depo.islenmemis_mesajlar()
        if not yeni or not gid:
            if bos_ise_soyle:
                await context.bot.send_message(gid, "Analiz edilecek yeni mesaj yok.")
            return
        d = depo.yukle()
        log.info("%d yeni mesaj analiz ediliyor", len(yeni))
        yetki = await konu_ac_yetkisi(context.bot, gid)
        gosterge = asyncio.create_task(yaziyor_dongusu(context.bot, gid, yeni[-1].get("konu_id")))
        try:
            yanit = await asyncio.to_thread(analiz_et, d, yeni, depo.onceki_mesajlar(), AYAR["CLAUDE_MODEL"],
                                            context.bot.username, yetki, SAHIP_ID)
        except Exception:
            gosterge.cancel()
            log.exception("Analiz başarısız; mesajlar bir sonraki turda tekrar denenecek")
            if bos_ise_soyle:
                await context.bot.send_message(gid, "⚠️ Analiz şu an yapılamadı, birazdan tekrar denenecek.")
            return
        gosterge.cancel()
        konu_istekleri = [i for i in yanit["islemler"] if i.get("islem") == "konu_ac"]
        islemler = [i for i in yanit["islemler"] if i.get("islem") != "konu_ac"]
        onceki_d = copy.deepcopy(d)
        hatalar = depo.islemleri_uygula(d, islemler)
        for h in hatalar:
            log.warning("Uygulanamayan işlem: %s", h)
        if len(islemler) > len(hatalar):
            depo.gecmis_ekle("portal", "; ".join(yanit["ozet"]) or "Portal değişikliği", onceki_durum=onceki_d)
        konu_bildirim, konu_uyari = await konulari_ac(context.bot, gid, d, konu_istekleri)
        zaman = depo.simdi_metin()
        d["akis"] = [{**a, "zaman": zaman} for a in yanit["akis"]] + d["akis"]
        depo.kaydet(d)
        depo.islendi_isaretle(yeni[-1]["no"])
        log.info("%d işlem uygulandı", len(islemler) - len(hatalar) + len(konu_istekleri))
        if islemler or konu_bildirim:
            hata = await asyncio.to_thread(depo.portala_aktar, d)
            if hata:
                log.error("Portal GitHub'a gönderilemedi: %s", hata)

    # Cevap, son mesajın yazıldığı konuya gider.
    konu = yeni[-1].get("konu_id")
    ozet = yanit["ozet"] + konu_bildirim
    if bos_ise_soyle and not ozet and not yanit["gruba_mesaj"]:
        await gonder(context.bot, gid, f"{len(yeni)} yeni mesaja baktım, portala işlenecek bir şey bulamadım.", konu)
    if ozet and AYAR["BILDIRIM"] == "acik":
        await gonder(context.bot, gid, "📝 Portala işledim:\n" + "\n".join(f"• {o}" for o in ozet), konu,
                     disable_notification=True)
    if yanit["gruba_mesaj"]:
        await gonder(context.bot, gid, "🤖 " + yanit["gruba_mesaj"], konu)
    if konu_uyari:
        await gonder(context.bot, gid, "ℹ️ " + konu_uyari, konu)
    tg_kimlik = {m["no"]: m["tg_id"] for m in yeni}
    is_mesajlari = {tg_kimlik.get(t.get("mesaj")) for t in yanit["talepler"] if isinstance(t, dict)}
    for m in yeni:  # cevaplandı: 👀 kalksın (iş başlatan mesajlarda iş bitene kadar kalır)
        if m["tg_id"] in GORDUM:
            GORDUM.discard(m["tg_id"])
            if m["tg_id"] not in is_mesajlari:
                await tepki(context.bot, gid, m["tg_id"], None)
    for t in yanit["talepler"]:
        if isinstance(t, dict) and t.get("istek"):
            await talep_al(context.bot, gid, t, d, tg_kimlik.get(t.get("mesaj")), konu)


# ---------- Talepler: ajan işleri ve Patron onayı ----------

def _parcala(metin, boy=3900):
    """Telegram mesajı 4096 karakterle sınırlı; uzun metni paragraf sınırlarından böler."""
    parcalar = []
    while len(metin) > boy:
        kes = metin.rfind("\n", 0, boy)
        kes = kes if kes > boy // 2 else boy
        parcalar.append(metin[:kes])
        metin = metin[kes:].lstrip()
    return parcalar + [metin]


def patron_mu(kisi_id):
    return bool(SAHIP_ID) and str(kisi_id) == SAHIP_ID


async def tepki(bot, gid, mesaj_id, emoji):
    if not mesaj_id:
        return
    try:
        await bot.set_message_reaction(gid, mesaj_id, [ReactionTypeEmoji(emoji)] if emoji else [])
    except Exception:
        log.debug("Tepki bırakılamadı", exc_info=True)


async def talep_al(bot, gid, t, d, mesaj_id, konu):
    """Patron'un talebi ve diğerlerinin küçük talepleri hemen; kritik talepler Patron'a onaya gider."""
    kisi = str(t.get("kisi") or "")
    isteyen = "Patron" if patron_mu(kisi) else _ad(d, kisi)
    if patron_mu(kisi) or t.get("seviye") != "kritik":
        mod = "sahip" if patron_mu(kisi) else "ekip"
        asyncio.create_task(is_yap(bot, gid, t["istek"], mod, isteyen, mesaj_id, konu))
        return
    if not SAHIP_ID:
        await gonder(bot, gid, "Bu iş onay gerektiriyor ama Patron henüz tanımlı değil.", konu)
        return
    onay_id = uuid.uuid4().hex[:8]
    async with kilit:
        dd = depo.yukle()
        dd.setdefault("ayarlar", {}).setdefault("onay_bekleyen", {})[onay_id] = {
            "istek": t["istek"], "kisi": kisi, "isteyen": isteyen, "neden": t.get("neden", ""),
            "islemler": t.get("islemler") or [], "mesaj_id": mesaj_id, "konu": konu, "zaman": depo.simdi_metin()}
        depo.kaydet(dd)
    metin = (f"⏳ <b>Patron'un onayını bekliyor</b>\n{html.escape(isteyen)} şunu istiyor: {html.escape(t['istek'][:600])}\n"
             + (f"Neden onay gerekiyor: {html.escape(t.get('neden', ''))}\n" if t.get("neden") else "")
             + f'<a href="tg://user?id={SAHIP_ID}">Patron</a>, onaylıyor musun?')
    dugmeler = InlineKeyboardMarkup([[InlineKeyboardButton("✅ Onayla", callback_data=f"onay:{onay_id}:evet"),
                                      InlineKeyboardButton("❌ Reddet", callback_data=f"onay:{onay_id}:hayir")]])
    await gonder(bot, gid, metin, konu, parse_mode=ParseMode.HTML, reply_markup=dugmeler, reply_to_message_id=mesaj_id)


async def onay_cevabi(update: Update, context: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    _, onay_id, karar = (q.data or "::").split(":", 2)
    if not patron_mu(q.from_user.id):
        await q.answer("Bu kararı yalnızca Patron verebilir.", show_alert=True)
        return
    async with kilit:
        d = depo.yukle()
        bekleyen = d.get("ayarlar", {}).get("onay_bekleyen", {}).pop(onay_id, None)
        if bekleyen and karar == "evet" and bekleyen["islemler"]:
            depo.gecmis_ekle("portal", "Onaylı talep: " + bekleyen["istek"][:80], onceki_durum=copy.deepcopy(d))
            for h in depo.islemleri_uygula(d, bekleyen["islemler"]):
                log.warning("Onaylı işlem uygulanamadı: %s", h)
        depo.kaydet(d)
    if not bekleyen:
        await q.answer("Bu talep zaten sonuçlanmış.")
        await q.edit_message_reply_markup(None)
        return
    onay = karar == "evet"
    await q.answer("Onaylandı ✅" if onay else "Reddedildi")
    await q.edit_message_text(q.message.text_html + ("\n→ <b>Onaylandı ✅</b>" if onay else "\n→ <b>Reddedildi ❌</b>"),
                              parse_mode=ParseMode.HTML)
    gid, konu = grup_id(), bekleyen["konu"]
    if not onay:
        await gonder(context.bot, gid, f"{bekleyen['isteyen']}, Patron bu talebi onaylamadı.", konu,
                     reply_to_message_id=bekleyen["mesaj_id"])
        return
    if bekleyen["islemler"]:
        hata = await asyncio.to_thread(depo.portala_aktar, depo.yukle())
        if hata:
            log.error("Portal GitHub'a gönderilemedi: %s", hata)
    istek = bekleyen["istek"] + "\n(Bu talep Patron tarafından onaylandı.)"
    if bekleyen["islemler"]:
        istek += "\n(Portal değişiklikleri bot tarafından zaten uygulandı; sadece sonucu kısaca bildir.)"
    asyncio.create_task(is_yap(context.bot, gid, istek, "sahip", bekleyen["isteyen"], bekleyen["mesaj_id"], konu))


IS_DEFTERI = depo.VERI / "calisan_isler.json"  # bot yeniden başlarsa yarıda kalan işleri bildirmek için


def _defter(degistir=None):
    try:
        d = json.loads(IS_DEFTERI.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        d = {}
    if degistir:
        degistir(d)
        IS_DEFTERI.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    return d


def yetim_isleri_kapat():
    """Bot beklenmedik kapanınca Köle işleri (claude.exe) arkada yaşamaya devam edebilir; açılışta onları kapatır."""
    komut = ("Get-CimInstance Win32_Process -Filter \"Name='claude.exe'\" | Where-Object { $_.CommandLine -like "
             "'*append-system-prompt*' -and $_.CommandLine -like '*Telegram grubundaki asistan*' } | "
             "ForEach-Object { taskkill /T /F /PID $_.ProcessId; $_.ProcessId }")
    try:
        sonuc = subprocess.run(["powershell", "-NoProfile", "-Command", komut], capture_output=True, text=True,
                               timeout=60, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if sonuc.stdout.strip():
            log.warning("Arkada kalan Köle işleri kapatıldı: %s", sonuc.stdout.strip()[:200])
    except Exception:
        log.exception("Arkada kalan işler kontrol edilemedi")


async def yarim_isleri_bildir(uygulama):
    """Bot kapanırken yarıda kalan işler: 👀'yi kaldır, Patron'a haber ver."""
    threading.Thread(target=_whisper_yukle, daemon=True).start()
    yetim_isleri_kapat()
    yarim = _defter()
    if not yarim:
        return
    _defter(lambda d: d.clear())
    gid = grup_id()
    for is_id, k in yarim.items():
        await tepki(uygulama.bot, gid, k.get("mesaj_id"), None)
        try:
            await gonder(uygulama.bot, gid,
                         f"⚠️ Yeniden başlatıldığım için şu iş yarıda kaldı: {k['istek'][:300]}\n"
                         "O ana kadar yaptığı değişiklikler /gerial listesinde. Tekrar yapmamı ister misin, Patron?",
                         k.get("konu"), reply_to_message_id=k.get("mesaj_id"))
        except Exception:
            log.exception("Yarım iş bildirilemedi")


async def is_yap(bot, gid, istek, mod, isteyen, mesaj_id, konu):
    """Ajanı arka planda çalıştırır; analiz kilidini tutmaz. Çalışırken mesajda 👀 durur."""
    await tepki(bot, gid, mesaj_id, "👀")
    is_id = depo.gecmis_ekle("is", f"{isteyen}: {istek}")
    _defter(lambda d: d.__setitem__(is_id, {"istek": istek, "isteyen": isteyen, "mesaj_id": mesaj_id, "konu": konu}))
    try:
        await _is_yap(bot, gid, istek, mod, isteyen, mesaj_id, konu, is_id)
    finally:
        _defter(lambda d: d.pop(is_id, None))


async def _is_yap(bot, gid, istek, mod, isteyen, mesaj_id, konu, is_id):
    async with is_sirasi:
        log.info("İş başladı (%s, %s): %s", mod, isteyen, istek[:120])
        onceki = "\n".join(f"{m['ad']}: {m['metin'][:300]}" for m in depo.onceki_mesajlar(8))
        try:
            metin, dosyalar = await asyncio.to_thread(ajan.calistir, istek, mod, isteyen, depo.yukle(),
                                                      AYAR.get("AJAN_MODEL", "opus"), onceki, is_id)
        except ajan.Durduruldu:
            log.info("İş Patron tarafından durduruldu")
            await tepki(bot, gid, mesaj_id, None)
            await gonder(bot, gid, "⏹ Bu işi durdurdum. Yaptığı değişiklikleri /gerial ile geri alabilirsin, Patron.",
                         konu, reply_to_message_id=mesaj_id)
            return
        except Exception:
            log.exception("İş başarısız")
            await tepki(bot, gid, mesaj_id, None)
            await gonder(bot, gid, "⚠️ Bu işi tamamlayamadım, biraz sonra tekrar ister misiniz?", konu,
                         reply_to_message_id=mesaj_id)
            return
    log.info("İş bitti (%d karakter, %d dosya)", len(metin), len(dosyalar))
    tasarim = depo.tasarim_dosyalari(is_id)
    if tasarim:
        async with kilit:
            hata = await asyncio.to_thread(depo.tasarimi_yayinla, tasarim, istek.splitlines()[0])
        if hata:
            log.error("Portal revizyonu gönderilemedi: %s", hata)
            metin += "\n\n⚠️ Portal dosyaları değişti ama siteye gönderilemedi; Patron'a haber verin."
        else:
            metin += (f"\n\n🌐 Portal 1-2 dakika içinde güncellenir: {AYAR['PORTAL_URL']}\n"
                      "Beğenmezsen /gerial ile geri alabilirsin.")
    await tepki(bot, gid, mesaj_id, None)
    depo.bot_mesaji_kaydet(f"[iş sonucu, {isteyen} için] {metin}", konu)
    for i, parca in enumerate(_parcala(metin or "Tamamlandı.")):
        await gonder(bot, gid, parca, konu, disable_web_page_preview=True,
                     reply_to_message_id=mesaj_id if i == 0 else None)
    for yol in dosyalar:
        try:
            with open(yol, "rb") as f:
                await bot.send_document(gid, f, filename=yol.name, message_thread_id=konu)
        except Exception:
            log.exception("Dosya gönderilemedi: %s", yol)


async def analiz_zamanlayici(context: ContextTypes.DEFAULT_TYPE):
    await analiz(context)


# ---------- Hatırlatma ve günlük özet ----------

def _ad(d, kisi_id):
    k = next((k for k in d["kisiler"] if k["id"] == kisi_id), None)
    return k["ad"] if k else (kisi_id or "Sahipsiz")


async def hatirlatma_kontrol(context: ContextTypes.DEFAULT_TYPE):
    gid = grup_id()
    if not gid:
        return
    simdi = depo.simdi_metin()
    gonderilecek = []
    async with kilit:
        d = depo.yukle()
        for h in d["hatirlatmalar"]:
            if not h.get("gonderildi") and h["zaman"] <= simdi:
                h["gonderildi"] = True
                gonderilecek.append(h)
        if gonderilecek:
            depo.kaydet(d)
    for h in gonderilecek:
        kime = f" ({_ad(d, h['kisi'])})" if h.get("kisi") else ""
        p = next((p for p in d["projeler"] if p["id"] == h.get("proje")), None)
        await gonder(context.bot, gid, f"🔔 Hatırlatma{kime}: {h['metin']}", p and p.get("konu_id"))


def durum_metni(d, sadece=None):
    bugun = depo.simdi().strftime("%Y-%m-%d")
    yarin = (depo.simdi() + timedelta(days=1)).strftime("%Y-%m-%d")
    acik = [g for g in depo.tum_gorevler(d) if g.get("durum") != "tamamlandi"
            and (sadece is None or g.get("sorumlu") == sadece)]
    gruplar = [("⏰ Geciken", [g for g in acik if g.get("bitis") and g["bitis"] < bugun]),
               ("📌 Bugün", [g for g in acik if g.get("bitis") == bugun]),
               ("🗓 Yarın", [g for g in acik if g.get("bitis") == yarin])]
    satirlar = []
    for baslik, liste in gruplar:
        if liste:
            satirlar.append(f"\n{baslik}")
            satirlar += [f"• {g['baslik']} — {_ad(d, g.get('sorumlu'))}" for g in liste]
    return satirlar, len(acik)



# ---------- Komutlar ----------

async def kur(update: Update, context: ContextTypes.DEFAULT_TYPE):
    chat = update.effective_chat
    if chat.type not in (ChatType.GROUP, ChatType.SUPERGROUP):
        await update.message.reply_text("Bu komutu ekibin Telegram grubunda yazın.")
        return
    async with kilit:
        d = depo.yukle()
        mevcut = d.setdefault("ayarlar", {}).get("grup_id")
        if mevcut and mevcut != chat.id:
            await update.message.reply_text("Bu bot başka bir gruba bağlı.")
            return
        d["ayarlar"]["grup_id"] = chat.id
        depo.kaydet(d)
    log.info("Grup bağlandı: %s (%s)", chat.title, chat.id)
    await update.message.reply_text(
        "✅ Bu grup bağlandı. Bundan sonra konuşmalarınızı takip edip görevleri, tarihleri ve "
        f"projeleri portala işleyeceğim. Benimle ayrıca konuşmanıza gerek yok.\n\nPortal: {AYAR['PORTAL_URL']}\n"
        "Komutlar için /yardim")


async def yardim(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await update.message.reply_text(
        "Ben Köle. Grubu takip ederim; siz normal konuşun, ben görevleri, tarihleri ve projeleri yakalayıp "
        "portala işlerim. Bana doğrudan iş de verebilirsiniz: \"Köle, şunu proje olarak gir\", "
        "\"Köle, Mert'e cuma teslim afiş görevi ekle\", \"Köle, yarın 10'da toplantıyı hatırlat\".\n"
        "Her yeni projeye grupta kendi konusunu açarım (yönetici izni gerekir).\n"
        "Araştırma, metin, plan, belge gibi işleri de yaparım; kritik işler (para, dışarıya gönderim, "
        "bilgisayarda değişiklik) Patron'un onayından sonra yapılır.\n\n"
        "/durum — geciken ve yaklaşan işler\n"
        "/gorevlerim — bana atanmış açık işler\n"
        "/analiz — beklemeden şimdi analiz et\n"
        "/dur — çalışan işleri durdur (Patron)\n"
        "/gerial — son değişiklikleri geri al (Patron)\n"
        "/portal — portal adresi")


async def portal(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await update.message.reply_text(AYAR["PORTAL_URL"])


async def durum(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not bizim_grup(update):
        return
    satirlar, acik = durum_metni(depo.yukle())
    await update.message.reply_text(("Durum:" + "\n".join(satirlar) if satirlar else "Geciken ya da yaklaşan iş yok 👍")
                                    + f"\n\nToplam açık görev: {acik}")


async def gorevlerim(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not bizim_grup(update):
        return
    d = depo.yukle()
    benim = [g for g in depo.tum_gorevler(d) if g.get("sorumlu") == str(update.effective_user.id)
             and g.get("durum") != "tamamlandi"]
    benim.sort(key=lambda g: g.get("bitis") or "9999")
    if not benim:
        await update.message.reply_text("Üzerinde açık görev yok 🎉")
        return
    await update.message.reply_text("Açık görevlerin:\n" + "\n".join(
        f"• {g['baslik']}" + (f" ({g['bitis'][8:10]}.{g['bitis'][5:7]})" if g.get("bitis") else "") for g in benim))


async def dur(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not bizim_grup(update):
        return
    if not patron_mu(update.effective_user.id):
        await update.message.reply_text("Bu komutu yalnızca Patron kullanabilir.")
        return
    sayi = ajan.durdur_hepsi()
    log.info("/dur: %d iş durduruldu", sayi)
    await update.message.reply_text(f"⏹ {sayi} işi durduruyorum, Patron." if sayi else "Şu an çalışan bir iş yok, Patron.")


def _gerial_dugmeleri():
    son = [k for k in depo.gecmis() if not k["geri_alindi"]][-6:][::-1]
    if not son:
        return None, "Geri alınacak bir şey yok, Patron."
    satirlar, dugmeler = [], []
    for n, k in enumerate(son, 1):
        tur = "📝 Portal" if k["tur"] == "portal" else "🛠 İş"
        satirlar.append(f"{n}. {tur} · {k['zaman'][11:16]} · {k['aciklama']}")
        dugmeler.append([InlineKeyboardButton(f"↩️ {n}. adımı geri al", callback_data=f"gerial:{k['id']}")])
    dugmeler.append([InlineKeyboardButton("Vazgeç", callback_data="gerial:vazgec")])
    metin = ("Neyi geri alayım, Patron? (en yeni üstte)\n" + "\n".join(satirlar)
             + "\n\nNot: bir portal adımını geri almak, ondan sonraki portal değişikliklerini de geri alır.")
    return InlineKeyboardMarkup(dugmeler), metin


async def gerial(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not bizim_grup(update):
        return
    if not patron_mu(update.effective_user.id):
        await update.message.reply_text("Bu komutu yalnızca Patron kullanabilir.")
        return
    dugmeler, metin = _gerial_dugmeleri()
    await update.message.reply_text(metin, reply_markup=dugmeler)


async def gerial_cevabi(update: Update, context: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    if not patron_mu(q.from_user.id):
        await q.answer("Bunu yalnızca Patron yapabilir.", show_alert=True)
        return
    kayit_id = q.data.split(":", 1)[1]
    if kayit_id == "vazgec":
        await q.answer()
        await q.edit_message_text("Vazgeçildi.")
        return
    await q.answer("Geri alıyorum…")
    async with kilit:
        tasarim = depo.tasarim_dosyalari(kayit_id)
        portal_degisti, metin = await asyncio.to_thread(depo.geri_al, kayit_id)
        if tasarim and await asyncio.to_thread(depo.tasarimi_yayinla, tasarim, "geri alındı"):
            metin += "\n⚠️ Portal tasarımı geri yüklendi ama siteye gönderilemedi."
        elif tasarim:
            metin += "\nPortal tasarımı eski haline döndü; 1-2 dakika içinde sitede görünür."
    if portal_degisti:
        hata = await asyncio.to_thread(depo.portala_aktar, depo.yukle())
        if hata:
            log.error("Portal GitHub'a gönderilemedi: %s", hata)
            metin += "\n⚠️ Portal sitesine gönderilemedi, birazdan tekrar denenecek."
    log.info("/gerial %s: %s", kayit_id, metin[:120])
    await q.edit_message_text("↩️ " + metin)


async def analiz_komutu(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not bizim_grup(update):
        return
    await update.message.reply_text("🔍 Analiz ediyorum…", disable_notification=True)
    await analiz(context, bos_ise_soyle=True)


def tek_kopya_kilidi():
    """Aynı anda iki bot çalışırsa Telegram ikisine de hata verir; ikinci kopya hemen kapanır."""
    kilit_soket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        kilit_soket.bind(("127.0.0.1", 47613))
    except OSError:
        log.info("Bot zaten çalışıyor; bu kopya kapanıyor.")
        print("Bot zaten arka planda calisiyor. Bu pencereyi kapatabilirsiniz.")
        sys.exit(0)
    return kilit_soket


def main():
    _kilit = tek_kopya_kilidi()  # noqa: F841 (program boyunca açık kalmalı)
    uygulama = Application.builder().token(AYAR["TELEGRAM_BOT_TOKEN"]).post_init(yarim_isleri_bildir).build()
    uygulama.add_handler(CommandHandler(["kur", "start"], kur))
    uygulama.add_handler(CommandHandler(["yardim", "help"], yardim))
    uygulama.add_handler(CommandHandler("portal", portal))
    uygulama.add_handler(CommandHandler("durum", durum))
    uygulama.add_handler(CommandHandler("gorevlerim", gorevlerim))
    uygulama.add_handler(CommandHandler("analiz", analiz_komutu))
    uygulama.add_handler(CommandHandler("dur", dur))
    uygulama.add_handler(CommandHandler("gerial", gerial))
    uygulama.add_handler(CallbackQueryHandler(onay_cevabi, pattern=r"^onay:"))
    uygulama.add_handler(CallbackQueryHandler(gerial_cevabi, pattern=r"^gerial:"))
    uygulama.add_handler(MessageHandler(filters.StatusUpdate.MIGRATE, grup_tasindi))
    uygulama.add_handler(MessageHandler(filters.StatusUpdate.FORUM_TOPIC_CREATED, konu_acildi))
    uygulama.add_handler(MessageHandler(~filters.COMMAND & filters.ChatType.GROUPS, mesaj_al))

    is_kuyrugu = uygulama.job_queue
    is_kuyrugu.run_repeating(analiz_zamanlayici, interval=int(AYAR["ANALIZ_DAKIKA"]) * 60, first=30)
    is_kuyrugu.run_repeating(hatirlatma_kontrol, interval=60, first=10)

    log.info("Bot çalışıyor. Durdurmak için bu pencereyi kapatın.")
    uygulama.run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
