import {
  QUIT_INTRADAY_MAX_GAP_MIN,
  WITHDRAWAL_GUIDE_DAYS
} from './constants.js';
import {
  escapeHtml,
  isSameHabitDay,
  formatMMSS,
  formatDurationHuman,
  formatPLN,
  formatIntervalHuman,
  formatCigsCount,
  formatPolishCount,
  getHabitDayDate,
  getHabitDayKey,
  addHabitDays
} from './utils.js';
import { store, saveState, getAvgCostPerCig } from './state.js';
import {
  getTimedMeasurements,
  getRealAvgSmokeSeconds,
  getEffectiveAvgSmokeSeconds,
  sumEventsCost,
  getFilteredEvents,
  getRangeShortLabel,
  calcMedianIntervalMinutes,
  getObservationBaselineInfo,
  calcEffectiveWakingDaysInRange,
  getDailyTempoInfo,
  calcProgressSavings,
  getEffectiveCalcReduction,
  getQuittingDayNumber
} from './analytics.js';
import { showToast } from './ui-toast.js';

export function setLabTab(tab) {
  store.ui.labTab = tab === 'progress' ? 'progress' : 'habits';
  renderLab();
}

export function setLabRange(r) {
  const normalized = r === 'all' ? 'all' : Number(r);
  store.ui.labRange = normalized;
  document.querySelectorAll('.range-tabs .tab-btn').forEach(b => {
    b.classList.toggle('active', String(b.dataset.range) === String(normalized));
  });
  renderLab();
}

export function handleLabSectionToggle(secKey, isOpen) {
  if (isOpen) store.ui.labOpenSections.add(secKey);
  else store.ui.labOpenSections.delete(secKey);
}

// title i metaText to zwykły tekst — escapowany tutaj, w jednym miejscu (nazwy wyzwalaczy/zamienników mogą pochodzić z importu).
function renderLabDetails(secKey, title, metaText, bodyHtml) {
  const openAttr = store.ui.labOpenSections.has(secKey) ? ' open' : '';
  return `
    <details class="lab-details" data-lab-section="${escapeHtml(secKey)}"${openAttr}>
      <summary class="lab-details-summary">
        <div class="lab-details-copy">
          <div class="lab-details-title">${escapeHtml(title)}</div>
          <div class="lab-details-meta">${escapeHtml(metaText)}</div>
        </div>
        <span class="disclosure-badge" aria-hidden="true">
          <span class="disclosure-closed-lbl">Pokaż</span>
          <span class="disclosure-open-lbl">Ukryj</span>
          <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>
        </span>
      </summary>
      <div class="lab-details-body">
        ${bodyHtml}
      </div>
    </details>
  `;
}

export function adjustCalcReduction(delta) {
  const { tempoPerDay } = getDailyTempoInfo();
  if (tempoPerDay <= 0) return;
  const current = getEffectiveCalcReduction(tempoPerDay, store.ui.calcReduceBy);
  let next;
  if (delta > 0) {
    const stepped = Math.floor(current) + delta;
    next = stepped >= tempoPerDay ? tempoPerDay : stepped;
  } else {
    const stepped = Math.ceil(current) + delta;
    next = Math.max(0, stepped);
  }
  store.ui.calcReduceBy = next >= tempoPerDay ? 'all' : next;
  store.ui.labOpenSections.add('calc');
  renderLab();
}

export function setCalcReduction(val) {
  const { tempoPerDay } = getDailyTempoInfo();
  if (val === 'all') {
    store.ui.calcReduceBy = 'all';
  } else {
    store.ui.calcReduceBy = Math.max(0, Math.min(tempoPerDay, Number(val) || 0));
  }
  store.ui.labOpenSections.add('calc');
  renderLab();
}

export function stepWithdrawalGuideDay(delta) {
  const quitDay = getQuittingDayNumber();
  const defaultDay = quitDay ? Math.min(14, Math.max(1, quitDay)) : 1;
  const cur = store.ui.guideSelectedDay !== null ? store.ui.guideSelectedDay : defaultDay;
  store.ui.guideSelectedDay = Math.min(14, Math.max(1, cur + delta));
  store.ui.labOpenSections.add('guide14');
  renderLab();
}

export function resetWithdrawalGuideDay() {
  store.ui.guideSelectedDay = null;
  store.ui.labOpenSections.add('guide14');
  renderLab();
}

export function fillPiggyPreset(name, amount) {
  const nameInput = document.getElementById('piggy-goal-name');
  const amountInput = document.getElementById('piggy-goal-amount');
  if (nameInput) nameInput.value = name;
  if (amountInput) amountInput.value = Number(amount).toFixed(2);
}

export function saveSavingsGoal() {
  const nameInput = document.getElementById('piggy-goal-name');
  const amountInput = document.getElementById('piggy-goal-amount');
  if (!nameInput || !amountInput) return;
  const rawName = nameInput.value.trim() || 'Mój cel';
  const rawAmount = parseFloat(String(amountInput.value).replace(',', '.'));
  if (!(rawAmount > 0)) {
    showToast('Podaj kwotę celu większą od 0,00 zł');
    amountInput.focus();
    return;
  }
  store.state.settings.savingsGoalName = rawName;
  store.state.settings.savingsGoalAmount = Math.round(rawAmount * 100) / 100;
  saveState();
  renderLab();
  showToast(`Zapisano cel Skarbonki: ${formatPLN(store.state.settings.savingsGoalAmount)}`);
}

export function clearSavingsGoal() {
  if (!confirm('Usunąć bieżący cel ze Skarbonki? Zaoszczędzone pieniądze pozostaną w statystykach.')) return;
  store.state.settings.savingsGoalName = '';
  store.state.settings.savingsGoalAmount = 0;
  store.ui.labOpenSections.delete('piggybank');
  saveState();
  renderLab();
  showToast('Usunięto cel Skarbonki');
}

