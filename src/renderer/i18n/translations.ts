import type { LocaleCode, SiteId } from '../../shared/types';

export interface Translations {
  appName: string;
  assistantName: (site: SiteId) => string;
  compactRestore: string;
  compactMinimize: string;
  hideOverlay: string;
  tabChat: string;
  tabThreads: string;
  tabContext: string;
  tabProfiles: string;
  tabMemory: string;
  tabSettings: string;
  envProd: string;
  envLocal: string;
  loginTitle: string;
  loginSubtitle: (siteName: string) => string;
  loginField: string;
  passwordField: string;
  loginSubmit: string;
  loginBusy: string;
  openSiteTariffs: string;
  openSiteCabinet: string;
  logoutBtn: string;
  noPlan: string;
  chargesLeft: string;
  gameModLockedTitle: string;
  gameModLockedDesc: string;
  newChat: string;
  inputPlaceholder: string;
  sendBtn: string;
  stopBtn: string;
  speakBtn: string;
  stopSpeakBtn: string;
  autoSpeakLabel: string;
  reasoningNone: string;
  reasoningLow: string;
  reasoningHigh: string;
  reasoningLocked: (plan: string) => string;
  contextTitle: string;
  contextLockedBadge: string;
  contextAutoDetected: string;
  contextNotRunning: string;
  contextFromSave: string;
  contextRefreshBtn: string;
  contextApplySaveBtn: string;
  fieldCharName: string;
  fieldRaceFaction: string;
  fieldLevelRank: string;
  fieldLocation: string;
  fieldBossOrQuest: string;
  fieldNotes: string;
  profilesTitle: string;
  profilesLockedDesc: string;
  profileSlot: string;
  profileActive: string;
  profileActivate: string;
  profileDeactivate: string;
  profileSave: string;
  profileDelete: string;
  profileGear: string;
  memoryTitle: string;
  memoryLockedDesc: string;
  memoryPlaceholder: string;
  memoryAllProfiles: string;
  memoryAddBtn: string;
  memoryEmpty: string;
  threadsTitle: string;
  threadsEmpty: string;
  threadsSyncBtn: string;
  settingsTitle: string;
  settingsHostLabel: string;
  settingsGamePackLabel: string;
  settingsAutoSwitchProcess: string;
  settingsHotkeyLabel: string;
  settingsApplyHotkey: string;
  settingsOpacityLabel: string;
  settingsSkyrimDir: string;
  settingsAnomalyDir: string;
  settingsBrowseBtn: string;
  settingsAutoFillSave: string;
  settingsVoiceLabel: string;
  settingsVoiceDefault: string;
  settingsRateLabel: string;
  settingsDeviceLabel: string;
  settingsSavedToast: string;
  quitAppBtn: string;
  sourcesLabel: string;
  entitiesLabel: string;
  cachedZeroCharges: string;
  syncFailedWarn: string;
}

