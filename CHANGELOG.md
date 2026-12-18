# Changelog — animastor-web

Нормативно — `animastor-docs` (`CHANGELOG.md`, `architecture/ORCHESTRATION_V2.md` §11,
паритет — `architecture/ANDROID_WEB_PARITY.md`). Здесь — краткая запись по репозиторию.

## 2026-12-19 — редактор: перетаскивание границ юнитов без перекрытий (ветка `fix/editor-timing-drag`, паритет с Android 0.8.16 (53))

- Нормативно — `animastor-docs` `05-frontend/PLAYER_STATE.md` «Тайминги юнитов» (ручная правка), `05-frontend/VBOOK_V5_API.md`
  §4.4, `architecture/ANDROID_WEB_PARITY.md`. Отчёт — `reports/2026-12-19/apk-0.8.15-and-manual-timings.md`.
- `features/editor/hooks/timingDrag.ts` `clampUnitDrag`: юнит ≥ 200 мс (`MIN_UNIT_MS`), левый маркер не ближе 200 мс к началу
  предыдущего юнита, правый — к концу следующего (последний — до конца аудио). `useTimeline.handleRangeChange` берёт его.
- Отказ `PUT /timings` (400 / 409, `@animastor/player` 0.5.2) или сбой сети → тайминги перечитываются с сервера (раньше на
  экране оставались несохранённые границы).
- `@animastor/web-player`: тест «после ручной правки поменялся только `?v=` сторибоарда → очередь обновлена» (код не менялся,
  версия 0.3.2). Тесты: `timingDrag.test.ts` (6), app vitest 1112/1112 (72 файла), tsc OK; web-player 134/134.

## 2026-12-19 — приложение на `@animastor/web-player` 0.3.2 (ветка `chore/web-player-0.3.2`)

- `frontends/app/package.json` → `"@animastor/web-player": "^0.3.2"`; в lock одна запись (registry.npmjs.org, `integrity`
  `sha512-P/43RRl8…`). Тарбол из реестра (shasum `302c86b7…`) побайтно равен `npm run build` из main `6839b41`.
- `npm ci` с нуля, vitest 1106/1106 (71 файл), `tsc --noEmit` OK, `vite build` OK.

## 2026-12-19 — плеер: одни границы юнитов для смены модуля, субтитров и «Старт» (`@animastor/web-player` 0.3.2, ветка `fix/player-unit-boundaries`)

- Нормативно — `animastor-docs` `05-frontend/PLAYER_STATE.md` «Тайминги юнитов», `architecture/ANDROID_WEB_PARITY.md`
  (android 0.8.15 (52)). Отчёт — `reports/2026-12-19/player-subtitles-out-of-sync.md`.
- `playbackGate.unitStarts` — один список начал юнитов: свой `start_ms`, если он есть и не раньше предыдущего, иначе начало
  предыдущего + его `durationMs`. Отсутствующий `start_ms` больше не читается как 0. `unitIndexAt` (позиция → юнит: смена модуля
  и субтитры), `unitStartMs` («Старт» с выбранного модуля), `unitEndMs` (гейт показа видео) берут его.
- Причина: `/storyboard` (`@animastor/player` 0.5.0) отдавал `start_ms: null` юнитам 2 и 3 сцены sc-42f603b3, цикл в `tick` брал
  `null ?? 0` и с начала сцены показывал юнит 3. Сервер исправлен (`@animastor/player` 0.5.1: `/storyboard` = `/timings`).
- Тесты: `playbackUnitTimings.test.ts` (4 юнита sc-42f603b3: позиция → юнит, «Старт» с каждого, старый ответ с `null`), vitest
  133/133 (16 файлов), `tsc --noEmit` OK, build OK. Приложение переходит на 0.3.2 после публикации владельцем.

## 2026-12-19 — приложение на `@animastor/web-player` 0.3.1 (ветка `chore/web-player-0.3.1`)

- `frontends/app/package.json` → `"@animastor/web-player": "^0.3.1"`; в lock одна запись (registry.npmjs.org, `integrity`).
  Тарбол из реестра (shasum `f865e86c…`) побайтно равен `npm run build` из main `746d8bb`.
- vitest 1106/1106 (71 файл), `tsc --noEmit` OK, `vite build` OK.

## 2026-12-19 — плеер перечитывает очередь при показе (`@animastor/web-player` 0.3.1, ветка `fix/player-stale-queue`)

- Нормативно — `animastor-docs` `05-frontend/PLAYER_STATE.md` «Повторный показ «Плеера»», `architecture/AUTO_VOICE_REFERENCE.md`
  §0.2a, `architecture/ANDROID_WEB_PARITY.md` (android 0.8.14 (51)). Отчёт — `reports/2026-12-19/voice-pin-not-applied.md`.
- `playbackStore.refreshQueueIfChanged(book, build)`: книга уже в движке → `GET /playback-queue`; порядок / версионные URL /
  длительность / черновик отличаются → `refreshContent` (как мягкое обновление после генерации), иначе ничего. Другая книга →
  `ensureInitialized`. `PlayPage` зовёт его при монтировании, если очередь не пуста.
- Причина: событие завершения генерации испускает только открытая страница «Генератор»; аудио, перегенерированное без него,
  играло старую версию `?v=` из кэша медиа (закреплённый голос «не применялся»).
- Тесты: `playbackQueueV5.test.ts` (+3), `playOverlay.test.tsx` (+1, мок стора); vitest 127/127 (15 файлов), `tsc --noEmit` OK.
  Приложение пока на 0.3.0 из реестра: зависимость поднимается после публикации 0.3.1 владельцем.

## 2026-12-18 — окно входа: «не сейчас» и фоновые GET (ветка `fix/auth-login-prompt`, паритет с Android 0.8.12)

- Нормативно — `animastor-docs` `architecture/AUTH_IMPLEMENTATION.md` §4 «Приглашение ко входу», `architecture/ANDROID_WEB_PARITY.md`.
- `api/client.ts`: `isLoginRequired(path, status, method = 'GET')` + `isBackgroundRequest` — GET `book/:id/{events,version,
  image-states}`, `generate/{progress,stream}`, `progress-stream`, `agent-status`, `status`, `assets-state`, `layer-config`
  (`:id` может быть пустым, query не учитывается) вход не зовут; POST/PUT/PATCH/DELETE по тем же путям — зовут. Метод передаётся
  из `request` (все JSON-методы, multipart), `getBlob`, `postChatStream`, `sse`.