function renderSmokedCostOverviewCard(pricePerCig, nowMs) {
  const cutoff7 = nowMs - 7 * 24 * 3600 * 1000;
  const cutoff30 = nowMs - 30 * 24 * 3600 * 1000;
  const nowDate = new Date(nowMs);

  const allSmoked = store.state.events.filter(e => e.type === 'smoked');
  const todayList = allSmoked.filter(e => isSameHabitDay(e.timestamp, nowDate));
  const d7List = allSmoked.filter(e => new Date(e.timestamp).getTime() >= cutoff7);
  const d30List = allSmoked.filter(e => new Date(e.timestamp).getTime() >= cutoff30);

  const cToday = sumEventsCost(todayList, pricePerCig);
  const c7 = sumEventsCost(d7List, pricePerCig);
  const c30 = sumEventsCost(d30List, pricePerCig);
  const cAll = sumEventsCost(allSmoked, pricePerCig);

  return `
    <div class="card">
      <div class="row" style="margin-bottom:10px; flex-wrap:wrap;">
        <span style="font-weight:600; font-size:0.96rem;">Koszt wypalonych papierosów</span>
        <span class="muted mono" style="font-size:0.82rem;">1 szt. = ${formatPLN(pricePerCig)}</span>
      </div>
      <div class="stats-grid-2" style="margin-bottom:0;">
        <div class="stat-card" style="background:var(--bg);">
          <div class="label">Dziś</div>
          <div class="val" style="color:var(--amber);">${formatPLN(cToday)}</div>
          <div class="sub">${todayList.length} szt. dzisiaj</div>
        </div>
        <div class="stat-card" style="background:var(--bg);">
          <div class="label">Ostatnie 7 dni</div>
          <div class="val">${formatPLN(c7)}</div>
          <div class="sub">${d7List.length} szt. w 7 dni</div>
        </div>
        <div class="stat-card" style="background:var(--bg);">
          <div class="label">Ostatnie 30 dni</div>
          <div class="val">${formatPLN(c30)}</div>
          <div class="sub">${d30List.length} szt. w 30 dni</div>
        </div>
        <div class="stat-card" style="background:var(--bg);">
          <div class="label">Od początku</div>
          <div class="val">${formatPLN(cAll)}</div>
          <div class="sub">${allSmoked.length} szt. łącznie</div>
        </div>
      </div>
    </div>
  `;
}

function renderExpenseCalculatorSection(pricePerCig, now, baseline) {
  const { tempoPerDay, windowDays } = getDailyTempoInfo(now, store.state, baseline);
  const tempoStr = tempoPerDay.toFixed(1).replace('.', ',');
  const weekCost = tempoPerDay * 7 * pricePerCig;
  const monthCost = tempoPerDay * 30 * pricePerCig;
  const yearCost = tempoPerDay * 365 * pricePerCig;

  const metaText = tempoPerDay > 0
    ? `Obecne tempo: ~${formatPLN(monthCost)} / mies.`
    : 'Brak wypalonych w ostatnich dniach (0,00 zł)';

  const effReduce = getEffectiveCalcReduction(tempoPerDay, store.ui.calcReduceBy);
  const remainingPerDay = Math.max(0, tempoPerDay - effReduce);
  const savedMonth = effReduce * 30 * pricePerCig;
  const savedYear = effReduce * 365 * pricePerCig;
  const newMonthCost = remainingPerDay * 30 * pricePerCig;

  const reduceStr = Number.isInteger(effReduce)
    ? String(effReduce)
    : effReduce.toFixed(1).replace('.', ',');
  const remStr = remainingPerDay.toFixed(1).replace('.', ',');
  const daysWord = windowDays === 1 ? '1 dnia' : `${windowDays} dni`;

  const simHtml = tempoPerDay > 0 ? `
    <div style="border-top:1px solid var(--border); padding-top:12px; margin-top:4px;">
      <div style="font-weight:600; font-size:0.92rem; margin-bottom:4px;">Symulator: ile zostanie w kieszeni, gdy ograniczysz?</div>
      <div class="calc-stepper">
        <button type="button" class="calc-step-btn" data-action="adjust-calc-reduction" data-delta="-1" aria-label="Zmniejsz redukcję dzienną">−</button>
        <div style="text-align:center;">
          <div style="font-weight:600; font-size:0.98rem;">Mniej o <span class="mono">${reduceStr}</span> szt. / dzień</div>
          <div class="muted" style="font-size:0.8rem; margin-top:2px;">Zostaje ok. ${remStr} szt. / dzień</div>
        </div>
        <button type="button" class="calc-step-btn" data-action="adjust-calc-reduction" data-delta="1" aria-label="Zwiększ redukcję dzienną">+</button>
      </div>
      <div class="calc-quick-row">
        <button type="button" class="btn btn-sm" data-action="set-calc-reduction" data-val="2">−2 szt.</button>
        <button type="button" class="btn btn-sm" data-action="set-calc-reduction" data-val="5">−5 szt.</button>
        <button type="button" class="btn btn-sm btn-sage" data-action="set-calc-reduction" data-val="all">Do zera</button>
      </div>
      <div class="calc-result-box">
        <div class="row" style="margin-bottom:6px; flex-wrap:wrap;">
          <span style="font-size:0.88rem;">Oszczędność w miesiąc (30 dni):</span>
          <strong class="mono" style="color:var(--sage); font-size:1.05rem;">${formatPLN(savedMonth)}</strong>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          <span style="font-size:0.88rem;">Oszczędność w rok (365 dni):</span>
          <strong class="mono" style="color:var(--sage); font-size:1.05rem;">${formatPLN(savedYear)}</strong>
        </div>
        <div class="muted" style="font-size:0.8rem; margin-top:6px;">
          Nowy wydatek miesięczny po redukcji: <strong class="mono" style="color:var(--text);">${formatPLN(newMonthCost)}</strong>
        </div>
      </div>
    </div>
  ` : `
    <div class="muted" style="font-size:0.86rem;">Gdy pojawią się zapisane papierosy, kalkulator policzy symulację oszczędności przy ograniczaniu.</div>
  `;

  const bodyHtml = `
    <div class="muted" style="font-size:0.85rem; margin-bottom:10px;">
      Wyliczono z Twoich danych z telefonu (średnio <strong class="mono" style="color:var(--text);">${tempoStr} szt./dzień</strong> z ost. ${daysWord}, po ${formatPLN(pricePerCig)}/szt.):
    </div>
    <div class="stats-grid-3">
      <div class="stat-card" style="background:var(--bg);">
        <div class="label">Tydzień</div>
        <div class="val">${formatPLN(weekCost)}</div>
        <div class="sub">7 dni</div>
      </div>
      <div class="stat-card" style="background:var(--bg);">
        <div class="label">Miesiąc</div>
        <div class="val" style="color:var(--amber);">${formatPLN(monthCost)}</div>
        <div class="sub">30 dni</div>
      </div>
      <div class="stat-card" style="background:var(--bg);">
        <div class="label">Rok</div>
        <div class="val">${formatPLN(yearCost)}</div>
        <div class="sub">365 dni</div>
      </div>
    </div>
    ${simHtml}
  `;

  return renderLabDetails('calc', 'Prognoza wydatków (kalkulator)', metaText, bodyHtml);
}

