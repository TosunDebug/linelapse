# linelapse

[![CI](https://github.com/TosunDebug/linelapse/actions/workflows/ci.yml/badge.svg)](https://github.com/TosunDebug/linelapse/actions/workflows/ci.yml)
[![Lisans: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/TosunDebug/linelapse/blob/main/LICENSE)

Bütün bir deponun git geçmişini tarayıcıda film gibi oynatır; sonra istediğiniz dosyayı açıp satır satır izlersiniz. Hangi satırların yapay zekâ ajanı imzalı commit'lerden geldiği görünür.

[English](https://github.com/TosunDebug/linelapse/blob/main/README.md) | Türkçe

![linelapse bir deponun geçmişini oynatıyor: bloklar dosya, turuncu satırlar ajan imzalı commit'lerden](https://raw.githubusercontent.com/TosunDebug/linelapse/main/docs/demo.webp)

Canlı demo: [bütün depo](https://tosundebug.github.io/linelapse/) veya [tek dosya](https://tosundebug.github.io/linelapse/file.html)

[npm paketini](https://www.npmjs.com/package/linelapse) bir deponun içinde çalıştırın.

```sh
npx linelapse                # bütün depo
npx linelapse dosya/yolu     # tek dosya
npx linelapse klasor/yolu    # tek klasör
```

Node 20 veya üstü ile PATH'te `git` gerekir. Deponun dışından çalıştırırken `--repo <klasör>` verin.

GitHub üzerinden de çalıştırabilirsiniz. Bunun için `npx github:TosunDebug/linelapse` komutunu kullanın.

> **Windows'ta güvenmediğiniz depolar:** `npx` komutunu bu depoların içinde çalıştırmayın. npm komutları `cmd.exe` ile başlatır, o da önce bulunulan klasöre bakar. Depoya konmuş bir `node.cmd` veya `linelapse.cmd`, linelapse'ten önce çalışır. Komutu başka bir klasörden verin: `npx linelapse --repo <klasör>`.

## Ekranda ne var

Arayüz İngilizcedir.

### Harita

Argüman vermezseniz bütün depo, klasör verirseniz o klasör açılır.

- Her blok bir dosyadır ve klasörlere göre gruplanır. Büyük blokta daha çok satır vardır, ama alan birebir orantılı değildir.
- Bloktaki renkler, o dosyaya bugüne kadar **eklenen** satırların paylarıdır. Hâlâ duran satırların payı değildir. **Agent or not** (ajan mı) veya **Author** (yazar) seçeneğine göre renklenir.
- Film oynarken commit'in değiştirdiği dosyalar tam renge gelir. Durunca hepsi tam renktedir.
- O anki commit haritanın altındadır: başlık, yazar, tarih, eklenen ve silinen satır sayısı, kısa hash.
- En alttaki şerit zaman çizelgesidir. Her üst klasör veya dosya için bir bant vardır (en büyük 14'ü, kalanı bir arada). Sürükleyerek geçmişte gezebilirsiniz.
- Bir bloğun üstüne gelince yolu, satır sayısı ve kimlerin ekleme yaptığı görünür.
- Dosyaya tıklayınca satır filmi açılır. **All files** haritaya döndürür. Dokunmatik ekranda ilk dokunuş dosya bilgisini gösterir, ikinci dokunuş dosyayı açar.

### Dosya

Dosya verdiğinizde veya haritada bir dosyaya tıkladığınızda:

- Dosya, commit commit hareket eder. Yeniden adlandırmalar izlenir.
- O anki commit görünür. `origin` GitHub, GitLab veya Bitbucket ise hash bağlantı olur.
- Altta zaman çizelgesi: her sütun bir commit, her iplik bir satır.
- Satırlar **Agent or not**, **Author** veya **Age** (yaş) seçeneğine göre renklenir.

Bir satıra tıklayınca o satırın bütün hayatı açılır: kim yazdı, her düzenleme ve kim sildi. İpliği zaman çizelgesinde de çizilir. Kapatmak için satıra tekrar tıklayın veya Esc'e basın.

Sayfa adresine `#<commit hash>` (en az 4 karakter) eklerseniz sayfa o commit'te açılır.

### Video kaydetme

Haritadaki **Save video** düğmesi filmi tarayıcınızda 1280x720 olarak kaydeder. Kayıt gerçek zamanlıdır: yaklaşık 24 saniyelik film ve sonunda kısa bir bekleme. Çok kısa geçmişlerde daha az sürer. Sekme görünür kalmalıdır; gizliyken kayıt durur. Duraklatmak, geçmişte gezmek, renk seçeneğini veya temayı değiştirmek ya da sayfadan ayrılmak kaydı iptal eder. Dosya WebM olur; tarayıcı WebM kaydedemiyorsa MP4 olur. Tarayıcı kayıt yapamıyorsa ya da tek commit varsa düğme görünmez. Video hiçbir yere yüklenmez.

### Klavye

| Tuş | İşlev |
| --- | --- |
| Boşluk | Oynat veya duraklat (odak bir düğmede, bağlantıda ya da renk seçeneğinde değilken) |
| Sol / Sağ | Önceki / sonraki commit |
| Home / End | İlk / son commit |
| Yukarı / Aşağı | Harita odaktayken: dosyalar arasında gez, en büyükten başlar |
| Enter | Harita odaktayken: seçili dosyayı aç |
| Enter | Kod alanı odaktayken: bir satırın geçmişini aç |
| Yukarı / Aşağı | Satır açıkken: üstteki veya alttaki satıra geç |
| Esc | Satır geçmişini veya haritadaki dosya bilgisini kapat |

## Seçenekler

| Seçenek | Etkisi |
| --- | --- |
| `--repo <dir>` | Okunacak depo; dosya veya klasör yolu buna göre verilir |
| `--rev <rev>` | Bu revizyonda bitir (varsayılan: `HEAD`) |
| `--since <date>` | Yalnız bu tarihten sonraki commit'ler |
| `--until YYYY-MM-DD` | Seçilen günün sonuna (23:59:59 UTC) kadar `--rev` dalının ilk ebeveyn zincirindeki son kaydı kullanır. Filtre kaydın Git’e işlendiği tarihi (committer) kullanır. Gösterilen yazar tarihi farklı olabilir. Örnek `npx linelapse src --since 2025-01-01T00:00:00Z --until 2025-01-31` |
| `--max <n>` | En çok n commit, en yeniler tutulur (varsayılan: dosyada 300, depo veya klasörde 2000). Haritadan açılan dosya her zaman 300 kullanır |
| `--html [path]` | Sunucu açmak yerine tek bir HTML dosyası yaz (varsayılan ad: `<dosya adı>.linelapse.html`; depo veya klasörde `<depo adı>.linelapse.html`) |
| `--force` | `--html` var olan dosyanın üzerine yazabilsin |
| `--json` | Veriyi standart çıktıya yaz |
| `--port <n>` | Sunucu portu (varsayılan: rastgele) |
| `--no-open` | Tarayıcıyı açma |
| `--redact-authors` | Yazar adlarını "Author N" yap |
| `--help`, `--version` | Yardım veya sürüm |

`--html` veya `--json` verilmezse linelapse sayfayı Ctrl+C'ye basana kadar sunar.

## Tek HTML dosyası olarak paylaşma

```sh
npx linelapse src/app.js --html app-gecmisi.html
npx linelapse --html film.html
```

İkinci komut bütün depoyu `film.html` dosyasına yazar.

Sayfa sunucu olmadan, çevrimdışı açılır.

**Bir dosyanın sayfasını paylaşmadan önce okuyun.** İçinde o dosyanın, oynatılan aralıktaki **bütün eski sürümlerinin** kaynak kodu vardır; çoktan silinmiş satırlar da buna dahildir. Bir kez commit edilip sonra silinen bir parola veya token dosyanın içindedir. Commit mesajları, yazar adları, tarihler, deponun adı ve GitHub, GitLab, Bitbucket için uzak depo adresi de içindedir.

**Depo veya klasör sayfasında kaynak kod yoktur.** Ama filmdeki bütün dosyaların yolları (silinenler dahil), commit mesajları, yazar adları, tarihler, satır sayıları, deponun adı ve uzak depo adresi vardır. Tek HTML dosyasında dosyaya tıklamak bir şey yapmaz: dosyayı okuyacak sunucu yoktur.

`--json` çıktısı sayfayla aynı veriyi taşır. Kaydedilen videoda dosya adları, commit başlıkları ve yazar adları görünür.

Dosya yolları olduğu gibi yazılır; silinmiş dosyaların yolları da buna dahildir. Adında e-posta adresi veya gizli bilgi olan dosya da görünür; `--redact-authors` bunu değiştirmez.

Commit metinlerini gizlemek için `linelapse --redact-messages --redact-authors --html review.html` kullanın. Başlıklardan çıkarılan PR numaraları da kaldırılır. Commit kimlikleri, kaynak etiketleri, yollar ve filmdeki kod görünür kalır.

`--redact-authors` yalnız yazar adlarını değiştirir. Commit mesajlarında, dosya yollarında veya kodun içinde geçen adlar ve geri kalan her şey olduğu gibi kalır. Commit mesajlarındaki e-posta adresleri `[email]` olur; kodun veya yolların içindekiler değişmez.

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
- Eski geçmiş kesildiğinde (`--max`, `--since`, sığ klon) o sırada var olan satırları kimin yazdığı bilinemez. Sayfa bunları gri renkte "Older than this film" olarak gösterir; `--json` çıktısında `truncated: true` yer alır. Dosyada bu satırlar ilk commit'e yazılır; depoda `start` alanında listelenir.

Stil analizi veya tahmin yoktur.

## Gizlilik

linelapse yerel deponuzu `git` ile okur ve ağ isteği yapmaz. Sunucu yalnız `127.0.0.1` adresini dinler; sayfa ağ bağlantılarını Content Security Policy ile engeller. Commit ve pull request bağlantıları yalnız siz tıklayınca açılır. (`npx` linelapse'i npm'den veya GitHub'dan indirebilir.)

## Claude Code'da kullanım

```
/plugin marketplace add TosunDebug/linelapse
/plugin install linelapse@tosundebug
```

Sonra örneğin "bu depo nasıl büyüdü?", "src/app.js nasıl evrildi?" veya "burada hangi satırları ajan yazmış?" diye sorun ya da `/linelapse:linelapse src/app.js` çalıştırın.

## Bilinen sınırlar

- İkili dosyalar haritaya alınmaz; sayfanın üstünde kaç tane olduğu yazar. Aralıktaki herhangi bir commit'te ikili olan dosya tamamen dışarıda kalır. Sembolik bağlantılar ve alt modüller gösterilmez.
- Dosya filminde ikili veya 2 MB'ı aşan sürümler atlanır. En yeni sürümü böyle olan dosya açılamaz.
- `--since` ile, haritada görünen ama o tarihten sonra değişmemiş bir dosyaya tıklayınca dosyanın bütün geçmişi oynar.
- Eski dosya içerikleri eksik olan kısmi klonda komut hata verir ve `git fetch --refetch --no-filter` çalıştırmanızı söyler.
- İki film de ana hattı (ilk ebeveyn) izler. Merge, ana hatta neyi değiştirdiyse onu gösterir; getirdiği satırlar yan dal commit'lerine yazılır. Dosya filmi her satırın yazanını bulur. Harita ise satırları yan commit'lerin ekleme miktarına göre böler, bu yüzden ikisi farklı olabilir.
- Git'in fark etmediği yeniden adlandırma, bir dosya silinip başka bir dosya eklenmiş gibi görünür. Klasör filminde klasörün dışından taşınan dosya yeni görünür.
- Dosya filminde taşınan satır silinip yeniden eklenmiş görünür ve taşıyan commit'e yazılır.
- Dosya filminde tanınmayacak kadar değişen satır yeni bir satır sayılır; çok büyük yeniden yazımlar yaklaşık eşleştirilir.

## Teşekkür

Bir dosyanın geçmişini oynatma fikri [pomber/git-history](https://github.com/pomber/git-history) projesinden gelir. Ondan kod alınmadı.

## Ücretli tamamlayıcı

[Release Notes](https://tools.webboss.com.tr/tr/tools/release-notes) bu projeden ayrı, ücretli bir üründür. Git günlüğünü yükle, commitleri müşterinin anladığı cümlelere çevir; web sayfası, e-posta, CHANGELOG veya GitHub sürümü olarak al. Satış henüz açılmadı. Bu depo ücretsiz ve MIT lisanslı kalır.

## Lisans

[MIT](https://github.com/TosunDebug/linelapse/blob/main/LICENSE). Üçüncü taraf bileşenler [THIRD_PARTY.md](https://github.com/TosunDebug/linelapse/blob/main/THIRD_PARTY.md) dosyasında. Demolar, [claude-agent-sdk-python](https://github.com/anthropics/claude-agent-sdk-python) deposunun geçmişini gösterir, MIT ([lisans metni](https://github.com/TosunDebug/linelapse/blob/main/docs/DEMO_SOURCE_LICENSE)).