const RU: Translations = {
  appName: 'SnegmirOverlay',
  assistantName: (site) => (site === 'requiembase' ? 'Снегмир' : 'Исполнитель желаний'),
  compactRestore: 'Развернуть',
  compactMinimize: 'Компактный режим',
  hideOverlay: 'Скрыть оверлей',
  tabChat: 'Чат',
  tabThreads: 'История',
  tabContext: 'Ситуация',
  tabProfiles: 'Профили (3)',
  tabMemory: 'Память',
  tabSettings: 'Настройки',
  envProd: 'Продакшен',
  envLocal: 'Локальный стенд',
  loginTitle: 'Вход в оверлей',
  loginSubtitle: (siteName) => `Используйте ник или e-mail аккаунта ${siteName}`,
  loginField: 'Ник или e-mail',
  passwordField: 'Пароль',
  loginSubmit: 'Привязать и войти',
  loginBusy: 'Подключение…',
  openSiteTariffs: 'Тарифы на сайте ↗',
  openSiteCabinet: 'Личный кабинет ↗',
  logoutBtn: 'Выйти',
  noPlan: 'Без тарифа',
  chargesLeft: 'зарядов',
  gameModLockedTitle: 'Оверлей доступен с тарифа «Адепт»',
  gameModLockedDesc: 'Для общения из игры нужен активный тариф «Адепт» или «Эксперт» и положительный баланс зарядов.',
  newChat: '+ Новый диалог',
  inputPlaceholder: 'Спросите по сборке…',
  sendBtn: 'Спросить',
  stopBtn: 'Стоп',
  speakBtn: 'Озвучить',
  stopSpeakBtn: 'Стоп',
  autoSpeakLabel: 'Автоозвучка',
  reasoningNone: 'Базовый',
  reasoningLow: 'Лёгкое',
  reasoningHigh: 'Глубокое',
  reasoningLocked: (plan) => `Доступно с тарифа «${plan}»`,
  contextTitle: 'Текущая ситуация в игре (Read-Only)',
  contextLockedBadge: 'Передача контекста в ИИ — с тарифа «Адепт»',
  contextAutoDetected: 'Обнаружен процесс:',
  contextNotRunning: 'Игра сейчас не запущена (доступен ручной выбор сборки)',
  contextFromSave: 'Последнее сохранение:',
  contextRefreshBtn: 'Перечитать сейв',
  contextApplySaveBtn: 'Заполнить из сейва',
  fieldCharName: 'Имя персонажа',
  fieldRaceFaction: 'Раса',
  fieldLevelRank: 'Уровень',
  fieldLocation: 'Локация',
  fieldBossOrQuest: 'Босс / Текущий квест',
  fieldNotes: 'Заметка / Снаряжение',
  profilesTitle: '3 профиля персонажей',
  profilesLockedDesc: 'Управление 3 профилями персонажей синхронизируется с сайтом и доступно на тарифе «Эксперт».',
  profileSlot: 'Слот',
  profileActive: 'Активен',
  profileActivate: 'Сделать активным',
  profileDeactivate: 'Снять активный профиль',
  profileSave: 'Сохранить профиль',
  profileDelete: 'Очистить слот',
  profileGear: 'Экипировка / Перки / Оружие',
  memoryTitle: 'Память между сессиями (до 25 фактов)',
  memoryLockedDesc: 'Долгосрочная память между сессиями доступна на тарифе «Эксперт».',
  memoryPlaceholder: 'Например: Играю через двуручный меч и тяжёлую броню без магии…',
  memoryAllProfiles: 'Для всех профилей',
  memoryAddBtn: 'Запомнить',
  memoryEmpty: 'Пока нет сохранённых фактов.',
  threadsTitle: 'История диалогов',
  threadsEmpty: 'Диалогов по выбранной сборке пока нет.',
  threadsSyncBtn: 'Обновить',
  settingsTitle: 'Настройки оверлея',
  settingsHostLabel: 'Сервер подключения',
  settingsGamePackLabel: 'Сборка Skyrim Requiem',
  settingsAutoSwitchProcess: 'Автопереключение сайта по запущенному exe игры',
  settingsHotkeyLabel: 'Глобальный хоткей показа / скрытия',
  settingsApplyHotkey: 'Применить',
  settingsOpacityLabel: 'Непрозрачность фона',
  settingsSkyrimDir: 'Папка сохранений Skyrim SE (.ess, только чтение)',
  settingsAnomalyDir: 'Папка Anomaly / GAMMA (.scop и logs, только чтение)',
  settingsBrowseBtn: 'Обзор…',
  settingsAutoFillSave: 'Автоматически обновлять ситуацию из свежего сохранения',
  settingsVoiceLabel: 'Голос озвучки (TTS)',
  settingsVoiceDefault: 'Системный по умолчанию',
  settingsRateLabel: 'Скорость речи',
  settingsDeviceLabel: 'Устройство',
  settingsSavedToast: 'Настройки сохранены',
  quitAppBtn: 'Выйти из SnegmirOverlay',
  sourcesLabel: 'Источники базы:',
  entitiesLabel: 'Карточки:',
  cachedZeroCharges: '0 зарядов',
  syncFailedWarn: 'Ответ получен, но синхронизация истории временно недоступна',
};

