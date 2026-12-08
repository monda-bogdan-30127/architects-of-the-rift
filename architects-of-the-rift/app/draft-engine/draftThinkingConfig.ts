// Constantele din DRAFT_THINKING.md, într-un singur loc. Valorile sunt de pornire:
// ordinea relativă contează mai mult decât numărul exact.

export const DRAFT_THINKING_CONFIG = {
  // §1 — champion mastery: nu draftăm ce nu știm juca
  mastery: {
    /** F: candidat exclus (`mastery-f`). */
    hardBlockRank: 0,
    /** D: penalizat și intră în shortlist doar dacă e primul. */
    softBlockRank: 1,
    dPenalty: 3,
    /** Sub atâția campioni pe rolul lui în pool, gate-ul nu se aplică (date incomplete). */
    thinPoolMinEntries: 3,
    /** B+: intră mereu în pool-ul de scorare la pick. */
    rosterPoolMinRank: 3,
    /** Un campion blocat la pick se poate muta doar pe un rol unde jucătorul are ≥ C. */
    lockedMoveMinRank: 2,
    /** Costul mutării unui campion blocat, în DFS-ul de roluri. */
    lockedMoveCost: 50,
    /** Ajustarea din `getRoleAssignmentScore` după gradul jucătorului de pe rol. */
    assignmentPenalty: { F: 200, D: 30 },
    /** §1.4 — pick propriu mutat de candidat pe un jucător cu D. */
    reassignDPenalty: 4,
    /** §1.4 — pick propriu mutat pe un grad mai mic cu ≥ 2 trepte: × trepte. */
    reassignDropPenalty: 0.8,
  },

  // §2 — duo-uri bot (FEEDBACK_FIXES §10: doar combo-urile tier 1–2, bonusuri după focusul pe bot)
  duo: {
    /**
     * Primul pick de bot, după focus: cel mai bun combo tier 1 / tier 2, alt combo valid,
     * ancoră orfană (penalizare, pozitivă aici).
     */
    focusBonus: {
      bot: { bestTier1: 3.5, bestTier2: 2.5, otherCombo: 1.0, orphan: 3.0 },
      neutral: { bestTier1: 2.5, bestTier2: 1.75, otherCombo: 0.75, orphan: 2.0 },
      elsewhere: { bestTier1: 0, bestTier2: 0, otherCombo: 0, orphan: 0.75 },
    },
    /** „Jucăm prin bot” / „prio pe alte linii”: diferența de scor (scala duo-ului) față de celelalte roluri. */
    focusMargin: 1.5,
    /** Ancoră orfană care e un carry self-sufficient: penalizarea e cel mult atât. */
    orphanSelfSufficientPenalty: 0.75,
    /** §2.3 — partener synergy ≥ 4 pentru o ancoră deja luată, fără partener mustWith. */
    fallbackPartnerBonus: 2.5,
    /** … plus atât pe fiecare treaptă de grad peste C (ordonați după grad). */
    fallbackGradeStep: 0.15,
    /** Scorul duo-ului: GRADE_RANK adc + support + meta mediu × metaWeight + mustWith. */
    metaWeight: 0.3,
    mustWithScoreBonus: 2,
    /** Combo tier 2 (synergy 5) în scorul duo-ului. */
    comboTier2ScoreBonus: 1,
    /** §2.4 — cel mai bun duo propriu e protejat la ban în faza 1 dacă e cu atât peste al doilea. */
    protectMargin: 2,
    /** §2.4 — userul „joacă des” un duo: fiecare campion luat de cel puțin atâtea ori. */
    userDuoMinPicks: 2,
  },

  // §3 — identitatea compoziției (compIdentity.ts)
  identity: {
    /** Ponderea fit-ului de tag-uri (pe campion) în semnal, față de `offers`. */
    tagWeight: 0.5,
    /** Tag evitat: −atât la fit-ul de tag-uri. */
    avoidTagWeight: 1.2,
    /** NEXT_STEPS 7: atributele din `desired` contează ca tag de la acest strength (`offers`) în sus. */
    desiredAttributeMin: 3,
    /**
     * `offers` din identitate la fit-ul unui candidat: × strength. 0 = fit-ul e doar pe tag-uri
     * (ca vechiul `scoreChampionForPlan`); cu 0.25 distribuția se muta spre pick/dive (calibrare §3).
     */
    fitOfferWeight: 0,
    /**
     * DAMAGE_DATA_READY: `burstDamage` contează în semnalul „pick” și în follow-up (evaluator) doar de la acest strength,
     * pe campion, înainte de sumă: doar burst-ul care omoară o țintă (asasini, Orianna, Syndra). Burst-ul diverilor
     * (3) și al tancurilor (1–2) nu intră. Cu 3 × 0,5 „pick” ieșea 25% (main 18%); cu 3 × 0,25, 22%; cu prag 4, 18%.
     */
    killBurstMin: 4,
    /** protect-carry: bonus brut dacă echipa are un carry `hard-protect`. */
    hardProtectCarryBonus: 4,
    /** Semnal = brut (scalat la 5 pick-uri) / signalScale (mediana unei comp finale ≈ 5). */
    signalScale: 5,
    /** Sub acest semnal: identitate neclară („balanced”) = vechiul prag de 7 brut pe 5 pick-uri. */
    threshold: 1.4,
    /** Semnalul la care `strength` ajunge la maxim (cu un dominant clar). */
    fullStrengthSignal: 7,
    /** FEEDBACK_FIXES §5.2: strength = (top / full) × (strengthBase + (1 − strengthBase) × clarity) + bonus. */
    strengthBase: 0.5,
    /** Runner-up compatibil cu dominantul și peste prag. */
    compatibleRunnerBonus: 0.1,
    /**
     * FRONTLINE_SIDELANE_NEEDS §2.2 — side-lane (1-3-1): semnal doar dacă echipa are un side-laner (offer
     * `sideLanePressure` ≥ sideLaneGateMin); offers-urile identității cântăresc diferit (sideLanePressure cel mai mult).
     */
    sideLaneGateMin: 4,
    // Recalibrare după date (fără `splitpush` dublat): 1,5 / 1 / 0,5 / 0,5 dădeau side-lane dominantă la 0%; acum ~7% din
    // comp-urile finale (ținta 5–12%).
    sideLaneOfferWeights: { sideLanePressure: 3.5, globalPressure: 2, waveclear: 0.75, disengage: 0.5 } as Record<string, number>,
  },

  // §4 — planul ancorat pe priority pick
  plan: {
    /** Ponderea potrivirii pick-urilor proprii cu planul (≥ 1 pick propriu). */
    anchorWeight: 0.45,
    /** … când primul pick propriu e priority pick. */
    priorityAnchorWeight: 0.45, // FEEDBACK_FIXES §11: = anchorWeight (fără boost suplimentar; era 0.6)
    /** În media fit-ului pe pick-uri, priority pick-ul contează de atâtea ori. */
    priorityPickFitWeight: 2,
    /** Priority pick: meta de la atât în sus (sau SS/S, sau favorit de sezon). */
    priorityMetaMin: 7.5,
    /** Planul se blochează după atâtea pick-uri proprii. */
    lockAfterOwnPicks: 3,
    alignmentClamp: [-5, 4] as [number, number],
  },

  // §5 — coeziune (perechile incompatibile sunt folosite deja de `readCompIdentity().split`)
  cohesion: {
    incompatiblePairs: [
      ["dive", "poke"],
      ["dive", "protect-carry"],
      ["pick", "front-to-back"],
      ["poke", "teamfight"],
      // FRONTLINE_SIDELANE_NEEDS §2.2
      ["side-lane", "teamfight"],
      ["side-lane", "front-to-back"],
    ] as [string, string][],
    /** FEEDBACK_FIXES §5.2 — identități care se întăresc (clarity se măsoară fără ele). */
    compatiblePairs: [
      ["dive", "pick"],
      ["dive", "teamfight"],
      ["teamfight", "front-to-back"],
      ["front-to-back", "protect-carry"],
      ["teamfight", "protect-carry"],
      ["pick", "poke"],
      // FRONTLINE_SIDELANE_NEEDS §2.2
      ["side-lane", "pick"],
      ["side-lane", "poke"],
    ] as [string, string][],
    /** split: runnerUp ≥ splitRatio × dominant. */
    splitRatio: 0.8,
    /** Compoziția devine split cu candidatul: pick-ul propriu 2 / 3–5. */
    splitPenalty: 2.0,
    splitPenaltyLate: 2.75,
    /** §5.1 — coerența: fit × factor × strength × commitment, în clamp. */
    coherenceFitFactor: 0.75,
    coherenceClamp: [-4, 3.5] as [number, number],
  },

  // §6 — comp counter + anti tunnel vision (compCounter.ts)
  compCounter: {
    /** Doar cu atâtea pick-uri inamice. */
    minEnemyPicks: 2,
    /** matrice × strength-ul identității inamice × weight. */
    weight: 1.5,
    /** Candidatul contrează comp-ul, dar pierde linia: × factor și −penalty. */
    tunnelVisionFactor: 0.25,
    tunnelVisionPenalty: 1.0,
    /** Bilanțul liniilor (early) sub care „pierdem liniile”. */
    losingLanesThreshold: -3,
    losingLanesPenalty: 1.25,
    /** Bilanț negativ și candidatul câștigă linia. */
    balancingBonus: 0.75,
    /** Ponderea `enemyCompMatchup` în alegerea planului (≥ 2 pick-uri inamice). */
    planWeight: 0.2,
    /** Ban: fit pe identitatea inamică × (banBase + avantajul lor pe matrice) × strength × banWeight. */
    banBase: 0.5,
    banWeight: 0.6,
    banCap: 2.5,
    /** Linie de explicație de la atâta valoare. */
    explainMin: 0.5,
  },

  // §7 — memoria sezonului (teamSeasonStorage.ts, seasonThreatSystem.ts)
  season: {
    /** Sub atâtea jocuri cu campionul, amenințarea echipei e 0. */
    minGames: 3,
    /** De la această amenințare: ban sau plan. */
    threatThreshold: 5.5,
    /** Amenințarea jucătorului (`getEnemySeasonSignatureThreat`) × factor. */
    playerThreatFactor: 0.8,
    /** Counter-ul nostru pentru „plan”: jucătorul îl are la ≥ B. */
    counterMinGradeRank: 3,
    /**
     * Ban: + min(threat × banWeight, banCap); nu se adună peste mastery / target ban (max).
     * Spec: 0.45 / 3.5 — prea puțin: un 6–1 (amenințare 5.5) rămânea cu ~4 puncte sub al 3-lea ban meta.
     */
    banWeight: 2.0,
    /** REALISM §6: cu priority value în `power` la ban 1, 1.4 / 8 lăsa Olaf 6–1 sub ban-urile de meta (scenariul 23). */
    banCap: 11,
    /**
     * PLAYTEST_1_FIXES §5: în faza 1, weight și cap × atât. Termenul relativ (dependencyWeight 7) + 0,5 din cei vechi
     * ridică ban-urile țintite peste 11, iar Olaf 6–1 cădea pe locul 4–8 (scenariul 23; trece de la 1,3).
     */
    ban1Scale: 1.3,
    /** Pick: counter pregătit (campionul lor e liber) / pedepsit (l-au luat). */
    counterReadyBonus: 1.0,
    counterPunishBonus: 2.0,
    /** Plan: identitatea cu cel mai bun winrate a inamicului în sezon (minim atâtea jocuri). */
    planWeight: 0.15,
    identityMinGames: 4,
    /** Campionii noștri de sezon: + min(threat × ownComfortWeight, ownComfortCap). */
    ownComfortWeight: 0.2,
    ownComfortCap: 1.5,
  },

  // DRAFT_REALISM §5 — ponderile bucket-urilor pe fază (după indexul din DRAFT_SEQUENCE).
  // Stilul echipei (§8) înmulțește ponderile; `hygiene` e mereu × 1.
  phases: {
    pick: {
      "pick1-open": { power: 1.3, comp: 0.6, counter: 0.4, comfort: 1.0, deny: 1.2, info: 1.2 },
      "pick1-close": { power: 1.1, comp: 0.9, counter: 0.7, comfort: 1.0, deny: 1.0, info: 1.1 },
      pick2: { power: 0.8, comp: 1.3, counter: 1.2, comfort: 1.0, deny: 0.7, info: 0.6 },
      "last-pick": { power: 0.6, comp: 1.2, counter: 1.6, comfort: 1.0, deny: 0.2, info: 0.1 },
    },
    ban: {
      ban1: { power: 1.2, target: 1.1, protect: 0.5, compDeny: 0.3, predict: 1.0, hygiene: 1 },
      ban2: { power: 0.4, target: 1.0, protect: 1.4, compDeny: 1.5, predict: 1.2, hygiene: 1 },
    },
    /** §5.3 — fostele scalări pe pick înlocuite de ponderile de fază. */
    flexAmbiguityBonus: 1.0,
    contestabilityAnswerWeight: 0.32,
  },

  // DRAFT_REALISM §8 — stilul echipei (teamStyle.ts), din knob-urile TeamIdentity (1–10).
  style: {
    /** f(k) = knobBase + knobStep × k (k = 5 → 1.0). */
    knobBase: 0.7,
    knobStep: 0.06,
    /** Meci de eliminare: comfortBias +, riskLevel + (temporar). */
    eliminationComfort: 2,
    eliminationRisk: 1,
    /** creativity → §10: window = base + step × c, temperature = base + step × c; offMeta = base − step × c. */
    windowBase: 0.2,
    windowStep: 0.8,
    temperatureBase: -0.2,
    temperatureStep: 0.52,
    offMetaBase: 1.3,
    offMetaStep: 0.06,
    /** riskLevel ≥ atât → răspunsul „plan” la favoriții de sezon; ≤ atât → „ban”. */
    seasonPlanRisk: 7,
    seasonBanRisk: 3,
    /**
     * counterpickBias → factorul bonusului de păstrare a counter-pick-ului: 1 + step × (k − 5).
     * f(k) din spec (0.76..1.3) pe urgența hide nu schimba niciun rol în faza 1 (scenariul §15.8: 34 / 34).
     */
    counterpickPreservationStep: 0.15,
    /** Planurile din preferredStyles primesc atât în scorul planului. */
    preferredPlanBonus: 0.15,
    /** preferredTags / avoidTags (fostul getIdentityBias), × planCommitment în `comp`. */
    preferredTagBonus: 0.45,
    avoidTagPenalty: 0.6,
  },

  // DRAFT_REALISM §10 — alegerea finală (draftDecision.ts → chooseFinal).
  choice: {
    /** Shortlist: cel mult atâția candidați în fereastra stilului. */
    maxShortlist: 5,
    /** La ban: fereastra fixă și temperatura × banTemperatureFactor. */
    banWindow: 1.5,
    banTemperatureFactor: 0.7,
    /**
     * PLAYTEST_1_FIXES §5.4 pct. 4 — în faza 1 de ban, fereastra și factorul de temperatură (în locul celor de mai
     * sus): alegerea mai puțin deterministă, primul loc rămâne cel mai probabil.
     */
    ban1Window: 3,
    ban1TemperatureFactor: 1.4,
  },

  // DUO_PRIORITY_AND_FEARLESS §2–§3 — priority în funcție de partener (pairPriority.ts).
  pair: {
    /** Dependența unei piese de combo de partener; mai mică pentru un carry self-sufficient. */
    dependency: 0.7,
    dependencySelfSufficient: 0.35,
    /** Partenerul nu mai e disponibil: partea dependentă × atât. */
    orphanFactor: 0.25,
    /** Probabilitatea de ban pe partener înainte de următorul nostru pick (vizibil = favorit / combo al nostru). */
    banRate: 0.3,
    banRateVisible: 0.5,
    /** §2.5 — fereastra de pereche (combo tier 1, ambii ≥ B, focus ≠ elsewhere): +atât în `power`. */
    windowBonus: 1.0,
    /** §2.6 — piesă expusă: tag și explicație de la această șansă de deny. */
    exposedDenyChance: 0.5,
    /** §3.3 — păstrarea combo-ului în fearless: atât × dependency × min(1, jocuri rămase / 2). */
    conservePenalty: 2.0,
    conserveMinDependency: 0.5,
    /**
     * §3.4 — ban pe o piesă de combo cu partenerul deja banat: −atât în `hygiene`.
     * NEXT_STEPS 7: 1.0 → 1.5 (Renata trecea înaintea lui Lee Sin la ban 1 cu 0,02).
     */
    orphanBanPenalty: 1.5,
  },

  // DRAFT_REALISM §9 — ban-uri realiste.
  bans: {
    /** §9.1 — favorit de sezon cu răspuns „plan”: −atât în `hygiene` (nu-l banăm, avem counter). */
    seasonPlanHold: 1.5,
    /** §9.2 — ban 2: le completează identitatea dominantă (fit ≥ atât) pe un rol încă liber. */
    identityFitMin: 2,
    /** … +atât × strength-ul identității lor (cel puțin identityMinStrength) în `compDeny`. */
    identityCompletion: 3,
    identityMinStrength: 0.4,
    /** §9.2 — ban 2: membrii noului lor cel mai bun duo, cu ambele roluri bot libere. */
    enemyDuoBan2: 2,
    /** §9.2 — ban 2: ban pe un rol deja completat de ei × atât. */
    roleCoveredBan2Factor: 1.5,
    /**
     * PLAYTEST_1_FIXES §5.4 — termenul specific adversarului, relativ la rol: cel mai mare (gradul jucătorului advers
     * pe campion − gradul mediu al jucătorilor de pe rolul lui), × atât × meta dampening. Nocturne, jucat de toți
     * junglerii, primește ~0; campionul de signature al unui jucător primește mult. Înlocuiește signature / mastery /
     * target ban, care urmăreau meta-ul (pool-urile conțin campionii de meta).
     */
    dependencyWeight: 7,
    /** … + atât × intensity, dacă jucătorul are signature_player și campionul e în bestChampions. */
    signatureDependencyBonus: 1.5,
    /**
     * Faza 1: termenii vechi (signature × 1,4, mastery + target ban) × atât, peste termenul relativ (ban 2: × 1).
     * Fără ei, blue câștiga 54,7% (red nu-i mai bana lui blue campionii de meta pe care îi joacă bine, iar blue,
     * care alege primul, își construia compoziția nestingherit). Sweep pe 3 seed-uri: 0 → 54,7%, 0,3 → 53,1%,
     * 0,5 → 51,7%, 1 → 50,3%; varietatea rămâne (25–28 de campioni distincți la toate).
     */
    legacyBan1Mix: 0.5,
  },

  // DRAFT_REALISM §6 — priority value (priorityValue.ts): cât e de contestat un campion.
  priority: {
    weights: { meta: 0.4, flex: 0.2, blindSafety: 0.2, enemyWant: 0.2 },
    /**
     * Spec: 7.5 / 6. Cu formula de mai sus maximul real e ~7 (meta 9.4 la Nocturne, dar flex 0), deci tier 1
     * nu apărea niciodată, iar tier 2 doar la ~2% din campioni. Calibrare la B1 pe 5 perechi: 6.0 → top ~2–3%
     * (Cassiopeia, Rumble, Nocturne, Syndra), 5.0 → top ~6%.
     */
    tier1Min: 6.0,
    tier2Min: 5.0,
    /** Cât îl vrea adversarul, după gradul jucătorului de pe un rol liber al lor. */
    gradeWant: { SS: 10, S: 8.5, A: 7, B: 5, C: 3, D: 0, F: 0 } as Record<string, number>,
    /** Amenințarea de sezon a lor × atât, peste gradeWant. */
    seasonWantWeight: 0.3,
    /** Blind safety: −atât pe fiecare counter „strong” încă disponibil pe un rol liber al lor. */
    blindCounterPenalty: 1.5,
    /** Pick: priorityValue × pickWeight în `power`, doar dacă ownUsable (actualizare 9 nov: 0.5, nu 0.8). */
    pickWeight: 0.5,
    /** Ban 1: priorityValue × banWeight în `power`, dacă enemyWant ≥ banMinEnemyWant sau tier 1. */
    banWeight: 0.6,
    banMinEnemyWant: 5,
    /** §6.1 — blue nu banează tier 1-ul pe care îl ia la B1 (`hygiene`). */
    firstPickInsteadOfBan: 6,
    /** … jucătorul nostru îl are cel puțin la acest grad (A). */
    firstPickMinRank: 4,
    /** §6.1 — red: tier 1 pe care blue îl poate lua (grad ≥ A) → +atât în `power` la ban 1. */
    redDenyFirstPick: 2,
  },

  // DRAFT_REALISM §7 — intențiile echipei (draftIntents.ts)
  intents: {
    /** weight[b] = faza × stil × (1 + boost × Σ urgency/10 a intențiilor legate de b). */
    boost: 0.6,
    /** Intenția principală cu urgența de la atât: candidații cu subtotal ≤ 0 în bucket-ul ei → −offIntentPenalty. */
    decisiveThreshold: 8,
    offIntentPenalty: 2,
    /** secure-priority: (cel mai mare priority folosibil − tier2Min) × atât. */
    secureScale: 5,
    /** deny: theirInterest × takeProbability × atât (spec: × 1). */
    denyScale: 1,
    /** answer: valoarea de matchup a celui mai bun counter ≥ B × atât; + bonus dacă e favoritul lor de sezon. */
    /** Spec: × 2; valoarea de matchup ajunge la 9.5 (hard counter), deci × 2 satura urgența la 10 la orice counter. */
    answerScale: 1.5,
    answerSeasonBonus: 3,
    /** build-identity: nevoi lipsă × atât + gate (fără frontline / adc) + win condition neacoperit + focus bot. */
    identityNeedScale: 1,
    identityGateBonus: 3,
    identityWinBonus: 2,
    /** FEEDBACK_FIXES §10.5 — focus „bot” crește urgența build-identity. */
    botFocusIdentityBonus: 2,
    /** comfort: SS / S disponibil pe un rol liber, meci de eliminare, pool rar în fearless. */
    comfortSS: 6,
    comfortS: 4,
    comfortElimination: 2,
    comfortScarce: 2,
    /** hide: solo lane-uri libere × atât + pick-uri inamice rămase × atât; × factor cu un singur pick rămas. */
    hideSoloScale: 1.5,
    hideEnemyScale: 0.4,
    hideLastPicksFactor: 0.4,
    /** §7.2 — interesul lor: grad + priority (perspectiva lor) + fit cu identitatea lor. */
    interestWeights: { grade: 0.5, priority: 0.3, identity: 0.2 },
    /** §7.1 — pool rar: jucătorul mai are cel mult atâția campioni ≥ B pe rolul lui. */
    scarcePool: 3,
    /** … termen în `power` (pick) / `target` (ban) pentru campionii lui ≥ B. */
    scarcePowerBonus: 1.5,
  },

  // DRAFT_REALISM §7.3 — lookahead: „dacă nu-l iau acum, îl iau ei înainte de următorul meu pick?”
  lookahead: {
    takeRate: 0.6,
    /** pBan = cât ne-ar bana ei campionul (semnătura / sezonul nostru) / 10 × banRate. */
    banRate: 0.5,
    denyWeight: 0.5,
    loseRiskWeight: 0.35,
    /** Sub aceste probabilități, un solo lane al nostru poate aștepta (bonus la urgența hide). */
    safeProbability: 0.15,
    waitBonusToHide: 1.0,
    /** … și candidatul solo lane care poate aștepta: −(urgența hide / 10) × atât în `info`. */
    waitPenalty: 5,
  },

  // FEEDBACK_FIXES §5 — raportul de draft pe piloni (draftPillarReport.ts)
  report: {
    composition: {
      /**
       * Puncte din strength: ≥ [0] → 3, ≥ [1] → 2, ≥ [2] → 1, altfel 0 (fără dominant: 1).
       * Spec: 0.55 / 0.35 / 0.2; cu noul strength (medie 0.60) dădea A 44%. Calibrare pe 600 de comp-uri:
       * 0.67 / 0.42 / 0.2 → A 28.5% · B 40% · C 20.5% · D 11% (D nu coboară sub ~11% doar din aceste praguri).
       */
      strength: [0.67, 0.42, 0.2] as [number, number, number],
      noDominantPoints: 1,
      /** A ≥ [0] puncte, B ≥ [1], C ≥ [2], altfel D. */
      grades: [4, 3, 2] as [number, number, number],
      /**
       * Frontline / engage / disengage din vectorul compoziției sub atât = „lipsește” (−1).
       * Spec: pragul din getNeedRequirement(2) = 5; calibrare: cu 5, 41% din comp-uri n-aveau „frontline”
       * și 36% nici engage nici disengage (un singur frontliner cu ofertă 4 nu ajungea). Cu 4: 18% / 5%.
       */
      baseNeedMin: 4,
      /**
       * FRONTLINE_SIDELANE_NEEDS §4 — „No frontline” pe frontline-ul efectiv (bruiserii × 0,8): sub atât. 3,2 = doi bruiseri
       * cu frontline 2 (~2/3 dintr-un tank, cum îi descrie spec-ul). Cu 4 (baseNeedMin), 18,5% din echipe (15,5% erau
       * exact 2 + 2); cu 3,2, 3%. Engage / disengage rămân pe baseNeedMin.
       */
      frontlineNeedMin: 3.2,
      /** „Damage pe un singur tip”: atâția campioni (din 5) cu același tip principal. */
      singleDamageMin: 4,
    },
    preparation: {
      /** handled / (handled + lost): A ≥ [0], B ≥ [1], C ≥ [2], altfel D. */
      grades: [0.75, 0.5, 0.25] as [number, number, number],
      /** Ponderea unui favorit de sezon care nu e și contestat (priority value mediu). */
      favoriteWeight: 5,
    },
  },

  // §5.3 — win condition (winCondition.ts)
  winCondition: {
    /** Candidatul satisface o nevoie (prioritate ≥ 2) a win condition-ului cu o ofertă ≥ 3. */
    enableBonus: 1.5,
    minNeedPriority: 2,
    minOfferStrength: 3,
    /** Al doilea carry hard-protect fără protecție în echipă. */
    secondHardProtectPenalty: 1.5,
    /** Protecție (peel + antiDive + disengage pe pick-urile proprii) sub care echipa „nu are protecție”. */
    minProtectionSupply: 4,
    /** Contribuția la alegerea win condition-ului, peste fit: carry / carry hard-protect (oricare identitate). */
    carryBonus: 1,
    hardProtectBonus: 1.5,
  },

  // COMP_ATTRIBUTES_EXPANSION — atributele noi (antiTank, antiCC, sustain, globalPressure), resourceDemand,
  // nevoile contextuale. Cu datele goale (fără offers noi, resourceDemand 3 peste tot) nimic nu se activează.
  attributes: {
    /** §2.2 — conflict de resurse: peste atâtea pick-uri cu resourceDemand ≥ highDemandMin, −penalty pentru fiecare. */
    highDemandMin: 4,
    maxHighDemand: 2,
    /**
     * PLAYTEST_1_FIXES §3.1 — resursele junglei: junglerul are propriile camp-uri, deci în conflictul de gold un
     * jungler cu cerere mare contează × atât (3 carry-uri cu junglerul: 2,5 → exces 0,5, jumătate din penalizare).
     */
    jungleConflictWeight: 0.5,
    /**
     * §3.1 — atenția junglerului: ajutorul de jungle side pentru lanerii cu cerere mare × farmJunglerFocusFactor cu un
     * jungler de farm (cerere ≥ highDemandMin), × enablerJunglerFocusFactor cu un jungler enabler (cerere ≤ weaksideMax).
     */
    farmJunglerFocusFactor: 0.6,
    enablerJunglerFocusFactor: 1.2,
    /** §3.1 — draft: carry de pe linie (cerere ≥ highDemandMin) lângă un jungler de farm (și invers): − atât fiecare. */
    farmJunglerCarryPenalty: 0.5,
    resourceConflictPenalty: 1.5,
    /** §2.2 — focusul pe bot: non-bot cu cerere ≥ highDemandMin −focusCarryPenalty; top/jungle ≤ weaksideMax +focusWeaksideBonus. */
    focusCarryPenalty: 0.75,
    focusWeaksideBonus: 0.5,
    /**
     * PLAYTEST_1_FIXES §4.3 — pe bot (ADC / support) când planul e „elsewhere”: bonusul pentru cerere ≤ weaksideMax e
     * 1 × resourceDraftScale (era focusWeaksideBonus, 0,5), ca weak side-ul să fie un plan, nu doar Ezreal din meta.
     */
    focusWeaksideBonusBot: 1,
    weaksideMax: 2,
    /** §2.2 — win condition: doar un campion cu cerere ≥ atât. */
    winConditionMinDemand: 3,
    /**
     * §2.2 — simulare: execution −atât pentru fiecare carry (cerere ≥ highDemandMin) peste maxHighDemand.
     * NEXT_STEPS 3b: ajustarea după trait-uri (hogConflictExtra / weaksideConflictRelief / conflictMinPerCarry, date la
     * valoarea de referință 0.3) crește proporțional cu acesta.
     */
    simResourceConflict: 1,
    /**
     * NEXT_STEPS 3b: factorul tuturor efectelor de resurse din draft (getResourcePickEffect): penalizarea de conflict,
     * trait-fit / trait-starved și bonusurile de focus pe bot. Regula de win condition nu depinde de el.
     */
    resourceDraftScale: 0.5,
    /** §3 — nevoile contextuale (din compoziția adversarului). Oprite până se completează datele. */
    contextualNeedsEnabled: true,
    contextualNeedWeight: 1.0,
    /**
     * NEXT_STEPS 6b: factorul nevoilor contextuale din draft (contextualNeedFill în scorul candidatului și urgența
     * `answer` din intents), ca draftul să nu le prețuiască mai mult decât le răsplătește simularea.
     */
    contextualDraftScale: 0.5,
    /** Nevoia contextuală nesatisfăcută cu priority ≥ atât crește urgența `answer`. */
    contextualAnswerMinPriority: 2,
    contextualAnswerUrgency: 2,
    /** Se activează doar de la atâtea pick-uri ale adversarului. */
    contextualMinEnemyPicks: 2,
    /**
     * Pragurile pe vectorul adversarului: [prag, prag pentru priority mai mare]. Calibrate pe compozițiile finale
     * (300 de jocuri): frontline ≥ 8 în ~35% (spec: 25–40%); cc pornea de la 14 (spec), dar mediana e 17 și
     * se activa în 64% → 24 (~30%); poke și side lanes sunt rare în meta (p95 = 8).
     */
    thresholds: {
      frontline: [8, 12],
      cc: [24, 28],
      poke: [8, 12],
      // DATA_BRIEF §4: era 8 cu `splitpush` numărat de două ori (activare 6,2%); fără dublare, 6 → 7,5%.
      sidelane: [6, Infinity],
    },
    /** §4 — simulare: reducerile din teamfight (plafon, per punct de atribut al adversarului). */
    simAntiTankCap: 0.35,
    simAntiTankPerPoint: 0.04,
    simAntiCCCap: 0.25,
    simAntiCCPerPoint: 0.03,
    simSustainCap: 0.25,
    simSustainPerPoint: 0.03,
    /**
     * NEXT_STEPS 6b: termenul de poke din faza mid (siege) = suma offers `poke` ale echipei × atât, redus de sustain-ul
     * adversarului (× (1 − min(simSustainCap, sustain × simSustainPerPoint))).
     */
    simPokeMidPerPoint: 0.03,
    /**
     * NEXT_STEPS 6b: multiplicatorul efectelor de atribute din simulare (antiTank, antiCC, sustain, poke-ul din mid,
     * globalPressure), peste valorile de pornire din spec; plafoanele de reducere rămân ≤ simAttributeCapMax. Ținta:
     * fiecare efect schimbă câștigătorul în ~1–3% din jocurile în care se activează. Pe 725 de jocuri Bo3 / Bo5, la 4:
     * antiTank 1,4%, antiCC 2,1%, sustain 0,7%, poke 2,9%, globalPressure 1,8% (la 1: 0,4 / 0,7 / 0 / 0,6 / 0,9%).
     */
    simAttributeEffectScale: 4,
    simAttributeCapMax: 0.9,
    /** §4 — globalPressure la presiunea de macro (mid / late), lângă roamPressure. */
    simGlobalPressureWeight: 0.5,
    /**
     * FRONTLINE_SIDELANE_NEEDS §2.3 — sideLaneEdge (getSideLaneEdge): presiunea noastră pe side lane minus răspunsul lor,
     * limitat la ±sideLaneEdgeCap. pressure = max(sideLanePressure) + pressureGlobal × Σ globalPressure + waveclear ×
     * waveclear-ul mid-ului; answer = max(sideLanePressure al lor) + answerGlobal × Σ globalPressure + waveclear × max(waveclear).
     * Intră în mid și late: edge × simSideLanePerPoint × simAttributeEffectScale, doar dacă una dintre echipe are
     * identitatea dominantă `side-lane`. Calibrare (1775 de jocuri AI Bo3 / Bo5, activ în 100): câștigătorul se
     * schimbă în 2,0% din jocurile active la 0,01 (0,02 → 4%, 0,03 → 5%, 0,05 → 13%; ținta 1–3%).
     */
    sideLanePressureGlobal: 0.5,
    sideLaneAnswerGlobal: 0.7,
    sideLaneWaveclear: 0.3,
    sideLaneEdgeCap: 3,
    simSideLanePerPoint: 0.01,
    /** Evaluatorul de draft: termenul side-lane din attributeMatchupScore × atât (grila §2.4: 1 / 0.75 / 0.5). */
    sideLaneDraftScale: 1,
  },

  // PLAYER_TRAITS §4 — trait-urile jucătorilor (familia resources). Efectele pe pick depind de resourceDemand
  // (≥ 4 / ≤ 2), deci cu datele goale nu se activează.
  traits: {
    /** resource_hog pe un candidat cu cerere mare: + atât × intensity. */
    hogFitBonus: 0.4,
    /** resource_hog pe un candidat cu cerere mică: − atât × intensity. */
    hogStarvedPenalty: 0.6,
    /** weakside_ready pe un candidat cu cerere mică: + atât × intensity. */
    weaksideFitBonus: 0.4,
    /** §4.2 — trait-urile decid focusul pe bot când celelalte semnale dau „neutral”. Oprit până la calibrare. */
    botFocusEnabled: true,
    /**
     * §4.3 — la egalitate de scor între candidații la win condition: întâi carry potential (damage + scaling; support = 0),
     * apoi resource_hog. Scorul de identitate are puține valori (51% din compoziții aveau egalitate exactă, decisă până
     * acum de ordinea din listă). Pe 600 de compoziții finale: 139 de schimbări, 16 (2.7%) decise de regula Hog. Pornit.
     */
    winConditionHogTieEnabled: true,
    /** §4.3 — valoarea continuă de departajare: ofertele identității sau carry potential (damage + scaling). */
    winConditionTieValue: "carryPotential" as "identityOffers" | "carryPotential",

    // ─── Faza 2 (§7.4): ordinea de pick, signature, matchup ───────────────────
    /** Draft: rolul unui counter_specialist, cât adversarul n-a ales pe el: − atât × intensity (îl lăsăm pentru mai târziu). */
    counterHoldPenalty: 0.5,
    /** Draft: rolul unui blind_safe la primele pick-uri ale echipei: + atât × intensity. */
    blindSafeEarlyBonus: 0.3,
    blindSafeEarlyPicks: 2,
    /** Lane: counter_specialist pe counter, termenul de matchup pozitiv × (1 + atât × intensity). */
    counterLaneBoost: 0.25,
    /** Lane: counter_specialist pe blind, − atât la scorul de lane. */
    counterBlindPenalty: 0.3,
    /** Lane: blind_safe pe blind, termenul de matchup negativ × (1 − atât × intensity). */
    blindSafeShield: 0.2,
    /** Lane: matchup_resilient, termenul negativ × (1 − atât × intensity); nu se cumulează cu blind_safe (cea mai mare reducere). */
    resilientShield: 0.4,
    /** Lane: lane_dominator, termenul pozitiv × (1 + atât × intensity); cu counter_specialist, multiplicatorul total ≤ cap. */
    dominatorBoost: 0.25,
    matchupBoostCap: 1.5,
    /**
     * NEXT_STEPS 3a+: după phaseEffectScale, factorul unui scut pe matchup-ul pierdut rămâne ≥ atât (reducerea
     * totală ≤ 60%: un matchup pierdut contează cel puțin 40%). Amplificările sunt plafonate la matchupBoostCap, tot
     * după scală.
     */
    laneShieldFloor: 0.4,
    /** Mastery: signature_player, distanța multiplicatorului față de 1 × (1 + atât × intensity). */
    signatureMasteryScale: 0.25,
    /** Ban AI, în afara fazei 1: bonusul pe bestChampions ale unui signature_player × atât (faza 1: bans.signatureDependencyBonus). */
    signatureBanScale: 1.3,
    /** Spirit: pool_pressure și off_comfort × atât pentru un signature_player. */
    signatureSpiritScale: 1.5,

    // ─── Faza 2, commit 7: setup și serie ─────────────────────────────────────
    /** Setup-ul celorlalți 4 (engage + followUp + peel + reliableCC): p25 / p75 pe 3000 de compoziții din calibrare. */
    setupLow: 12,
    setupHigh: 21,
    /** Rating: needs_setup cu setup ≥ setupHigh / ≤ setupLow. */
    needsSetupHighBonus: 0.25,
    needsSetupLowPenalty: 0.3,
    /** Draft: candidat pe alt rol care crește setup-ul spre setupHigh, cu un needs_setup în echipă: + atât × intensity × fracția. */
    setupDraftBonus: 0.3,
    /** Rating: series_adapter pe fiecare joc după primul (max 3 jocuri) și extra-ul de fearless (toate seriile sunt fearless). */
    seriesAdapterPerGame: 0.1,
    seriesAdapterFearlessExtra: 0.05,
    /** Plafonul total al bonusului de serie (fearless inclus), indiferent de intensity. */
    seriesAdapterMax: 0.35,
    /** Lane: series_adapter care a pierdut lane-ul contra aceluiași jucător în jocul anterior: matchup negativ × (1 − atât × int). */
    seriesAdapterLaneShield: 0.2,
    /** Rating: fast_starter în game 1 / de la game 3 (pe joc, plafon). */
    fastStarterGame1: 0.3,
    fastStarterLatePerGame: 0.1,
    fastStarterLateMax: 0.3,
    /** Ban AI: de la game 3, campionii de bază ai unui series_adapter advers + atât („He is figuring us out”). */
    adapterBanBonus: 0.5,
    adapterBanMinGame: 3,
    /** Draft: game 1, candidații SS / S ai unui fast_starter propriu + atât × intensity. */
    fastStarterComfortBonus: 0.3,

    /**
     * NEXT_STEPS B6: multiplicatorul tuturor efectelor de trait din faze: rating-ul (needs_setup, serie, signature,
     * greed) în puterea jucătorilor pe faze și termenul de trait din laneEvaluator (abaterea factorului de matchup
     * față de 1, penalizarea, junglerul pe o parte a hărții). 1 = mărimea din nota jucătorului / din spec.
     * Ținta: fiecare efect schimbă câștigătorul în ~1–3% din jocurile în care se activează. La 8 (711 jocuri
     * Bo3 / Bo5): needs_setup 1,5%, serie 2,0%, signature 2,7%, greed 1,0%, lane 1,1%, jungler 1,9%.
     * La 12, favoritul (73,9%) și draftul complet aleator (80,5%) ieșeau din interval.
     */
    phaseEffectScale: 8,

    // ─── Faza 1, §5.3 (NEXT_STEPS 3a): efectele de resurse în meci (doar la resourceDemand ≥ 4 / ≤ 2) ───
    /** Lane: weakside_ready pe un campion cu cerere ≤ weaksideMax, matchup pierdut: termenul × (1 − shield). */
    weaksideLaneShield: 0.35,
    weaksideLaneShieldStrong: 0.5,
    /**
     * Conflictul de resurse, pe fiecare carry peste maxHighDemand: simResourceConflict + hogConflictExtra pentru fiecare
     * resource_hog printre carry-uri peste primul − weaksideConflictRelief pentru fiecare weakside_ready / enabler
     * printre ele, minim conflictMinPerCarry. Ajustarea de trait × phaseEffectScale / 5 (vezi applyResourceConflict).
     */
    hogConflictExtra: 0.15,
    weaksideConflictRelief: 0.1,
    conflictMinPerCarry: 0.15,

    // ─── Faza 3 (§8.3): Macro ─────────────────────────────────────────────────
    /** Chemistry: exact un shotcaller → leadershipBonus + atât pe follower, cel mult followerBonusMax. */
    followerLeadershipBonus: 0.1,
    followerBonusMax: 0.3,
    /** Chemistry: ≥ 2 shotcalleri → communicationBonus − atât × (număr − 1) („Two voices on comms”). */
    extraShotcallerCommPenalty: 0.2,
    /** Chemistry: 0 shotcalleri → leadershipBonus plafonat la atât. */
    noShotcallerLeadershipCap: 0.2,
    /** Lane: jungler pe partea lane-ului → + atât × intensity; pe partea opusă → − jungleSideAwayPenalty. */
    jungleSideBoost: 0.3,
    jungleSideAwayPenalty: 0.15,
    /** Lane: lanerul ajutat e resource_hog → + atât în plus. */
    jungleSideHogBonus: 0.2,

    // ─── PLAYTEST_1_FIXES §4.4: roaming_support ────────────────────────────────
    /** Efectele roaming_support cer un campion de support cu roamPressure ≥ atât. */
    roamSupportMin: 3,
    /** Draft: ADC cu cerere ≤ atât lângă un support care roamează → + roamAdcFitBonus × intensity. */
    roamAdcFitMax: 3,
    roamAdcFitBonus: 0.4,
    /** Draft: ADC de lane 2v2 (cerere ≥ atât) lângă un support care roamează → − roamAdcAlonePenalty × intensity. */
    roamAdcAloneMin: 4,
    roamAdcAlonePenalty: 0.6,
    /** Lane (early): mid și jungle → + atât × intensity (ajutor la skirmish-uri). */
    roamSkirmishBoost: 0.2,
    /** Lane: ADC și support → − atât × intensity, anulat de un ADC weakside_ready sau cu cerere ≤ weaksideMax. */
    roamBotCost: 0.2,
  },

  // Scala stats-urilor vechi (legacyStats.ts): scorurile de jucător (player*Score, star power, fit-ul jucător–campion)
  // intră în simulare și în draft relativ la mediana ligii, la nivelul de bază de dinainte (10 = jucătorul median,
  // unde erau toți cât timp scorurile erau plafonate): valoare = 10 + (scor − mediana ligii) × playerSkillScale.
  // playerSkillScale e reglajul cât contează diferența dintre jucători (ponderea, fără variație în plus).
  simulation: {
    playerSkillScale: 0.35,
    /**
     * DRAFT_SIM_ALIGNMENT §2.2: compozitul de draft din simulare = draftPower × draftPower + meta × meta (+ mustWith).
     * Nivelul jucătorilor (playerPower × 0.10) a ieșit: intră deja în faze și în scorul pe categorii. Ponderea lui
     * s-a redistribuit proporțional (0.68 / 0.22 → ÷ 0.90).
     */
    draftComposite: { draftPower: 0.68 / 0.9, meta: 0.22 / 0.9 },
    /** Ponderea puterii campionilor în fiecare fază (matchSimulator, computePhaseBreakdown); evaluatorul o citește de aici (§3.2). */
    phaseChampionWeights: { early: 0.22, mid: 0.24, late: 0.26 },
    /**
     * DRAFT_SIM_ALIGNMENT §9: puterea campionilor pe faze era comprimată (aproape toți între 1 și 5, mediana ~2,
     * sd 0.5–1.3). championPhasePowerScaled = 5 + (putere − mediana pe rol și fază) × championPhaseScale (0–10);
     * în totalul echipei, nivelul se readuce la vechea mediană, deci doar diferențele dintre campioni se lărgesc.
     */
    // §9: 2.0 aprobat după grila cu totalul reparat (contra „top 8 aleator” ~66%, nivel egal ~59%).
    championPhaseScale: 2,
    /** §9: multiplicatorul termenului de matchup din scorul de lane (laneEvaluator, × 0.42). */
    laneMatchupScale: 1,
    /**
     * NEXT_STEPS 8: greșelile de macro (rollMacroMistake, −severity la notă) intră și în puterea jucătorilor pe
     * mid / late: Σ (−severity) × macroMistakeScale / 5. „Cost the team” (catastrofală) × macroMistakeTeamMultiplier.
     */
    macroMistakeScale: 3,
    macroMistakeTeamMultiplier: 2,
  },

  /** PLAYTEST_1_FIXES §3.3 — matchup-urile în afara liniei. */
  matchups: {
    /**
     * În mid / late, o relație de nivel 2–3 cu fază „all” / „late” se aplică și contra unui inamic de pe alt rol, × atât
     * (relațiile cu `scope: "team"`, din utilitatea de echipă: × 1). Lane phase: doar același rol / botlane.
     */
    crossRoleFactor: 0.4,
  },

  /** NEXT_STEPS 8 — Spirit (doar echipa controlată; la AI modificatorul e 0 și variația 1,0). */
  spirit: {
    /**
     * Modificatorul de Spirit (SPIRIT_SCORE_MODIFIERS, ca la notă) intră în puterea jucătorilor pe toate fazele:
     * media pe cei 5 × phaseEffectScale. Separat de traits.phaseEffectScale (8): modificatorii de Spirit sunt de
     * ~0,4–0,6, iar la 8 o echipă toată Motivated ar câștiga ~+20 de puncte.
     */
    phaseEffectScale: 3,
  },

  /** FRONTLINE_SIDELANE_NEEDS §1 — frontline-ul efectiv (effectiveFrontline.ts), același în simulare, nevoi și raport. */
  frontline: {
    /** Offer frontline ≥ atât = tank (contează întreg); sub = bruiser (× bruiserFactor). */
    tankMinStrength: 4,
    bruiserFactor: 0.8,
    /**
     * „Echipa are frontline” (în locul tag-ului derivat la offer ≥ 3): 3 × bruiserFactor = 2,4, deci un campion
     * care avea tag-ul îl păstrează, iar doi bruiseri cu 2 + 2 (3,2) îl primesc.
     */
    teamPresenceMin: 2.4,
    /** Teamfight (evaluateFrontlinePresence): tankBonus × min(1, eff / tankBonusFull) + doubleFrontBonus × clamp((eff − tankBonusFull) / doubleFrontRange, 0, 1). */
    tankBonus: 1.5,
    tankBonusFull: 5,
    doubleFrontBonus: 1.0,
    doubleFrontRange: 4,
  },

  /** DRAFT_SIM_ALIGNMENT — evaluatorul de draft (draftEvaluator.ts), aliniat cu ce răsplătește simularea. */
  draftEvaluation: {
    /**
     * §2.1 choiceFitScore: calitatea alegerii pentru jucător = q(campionul ales) − media q pe cei mai buni
     * `choiceFitTopN` campioni ai lui pe rol, încă disponibili; q = fit × fitShare + comfort × (1 − fitShare)
     * (raportul vechilor ponderi 0.14 / 0.10). Scorul = 5 + diferența × choiceFitScale, pe 0–10.
     */
    choiceFitTopN: 3,
    choiceFitShare: 0.14 / 0.24,
    choiceFitScale: 1,
    /** §3.1 counterScore = 5 + media pe roluri a getLaneMatchupEdge (cea din simulare) × counterScale, pe 0–10. */
    counterScale: 1,
    /** §3.1 interactionScore (evaluateInteractionScore) — pondere separată în draftPower (0 dacă nu prezice rezultatul). */
    interactionWeight: 0,
    /**
     * §3.2 phasePowerScore = 5 + phasePowerScale × Σ w_f × edge_f / Σ w_f, cu w_f = phaseChampionWeights și
     * edge_f = puterea campionilor noștri pe faza f − a adversarului pe rol (media ligii pe rol, dacă rolul lui e liber).
     */
    phasePowerScale: 4,
    /**
     * §8.3 executionDifficultyPenalty relativ la jucător: capacitatea lui (dificultatea medie playerScaling pe care o
     * duce fără penalizare) = 3.8 + (percentila mechanics în ligă − 0.5) × 2 × executionCapacitySpread.
     * Jucătorul median duce 3.8 (pragul vechi), cel mai bun 3.8 + spread, cel mai slab 3.8 − spread.
     */
    executionCapacitySpread: 0.7,
    /**
     * Ponderile din draftPower schimbate de aliniere (restul sunt în formula din draftEvaluator).
     * §8.3: phasePower 0.12 → 0.20; damageBalance 0.04 → 0.02 (penaliza compozițiile AP-heavy, care sunt de fapt
     * mai puternice); roleCoverageScore a ieșit (identic la ambele echipe).
     */
    weights: { meta: 0.04, choiceFit: 0.18, counter: 0.08, phasePower: 0.2, damageBalance: 0.02 },
    /**
     * NEXT_STEPS 6b: ponderea attributeMatchupScore (efectul antiTank / antiCC / poke vs sustain / globalPressure,
     * calculat cu funcțiile simulării), luată proporțional din componentele pozitive (suma lor: positiveWeightSum).
     * Grila {0.05, 0.10, 0.15} × contextualDraftScale {1, 0.5}, media pe 3 seed-uri: 0.15 / 0.5 → corelația 0.175
     * (main 0.172), „nivel egal” 58.4% (main 56.7%); fără aliniere 0.139 / 54.7%.
     */
    attributeMatchupWeight: 0.15,
    positiveWeightSum: 1.19,
    /** attributeMatchupScore = 5 + atât × avantajul din atribute (unități de fază), limitat la 0–10. */
    attributeMatchupScale: 2,
  },

  // PLAYTEST_1_FIXES §6 — damage-ul pe faze (teamDamage.ts): eticheta „Low damage” (pasul 1), nevoia din draft (pasul 2),
  // termenul din simulare (pasul 3).
  teamDamage: {
    /** Damage de bază = max(burst, sustained, poke) × 2 + atât × suma celorlalte două. */
    restDamageShare: 0.25,
    /** Fără niciun offer de damage pe rol. */
    roleFallback: { top: 1, jungle: 1, mid: 2, adc: 3, support: 1 } as Record<"top" | "jungle" | "mid" | "adc" | "support", number>,
    /** Multiplicatorul fazei: 1 + atât × (scaling[faza].power − media rolului). */
    phasePowerWeight: 0.08,
    /** Early: + atât × earlyPrio, − scalingEarlyPenalty × scaling (offers, 1–5). */
    earlyPrioWeight: 0.06,
    scalingEarlyPenalty: 0.1,
    /** Mid: − atât × scaling (un hyper carry nu e încă la vârf). */
    scalingMidPenalty: 0.03,
    /** Late: + atât × scaling, − earlyPrioLatePenalty × earlyPrio. */
    scalingWeight: 0.06,
    earlyPrioLatePenalty: 0.04,
    phaseFactorMin: 0.5,
    phaseFactorMax: 1.5,
    /**
     * „Low damage” pe fază: damage-ul echipei sub prag (aprobat 8 dec, după datele de damage). Pe compozițiile AI
     * (3 seed-uri × 600): „Low damage” pe oricare fază în 8,2–10,5% (medie 9,5%).
     */
    lowDamageThreshold: { early: 25, mid: 26, late: 22.5 } as Record<"early" | "mid" | "late", number>,
    /**
     * Pasul 2 (draft, pick-urile 4–5, `getCompCompletenessGate`): (deficitul cu un campion mediu pe rol − deficitul cu
     * candidatul), Σ pe faze, × atât; plafonat la ± draftNeedCap (bucket-ul comp). 2 / 6 aprobat 8 dec (pasul 3), cu
     * efectul din simulare: „Low damage” 10,6% (0) → 7,8% (1 / 5) → 6,3% (2 / 6) → 4,7% (3 / 10) din compozițiile AI,
     * fără cost măsurabil în draftPower (6,120–6,123).
     */
    draftNeedWeight: 2,
    draftNeedCap: 6,
    /**
     * Pasul 3 (simulare), doar pe fazele cu „Low damage” în draft: totalul fazei − atât × (simDamageThreshold − damage-ul
     * cu max(bază, fază) pe campion, getSimTeamDamage), plafonat la damagePhaseCap. Fără dubla penalizare: curba de
     * scaling (deja în puterea pe faze a campionilor) poate doar ridica damage-ul din simulare. Aprobat 8 dec (varianta A):
     * activ la ~4,6% din echipe; la nivel egal, compozițiile cu termenul activ 57,5% → 46,3%, „Low damage” 50,0% → 43,6%.
     */
    damagePhaseScale: 1,
    simDamageThreshold: { early: 28, mid: 28, late: 27 } as Record<"early" | "mid" | "late", number>,
    damagePhaseCap: 4,
    /** §6.3.3 — în nota din pilonul Composition, campionii cu damage de bază până la atât sunt „fără damage”. */
    lowDamageChampionMax: 4,
  },
} as const;
