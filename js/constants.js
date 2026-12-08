export const APP_VERSION = '1.18';
export const STORAGE_KEY = 'oddech_lab_v1';
export const SCHEMA_NAME = 'oddech-lab';
export const SCHEMA_VERSION = 2;
export const SAFEGUARD_LIMIT_SEC = 15 * 60;
export const MEASURE_SAFEGUARD_SIGNAL_SEC = 7 * 60; // 7-minute audible safeguard reminder
export const SOS_DURATION_SEC = 180;
export const LAST_EVENT_VISIBILITY_MS = 2 * 60 * 1000; // 2 minutes
export const AUTO_CLOSE_DELAY_MS = 750;
export const SMOKE_DEBOUNCE_MS = 1500;
export const TOAST_DURATION_MS = 4000;
export const HABIT_DAY_ROLLOVER_HOUR = 4; // 04:00 AM rollover keeps late-night cigs in the same waking day
export const DEFAULT_WAKE_START_HADJ = 7.0; // 07:00
export const DEFAULT_WAKE_END_HADJ = 23.0; // 23:00 (16h waking window, 8h sleep)
export const OBS_INTRADAY_MAX_GAP_MIN = 360; // 6h max intra-day gap in Observation
export const QUIT_INTRADAY_MAX_GAP_MIN = 720; // 12h max intra-day gap in Quitting
export const PHASE_ACCIDENTAL_TOGGLE_MS = 15 * 60 * 1000; // 15 min grace window for accidental mode switch

export const SUBSTITUTE_PRESETS = {
  audhd: [
    { id: 'sub_1', triggerId: 'overstim', label: 'Wyjdź na zewnątrz na 3–5 min bez telefonu i zrób 6 wolnych wydechów.' },
    { id: 'sub_2', triggerId: 'overstim', label: 'Załóż słuchawki z wyciszeniem lub zamknij oczy w cichym miejscu na 3 min.' },
    { id: 'sub_3', triggerId: 'boredom', label: 'Wypij szklankę zimnej wody albo weź bardzo ostrą miętę / imbir.' },
    { id: 'sub_4', triggerId: 'boredom', label: 'Zrób 15 przysiadów lub energicznie rozciągnij barki i dłonie.' },
    { id: 'sub_5', triggerId: 'transition', label: 'Wstań, przejdź się po pomieszczeniu i nazwij na głos kolejne zadanie.' },
    { id: 'sub_6', triggerId: 'habit', label: 'Weź wykałaczkę miętową, słomkę albo przedmiot sensoryczny do dłoni.' },
    { id: 'sub_7', triggerId: 'stress', label: 'Rozluźnij szczękę i opuść barki; 5 głębokich wydechów jak przy wypuszczaniu dymu.' },
    { id: 'sub_8', triggerId: 'social', label: 'Trzymaj w dłoni kubek z napojem lub wyjdź na chwilę złapać dystans.' }
  ],
  gentle: [
    { id: 'sub_g1', triggerId: 'overstim', label: 'Otwórz okno lub wyjdź na balkon na 3 minuty i weź 5 spokojnych oddechów.' },
    { id: 'sub_g2', triggerId: 'overstim', label: 'Usiądź wygodnie w cichym pokoju, zamknij oczy i odpocznij przez 3 minuty.' },
    { id: 'sub_g3', triggerId: 'boredom', label: 'Wypij powoli szklankę wody lub filiżankę ciepłej herbaty.' },
    { id: 'sub_g4', triggerId: 'boredom', label: 'Przejdź się spokojnie po mieszkaniu lub zajrzyj do krzyżówki / książki.' },
    { id: 'sub_g5', triggerId: 'transition', label: 'Zrób krótką przerwę: przeciągnij ręce i ramiona, zanim zaczniesz kolejne zajęcie.' },
    { id: 'sub_g6', triggerId: 'habit', label: 'Weź łagodny cukierek ziołowy lub miętowy i zajmij dłonie kubkiem z napojem.' },
    { id: 'sub_g7', triggerId: 'stress', label: 'Rozluźnij szczękę i opuść barki; 5 powolnych, długich wydechów.' },
    { id: 'sub_g8', triggerId: 'social', label: 'Trzymaj w dłoni szklankę lub filiżankę albo zadzwoń do bliskiej osoby.' }
  ]
};

