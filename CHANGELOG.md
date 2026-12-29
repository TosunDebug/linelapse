# Changelog

## 0.4.0

### English

Use `--redact-messages` to omit commit subjects, bodies and inferred PR numbers from the timeline. Paths, code and identifiers remain visible.

### Türkçe

`--redact-messages` ile zaman çizelgesinden commit başlıklarını, açıklamalarını ve çıkarılan PR numaralarını kaldırın. Yollar, kod ve kimlikler görünür kalır.

## 0.3.0

### English

- Use `--until YYYY-MM-DD` to replay a repository, folder or file through the end of a UTC day. The selected revision also determines whether a path was a file or a directory.
- A deleted file's history now ends at its deletion, even if the same path later becomes a directory. Files inside the new directory keep their own history.

### Türkçe

- `--until YYYY-MM-DD` ile depo, klasör ya da dosya geçmişini belirtilen UTC gününün sonuna kadar oynatabilirsiniz. Yolun o tarihte dosya mı klasör mü olduğunu seçilen sürüm belirler.
- Silinen bir dosyanın geçmişi, aynı yolda daha sonra bir klasör oluşturulsa bile silindiği kayıtta biter. Yeni klasördeki dosyalar kendi geçmişlerini korur.

## 0.2.1

### English

- Use `npx linelapse` in the quickstart and export examples. The GitHub command still works.
- Link to the demo image, language guides, and license files with URLs that also work from npm.

### Türkçe

- Hızlı başlangıç ve dışa aktarma örneklerinde `npx linelapse` kullanılır. GitHub komutu çalışmaya devam eder.
- Demo görseli, dil kılavuzları ve lisans dosyaları npm’den de açılabilen adreslere bağlandı.

## 0.2.0

- Replay a whole repository or one folder: run `linelapse` with no argument or with a folder. Files are a map of blocks.
- Open the line film of a file from the map.
- Save the repository film as a video.
- `--json` and `--html` work for a repository or folder. That output holds paths and line counts, not source text.
- `--max` defaults to 2000 commits for a repository or folder (300 for a file).

## 0.1.0

First version.

- Replay the git history of one file in the browser, following renames.
- Line history on click.
- Agent attribution from explicit commit traces.
- Single-file HTML export and JSON output.
- Claude Code plugin.
