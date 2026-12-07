# Oddech Lab

**Spokojny instrument laboratoryjny do obserwacji nawyków paleniowych i rzucania palenia — zaprojektowany pod funkcjonowanie w spektrum autyzmu i z ADHD (AuDHD) oraz ergonomię dla osób starszych (70+) na telefonie.**

---

## Sens i filozofia

Większość aplikacji do rzucania palenia zawodzi osoby neuroatypowe i wieloletnich palaczy z dwóch powodów: po pierwsze, opierają się na mechanizmie **passy (streaks)**, który po jednym potknięciu zeruje cały postęp i uruchamia spiralę wstydu; po drugie, traktują papierosa wyłącznie jako nośnik nikotyny.

Przy połączeniu spektrum i ADHD papieros pełni zazwyczaj bardzo konkretną **funkcję regulacyjną**:
* wyznacza przewidywalną przerwę i granicę między zadaniami,
* pozwala legalnie wyjść z przebodźcowanego pomieszczenia,
* dostarcza natychmiastowego, powtarzalnego bodźca sensorycznego (rytuał dłoni, głęboki wydech),
* ratuje przy nagłym spadku dopaminy.

**Oddech Lab** nie jest nadzorcą ani grą z konfetti i odznakami. Działa jak ciche, proste narzędzie badawcze: pomaga najpierw zrozumieć, *jaką dokładnie pracę wykonuje dla Ciebie papieros*, a potem stopniowo zastępować tę funkcję innymi narzędziami — bez karania, presji i zbędnych bodźców.

---

## Zasady projektowe (AuDHD + 70+)

* **Minimum przycisków, maksimum funkcjonalności (Progressive Disclosure):** Na ekranie głównym zostają wyłącznie trzy czytelne akcje i dyskretny pasek statusu z jawnymi etykietami. Rozszerzone ustawienia, lista dzisiejszych wpisów i osobny stoper kalibracji czasu znajdują się w dedykowanych miejscach, nie zaśmiecając ekranu Start.
* **Zero zerowania passy (Sprawczość zamiast perfekcji):** Zamiast licznika „X dni bez wpadki” aplikacja śledzi bilans decyzji (*Ominięte* vs. *Zapalone*) oraz wydłużanie średniego odstępu między papierosami. Jeden zapalony papieros to punkt danych, nie porażka.
* **Save-on-Tap (Zero tarcia wykonawczego):** Kliknięcie **„Zapaliłem”** na ekranie Start zapisuje zdarzenie natychmiast z aktualnym **uśrednionym czasem palenia** (bez konieczności pamiętania o wyłączaniu stopera). Wybór powodu jest opcjonalny, a po kliknięciu jednego kafelka szuflada podświetla wybór (`✓`) i zamyka się sama.
* **Osobny pomiar długości palenia (kalibracja średniej):** Aby poznać swój realny czas palenia bez komplikowania ekranu Start, w *Laboratorium* oraz w *Ustawieniach* dostępny jest osobny **stoper pomiaru papierosa** (działa także przy zablokowanym ekranie i ma bezpiecznik `>15 min`). Po zgaszeniu decydujesz, czy dodać tego papierosa do wypalonych i do średniej, czy zapisać sam pomiar do uśredniania.
* **Higiena sensoryczna (Dzień / Noc):** Brak migających animacji, brak agresywnych powiadomień push i brak alarmowej czerwieni. Do wyboru są dwa matowe motywy: **Grafit (Noc)** oraz **Ciepły papier (Dzień)** — zapewniający wysoką czytelność w słońcu bez oślepiającej bieli.
* **Dostępność i wygoda na telefonie (70+):** Odblokowane powiększanie ekranu palcami, skalowanie w jednostkach `rem` + przełącznik rozmiaru tekstu (*Normalny / Duży / Bardzo duży*), duże cele dotykowe (min. `44–48 px`), potwierdzenie przed usuwaniem wpisów/tagów, łagodny zestaw zamienników SOS (70+) oraz czytelne podsumowanie słowne nad wykresami.

---

## Dwie fazy pracy

### Faza 0: Obserwacja (Tryb Badacza)
Przez pierwsze 7–14 dni nie musisz rzucać. Celem jest spokojne zebranie punktu odniesienia:
* mapa godzin wysokiego ryzyka (`00–23`),
* ranking wyzwalaczy (realna funkcja papierosa),
* średnia dzienna liczba sztuk, średni odstęp między nimi oraz realny średni czas palenia (z osobnego stopera).