- «Отмена» = «не сейчас» (`state/loginPromptGate.ts`, `authStore.dismissedWithoutLogin` / `noteUserAction`): закрытие окна без
  входа (кнопка, Esc, клик мимо) глушит автоматические приглашения до явного действия — кнопка аккаунта (открывает всегда),
  `/generate`, VBook, импорт, экспорт/скачивание, новая книга, переключение раздела — или до входа/регистрации.
- Генератор: 401 опроса (`generate/progress`, `layer-config`, `assets-state`, восстановление) → пауза без запросов до смены
  пользователя (`state/pollLoginPause.ts`), на месте сводки — `gen_login_required` (ru/en, текст как в Android).
- Тесты: `client.login-required.test.ts`, `state/authStore.autoPrompt.test.ts`; vitest 1100/1100 (70 файлов), `tsc --noEmit` OK.
  Пакеты `@animastor/*` не менялись.

## 2026-12-18 — «Проверьте ступни» у рефа A (ветка `feat/hero-check-feet`)

- Нормативно — `animastor-docs` `05-frontend/HERO_CARD.md` §6, `architecture/ANDROID_WEB_PARITY.md`.
- Кандидат A с `check_feet: true` — жёлтая строка «Проверьте ступни: подошвы у края кадра» вместо вердикта «не прошёл».
  Закреплённый реф A с `outfit.check_feet: true` — та же пометка и подсказка «Если ноги обрезаны, создайте новые варианты».
  Ключи `hero_feet_note`, `hero_outfit_feet_hint` (ru/en); без поля — ничего. Общая фикстура `imageProfile.fixture.json`.
- Тесты: `HeroOutfit.test.tsx`; vitest 26/26 (файл), `tsc --noEmit` OK.

## 2026-12-18 — экраны автоматических референсов и карточка героя (ветка `feat/image-refs-auto-ui`)

- Нормативно — `animastor-docs` `architecture/IMAGE_REFERENCES.md` §2, §5.4, §8.1, `05-frontend/HERO_CARD.md` §6, `VBOOK_V5_API.md` §4.6, §5.
- Настройки слоя «Изображение»: выбора «По описанию / По референсам» нет, остался режим «Качество / Черновик»; `PUT layer-config`
  шлёт только `image_reference_mode`, `affected` — только с режимом. Строка «Картинки рисуются по референсам героев» / «Картинки
  рисуются по описанию: нет подходящего GPU-сервера» в настройках и Генераторе.
- Генератор: «По тексту: имя — причина» для всех `image_refs_text`. Карусель: `no_reference` — без приглушения, «без референса»,
  не «Устарело»; подсказка «Нарисован по описанию героя, без референса». Ручная серия — 409 `no_reference_worker`: «Нет подходящего
  GPU-сервера для референсов. Кадры рисуются по описанию.». Общая фикстура `imageProfile.fixture.json`.
- Дополнение владельца 6–8: портрет, кандидаты портрета, реф одежды и его кандидаты в карточке героя открывают окно просмотра
  (крестик, клик вне, Esc; готовый `ZoomDialog` карусели); пустой кандидат — «Создаётся» и три плавно растущие точки, при
  `prefers-reduced-motion` без анимации; иконка Генератора пульсирует золотым во время серии из карточки — `trackHeroSeries`
  запоминает `command_id` и опрашивает `GET /generate/progress` до конца (backend не менялся).
- Тесты: `ImageProfileCard`, `imageRefs`, `GeneratePage.commands`, `EditPage.imageStates`, `HeroOutfit` (зум, заглушка),
  `generateStore.heroSeries`; vitest 1071/0, `tsc --noEmit` OK.

## 2026-12-17 — профиль картинок книги и «Одежда» облика (ветка `feat/image-profile-ui`)

- Нормативно — `animastor-docs` `05-frontend/HERO_CARD.md` §6, `architecture/IMAGE_REFERENCES.md` §2.3, §6.4, §7.1.
- Настройки слоя «Изображение»: «По описанию» / «По референсам», «Качество» / «Черновик». Запись — только после числа
  устаревающих картинок и подтверждения; генерация не запускается.
- Карточка героя: блок «Одежда» (реф A) рядом с портретом, «Проверьте приметы», предупреждение о пустой одежде,
  «Устарело картинок: N» с командой только картинок. Сервер без маршрута — блока нет.
- Портрет, закреплённый кодом (`origin: auto`), не запирает команды; «Создать заново» видна и при исчерпанных сериях.
- Генератор: «Готовим референсы: …», пропуски и 409 без референса героя. Подпись строки берётся и из опроса прогресса: после
  перезагрузки страницы поток не открывался, и ни она, ни «Готовим голоса» не появлялись. Тексты 409 голоса, портрета и одежды различаются.
- Настройки обработчиков, открытые шестерёнкой Генератора на «Изображении» или «Видео»: таймаут и профиль промптов
  брались из полей аудио. Теперь — из полей открытого типа (`SettingsPage.workerTimeout.test.tsx`).
- Тесты: `HeroOutfit.test.tsx`, `ImageProfileCard.test.tsx`, `imageRefs.test.tsx`; общая с Android фикстура `imageProfile.fixture.json`.

## 2026-12-17 — устаревшие кадры в карусели (ветка `feat/editor-image-states`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §7.5, `VBOOK_V5_API.md` §4.6, §8.
- Кадр, данные которого изменились после генерации, приглушён и подписан «Устарело», текущий — «Модуль N · устарело»: карусель,
  десктопная сцена и лента под ней. В зуме картинка обычная, подпись с «устарело». Генерация сама не запускается.
- `hooks/useImageStates.ts`: один запрос `GET /book/:id/image-states` на книгу; заново — после открытия книги, сохранения,
  чужой правки, конца генерации и закрытия «Героев». Шаг карусели ничего не запрашивает. Ошибка или 404 — без плашек.
- Адрес картинки несёт `&v=<version>`: новый кадр виден сразу после генерации.
- Тесты: `EditPage.imageStates.test.tsx`.

## 2026-12-13 — кнопка сворачивания карусели (ветка `feat/carousel-collapse`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §7.1, задача 12б.
- Карусель (< 1180px): кнопка «Свернуть» стоит отдельной строкой (28px) над карточками. Раньше она лежала на углу правой
  карточки. В альбомной на планшете эта строка вычтена из высоты карусели. Десктоп не менялся.
