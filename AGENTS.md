# Oddech Lab — Zasady projektu i wytyczne (AGENTS.md)

Ten plik określa cel aplikacji **Oddech Lab** oraz nienaruszalne zasady projektowe i techniczne obowiązujące przy każdej zmianie w tym repozytorium.

---

## 1. Cel i zakres aplikacji

* **Oddech Lab** to spokojny, lokalny (Zero-Build PWA) instrument do obserwacji nawyków paleniowych i rzucania palenia **wyłącznie dla papierosów** (tryb jednej substancji).
* **Nie rozbudowywać tej aplikacji** o inne używki (alkohol, konopie) ani o złożone warianty (Glo/Neo, fajka, paczki tytoniu) — zaawansowana aplikacja wielosubstancyjna jest rozwijana w osobnym repozytorium.
* Zamiast tego dbać o **prostotę, niezawodność i kompatybilność danych** z przyszłą aplikacją zaawansowaną.

---

## 2. Zasady projektowe: AuDHD + 70+ na telefonie

Każda funkcja i element interfejsu muszą jednocześnie wspierać osoby neuroatypowe (**AuDHD**) oraz osoby starsze (**70+**) korzystające z telefonu:

### Minimum przycisków, maksimum funkcjonalności
* **Ekran Start** musi pozostać skrajnie prosty: wyłącznie **3 główne akcje** (*Zapaliłem*, *Ominąłem*, *Mam głód / SOS*) oraz dyskretny pasek statusu.
* Nie dodawać na ekran Start zbędnych przycisków, wykresów, liczników passy ani konfiguracji.

### Progressive Disclosure (także w Ustawieniach)
* Pokazywać tylko to, co potrzebne w danym momencie.
* Opcje zaawansowane, kalibrację, edycję historii i zarządzanie danymi trzymać poza ekranem Start (w *Laboratorium* lub *Ustawieniach*), w logicznie pogrupowanych kartach.
* Nie zmuszać użytkownika do przechodzenia przez formularze przy codziennym zapisywaniu zdarzeń.

### Save-on-Tap i rozdzielenie stopera
* **Przycisk „Zapaliłem” na ekranie Start NIE może uruchamiać stopera.** Zawsze zapisuje zdarzenie natychmiast jednym kliknięciem z użyciem **uśrednionego czasu palenia** (`getEffectiveAvgSmokeSeconds()`).
* **Pomiar długości palenia papierosa** jest osobnym narzędziem (`#measure-modal`, dostępnym z *Ustawień* i *Laboratorium*), z bezpiecznikiem `>15 min` i wyborem po zatrzymaniu:
  * dodać papierosa do wypalonych i zapisać pomiar do średniej,
  * zapisać sam pomiar do średniej (bez dodawania sztuki),
  * odrzucić pomiar.
* Wybór powodu/wyzwalacza w dolnej szufladzie jest zawsze opcjonalny; auto-zamykanie po wyborze kafelka trwa ok. `750 ms` z wyraźnym potwierdzeniem (`✓`).

### Zero zerowania passy i zero wstydu
* Nigdy nie wprowadzać liczników „X dni bez wpadki”, które zerują się po jednym papierosie.
* Pokazywać bilans sprawczości (*Ominięte* vs. *Zapalone*), oszczędności, odzyskany czas i wydłużanie odstępów.

### Higiena sensoryczna
* Brak migających lub natarczywych animacji, brak konfetti, brak alarmowej czerwieni, brak agresywnych powiadomień push.
* Respektować `prefers-reduced-motion`.
* Utrzymywać dwa matowe, spokojne motywy: **Grafit (Noc)** oraz **Ciepły papier (Dzień)**.
* W module SOS używać spokojnego, statycznego licznika rytmu oddechu (`4 s` wdech / `6 s` wydech) oraz `Screen Wake Lock API`.

### Ergonomia mobilna dla 70+
* **Nigdy nie blokować powiększania ekranu** — w `<meta name="viewport">` zakazane są `maximum-scale=1.0` oraz `user-scalable=no`.
* Stosować jednostki `rem` dla typografii i zachować przełącznik rozmiaru tekstu (*Normalny / Duży / Bardzo duży*).
* Minimalny rozmiar celów dotykowych (przyciski, ikony, krzyżyki, przełączniki): **`44–48 px`**.
* Nie polegać wyłącznie na kolorze — liczby i ikony (np. pasek statusu, przycisk motywu) muszą mieć jawne etykiety tekstowe.
* Chronić przed przypadkowym kliknięciem (drżenie dłoni): `debounce` na stoperze, potwierdzenie (`confirm`) przy usuwaniu wyzwalaczy, zamienników i wpisów historii, dłuższy czas wyświetlania `toast` (min. `4 s`).
* Utrzymywać **łagodny zestaw zamienników SOS (70+)** (bez ryzykownych ćwiczeń fizycznych typu przysiady) oraz **krótkie podsumowanie słowne** nad wykresami w Laboratorium.
* Dbać o podstawową dostępność ARIA (`aria-label`, `role="dialog"`, `aria-modal`, `aria-live`, `aria-current`).

