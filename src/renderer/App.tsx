import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  EMPTY_FEATURES,
  HOST_MAP,
  PACK_TO_GAME,
  PACK_TO_SITE,
  type ChatAnswerPayload,
  type ChatEntityRef,
  type DetectedGameStatus,
  type DeviceInfoPayload,
  type GameContextPayload,
  type HostEnv,
  type LocaleCode,
  type ModMeResponse,
  type ModThreadSummary,
  type ModThreadTurn,
  type OverlaySettings,
  type PackSlug,
  type ParsedSaveSnapshot,
  type ReasoningCode,
  type RuntimeFlags,
  type SiteId,
} from '../shared/types';
import { HOTKEY_CONFLICT_MESSAGE, type HotkeyStatus, type UpdateState } from '../shared/updateTypes';
import type { SkyrimDiscoveryResult, VoiceStatus } from '../shared/voiceTypes';
import { ModApiClient, ModApiError } from './api/modApiClient';
import dragonIcon from './assets/icon.png';
import { getTranslations } from './i18n/translations';
import { getBridge } from './utils/bridge';
import { classifyChatError, type ChatErrorAction } from './utils/chatErrors';
import { normalizeReplyLinks, renderSafeMarkdown } from './utils/markdown';
import { VoiceRecorder } from './utils/voiceRecorder';

type ActiveTab = 'chat' | 'threads' | 'context' | 'settings';

interface SituationFormState {
  characterName: string;
  raceOrFaction: string;
  levelOrRank: string;
  location: string;
  bossOrQuest: string;
  notes: string;
  saveTime: string;
}

interface StarterItem {
  label: string;
  prompt: string;
}

const PACK_META: Record<PackSlug, { short: string; version: string }> = {
  rfab: { short: 'RFAB', version: 'SE XI · Kazan Edition' },
  'rfab-respect': { short: 'RFAB Respect', version: 'SE XI · Respect Edition' },
  rfad: { short: 'RFAD', version: 'SE 6.2' },
  gamma: { short: 'GAMMA', version: '' },
  anomaly: { short: 'Anomaly', version: '' },
};

const SHARED_STARTERS: StarterItem[] = [
  { label: 'Сравни Альтмера и Бретонца для мага разрушения', prompt: 'Сравни Альтмера и Бретонца для мага разрушения: стартовые статы, реген и особенности.' },
  { label: 'Пять боссов с самым высоким уровнем и где их найти', prompt: 'Назови пять боссов с самым высоким уровнем. Укажи уровень и локацию каждого.' },
  { label: 'Уникальные луки и арбалеты: урон, вес и где найти', prompt: 'Какие уникальные арбалеты или луки есть в базе? Покажи урон, вес и где найти.' },
  { label: 'Какой камень-хранитель лучше выбрать воину в тяжёлой броне', prompt: 'Какой камень-хранитель лучше выбрать воину в тяжёлой броне и какие есть альтернативы?' },
  { label: 'Сравни Орка и Норда для двуручника', prompt: 'Сравни Орка и Норда для воина с двуручным оружием: статы, пассивки и расовые способности.' },
  { label: 'Какие уникальные двуручные мечи и секиры есть в сборке', prompt: 'Какие уникальные двуручные мечи и секиры есть в сборке? Укажи урон, эффект и где найти.' },
  { label: 'Лучшая еда и напитки на регенерацию магии и запаса сил', prompt: 'Подбери лучшие блюда и напитки на регенерацию магии и запаса сил с долгим эффектом.' },
  { label: 'Какие боги лучше всего подходят магу или некроманту', prompt: 'Какие боги лучше всего подходят для мага разрушения или некроманта в этой сборке?' },
  { label: 'Сравни Камень Лорда, Камень Воина и Камень Леди', prompt: 'Сравни Камень Лорда, Камень Воина и Камень Леди: что каждый даёт и кому подходит.' },
  { label: 'Какие уникальные кинжалы и одноручные мечи есть для скрытника', prompt: 'Какие уникальные кинжалы и одноручные мечи подойдут скрытнику? Покажи характеристики и локации.' },
  { label: 'Топ-5 самой крепкой уникальной тяжёлой брони и где её добыть', prompt: 'Назови 5 лучших уникальных предметов тяжёлой брони в базе и укажи, где их найти.' },
  { label: 'Какие крики лучше всего работают против нежити и драконов', prompt: 'Какие крики лучше всего подходят против нежити и драконов в этой сборке?' },
  { label: 'Что даёт ветка Алхимии и какие ключевые перки в ней брать', prompt: 'Какие ключевые перки есть в ветке Алхимии и какие бонусы они дают персонажу?' },
  { label: 'Какие заклинания Колдовства сильнее всего в мидгейме и эндгейме', prompt: 'Какие заклинания школы Колдовства наиболее эффективны в мидгейме и эндгейме?' },
  { label: 'Сравни Аргонианина и Редгарда по выживаемости в бою', prompt: 'Сравни Аргонианина и Редгарда по выживаемости, сопротивлениям и стартовым характеристикам.' },
  { label: 'Какие уникальные щиты есть в базе и чем они полезны', prompt: 'Какие уникальные щиты есть в сборке? Покажи защиту, эффекты и места находок.' },
  { label: 'Как разогнать сопротивление магии: раса, камень, бог и перки', prompt: 'Как лучше всего разогнать сопротивление магии в этой сборке за счёт расы, камня, бога и перков?' },
  { label: 'Какие уникальные посохи есть в сборке и где их найти', prompt: 'Какие уникальные посохи есть в базе? Укажи эффекты и где их можно получить.' },
  { label: 'Что дают перки ветки Блокирования и стоит ли качать её со щитом', prompt: 'Разбери ключевые перки ветки Блокирования и объясни, что они дают бойцу со щитом.' },
];

const RFAB_STARTERS: StarterItem[] = [
  { label: 'Какие перки нужны для «Адепта иллюзии» и что он даёт', prompt: 'Какие перки требуются для перка «Адепт иллюзии» и что он даёт?' },
  { label: 'Какие предыстории лучше подходят для мага или воина в RFAB', prompt: 'Какие стартовые предыстории рас в RFAB лучше всего подходят для мага и для воина в ближнем бою?' },
  { label: 'Какие сильные напарники есть в RFAB и где их найти', prompt: 'Назови 5 сильных напарников в RFAB, чем они полезны и где их можно найти.' },
  { label: 'Что даёт ветка «Рукопашный бой» и стоит ли строить через неё билд', prompt: 'Разбери ключевые перки ветки «Рукопашный бой» в RFAB и расскажи, кому она подходит.' },
  { label: 'Сравни пути «Чемпион Богов» и «Слуга Повелителей» в RFAB', prompt: 'Сравни пути развития «Чемпион Богов» и «Слуга Повелителей» в RFAB: что даёт каждый и кому лучше.' },
];

const RFAD_STARTERS: StarterItem[] = [
  { label: 'Какие перки нужны для «Адепта школы иллюзии» и что он даёт', prompt: 'Какие перки требуются для перка «Адепт школы иллюзии» и что он даёт?' },
  { label: 'Чем уникальна раса Снежный эльф в RFAD и под какие билды подходит', prompt: 'Разбери расу Снежный эльф в RFAD: статы, особенности и под какие билды она лучше всего подходит.' },
  { label: 'Сравни подклассы «Паладин» и «Чёрный страж» в RFAD', prompt: 'Сравни подклассы «Паладин» и «Чёрный страж» в RFAD: ключевые бонусы, стиль игры и ограничения.' },
  { label: 'Как работает «Руническое мастерство» и подкласс «Мастер рун (MR)»', prompt: 'Расскажи про ветку «Руническое мастерство» и подкласс «Мастер рун (MR)» в RFAD: ключевые перки и синергии.' },
  { label: 'Что даёт подкласс «Клинок ночи (NB)» и что под него качать', prompt: 'Разбери подкласс «Клинок ночи (NB)» в RFAD: какие бонусы он даёт и какие ветки с ним лучше сочетаются.' },
];

