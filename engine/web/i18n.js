// Interface language: Russian (default) and English. No build step, no dependencies.
// Static markup: data-i18n="key" (text) and data-i18n-attr="attr:key;attr2:key2".
// Dynamic text: window.I18N.t("key", { name: value }).
(function (root) {
  "use strict";
  const STORAGE_KEY = "webclient.lang";
  const LANGUAGES = ["ru", "en"];
  const DEFAULT_LANG = "ru";

  const dict = {
    // Page metadata
    "meta.title": { ru: "VIRTUALOFF Remote — удалённый рабочий стол в браузере", en: "VIRTUALOFF Remote — remote desktop in your browser" },
    "meta.description": {
      ru: "Браузерный клиент удалённого рабочего стола: подключение по ID устройства и паролю, видео по WebRTC, управление мышью и клавиатурой, работа с телефона и планшета.",
      en: "Browser remote desktop client: connect by device ID and password, WebRTC video, mouse and keyboard control, works on phones and tablets.",
    },
    "meta.shortDescription": {
      ru: "Подключение к удалённому рабочему столу из браузера: видео по WebRTC, управление мышью и клавиатурой, работа с телефона и планшета.",
      en: "Connect to a remote desktop from your browser: WebRTC video, mouse and keyboard control, works on phones and tablets.",
    },
    "meta.keywords": {
      ru: "VIRTUALOFF Remote, удалённый рабочий стол, WebRTC, удалённое управление, подключение из браузера",
      en: "VIRTUALOFF Remote, remote desktop, WebRTC, remote control, browser remote access",
    },
    "meta.locale": { ru: "ru_RU", en: "en_US" },

    // Language switch
    "lang.switch": { ru: "Язык интерфейса", en: "Interface language" },

    // Connection screen
    "intro.title1": { ru: "Удалённый рабочий стол", en: "Remote desktop" },
    "intro.title2": { ru: "прямо в браузере.", en: "right in your browser." },
    "intro.text": {
      ru: "Подключение к компьютеру по ID и паролю — без установки программ.",
      en: "Connect to a computer by ID and password — nothing to install.",
    },
    "connect.panel": { ru: "Подключение к устройству", en: "Connect to a device" },
    "connect.idLabel": { ru: "ID удалённого устройства", en: "Remote device ID" },
    "connect.idPlaceholder": { ru: "Введите ID устройства", en: "Enter the device ID" },
    "connect.pwdLabel": { ru: "Пароль", en: "Password" },
    "connect.pwdPlaceholder": { ru: "Пароль из 6 символов", en: "6-character password" },
    "connect.button": { ru: "Подключиться", en: "Connect" },
    "connect.retrySignaling": { ru: "Переподключиться к серверу", en: "Reconnect to server" },
    "connect.disconnect": { ru: "Отключиться", en: "Disconnect" },
    "connect.initializing": { ru: "Подготовка…", en: "Preparing…" },
    "connect.versionLabel": { ru: "Версия веб-клиента", en: "Web client version" },
    "connect.version": { ru: "версия {version}", en: "version {version}" },
    "resources.nav": { ru: "Ресурсы", en: "Resources" },
    "resources.download": { ru: "Скачать программу", en: "Download the app" },
    "resources.openWeb": { ru: "Открыть веб-клиент", en: "Open web client" },
    "resources.source": { ru: "Исходный код", en: "Source code" },

    // Connection feedback (web_client.js)
    "feedback.enterId": { ru: "Введите ID удалённого устройства", en: "Enter the remote device ID" },
    "feedback.enterPwd": { ru: "Введите пароль из 6 символов", en: "Enter the 6-character password" },
    "feedback.serverConnecting": { ru: "Подключение к серверу…", en: "Connecting to server…" },
    "feedback.serverReconnecting": { ru: "Связь с сервером прервалась, переподключаемся…", en: "Server connection lost, reconnecting…" },
    "feedback.serverUnreachable": { ru: "Не удалось подключиться к серверу, повторите попытку", en: "Could not reach the server, please try again" },
    "feedback.initializing": { ru: "Подготовка подключения…", en: "Preparing connection…" },
    "feedback.timeout": { ru: "Время подключения истекло. Проверьте, что удалённое устройство включено, и повторите", en: "Connection timed out. Check that the remote device is online and try again" },
    "feedback.dropped": { ru: "Соединение прервано. Проверьте сеть и повторите", en: "Connection lost. Check the network and try again" },
    "feedback.serverBusyRetry": { ru: "Сервер занят, повторим автоматически", en: "Server is busy, retrying automatically" },
    "feedback.loginRejected": { ru: "Сервер отклонил вход. Проверьте данные устройства и повторите", en: "Sign-in rejected by the server. Check the device credentials and try again" },
    "feedback.peerConfirming": { ru: "Ждём ответа удалённого устройства…", en: "Waiting for the remote device…" },
    "feedback.peerAccepted": { ru: "Устройство получило запрос, устанавливаем соединение…", en: "Request received by the device, setting up the session…" },
    "feedback.failed": { ru: "Не удалось подключиться, повторите позже", en: "Connection failed, please try again later" },
    "feedback.peerNoResponse": { ru: "Устройство не отвечает. Убедитесь, что оно в сети, и повторите", en: "The device is not responding. Make sure it is online and try again" },
    "feedback.serviceBusy": { ru: "Сервис занят, повторите позже", en: "Service is busy, please try again later" },
    "feedback.noDevice": { ru: "Устройство не найдено", en: "Device not found" },
    "feedback.wrongPassword": { ru: "Неверный пароль", en: "Wrong password" },
    "feedback.invalidConfig": { ru: "Настройки подключения неверны или устарели, повторите", en: "Connection settings are invalid or expired, please try again" },
    "feedback.checkConfig": { ru: "Не удалось подключиться. Проверьте настройки подключения и повторите", en: "Connection failed. Check the connection settings and try again" },
    "feedback.checkNetwork": { ru: "Не удалось подключиться. Проверьте сеть и повторите", en: "Connection failed. Check the network and try again" },
    // Согласие пользователя ПК на прямое подключение (docs/specs/2026-12-16-connect-consent.md).
    "feedback.waitingConsent": { ru: "Ждём разрешения пользователя ПК…", en: "Waiting for the PC user to allow the connection…" },
    "feedback.consentDenied": { ru: "Пользователь отклонил подключение", en: "The user declined the connection" },
    "feedback.consentTimeout": { ru: "Пользователь не ответил за 30 секунд", en: "The user did not respond within 30 seconds" },
    "feedback.consentJoinFailed": { ru: "Пользователь разрешил, но подключиться не удалось — попробуйте ещё раз", en: "The user allowed the connection, but it could not be established — please try again" },
    "feedback.consentUnsupported": { ru: "Программа на ПК не умеет спрашивать разрешение — обновите её или подключитесь по ID и паролю", en: "The program on the PC cannot ask for permission — update it or connect with ID and password" },
    "feedback.interrupted": { ru: "Клиент прервал подключение", en: "The user of the PC ended the connection" },
    "feedback.serverLost": { ru: "Связь с сервером прервалась, повторите позже", en: "Server connection lost, please try again later" },

    // Video overlay
    "video.connecting": { ru: "Подключение…", en: "Connecting…" },
    "video.retry": { ru: "Переподключиться", en: "Reconnect" },
    "video.waitingFrame": { ru: "Ждём изображение с удалённого устройства…", en: "Waiting for the remote screen…" },
    "video.noFrame": { ru: "Изображение так и не пришло — можно переподключиться", en: "Still no picture from the remote device — you can reconnect" },
    "video.recovering": { ru: "Соединение прервано, восстанавливаем…", en: "Connection lost, recovering…" },

    // Route / quality labels
    "route.relay": { ru: "Через ретранслятор", en: "Relay" },
    "route.direct": { ru: "Напрямую", en: "Direct" },
    "route.pending": { ru: "Маршрут уточняется", en: "Route pending" },
    "quality.tooltip": {
      ru: "Буферизация {buffer} мс, декодирование {decode} мс, приём {rate} Мбит/с, потери {loss}%",
      en: "Buffer {buffer} ms, decode {decode} ms, receiving {rate} Mbps, loss {loss}%",
    },

    // Audio
    "audio.on": { ru: "Звук", en: "Sound" },
    "audio.off": { ru: "Без звука", en: "Muted" },
    "audio.mute": { ru: "Выключить звук", en: "Mute" },
    "audio.play": { ru: "Включить звук", en: "Play audio" },

    // In-session menu
    "session.shield": { ru: "Закрыть меню управления", en: "Close control menu" },
    "session.menu": { ru: "Меню удалённого управления", en: "Remote control menu" },
    "session.back": { ru: "Назад", en: "Back" },
    "session.close": { ru: "Закрыть", en: "Close" },
    "session.status": { ru: "Состояние подключения", en: "Connection status" },
    "page.main": { ru: "Удалённое управление", en: "Remote control" },
    "page.video": { ru: "Настройки видео", en: "Video settings" },
    "page.network": { ru: "Состояние сети", en: "Network status" },
    "page.display": { ru: "Монитор", en: "Display" },
    "page.files": { ru: "Передача файлов", en: "File transfer" },
    "page.clipboard": { ru: "Буфер обмена", en: "Clipboard" },
    "page.disconnect": { ru: "Отключение", en: "Disconnect" },
    "tile.viewOnly": { ru: "Только просмотр", en: "View only" },
    "tile.keyboard": { ru: "Клавиатура", en: "Keyboard" },
    "tile.mouse": { ru: "Виртуальная мышь", en: "Virtual mouse" },
    "tile.mouseHide": { ru: "Скрыть мышь", en: "Hide mouse" },
    "tile.fixedPointer": { ru: "Закрепить указатель", en: "Lock pointer" },
    "tile.fixedPointerHint": { ru: "Указатель виртуальной мыши стоит на месте, а наводка — перетаскиванием изображения", en: "Keep the virtual pointer still and drag the picture to aim" },
    "tile.invertWheel": { ru: "Обратная прокрутка", en: "Invert scrolling" },
    "tile.relativeMouse": { ru: "Относительная мышь", en: "Relative mouse" },
    "tile.absoluteMouse": { ru: "Абсолютная мышь", en: "Absolute mouse" },
    "tile.filesBusy": { ru: "Передача файлов ({count})", en: "File transfer ({count})" },
    "mouse.group": { ru: "Виртуальная мышь", en: "Virtual mouse" },
    "mouse.grip": { ru: "Переместить виртуальную мышь", en: "Move virtual mouse" },
    "mouse.gripHint": { ru: "Перетащите или двигайте стрелками", en: "Drag or use the arrow keys to move the panel" },
    "mouse.left": { ru: "Левая кнопка мыши", en: "Left mouse button" },
    "mouse.wheel": { ru: "Колесо мыши", en: "Mouse wheel" },
    "mouse.wheelHint": { ru: "Проведите вверх-вниз или нажимайте стрелки вверх/вниз", en: "Swipe up or down, or use the up/down arrow keys to scroll" },
    "mouse.right": { ru: "Правая кнопка мыши", en: "Right mouse button" },
    "pointer.unlocked": { ru: "Захват мыши снят — щёлкните по изображению, чтобы захватить снова", en: "Pointer released — click the remote screen to lock it again" },
    "pointer.lockFailed": { ru: "Не удалось захватить мышь, включено обычное управление", en: "Pointer lock failed, switched to normal mouse control" },
    "select.default": { ru: "Выбор", en: "Select" },

    // Clipboard page
    "clip.connecting": { ru: "Подключение…", en: "Connecting…" },
    "clip.unsupported": { ru: "Удалённая сторона не поддерживает синхронизацию буфера; управление работает", en: "The remote side does not support clipboard sync; remote control still works" },
    "clip.disconnected": { ru: "Соединение разорвано", en: "Disconnected" },
    "clip.auto": { ru: "Автосинхронизация", en: "Auto sync" },
    "clip.autoOffHint": { ru: "Если включить, скопированный текст будет синхронизироваться, пока открыта эта страница", en: "When on, copied text is synced while this page is open" },
    "clip.autoOnHint": { ru: "Скопированный текст синхронизируется автоматически, пока открыта эта страница", en: "Copied text is synced automatically while this page is open" },
    "clip.limited": { ru: "Доступ ограничен — отправляйте и копируйте вручную", en: "Limited permissions — send or copy manually" },
    "clip.manual": { ru: "Передать текст вручную", en: "Transfer text manually" },
    "clip.sendLocal": { ru: "Отправить на удалённый ПК", en: "Send to remote" },
    "clip.copyRemote": { ru: "Скопировать сюда", en: "Copy to this device" },
    "clip.localLabel": { ru: "Текст для отправки", en: "Text to send" },
    "clip.localPlaceholder": { ru: "Вставьте или введите текст", en: "Paste or type text" },
    "clip.send": { ru: "Отправить", en: "Send" },
    "clip.remoteLabel": { ru: "Текст с удалённого ПК", en: "Remote text" },
    "clip.remotePlaceholder": { ru: "Текста пока нет", en: "No remote text yet" },
    "clip.note": { ru: "Только обычный текст · до 128 КБ · очищается после отключения", en: "Plain text only · up to 128 KB · cleared on disconnect" },
    "clip.remoteWriteFailed": { ru: "Удалённая сторона не смогла записать буфер обмена, повторите.", en: "The remote side could not write the clipboard, please retry." },
    "clip.remoteReady": { ru: "Текст с удалённого ПК получен", en: "Remote text is ready" },
    "clip.viewOnly": { ru: "Только просмотр", en: "View only" },
    "clip.notReady": { ru: "Буфер обмена не подключён. Обновите программу на удалённом ПК и переподключитесь.", en: "Clipboard is not connected. Update the remote app and reconnect." },
    "clip.busy": { ru: "Идёт синхронизация буфера, повторите чуть позже.", en: "Clipboard sync in progress, please retry shortly." },
    "clip.empty": { ru: "В буфере обмена нет текста.", en: "The clipboard has no text." },
    "clip.tooLarge": { ru: "Текст длиннее 128 КБ.", en: "Clipboard text exceeds 128 KB." },
    "clip.nullChar": { ru: "Текст содержит недопустимый нулевой символ.", en: "Text contains an unsupported null character." },
    "clip.networkBusy": { ru: "Сеть занята, повторите чуть позже.", en: "Network is busy, please retry shortly." },
    "clip.cannotSend": { ru: "Через текущее соединение буфер обмена отправить нельзя.", en: "The clipboard cannot be sent over this connection." },
    "clip.timeout": { ru: "Удалённая сторона не подтвердила запись буфера, повторите.", en: "Timed out waiting for the remote clipboard, please retry." },
    "clip.sendFailed": { ru: "Не удалось отправить буфер обмена. Переподключитесь и повторите.", en: "Clipboard send failed. Reconnect and try again." },
    "clip.pasteManually": { ru: "Вставьте текст в поле ручной отправки", en: "Paste the text into the manual field" },
    "clip.sent": { ru: "Отправлено на удалённый ПК", en: "Sent to remote" },
    "clip.readFailed": { ru: "Не удалось прочитать буфер обмена — вставьте текст вручную", en: "Could not read the clipboard — paste the text manually" },
    "clip.autoNeedsHttps": { ru: "Для автосинхронизации нужен HTTPS или localhost и доступ браузера к буферу обмена.", en: "Auto sync needs HTTPS or localhost and browser clipboard permission." },
    "clip.localSynced": { ru: "Текст с этого устройства передан на удалённый ПК.", en: "Local text synced to remote." },
    "clip.autoPaused": { ru: "Автосинхронизация приостановлена — отправляйте и копируйте вручную.", en: "Auto sync paused — send or copy manually." },
    "clip.selectRemote": { ru: "Выделите текст с удалённого ПК и скопируйте", en: "Select the remote text and copy it" },
    "clip.copied": { ru: "Скопировано на это устройство", en: "Copied to this device" },
    "clip.writeFailed": { ru: "Не удалось записать в буфер обмена — выделите текст и скопируйте", en: "Could not write the clipboard — select the text and copy it" },
    "clip.localReadFailed": { ru: "Не удалось прочитать буфер обмена этого устройства — отправьте текст через меню «Буфер обмена».", en: "Could not read the local clipboard — send text from the Clipboard menu." },
    "clip.sentPasted": { ru: "Отправлено и вставлено на удалённом ПК.", en: "Sent and pasted on the remote." },
    "clip.closed": { ru: "Канал буфера обмена закрыт.", en: "Clipboard connection closed." },

    // Video settings page
    "video.resolution": { ru: "Разрешение удалённого экрана", en: "Remote screen resolution" },
    "video.waitingHost": { ru: "Ждём данные от удалённого ПК…", en: "Waiting for the remote device…" },
    "video.unsupportedDevice": { ru: "Устройство не поддерживает", en: "Not supported by the device" },
    "video.current": { ru: " (текущее)", en: " (current)" },
    "video.quality": { ru: "Качество видео", en: "Video quality" },
    "video.qualityLow": { ru: "Низкое", en: "Low" },
    "video.qualityMedium": { ru: "Среднее", en: "Medium" },
    "video.qualityHigh": { ru: "Высокое", en: "High" },
    "video.frameRate": { ru: "Предел частоты кадров", en: "Frame rate limit" },
    "video.preference": { ru: "Приоритет", en: "Priority" },
    "video.prefSmooth": { ru: "Плавность", en: "Smoothness" },
    "video.prefSharp": { ru: "Чёткость", en: "Sharpness" },
    "video.prefBalanced": { ru: "Баланс", en: "Balanced" },
    "video.retry": { ru: "Повторить", en: "Retry" },
    "video.settingsUnavailable": { ru: "Можно изменить после подключения, если удалённый ПК это поддерживает.", en: "Adjustable once connected, if the remote device supports it." },
    "video.settingsFailed": { ru: "Не удалось применить, повторите.", en: "Could not apply, please retry." },
    "video.applying": { ru: "Применяем…", en: "Applying…" },
    "video.resolutionUnavailable": { ru: "Можно изменить после подключения.", en: "Adjustable once connected." },
    "video.resolutionPending": { ru: "Ждём подтверждения от удалённого ПК…", en: "Waiting for the remote computer to confirm…" },
    "video.resolutionFailed": { ru: "Не удалось сменить разрешение, выберите его ещё раз.", en: "Could not change the resolution, please select it again." },
    "video.resolutionNone": { ru: "Удалённый ПК не сообщил доступные разрешения для этого монитора.", en: "The remote device reported no available resolutions for this display." },
    "video.resolutionNotSaved": { ru: "Разрешение изменено, но браузер не смог сохранить эту настройку.", en: "Resolution applied, but the browser could not save this setting." },

    // Display page
    "display.current": { ru: "Текущий монитор", en: "Current display" },
    "display.waiting": { ru: "Ждём изображение…", en: "Waiting for the remote screen…" },

    // Network page
    "net.resolution": { ru: "Разрешение", en: "Resolution" },
    "net.fps": { ru: "Частота кадров", en: "Frame rate" },
    "net.bitrate": { ru: "Скорость приёма видео", en: "Video receive rate" },
    "net.loss": { ru: "Потери пакетов видео", en: "Video packet loss" },
    "net.rtt": { ru: "Задержка (туда-обратно)", en: "Round-trip time" },
    "net.buffer": { ru: "Буферизация", en: "Jitter buffer" },
    "net.decode": { ru: "Декодирование", en: "Decode time" },
    "net.route": { ru: "Тип соединения", en: "Connection type" },
    "unit.ms": { ru: "мс", en: "ms" },
    "unit.fps": { ru: "к/с", en: "fps" },
    "unit.mbps": { ru: "Мбит/с", en: "Mbps" },
    "unit.B": { ru: "Б", en: "B" },
    "unit.KB": { ru: "КБ", en: "KB" },
    "unit.MB": { ru: "МБ", en: "MB" },
    "unit.GB": { ru: "ГБ", en: "GB" },

    // Files page (in-session menu)
    "files.waiting": { ru: "Ждём подключения файлового канала…", en: "Waiting for the file channel…" },
    "files.select": { ru: "Выбрать и отправить файлы", en: "Choose files to send" },
    "files.storage": { ru: "Полученные файлы сохраняются в папку загрузок браузера по мере передачи.", en: "Received files are saved to the browser's download folder as they arrive." },
    "files.storageFull": { ru: "Полученные файлы сохраняются в папку загрузок браузера по мере передачи. Папка — по настройкам браузера.", en: "Received files are saved to the browser's download folder as they arrive, using your browser settings." },
    "files.noStreaming": { ru: "На этой странице нельзя принимать файлы потоком: откройте её по HTTPS или localhost в браузере с поддержкой Service Worker. Отправлять файлы можно.", en: "This page cannot stream downloads: open it over HTTPS or localhost in a browser with Service Worker support. You can still send files." },
    "files.unsupported": { ru: "Удалённая программа не поддерживает передачу файлов с веб-клиентом — обновите её.", en: "The remote app does not support file transfer with the web client — please update it." },
    "files.channelClosed": { ru: "Файловый канал закрыт, переподключитесь.", en: "File channel closed, please reconnect." },
    "files.list": { ru: "Журнал передачи файлов", en: "File transfer history" },
    "files.empty": { ru: "Передач пока нет", en: "No transfers yet" },
    "files.progress": { ru: "{name}: ход передачи", en: "{name} transfer progress" },
    "files.cancel": { ru: "Отмена", en: "Cancel" },
    "files.cancelSend": { ru: "Отменить отправку {name}", en: "Cancel sending {name}" },
    "files.cancelReceive": { ru: "Отменить приём {name}", en: "Cancel receiving {name}" },
    "files.removeRecord": { ru: "Убрать запись {name}", en: "Remove record {name}" },
    "files.remove": { ru: "Убрать", en: "Remove" },
    "dir.send": { ru: "Отправка", en: "Sending" },
    "dir.receive": { ru: "Приём", en: "Receiving" },
    "status.queued": { ru: "В очереди", en: "Queued" },
    "status.sending": { ru: "Отправляется", en: "Sending" },
    "status.receiving": { ru: "Принимается", en: "Receiving" },
    "status.saving": { ru: "Сохраняется", en: "Saving" },
    "status.completed": { ru: "Готово", en: "Completed" },
    "status.failed": { ru: "Ошибка", en: "Failed" },
    "status.cancelled": { ru: "Отменено", en: "Cancelled" },

    // Disconnect page
    "disconnect.confirm": { ru: "Отключиться от удалённого устройства?", en: "Disconnect from the remote device?" },
    "disconnect.detail1": { ru: "Текущие передачи и загрузки будут остановлены.", en: "Ongoing transfers and downloads will stop." },
    "disconnect.detail2": { ru: "Уже скачанные файлы сохранятся.", en: "Files already downloaded are kept." },
    "disconnect.cancel": { ru: "Отмена", en: "Cancel" },

    // File transfer engine (file_transfer.js, file_download.js)
    "ft.noStreaming": { ru: "На этой странице нельзя скачивать потоком: откройте её по HTTPS или localhost в браузере с поддержкой Service Worker.", en: "This page cannot stream downloads: open it over HTTPS or localhost in a browser with Service Worker support." },
    "ft.downloadInterrupted": { ru: "Загрузка в браузере прервана. Проверьте разрешение на загрузки и свободное место, затем отправьте снова.", en: "The browser download was interrupted. Check download permissions and free space, then send again." },
    "ft.channelClosed": { ru: "Файловый канал закрыт, переподключитесь.", en: "File channel closed, please reconnect." },
    "ft.channelError": { ru: "Ошибка файлового канала, переподключитесь.", en: "File channel error, please reconnect." },
    "ft.channelNotReady": { ru: "Файловый канал ещё не готов, переподключитесь.", en: "File channel is not ready, please reconnect." },
    "ft.receiveQueueFull": { ru: "Очередь приёма переполнена. Проверьте скорость записи на диск и повторите.", en: "Receive queue is full. Check local storage speed and try again." },
    "ft.processingFailed": { ru: "Ошибка обработки файла. Переподключитесь и повторите.", en: "File processing failed. Reconnect and try again." },
    "ft.notReadyRetry": { ru: "Файловый канал ещё не готов, повторите чуть позже.", en: "File channel is not ready, please retry shortly." },
    "ft.queueFull": { ru: "Очередь передачи заполнена — дождитесь окончания текущих задач.", en: "Transfer queue is full — wait for current tasks to finish." },
    "ft.invalidFile": { ru: "Слишком длинное имя или неверный размер файла, выберите заново.", en: "File name too long or invalid file size, please choose again." },
    "ft.viewOnly": { ru: "Только просмотр", en: "View only" },
    "ft.readFailed": { ru: "Не удалось прочитать или отправить файл, выберите заново.", en: "Could not read or send the file, please choose again." },
    "ft.remoteRejected": { ru: "Удалённая сторона отменила передачу или не смогла сохранить файл.", en: "The remote side cancelled or could not save the file." },
    "ft.ackCongested": { ru: "Канал подтверждений перегружен, переподключитесь.", en: "File acknowledgement channel congested, please reconnect." },
    "ft.ackFailed": { ru: "Не удалось отправить подтверждение, переподключитесь.", en: "Failed to send file acknowledgement, please reconnect." },
    "ft.remoteCancelled": { ru: "Отменено удалённой стороной.", en: "Cancelled by the remote side." },
    "ft.invalidData": { ru: "Получены неверные данные файла, передача остановлена.", en: "Invalid file data received, transfer stopped." },
    "ft.tooManyRecords": { ru: "Слишком много задач или записей — уберите завершённые и повторите.", en: "Too many tasks or records — remove finished ones and try again." },
    "ft.badName": { ru: "Неверная кодировка имени файла, приём невозможен.", en: "Invalid file name encoding, cannot receive." },
    "ft.savedToDirectory": { ru: "Сохранено в папку на этом устройстве.", en: "Saved to the local folder." },
    "ft.savedToDownloads": { ru: "Передано в загрузки браузера — результат смотрите в списке загрузок.", en: "Handed to browser downloads — check the download list for the result." },
    "ft.receiveCancelled": { ru: "Приём отменён.", en: "Receive cancelled." },
    "ft.ackTimeout": { ru: "Удалённая сторона не подтвердила приём, повторите.", en: "Timed out waiting for remote confirmation, please retry." },
    "ft.receiveTimeout": { ru: "Время приёма истекло — попросите отправить снова.", en: "Receive timed out — ask the remote side to send again." },
    "ft.ended": { ru: "Соединение завершено.", en: "Connection ended." },

    // Directory browser (file_browser.js)
    "fb.timeout": { ru: "Папка не ответила вовремя, повторите.", en: "Directory request timed out, please retry." },
    "fb.disconnected": { ru: "Соединение завершено.", en: "Connection ended." },
    "fb.directoryUnavailable": { ru: "Не удалось открыть папку. Проверьте путь и права доступа.", en: "Cannot open the folder. Check the path and access rights." },
    "fb.directoryNotWritable": { ru: "Нельзя записать в папку. Выдайте доступ заново или проверьте свободное место.", en: "Cannot write to the folder. Grant access again or check free space." },
    "fb.fileUnreadable": { ru: "Не удалось прочитать файл, выберите заново.", en: "Cannot read the file, please choose again." },
    "fb.symbolicLink": { ru: "Символические ссылки пока не поддерживаются.", en: "Symbolic links are not supported yet." },
    "fb.tooManyFiles": { ru: "За раз можно отправить не больше 4096 файлов и папок — разбейте на части.", en: "Up to 4096 files and folders per send — please split the selection." },
    "fb.tooManySelected": { ru: "За раз можно выбрать не больше 256 элементов — отправьте частями.", en: "Up to 256 items per selection — please send in batches." },
    "fb.unsupported": { ru: "Удалённая программа не поддерживает просмотр папок — обновите её.", en: "The remote app does not support folder browsing — please update it." },
    "fb.incomplete": { ru: "Удалённая сторона прислала неполный список. Обновите программу и повторите.", en: "The remote side returned an incomplete listing. Update the app and retry." },
    "fb.listingExpired": { ru: "Список папки устарел — обновите и повторите.", en: "The folder listing expired — refresh and retry." },
    "fb.invalidListing": { ru: "Неверные данные о папке, обновите и повторите.", en: "Invalid folder data, refresh and retry." },
    "fb.invalidPath": { ru: "Неверный путь к папке.", en: "Invalid folder path." },
    "fb.invalidRequest": { ru: "Неверный запрос к файлам.", en: "Invalid file request." },
    "fb.busy": { ru: "Слишком много задач передачи, повторите чуть позже.", en: "Too many transfers, please retry shortly." },
    "fb.browserNotOpen": { ru: "Сначала откройте окно передачи файлов на другой стороне.", en: "Open the file transfer window on the other side first." },
    "fb.chooseDirectory": { ru: "Сначала выберите папку на этом устройстве.", en: "Choose a local folder first." },
    "fb.folderDownload": { ru: "Чтобы принять папку, выдайте доступ к папке на этом устройстве (нужен браузер с такой возможностью).", en: "To receive a folder, grant access to a local folder (requires a browser that supports it)." },
    "fb.selectedFiles": { ru: "Выбранные файлы", en: "Selected files" },
    "fb.remoteSendFailed": { ru: "Удалённая сторона не смогла отправить, повторите.", en: "The remote side failed to send, please retry." },
    "fb.queued": { ru: "Добавлено в очередь · файлы с одинаковым именем сохраняются под новым", en: "Added to the queue · duplicate names are saved under a new name" },
    "fb.requestedLocal": { ru: "Запрос отправлен · файлы сохранятся в текущую папку этого устройства", en: "Requested · files will be saved to the current local folder" },
    "fb.requestedDownloads": { ru: "Запрос отправлен · файлы сохранятся в загрузки браузера", en: "Requested · files will be saved to browser downloads" },
    "host.webBrowser": { ru: "Веб-браузер", en: "Web browser" },

    // File manager dialog (file_manager.js)
    "fm.title": { ru: "Передача файлов", en: "File transfer" },
    "fm.refresh": { ru: "Обновить", en: "Refresh" },
    "fm.close": { ru: "Закрыть передачу файлов", en: "Close file transfer" },
    "fm.local": { ru: "Это устройство", en: "This device" },
    "fm.remote": { ru: "Удалённый ПК", en: "Remote" },
    "fm.paneAria": { ru: "Файлы: {side}", en: "{side} files" },
    "fm.filter": { ru: "Фильтр по имени", en: "Filter by name" },
    "fm.filterAria": { ru: "Фильтр файлов: {side}", en: "Filter {side} files" },
    "fm.up": { ru: "Папка выше", en: "Parent folder" },
    "fm.pathAria": { ru: "Путь: {side}", en: "{side} path" },
    "fm.tree": { ru: "Обзор папок", en: "Browse folders" },
    "fm.selectAll": { ru: "Выбрать все: {side}", en: "Select all {side} files" },
    "fm.colName": { ru: "Имя", en: "Name" },
    "fm.colModified": { ru: "Изменён", en: "Modified" },
    "fm.colSize": { ru: "Размер", en: "Size" },
    "fm.listAria": { ru: "Список файлов: {side}", en: "{side} file list" },
    "fm.sortAria": { ru: "Сортировка: {side}", en: "{side} sort order" },
    "fm.sortNameAsc": { ru: "Имя ↑", en: "Name ↑" },
    "fm.sortNameDesc": { ru: "Имя ↓", en: "Name ↓" },
    "fm.sortDateDesc": { ru: "Дата ↓", en: "Date ↓" },
    "fm.sortDateAsc": { ru: "Дата ↑", en: "Date ↑" },
    "fm.sortSizeDesc": { ru: "Размер ↓", en: "Size ↓" },
    "fm.sortSizeAsc": { ru: "Размер ↑", en: "Size ↑" },
    "fm.hiddenFiles": { ru: "Скрытые файлы", en: "Hidden files" },
    "fm.items": { ru: "Элементов: {count}", en: "{count} items" },
    "fm.itemsSelected": { ru: "Элементов: {count} · выбрано {selected}", en: "{count} items · {selected} selected" },
    "fm.hint": { ru: "Двойной щелчок открывает папку, перетащите на другую сторону для отправки", en: "Double-click to open a folder, drag to the other side to send" },
    "fm.sendToRemote": { ru: "Отправить на удалённый ПК", en: "Send to remote" },
    "fm.sendToLocal": { ru: "Отправить сюда", en: "Send to this device" },
    "fm.tasksNone": { ru: "Передачи · нет задач", en: "Transfers · none" },
    "fm.tasksHeading": { ru: "Передачи · {summary}", en: "Transfers · {summary}" },
    "fm.tasksCount": { ru: "задач: {count}", en: "{count} tasks" },
    "fm.tasksCountBusy": { ru: "задач: {count}, в работе: {busy}", en: "{count} tasks, {busy} in progress" },
    "fm.clearDone": { ru: "Убрать завершённые", en: "Clear finished" },
    "fm.openFolder": { ru: "Открыть папку", en: "Open folder" },
    "fm.opFailed": { ru: "Не получилось, повторите.", en: "Operation failed, please retry." },
    "fm.reading": { ru: "Читаем папку…", en: "Reading folder…" },
    "fm.readingCount": { ru: "Читаем: {count} элем.…", en: "Reading {count} items…" },
    "fm.readingCountTotal": { ru: "Читаем: {count} / {total} элем.…", en: "Reading {count} / {total} items…" },
    "fm.chooseLocalDir": { ru: "Выберите папку на этом устройстве", en: "Choose a local folder" },
    "fm.remoteDefaultDir": { ru: "Папка приёма по умолчанию на удалённом ПК", en: "Remote default receive folder" },
    "fm.enterPath": { ru: "Введите путь и нажмите Enter", en: "Type a path and press Enter" },
    "fm.chooseLocalToBrowse": { ru: "Выберите папку на этом устройстве для просмотра", en: "Choose a local folder to browse" },
    "fm.waitingRemoteCaps": { ru: "Ждём, что умеет удалённая сторона…", en: "Waiting for remote folder support…" },
    "fm.remoteUsesDefault": { ru: "Удалённый ПК принимает файлы в папку по умолчанию", en: "The remote side uses its default receive folder" },
    "fm.noMatches": { ru: "Нет подходящих файлов", en: "No matching files" },
    "fm.emptyDir": { ru: "Папка пуста", en: "This folder is empty" },
    "fm.grantHint": { ru: "После выдачи доступа можно просматривать, отправлять и принимать папки", en: "After granting access you can browse, send and receive folders" },
    "fm.pickHint": { ru: "Выберите файлы или папку для отправки; принятые файлы сохраняются в загрузки браузера", en: "Choose files or a folder to send; received files go to browser downloads" },
    "fm.chooseDir": { ru: "Выбрать папку", en: "Choose folder" },
    "fm.chooseFiles": { ru: "Выбрать файлы", en: "Choose files" },
    "fm.updateForBrowse": { ru: "Файлы отправлять можно; чтобы смотреть папки удалённого ПК, обновите программу на нём", en: "You can still send files; update the remote app to browse its folders" },
    "fm.clearFilter": { ru: "Сбросить фильтр", en: "Clear filter" },
    "fm.sortHint": { ru: "{label}, щёлкните для сортировки", en: "{label}, click to sort" },
    "fm.selectEntry": { ru: "Выбрать {name}", en: "Select {name}" },
    "fm.symlink": { ru: " · символическая ссылка", en: " · symbolic link" },
    "fm.folderViaChooser": { ru: "В этом браузере папку можно отправить только через «Выбрать папку».", en: "In this browser, send folders with “Choose folder”." },
    "fm.droppedFiles": { ru: "Перетащенные файлы", en: "Dropped files" },
    "fm.root": { ru: "Корень", en: "Root" },
    "fm.home": { ru: "Домашняя папка", en: "Home" },
    "fm.changeDir": { ru: "Сменить папку", en: "Change folder" },
    "fm.drives": { ru: "Диски", en: "Drives" },
    "fm.expand": { ru: "Развернуть {name}", en: "Expand {name}" },
    "fm.noSubdirs": { ru: "Нет вложенных папок", en: "No subfolders" },
    "fm.noSubdirsHere": { ru: "В этой папке нет вложенных папок", en: "This folder has no subfolders" },
    "fm.remoteNoTransfer": { ru: "Удалённая программа не поддерживает передачу файлов — обновите её", en: "The remote app does not support file transfer — please update it" },
    "fm.waitingChannel": { ru: "Ждём подключения файлового канала…", en: "Waiting for the file channel…" },
    "fm.preparing": { ru: "Готовим передачу…", en: "Preparing transfer…" },
    "fm.selectedTo": { ru: "Выбрано: {count} · {target}", en: "{count} selected · {target}" },
    "fm.targetRemote": { ru: "отправка в текущую папку удалённого ПК", en: "send to the current remote folder" },
    "fm.targetLocal": { ru: "отправка в текущую папку этого устройства", en: "send to the current local folder" },
    "fm.targetDownloads": { ru: "сохранение в загрузки браузера", en: "save to browser downloads" },
    "fm.noTasks": { ru: "Передач пока нет", en: "No transfers yet" },
    "fm.cancel": { ru: "Отмена", en: "Cancel" },
    "fm.cancelDirection": { ru: "Отменить: {direction} {name}", en: "Cancel {direction} {name}" },
    "fm.removeRecord": { ru: "Убрать запись {name}", en: "Remove record {name}" },
    "fm.progress": { ru: "{name}: {direction}, ход", en: "{name} {direction} progress" },
  };

  function readStoredLang() {
    try {
      const value = root.localStorage && root.localStorage.getItem(STORAGE_KEY);
      return LANGUAGES.includes(value) ? value : null;
    } catch (_) {
      return null; // Storage may be disabled; fall back to the default language.
    }
  }

  let lang = readStoredLang() || DEFAULT_LANG;

  function t(key, params) {
    const entry = dict[key];
    let text = entry ? (entry[lang] ?? entry[DEFAULT_LANG]) : key;
    if (params) {
      text = text.replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match);
    }
    return text;
  }

  // Parses "placeholder:key;aria-label:key2" into [["placeholder", "key"], ...].
  function parseAttrSpec(spec) {
    return String(spec || "").split(";").map(part => part.trim()).filter(Boolean)
      .map(part => { const index = part.indexOf(":"); return [part.slice(0, index).trim(), part.slice(index + 1).trim()]; })
      .filter(([attr, key]) => attr && key && /^[a-z][a-z0-9-]*$/i.test(attr));
  }

  function apply(scope) {
    const doc = root.document;
    const base = scope || doc;
    if (!base || typeof base.querySelectorAll !== "function") return;
    if (doc && doc.documentElement) doc.documentElement.lang = lang;
    base.querySelectorAll("[data-i18n]").forEach(node => { node.textContent = t(node.dataset.i18n); });
    base.querySelectorAll("[data-i18n-attr]").forEach(node => {
      for (const [attr, key] of parseAttrSpec(node.dataset.i18nAttr)) node.setAttribute(attr, t(key));
    });
    base.querySelectorAll("[data-lang-switch] [data-lang]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
    });
  }

  function setLang(code) {
    if (!LANGUAGES.includes(code)) return false;
    lang = code;
    try { root.localStorage && root.localStorage.setItem(STORAGE_KEY, code); } catch (_) { /* Keep the choice for this page only. */ }
    apply(root.document);
    if (typeof root.dispatchEvent === "function" && typeof root.CustomEvent === "function") {
      root.dispatchEvent(new root.CustomEvent("i18n:change", { detail: { lang } }));
    }
    return true;
  }

  root.I18N = {
    get lang() { return lang; },
    languages: LANGUAGES.slice(),
    t, setLang, apply,
    has: key => Object.prototype.hasOwnProperty.call(dict, key),
    keys: () => Object.keys(dict),
    entry: key => dict[key] ? { ...dict[key] } : undefined,
  };

  const doc = root.document;
  if (doc && typeof doc.addEventListener === "function") {
    doc.addEventListener("click", event => {
      const button = event.target && typeof event.target.closest === "function"
        ? event.target.closest("[data-lang-switch] [data-lang]") : null;
      if (button) setLang(button.dataset.lang);
    });
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", () => apply(doc));
    else apply(doc);
  }
})(window);