function renderWithdrawalGuideSection(now) {
  const quitDay = getQuittingDayNumber(now);
  const todayClamped = quitDay ? Math.min(14, Math.max(1, quitDay)) : 1;
  const activeDay = store.ui.guideSelectedDay !== null ? store.ui.guideSelectedDay : todayClamped;
  const entry = WITHDRAWAL_GUIDE_DAYS[activeDay - 1] || WITHDRAWAL_GUIDE_DAYS[0];

  let metaText;
  if (quitDay === null) {
    metaText = `Podgląd (Dzień ${activeDay} z 14) · włączy odliczanie w trybie Rzucanie`;
  } else if (quitDay <= 14) {
    metaText = `Twój dzień trybu Rzucanie: ${quitDay} z 14 · ${entry.title}`;
  } else {
    metaText = `Dzień ${quitDay} trybu Rzucanie · fizyczny szczyt odstawienia za Tobą`;
  }

  const badgeClass = entry.peak ? 'peak' : 'habit';
  const badgeLabel = entry.peak
    ? 'Dni 1–5 · Szczyt fizycznego odstawienia'
    : 'Dni 6–14 · Wygaszanie nawyku i regeneracja';

  const showBackToToday = quitDay !== null && quitDay <= 14 && activeDay !== quitDay;

  const bodyHtml = `
    <div class="muted" style="font-size:0.86rem; margin-bottom:8px;">
      Objawy odstawienia nikotyny (rozkojarzenie, drażliwość, mgła w głowie) często udają przemęczenie lub nasilenie ADHD. Sprawdź, czego możesz się spodziewać dzień po dniu:
    </div>
    <div class="calc-stepper">
      <button type="button" class="calc-step-btn" data-action="step-guide-day" data-delta="-1" aria-label="Poprzedni dzień przewodnika" ${activeDay <= 1 ? 'disabled style="opacity:0.4; cursor:default;"' : ''}>←</button>
      <div style="text-align:center;">
        <div style="font-weight:600; font-size:1rem;">Dzień <span class="mono">${entry.day}</span> z 14</div>
        <div class="muted" style="font-size:0.8rem; margin-top:2px;">${quitDay === entry.day ? 'Dzisiejszy etap' : 'Przegląd etapów'}</div>
      </div>
      <button type="button" class="calc-step-btn" data-action="step-guide-day" data-delta="1" aria-label="Następny dzień przewodnika" ${activeDay >= 14 ? 'disabled style="opacity:0.4; cursor:default;"' : ''}>→</button>
    </div>
    ${showBackToToday ? `<button type="button" class="btn btn-sm btn-full" style="margin-bottom:8px;" data-action="reset-guide-day">Wróć do dzisiejszego dnia (Dzień ${quitDay})</button>` : ''}
    <div class="guide-card-box">
      <span class="guide-badge ${badgeClass}">${badgeLabel}</span>
      <div style="font-weight:600; font-size:1rem; margin-bottom:6px;">Dzień ${entry.day}: ${escapeHtml(entry.title)}</div>
      <div style="font-size:0.92rem; line-height:1.55;">${escapeHtml(entry.body)}</div>
      <div class="guide-tip-box">
        <strong style="color:var(--sage);">Podpowiedź na dziś:</strong> ${escapeHtml(entry.tip)}
      </div>
    </div>
  `;

  return renderLabDetails('guide14', 'Przewodnik dni 1–14: „To nikotyna, nie Ty”', metaText, bodyHtml);
}

function renderPiggyBankFormHtml(goalName, goalAmount, hasGoal) {
  const valStr = goalAmount > 0 ? Number(goalAmount).toFixed(2) : '';
  return `
    <div class="muted" style="font-size:0.86rem; margin-bottom:10px;">
      Wybierz szybką propozycję lub wpisz własną nagrodę, na którą odkładasz z niewypalonych papierosów:
    </div>
    <div class="piggy-presets">
      <button type="button" class="btn btn-sm" data-action="fill-piggy-preset" data-name="Książka lub drobiazg" data-amount="60">Książka · 60,00 zł</button>
      <button type="button" class="btn btn-sm" data-action="fill-piggy-preset" data-name="Dobra kolacja" data-amount="150">Kolacja · 150,00 zł</button>
      <button type="button" class="btn btn-sm" data-action="fill-piggy-preset" data-name="Wyjazd lub sprzęt" data-amount="300">Wyjazd · 300,00 zł</button>
    </div>
    <div class="field">
      <label for="piggy-goal-name">Na co odkładasz?</label>
      <input id="piggy-goal-name" type="text" class="input" maxlength="60" value="${escapeHtml(goalName)}" placeholder="np. Nowe słuchawki, prezent, wyjście" />
    </div>
    <div class="field">
      <label for="piggy-goal-amount">Kwota celu (zł)</label>
      <input id="piggy-goal-amount" type="number" inputmode="decimal" min="1" step="0.01" class="input mono" value="${valStr}" placeholder="np. 150.00" />
    </div>
    <div style="display:flex; flex-direction:column; gap:8px; margin-top:12px;">
      <button type="button" class="btn btn-sage btn-full" data-action="save-savings-goal">Zapisz cel w Skarbonce</button>
      ${hasGoal ? `<button type="button" class="btn btn-full" style="color:var(--amber); border-color:var(--amber-border);" data-action="clear-savings-goal">Usuń cel Skarbonki</button>` : ''}
    </div>
  `;
}

function renderPiggyBankSection(savedAllCost, pricePerCig) {
  const goalAmount = Number(store.state.settings.savingsGoalAmount) || 0;
  const goalName = (store.state.settings.savingsGoalName || '').trim() || 'Mój cel';

  if (!(goalAmount > 0)) {
    return renderLabDetails(
      'piggybank',
      'Skarbonka (opcjonalny cel oszczędnościowy)',
      `Brak ustawionego celu · zebrano dotąd ${formatPLN(savedAllCost)}`,
      renderPiggyBankFormHtml('', 0, false)
    );
  }

  const rawPct = (savedAllCost / goalAmount) * 100;
  const clampedPct = Math.min(100, Math.max(0, rawPct));
  const pctDisplay = Math.min(999, Math.floor(rawPct));
  const remaining = Math.max(0, Math.round((goalAmount - savedAllCost) * 100) / 100);
  const cigsLeft = pricePerCig > 0 ? Math.ceil(remaining / pricePerCig) : 0;

  const statusLine = remaining > 0
    ? `Brakuje jeszcze <strong class="mono">${formatPLN(remaining)}</strong> (ok. <strong>${cigsLeft}</strong> niewypalonych szt.)`
    : `<strong style="color:var(--sage);">✓ Cel osiągnięty!</strong> Nadwyżka ponad cel: <strong class="mono">${formatPLN(savedAllCost - goalAmount)}</strong>`;

  return `
    <div class="card">
      <div class="row" style="margin-bottom:4px; flex-wrap:wrap;">
        <div>
          <div class="muted" style="font-size:0.78rem; text-transform:uppercase; letter-spacing:0.05em; font-weight:600;">Skarbonka · Twój cel</div>
          <div style="font-weight:600; font-size:1.02rem; margin-top:2px;">${escapeHtml(goalName)}</div>
        </div>
        <span class="mono" style="font-size:1.15rem; font-weight:600; color:var(--sage);">${pctDisplay}%</span>
      </div>
      <progress class="piggy-progress" max="100" value="${clampedPct.toFixed(1)}" aria-label="Postęp celu w Skarbonce: ${pctDisplay}%"></progress>
      <div class="row" style="font-size:0.88rem; flex-wrap:wrap; margin-bottom:4px;">
        <span>Zebrano: <strong class="mono" style="color:var(--sage);">${formatPLN(savedAllCost)}</strong></span>
        <span class="muted">Cel: <strong class="mono" style="color:var(--text);">${formatPLN(goalAmount)}</strong></span>
      </div>
      <div class="muted" style="font-size:0.85rem;">${statusLine}</div>

      <details class="samples-details">
        <summary>
          <span>Zmień lub usuń cel Skarbonki</span>
          <span class="disclosure-badge" aria-hidden="true">
            <span class="disclosure-closed-lbl">Pokaż</span>
            <span class="disclosure-open-lbl">Ukryj</span>
            <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>
          </span>
        </summary>
        <div>
          ${renderPiggyBankFormHtml(goalName, goalAmount, true)}
        </div>
      </details>
    </div>
  `;
}