### Faza 1: Redukcja i rzucanie
Gdy znasz już swoje wzorce, przełączasz aplikację w tryb rzucania. Laboratorium odblokowuje:
* **Podsumowanie słowne** i **Bilans sprawczości** (procent ominiętych pokus, zaoszczędzone pieniądze liczone z dokładnością do dwóch miejsc po przecinku oraz odzyskany czas),
* **Krzywą wydłużania odstępu** zestawioną z punktem odniesienia z Fazy 0,
* **Moduł SOS (3 minuty)** — pasek postępu oswajający ślepotę czasową, spokojny statyczny licznik rytmu oddechu (`4 s` wdech / `6 s` wydech), blokada wygaszania ekranu (Wake Lock) i zamienniki dopasowane do wyzwalacza,
* **Opóźniacz (10 / 15 / 30 min)** — omijający opór przed sztywnym zakazem poprzez spokojne odroczenie decyzji,
* **Tabelę skuteczności zamienników** oraz listę **Dzisiejsze wpisy** z możliwością edycji lub usunięcia pomyłki.

---

## Prywatność, kompatybilność i architektura (Zero-Build PWA)

Aplikacja jest w pełni statycznym **PWA (Progressive Web App)** napisanym w czystym HTML, CSS i JavaScript — bez frameworków, serwerów, logowania i zewnętrznego śledzenia.

* **100% lokalne dane:** Cała historia zapisywana jest wyłącznie w pamięci `localStorage` Twojej przeglądarki.
* **Kompatybilność z przyszłą aplikacją wielosubstancyjną (schemat `v2`):** Eksport **JSON** i **CSV** (UTF-8 BOM) zapisuje metadane schematu, próbki pomiarów czasu (`smokeDurationSamples`) oraz ustandaryzowane pola zdarzeń (`substanceId`, `variantId`, `unitCostSnapshot` do 2 miejsc po przecinku), dzięki czemu dane można łatwo przenieść do bardziej zaawansowanej aplikacji.
* **Praca offline:** Plik `sw.js` (Service Worker) zapisuje zasoby w pamięci podręcznej urządzenia, dzięki czemu aplikacja działa bez dostępu do internetu.

### Struktura repozytorium

```text
.
├── index.html       # Szkielet interfejsu (widoki, szuflada kontekstu, modale)
├── styles.css       # Style aplikacji, motywy (Grafit / Ciepły papier) i klasy pomocnicze (.c-*, .fs-*, .mt-* …)
├── fonts/           # Atkinson Hyperlegible Next (zmienna WOFF2, licencja SIL OFL — fonts/OFL.txt), bez Google Fonts
├── js/              # Natywne moduły ES (Zero-Build, bez bundlera)
│   ├── constants.js # Stałe domenowe, DEFAULT_STATE, presety i przewodnik 14 dni
│   ├── utils.js     # Formatowanie, mediana i obliczenia doby nawykowej (04:00)
│   ├── state.js     # Stan aplikacji/UI, bezpieczny zapis localStorage (kopia awaryjna) i przełączanie faz
│   ├── analytics.js # Analityka: baseline Fazy 0, okno czuwania i oszczędności
│   ├── backup.js    # Eksport i import JSON (v1/v2, scalanie) oraz CSV (UTF-8 BOM)
│   ├── audio.js     # Web Audio API, wibracje i Screen Wake Lock API
│   ├── ui-toast.js  # Powiadomienia toast, przełączanie motywu i skali tekstu
│   ├── ui-start.js  # Widok Start, szuflada kontekstu, SOS/opóźniacz i stoper pomiaru
│   ├── ui-lab.js    # Widok Wykresy (Laboratorium), kalkulator i Skarbonka
│   ├── ui-settings.js # Widok Ustawienia, kopie danych i instalacja PWA
│   └── app.js       # Punkt wejścia, nawigacja, timery w tle; łączy mapy akcji z modułów widoków
├── tests/           # Testy jednostkowe warstwy domenowej (`npm test`, zero zależności)
├── package.json     # Tylko skrypt `npm test` (Node ≥ 21) — brak zależności i bundlera
├── manifest.json    # Konfiguracja PWA (tryb pełnoekranowy, ikony)
├── sw.js            # Service Worker (tryb offline i aktualizacje w tle)
├── icon-192.png     # Ikona aplikacji (192x192)
├── icon-512.png     # Ikona aplikacji (512x512)
├── README.md        # Dokumentacja projektu
└── AGENTS.md        # Zasady projektowe i techniczne dla pracy w tym repozytorium
```

## Testy

Wymagany Node.js ≥ 21 (bez instalowania pakietów):

```bash
npm test
```
