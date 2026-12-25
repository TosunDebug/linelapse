# linelapse

[![CI](https://github.com/TosunDebug/linelapse/actions/workflows/ci.yml/badge.svg)](https://github.com/TosunDebug/linelapse/actions/workflows/ci.yml)
[![Lisans: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Bir dosyanın git geçmişini tarayıcıda oynatır ve hangi satırların yapay zekâ ajanı imzalı commit'lerden geldiğini gösterir.

[English](README.md) | Türkçe

![linelapse bir Python dosyasının geçmişini oynatıyor](docs/demo.gif)

```sh
npx github:TosunDebug/linelapse dosya/yolu
```

Node 20 veya üstü ile PATH'te `git` gerekir. Deponun içinde çalıştırın ya da `--repo <klasör>` verin.

> **Windows'ta güvenmediğiniz depolar:** `npx` komutunu bu depoların içinde çalıştırmayın. npm komutları `cmd.exe` ile başlatır, o da önce bulunulan klasöre bakar. Depoya konmuş bir `node.cmd` veya `linelapse.cmd`, linelapse'ten önce çalışır. Komutu başka bir klasörden verin: `npx github:TosunDebug/linelapse dosya/yolu --repo <klasör>`.

[Canlı demo](https://tosundebug.github.io/linelapse/)

## Ekranda ne var

- Dosya, commit commit hareket eder. Yeniden adlandırmalar izlenir.
- O anki commit: başlık, yazar, tarih, eklenen ve silinen satır sayısı, kısa hash (`origin` GitHub, GitLab veya Bitbucket ise bağlantı olur).
- Altta zaman çizelgesi: her sütun bir commit, her iplik bir satır. Sürükleyerek geçmişte gezebilirsiniz.
- Satırlar **Agent or not** (ajan mı), **Author** (yazar) veya **Age** (yaş) seçeneğine göre renklenir. Arayüz İngilizcedir.

Bir satıra tıklayınca o satırın bütün hayatı açılır: kim yazdı, her düzenleme ve kim sildi. İpliği zaman çizelgesinde de çizilir. Kapatmak için satıra tekrar tıklayın veya Esc'e basın.

Sayfa adresine `#<commit hash>` (en az 4 karakter) eklerseniz sayfa o commit'te açılır.

### Klavye

| Tuş | İşlev |
| --- | --- |
| Boşluk | Oynat veya duraklat (odak bir düğmede, bağlantıda ya da renk seçeneğinde değilken) |
| Sol / Sağ | Önceki / sonraki commit |
| Home / End | İlk / son commit |
| Enter | Kod alanı odaktayken bir satırın geçmişini aç |
| Yukarı / Aşağı | Satır açıkken üstteki veya alttaki satıra geç |
| Esc | Satır geçmişini kapat |

## Seçenekler

| Seçenek | Etkisi |
| --- | --- |
| `--repo <dir>` | Okunacak depo; dosya yolu buna göre verilir |
| `--rev <rev>` | Bu revizyonda bitir (varsayılan: `HEAD`) |
| `--since <date>` | Yalnız bu tarihten sonraki commit'ler |
| `--max <n>` | En çok n commit, en yeniler tutulur (varsayılan: 300) |
| `--html [path]` | Sunucu açmak yerine tek bir HTML dosyası yaz (varsayılan ad: `<dosya adı>.linelapse.html`) |
| `--force` | `--html` var olan dosyanın üzerine yazabilsin |
| `--json` | Veriyi standart çıktıya yaz |
| `--port <n>` | Sunucu portu (varsayılan: rastgele) |
| `--no-open` | Tarayıcıyı açma |
| `--redact-authors` | Yazar adlarını "Author N" yap |
| `--help`, `--version` | Yardım veya sürüm |

`--html` veya `--json` verilmezse linelapse sayfayı Ctrl+C'ye basana kadar sunar.

## Tek HTML dosyası olarak paylaşma

```sh
npx github:TosunDebug/linelapse src/app.js --html app-gecmisi.html
```

Sayfa sunucu olmadan, çevrimdışı açılır.

**Paylaşmadan önce okuyun.** Dosya, oynatılan aralıktaki **bütün eski sürümlerin** kaynak kodunu içerir; çoktan silinmiş satırlar da buna dahildir. Bir kez commit edilip sonra silinen bir parola veya token dosyanın içindedir. Commit mesajları, yazar adları, tarihler, deponun adı ve GitHub, GitLab, Bitbucket için uzak depo adresi de içindedir. `--json` çıktısı aynı veriyi taşır.

`--redact-authors` yalnız yazar adlarını değiştirir. Commit mesajlarında veya kodun içinde geçen adlar ve geri kalan her şey olduğu gibi kalır. Commit mesajlarındaki e-posta adresleri `[email]` olur; kodun içindekiler değişmez.

## "Agent or not" nasıl karar verir

Bir commit yalnız açık bir iz taşıyorsa ajana yazılır:

- ajanın kendi adresini taşıyan `Co-authored-by` satırı,
- commit yazarı olarak ajanın kendi adresi veya bot hesabı,
- aider'ın yazar adına eklediği `(aider)`,
- `Generated with [Claude Code]` veya `Amp-Thread-ID` gibi bir alt bilgi satırı.

Tanınanlar: Claude, Codex, Copilot, Cursor, Gemini, Jules, Devin, Aider, Amp, opencode.

Sınırlar:

- "No agent trace" (ajan izi yok), kodu bir insanın yazdığı anlamına **gelmez**. Birçok araç iz bırakmaz; izler kapatılabilir veya silinebilir.
- Karar commit düzeyindedir. Ajan imzalı bir commit'in eklediği veya değiştirdiği bütün satırlar, insanın elle yazdıkları dahil, ajanın sayılır.
- Eski geçmiş kesildiğinde (`--max`, `--since`, sığ klon) o sırada var olan satırları kimin yazdığı bilinemez. Sayfa bunları gri renkte "Older than this film" olarak gösterir; `--json` çıktısında `truncated: true` yer alır ve bu satırlar ilk commit'e yazılır.

Stil analizi veya tahmin yoktur.

## Gizlilik

linelapse yerel deponuzu `git` ile okur ve ağ isteği yapmaz. Sunucu yalnız `127.0.0.1` adresini dinler; sayfa ağ bağlantılarını Content Security Policy ile engeller. Commit ve pull request bağlantıları yalnız siz tıklayınca açılır. (`npx` linelapse'i GitHub'dan indirir.)

## Claude Code'da kullanım

```
/plugin marketplace add TosunDebug/linelapse
/plugin install linelapse@tosundebug
```

Sonra örneğin "src/app.js nasıl evrildi?" veya "burada hangi satırları ajan yazmış?" diye sorun ya da `/linelapse:linelapse src/app.js` çalıştırın.

## Bilinen sınırlar

- Aynı anda tek dosya.
- Taşınan satır silinip yeniden eklenmiş görünür ve taşıyan commit'e yazılır.
- Tanınmayacak kadar değişen satır yeni bir satır sayılır.
- İkili dosyalar ve 2 MB'ı aşan sürümler gösterilmez.
- Film ana hattı (ilk ebeveyn) izler. Merge, ana hatta neyi değiştirdiyse onu gösterir; getirdiği satırlar onları yazan yan dal commit'ine yazılır.
- Çok büyük yeniden yazımlar yaklaşık eşleştirilir.

## Teşekkür

Bir dosyanın geçmişini oynatma fikri [pomber/git-history](https://github.com/pomber/git-history) projesinden gelir. Ondan kod alınmadı.

## Lisans

[MIT](LICENSE). Üçüncü taraf bileşenler [THIRD_PARTY.md](THIRD_PARTY.md) dosyasında. Demo, [claude-agent-sdk-python](https://github.com/anthropics/claude-agent-sdk-python) deposundaki bir dosyanın geçmişini gösterir, MIT ([lisans metni](docs/DEMO_SOURCE_LICENSE)).