function renderBaselineMethodologySection(baseline, allSavings) {
  let sourceLabel;
  if (baseline.source === 'manual') {
    sourceLabel = `${formatCigsCount(baseline.cigsPerDay)} szt./dzień (ustawiona ręcznie)`;
  } else if (baseline.source === 'full') {
    const dTxt = formatPolishCount(baseline.fullDaysCount, 'pełnego dnia', 'pełnych dni', 'pełnych dni');
    sourceLabel = `${formatCigsCount(baseline.cigsPerDay)} szt./dzień (mediana z ${dTxt} Obserwacji)`;
  } else if (baseline.source === 'provisional') {
    sourceLabel = `~${formatCigsCount(baseline.cigsPerDay)} szt./dzień (szacunek wstępny)`;
  } else {
    sourceLabel = 'Brak ustalonej bazy — kliknij, aby ustawić';
  }

  const gapTxt = baseline.baselineGapMin ? formatIntervalHuman(baseline.baselineGapMin) : 'brak (potrzeba min. 2 szt. w dzień)';
  const sleepTxt = formatDurationHuman(baseline.sleepHoursPerDay * 3600);
  const winOrigin = baseline.windowDetected ? 'wykryte automatycznie z Twoich wpisów' : 'domyślne (do czasu zebrania pełnego dnia)';
  const activeModeInfo = allSavings.mode === 'baseline'
    ? `W trybie <strong>Rzucanie</strong> oszczędności naliczają się z różnicy między Twoją bazą dzienną a faktycznie wypalonymi papierosami — wyłącznie w godzinach aktywności (<span class="mono">${baseline.wakeStartLabel}–${baseline.wakeEndLabel}</span>). Przez noc licznik stoi w miejscu, a gorszy dzień nigdy nie cofa już zebranych oszczędności.`
    : (store.state.settings.phase === 'observation'
      ? `Jesteś obecnie w trybie <strong>Obserwacja</strong>. Zbierasz prawdziwy obraz swoich nawyków — po przełączeniu na <strong>Rzucanie</strong> wyznaczona baza posłuży do automatycznego liczenia zaoszczędzonych pieniędzy i czasu podczas niepalenia.`
      : `Aby oszczędności podczas niepalenia w trybie <strong>Rzucanie</strong> liczyły się automatycznie (nawet bez klikania „Ominąłem”), zbierz 1–3 dni w trybie Obserwacja lub wpisz swoją dzienną liczbę papierosów w Ustawieniach.`);

  const bodyHtml = `
    <div class="stats-grid-2" style="margin-bottom:10px;">
      <div class="stat-card" style="background:var(--bg);">
        <div class="label">Bazowa liczba dziennie</div>
        <div class="val">${baseline.cigsPerDay ? `${formatCigsCount(baseline.cigsPerDay)} szt.` : '—'}</div>
        <div class="sub">${baseline.source === 'manual' ? 'wpisana ręcznie' : (baseline.source === 'full' ? 'mediana pełnych dni' : (baseline.source === 'provisional' ? 'szacunek wstępny' : 'brak danych'))}</div>
      </div>
      <div class="stat-card" style="background:var(--bg);">
        <div class="label">Bazowy odstęp w dzień</div>
        <div class="val">${gapTxt}</div>
        <div class="sub">mediana (bez przerwy na sen)</div>
      </div>
    </div>
    <div class="calc-hint" style="margin-top:0; margin-bottom:12px;">
      <div>Okno aktywnego dnia: <strong class="mono" style="color:var(--text);">${baseline.wakeStartLabel}–${baseline.wakeEndLabel}</strong> (${winOrigin})</div>
      <div style="margin-top:4px;">Pominięty czas snu: <strong class="mono" style="color:var(--text);">~${sleepTxt}</strong> na dobę</div>
    </div>
    <div class="muted" style="font-size:0.86rem; line-height:1.5; margin-bottom:12px;">
      ${activeModeInfo}
    </div>
    <button type="button" class="btn btn-slate btn-full" data-action="open-baseline-settings">
      Zmień tryb lub skoryguj bazę w Ustawieniach
    </button>
  `;

  return renderLabDetails('baseline_info', 'Twoja baza z Obserwacji i czas snu', sourceLabel, bodyHtml);
}

function renderTodayHistorySection(now) {
  const todayEvts = store.state.events
    .filter(e => isSameHabitDay(e.timestamp, now))
    .slice()
    .reverse();

  const metaText = formatPolishCount(todayEvts.length, 'zapisany wpis dzisiaj', 'zapisane wpisy dzisiaj', 'zapisanych wpisów dzisiaj');

  if (todayEvts.length === 0) {
    return renderLabDetails(
      'today',
      'Dzisiejsze wpisy (edycja)',
      metaText,
      `<div class="muted" style="font-size:0.88rem;">Brak dzisiejszych wpisów do edycji.</div>`
    );
  }

  const rows = todayEvts.map(e => {
    const t = new Date(e.timestamp);
    const hm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
    const trig = store.state.settings.triggers.find(x => x.id === e.triggerId);
    const isSmoked = e.type === 'smoked';
    const typeText = isSmoked ? 'Zapaliłem' : 'Ominąłem';
    const typeColor = isSmoked ? 'var(--amber)' : 'var(--sage)';
    const durPart = e.durationSeconds ? ` · ${formatMMSS(e.durationSeconds)}` : '';
    const trigPart = trig ? escapeHtml(trig.label) : 'Bez powodu';

    return `
      <div class="history-item">
        <div>
          <div><span class="mono" style="font-weight:600;">${hm}</span> · <span style="color:${typeColor}; font-weight:600;">${typeText}</span><span class="mono muted">${durPart}</span></div>
          <div class="muted" style="font-size:0.84rem; margin-top:2px;">${trigPart}</div>
        </div>
        <div class="history-actions">
          <button type="button" class="btn btn-sm" data-action="edit-event" data-id="${escapeHtml(e.id)}">Edytuj</button>
          <button type="button" class="del-btn" aria-label="Usuń wpis z ${hm}" data-action="delete-event" data-id="${escapeHtml(e.id)}">✕</button>
        </div>
      </div>
    `;
  }).join('');

  return renderLabDetails('today', 'Dzisiejsze wpisy (edycja)', metaText, rows);
}