export function createDefaultState(nowIso = new Date().toISOString()) {
  return {
    schema: SCHEMA_NAME,
    schemaVersion: SCHEMA_VERSION,
    app: {
      name: 'Oddech Lab',
      mode: 'single-substance',
      substanceId: 'nicotine',
      defaultVariantId: 'cigarette'
    },
    settings: {
      theme: 'graphite', // 'graphite' | 'paper'
      fontSize: 'normal', // 'normal' | 'large' | 'xlarge'
      soundLevel: 'gentle', // 'off' | 'gentle' | 'clear'
      breathSound: true,
      autoCloseSheet: true,
      showCravingLevel: true,
      phase: 'observation',
      phaseChangedAt: nowIso,
      packPrice: 22.0,
      cigsPerPack: 20,
      minutesPerCig: 5.0,
      manualBaselineCigsPerDay: null,
      quittingPeriods: [],
      savingsGoalName: '',
      savingsGoalAmount: 0,
      triggers: [
        { id: 'transition', label: 'Przejście między zadaniami' },
        { id: 'overstim', label: 'Przebodźcowanie' },
        { id: 'boredom', label: 'Nuda / brak dopaminy' },
        { id: 'stress', label: 'Stres / napięcie' },
        { id: 'habit', label: 'Kawa / posiłek / nawyk' },
        { id: 'social', label: 'Sytuacja społeczna' }
      ],
      substitutes: structuredClone(SUBSTITUTE_PRESETS.audhd)
    },
    activeMeasure: null,
    activeDelay: null,
    smokeDurationSamples: [],
    events: []
  };
}

export const DEFAULT_STATE = createDefaultState();