function pickRandomStarters(packSlug: PackSlug, count = 4): StarterItem[] {
  const specific = packSlug === 'rfad' ? RFAD_STARTERS : RFAB_STARTERS;
  const pool = [...specific, ...SHARED_STARTERS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

const PACK_RACES: Record<'rfab' | 'rfad', string[]> = {
  rfab: ['Альтмер', 'Аргонианин', 'Босмер', 'Бретонец', 'Данмер', 'Имперец', 'Каджит', 'Норд', 'Орк', 'Редгард'],
  rfad: ['Альтмер', 'Аргонианин', 'Босмер', 'Бретон', 'Данмер', 'Имперец', 'Каджит', 'Норд', 'Орк', 'Редгард', 'Снежный эльф'],
};

const WIZ_ARCHETYPES = [
  { id: 'twohanded', label: 'Двуручник', phrase: 'воина с двуручным оружием', defaultArmor: 'heavy' },
  { id: 'shield', label: 'Щитовик', phrase: 'бойца с одноручным оружием и щитом', defaultArmor: 'heavy' },
  { id: 'dual', label: 'Парное', phrase: 'бойца с парным одноручным оружием', defaultArmor: 'light' },
  { id: 'archer', label: 'Лучник', phrase: 'стрелка через лук или арбалет', defaultArmor: 'light' },
  { id: 'stealth', label: 'Скрытник', phrase: 'скрытного ассасина', defaultArmor: 'light' },
  { id: 'destruction', label: 'Маг Разрушения', phrase: 'мага Разрушения', defaultArmor: 'robe' },
  { id: 'necromancer', label: 'Некромант / Призыв', phrase: 'некроманта-призывателя через школу Колдовства', defaultArmor: 'robe' },
  { id: 'shouter', label: 'Крикун', phrase: 'мастера Ту’ума через боевые крики', defaultArmor: 'heavy' },
  { id: 'custom', label: 'Свой вариант', phrase: '', defaultArmor: 'any' },
] as const;

const WIZ_ARMORS = [
  { id: 'heavy', label: 'Тяжёлая', phrase: 'в тяжёлой броне' },
  { id: 'light', label: 'Лёгкая', phrase: 'в лёгкой броне' },
  { id: 'robe', label: 'Мантия', phrase: 'в мантии (без доспехов)' },
  { id: 'any', label: 'Неважно', phrase: '' },
] as const;

const WIZ_GOALS = [
  { id: 'comfort', label: 'Комфортное прохождение', phrase: 'для комфортного прохождения с ранних уровней' },
  { id: 'endgame', label: 'Эндгейм-боссы', phrase: 'с прицелом на закрытие эндгейм-боссов' },
] as const;

function makeThreadId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mod-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const App: React.FC = () => {
  const bridge = useMemo(() => getBridge(), []);
  const apiRef = useRef<ModApiClient>(new ModApiClient({ hostEnv: 'prod', site: 'requiembase' }));

  const [ready, setReady] = useState(false);
  const [runtimeFlags, setRuntimeFlags] = useState<RuntimeFlags>({
    allowLocalHost: false,
    defaultHostEnv: 'prod',
    singleSiteRequiem: true,
    appVersion: '',
    isPackaged: false,
  });
  const [settings, setSettings] = useState<OverlaySettings | null>(null);
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfoPayload>({
    deviceHash: '',
    deviceName: 'SnegmirOverlay',
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [isMaximized, setIsMaximized] = useState(false);

  // Auth & Me state
  const [token, setTokenState] = useState<string | null>(null);
  const [me, setMe] = useState<ModMeResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loginInput, setLoginInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Game process & save detection
  const [gameStatus, setGameStatus] = useState<DetectedGameStatus>({
    runningProcess: null,
    detectedSite: null,
    detectedGame: null,
    skyrimSave: null,
    anomalySave: null,
  });
  const lastAutoSaveStampRef = useRef<string>('');
  const [situation, setSituation] = useState<SituationFormState>({
    characterName: '',
    raceOrFaction: '',
    levelOrRank: '',
    location: '',
    bossOrQuest: '',
    notes: '',
    saveTime: '',
  });

  // Chat & SSE state
  const [sessionId, setSessionId] = useState<string>(() => makeThreadId());
  const [turns, setTurns] = useState<ModThreadTurn[]>([]);
  const [inputText, setInputText] = useState('');
  const [reasoning, setReasoning] = useState<ReasoningCode>('none');
  const [reasoningMenuOpen, setReasoningMenuOpen] = useState(false);
  const [popoverState, setPopoverState] = useState<{
    entity: ChatEntityRef;
    anchorRect: { left: number; right: number; top: number; bottom: number; width: number; height: number };
    pinned: boolean;
  } | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ left: number; top: number } | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const popHideTimerRef = useRef<number | null>(null);
  const [starterItems, setStarterItems] = useState<StarterItem[]>(() => pickRandomStarters('rfab', 4));
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizArch, setWizArch] = useState<string>('twohanded');
  const [wizCustomArch, setWizCustomArch] = useState('');
  const [wizArmor, setWizArmor] = useState<string>('heavy');
  const [wizArmorTouched, setWizArmorTouched] = useState(false);
  const [wizGoal, setWizGoal] = useState<string>('comfort');
  const [wizRace, setWizRace] = useState<string>('auto');
  const [wizNotes, setWizNotes] = useState('');
  const wizCustomArchRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');
  const [chatErrState, setChatErrState] = useState<{ message: string; action: ChatErrorAction } | null>(null);
  const chatError = chatErrState?.message ?? null;
  const setChatError = useCallback((message: string | null, action: ChatErrorAction = null) => {
    setChatErrState(message ? { message, action } : null);
  }, []);
  const lastQuestionRef = useRef<string>('');
  const abortRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const reasoningDropdownRef = useRef<HTMLDivElement | null>(null);
  const refreshReqIdRef = useRef<number>(0);

  // Synced threads
  const [threads, setThreads] = useState<ModThreadSummary[]>([]);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Settings local inputs
  const [hotkeyDraft, setHotkeyDraft] = useState('Alt+R');
  const [voiceHotkeyDraft, setVoiceHotkeyDraft] = useState('Alt+V');
  const [settingsToast, setSettingsToast] = useState<string | null>(null);

  // First-Run Wizard & Skyrim discovery
  const [onboardingStep, setOnboardingStep] = useState<1 | 2 | 3>(1);
  const [discovery, setDiscovery] = useState<SkyrimDiscoveryResult | null>(null);
  const [discovering, setDiscovering] = useState(false);

  // Local voice input (whisper.cpp ggml-base)
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceTranscribing, setVoiceTranscribing] = useState(false);
  const voiceRecorderRef = useRef<VoiceRecorder>(new VoiceRecorder());
  const voiceToggleRef = useRef<() => void>(() => {});

  // Updater, hotkey conflict, server announcement
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus | null>(null);
  const [dismissedAnnouncement, setDismissedAnnouncement] = useState<string>(() => {
    try {
      return localStorage.getItem('snegmir_dismissed_announcement') ?? '';
    } catch {
      return '';
    }
  });
  const [hotkeyWarnDismissed, setHotkeyWarnDismissed] = useState(false);

  const locale: LocaleCode = settings?.locale ?? 'ru';
  const site: SiteId = settings?.site ?? 'requiembase';
  const pack: PackSlug = settings?.pack ?? 'rfab';
  const hostEnv: HostEnv = settings?.hostEnv ?? 'prod';
  const t = useMemo(() => getTranslations(locale), [locale]);
  const features = me?.features ?? EMPTY_FEATURES;

  const applySaveSnapshotToForm = useCallback((snap: ParsedSaveSnapshot) => {
    setSituation((prev) => ({
      ...prev,
      characterName: snap.characterName || prev.characterName,
      raceOrFaction: snap.raceOrFaction || prev.raceOrFaction,
      levelOrRank: snap.levelOrRank || prev.levelOrRank,
      location: snap.location || prev.location,
      saveTime: snap.saveTime || prev.saveTime,
    }));
  }, []);

  const patchSettings = useCallback(
    async (patch: Partial<OverlaySettings>) => {
      const updated = await bridge.updateSettings(patch);
      setSettings(updated);
      return updated;
    },
    [bridge],
  );

  // Initial boot: read runtime flags, settings, device hash, game detection
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [flags, loadedSettings, dev, status] = await Promise.all([
        bridge.getRuntimeFlags(),
        bridge.getSettings(),
        bridge.getDeviceInfo(),
        bridge.detectGameAndSaves(),
      ]);
      if (!mounted) return;
      setRuntimeFlags(flags);
      // X-Overlay-Version добавляет main-процесс (webRequest) — без CORS-preflight; из renderer не шлём.
      void bridge.getUpdateState().then((s) => mounted && s && setUpdateState(s));
      void bridge.getHotkeyStatus().then((s) => mounted && s && setHotkeyStatus(s));
      void bridge.getVoiceStatus().then((s) => mounted && s && setVoiceStatus(s));
      setSettings(loadedSettings);
      setHotkeyDraft(loadedSettings.hotkey);
      setVoiceHotkeyDraft(loadedSettings.voiceHotkey || 'Alt+V');
      setDeviceInfo(dev);
      setGameStatus(status);
      if (!loadedSettings.onboardingCompleted) {
        void bridge.discoverSkyrim().then((d) => {
          if (!mounted) return;
          setDiscovery(d);
          if (d.skyrimInstallDir || d.savesDir || d.suggestedPack) {
            const autoPatch: Partial<OverlaySettings> = {};
            if (d.skyrimInstallDir && !loadedSettings.skyrimInstallDir) autoPatch.skyrimInstallDir = d.skyrimInstallDir;
            if (d.savesDir) autoPatch.skyrimSavesDir = d.savesDir;
            if (d.suggestedPack) autoPatch.pack = d.suggestedPack;
            if (Object.keys(autoPatch).length > 0) {
              void bridge.updateSettings(autoPatch).then((u) => mounted && setSettings(u));
            }
          }
        });
      }
      setReady(true);
    })();

    const unsubSettings = bridge.onOpenSettings(() => {
      setActiveTab('settings');
    });

    const unsubSettingsSync = bridge.onSettingsSync((nextSettings) => {
      setSettings(nextSettings);
      setHotkeyDraft(nextSettings.hotkey);
      setVoiceHotkeyDraft(nextSettings.voiceHotkey || 'Alt+V');
    });

    const unsubGame = bridge.onGameStatusUpdate((status) => {
      setGameStatus(status);
    });
    const unsubUpdate = bridge.onUpdateState((s) => setUpdateState(s));
    const unsubVoice = bridge.onVoiceStatus((s) => setVoiceStatus(s));
    const unsubVoiceToggle = bridge.onVoiceToggleRecord(() => {
      voiceToggleRef.current();
    });
    const unsubHotkey = bridge.onHotkeyStatus((s) => {
      setHotkeyStatus(s);
      setHotkeyWarnDismissed(false);
    });
    const unsubMaximized = bridge.onMaximizedChange((maximized) => {
      setIsMaximized(maximized);
    });

    return () => {
      mounted = false;
      unsubUpdate();
      unsubVoice();
      unsubVoiceToggle();
      unsubHotkey();
      unsubMaximized();
      unsubSettings();
      unsubSettingsSync();
      unsubGame();
      voiceRecorderRef.current.cancel();
    };
  }, [bridge]);

  // Auto-switch site/pack when running game process is detected (if enabled and not mid-request)
  useEffect(() => {
    if (!settings || busy) return;
    if (settings.autoSwitchByProcess && gameStatus.detectedSite && gameStatus.detectedSite !== settings.site) {
      const nextSite = gameStatus.detectedSite;
      const nextPack: PackSlug = nextSite === 'requiembase' ? 'rfab' : 'gamma';
      setTurns([]);
      setSessionId(makeThreadId());
      setChatError(null);
      void patchSettings({ site: nextSite, pack: nextPack });
    }
  }, [busy, gameStatus.detectedSite, patchSettings, settings]);

  // Auto-fill situation from active game's latest save when autoFillFromSave is enabled
  useEffect(() => {
    if (!settings?.autoFillFromSave) return;
    const activeGame = PACK_TO_GAME[pack];
    const snap = activeGame === 'skyrim_se' ? gameStatus.skyrimSave : gameStatus.anomalySave;
    if (!snap) return;
    const stamp = `${snap.game}:${snap.sourceFile}:${snap.modifiedAtMs}`;
    if (stamp !== lastAutoSaveStampRef.current) {
      lastAutoSaveStampRef.current = stamp;
      applySaveSnapshotToForm(snap);
    }
  }, [applySaveSnapshotToForm, gameStatus.anomalySave, gameStatus.skyrimSave, pack, settings?.autoFillFromSave]);

  // Load token and account state whenever (hostEnv, site, locale) changes (guarded against stale async races)
  const refreshAccountAndData = useCallback(
    async (currentHost: HostEnv, currentSite: SiteId, currentPack: PackSlug, currentLocale: LocaleCode) => {
      const reqId = ++refreshReqIdRef.current;
      const savedToken = await bridge.getToken(currentHost, currentSite);
      if (reqId !== refreshReqIdRef.current) return;

      apiRef.current.configure({
        hostEnv: currentHost,
        site: currentSite,
        locale: currentLocale,
        token: savedToken,
      });
      setTokenState(savedToken);
      setAuthError(null);

      if (!savedToken) {
        setMe(null);
        setThreads([]);
        return;
      }

      try {
        const meRes = await apiRef.current.getMe(currentLocale);
        if (reqId !== refreshReqIdRef.current) return;
        setMe(meRes);

        // Clamp reasoning to allowed options
        const allowedCodes = meRes.reasoning_options.filter((r) => r.allowed).map((r) => r.code);
        setReasoning((prev) => (allowedCodes.includes(prev) ? prev : 'none'));

        const threadList = await apiRef.current.listThreads(currentPack).catch(() => []);
        if (reqId !== refreshReqIdRef.current) return;
        setThreads(threadList);
      } catch (err) {
        if (reqId !== refreshReqIdRef.current) return;
        if (err instanceof ModApiError && (err.status === 401 || err.status === 403)) {
          await bridge.setToken(currentHost, currentSite, null);
          apiRef.current.configure({ token: null });
          setTokenState(null);
          setMe(null);
        } else {
          setAuthError(err instanceof Error ? err.message : 'Connection error');
          void bridge.logEvent('network', `/me: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    },
    [bridge],
  );

  useEffect(() => {
    if (!ready || !settings) return;
    void refreshAccountAndData(settings.hostEnv, settings.site, settings.pack, settings.locale);
  }, [ready, refreshAccountAndData, settings?.hostEnv, settings?.locale, settings?.pack, settings?.site]);

  // Build entity catalog across current thread turns for instant in-overlay entity cards
  const entityCatalog = useMemo(() => {
    const map: Record<string, ChatEntityRef> = {};
    for (const turn of turns) {
      const ents = turn.data?.entities;
      if (!ents) continue;
      if (Array.isArray(ents)) {
        for (const ent of ents) {
          if (ent?.slug) map[ent.slug] = ent;
        }
      } else if (typeof ents === 'object') {
        for (const [k, ent] of Object.entries(ents)) {
          if (ent && typeof ent === 'object') {
            const slug = ent.slug || k;
            if (slug) map[slug] = { ...ent, slug };
          }
        }
      }
    }
    return map;
  }, [turns]);

  // Refresh starter prompts whenever pack changes
  useEffect(() => {
    setStarterItems(pickRandomStarters(pack, 4));
    setWizRace('auto');
  }, [pack]);

  const cancelPopHide = useCallback(() => {
    if (popHideTimerRef.current !== null) {
      window.clearTimeout(popHideTimerRef.current);
      popHideTimerRef.current = null;
    }
  }, []);

  const closePopover = useCallback(() => {
    cancelPopHide();
    setPopoverState(null);
    setPopoverPos(null);
  }, [cancelPopHide]);

  const schedulePopHide = useCallback(
    (delay = 220) => {
      cancelPopHide();
      popHideTimerRef.current = window.setTimeout(() => {
        popHideTimerRef.current = null;
        setPopoverState((prev) => (prev && !prev.pinned ? null : prev));
      }, delay);
    },
    [cancelPopHide],
  );

  const openEntityPopover = useCallback(
    (entity: ChatEntityRef, anchorEl: HTMLElement, pin: boolean) => {
      cancelPopHide();
      const r = anchorEl.getBoundingClientRect();
      const anchorRect = {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
      setPopoverState((prev) => {
        if (!pin && prev?.pinned) return prev;
        return { entity, anchorRect, pinned: pin };
      });
    },
    [cancelPopHide],
  );

  // Position floating entity popover near anchor link (1:1 with RequiemBase placePopover)
  useLayoutEffect(() => {
    if (!popoverState || !popoverRef.current) return;
    const rect = popoverState.anchorRect;
    const popRect = popoverRef.current.getBoundingClientRect();
    const pad = 12;
    const gap = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left: number;
    let top: number;

    if (rect.right + gap + popRect.width <= vw - pad) {
      left = rect.right + gap;
      top = rect.top - 8;
    } else if (rect.left - gap - popRect.width >= pad) {
      left = rect.left - popRect.width - gap;
      top = rect.top - 8;
    } else {
      left = rect.left + rect.width / 2 - popRect.width / 2;
      top = rect.bottom + gap;
      if (top + popRect.height > vh - pad) {
        const above = rect.top - popRect.height - gap;
        top = above >= pad ? above : vh - popRect.height - pad;
      }
    }

    left = Math.max(pad, Math.min(left, vw - popRect.width - pad));
    top = Math.max(pad, Math.min(top, vh - popRect.height - pad));
    setPopoverPos({ left: Math.round(left), top: Math.round(top) });
  }, [popoverState]);

  // Close entity popover on outside click or unpinned scroll, and on Escape
  useEffect(() => {
    if (!popoverState) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest('.ai-popover') ||
        target.closest('a.ai-entity-link') ||
        target.closest('.entity-link-pill')
      ) {
        return;
      }
      closePopover();
    };
    const onAnyScroll = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('.ai-popover')) return;
      if (!popoverState.pinned) {
        closePopover();
      }
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('scroll', onAnyScroll, true);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('scroll', onAnyScroll, true);
    };
  }, [popoverState, closePopover]);

  useEffect(() => {
    return () => cancelPopHide();
  }, [cancelPopHide]);

  // Universal mouse drag-to-scroll for any horizontally scrollable container (tables, tabs, etc.)
  useEffect(() => {
    const findHorizontalScroller = (start: HTMLElement | null): HTMLElement | null => {
      let cur: HTMLElement | null = start;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (cur.scrollWidth > cur.clientWidth + 1) {
          const ox = window.getComputedStyle(cur).overflowX;
          if (ox === 'auto' || ox === 'scroll') {
            return cur;
          }
        }
        cur = cur.parentElement;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === 'touch') return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('input, textarea, select, option, .titlebar, .resize-handle')) return;
      const scroller = findHorizontalScroller(target);
      if (!scroller) return;

      const startX = e.clientX;
      const startScrollLeft = scroller.scrollLeft;
      let dragged = false;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        if (!dragged && Math.abs(dx) > 4) {
          dragged = true;
          scroller.classList.add('is-dragging');
          setPopoverState((prev) => (prev && !prev.pinned ? null : prev));
        }
        if (dragged) {
          ev.preventDefault();
          scroller.scrollLeft = startScrollLeft - dx;
        }
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        scroller.classList.remove('is-dragging');
      };

      const onUp = () => {
        cleanup();
        if (dragged) {
          const swallowClick = (clickEvent: MouseEvent) => {
            clickEvent.preventDefault();
            clickEvent.stopPropagation();
          };
          window.addEventListener('click', swallowClick, { capture: true, once: true });
          window.setTimeout(() => {
            window.removeEventListener('click', swallowClick, true);
          }, 80);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };

    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  // Close entity popover or build wizard on Escape
  useEffect(() => {
    if (!popoverState && !wizardOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (wizardOpen) {
          setWizardOpen(false);
        } else {
          closePopover();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [popoverState, wizardOpen, closePopover]);

  const buildWizardPromptText = useCallback(() => {
    const archObj = WIZ_ARCHETYPES.find((a) => a.id === wizArch) ?? WIZ_ARCHETYPES[0];
    const customArch = wizCustomArch.trim();
    const archPhrase = archObj.id === 'custom' ? customArch || 'универсального персонажа' : archObj.phrase;
    const armorObj = WIZ_ARMORS.find((a) => a.id === wizArmor);
    const armorPart = armorObj && armorObj.phrase ? ` ${armorObj.phrase}` : '';
    const racePart = wizRace === 'auto' ? ' (подбери оптимальную расу)' : ` за расу ${wizRace}`;
    const goalObj = WIZ_GOALS.find((g) => g.id === wizGoal) ?? WIZ_GOALS[0];
    const notes = wizNotes.trim();
    const notesPart = notes ? ` Пожелания: ${notes.replace(/[.]+$/, '')}.` : '';
    return `Собери полноценный билд ${archPhrase}${armorPart}${racePart} ${goalObj.phrase}.${notesPart}`;
  }, [wizArch, wizArmor, wizCustomArch, wizGoal, wizNotes, wizRace]);

  // Close reasoning dropdown on outside click
  useEffect(() => {
    if (!reasoningMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (reasoningDropdownRef.current && !reasoningDropdownRef.current.contains(e.target as Node)) {
        setReasoningMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [reasoningMenuOpen]);

  // Scroll chat to bottom when turns or progress change
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, progressLabel]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || !loginInput.trim() || !passwordInput) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      apiRef.current.configure({
        hostEnv: settings.hostEnv,
        site: settings.site,
        locale: settings.locale,
        token: null,
      });
      const res = await apiRef.current.loginDevice({
        login: loginInput.trim(),
        password: passwordInput,
        device_hash: deviceInfo.deviceHash || 'snegmir-overlay-fallback-device-0001',
        device_name: deviceInfo.deviceName || 'SnegmirOverlay PC',
      });
      const saved = await bridge.setToken(settings.hostEnv, settings.site, res.token.value);
      if (!saved) {
        throw new Error(
          locale === 'en'
            ? 'OS secure storage (safeStorage) is unavailable; cannot store token safely.'
            : 'Защищённое хранилище ОС (safeStorage) недоступно для сохранения токена.',
        );
      }
      setPasswordInput('');
      await refreshAccountAndData(settings.hostEnv, settings.site, settings.pack, settings.locale);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    if (!settings) return;
    abortRef.current?.abort();
    try {
      await apiRef.current.logout();
    } catch {
      // revoke best-effort even if network unreachable
    }
    await bridge.setToken(settings.hostEnv, settings.site, null);
    setTokenState(null);
    setMe(null);
    setSessionId(makeThreadId());
    setTurns([]);
    setThreads([]);
  };

  const handleRelogin = async () => {
    if (!settings) return;
    await bridge.setToken(settings.hostEnv, settings.site, null);
    apiRef.current.configure({ token: null });
    setTokenState(null);
    setMe(null);
    setChatError(null);
    setActiveTab('chat');
  };

  const selectPack = async (nextPack: PackSlug) => {
    if (busy) return;
    const nextSite = PACK_TO_SITE[nextPack];
    setTurns([]);
    setSessionId(makeThreadId());
    setChatError(null);
    await patchSettings({ site: nextSite, pack: nextPack });
  };

  const buildGameContextPayload = (): GameContextPayload | null => {
    if (!features.game_context) return null;
    const combinedNotes = [
      situation.bossOrQuest ? `Цель/Босс/Квест: ${situation.bossOrQuest}` : '',
      situation.notes,
    ]
      .filter(Boolean)
      .join(' · ')
      .trim();

    const payload: GameContextPayload = {
      game: PACK_TO_GAME[pack],
      pack,
    };
    if (situation.characterName.trim()) payload.character_name = situation.characterName.trim();
    if (situation.raceOrFaction.trim()) payload.race_or_faction = situation.raceOrFaction.trim();
    if (situation.levelOrRank.trim()) payload.level_or_rank = situation.levelOrRank.trim();
    if (situation.location.trim()) payload.location = situation.location.trim();
    if (situation.saveTime.trim()) payload.save_time = situation.saveTime.trim();
    if (combinedNotes) payload.notes = combinedNotes.slice(0, 400);

    return payload;
  };

  const activeProfileSlot: number | null = null;

  const sendQuestion = async (overridePrompt?: string, overrideSessionId?: string) => {
    const text = (overridePrompt ?? inputText).trim();
    if (!text || busy || !token) return;

    const targetSessionId = overrideSessionId ?? sessionId;
    setChatError(null);
    if (!overridePrompt) setInputText('');
    lastQuestionRef.current = text;

    const nowStr = new Date().toISOString();
    const userTurn: ModThreadTurn = {
      role: 'user',
      content: text,
      created_at: nowStr,
    };
    setTurns((prev) => (overrideSessionId ? [userTurn] : [...prev, userTurn]));
    setBusy(true);
    setProgressLabel(locale === 'en' ? 'Connecting to modpack database…' : 'Подключаюсь к базе сборки…');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const answer: ChatAnswerPayload = await apiRef.current.streamChat({
        pack,
        message: text,
        session_id: targetSessionId,
        reasoning,
        locale,
        profile_slot: features.character_profiles > 0 ? activeProfileSlot : null,
        game_context: buildGameContextPayload(),
        signal: controller.signal,
        onProgress: (p) => {
          if (p.label) setProgressLabel(p.label);
        },
      });

      if (answer.session_id) {
        setSessionId(answer.session_id);
      }

      const assistantTurn: ModThreadTurn = {
        role: 'assistant',
        content: answer.answer_markdown,
        data: answer,
        created_at: new Date().toISOString(),
      };
      setTurns((prev) => [...prev, assistantTurn]);

      if (answer.balance) {
        setMe((prev) =>
          prev
            ? {
                ...prev,
                balance: {
                  ...prev.balance,
                  charges: answer.balance!.charges ?? prev.balance.charges,
                  percent: answer.balance!.percent ?? prev.balance.percent,
                },
              }
            : prev,
        );
      }

      // Refresh synced threads
      void apiRef.current
        .listThreads(pack)
        .then(setThreads)
        .catch(() => {});
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setChatError(locale === 'en' ? 'Request cancelled.' : 'Запрос остановлен.');
      } else {
        const classified = classifyChatError(err);
        setChatError(classified.message, classified.action);
        void bridge.logEvent('chat', `${classified.action ?? 'error'}: ${err instanceof Error ? err.message : String(err)}`);
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      setProgressLabel('');
    }
  };

  const openSyncedThread = async (threadId: string) => {
    if (busy) return;
    setChatError(null);
    try {
      const detail = await apiRef.current.getThread(pack, threadId);
      setSessionId(detail.id);
      setTurns(detail.messages ?? []);
      setActiveTab('chat');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to load thread');
    }
  };

  const removeSyncedThread = async (threadId: string) => {
    if (busy) return;
    try {
      await apiRef.current.deleteThread(pack, threadId);
      setThreads((prev) => prev.filter((item) => item.id !== threadId));
      if (sessionId === threadId) {
        setSessionId(makeThreadId());
        setTurns([]);
      }
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const resolveEntityFromAnchor = useCallback(
    (anchor: HTMLAnchorElement): ChatEntityRef | null => {
      const entitySlug = anchor.getAttribute('data-entity-slug');
      if (entitySlug && entityCatalog[entitySlug]) {
        return entityCatalog[entitySlug];
      }
      const href = anchor.getAttribute('href');
      if (href) {
        const matched = Object.values(entityCatalog).find(
          (ent) => ent.url && apiRef.current.resolveSiteUrl(ent.url) === href,
        );
        if (matched) return matched;
      }
      return null;
    },
    [entityCatalog],
  );

  const handleMarkdownMouseOver = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const anchor = (e.target as HTMLElement).closest('a') as HTMLAnchorElement | null;
      if (!anchor) return;
      const ent = resolveEntityFromAnchor(anchor);
      if (ent) {
        openEntityPopover(ent, anchor, false);
      }
    },
    [resolveEntityFromAnchor, openEntityPopover],
  );

  const handleMarkdownMouseOut = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const anchor = (e.target as HTMLElement).closest('a') as HTMLAnchorElement | null;
      if (!anchor) return;
      const related = e.relatedTarget as HTMLElement | null;
      if (related && anchor.contains(related)) return;
      if (resolveEntityFromAnchor(anchor)) {
        schedulePopHide(220);
      }
    },
    [resolveEntityFromAnchor, schedulePopHide],
  );

  const handleMarkdownClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const tabBtn = target.closest('.ai-tab-btn[data-tab-idx]') as HTMLElement | null;
    if (tabBtn) {
      const tabsBox = tabBtn.closest('[data-ai-tabs], .ai-tabs');
      if (tabsBox) {
        const idx = tabBtn.getAttribute('data-tab-idx');
        tabsBox.querySelectorAll('.ai-tab-btn').forEach((b) => {
          b.classList.toggle('is-active', b.getAttribute('data-tab-idx') === idx);
        });
        tabsBox.querySelectorAll('.ai-tab-panel').forEach((p) => {
          p.classList.toggle('is-active', p.getAttribute('data-tab-panel') === idx);
        });
      }
      return;
    }

    const anchor = target.closest('a') as HTMLAnchorElement | null;
    if (!anchor) return;
    e.preventDefault();
    const ent = resolveEntityFromAnchor(anchor);
    if (ent) {
      openEntityPopover(ent, anchor, true);
      return;
    }
    const href = anchor.getAttribute('href');
    if (href) {
      void bridge.openExternal(apiRef.current.resolveSiteUrl(href));
    }
  };

  const rescanSavesNow = async () => {
    const status = await bridge.detectGameAndSaves();
    setGameStatus(status);
    const snap = PACK_TO_GAME[pack] === 'skyrim_se' ? status.skyrimSave : status.anomalySave;
    if (snap) applySaveSnapshotToForm(snap);
  };

  const startWindowDrag = useCallback(
    async (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || isMaximized) return;
      if ((e.target as HTMLElement).closest('.no-drag, button, input, select, textarea, a')) return;
      e.preventDefault();
      const startBounds = await bridge.getWindowBounds();
      if (!startBounds) return;
      const startX = e.screenX;
      const startY = e.screenY;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.screenX - startX;
        const dy = ev.screenY - startY;
        void bridge.setWindowBounds({
          x: startBounds.x + dx,
          y: startBounds.y + dy,
          width: startBounds.width,
          height: startBounds.height,
        });
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [bridge, isMaximized],
  );

  const startWindowResize = useCallback(
    (edge: 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw') => async (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const startBounds = await bridge.getWindowBounds();
      if (!startBounds) return;
      const startX = e.screenX;
      const startY = e.screenY;
      const minW = 460;
      const minH = 646;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.screenX - startX;
        const dy = ev.screenY - startY;

        let x = startBounds.x;
        let y = startBounds.y;
        let width = startBounds.width;
        let height = startBounds.height;

        if (edge.includes('e')) {
          width = Math.max(minW, startBounds.width + dx);
        }
        if (edge.includes('s')) {
          height = Math.max(minH, startBounds.height + dy);
        }
        if (edge.includes('w')) {
          const nextW = Math.max(minW, startBounds.width - dx);
          x = startBounds.x + (startBounds.width - nextW);
          width = nextW;
        }
        if (edge.includes('n')) {
          const nextH = Math.max(minH, startBounds.height - dy);
          y = startBounds.y + (startBounds.height - nextH);
          height = nextH;
        }

        void bridge.setWindowBounds({ x, y, width, height });
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [bridge, isMaximized],
  );

  const applyHotkeyValue = useCallback(
    async (value: string) => {
      setHotkeyDraft(value);
      const res = await bridge.setHotkey(value);
      if (res.ok) {
        setSettings((s) => (s ? { ...s, hotkey: res.hotkey } : s));
        setHotkeyDraft(res.hotkey);
        setSettingsToast(`${t.settingsSavedToast}: ${res.hotkey}`);
      } else {
        setSettingsToast(res.error ?? 'Некорректное сочетание клавиш');
      }
    },
    [bridge, t.settingsSavedToast],
  );

  const applyVoiceHotkeyValue = useCallback(
    async (value: string) => {
      setVoiceHotkeyDraft(value);
      const res = await bridge.setVoiceHotkey(value);
      if (res.ok) {
        setSettings((s) => (s ? { ...s, voiceHotkey: res.hotkey } : s));
        setVoiceHotkeyDraft(res.hotkey);
        setSettingsToast(`Хоткей голоса сохранён: ${res.hotkey}`);
      } else {
        setSettingsToast(res.error ?? 'Некорректное сочетание клавиш');
      }
    },
    [bridge],
  );

  const runSkyrimDiscovery = useCallback(async () => {
    setDiscovering(true);
    try {
      const res = await bridge.discoverSkyrim();
      setDiscovery(res);
      const patch: Partial<OverlaySettings> = {};
      if (res.skyrimInstallDir) patch.skyrimInstallDir = res.skyrimInstallDir;
      if (res.savesDir) patch.skyrimSavesDir = res.savesDir;
      if (res.suggestedPack) patch.pack = res.suggestedPack;
      if (Object.keys(patch).length > 0) {
        await patchSettings(patch);
      }
      await rescanSavesNow();
    } finally {
      setDiscovering(false);
    }
  }, [bridge, patchSettings]);

  const stopVoiceAndTranscribe = useCallback(async () => {
    if (!voiceRecorderRef.current.isRecording()) return;
    setVoiceRecording(false);
    const wav = await voiceRecorderRef.current.stop();
    if (!wav) {
      setChatError('Запись слишком короткая — удерживайте кнопку чуть дольше.');
      return;
    }
    setVoiceTranscribing(true);
    try {
      const res = await bridge.transcribeVoice(wav);
      if (!res.ok || !res.text) {
        setChatError(res.error || 'Речь не распознана.');
        return;
      }
      const nextText = inputText.trim() ? `${inputText.trim()} ${res.text}` : res.text;
      if (settings?.voiceAutoSend && token && features.game_mod && !busy) {
        void sendQuestion(nextText);
      } else {
        setInputText(nextText);
        setTimeout(() => inputRef.current?.focus(), 0);
      }
    } finally {
      setVoiceTranscribing(false);
    }
  }, [bridge, busy, features.game_mod, inputText, settings?.voiceAutoSend, token]);

  const startVoiceRecording = useCallback(async () => {
    if (voiceTranscribing || voiceRecording) return;
    if (!voiceStatus?.installed) {
      setChatError('Голосовая модель ggml-base ещё не загружена. Включите голос в Настройках.');
      return;
    }
    setChatError(null);
    try {
      await voiceRecorderRef.current.start(() => {
        void stopVoiceAndTranscribe();
      });
      setVoiceRecording(true);
    } catch (err) {
      setVoiceRecording(false);
      setChatError(
        err instanceof Error
          ? `Нет доступа к микрофону: ${err.message}`
          : 'Не удалось включить микрофон.',
      );
    }
  }, [stopVoiceAndTranscribe, voiceRecording, voiceStatus?.installed, voiceTranscribing]);

  useEffect(() => {
    voiceToggleRef.current = () => {
      if (!settings?.voiceEnabled || !voiceStatus?.installed) return;
      if (voiceRecorderRef.current.isRecording()) {
        void stopVoiceAndTranscribe();
      } else {
        void startVoiceRecording();
      }
    };
  }, [settings?.voiceEnabled, startVoiceRecording, stopVoiceAndTranscribe, voiceStatus?.installed]);

  if (!ready || !settings) {
    return null;
  }

  const availablePacks: PackSlug[] = ['rfab', 'rfab-respect', 'rfad'];
  const showOnboardingWizard = !settings.onboardingCompleted;
  const forceUpdateBlocked =
    Boolean(updateState?.force) &&
    (updateState?.phase === 'available' ||
      updateState?.phase === 'manual' ||
      updateState?.phase === 'downloading' ||
      updateState?.phase === 'verifying' ||
      updateState?.phase === 'installing' ||
      updateState?.phase === 'error');
  const siteLabel = 'RequiemBase';
  const currentBaseUrl = HOST_MAP[hostEnv][site];
  const tariffsUrl = `${currentBaseUrl}/tarify`;
  const cabinetUrl = `${currentBaseUrl}/cabinet`;
  const currentSaveSnap = gameStatus.skyrimSave;

  const announcementText = (me?.announcement || updateState?.announcement || '').trim();
  const showAnnouncement = Boolean(announcementText) && announcementText !== dismissedAnnouncement;
  const showHotkeyWarning = Boolean(hotkeyStatus && (!hotkeyStatus.registered || hotkeyStatus.conflict)) && !hotkeyWarnDismissed;
  const updatePhase = updateState?.phase ?? 'idle';
  const updateBusy = updatePhase === 'downloading' || updatePhase === 'verifying' || updatePhase === 'installing';
  const showHeaderUpdateBtn =
    updateBusy ||
    updatePhase === 'available' ||
    updatePhase === 'manual' ||
    (updatePhase === 'error' && Boolean(updateState?.latestVersion));
  const showUpdateErrorBanner = updatePhase === 'error' && Boolean(updateState?.latestVersion) && Boolean(updateState?.message);
  const downloadPageUrl = updateState?.pageUrl || `${currentBaseUrl}/mod`;

  const dismissAnnouncement = () => {
    setDismissedAnnouncement(announcementText);
    try {
      localStorage.setItem('snegmir_dismissed_announcement', announcementText);
    } catch {
      // ignore
    }
  };

  const copyDiagnosticsNow = async () => {
    const res = await bridge.copyDiagnostics();
    setSettingsToast(res.ok ? 'Диагностика скопирована в буфер обмена — вставьте её в обращение в поддержку.' : 'Не удалось скопировать диагностику.');
  };

  const checkUpdatesNow = async () => {
    const res = await bridge.checkForUpdates();
    if (res) setUpdateState(res);
  };

  const saveStatusText = currentSaveSnap
    ? `Найден сейв: ${currentSaveSnap.characterName || 'без имени'}${currentSaveSnap.levelOrRank ? `, ур. ${currentSaveSnap.levelOrRank}` : ''}`
    : 'Сохранения не найдены — укажите папку профилей MO2';

  // Separate backdrop translucency from crisp content surfaces
  const bgAlpha = Math.max(0.5, Math.min(1, settings.opacity));
  const cardAlpha = Math.max(0.88, Math.min(0.99, bgAlpha + 0.06));
  const barAlpha = Math.max(0.75, Math.min(0.99, bgAlpha + 0.02));
  const shellStyle = {
    '--overlay-bg-alpha': String(bgAlpha),
    '--overlay-card-alpha': String(cardAlpha),
    '--overlay-bar-alpha': String(barAlpha),
  } as React.CSSProperties;

  // Compact bar mode
  if (settings.compactMode) {
    return (
      <div
        className="overlay-shell is-compact"
        data-site={site}
        data-pack={pack}
        style={shellStyle}
      >
        <div className="titlebar" onPointerDown={(e) => void startWindowDrag(e)}>
          <div className="brand-group">
            <img className="brand-icon" src={dragonIcon} alt="" />
            <span className="brand-title">{t.assistantName(site)}</span>
            <span className="pack-pill">{pack}</span>
            {me?.balance && (
              <span className="balance-badge">
                <strong>{Math.round(me.balance.charges)}</strong> ⚡
              </span>
            )}
          </div>
          <div className="win-actions no-drag">
            <button
              type="button"
              className="icon-btn"
              title={t.compactRestore}
              onClick={async () => {
                const next = await bridge.setCompactMode(false);
                setSettings(next);
              }}
            >
              ▢
            </button>
            <button
              type="button"
              className="icon-btn"
              title={`${t.hideOverlay} (${settings.hotkey})`}
              onClick={() => void bridge.hideOverlay()}
            >
              ✕
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`overlay-shell ${isMaximized ? 'is-maximized' : ''}`}
      data-site={site}
      data-pack={pack}
      style={shellStyle}
    >
      {/* Frameless drag titlebar */}
      <header
        className="titlebar"
        onPointerDown={(e) => void startWindowDrag(e)}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('.no-drag, button, input, select, textarea, a')) return;
          void bridge.toggleMaximize().then(setIsMaximized);
        }}
      >
        <div className="brand-group">
          <img className="brand-icon" src={dragonIcon} alt="" />
          <span className="brand-title">{t.assistantName(site)}</span>
        </div>

        <div className="win-actions no-drag">
          {showHeaderUpdateBtn && updateState && (
            <button
              type="button"
              className={`titlebar-update-btn ${updateBusy ? 'is-busy' : ''} ${updateState.force ? 'is-force' : ''}`}
              disabled={updateBusy}
              title={
                updateBusy
                  ? `Обновление до ${updateState.latestVersion ?? ''}`
                  : updateState.message || `Доступна новая версия ${updateState.latestVersion ?? ''}`
              }
              onClick={() => {
                if (updatePhase === 'available') {
                  void bridge.installUpdate();
                } else {
                  void bridge.openExternal(downloadPageUrl);
                }
              }}
            >
              {updatePhase === 'downloading'
                ? `Загрузка ${Math.round(updateState.progress * 100)}%`
                : updatePhase === 'verifying'
                  ? 'Проверка…'
                  : updatePhase === 'installing'
                    ? 'Установка…'
                    : updatePhase === 'available'
                      ? '↻ Обновить'
                      : '↻ Обновить ↗'}
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            title={t.compactMinimize}
            onClick={async () => {
              const next = await bridge.setCompactMode(true);
              setSettings(next);
            }}
          >
            ▁
          </button>
          <button
            type="button"
            className={`icon-btn ${isMaximized ? 'is-active' : ''}`}
            title={isMaximized ? 'Восстановить размер' : 'На весь экран'}
            aria-label={isMaximized ? 'Восстановить размер' : 'На весь экран'}
            onClick={async () => {
              const next = await bridge.toggleMaximize();
              setIsMaximized(next);
            }}
          >
            {isMaximized ? (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <rect x="1.5" y="3.5" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.25" />
                <path d="M3.5 3.5V2.25C3.5 1.84 3.84 1.5 4.25 1.5H9.75C10.16 1.5 10.5 1.84 10.5 2.25V7.75C10.5 8.16 10.16 8.5 9.75 8.5H8.5" stroke="currentColor" strokeWidth="1.25" />
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <rect x="1.75" y="1.75" width="8.5" height="8.5" rx="1.2" stroke="currentColor" strokeWidth="1.25" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="icon-btn"
            title={`${t.hideOverlay} (${settings.hotkey})`}
            onClick={() => void bridge.hideOverlay()}
          >
            ✕
          </button>
        </div>
      </header>

      {showHotkeyWarning && (
        <div className="top-banner is-warn" role="alert">
          <span>
            {HOTKEY_CONFLICT_MESSAGE}
            {hotkeyStatus && hotkeyStatus.requested !== hotkeyStatus.hotkey ? ` (${hotkeyStatus.requested} → ${hotkeyStatus.hotkey})` : ''}
          </span>
          <span className="top-banner-actions">
            <button type="button" className="top-banner-btn" onClick={() => setActiveTab('settings')}>
              Настройки
            </button>
            <button type="button" className="top-banner-close" aria-label="Закрыть" onClick={() => setHotkeyWarnDismissed(true)}>
              ×
            </button>
          </span>
        </div>
      )}

      {showAnnouncement && (
        <div className="top-banner is-info" role="status">
          <span>{announcementText}</span>
          <span className="top-banner-actions">
            <button type="button" className="top-banner-close" aria-label="Закрыть" onClick={dismissAnnouncement}>
              ×
            </button>
          </span>
        </div>
      )}

      {showUpdateErrorBanner && updateState && (
        <div className="top-banner is-warn" role="alert">
          <span>{updateState.message}</span>
          <span className="top-banner-actions">
            <button type="button" className="top-banner-btn" onClick={() => void bridge.openExternal(downloadPageUrl)}>
              Страница загрузки
            </button>
          </span>
        </div>
      )}

      {/* Account, Plan & Pack switcher status bar (shown only when signed in) */}
      {me && (
        <div className="status-strip">
          <div className="status-left">
            <strong>{me.user.nick}</strong>
            <span className="plan-badge" data-rank={me.plan?.code ?? ''}>
              {me.plan?.name ?? t.noPlan}
            </span>
            <span className="balance-badge">
              <strong>{Number(me.balance?.charges ?? 0).toFixed(1)}</strong> {t.chargesLeft}
            </span>
          </div>
          <div className="status-right">
            {gameStatus.runningProcess && (
              <span className="game-live-dot" title={`${t.contextAutoDetected} ${gameStatus.runningProcess}`}>
                ●
              </span>
            )}
            <div className="pack-switcher">
              {availablePacks.map((slug) => (
                <button
                  key={slug}
                  type="button"
                  className={`seg-btn ${pack === slug ? 'is-active' : ''}`}
                  onClick={() => void selectPack(slug)}
                  disabled={busy}
                >
                  {slug === 'rfab-respect' ? 'Respect' : slug.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Navigation tabs */}
      <nav className="nav-tabs">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'chat' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('chat')}
        >
          {t.tabChat}
        </button>
        {token && (
          <>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'threads' ? 'is-active' : ''}`}
              onClick={() => {
                setActiveTab('threads');
                void apiRef.current.listThreads(pack).then(setThreads).catch(() => {});
              }}
            >
              {t.tabThreads} ({threads.length})
            </button>
            {runtimeFlags.allowLocalHost && (
              <button
                type="button"
                className={`tab-btn ${activeTab === 'context' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('context')}
              >
                {t.tabContext}
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className={`tab-btn ${activeTab === 'settings' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('settings')}
        >
          ⚙ {t.tabSettings}
        </button>
        {token && (
          <button
            type="button"
            className="tab-new-chat"
            disabled={busy}
            title="Начать новый чат"
            onClick={() => {
              setSessionId(makeThreadId());
              setTurns([]);
              setChatError(null);
              setStarterItems(pickRandomStarters(pack, 4));
              setActiveTab('chat');
            }}
          >
            + Новый чат
          </button>
        )}
      </nav>

      {/* LOGIN SCREEN (when not authenticated on current host+site, unless viewing settings) */}
      {!token && activeTab !== 'settings' && (
        <div className="panel-body">
          <form className="card" onSubmit={handleLogin}>
            <h3 className="card-title">{t.loginTitle}</h3>
            <div className="muted">{t.loginSubtitle(siteLabel)}</div>

            {authError && <div className="alert-banner">{authError}</div>}

            <div className="field">
              <label>{t.loginField}</label>
              <input
                className="input"
                type="text"
                value={loginInput}
                onChange={(e) => setLoginInput(e.target.value)}
                required
                autoComplete="username"
              />
            </div>

            <div className="field">
              <label>{t.passwordField}</label>
              <div className="password-row">
                <input
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  required
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="password-toggle"
                  title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? '🙈' : '👁'}
                </button>
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={authLoading}>
              {authLoading ? t.loginBusy : t.loginSubmit}
            </button>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
              <button
                type="button"
                className="icon-btn"
                onClick={() => void bridge.openExternal(tariffsUrl)}
              >
                {t.openSiteTariffs}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => void bridge.openExternal(cabinetUrl)}
              >
                {t.openSiteCabinet}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CHAT TAB */}
      {token && activeTab === 'chat' && (
        <div className="chat-layout">
          <div className="chat-stream">
            {me && !features.game_mod && (
              <div className="lock-banner">
                <strong>🔒 {t.gameModLockedTitle}</strong>
                <span>{t.gameModLockedDesc}</span>
                <div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void bridge.openExternal(`${tariffsUrl}#plan-dragon_plus`)}
                  >
                    {t.openSiteTariffs}
                  </button>
                </div>
              </div>
            )}

            {turns.length === 0 && features.game_mod && (
              <div className="ai-welcome">
                <div className="ai-welcome-hero">
                  <div className="ai-welcome-emblem" aria-hidden="true">
                    <img className="ai-emblem-dragon" src={dragonIcon} alt="" />
                  </div>
                  <div className="ai-welcome-kicker">База знаний · {PACK_META[pack].short}</div>
                  <h1>
                    {t.assistantName(site)} <em>{PACK_META[pack].short}</em>
                  </h1>
                  <p>
                    Спроси Снегмира о расах, перках, предметах и боссах{' '}
                    <strong>
                      {PACK_META[pack].short}
                      {PACK_META[pack].version ? ` ${PACK_META[pack].version}` : ''}
                    </strong>{' '}
                    — или попроси создать билд под свой стиль игры.
                  </p>
                </div>
                <div className="ai-starters">
                  <button
                    type="button"
                    className="ai-starter is-build"
                    onClick={() => {
                      if (!busy) setWizardOpen(true);
                    }}
                  >
                    <span className="ai-starter-title">Создать билд</span>
                    <small>
                      {pack === 'rfad'
                        ? 'Интерактивный подбор расы, подкласса, камня, бога и перков под твой стиль игры'
                        : 'Интерактивный подбор расы, предыстории, камня, бога и перков под твой стиль игры'}
                    </small>
                  </button>
                  {starterItems.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className="ai-starter"
                      onClick={() => void sendQuestion(item.prompt)}
                    >
                      <span className="ai-starter-title">{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {turns.map((turn, idx) => {
              if (turn.role === 'user') {
                return (
                  <div key={idx} className="msg-card is-user">
                    <div className="msg-bubble">{turn.content}</div>
                  </div>
                );
              }

              const payload = turn.data;
              const html = renderSafeMarkdown(turn.content, payload?.answer_html, (href) =>
                apiRef.current.resolveSiteUrl(href),
              );
              const replyLinks = normalizeReplyLinks(payload?.entities, payload?.sources, (href) =>
                apiRef.current.resolveSiteUrl(href),
              );

              return (
                <div key={idx} className="msg-card is-assistant">
                  <div className="msg-head">
                    <span className="msg-author">
                      <span className="ai-msg-avatar">
                        <img src={dragonIcon} alt="" />
                      </span>
                      <span>{t.assistantName(site)}</span>
                    </span>
                  </div>

                  <div className="msg-bubble">
                    <div
                      className="msg-markdown"
                      onMouseOver={handleMarkdownMouseOver}
                      onMouseOut={handleMarkdownMouseOut}
                      onClick={handleMarkdownClick}
                      dangerouslySetInnerHTML={{ __html: html }}
                    />

                    {replyLinks.length > 0 && (
                      <div className="entity-chips">
                        {replyLinks.slice(0, 8).map((link) => {
                          const ent = entityCatalog[link.key];
                          return (
                            <a
                              key={link.key}
                              href={link.url}
                              className="entity-link-pill"
                              onMouseEnter={(ev) => {
                                if (ent) openEntityPopover(ent, ev.currentTarget, false);
                              }}
                              onMouseLeave={() => {
                                if (ent) schedulePopHide(220);
                              }}
                              onClick={(ev) => {
                                ev.preventDefault();
                                if (ent) {
                                  openEntityPopover(ent, ev.currentTarget, true);
                                } else {
                                  void bridge.openExternal(link.url);
                                }
                              }}
                            >
                              {link.label}
                              {!ent && ' ↗'}
                            </a>
                          );
                        })}
                      </div>
                    )}

                    {payload?.follow_ups && payload.follow_ups.length > 0 && (
                      <div className="followup-chips">
                        {payload.follow_ups.slice(0, 3).map((q) => (
                          <button
                            key={q}
                            type="button"
                            className="followup-btn"
                            disabled={busy}
                            onClick={() => void sendQuestion(q)}
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="msg-footer">
                      <span>
                        {payload?.meta?.cached
                          ? t.cachedZeroCharges
                          : payload?.balance?.debit
                            ? `−${Number(payload.balance.debit).toFixed(2)} ⚡`
                            : payload?.meta?.reasoning || 'none'}
                      </span>
                      {payload?.meta?.sync_failed && <span>⚠ {t.syncFailedWarn}</span>}
                    </div>
                  </div>
                </div>
              );
            })}

            {busy && (
              <div className="progress-box">
                <span className="spinner" />
                <span>{progressLabel}</span>
              </div>
            )}

            {chatError && (
              <div className="alert-banner">
                <div>{chatError}</div>
                {chatErrState?.action && (
                  <div className="alert-actions">
                    {chatErrState.action === 'topup' && (
                      <button type="button" className="btn btn-primary" onClick={() => void bridge.openExternal(tariffsUrl)}>
                        Пополнить на сайте
                      </button>
                    )}
                    {chatErrState.action === 'relogin' && (
                      <button type="button" className="btn btn-primary" onClick={() => void handleRelogin()}>
                        Войти заново
                      </button>
                    )}
                    {chatErrState.action === 'retry' && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy || !lastQuestionRef.current}
                        onClick={() => void sendQuestion(lastQuestionRef.current)}
                      >
                        Повторить
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Chat Composer (compact Gemini-style unified box) */}
          <div className="composer">
            <div className="composer-box">
              <textarea
                ref={inputRef}
                className="chat-input"
                rows={1}
                maxLength={1500}
                placeholder={t.inputPlaceholder}
                value={inputText}
                disabled={busy || !features.game_mod}
                onChange={(e) => {
                  setInputText(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(96, Math.max(30, e.target.scrollHeight))}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendQuestion();
                    if (inputRef.current) inputRef.current.style.height = '30px';
                  }
                }}
              />

              <div className="composer-bar">
                <div className="composer-left">
                  <div className="reasoning-dropdown" ref={reasoningDropdownRef}>
                    {(() => {
                      const opts = [
                        { code: 'none' as ReasoningCode, label: t.reasoningNone, allowed: true, req: '' },
                        { code: 'low' as ReasoningCode, label: t.reasoningLow, allowed: features.reasoning_low, req: 'Адепт' },
                        { code: 'high' as ReasoningCode, label: t.reasoningHigh, allowed: features.reasoning_high, req: 'Эксперт' },
                      ];
                      const activeOpt = opts.find((o) => o.code === reasoning) ?? opts[0];
                      return (
                        <>
                          <button
                            type="button"
                            className="reasoning-trigger"
                            onClick={() => setReasoningMenuOpen((v) => !v)}
                            title="Степень размышления Снегмира"
                          >
                            <svg className="spark-ico" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8L12 2z" />
                            </svg>
                            <span>{activeOpt.label}</span>
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M6 9l6 6 6-6" />
                            </svg>
                          </button>

                          {reasoningMenuOpen && (
                            <div className="reasoning-menu" role="menu">
                              {opts.map((opt) => (
                                <button
                                  key={opt.code}
                                  type="button"
                                  role="menuitem"
                                  className={`reasoning-option ${reasoning === opt.code ? 'is-active' : ''} ${!opt.allowed ? 'is-locked' : ''}`}
                                  onClick={() => {
                                    setReasoningMenuOpen(false);
                                    if (!opt.allowed) {
                                      setChatError(t.reasoningLocked(opt.req));
                                      return;
                                    }
                                    setReasoning(opt.code);
                                  }}
                                >
                                  <span>
                                    {!opt.allowed ? '🔒 ' : ''}
                                    {opt.label}
                                  </span>
                                  {reasoning === opt.code ? <span>✓</span> : !opt.allowed ? <small>{opt.req}</small> : null}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div className="composer-right">
                  {settings.voiceEnabled && (
                    <button
                      type="button"
                      className={`composer-voice-btn ${voiceRecording ? 'is-recording' : ''} ${voiceTranscribing ? 'is-busy' : ''}`}
                      disabled={busy || voiceTranscribing || !features.game_mod || !voiceStatus?.installed}
                      title={
                        !voiceStatus?.installed
                          ? 'Загрузите голосовую модель в Настройках'
                          : voiceRecording
                            ? `Идёт запись… отпустите или нажмите ${settings.voiceHotkey}`
                            : `Удерживайте для голоса или нажмите ${settings.voiceHotkey}`
                      }
                      onPointerDown={(e) => {
                        if (e.button !== 0 || voiceRecording || voiceTranscribing) return;
                        e.preventDefault();
                        void startVoiceRecording();
                      }}
                      onPointerUp={() => {
                        if (voiceRecording) void stopVoiceAndTranscribe();
                      }}
                      onPointerLeave={() => {
                        if (voiceRecording) void stopVoiceAndTranscribe();
                      }}
                    >
                      {voiceTranscribing ? (
                        <span className="spinner" />
                      ) : (
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
                          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                          <line x1="12" y1="19" x2="12" y2="22" />
                        </svg>
                      )}
                    </button>
                  )}

                  {busy ? (
                    <button
                      type="button"
                      className="composer-send-btn is-stop"
                      title={t.stopBtn}
                      onClick={() => abortRef.current?.abort()}
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <rect x="5" y="5" width="14" height="14" rx="2.5" />
                      </svg>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="composer-send-btn"
                      title={`${t.sendBtn} (Enter)`}
                      disabled={!inputText.trim() || !features.game_mod}
                      onClick={() => {
                        void sendQuestion();
                        if (inputRef.current) inputRef.current.style.height = '30px';
                      }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="12" y1="19" x2="12" y2="5" />
                        <polyline points="5 12 12 5 19 12" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* THREADS TAB */}
      {token && activeTab === 'threads' && (
        <div className="panel-body">
          <div className="card">
            <div className="card-title">
              <span>
                {t.threadsTitle} · {pack.toUpperCase()}
              </span>
              <button
                type="button"
                className="seg-btn"
                onClick={() => void apiRef.current.listThreads(pack).then(setThreads)}
              >
                ↻ {t.threadsSyncBtn}
              </button>
            </div>

            {threads.length === 0 ? (
              <div className="muted">{t.threadsEmpty}</div>
            ) : (
              threads.map((item) => (
                <div
                  key={item.id}
                  className={`list-row ${item.id === sessionId ? 'is-active' : ''}`}
                >
                  <div
                    className="list-row-title"
                    onClick={() => void openSyncedThread(item.id)}
                    title={item.title}
                  >
                    <strong>{item.title}</strong>
                    <div className="muted">
                      {item.message_count} msg · {item.updated_at}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => void removeSyncedThread(item.id)}
                  >
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* CURRENT SITUATION TAB (visible only on local stand for diagnostics) */}
      {token && runtimeFlags.allowLocalHost && activeTab === 'context' && (
        <div className="panel-body">
          <div className="card">
            <div className="card-title">
              <span>{t.contextTitle}</span>
              <button type="button" className="seg-btn" onClick={() => void rescanSavesNow()}>
                ↻ {t.contextRefreshBtn}
              </button>
            </div>

            <div className="muted">
              {gameStatus.runningProcess
                ? `${t.contextAutoDetected} ${gameStatus.runningProcess}`
                : t.contextNotRunning}
            </div>

            {currentSaveSnap && (
              <div className="list-row">
                <div className="list-row-title">
                  <strong>
                    {t.contextFromSave} {currentSaveSnap.sourceFile}
                  </strong>
                  <div className="muted">
                    {currentSaveSnap.characterName} · {currentSaveSnap.raceOrFaction || '—'} ·{' '}
                    {currentSaveSnap.levelOrRank || '—'} · {currentSaveSnap.location || '—'} (
                    {currentSaveSnap.saveTime})
                  </div>
                </div>
                <button
                  type="button"
                  className="seg-btn"
                  onClick={() => applySaveSnapshotToForm(currentSaveSnap)}
                >
                  {t.contextApplySaveBtn}
                </button>
              </div>
            )}

            <div className="field-grid">
              <div className="field">
                <label>{t.fieldCharName}</label>
                <input
                  className="input"
                  value={situation.characterName}
                  maxLength={64}
                  onChange={(e) => setSituation((s) => ({ ...s, characterName: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>{t.fieldRaceFaction}</label>
                <input
                  className="input"
                  value={situation.raceOrFaction}
                  maxLength={80}
                  onChange={(e) => setSituation((s) => ({ ...s, raceOrFaction: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>{t.fieldLevelRank}</label>
                <input
                  className="input"
                  value={situation.levelOrRank}
                  maxLength={40}
                  onChange={(e) => setSituation((s) => ({ ...s, levelOrRank: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>{t.fieldLocation}</label>
                <input
                  className="input"
                  value={situation.location}
                  maxLength={120}
                  onChange={(e) => setSituation((s) => ({ ...s, location: e.target.value }))}
                />
              </div>
              <div className="field is-full">
                <label>{t.fieldBossOrQuest}</label>
                <input
                  className="input"
                  value={situation.bossOrQuest}
                  maxLength={160}
                  onChange={(e) => setSituation((s) => ({ ...s, bossOrQuest: e.target.value }))}
                />
              </div>
              <div className="field is-full">
                <label>{t.fieldNotes}</label>
                <textarea
                  className="textarea"
                  value={situation.notes}
                  maxLength={300}
                  onChange={(e) => setSituation((s) => ({ ...s, notes: e.target.value }))}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {syncNotice && activeTab === 'threads' && null}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && (
        <div className="panel-body">
          <div className="card">
            <h3 className="card-title">{t.settingsTitle}</h3>
            {settingsToast && <div className="muted" style={{ color: 'var(--success)' }}>{settingsToast}</div>}

            <div className="field">
              <label>{t.settingsGamePackLabel}</label>
              <div className="pack-switcher">
                {availablePacks.map((slug) => (
                  <button
                    key={slug}
                    type="button"
                    className={`seg-btn ${pack === slug ? 'is-active' : ''}`}
                    onClick={() => void selectPack(slug)}
                  >
                    {slug === 'rfab-respect' ? 'Respect' : slug.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>{t.settingsHotkeyLabel}</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  value={hotkeyDraft}
                  placeholder="Alt+R"
                  onChange={(e) => setHotkeyDraft(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void applyHotkeyValue(hotkeyDraft)}
                >
                  {t.settingsApplyHotkey}
                </button>
              </div>
              {showHotkeyWarning && <div className="muted" style={{ color: 'var(--warn)' }}>{HOTKEY_CONFLICT_MESSAGE}</div>}
              <div className="hotkey-presets">
                {(['Alt+R', 'Alt+O', 'F8', 'Insert'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`seg-btn ${settings.hotkey === preset ? 'is-active' : ''}`}
                    onClick={() => void applyHotkeyValue(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-grid">
              <div className="field">
                <label>
                  {t.settingsOpacityLabel}: {Math.round(settings.opacity * 100)}%
                </label>
                <input
                  type="range"
                  min={0.5}
                  max={1}
                  step={0.01}
                  value={settings.opacity}
                  onChange={(e) => void patchSettings({ opacity: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="field">
              <label>{t.settingsSkyrimDir}</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  value={settings.skyrimSavesDir}
                  onChange={(e) => void patchSettings({ skyrimSavesDir: e.target.value })}
                />
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    const dir = await bridge.pickDirectory(settings.skyrimSavesDir);
                    if (dir) {
                      await patchSettings({ skyrimSavesDir: dir });
                      await rescanSavesNow();
                    }
                  }}
                >
                  {t.settingsBrowseBtn}
                </button>
              </div>
              <div className={`save-status ${currentSaveSnap ? 'is-ok' : 'is-missing'}`}>{saveStatusText}</div>
              <div className="muted">
                Если играете через Mod Organizer 2, сейвы лежат в профиле MO2: <code>...\ModOrganizer\profiles\&lt;профиль&gt;\saves</code> — укажите эту папку.
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={settings.autoFillFromSave}
                onChange={(e) => void patchSettings({ autoFillFromSave: e.target.checked })}
              />
              <span>{t.settingsAutoFillSave}</span>
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={settings.launchAtLogin}
                disabled={!runtimeFlags.isPackaged}
                onChange={(e) => void patchSettings({ launchAtLogin: e.target.checked })}
              />
              <span>
                Запускать вместе с Windows{!runtimeFlags.isPackaged ? ' (только в собранной версии)' : ''}
              </span>
            </label>

            <div className="field voice-settings-box">
              <label>Локальный голосовой ввод (whisper.cpp · ggml-base)</label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.voiceEnabled}
                  disabled={voiceStatus?.downloading}
                  onChange={async (e) => {
                    const next = e.target.checked;
                    const st = await bridge.setVoiceEnabled(next);
                    if (st) setVoiceStatus(st);
                    setSettings((s) => (s ? { ...s, voiceEnabled: next } : s));
                  }}
                />
                <span>Включить голосовой ввод Push-to-Talk (распознавание на CPU)</span>
              </label>

              {settings.voiceEnabled && (
                <>
                  <div className="muted">
                    {voiceStatus?.installed
                      ? 'Модель ggml-base.bin (~141 МБ) установлена в data\\models\\ и проверена по SHA-256.'
                      : voiceStatus?.downloading
                        ? voiceStatus.phase === 'downloading_engine'
                          ? `Загрузка движка whisper.cpp… ${Math.round((voiceStatus.progress || 0) * 100)}%`
                          : voiceStatus.phase === 'verifying'
                            ? 'Проверка контрольной суммы SHA-256…'
                            : `Загрузка модели ggml-base.bin… ${Math.round((voiceStatus.progress || 0) * 100)}%`
                        : 'Модель ggml-base.bin (~141 МБ) скачивается один раз в data\\models\\ с проверкой SHA-256.'}
                  </div>
                  {voiceStatus?.downloading && (
                    <div className="update-progress">
                      <div
                        className="update-progress-bar"
                        style={{ width: `${Math.round((voiceStatus.progress || 0) * 100)}%` }}
                      />
                    </div>
                  )}
                  {voiceStatus?.error && (
                    <div className="muted" style={{ color: 'var(--warn)' }}>
                      {voiceStatus.error}
                    </div>
                  )}
                  {!voiceStatus?.installed && !voiceStatus?.downloading && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={async () => {
                        const st = await bridge.installVoiceModel();
                        if (st) setVoiceStatus(st);
                      }}
                    >
                      Скачать модель ggml-base (~141 МБ)
                    </button>
                  )}

                  <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    <input
                      className="input"
                      value={voiceHotkeyDraft}
                      placeholder="Alt+V"
                      onChange={(e) => setVoiceHotkeyDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void applyVoiceHotkeyValue(voiceHotkeyDraft)}
                    >
                      Задать хоткей
                    </button>
                  </div>

                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={settings.voiceAutoSend}
                      onChange={(e) => void patchSettings({ voiceAutoSend: e.target.checked })}
                    />
                    <span>Сразу отправлять распознанный вопрос в чат</span>
                  </label>
                </>
              )}
            </div>

            <div className="field">
              <label>Версия оверлея: {runtimeFlags.appVersion || updateState?.currentVersion || '—'}</label>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  disabled={updatePhase === 'checking' || updateBusy}
                  onClick={() => void checkUpdatesNow()}
                >
                  {updatePhase === 'checking' ? 'Проверяю…' : 'Проверить обновления'}
                </button>
                <button type="button" className="btn" onClick={() => void copyDiagnosticsNow()}>
                  Скопировать диагностику
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setOnboardingStep(1);
                    void patchSettings({ onboardingCompleted: false });
                    void runSkyrimDiscovery();
                  }}
                >
                  Мастер настройки
                </button>
              </div>
              {updatePhase === 'uptodate' && <div className="muted">У вас последняя версия.</div>}
              {updatePhase === 'error' && !updateState?.latestVersion && (
                <div className="muted" style={{ color: 'var(--warn)' }}>{updateState?.message}</div>
              )}
              {(updatePhase === 'available' || updatePhase === 'manual') && (
                <div className="muted">Доступна версия {updateState?.latestVersion} — нажмите «Обновить» в шапке окна.</div>
              )}
            </div>

            {runtimeFlags.allowLocalHost && (
              <div className="muted" style={{ color: 'var(--warn)' }}>
                Режим локального стенда: {HOST_MAP.local.requiembase}
              </div>
            )}

            <div className="muted">
              {t.settingsDeviceLabel}: {deviceInfo.deviceName} · {deviceInfo.deviceHash.slice(0, 12)}…
            </div>

            {token && (
              <div style={{ display: 'flex', justifyContent: 'flex-start', gap: 6, marginTop: 4 }}>
                <button type="button" className="btn btn-danger" onClick={() => void handleLogout()}>
                  {t.logoutBtn}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* First-Run Onboarding Wizard */}
      {showOnboardingWizard && !forceUpdateBlocked && (
        <div className="ai-wizard-backdrop" role="dialog" aria-modal="true" aria-labelledby="onboardingTitle">
          <div className="ai-wizard-sheet onboarding-sheet">
            <header className="ai-wizard-head">
              <div>
                <div className="ai-wizard-kicker">Мастер первого запуска · Шаг {onboardingStep} из 3</div>
                <h2 className="ai-wizard-title" id="onboardingTitle">
                  {onboardingStep === 1
                    ? 'Вход в аккаунт RequiemBase'
                    : onboardingStep === 2
                      ? 'Игра, сейвы и сборка'
                      : 'Хоткеи и голосовой ввод'}
                </h2>
              </div>
              <button
                type="button"
                className="ai-popover-close ai-wizard-close"
                aria-label="Пропустить мастер"
                title="Пропустить мастер"
                onClick={() => void patchSettings({ onboardingCompleted: true })}
              >
                ×
              </button>
            </header>

            <div className="ai-wizard-body">
              {onboardingStep === 1 && (
                <div className="onboarding-step">
                  {token && me ? (
                    <div className="onboarding-status-ok">
                      <strong>✓ Подключено к RequiemBase</strong>
                      <div className="muted">
                        Аккаунт: <strong>{me.user.nick}</strong> · Тариф: <strong>{me.plan?.name ?? t.noPlan}</strong> · Зарядов:{' '}
                        <strong>{Number(me.balance?.charges ?? 0).toFixed(1)}</strong>
                      </div>
                    </div>
                  ) : (
                    <form
                      className="onboarding-form"
                      onSubmit={async (e) => {
                        await handleLogin(e);
                      }}
                    >
                      <div className="muted">
                        Войдите тем же ником и паролем, что на сайте RequiemBase. Токен устройства шифруется Windows DPAPI.
                      </div>
                      {authError && <div className="alert-banner">{authError}</div>}
                      <div className="field">
                        <label>{t.loginField}</label>
                        <input
                          className="input"
                          type="text"
                          value={loginInput}
                          onChange={(e) => setLoginInput(e.target.value)}
                          required
                          autoComplete="username"
                        />
                      </div>
                      <div className="field">
                        <label>{t.passwordField}</label>
                        <div className="password-row">
                          <input
                            className="input"
                            type={showPassword ? 'text' : 'password'}
                            value={passwordInput}
                            onChange={(e) => setPasswordInput(e.target.value)}
                            required
                            autoComplete="current-password"
                          />
                          <button
                            type="button"
                            className="password-toggle"
                            onClick={() => setShowPassword((v) => !v)}
                          >
                            {showPassword ? '🙈' : '👁'}
                          </button>
                        </div>
                      </div>
                      <button type="submit" className="btn btn-primary" disabled={authLoading}>
                        {authLoading ? t.loginBusy : t.loginSubmit}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {onboardingStep === 2 && (
                <div className="onboarding-step">
                  <div className="ai-wizard-group">
                    <span className="ai-wizard-label">Выберите сборку Requiem</span>
                    <div className="ai-wizard-chips" role="radiogroup">
                      {availablePacks.map((slug) => (
                        <button
                          key={slug}
                          type="button"
                          className={`ai-wiz-chip${pack === slug ? ' is-active' : ''}`}
                          onClick={() => void selectPack(slug)}
                        >
                          {PACK_META[slug].short}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field">
                    <label>Skyrim Special Edition</label>
                    <div className="muted">
                      {settings.skyrimInstallDir || discovery?.skyrimInstallDir
                        ? `Найден: ${settings.skyrimInstallDir || discovery?.skyrimInstallDir}`
                        : 'SkyrimSE.exe не найден автоматически (оверлей всё равно будет работать)'}
                    </div>
                  </div>

                  <div className="field">
                    <label>Папка сохранений (.ess)</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="input"
                        value={settings.skyrimSavesDir}
                        onChange={(e) => void patchSettings({ skyrimSavesDir: e.target.value })}
                      />
                      <button
                        type="button"
                        className="btn"
                        onClick={async () => {
                          const dir = await bridge.pickDirectory(settings.skyrimSavesDir);
                          if (dir) {
                            await patchSettings({ skyrimSavesDir: dir });
                            await rescanSavesNow();
                          }
                        }}
                      >
                        Обзор…
                      </button>
                    </div>
                    {discovery && discovery.saveCandidates.length > 1 && (
                      <div className="ai-wizard-chips is-compact" style={{ marginTop: 6 }}>
                        {discovery.saveCandidates.slice(0, 4).map((cand) => (
                          <button
                            key={cand.path}
                            type="button"
                            className={`ai-wiz-chip${settings.skyrimSavesDir === cand.path ? ' is-active' : ''}`}
                            onClick={async () => {
                              await patchSettings({ skyrimSavesDir: cand.path });
                              await rescanSavesNow();
                            }}
                          >
                            {cand.label}{cand.hasEss ? ' ✓' : ''}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className={`save-status ${currentSaveSnap ? 'is-ok' : 'is-missing'}`}>{saveStatusText}</div>
                  </div>

                  <button type="button" className="btn" disabled={discovering} onClick={() => void runSkyrimDiscovery()}>
                    {discovering ? 'Поиск…' : 'Найти игру и сейвы автоматически'}
                  </button>
                </div>
              )}

              {onboardingStep === 3 && (
                <div className="onboarding-step">
                  <div className="field">
                    <label>Хоткей показа/скрытия оверлея</label>
                    <div className="hotkey-presets">
                      {(['Alt+R', 'Alt+O', 'F8', 'Insert'] as const).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className={`seg-btn ${settings.hotkey === preset ? 'is-active' : ''}`}
                          onClick={() => void applyHotkeyValue(preset)}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field voice-settings-box">
                    <label>Голосовой ввод Push-to-Talk (опционально)</label>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={settings.voiceEnabled}
                        disabled={voiceStatus?.downloading}
                        onChange={async (e) => {
                          const next = e.target.checked;
                          const st = await bridge.setVoiceEnabled(next);
                          if (st) setVoiceStatus(st);
                          setSettings((s) => (s ? { ...s, voiceEnabled: next } : s));
                        }}
                      />
                      <span>Включить локальный голос на whisper.cpp (ggml-base, ~141 МБ)</span>
                    </label>
                    <div className="muted">
                      Модель скачивается один раз в <code>data\models\</code> с проверкой SHA-256 и работает локально на CPU без траты зарядов.
                    </div>
                    {voiceStatus?.downloading && (
                      <div className="update-progress">
                        <div
                          className="update-progress-bar"
                          style={{ width: `${Math.round((voiceStatus.progress || 0) * 100)}%` }}
                        />
                      </div>
                    )}
                    {voiceStatus?.installed && (
                      <div className="save-status is-ok">✓ Голосовая модель установлена и готова (хоткей: {settings.voiceHotkey})</div>
                    )}
                    {voiceStatus?.error && (
                      <div className="muted" style={{ color: 'var(--warn)' }}>{voiceStatus.error}</div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <footer className="ai-wizard-foot">
              {onboardingStep > 1 ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setOnboardingStep((s) => (s === 3 ? 2 : 1))}
                >
                  ← Назад
                </button>
              ) : (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void patchSettings({ onboardingCompleted: true })}
                >
                  Пропустить
                </button>
              )}

              {onboardingStep < 3 ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    if (onboardingStep === 1 && !discovery) {
                      void runSkyrimDiscovery();
                    }
                    setOnboardingStep((s) => (s === 1 ? 2 : 3));
                  }}
                >
                  Далее →
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void patchSettings({ onboardingCompleted: true })}
                >
                  Начать работу →
                </button>
              )}
            </footer>
          </div>
        </div>
      )}

      {/* Blocking Force-Update Modal */}
      {forceUpdateBlocked && updateState && (
        <div className="ai-wizard-backdrop" role="alertdialog" aria-modal="true" aria-labelledby="forceUpdateTitle">
          <div className="ai-wizard-sheet force-update-sheet">
            <header className="ai-wizard-head">
              <div>
                <div className="ai-wizard-kicker">Обязательное обновление</div>
                <h2 className="ai-wizard-title" id="forceUpdateTitle">
                  Требуется SnegmirOverlay {updateState.latestVersion}
                </h2>
              </div>
            </header>
            <div className="ai-wizard-body">
              <div className="muted">
                Текущая версия ({updateState.currentVersion}) больше не поддерживается сервером. Ваши настройки, токен и голосовая модель в папке <code>data\</code> сохранятся.
              </div>
              {updateState.notes && <div className="force-update-notes">{updateState.notes}</div>}
              {updateState.message && <div className="alert-banner">{updateState.message}</div>}
              {(updatePhase === 'downloading' || updatePhase === 'verifying' || updatePhase === 'installing') && (
                <div className="update-progress">
                  <div
                    className="update-progress-bar"
                    style={{ width: `${Math.round((updateState.progress || 0) * 100)}%` }}
                  />
                </div>
              )}
            </div>
            <footer className="ai-wizard-foot">
              <button
                type="button"
                className="btn"
                onClick={() => void bridge.openExternal(downloadPageUrl)}
              >
                Страница загрузки ↗
              </button>
              {updatePhase === 'available' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void bridge.installUpdate()}
                >
                  Обновить и перезапустить
                </button>
              )}
            </footer>
          </div>
        </div>
      )}

      {/* Interactive Build Wizard modal (1:1 with RequiemBase Zero-Token UI) */}
      {wizardOpen && (
        <div
          className="ai-wizard-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="aiWizardTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWizardOpen(false);
          }}
        >
          <div className="ai-wizard-sheet">
            <header className="ai-wizard-head">
              <div>
                <div className="ai-wizard-kicker">Мастер билда · {PACK_META[pack].short}</div>
                <h2 className="ai-wizard-title" id="aiWizardTitle">
                  Собрать билд под свой стиль
                </h2>
              </div>
              <button
                type="button"
                className="ai-popover-close ai-wizard-close"
                aria-label="Закрыть мастер"
                onClick={() => setWizardOpen(false)}
              >
                ×
              </button>
            </header>

            <div className="ai-wizard-body">
              <div className="ai-wizard-group">
                <span className="ai-wizard-label">1. Стиль игры / архетип</span>
                <div className="ai-wizard-chips" role="radiogroup" aria-label="Архетип">
                  {WIZ_ARCHETYPES.map((item) => {
                    const active = item.id === wizArch;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`ai-wiz-chip${active ? ' is-active' : ''}`}
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setWizArch(item.id);
                          if (!wizArmorTouched) {
                            setWizArmor(item.defaultArmor);
                          }
                          if (item.id === 'custom') {
                            setTimeout(() => wizCustomArchRef.current?.focus(), 0);
                          }
                        }}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                {wizArch === 'custom' && (
                  <input
                    ref={wizCustomArchRef}
                    type="text"
                    className="ai-wizard-input"
                    maxLength={120}
                    value={wizCustomArch}
                    onChange={(e) => setWizCustomArch(e.target.value)}
                    placeholder="Опиши свой архетип (например: паладин с булавой и магией света)…"
                  />
                )}
              </div>

              <div className="ai-wizard-row">
                <div className="ai-wizard-group">
                  <span className="ai-wizard-label">2. Броня</span>
                  <div className="ai-wizard-chips" role="radiogroup" aria-label="Тип брони">
                    {WIZ_ARMORS.map((item) => {
                      const active = item.id === wizArmor;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`ai-wiz-chip${active ? ' is-active' : ''}`}
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setWizArmor(item.id);
                            setWizArmorTouched(true);
                          }}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="ai-wizard-group">
                  <span className="ai-wizard-label">3. Цель билда</span>
                  <div className="ai-wizard-chips" role="radiogroup" aria-label="Цель билда">
                    {WIZ_GOALS.map((item) => {
                      const active = item.id === wizGoal;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`ai-wiz-chip${active ? ' is-active' : ''}`}
                          role="radio"
                          aria-checked={active}
                          onClick={() => setWizGoal(item.id)}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="ai-wizard-group">
                <span className="ai-wizard-label">4. Раса ({PACK_META[pack].short})</span>
                <div className="ai-wizard-chips is-compact" role="radiogroup" aria-label="Раса">
                  {[{ id: 'auto', label: 'Подбери лучшую' }, ...(PACK_RACES[pack === 'rfad' ? 'rfad' : 'rfab']).map((r) => ({ id: r, label: r }))].map(
                    (item) => {
                      const active = item.id === wizRace;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`ai-wiz-chip${active ? ' is-active' : ''}`}
                          role="radio"
                          aria-checked={active}
                          onClick={() => setWizRace(item.id)}
                        >
                          {item.label}
                        </button>
                      );
                    },
                  )}
                </div>
              </div>

              <div className="ai-wizard-group">
                <label className="ai-wizard-label" htmlFor="aiWizNotes">
                  5. Свои пожелания <small>(необязательно)</small>
                </label>
                <input
                  id="aiWizNotes"
                  type="text"
                  className="ai-wizard-input"
                  maxLength={220}
                  value={wizNotes}
                  onChange={(e) => setWizNotes(e.target.value)}
                  placeholder={
                    pack === 'rfad'
                      ? 'Например: через молнии, подкласс Паладин, без алхимии…'
                      : 'Например: через секиры, с камнем Лорда, без вампиризма…'
                  }
                />
              </div>

              <div className="ai-wizard-preview-box">
                <span className="ai-wizard-preview-tag">Итоговый запрос Снегмиру (выбор параметров не тратит заряды):</span>
                <div className="ai-wizard-preview">{buildWizardPromptText()}</div>
              </div>
            </div>

            <footer className="ai-wizard-foot">
              <button type="button" className="btn" onClick={() => setWizardOpen(false)}>
                Отмена
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => {
                  if (busy) return;
                  if (wizArch === 'custom' && !wizCustomArch.trim()) {
                    wizCustomArchRef.current?.focus();
                    return;
                  }
                  const prompt = buildWizardPromptText();
                  const freshId = makeThreadId();
                  setWizardOpen(false);
                  setSessionId(freshId);
                  void sendQuestion(prompt, freshId);
                }}
              >
                Собрать билд →
              </button>
            </footer>
          </div>
        </div>
      )}

      {/* Floating entity popover (hover to preview, click to pin — 1:1 with RequiemBase) */}
      {popoverState && (
        <div
          ref={popoverRef}
          className={`ai-popover ${popoverState.pinned ? 'is-pinned' : ''}`}
          role="dialog"
          aria-label={popoverState.entity.name}
          style={
            popoverPos
              ? { left: `${popoverPos.left}px`, top: `${popoverPos.top}px`, visibility: 'visible' }
              : { left: '12px', top: '12px', visibility: 'hidden' }
          }
          onMouseEnter={cancelPopHide}
          onMouseLeave={() => {
            if (!popoverState.pinned) {
              schedulePopHide(180);
            }
          }}
        >
          <div className="ai-popover-head">
            <div className="ai-popover-title">{popoverState.entity.name}</div>
            <div className="ai-popover-head-right">
              {(popoverState.entity.type_label || popoverState.entity.entity_type) && (
                <span className="ai-popover-type">
                  {popoverState.entity.type_label || popoverState.entity.entity_type}
                </span>
              )}
              <button
                type="button"
                className="ai-popover-close"
                aria-label="Закрыть подсказку"
                onClick={closePopover}
              >
                ×
              </button>
            </div>
          </div>

          {Array.isArray(popoverState.entity.stat_badges) && popoverState.entity.stat_badges.length > 0 && (
            <div className="ai-popover-stats">
              {popoverState.entity.stat_badges.slice(0, 8).map((b, i) => (
                <span key={i} className="ai-popover-stat" data-tint={b.tint || 'neutral'}>
                  <span className="ai-stat-val">{b.value}</span>
                  <span className="ai-stat-lbl">{b.label}</span>
                </span>
              ))}
            </div>
          )}

          {popoverState.entity.snippet && (
            <div className="ai-popover-snippet">{popoverState.entity.snippet}</div>
          )}

          <div className="ai-popover-actions">
            {popoverState.entity.url && (
              <a
                href={apiRef.current.resolveSiteUrl(popoverState.entity.url)}
                className="ai-popover-btn"
                onClick={(e) => {
                  e.preventDefault();
                  void bridge.openExternal(apiRef.current.resolveSiteUrl(popoverState.entity.url));
                }}
              >
                Открыть в базе ↗
              </a>
            )}
            <button
              type="button"
              className="ai-popover-btn is-primary"
              disabled={busy}
              onClick={() => {
                const name = popoverState.entity.name;
                closePopover();
                void sendQuestion(`Расскажи подробнее про «${name}»`);
              }}
            >
              Рассказать поподробнее
            </button>
          </div>
        </div>
      )}

      {/* Custom full-perimeter edge/corner resize handles */}
      {!isMaximized && (
        <>
          <div className="resize-handle resize-handle-n" onPointerDown={startWindowResize('n')} />
          <div className="resize-handle resize-handle-s" onPointerDown={startWindowResize('s')} />
          <div className="resize-handle resize-handle-e" onPointerDown={startWindowResize('e')} />
          <div className="resize-handle resize-handle-w" onPointerDown={startWindowResize('w')} />
          <div className="resize-handle resize-handle-nw" onPointerDown={startWindowResize('nw')} />
          <div className="resize-handle resize-handle-ne" onPointerDown={startWindowResize('ne')} />
          <div className="resize-handle resize-handle-sw" onPointerDown={startWindowResize('sw')} />
          <div className="resize-handle resize-handle-se" onPointerDown={startWindowResize('se')} />
        </>
      )}
    </div>
  );
};