function renderDailyAgencySection(events, now) {
  const { labRange } = store.ui;
  const daysCount = labRange === 'all' ? 14 : Math.min(Number(labRange), 14);
  const days = [];
  const todayHd = getHabitDayDate(now);
  for (let i = daysCount - 1; i >= 0; i--) {
    const hd = addHabitDays(todayHd, -i);
    const hdKey = getHabitDayKey(new Date(hd.getFullYear(), hd.getMonth(), hd.getDate(), 12, 0, 0));
    const dayEvts = events.filter(e => getHabitDayKey(e.timestamp) === hdKey);
    days.push({
      label: `${hd.getDate()}.${hd.getMonth() + 1}`,
      smoked: dayEvts.filter(e => e.type === 'smoked').length,
      skipped: dayEvts.filter(e => e.type === 'skipped').length
    });
  }
  const maxVal = Math.max(1, ...days.map(d => d.smoked + d.skipped));
  const w = 320, h = 132, padB = 26, barAreaH = h - padB - 10;
  const step = w / days.length;
  const barW = Math.max(6, step * 0.55);

  const barsSvg = days.map((d, idx) => {
    const x = idx * step + (step - barW) / 2;
    const smokedH = (d.smoked / maxVal) * barAreaH;
    const skippedH = (d.skipped / maxVal) * barAreaH;
    const ySmoked = h - padB - smokedH;
    const ySkipped = ySmoked - skippedH;
    const showLabel = days.length <= 7 || idx % 2 === 0 || idx === days.length - 1;
    return `
      <rect x="${x}" y="${ySmoked}" width="${barW}" height="${smokedH}" rx="2" fill="var(--amber)" />
      <rect x="${x}" y="${ySkipped}" width="${barW}" height="${skippedH}" rx="2" fill="var(--sage)" />
      ${showLabel ? `<text x="${x + barW / 2}" y="${h - 6}" text-anchor="middle" fill="var(--text-muted)" font-size="11" font-family="Azeret Mono, monospace">${d.label}</text>` : ''}
    `;
  }).join('');

  const bodyHtml = `
    <div style="font-size:0.84rem; margin-bottom:10px;" class="muted">
      Legenda: <span style="color:var(--sage); font-weight:600;">■ Ominięte</span> · <span style="color:var(--amber); font-weight:600;">■ Zapalone</span>
    </div>
    <svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Wykres ominiętych i zapalonych dzień po dniu">${barsSvg}</svg>
  `;

  return renderLabDetails(
    'agency',
    'Ominięte vs. Zapalone dzień po dniu',
    `Porównanie z ostatnich ${daysCount} dni`,
    bodyHtml
  );
}

function renderIntervalTrendSection(events, currentGap, baselineGap, now) {
  const { labRange } = store.ui;
  const daysCount = labRange === 'all' ? 14 : Math.min(Number(labRange), 14);
  const pts = [];
  const todayHd = getHabitDayDate(now);
  for (let i = daysCount - 1; i >= 0; i--) {
    const hd = addHabitDays(todayHd, -i);
    const hdKey = getHabitDayKey(new Date(hd.getFullYear(), hd.getMonth(), hd.getDate(), 12, 0, 0));
    const daySmoked = events.filter(e => e.type === 'smoked' && getHabitDayKey(e.timestamp) === hdKey);
    pts.push({ label: `${hd.getDate()}.${hd.getMonth() + 1}`, val: calcMedianIntervalMinutes(daySmoked) });
  }

  const metaParts = [];
  metaParts.push(currentGap ? `Mediana ${formatIntervalHuman(currentGap)}` : 'Potrzeba min. 2 szt. w dzień');
  if (baselineGap) metaParts.push(`baza: ${formatIntervalHuman(baselineGap)}`);
  const metaText = metaParts.join(' · ');

  const validVals = pts.map(p => p.val).filter(v => v !== null);
  if (validVals.length === 0) {
    return renderLabDetails(
      'intervals',
      'Wydłużanie przerw między papierosami',
      metaText,
      `<div class="muted" style="font-size:0.88rem;">Gdy w ciągu jednego dnia (bez przerwy nocnej na sen) pojawią się co najmniej 2 zapalone papierosy, zobaczysz tutaj dzienną medianę odstępu w porównaniu z bazą z Obserwacji.</div>`
    );
  }

  const maxVal = Math.max(60, ...validVals, baselineGap || 0) * 1.15;
  const w = 320, h = 128, padB = 26, padL = 36, areaH = h - padB - 12;
  const stepX = (w - padL - 10) / Math.max(1, pts.length - 1);

  let pathD = '';
  let dotsSvg = '';
  pts.forEach((p, idx) => {
    if (p.val === null) return;
    const x = padL + idx * stepX;
    const y = h - padB - (p.val / maxVal) * areaH;
    pathD += (pathD === '' ? `M ${x} ${y}` : ` L ${x} ${y}`);
    dotsSvg += `<circle cx="${x}" cy="${y}" r="3.8" fill="var(--slate)" />`;
  });

  let baseSvg = '';
  if (baselineGap) {
    const by = h - padB - (baselineGap / maxVal) * areaH;
    baseSvg = `
      <line x1="${padL}" y1="${by}" x2="${w - 8}" y2="${by}" stroke="var(--amber)" stroke-dasharray="4 3" stroke-width="1.5" opacity="0.9"/>
      <text x="${w - 10}" y="${Math.max(14, by - 5)}" text-anchor="end" fill="var(--amber)" font-size="11" font-family="Azeret Mono, monospace">Baza ${Math.round(baselineGap)}m</text>
    `;
  }

  const bodyHtml = `
    <svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Wykres mediany odstępu między papierosami w ciągu dnia">
      <text x="2" y="16" fill="var(--text-muted)" font-size="11" font-family="Azeret Mono, monospace">${Math.round(maxVal)}m</text>
      <text x="2" y="${h - padB}" fill="var(--text-muted)" font-size="11" font-family="Azeret Mono, monospace">0m</text>
      ${baseSvg}
      <path d="${pathD}" fill="none" stroke="var(--slate)" stroke-width="2.2" />
      ${dotsSvg}
    </svg>
  `;

  return renderLabDetails('intervals', 'Wydłużanie przerw między papierosami', metaText, bodyHtml);
}