- Тест: `carouselAspect.test.tsx`.

## 2026-12-13 — планшет в альбомной и карусель (ветка `feat/landscape`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §2, §4, §7.1, §7.4, задача 7д. Десктоп, Android, backend и тела
  запросов не менялись.
- Карусель (< 1180px): три слота постоянной ширины, текущая карточка всегда по центру и крупнее соседних. Карточка без
  картинки — 3:4 и не шире слота; раньше она забирала всю свободную ширину и сдвигала текущую. Размеры считает `base.css`,
  карточки собраны в `carousel/Carousel.tsx`.
- Планшет в альбомной (ширина 900–1179px и больше высоты): слева карусель, чипы и дорожка, справа быстрый блок, каждая
  колонка прокручивается сама. Раскладка только в CSS: поворот ничего не монтирует заново.
- Законченная генерация и внешняя правка не обрывают звук (`useTimeline`): дорожка перечитывается после остановки или на
  следующем модуле. До этого старые тайминги на сервер не пишутся.
- Модуль без `id`: в быстром блоке промпт для чтения.
- Тесты: `carouselAspect.test.tsx` (размеры считаются по правилам `base.css`), `EditPage.layout`, `EditPage.track`, `QuickBlock`.

## 2026-12-13 — события «книгу изменили» (ветка `feat/book-events`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §6.3, `05-frontend/EDITOR_ENTITY_CRUD.md` «События
  книги», задача 13г (web и Android).
- `features/editor/bookEvents.ts`: пока открыт редактор — `GET /book/:id/events` (SSE). Чужое событие → книга
  перечитывается, черновик сверяется по §6.3; своё — нет. Обрыв → снова через 3 с; поток не открылся дважды подряд →
  `GET /book/:id/version` раз в 30 с. 401/403/404 (в том числе backend без событий) → подписка молча выключается.
- `api/client`: `X-Client-Id` (случайный на вкладку) во всех записях; `quiet` — фоновый запрос не открывает окно входа.
- Перечитывание по чужому событию ждёт конца своего сохранения: отправленное значение не становится ложным выбором.
- На прод — после образа backend с событиями и nginx с location `/events`.

## 2026-12-13 — `if_rev` у сцены, страницы и локации (ветка `feat/entity-rev`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §6.3, задача 13в (web и Android).
- `draftSave`: `PATCH` модуля, сцены, страницы и локации несёт `if_rev` — `rev` книги, с которой сверен черновик, или
  более новый из ответа (модуль и сцена делят один `rev`). Backend без `rev` → поля `if_rev` нет, тела прежние.
- 409 `rev_conflict`: правки цели ждут, у первого изменённого поля и в списке правок — «Сцену изменили в другом месте» с
  выбором; «Оставить моё» повторяет со свежим `rev`. Если на сервере другое значение у того же поля, вопрос один — у поля.
- На прод — только после образа backend с `@animastor/editor` 0.13.0.

## 2026-12-13 — дорожка и превью быстрого блока (ветка `feat/quick-gaps`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §2, §4, задача 11г (web и Android).
- Дорожка (`useTimeline`, `useEditorBook`): смена модуля в той же сцене больше не перечитывает волну и тайминги и не
  обрывает звук — двигается только выделение. Раньше любая смена позиции поднимала `timelineEpoch`. Перечитывается при
  смене сцены или страницы, открытии книги, законченной генерации и внешнем изменении; неудачное чтение повторяется на
  следующем модуле (404 — ответ, а не сбой).
- Превью свёрнутых полей — до двух строк на любой ширине (раньше на телефоне одна), текст модуля — до трёх.
- Тесты: `EditPage.track.test.tsx` (новый), `QuickBlock.test.tsx`.

## 2026-12-13 — доводка быстрого блока (ветка `feat/quick-polish`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §2, §4, §4.2, §6.6, задача 11в (web и Android). Backend,
  ключи черновика и тела запросов не менялись.
- Чипы кадра — сразу под каруселью, над дорожкой (`EditPage.tsx`), в том числе у сцены без модулей. Рассказчика в них нет:
  ни из `unit.state`, ни из `scene.participants` (`chipHeroIds`).
- Раскрытая строка: только название и поле; превью, счётчик строки и «+ негатив» скрыты.
- `FullTextNotice compact` — одна строка: значок, короткий текст, «Пересобрать». В «Аудио» — прежняя.
- Превью режется по измеренному месту (`Preview`, `cutPreview`): «…» встаёт вместо знака препинания перед ним.
- Тесты: `QuickBlock.test.tsx`, `EditPage.layout.test.tsx`, `EditPage.fullText.test.tsx`; снимки EditPage обновлены, запросы
  в них не изменились.

## 2026-12-13 — текст модуля и негатив в быстром блоке (ветка `feat/quick-text`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §4, §11 П2, задача 7г (web). Backend не менялся.
  Android — GAP (`architecture/ANDROID_WEB_PARITY.md`).
- `text` модуля — первая строка быстрого блока над промптом: превью до 3 строк (`quick-field--text`), тап раскрывает
  поле; `FullTextNotice` — под ним. `image.negative` — второе поле «Негатив» внутри раскрытого `image.prompt`, в
  свёрнутой строке — отметка «+ негатив». Ключи черновика и тела запросов прежние (`QuickBlock.tsx`, `frames.ts`,
  `base.css`, `i18n.ts`).
- Из «Модуля» и инспектора поля убраны (П2, `UnitFields.tsx`). На десктопе текст — над развёрнутым промптом, негатив —
  под ним.
- Тесты: `QuickBlock.test.tsx` (порядок, 3 строки, ключи, отметка, негатив в раскрытом промпте, П2); снимки
  EditPage обновлены, тела запросов не изменились.

## 2026-12-13 — карусель по пропорциям картинки (ветка `feat/carousel-aspect`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §2, задача 7в (web). Backend не менялся. Android —
  GAP (`architecture/ANDROID_WEB_PARITY.md`). Десктоп (`DesktopStage`) не менялся.
- Телефон и планшет (< 1180px): текущая и боковые карточки берут пропорции своей картинки — высота сначала по ширине
  слота. Если она упирается в П7 (40 % высоты окна), ширина карточки уменьшается до ширины картинки: полей по бокам и
  пустоты снизу нет. Пропорцию даёт сам `<img>` (`onLoad`, `--card-ar`), без замера макета (`carousel/CarouselCard.tsx`,
  `carousel/TapeImage.tsx`, `EditPage.tsx`, `base.css`).