const EN: Translations = {
  appName: 'SnegmirOverlay',
  assistantName: (site) => (site === 'requiembase' ? 'Snegmir' : 'Wish Granter'),
  compactRestore: 'Expand',
  compactMinimize: 'Compact bar',
  hideOverlay: 'Hide overlay',
  tabChat: 'Chat',
  tabThreads: 'Threads',
  tabContext: 'Situation',
  tabProfiles: 'Profiles (3)',
  tabMemory: 'Memory',
  tabSettings: 'Settings',
  envProd: 'Production',
  envLocal: 'Local Stand',
  loginTitle: 'Overlay Sign In',
  loginSubtitle: (siteName) => `Sign in with your ${siteName} username or email`,
  loginField: 'Username or Email',
  passwordField: 'Password',
  loginSubmit: 'Link Device & Sign In',
  loginBusy: 'Connecting…',
  openSiteTariffs: 'Plans on site ↗',
  openSiteCabinet: 'Account Cabinet ↗',
  logoutBtn: 'Sign Out',
  noPlan: 'No active plan',
  chargesLeft: 'charges',
  gameModLockedTitle: 'In-game overlay requires Adept or higher',
  gameModLockedDesc: 'You need an active Adept or Expert plan with positive charge balance to ask from the overlay.',
  newChat: '+ New Thread',
  inputPlaceholder: 'Ask about the modpack (Enter to send, Shift+Enter for newline)…',
  sendBtn: 'Ask',
  stopBtn: 'Stop',
  speakBtn: 'Read aloud',
  stopSpeakBtn: 'Stop',
  autoSpeakLabel: 'Auto-read',
  reasoningNone: 'Standard',
  reasoningLow: 'Light',
  reasoningHigh: 'Deep',
  reasoningLocked: (plan) => `Requires ${plan} plan`,
  contextTitle: 'Current In-Game Situation (Read-Only)',
  contextLockedBadge: 'AI Game Context requires Adept plan',
  contextAutoDetected: 'Detected process:',
  contextNotRunning: 'No game process detected (manual modpack selector active)',
  contextFromSave: 'Latest save:',
  contextRefreshBtn: 'Rescan save',
  contextApplySaveBtn: 'Fill from save',
  fieldCharName: 'Character Name',
  fieldRaceFaction: 'Race / Faction',
  fieldLevelRank: 'Level / Rank',
  fieldLocation: 'Location',
  fieldBossOrQuest: 'Boss / Active Quest',
  fieldNotes: 'Notes / Loadout',
  profilesTitle: '3 Character Profiles',
  profilesLockedDesc: 'Character profiles sync with the website and require the Expert plan.',
  profileSlot: 'Slot',
  profileActive: 'Active',
  profileActivate: 'Set Active',
  profileDeactivate: 'Clear Active',
  profileSave: 'Save Profile',
  profileDelete: 'Clear Slot',
  profileGear: 'Gear / Perks / Weapons',
  memoryTitle: 'Cross-Session Memory (up to 25 facts)',
  memoryLockedDesc: 'Persistent memory across sessions requires the Expert plan.',
  memoryPlaceholder: 'E.g. Playing Mercenary sniper with SVDS and medium armor…',
  memoryAllProfiles: 'All profiles',
  memoryAddBtn: 'Remember',
  memoryEmpty: 'No saved memory facts yet.',
  threadsTitle: 'Synced Threads',
  threadsEmpty: 'No threads for this modpack yet.',
  threadsSyncBtn: 'Refresh',
  settingsTitle: 'Overlay Settings',
  settingsHostLabel: 'Server Host',
  settingsGamePackLabel: 'Game & Modpack',
  settingsAutoSwitchProcess: 'Auto-switch site when game .exe is running',
  settingsHotkeyLabel: 'Global Show / Hide Hotkey',
  settingsApplyHotkey: 'Apply',
  settingsOpacityLabel: 'Window Opacity',
  settingsSkyrimDir: 'Skyrim SE Saves Folder (.ess, read-only)',
  settingsAnomalyDir: 'Anomaly / GAMMA Folder (.scop & logs, read-only)',
  settingsBrowseBtn: 'Browse…',
  settingsAutoFillSave: 'Automatically update situation from newest save',
  settingsVoiceLabel: 'TTS Voice',
  settingsVoiceDefault: 'System default',
  settingsRateLabel: 'Speech Rate',
  settingsDeviceLabel: 'Device',
  settingsSavedToast: 'Settings saved',
  quitAppBtn: 'Quit SnegmirOverlay',
  sourcesLabel: 'Database sources:',
  entitiesLabel: 'Cards:',
  cachedZeroCharges: '0 charges',
  syncFailedWarn: 'Reply delivered, but thread sync is temporarily unavailable',
};

export function getTranslations(locale: LocaleCode): Translations {
  return locale === 'en' ? EN : RU;
}