function renderSubstitutesTableSection(events) {
  const sosEvents = events.filter(e => e.sosUsed && e.substituteId);
  if (sosEvents.length === 0) {
    return renderLabDetails(
      'sos_subs',
      'Skuteczność zamienników SOS',
      'Brak użyć modułu SOS w wybranym okresie',
      `<div class="muted" style="font-size:0.88rem;">Gdy skorzystasz z przycisku „Mam głód / SOS” na ekranie Start, tutaj zobaczysz, które zamienniki najskuteczniej pomagają Ci ominąć papierosa.</div>`
    );
  }

  const map = {};
  sosEvents.forEach(e => {
    if (!map[e.substituteId]) map[e.substituteId] = { total: 0, skipped: 0 };
    map[e.substituteId].total++;
    if (e.type === 'skipped') map[e.substituteId].skipped++;
  });

  const sorted = Object.entries(map)
    .sort((a, b) => (b[1].skipped / b[1].total) - (a[1].skipped / a[1].total));

  const bestSub = store.state.settings.substitutes.find(s => s.id === sorted[0][0]);
  const bestPct = Math.round((sorted[0][1].skipped / sorted[0][1].total) * 100);
  const metaText = `Najlepszy: ${bestSub ? bestSub.label : 'Zamiennik'} (${bestPct}% skuteczności)`;

  const rows = sorted.map(([id, stats]) => {
    const sub = store.state.settings.substitutes.find(s => s.id === id);
    const pct = Math.round((stats.skipped / stats.total) * 100);
    return `
      <tr>
        <td>${escapeHtml(sub ? sub.label : 'Usunięty zamiennik')}</td>
        <td class="mono">${stats.total}</td>
        <td class="mono" style="color:var(--sage)">${pct}%</td>
      </tr>
    `;
  }).join('');

  const bodyHtml = `
    <table class="simple-table">
      <thead><tr><th>Zamiennik</th><th>Użycia</th><th>Ominięte</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;

  return renderLabDetails('sos_subs', 'Skuteczność zamienników SOS', metaText, bodyHtml);
}

function renderHourlyChartSection(smoked, peakHour, hours) {
  const metaText = peakHour !== null ? `Szczyt palenia: ok. ${peakHour}:00` : 'Brak zapalonych w tym okresie';
  if (smoked.length === 0) {
    return renderLabDetails(
      'hourly',
      'Pory palenia (godziny 00–23)',
      metaText,
      `<div class="muted" style="font-size:0.88rem;">Brak zapalonych papierosów w wybranym okresie.</div>`
    );
  }

  const maxH = Math.max(1, ...hours);
  const w = 320, h = 118, padB = 24, areaH = h - padB - 8;
  const step = w / 24;
  const barW = step * 0.68;

  const bars = hours.map((cnt, hr) => {
    const bh = (cnt / maxH) * areaH;
    const x = hr * step + (step - barW) / 2;
    const y = h - padB - bh;
    const showLbl = hr % 4 === 0;
    return `
      <rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="1.5" fill="${cnt === maxH && cnt > 0 ? 'var(--amber)' : 'var(--chart-bar-muted)'}" />
      ${showLbl ? `<text x="${x + barW / 2}" y="${h - 5}" text-anchor="middle" fill="var(--text-muted)" font-size="11" font-family="Azeret Mono, monospace">${hr}h</text>` : ''}
    `;
  }).join('');

  const bodyHtml = `
    <svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Wykres rozkładu godzinowego palenia">${bars}</svg>
  `;

  return renderLabDetails('hourly', 'Pory palenia (godziny 00–23)', metaText, bodyHtml);
}

function renderTriggerMapSection(smoked, topTrigLabel, topTrigPct, sortedTrigs) {
  const metaText = smoked.length > 0
    ? `Najczęstszy: ${topTrigLabel} (${topTrigPct}%)`
    : 'Brak zapalonych w tym okresie';

  if (smoked.length === 0) {
    return renderLabDetails(
      'triggers',
      'Główne powody (wyzwalacze)',
      metaText,
      `<div class="muted" style="font-size:0.88rem;">Brak zapalonych papierosów w wybranym okresie.</div>`
    );
  }

  const rows = sortedTrigs.map(([id, cnt]) => {
    const pct = Math.round((cnt / smoked.length) * 100);
    const trig = store.state.settings.triggers.find(t => t.id === id);
    const label = id === '_none' ? 'Bez powodu' : (trig ? trig.label : id);
    return `
      <div class="hbar-row">
        <div class="hbar-head">
          <span>${escapeHtml(label)}</span>
          <span class="mono muted">${pct}% (${cnt} szt.)</span>
        </div>
        <div class="hbar-track"><div class="hbar-fill" style="width:${pct}%"></div></div>
      </div>
    `;
  }).join('');

  return renderLabDetails('triggers', 'Główne powody (wyzwalacze)', metaText, rows);
}

function renderDurationAndTimerSection(smoked, realAvgSec, effAvgSec, timedCount) {
  const metaText = realAvgSec
    ? `Realna średnia: ${formatMMSS(realAvgSec)} (${timedCount} pom.)`
    : `Czas domyślny: ${formatMMSS(effAvgSec)} (brak pomiarów)`;

  const timed = smoked.filter(e => e.durationSource === 'timer' && e.durationSeconds > 0);
  let byTrigHtml = '';
  if (timed.length > 0) {
    const grouped = {};
    timed.forEach(e => {
      const key = e.triggerId || '_none';
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(e.durationSeconds);
    });

    const items = Object.entries(grouped).map(([id, arr]) => {
      const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
      const trig = store.state.settings.triggers.find(t => t.id === id);
      const label = id === '_none' ? 'Bez powodu' : (trig ? trig.label : id);
      return { label, avg, count: arr.length };
    }).sort((a, b) => b.avg - a.avg);

    const maxAvg = Math.max(1, ...items.map(i => i.avg));
    const rows = items.map(i => {
      const pct = Math.round((i.avg / maxAvg) * 100);
      return `
        <div class="hbar-row">
          <div class="hbar-head">
            <span>${escapeHtml(i.label)}</span>
            <span class="mono" style="color:var(--amber)">${formatMMSS(i.avg)} <span class="muted">(${i.count})</span></span>
          </div>
          <div class="hbar-track"><div class="hbar-fill amber" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join('');

    byTrigHtml = `
      <div style="border-top:1px solid var(--border); padding-top:12px; margin-top:12px;">
        <div style="font-weight:600; font-size:0.9rem; margin-bottom:10px;">Średni czas palenia wg powodu</div>
        ${rows}
      </div>
    `;
  }

  const bodyHtml = `
    <div class="muted" style="font-size:0.86rem; margin-bottom:10px;">
      Aktualnie używany czas 1 papierosa: <strong class="mono" style="color:var(--text);">${formatMMSS(effAvgSec)}</strong>
      (${realAvgSec ? `wyliczony z ${timedCount} pomiarów stopera` : 'ustawiony ręcznie — zmierz stoperem, aby urealnić'}).
    </div>
    <button type="button" class="btn btn-amber btn-full" data-action="open-measure-modal">
      Zmierz czas papierosa (stoper)
    </button>
    ${byTrigHtml}
  `;

  return renderLabDetails('duration', 'Czas palenia 1 sztuki i stoper', metaText, bodyHtml);
}