- «⋮» едет с текущей карточкой (на её обёртке), кнопка сворачивания карусели выше него по `z-index`.
- Карточка без картинки («Не сгенерировано», страница) — прежняя. Обводка, подпись, свайп не менялись.
- Тесты: `features/editor/carousel/carouselAspect.test.tsx` (9:16, 3:2, смена карточки, П7, «⋮»).

## 2026-12-13 — автосохранение редактора, доводка телефона и планшета (ветка `feat/editor-autosave`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §2, §6.2–§6.5, §7, §12.2, задачи 7б и 14 (web). Backend не
  менялся. Android — GAP (`architecture/ANDROID_WEB_PARITY.md`).
- Кнопок «Сохранить» нет. Черновик уходит сам: поле потеряло фокус, другая единица, закрытие шторки или экрана книги,
  вкладка скрыта, уход со страницы; Ctrl/Cmd+S остаётся. Не по таймеру; поле, в котором печатают, не уходит. Во время
  сохранения запоминается одно следующее (`draftSave.ts`, `hooks/useDraftSave.ts`, `draftWiring.ts`).
- Поле с конфликтом или ошибкой проверки не уходит, остальные уходят. После сбоя сети — повтор по `online`.
- Значок состояния (четыре формы) в строке позиции, в шапке десктопа, шторки и экрана книги (`DraftControls.tsx`).
- Лента кнопок без прокрутки, уже 420px — только иконки. Чипы кадра — одна прокручиваемая строка. На планшете карусель
  по высоте окна (до 40 %), превью полей до двух строк.
- Дорожка: времена под волной (`lib/waveform.tsx`); нет озвучки (404) — строка «Озвучка ещё не сгенерирована».
- Свайп карусели (`hooks/useCarouselSwipe.ts`), золотая обводка текущей карточки.
- Тела PATCH прежние. Тесты: `pages/EditPage.autosave.test.tsx`, `pages/EditPage.swipe.test.tsx`.

## 2026-12-13 — новая раскладка редактора, вкладок больше нет (ветка `feat/editor-layout-v2`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §2–§9, §12.2, задача 7. Backend не менялся. Android —
  GAP до задач 10–12 (`architecture/ANDROID_WEB_PARITY.md`, E2–E7).
- Телефон и планшет (< 1180px): карусель, дорожка «Голос», быстрый блок, «Сохранить», лента кнопок. Кнопки кадра
  открывают шторку, кнопки книги — экраны книги. При открытой клавиатуре лента прячется (`hooks/useKeyboard.ts`).
- Десктоп: лента слева, правый инспектор (от 420px), быстрый блок развёрнут. «Файл» и «Навигатор» в редакторе по
  умолчанию свёрнуты, настройка своя — `app/panelPrefs.ts`.
- «⋮» на текущей карточке — добавить и удалить модуль и сцену (`carousel/CardMenu.tsx`); глава — в «Главе». Новый модуль и
  новая сцена встают сразу после текущих, после удаления открывается соседний элемент.
- Удалены: `editorTabs.ts`, `useTabStrip.ts`, `PagePanel.tsx`, `PageEditor`, строка позиции, плавающий «+», «−» во вкладках.
  `pages/PageEditor.tsx` → `PageCommands.tsx` (обложка и титул).
- Исправлено: удаление главы при обновившейся за время диалога книге чистит кэш всех её нынешних сцен.
- Тела «Сохранить» прежние. Тесты: `pages/EditPage.layout.test.tsx`, `app/panelPrefs.test.tsx`; остальные тесты редактора
  открывают поля кнопками (`features/editor/editorTestKit.ts`).

## 2026-12-12 — полноэкранные «Книга», «Герои», «Локации» (ветка `feat/editor-book-screens`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §3, §8, задача 5. Backend не менялся. Android — GAP до
  задачи 11 (`architecture/ANDROID_WEB_PARITY.md`, E3, E5).
- `app/historyLayers.ts` — слой поверх страницы со своей записью history (адрес тот же, слой описан в `state`);
  `features/editor/bookScreen.ts` — какой экран открыт, `openHero(id)`, `openLocation(id)`; `BookScreenLayer.tsx` — шапка с
  «‹ Назад», состоянием черновика и общей «Сохранить». Редактор под слоем не размонтируется.
- Вкладки «Глобальные», «Герои», «Локации» открывают эти экраны; на панели страницы — три кнопки. Локации — список и
  отдельная карточка. Своей строки «‹ К героям» у карточки героя больше нет.
- `app/router.ts` `navigate` и тап в Навигаторе сначала закрывают слой.
- Тесты: `pages/EditPage.bookScreens.test.tsx`, `app/historyLayers.test.ts`; снимки `EditPage.split.test.tsx` обновлены
  только для этих вкладок и панели страницы.

## 2026-12-12 — `EditPage.tsx` разбит на части (ветка `refactor/editor-split`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §12, задача 3 (карта файлов — §12.1). Поведение,
  тексты, разметка и запросы не менялись; backend и Android не затронуты.
- `pages/EditPage.tsx` (2015 → 326 строк) — только сборка экрана. Части — в `features/editor/`: `carousel/`, `fields/`,
  `timeline/`, `hooks/`, `EditorDialogs.tsx`, `structureTarget.ts`, `editorTabs.ts` (вкладки, их удалит задача 7).
- `@animastor/web-player` по-прежнему импортирует только `EditPage` (`player-contour.guard`): хуки получают его функции
  параметрами.
- Тесты: `pages/EditPage.split.test.tsx` — снимки разметки и тела запросов, сняты до переноса.

## 2026-12-12 — предложение пересобрать текст озвучки (ветка `feat/fulltext-protect`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §6.6. Нужен backend с `@animastor/editor` 0.12.0; со
  старым поля `full_text_in_sync` нет, и на экране ничего не меняется. Android — GAP (E8).
- `features/editor/FullTextNotice.tsx`: при `scene.full_text_in_sync === false` под полями «Аудио» и под `text` модуля —
  «Текст озвучки правился вручную…» и «Пересобрать из модулей» с подтверждением (`POST …/full-text/rebuild`). Кнопка
  недоступна, пока в черновике есть `text` модуля или `audio.full_text` этой сцены.
- Тесты: `pages/EditPage.fullText.test.tsx`.

