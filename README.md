# SnegmirOverlay

Внутриигровой оверлей ИИ-помощника **Снегмир** для **Skyrim Requiem** (`RFAB`, `RFAB Respect`, `RFAD`) и портала [RequiemBase](https://requiembase.ru).

## Возможности
- **Оверлей поверх игры (Read-Only):** полупрозрачное frameless-окно поверх borderless fullscreen окна Skyrim SE, перетаскивание, изменение размера, слайдер прозрачности, системный трей, настраиваемый глобальный хоткей (`Alt+R`). Не внедряется в память игры и не модифицирует сохранения.
- **Чистое разделение бинарников и данных:**
  - `%LocalAppData%\SnegmirOverlay\app\` — исполняемые файлы (перезаписываются при обновлении);
  - `%LocalAppData%\SnegmirOverlay\data\` — настройки, DPAPI-токен устройства, кэш, логи и голосовая модель (не затрагиваются при обновлении).
- **Лёгкий установщик `SnegmirSetup.exe` (< 1 МБ):** установка без прав администратора, создание ярлыков и записи удаления в `HKCU`, загрузка актуального пакета из GitHub Releases с обязательной сверкой `SHA-256`.
- **Мастер первого запуска:** вход по аккаунту RequiemBase (`POST /api/v1/mod/auth/device`), автопоиск `SkyrimSE.exe` и папки сейвов (включая профили MO2), выбор сборки (`RFAB` / `RFAB Respect` / `RFAD`), настройка хоткеев и опциональное включение голоса.
- **Автообновление:** проверка `GET /api/v1/mod/update?current=X.Y.Z`, серверный баннер `announcement`, мягкое и принудительное (`force_update`) обновление с обязательной проверкой `SHA-256`.
- **Локальный голосовой ввод (Push-to-Talk на CPU):** на базе `whisper.cpp` и модели `ggml-base.bin` (~141 МБ). Модель не включена в основной архив — при включении голоса скачивается один раз в `data\models\` с проверкой `SHA-256` и распознаёт русскую речь со словарём терминов Skyrim / Requiem / RFAB / RFAD.

## Безопасность и приватность
- Клиент **не содержит** API-ключей LLM и серверных секретов.
- Токен устройства хранится локально и шифруется через `Electron safeStorage` (Windows DPAPI).
- Чтение сохранений Skyrim SE (`.ess`) выполняется строго в режиме `O_RDONLY` (первые 4 КБ заголовка `TESV_SAVEGAME`).
- Все релизные сборки `SnegmirSetup.exe`, `SnegmirOverlay-<ver>-win-x64.zip` и `SHA256SUMS.txt` собираются прозрачно в GitHub Actions ([.github/workflows/release.yml](.github/workflows/release.yml)).

## Сборка из исходников (Windows)

Требования: **Node.js 22+**, Windows 10/11 (для компиляции `SnegmirSetup.exe` используется встроенный `.NET Framework 4.x` `csc.exe`).

```powershell
npm ci
npm test                 # Юнит-тесты (Vitest)
npm run build            # Typecheck + сборка renderer и main/preload
npm run package:zip      # Портативный архив release/SnegmirOverlay-<ver>-win-x64.zip
npm run build:installer  # Лёгкий установщик release/SnegmirSetup.exe
npm run release:checksums # Генерация release/SHA256SUMS.txt
```

Полная релизная сборка одной командой:

```powershell
npm run release:all
```

Режим разработки:

```powershell
npm run dev
```

## Лицензия
Проект распространяется под лицензией **GNU AGPL-3.0** — подробности в файле [LICENSE](LICENSE).