export function renderLab() {
  const { state, ui } = store;
  const isObs = state.settings.phase === 'observation';
  const pill = document.getElementById('lab-phase-pill');
  if (pill) {
    pill.textContent = isObs ? 'Tryb: Obserwacja' : 'Tryb: Rzucanie';
    pill.className = `pill ${isObs ? 'obs' : 'quit'}`;
  }

  const tabHabitsBtn = document.getElementById('lab-tab-habits');
  const tabProgBtn = document.getElementById('lab-tab-progress');
  if (tabHabitsBtn && tabProgBtn) {
    const isHabits = ui.labTab !== 'progress';
    tabHabitsBtn.classList.toggle('active', isHabits);
    tabHabitsBtn.setAttribute('aria-selected', isHabits ? 'true' : 'false');
    tabProgBtn.classList.toggle('active', !isHabits);
    tabProgBtn.setAttribute('aria-selected', !isHabits ? 'true' : 'false');
  }

  // Single analytics snapshot per render cycle
  const now = new Date();
  const nowMs = now.getTime();
  const rangeCutoffMs = ui.labRange === 'all' ? null : (nowMs - Number(ui.labRange) * 86400000);
  const events = getFilteredEvents(ui.labRange, nowMs, state);
  const smoked = events.filter(e => e.type === 'smoked');
  const skipped = events.filter(e => e.type === 'skipped');
  const container = document.getElementById('lab-content');

  const pricePerCig = getAvgCostPerCig(state);
  const baseline = getObservationBaselineInfo(now, state);
  const allSavings = calcProgressSavings(null, now, state, baseline);

  if (state.events.length === 0 && !(ui.labTab === 'progress' && allSavings.mode === 'baseline')) {
    if (ui.labTab === 'progress') {
      let emptyProgHtml = `
        <div class="card" style="text-align:center; padding:22px 16px;">
          <div style="font-weight:600; margin-bottom:6px;">Brak zapisanych zdarzeń</div>
          <div class="muted" style="font-size:0.9rem; margin-bottom:12px;">Statystyki wypełnią się po pierwszych wpisach na ekranie Start. Jeśli rzucasz palenie od razu bez okresu Obserwacji, ustaw swoją dzienną bazę w Ustawieniach — wtedy oszczędności podczas niepalenia będą liczyć się automatycznie.</div>
          <button type="button" class="btn btn-slate btn-full" data-action="open-baseline-settings">Ustaw dzienną bazę lub tryb pracy</button>
        </div>
      `;
      if (Number(state.settings.savingsGoalAmount) > 0) {
        emptyProgHtml += renderPiggyBankSection(0, pricePerCig);
      }
      emptyProgHtml += `<div class="section-title">Wsparcie i cele (dotknij, aby rozwinąć)</div>`;
      emptyProgHtml += renderBaselineMethodologySection(baseline, allSavings);
      emptyProgHtml += renderWithdrawalGuideSection(now);
      if (!(Number(state.settings.savingsGoalAmount) > 0)) {
        emptyProgHtml += renderPiggyBankSection(0, pricePerCig);
      }
      container.innerHTML = emptyProgHtml;
      return;
    }
    container.innerHTML = `
      <div class="card" style="text-align:center; padding:28px 16px;">
        <div style="font-weight:600; margin-bottom:6px;">Brak danych do analizy</div>
        <div class="muted" style="font-size:0.92rem;">Zarejestruj pierwsze zdarzenia na ekranie Start, aby zobaczyć koszty, typowy odstęp (bez snu), nawyki i wykresy.</div>
      </div>`;
    return;
  }

  const rangeShort = getRangeShortLabel(ui.labRange);
  const timedDurations = getTimedMeasurements(state);
  const timedCount = timedDurations.length;
  const realAvgSec = timedCount > 0
    ? timedDurations.reduce((acc, d) => acc + d, 0) / timedCount
    : getRealAvgSmokeSeconds(state);
  const effAvgSec = realAvgSec !== null ? realAvgSec : getEffectiveAvgSmokeSeconds(state);

  if (ui.labTab !== 'progress') {
    // ==================== KARTA 1: MOJE NAWYKI ====================
    const effDays = calcEffectiveWakingDaysInRange(ui.labRange, now, state, baseline);
    const avgPerDayStr = (smoked.length / effDays).toFixed(1).replace('.', ',');
    const medGap = calcMedianIntervalMinutes(smoked);
    const medGapStr = formatIntervalHuman(medGap);

    const hours = new Array(24).fill(0);
    const trigCounts = {};
    smoked.forEach(e => {
      hours[new Date(e.timestamp).getHours()]++;
      const k = e.triggerId || '_none';
      trigCounts[k] = (trigCounts[k] || 0) + 1;
    });
    const peakHour = smoked.length > 0 ? hours.indexOf(Math.max(...hours)) : null;
    const sortedTrigs = Object.entries(trigCounts).sort((a, b) => b[1] - a[1]);
    let topTrigLabel = 'brak danych';
    let topTrigPct = 0;
    if (sortedTrigs.length > 0 && smoked.length > 0) {
      const [topId, topCnt] = sortedTrigs[0];
      const trigObj = state.settings.triggers.find(t => t.id === topId);
      topTrigLabel = topId === '_none' ? 'Bez wybranego powodu' : (trigObj ? trigObj.label : topId);
      topTrigPct = Math.round((topCnt / smoked.length) * 100);
    }

    const todaySmokedList = state.events.filter(e => e.type === 'smoked' && isSameHabitDay(e.timestamp, now));
    const todaySmokedDur = todaySmokedList.reduce(
      (acc, e) => acc + (e.durationSource === 'none' ? 0 : (e.durationSeconds || effAvgSec)), 0
    );
    const rangeSmokedDur = smoked.reduce(
      (acc, e) => acc + (e.durationSource === 'none' ? 0 : (e.durationSeconds || effAvgSec)), 0
    );

    let html = `
      <div class="summary-card">
        <div style="font-size:0.78rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--slate); font-weight:600; margin-bottom:6px;">W skrócie · Moje nawyki (${rangeShort})</div>
        <ul class="summary-list">
          <li>Wypalone: <strong>${smoked.length} szt.</strong> (tempo dzienne: <strong>${avgPerDayStr} szt./dzień</strong>)</li>
          <li>Pora szczytu: <strong>${peakHour !== null ? `ok. ${peakHour}:00` : 'brak'}</strong> · Typowy odstęp (mediana): <strong>${medGapStr || 'brak'}</strong></li>
          <li>Główny powód: <strong>${escapeHtml(topTrigLabel)}</strong>${smoked.length > 0 ? ` (${topTrigPct}%)` : ''}</li>
        </ul>
      </div>
    `;

    html += renderSmokedCostOverviewCard(pricePerCig, nowMs);

    html += `
      <div class="section-title" style="margin-top:4px;">Rytm i czas palenia (${rangeShort})</div>
      <div class="stats-grid-2">
        <div class="stat-card">
          <div class="label">Wypalone (${rangeShort})</div>
          <div class="val" style="color:var(--amber);">${smoked.length} szt.</div>
          <div class="sub">śr. ${avgPerDayStr} szt. / dzień</div>
        </div>
        <div class="stat-card">
          <div class="label">Typowy odstęp (${rangeShort})</div>
          <div class="val">${medGapStr || '—'}</div>
          <div class="sub">mediana w dzień (bez ~${Math.round(baseline.sleepHoursPerDay)}h snu)</div>
        </div>
        <div class="stat-card">
          <div class="label">Czas na paleniu · dziś</div>
          <div class="val" style="color:var(--amber);">${formatDurationHuman(todaySmokedDur)}</div>
          <div class="sub">${todaySmokedList.length} szt. dzisiaj</div>
        </div>
        <div class="stat-card">
          <div class="label">Czas na paleniu (${rangeShort})</div>
          <div class="val">${formatDurationHuman(rangeSmokedDur)}</div>
          <div class="sub">1 szt. ≈ ${formatMMSS(effAvgSec)}</div>
        </div>
      </div>
    `;

    html += `<div class="section-title">Szczegóły i narzędzia (dotknij, aby rozwinąć)</div>`;
    html += renderBaselineMethodologySection(baseline, allSavings);
    html += renderExpenseCalculatorSection(pricePerCig, now, baseline);
    html += renderHourlyChartSection(smoked, peakHour, hours);
    html += renderTriggerMapSection(smoked, topTrigLabel, topTrigPct, sortedTrigs);
    html += renderDurationAndTimerSection(smoked, realAvgSec, effAvgSec, timedCount);
    html += renderTodayHistorySection(now);

    container.innerHTML = html;
  } else {
    // ==================== KARTA 2: MOJE POSTĘPY ====================
    const rangeSavings = ui.labRange === 'all' ? allSavings : calcProgressSavings(rangeCutoffMs, now, state, baseline);
    const allSkippedList = state.events.filter(e => e.type === 'skipped');
    const totalDecisions = smoked.length + skipped.length;
    const winRate = totalDecisions > 0 ? Math.round((skipped.length / totalDecisions) * 100) : 0;

    const savedRangeCost = rangeSavings.savedCost;
    const savedAllCost = allSavings.savedCost;
    const timeSavedRangeSec = rangeSavings.savedTimeSec;
    const timeSavedAllSec = allSavings.savedTimeSec;
    const avoidedRangeCigs = rangeSavings.avoidedCigs;
    const avoidedAllCigs = allSavings.avoidedCigs;

    const currentGap = calcMedianIntervalMinutes(smoked, QUIT_INTRADAY_MAX_GAP_MIN);
    const baselineGap = baseline.baselineGapMin;

    let firstSummaryLine;
    if (rangeSavings.mode === 'baseline') {
      firstSummaryLine = `Niewypalone: <strong>${avoidedRangeCigs} szt.</strong> względem bazy (<strong>${formatCigsCount(baseline.cigsPerDay)} szt./dzień</strong> w godz. ${baseline.wakeStartLabel}–${baseline.wakeEndLabel})`;
    } else if (baseline.cigsPerDay) {
      firstSummaryLine = `Odparte pokusy: <strong>${skipped.length} szt.</strong> (włącz tryb <strong>Rzucanie</strong>, aby liczyć oszczędności z bazy ${formatCigsCount(baseline.cigsPerDay)} szt./dzień)`;
    } else {
      firstSummaryLine = `Odparte pokusy: <strong>${skipped.length} szt.</strong> wobec <strong>${smoked.length} zapalonych</strong>`;
    }

    const currentGapText = currentGap
      ? formatIntervalHuman(currentGap)
      : (smoked.length === 0 && rangeSavings.mode === 'baseline' ? '0 zapalonych w tym okresie' : 'za mało danych');
    let gapSummaryLine = `Typowy odstęp w dzień (mediana): <strong>${currentGapText}</strong>`;
    if (baselineGap) {
      gapSummaryLine += ` (baza z Obserwacji: <strong>${formatIntervalHuman(baselineGap)}</strong>)`;
    }

    const avoidedCardLabel = allSavings.mode === 'baseline' ? `Niewypalone (${rangeShort})` : `Ominięte (${rangeShort})`;
    const cravingsSubText = totalDecisions > 0
      ? `skuteczność: ${winRate}% (${skipped.length} z ${totalDecisions})`
      : `od początku: ${allSkippedList.length} kliknięć „Ominąłem”`;

    let html = `
      <div class="summary-card">
        <div style="font-size:0.78rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--sage); font-weight:600; margin-bottom:6px;">W skrócie · Moje postępy (${rangeShort})</div>
        <ul class="summary-list">
          <li>${firstSummaryLine}</li>
          <li>Zaoszczędzone: <strong>${formatPLN(savedRangeCost)}</strong> (${rangeShort}) · <strong>${formatPLN(savedAllCost)}</strong> od początku</li>
          <li>${gapSummaryLine}</li>
        </ul>
      </div>

      <div class="section-title" style="margin-top:4px;">Bilans sprawczości (bez zerowania)</div>
      <div class="stats-grid-2">
        <div class="stat-card">
          <div class="label">${avoidedCardLabel}</div>
          <div class="val" style="color:var(--sage);">${avoidedRangeCigs} szt.</div>
          <div class="sub">od początku: ${avoidedAllCigs} szt.</div>
        </div>
        <div class="stat-card">
          <div class="label">Odparte głody (${rangeShort})</div>
          <div class="val" style="color:var(--sage);">${skipped.length}</div>
          <div class="sub">${cravingsSubText}</div>
        </div>
        <div class="stat-card">
          <div class="label">Zaoszczędzone (${rangeShort})</div>
          <div class="val">${formatPLN(savedRangeCost)}</div>
          <div class="sub">od początku: ${formatPLN(savedAllCost)}</div>
        </div>
        <div class="stat-card">
          <div class="label">Odzyskany czas (${rangeShort})</div>
          <div class="val">${formatDurationHuman(timeSavedRangeSec)}</div>
          <div class="sub">od początku: ${formatDurationHuman(timeSavedAllSec)}</div>
        </div>
      </div>
    `;

    const hasActivePiggy = Number(state.settings.savingsGoalAmount) > 0;
    if (hasActivePiggy) {
      html += renderPiggyBankSection(savedAllCost, pricePerCig);
    }

    html += `<div class="section-title">Przewodnik, cele i wykresy (dotknij, aby rozwinąć)</div>`;
    html += renderBaselineMethodologySection(baseline, allSavings);
    html += renderWithdrawalGuideSection(now);
    if (!hasActivePiggy) {
      html += renderPiggyBankSection(savedAllCost, pricePerCig);
    }
    html += renderDailyAgencySection(events, now);
    html += renderIntervalTrendSection(events, currentGap, baselineGap, now);
    html += renderSubstitutesTableSection(events);

    container.innerHTML = html;
  }
}