## 2026-12-12 — единый черновик редактора, одно «Сохранить» (ветка `feat/editor-draft`)

- Нормативно — `animastor-docs` `05-frontend/EDITOR_LAYOUT_V2.md` §6, §11 (П3, П4). Раскладка (вкладки) не менялась,
  backend не менялся. Android — GAP до задачи 9 (`architecture/ANDROID_WEB_PARITY.md`, E1).
- `features/editor/draftStore.ts` — один черновик на книгу (цель + поле → введённое и исходное значение), вне экрана,
  в `localStorage` по `book_id`; `draftFields.ts` — цели и значения сервера; `draftSave.ts` — проверка, запросы по
  целям только с изменёнными полями, частичная ошибка, сбой сети, один `GET /book` в конце.
- Вкладки, панель страницы и карточка героя читают и пишут только черновик; своих «Сохранить» у страницы и героя нет
  (облики — как были). Локации шлют только изменённые поля.
- `DraftControls.tsx`: «Не сохранено: N» со списком и переходом к полю, «Взять с сервера / Оставить моё» (герой 409
  `rev_conflict`, поле изменено на сервере), вопрос при смене и удалении книги. `beforeunload` — только с правками.
- Убраны: вопрос десктопа при переходе между единицами, окно восстановления, вопрос при выходе из карточки героя.
- Таймлайн после сохранения не перезагружается, звук не останавливается.
- Тесты: `draft.test.tsx`, `EditPage.save.test.tsx`, правки `EditPage.pages`, `PageEditor`, `HeroesPanel`, `sceneSave`.

## 2026-12-12 — сохранение редактора: только изменённые поля (ветка `fix/editor-save-fix`)

- Нормативно — `animastor-docs` `architecture/ANDROID_WEB_PARITY.md` (решение 2026-12-12), android 0.7.4 (35).
- `features/editor/sceneSave.ts` (новый): тело PATCH вкладок «Глава» / «Сцена» / «Аудио» / «Модуль» — разница с
  загруженными значениями. Без изменений запрос не уходит: `audio.full_text` не пересобирается, слои не устаревают.
- Юнит без `id` не сохраняется (раньше его поля ушли бы в сцену). Backend и `@animastor/web-editor` не менялись.
- Тесты: `sceneSave.test.ts`, `EditPage.save.test.tsx`.

## 2026-12-12 — карточка героя: устаревший референс (ветка `feat/hero-reference-staleness`)

- Нормативно — `animastor-docs` `architecture/IMAGE_REFERENCES.md` §7.1, `05-frontend/HERO_CARD.md` §6; паритет —
  `architecture/ANDROID_WEB_PARITY.md` (решение 2026-12-12), android 0.7.3 (34).
- `stale`: портрет / плеер приглушены, «Внешность изменилась — референс устарел» / «Голос изменился — референс устарел»,
  «Перегенерировать»; команды голоса и закрепление доступны без «Открепить». Загруженный — предупреждение, без снятия.
- i18n ru/en: `hero_stale_regenerate`, `hero_ref_passport_changed`, `hero_img_passport_changed`. `@animastor/web-*` не менялись.

## 2026-12-12 — история чата ИИ-ассистента (ветка `fix/assistant-chat-history`)

- Нормативно — `animastor-docs` `architecture/AI_ASSISTANT_HISTORY.md`, паритет —
  `architecture/ANDROID_WEB_PARITY.md` (решение 2026-12-12). Backend — ветка `fix/assistant-chat-history`
  (`@animastor/assistant` 0.7.0), android — та же ветка.
- `api/client.ts`: `/ai/sessions` (список и сообщения) в `NO_STORE_GET_PATHS` — устаревший пустой список
  больше не приходит из кэша.
- `AiAssistantPage.tsx`: при входе и по «+» сессия в БД больше не создаётся (это делает сервер с первым
  сообщением); открывается первая строка серверного списка (только непустые, `updated_at DESC`);
  «История чатов» перечитывает список с сервера при каждом открытии (как Android) и показывает ошибку
  загрузки; ошибка загрузки сообщений показывается в чате, а не проглатывается; строка списка — время
  изменения + `preview` (первое сообщение), режим сессии применяется при открытии.
- `api/models.ts` — `ChatSessionApi.preview`; i18n — `ai_sessions_loading`.
- Тесты: `api/client.nostore.test.ts` (46/0). `tsc --noEmit` и `vite build` — OK.

## 2026-12-12 — редактор: страницы в карусели (ветка `feat/editor-pages-carousel`)

- Нормативно — `animastor-docs` `05-frontend/VBOOK_V5_API.md` §8 «Лента редактора»; паритет —
  `architecture/ANDROID_WEB_PARITY.md` (решение 2026-12-12), android 0.7.0 (31). Backend не менялся.
- `features/editor/editorTape.ts`: лента из `playback_order` — сцена даёт свои юниты, страница один элемент. По ней
  работают карусель, стрелки, rail и зум; ручной обход `chapters[].scenes[]` убран.
- Карточка страницы: `GET /scene/:book/_pages/:page_id/image` (путь плеера), «Не сгенерировано», зум, подпись с сервера.
- Позиция-страница: ранний return убран; вместо вкладок — `PageEditor` + `CoverControls` / `RebuildTitleButton`;
  таймлайн — озвучка страницы целиком без маркеров, без озвучки скрыт. Несохранённая правка страницы на десктопе
  защищена тем же вопросом, что и черновик юнита.
- Без выбранной позиции редактор открывается на первом элементе `playback_order`, как Android.
- `@animastor/web-*` не менялись (в web-player добавлен только тест перехода на страницу) — публикация не нужна.
- Тесты: vitest app 570/0, web-player 123/0, tsc OK, vite build OK; скриншоты на фикстурах в Chromium.

## 2026-12-12 — карточка героя: портреты обликов и кандидаты (ветка `feat/hero-portraits`)

- Нормативно — `animastor-docs` `architecture/IMAGE_REFERENCES.md` §6.4, §9.5, `05-frontend/HERO_CARD.md` §6; паритет —
  `architecture/ANDROID_WEB_PARITY.md` (решение 2026-12-12), android 0.6.0 (30). Backend — deploy-f91f64d.
- Полоса портретов обликов (квадратный кроп лица, состояние, «как базовый»), блок кандидатов: вердикт словами,
  закрепить / «Использовать всё равно» с подтверждением / снять / удалить / «Создать заново», ручная серия с
  `client_action`, загрузка своего портрета, лимит серий, тексты 409 / 401.
