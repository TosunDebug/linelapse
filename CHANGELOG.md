# Changelog

## 0.2.2

### English

- A deleted file's history now ends at its deletion, even if the same path later becomes a directory. Files inside the new directory keep their own history.

### Türkçe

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