export const WITHDRAWAL_GUIDE_DAYS = [
  {
    day: 1,
    peak: true,
    title: 'Pierwsze godziny zmiany rytmu',
    body: 'Tlenek węgla zaczyna opuszczać krew, ale mózg przyzwyczajony do stałych dawek wysyła pierwsze sygnały alarmowe. Rozkojarzenie i odruch sięgania ręką po paczkę to reakcja receptorów nikotynowych — to nikotyna, nie brak silnej woli.',
    tip: 'Trzymaj pod ręką szklankę wody i korzystaj z opcji „Opóźnij decyzję”, zamiast toczyć ze sobą walkę.'
  },
  {
    day: 2,
    peak: true,
    title: 'Szczyt sygnałów z ciała',
    body: 'Nikotyna niemal całkowicie opuszcza organizm, dlatego receptory najgłośniej domagają się kolejnej dawki. Drażliwość, napięcie czy trudność z zebraniem myśli to przejściowy objaw odstawienia — nie pogorszenie Twojej uwagi ani cech charakteru.',
    tip: 'Każda pojedyncza fala głodu trwa zwykle ok. 3 minut. Włącz spokojny rytm oddechu 4 s / 6 s w SOS.'
  },
  {
    day: 3,
    peak: true,
    title: 'Mgła poznawcza i spadek dopaminy',
    body: 'Dni 2–3 to zazwyczaj szczyt fizycznego odstawienia, który przy ADHD lub zmęczeniu łatwo pomylić z „niemożnością skupienia się bez papierosa”. To układ nerwowy na nowo uczy się regulować energię bez sztucznego stymulantu.',
    tip: 'Obniż dziś wymagania wobec siebie i rób krótkie, ciche przerwy na odpoczynek bez papierosa.'
  },
  {
    day: 4,
    peak: true,
    title: 'Przesilenie fizycznej fali',
    body: 'Najostrzejszy głód fizyczny zaczyna powoli tracić siłę, choć fale zniecierpliwienia mogą wracać o stałych porach dnia. Niepokój w dłoniach to pamięć mięśniowa powtarzanego latami ruchu, a nie realna potrzeba zapalenia.',
    tip: 'Zajmij dłonie kubkiem ciepłej herbaty, miętówką albo drobnym przedmiotem.'
  },
  {
    day: 5,
    peak: true,
    title: 'Koniec najtrudniejszej piątki',
    body: 'Pierwsze 5 dni to etap, w którym odstawienie najmocniej udaje przemęczenie, złość i chaos w głowie. Po tym progu fizyczne impulsy stają się stopniowo krótsze i łatwiejsze do przeczekania.',
    tip: 'Spójrz na swoje ominięte papierosy — każdy z nich to realny zysk dla oddechu, niezależnie od ewentualnych potknięć.'
  },
  {
    day: 6,
    peak: false,
    title: 'Puste miejsca między zajęciami',
    body: 'Gdy ciało zaczyna się wyciszać, wyraźniej widać sytuacje nawykowe: po posiłku, do kawy czy przy przejściu między zadaniami. Mózg szuka znanego „przecinka” w planie dnia, który wcześniej wyznaczał papieros.',
    tip: 'Zastąp dawny sygnał krótką zmianą miejsca — otwórz okno albo przejdź się spokojnie po mieszkaniu.'
  },
  {
    day: 7,
    peak: false,
    title: 'Tydzień nowego doświadczenia',
    body: 'Krążenie i oddech pracują już swobodniej, a zmysły węchu oraz smaku stają się wyraźniejsze. Pojawiające się myśli o paleniu są teraz głównie echem przyzwyczajenia, a nie głodem fizycznym.',
    tip: 'Gdy pojawi się myśl „zapalę tylko jednego na próbę”, odrocz decyzję o 15 minut w module SOS.'
  },
  {
    day: 8,
    peak: false,
    title: 'Nuda i szukanie szybkiego bodźca',
    body: 'W drugim tygodniu wyzwalaczem częściej niż stres bywa zwykła nuda albo dłuższe czekanie. Układ nagrody pamięta, że papieros dawał natychmiastowy, przewidywalny bodziec sensoryczny.',
    tip: 'Miej pod ręką łagodny zamiennik: zimną wodę, ziołowy cukierek, książkę, krzyżówkę lub krótką rozmowę.'
  },
  {
    day: 9,
    peak: false,
    title: 'Oczyszczanie dróg oddechowych',
    body: 'Możesz zauważyć poranne odkrztuszanie lub chwilową suchość w gardle — to dobry sygnał, że rzęski w oskrzelach odrastają i oczyszczają płuca. To proces regeneracji, a nie pogorszenie zdrowia.',
    tip: 'Pij w ciągu dnia więcej wody lub ciepłych naparów małymi łykami.'
  },
  {
    day: 10,
    peak: false,
    title: 'Odpoczynek od przebodźcowania bez dymu',
    body: 'W napięciu łatwo zatęsknić za „wyjściem na papierosa”. Pamiętaj, że prawdziwą ulgę dawało wyjście w ciche miejsce i głębokie wydechy — sama nikotyna w rzeczywistości podnosi tętno.',
    tip: 'Zrób sobie legalną 3-minutową przerwę w ciszy, dokładnie tak jak dawniej, tylko bez papierosa.'
  },
  {
    day: 11,
    peak: false,
    title: 'Stabilizacja uwagi i energii',
    body: 'Wahania nastroju i rozproszenie z pierwszego tygodnia wyraźnie słabną, ponieważ receptory w mózgu wracają do naturalnej równowagi. Układ nerwowy nie musi już co godzinę gasić głodu odstawiennego.',
    tip: 'Zauważ spokojniejsze, dłuższe fragmenty dnia, w których temat palenia w ogóle się nie pojawia.'
  },
  {
    day: 12,
    peak: false,
    title: 'Zaskakujące skojarzenia sytuacyjne',
    body: 'Impuls pojawia się już znacznie rzadziej, ale potrafi zaskoczyć w towarzystwie, przy telefonie lub w znanym miejscu. Nagła myśl o papierosie to tylko stary ślad pamięciowy — nie powrót uzależnienia.',
    tip: 'Nazwij ten moment spokojnie w myślach: „to tylko dawne skojarzenie” i pozwól mu minąć w 2–3 minuty.'
  },
  {
    day: 13,
    peak: false,
    title: 'Spokojniejszy rytm dnia',
    body: 'Twój dzień przestaje być pocięty przymusowymi przerwami na dym, a oddech przy spacerze czy wchodzeniu po schodach staje się lżejszy. Nawet przy stopniowej redukcji każdy dłuższy odstęp odciąża organizm.',
    tip: 'Sprawdź powyżej odzyskany czas i Skarbonkę — to namacalny ślad Twoich spokojnych decyzji.'
  },
  {
    day: 14,
    peak: false,
    title: 'Dwa tygodnie przebudowy nawyku',
    body: 'Dwa tygodnie to przełomowy punkt: fizyczny głód nikotynowy jest już minimalny, a większość codziennych sytuacji znasz już bez papierosa. Pamiętaj, że pojedyncze potknięcie nigdy nie kasuje wypracowanej zmiany.',
    tip: 'Idź dalej we własnym tempie — w trudniejszej chwili masz pod ręką SOS oraz swoje najskuteczniejsze zamienniki.'
  }
];

export const SOS_WAVE_STAGES = [
  {
    stage: 'Fala głodu · Minuta 1 z 3',
    msg: 'Zauważ ten impuls bez walki. Głód nikotynowy to tylko przejściowa fala w ciele — nie musisz za nią iść.'
  },
  {
    stage: 'Fala głodu · Minuta 2 z 3',
    msg: 'Fala właśnie osiąga swój szczyt. Pozwól jej płynąć i skup się na wolnym, długim wydechu.'
  },
  {
    stage: 'Fala głodu · Minuta 3 z 3',
    msg: 'Największe napięcie zaczyna opadać. Każda spokojna sekunda teraz działa na Twoją korzyść.'
  },
  {
    stage: 'Fala głodu · Szczyt minął',
    msg: 'Minęły 3 minuty — fizyczny szczyt fali opadł. Możesz teraz spokojnie podjąć własną decyzję.'
  }
];