- Ревью против маршрутов прода: кроп `center 45%` (от верха срезал подбородок); вердикт закреплённого кандидата;
  команды при `outdated` не скрываются (сервер блокирует только `ok`); облику на базовой внешности не предлагаются
  серия и «Снять»; причина `review` берётся из `warnings`; опрос 3 с переживает сетевую ошибку и
  прекращается с концом серии и закрытием карточки; поздний ответ прежнего облика не показывается под другим.
- Тесты: vitest app 554/0, tsc OK, vite build OK; скриншоты на фикстурах в Chromium.

## 2026-12-10 — плеер: черновой просмотр несгенерированного (ветка `feat/player-preview`)

- Нормативно — `animastor-docs` `architecture/VBOOK_FORMAT_V5.md` решения 21 (поправка 10.12) и 23,
  `05-frontend/VBOOK_V5_API.md` §4, `05-frontend/PLAYER_STATE.md` «Черновой просмотр»; паритет —
  `architecture/ANDROID_WEB_PARITY.md` (решение 2026-12-10), android 0.5.0 (29). Backend — `@animastor/player` 0.4.0.
- `@animastor/web-player` **0.3.0**: очередь — элементы `GET /playback-queue` с `mode` `ready` или `preview`
  (`none` пропускается; без `mode` — старый сервер — по `playable`). `SceneRef.preview`, `previewText`;
  длительность черновика — `preview_duration_sec`. Аудио у черновика не запрашивается.
  Сцена-preview — тихий путь (`handleSilentChunk`): юниты сторибоарда на их `duration_ms`, субтитры,
  «Не сгенерировано» на юните без картинки, затем следующий элемент. Страница-preview — шторы + `preview_text`
  крупно по центру (`pageText`, `.play-page-text`) на `preview_duration_sec`. Метка «Черновик» (`.play-draft`,
  сверху слева), пока на сцене preview-элемент. Подсказка «Начните генерацию…» — только если нет ни ready, ни preview
  (`playOverlay`: `shownCount`, `currentPreview` → `draft`).
- Тихий путь: старт с юнита внешней перемотки (по id) или восстановленной позиции (таймлайн юнитов,
  `silentUnitAt`), «позиционированная пауза» (`pendingLoad`) теперь действует и на тихий элемент; позиция тихого
  элемента сохраняется как начало текущего юнита (`silentUnitStartMs`), пара — как раньше.
- app: `play_draft` («Черновик» / «Draft») в i18n; `.play-draft`, `.play-page-text` в `styles/base.css`.
  Приложение берёт web-player из реестра — до публикации 0.3.0 и обновления lock в проде черновика нет.
- 2026-12-10: `@animastor/web-player` 0.3.0 опубликован; приложение — `^0.3.0`, lock из registry.npmjs.org
  (`dist` пакета совпадает со сборкой из `104cdfe`); vitest app 536/0, tsc OK, vite build OK.
- Тесты: `test/playbackPreview.test.ts` (очередь ready/preview/none, сцена-preview — таймер, субтитры, переход;
  страница-preview; книга сразу после разбора; пауза; позиция), `test/playOverlay.test.tsx` (черновик, подсказка,
  разметка), `playbackPlaceholderFallback` — старый сервер без `mode`.

## 2026-12-09 — плеер: «Не сгенерировано» не перекрывает подсказку (ветка `fix/player-not-generated-overlay`)

- Нормативно — `animastor-docs` `05-frontend/PLAYER_STATE.md` «Подсказка и бейдж «Не сгенерировано»»; паритет —
  `architecture/ANDROID_WEB_PARITY.md` (решение 2026-12-09), android 0.4.1 (28).
- `@animastor/web-player` **0.2.1**: нет ни одного `playable` в `GET /playback-queue` → в центре только подсказка
  «Начните генерацию… «Генератор»», без бейджа; строка статуса одна — «Не сгенерировано» (не повторяет подсказку).
  Есть играемые, текущий элемент не сгенерирован → бейдж `.play-iu-missing.play-iu-missing--top` вверху сцены;
  статус — фаза плеера. Решение — чистая `src/playOverlay.ts`; тест `test/playOverlay.test.tsx` (решение + разметка
  PlayPage, mobile и desktop).
- app `styles/base.css`: `.play-iu-missing` — сверху сцены (`top: 0.75rem`), не по центру.
- Приложение берёт web-player из реестра: до публикации 0.2.1 и обновления lock приложения в проде меняется только
  положение бейджа (CSS).
- 2026-12-10: `@animastor/web-player` 0.2.1 опубликован; приложение — `^0.2.1`, lock из registry.npmjs.org
  (`dist` пакета совпадает со сборкой из `a37451e`); vitest app 536/0, tsc OK, vite build OK.

## 2026-12-08 — VBook 5, шаг 5: web (ветка `feat/vbook-v5`, не влита)

- Нормативно — `animastor-docs` `05-frontend/VBOOK_V5_API.md` §1–§7, `architecture/VBOOK_FORMAT_V5.md` решения 15,
  19–22, паритет — `architecture/ANDROID_WEB_PARITY.md` «VBook 5 — шаг 5 (web)»; backend `feat/vbook-v5` `7ba4545`.
- Тонкий клиент: порядок, подписи, готовность, длительности и версии медиа — только с сервера. Модели v5
  (`api/models.ts`, `api/vbookApi.ts`); `scene_list`, `is_special`, `display_number`, `display_index`,
  `chapter_title`, `*_real`, `total_chunks`, `chunk_id`, `sceneRefs()` удалены.
- `@animastor/web-player` **0.2.0**: очередь только `GET /playback-queue` (играемое, `?v=`-URL, страницы — картинка
  на `duration_sec`, без картинки — шторы, фон `background.image`), кэш по полному URL, позиция по паре.
- `@animastor/web-navigator` **0.2.0**: строки из `playback_order`, страницы — свои строки, главы по
  `display_label`, состояние элемента из очереди, картинки юнитов — `image.url` сторибоарда.
- `@animastor/web-generator` **0.5.0**: «сцены N/M · страницы N/M» (`items`), подписи падений по `label`, без
  строк `cover`. `@animastor/web-generator-config` **0.2.0**: `assets-state` v5.