---

## 3. Zasady techniczne i kompatybilność danych

* **Architektura Zero-Build PWA:** aplikacja składa się ze szkieletu [index.html](file:///c:/Users/Admin/Documents/GitHub/Inne_projekty/oddech-lab/index.html), arkusza [styles.css](file:///c:/Users/Admin/Documents/GitHub/Inne_projekty/oddech-lab/styles.css) oraz natywnych modułów ES w katalogu `js/*.js` (ładowanych przez `<script type="module" src="./js/app.js">`) — bez bundlera, transpilacji i zewnętrznych frameworków. Dane przechowywane są w 100% lokalnie (`localStorage`).
* **Czysta warstwa domenowa i testy:** logikę obliczeniową (`js/analytics.js`, `js/utils.js`) oraz eksport/import (`js/backup.js`, `js/state.js`) utrzymywać bez zależności od DOM, a przy zmianach weryfikować testami wbudowanym runnerem `node --test` (`tests/*.test.mjs`, uruchamiane przez `npm test`; `package.json` nie może mieć zależności).
* **Akcje w modułach widoków:** każdy `js/ui-*.js` eksportuje mapy `clickActions` / `changeActions` / `inputActions` / `backdropActions` (`'nazwa-akcji': (el, event) => …`). `app.js` tylko je łączy (`mergeActionMaps()` zgłasza duplikaty) — nowej akcji nie dopisywać do `app.js`, chyba że dotyczy nawigacji.
* **Motyw Ciepły papier:** karty jaśniejsze od tła (kartka na biurku) z cieniem `--card-shadow` i wyraźną krawędzią; tekst kolorowy (szałwia, bursztyn) ma kontrast min. 4,5:1 także na samym tle.
* **Wykresy jak linia plotera:** cienkie linie, kreskowanie i igły zamiast pełnych słupków; jedna kreska = jedno zdarzenie, gdy się mieści (`hatchColumn()` w `ui-lab.js`).
* **Wygląd przez klasy, nie `style="…"`:** kolory, rozmiary tekstu, grubości i odstępy przez klasy pomocnicze z końca `styles.css` (skala tekstu `.fs-xs … .fs-xl`, zawsze w `rem`). W `style="…"` wolno zostawić tylko `display:none` przełączane z JS, wartości liczone w kodzie (`${…}`) i drobne odstępy.
* **Czcionka lokalna:** Atkinson Hyperlegible Next (wersja zmienna 200–800, podzbiory łaciński i łaciński rozszerzony) z katalogu `fonts/`. Liczby i stopery tą samą czcionką z `font-variant-numeric: tabular-nums`. Bez zewnętrznych CDN — test pilnuje braku adresów `http(s)://` w `index.html` i `styles.css`.
* **Jedna doba nawyku:** „dziś” zawsze liczyć funkcją `isSameHabitDay()` / `getHabitDayKey()` (zmiana dnia o 04:00), nigdy od północy.
* **Bezpieczne dane:** `saveState()` nie rzuca wyjątków (zwraca `true`/`false`), a uszkodzony zapis przy wczytaniu trafia do kopii awaryjnej (`CORRUPT_BACKUP_KEY`) zamiast zostać nadpisany. Nazwy od użytkownika (`label`) wstawiane do HTML zawsze przez `escapeHtml()`; tytuł i opis kart Laboratorium escapuje jedno miejsce — `renderLabDetails()` (nie escapować ich drugi raz przy wywołaniu).
* **Aktualizacja Service Workera:** po każdej zmianie w `index.html`, `styles.css`, `js/*.js` lub zasobach PWA należy zaktualizować listę `ASSETS` (jeśli doszedł plik) i podbić `CACHE_NAME` w [sw.js](file:///c:/Users/Admin/Documents/GitHub/Inne_projekty/oddech-lab/sw.js).
* **Koszty do 2 miejsc po przecinku:** średni koszt 1 papierosa (`getAvgCostPerCig()`) oraz kwoty oszczędności zawsze liczyć i wyświetlać z dokładnością do dwóch miejsc po przecinku (`formatPLN()`).
* **Kompatybilność z aplikacją wielosubstancyjną (schemat `v2`):**
  * Zachowywać metadane w JSON: `schema: "oddech-lab"`, `schemaVersion: 2`, `exportedAt`, `app`, `smokeDurationSamples`.
  * Każde zdarzenie w `events` powinno zawierać pola: `substanceId: "nicotine"`, `variantId: "cigarette"`, `unitCostSnapshot` (koszt 1 szt. w momencie zdarzenia).
  * Importer JSON musi zachowywać wsteczną kompatybilność ze starszymi plikami (`v1`).