- Генератор: строка «что готово» из `assets-state`; скоуп от позиции-страницы; `layer_config` из `GET /book`,
  `409 book_not_registered` — понятный текст.
- Редактор: панель страницы (`PATCH /pages/:pageId`), «Добавить / Удалить обложку», название главы `title`,
  «Пересобрать титул» с подтверждением.
- Пакеты player / navigator / generator / generator-config подключены через `file:` до публикации.
- Тесты: vitest app 536/0, пакеты: player 93/0, navigator 36/0, generator 107/0, generator-config 22/0; tsc OK;
  `app-web-rebuild.sh` OK.

## 2026-12-06 — автореференс голоса, этап 1 (ветка `feat/auto-voice-reference`)

- Нормативно — `animastor-docs` `architecture/AUTO_VOICE_REFERENCE.md` §0, `05-frontend/HERO_CARD.md` §2, §6;
  backend `feat/auto-voice-reference` (orchestration 2.1.0, vbook-runtime 0.9.0).
- Панель генерации: у строки аудио — «Готовим голоса: диктор, Иван» (`voices_preparing` команды) и
  «Пропущено сцен: N — голос не удалось создать» (`skipped_voice_auto_failed` / `skipped_voice_reference_broken`).
- 409 при старте: `voice_reference_required` (сломанный референс) и новый `auto_exhausted` — свой текст по коду
  («Откройте карточку героя… «Создать заново»»), диктор называется «диктор»; ссылки на несуществующую вкладку
  «Голоса» больше нет.
- Карточка героя: «создан автоматически» + «Заменить» (вместо «Открепить»), жёлтый «прослушайте» (`verdict: review`),
  «Создать заново» → `POST /voice/auto-reset` (сломанный референс; без референса — сброс счёта попыток),
  «Перегенерировать N сцен» → `GET /voice/affected` (чтение) и по нажатию `POST /generate {scope: scenes, layers}`;
  у кандидата — «авто · серия S, кандидат N».
- Сетка героев: точка у плитки героя с автоголосом (жёлтая — «прослушайте»).
- Тесты: `autoVoice.test.ts`, `commandErrors.test.ts` (+2), `HeroesPanel.test.tsx` (+4); vitest 521/0, tsc OK.

## 2026-12-06 — референс голоса: вердикт approved / review / retry_needed (ветка `feat/voice-ref-verdict-tail`)

- Нормативно — `animastor-docs` `architecture/VOICE_REFERENCES.md` §5.6, `05-frontend/HERO_CARD.md` §6; паритет с
  Android 0.3.12 (25). Backend policy 3: `verdict`, `verdict_warnings`, `head_check`, `tail_check`,
  `transcript_cer_review_max` в `GET …/voice/candidates`.
- `review` (verification `passed`): «Сделать референсом» остаётся, состояние «проверьте» и жёлтая строка
  «Проверьте: <причины>» (`VerdictNotes`): расхождение текста, секунды до первого / после последнего слова и
  лишние слова там, «нет разметки слов»; распознанный текст — и при `transcript_review`.
- `retry_needed` из-за `head_excess` / `tail_excess` — как failed, без «Использовать всё равно», с секундами.
- `approved` = как passed; сервер без `verdict` — поведение прежнее.
- `heroModel.ts`: `isReviewCandidate`, `verdictNotes`, `secondsLabel`; тесты `heroModel.test.ts`, `HeroesPanel.test.tsx`.

## 2026-12-05 — плеер: сцена без готового аудио играет заглушку (ветка `fix/player-placeholder-fallback`, `@animastor/web-player` 0.1.1)

- Причина: `reports/2026-12-05/player-placeholder-fallback.md` — после озвученной главы плеер
  останавливался на неозвученной: «Error: Scene …: Audio not ready for …». Нормативно — `animastor-docs`
  `05-frontend/PLAYER_STATE_MACHINE_DESIGN.md` §«Сцена без готового аудио».
- `fetchSceneAssets`: `audio_ready=false` (pending / failed / нет файла) — не ошибка: сцена приходит с пустым
  аудио и играется как заглушка (тишина, юниты по `duration_ms` раскадровки — тот же таймлайн, что у
  субтитров; картинка или плейсхолдер «нет изображения»). Ошибка загрузки — только при сбое запроса статуса.
- `sceneFallback.ts` (чистый): `resolveScenePlayback` → `AUDIO` / `PLACEHOLDER` / `NOTHING`. `NOTHING`
  (нет аудио, нет юнита с текстом или картинкой) — сообщение на 2 с и переход к следующей сцене, не стоп.
- Тихий цикл юнитов: не стоит на сцене без картинок (раньше — опрос раз в 5 с без конца) и планирует
  следующий юнит (раньше беззвучная сцена останавливалась на втором юните).
- Кнопка Play/Pause на беззвучной сцене ставит паузу, а не перезапускает сцену.
- Тесты: `test/playbackPlaceholderFallback.test.ts`. Приложение подхватит после публикации 0.1.1 и
  закрепления в lock `frontends/app` (отдельный коммит).

## 2026-12-05 — референс голоса: распознанный текст, «Использовать всё равно» (ветка `feat/voice-ref-cer-override`)

- Причина: `reports/2026-12-05/voice-ref-mismatch-override.md` — правильные кандидаты отбраковывались
  `transcript_mismatch`, пользователь видел только «Удалить». Нормативно — `animastor-docs`
  `architecture/VOICE_REFERENCES.md` §5.4, `05-frontend/HERO_CARD.md` §6.
- Карточка героя, блок «Референс голоса»: у непрошедшего кандидата — «Распознано: …» с подсветкой
  (лишнее — выделено, недостающее — зачёркнуто, diff сервера `transcript_diff`) и «расхождение N % при
  пороге M %»; кнопка «Использовать всё равно» (только при `overridable`) → подтверждение →
  `POST /voice/reference {override: true}`. Закреплённый так референс помечен «подтверждён вручную».
- «Закрепить» → «Сделать референсом»; без референса и с готовым кандидатом — подсказка «Прослушайте
  кандидатов и нажмите «Сделать референсом» у подходящего».
- Хелперы `canOverrideCandidate`, `transcriptSegments`, `cerPercent`, `showChooseHint` (heroModel.ts);
  паритет с Android — те же фикстуры.

## 2026-12-02 — структура книги после bootstrap (ветка `fix/book-structure-refresh`)

- Причина: `reports/2026-12-02/book-structure-refresh.md`. Навигатор после импорта TXT → bootstrap
  показывал «Книга не загружена»: `GET /book/:id` отдавался из HTTP-кэша браузера (копия до bootstrap,
  0 глав).
- `api/client.ts`: `/book/:id` в `NO_STORE_GET_PATHS` (якорь, медиа `/book/:id/<sub>` не задеты);
  новый `observeRequests` — наблюдатель завершённых JSON-запросов.
- `state/bookStructure.ts` — одно место, которое держит копию `GET /book/:id` и решает, когда её
  перечитать: успешный POST `bootstrap` / `bootstrap-next-window` / `resume-bootstrap` перечитывает её
  сразу, любой не-GET и инвалидация `book:<id>` делают её устаревшей, как и `/status` с бо́льшим
  `parsedChapters`. Копия без глав и копия старше 30 с не переиспользуются. Подключение —
  `wireBookStructureFreshness()` в `main.tsx`.
- `navigatorAdapters.ts`: Навигатор читает `/book/:id` через стор (повторный вход без запроса); об
  изменении структуры ему приходит EXTERNAL через порт `invalidations`. `fileStore` (импорт, открытие,
  restore, пустая книга) и `applyGenerationResults` берут структуру через `refreshBookStructure`.
  Пакеты `@animastor/web-*` не менялись.
- Нормативно — `animastor-docs` `architecture/COMMAND_ONLY_GENERATION.md` §«Структура книги после
  bootstrap». Android — N/A (`ANDROID_WEB_PARITY.md`, «Решения», 2026-12-02).

## 2026-11-28 — удалена legacy-оркестрация (ветка `chore/remove-legacy-orchestration`)

- Убран индикатор «книга изменена» на экране Редактора (решение владельца 28.11): `generateStore.dirtySummary` /
  `setDirtySummary`, порт `setDirtySummary`, поле сессии File `dirtySummary`, разметка `edit-dirty` в `EditPage` и
  её CSS-область, модель `DiffSummary`. Единственным источником значения был ответ удалённого `/regenerate`.
  Индикатор героя (`heroModel.dirtySummary`, `HeroCard`) — другой и не тронут. Паритет: Android убирает тот же
  индикатор (`EditFragment` / `GenerateViewModel`).
- Генератор: убрана отрисовка строк `blocked` / `interrupted` — это состояния legacy-реестра задач, оркестрация v2
  их не выдаёт (`aggregateToPanel` всегда `blocked:false` / `interrupted:false`). Остановленная строка — только
  `failed` (▶ «Продолжить» / ■ «Снять» без изменений). Удалены ключи i18n `task_status_blocked`,
  `task_status_interrupted`, `task_interrupted`, `task_blocked_no_worker` (последние два не использовались).
  Пакет `@animastor/web-generator` не менялся.

## 2026-11-28 — удалены legacy-эндпоинты backend: чистка клиента (ветка `chore/remove-legacy-endpoints`)

- `api/client.ts` `isNoStorePath`: из списка убраны `progress-panel` и `generation*` (роуты удалены на backend,
  `ORCHESTRATION_V2.md` §11.3). Тот же список, что у backend `middleware/no-store.js` и Android `PollRequests.kt`.
- `api/models.ts`: удалены `RegenerateRequest` / `RegenerateResponse` (без использований); `ProgressPanelResponse` /
  `ProgressTask` остаются — это модель строк Генератора (`aggregateToPanel`).
- `features/generation/commandErrors.ts`: отказ старта распознаётся только в форме `/generate`
  (`code: layer_disabled`, `disabled_layers`); форма удалённого `/regenerate` больше не обрабатывается.
- Комментарии про `/regenerate` / `progress-panel` в `frontends/app` обновлены. UI не менялся. Пакеты
  `@animastor/web-*` не менялись (живых вызовов удалённых путей в них нет).
- vitest 475/0 (+1), `tsc --noEmit` OK, `vite build` OK.

## 2026-11-27 — no-store для `/book/:id/generate/*` (ветка `fix/gen-listen-nostore`)

- `api/client.ts` `isNoStorePath`: добавлен `/book/:id/generate(/…)` — `GET /generate/progress` (полл панели) и
  `/generate/stream` идут с `cache: 'no-store'` (О1); `/generate-next` по-прежнему по умолчанию. Тот же список, что у
  backend `middleware/no-store.js` и Android `PollRequests.kt`.
- Тест `client.nostore.test.ts` +4 пути. vitest 474/0, `tsc --noEmit` OK, `vite build` OK.

## 2026-11-27 — generate API v2 (ветка `feat/generate-api-v2`)

- Генератор (`frontends/app`) говорит с новым API оркестрации (ADR ORCHESTRATION_V2 §11.1–11.2):
  `POST /book/:id/generate` `{scope, layers, mode, client_action_id}`, `POST /generate/stop`,
  `GET /generate/progress`, SSE `GET /generate/stream`. Вместо `/regenerate`, `cancel-generation`,
  `cancel-worker` (для слоёв), `progress-panel`; `build_id` из ответа больше не читается
  (`setGenerationBuildId` генерацией не вызывается).
- Диалог масштаба слоя — две кнопки: «Сгенерировать недостающее» (`mode:"missing"`) и
  «Перегенерировать» (`mode:"all"`, `window.confirm`, если область шире сцены). VBook «Сгенерировать всё» — без изменений.
- `client_action_id` = id нажатия (`userAction`); повтор того же id сервер возвращает как `existing`;
  «всё уже готово» (`jobs_created 0`, `skipped_ready > 0`) — отдельный тост.
- Стоп трёх видов: ■ строки → `{command_id}`, ■ раздела → `{layer}`, «Стоп всё» → `{}`; VBook / обложка —
  по-прежнему `cancel-worker` (задача H).
- Прогресс: полл `GET /generate/progress` → `aggregateToPanel` → `computeProgressRows` (пакет
  `@animastor/web-generator` не менялся); SSE `/generate/stream` (`genProgress`, переподключение 1–10 с);
  `/progress-stream` остаётся для событий VBook / анализа.
- Новые файлы: `features/generation/generateApi.ts` (+ `generateApi.test.ts`),
  `state/generateStore.genStream.test.ts`; обновлены тесты генератора и два guard-теста архитектуры.
  vitest 470/0, `tsc --noEmit` OK, `vite build` OK.
- **Совместимость:** нужен backend с `/generate*` (ветка `feat/generate-api-v2` backend).
