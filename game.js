(() => {
  "use strict";

  // ==================== ASSET CONSTANTS (EXACT REPO PATHS) ====================
  const TOPPING_ASSETS = {
    chicken: "assets/chicken.png",
    tomato: "assets/tomato.png",
    lettuce: "assets/lettuce.png",
    onion: "assets/onion.png",
  };

  const SAUCE_DROP_ASSET = "assets/sauce-drop.png";

  const TOPPING_LABELS = {
    chicken: "Chicken",
    tomato: "Tomato",
    lettuce: "Lettuce",
    onion: "Onion",
  };

  const SAUCE_LABELS = {
    garlic: "Garlic Sauce",
    mustard: "Creamy Yellow Sauce",
  };

  const GREETINGS = [
    "Good afternoon!",
    "One fresh wrap!",
    "Extra tasty please!",
    "I'm starving!",
    "Make it snappy!",
    "Chief, hook me up!",
  ];

  // Relative sprite sizes on the flatbread (percentage of flatbread width)
  const TOPPING_SIZE = {
    chicken: 30,
    tomato: 23,
    lettuce: 31,
    onion: 22,
  };

  const BASE_PRICE = 1500;
  const MAX_TIP = 500;
  const MIN_SAUCE_DROPS = 3; // Small drag required to count as sauced
  const PATIENCE_DURATION_MS = 45000;
  const DROP_MIN_SPACING_PX = 12;

  // ==================== STATE ====================
  const state = {
    started: false,
    muted: false,
    money: 0,
    served: 0,
    busy: false, // True during walk-in, celebrate, or walk-out
    rolled: false,
    selectedSauce: null, // 'garlic' | 'mustard' | null
    isSqueezing: false,
    lastDropPos: null,
    currentOrder: null,
    toppings: {
      chicken: 0,
      tomato: 0,
      lettuce: 0,
      onion: 0,
    },
    sauces: {
      garlic: 0,
      mustard: 0,
    },
    patience: 1, // 1.0 -> 0.0
    patienceTimerId: null,
    lastTickTime: 0,
    toastTimeoutId: null,
  };

  // ==================== DOM ELEMENTS ====================
  const el = {
    money: document.getElementById("hud-money"),
    moneyWrap: document.getElementById("hud-money-wrap"),
    orders: document.getElementById("hud-orders"),
    patienceFill: document.getElementById("patience-fill"),
    btnMute: document.getElementById("btn-mute"),
    muteIcon: document.getElementById("mute-icon"),

    customerActor: document.getElementById("customer-actor"),
    speechBubble: document.getElementById("speech-bubble"),
    bubbleGreeting: document.getElementById("bubble-greeting"),
    bubbleOrder: document.getElementById("bubble-order"),
    bubbleChips: document.getElementById("bubble-chips"),
    popupLayer: document.getElementById("popup-layer"),
    feedbackToast: document.getElementById("feedback-toast"),

    flatbreadStage: document.getElementById("flatbread-stage"),
    toppingsLayer: document.getElementById("toppings-layer"),
    sauceLayer: document.getElementById("sauce-layer"),
    drizzleOverlay: document.getElementById("sauce-drizzle-overlay"),
    squeezeHint: document.getElementById("squeeze-hint"),
    rolledWrap: document.getElementById("rolled-wrap"),

    btnTrash: document.getElementById("btn-trash"),
    btnRoll: document.getElementById("btn-roll"),
    btnServe: document.getElementById("btn-serve"),

    trayBtns: document.querySelectorAll(".tray-btn"),
    bottleBtns: document.querySelectorAll(".bottle-btn"),

    startOverlay: document.getElementById("start-overlay"),
    btnStart: document.getElementById("btn-start"),

    counts: {
      chicken: document.getElementById("count-chicken"),
      tomato: document.getElementById("count-tomato"),
      lettuce: document.getElementById("count-lettuce"),
      onion: document.getElementById("count-onion"),
      garlic: document.getElementById("count-garlic"),
      mustard: document.getElementById("count-mustard"),
    },
    chips: {
      chicken: document.querySelector('[data-chip="chicken"]'),
      tomato: document.querySelector('[data-chip="tomato"]'),
      lettuce: document.querySelector('[data-chip="lettuce"]'),
      onion: document.querySelector('[data-chip="onion"]'),
      garlic: document.querySelector('[data-chip="garlic"]'),
      mustard: document.querySelector('[data-chip="mustard"]'),
    },
  };

  // ==================== LIGHTWEIGHT WEB AUDIO SYNTH ====================
  let audioCtx = null;

  function ensureAudio() {
    if (state.muted) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = "sine", gainVal = 0.08, endFreq = null) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  const sfx = {
    stamp: () => playTone(320 + Math.random() * 140, 0.08, "triangle", 0.09, 170),
    squeeze: () => playTone(460 + Math.random() * 120, 0.05, "sine", 0.04, 240),
    bottle: () => playTone(520, 0.09, "triangle", 0.07, 680),
    roll: () => {
      playTone(220, 0.14, "triangle", 0.07, 360);
      setTimeout(() => playTone(340, 0.16, "triangle", 0.06, 480), 90);
    },
    trash: () => playTone(200, 0.14, "sawtooth", 0.045, 95),
    win: () => {
      playTone(523.25, 0.11, "triangle", 0.1);
      setTimeout(() => playTone(659.25, 0.12, "triangle", 0.1), 95);
      setTimeout(() => playTone(783.99, 0.22, "triangle", 0.11), 190);
    },
    wrong: () => {
      playTone(240, 0.16, "sawtooth", 0.055, 190);
      setTimeout(() => playTone(185, 0.22, "sawtooth", 0.055, 140), 150);
    },
    arrive: () => {
      playTone(440, 0.08, "sine", 0.06);
      setTimeout(() => playTone(587, 0.12, "sine", 0.06), 75);
    },
  };

  // ==================== HELPERS ====================
  function formatNaira(amount) {
    return `₦${amount.toLocaleString("en-NG")}`;
  }

  function joinList(items) {
    if (items.length === 0) return "";
    if (items.length === 1) return items[0];
    if (items.length === 2) return `${items[0]} & ${items[1]}`;
    return `${items.slice(0, -1).join(", ")} & ${items[items.length - 1]}`;
  }

  function showToast(message, variant = "error", durationMs = 2600) {
    if (state.toastTimeoutId) clearTimeout(state.toastTimeoutId);
    el.feedbackToast.textContent = message;
    el.feedbackToast.className = "feedback-toast";
    if (variant === "warn") el.feedbackToast.classList.add("is-warn");
    if (variant === "ok") el.feedbackToast.classList.add("is-ok");

    state.toastTimeoutId = setTimeout(() => {
      el.feedbackToast.classList.add("is-hidden");
    }, durationMs);
  }

  function spawnPopup(text, extraClass = "") {
    const div = document.createElement("div");
    div.className = `score-popup ${extraClass}`.trim();
    div.textContent = text;
    el.popupLayer.appendChild(div);
    setTimeout(() => div.remove(), 1300);
  }

  function pulseChip(key) {
    const chip = el.chips[key];
    if (!chip) return;
    chip.classList.remove("pop");
    void chip.offsetWidth;
    chip.classList.add("pop");
    setTimeout(() => chip.classList.remove("pop"), 180);
  }

  function updateCountUI() {
    for (const key of ["chicken", "tomato", "lettuce", "onion"]) {
      const val = state.toppings[key];
      el.counts[key].textContent = val;
      el.chips[key].classList.toggle("has-items", val > 0);
    }
    for (const key of ["garlic", "mustard"]) {
      const val = state.sauces[key];
      el.counts[key].textContent = val;
      el.chips[key].classList.toggle("has-items", val >= MIN_SAUCE_DROPS);
    }

    // Update drizzle overlay subtly once a sauce is generously squeezed
    const hasGarlic = state.sauces.garlic >= 4;
    const hasMustard = state.sauces.mustard >= 4;
    el.drizzleOverlay.classList.remove("is-visible", "tint-garlic", "tint-mustard");
    if (hasMustard && state.sauces.mustard >= state.sauces.garlic) {
      el.drizzleOverlay.classList.add("is-visible", "tint-mustard");
    } else if (hasGarlic) {
      el.drizzleOverlay.classList.add("is-visible", "tint-garlic");
    }

    // Highlight serve button when rolled
    el.btnServe.classList.toggle("ready-glow", state.rolled);
  }

  function updateHud() {
    el.money.textContent = formatNaira(state.money);
    el.orders.textContent = String(state.served);
  }

  // ==================== ORDER GENERATOR ====================
  function generateOrder() {
    const optionalVeggies = ["tomato", "lettuce", "onion"];
    // Shuffle veggies
    for (let i = optionalVeggies.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [optionalVeggies[i], optionalVeggies[j]] = [optionalVeggies[j], optionalVeggies[i]];
    }
    // Always include 1 to 3 veggies
    const veggieCount = 1 + Math.floor(Math.random() * 3);
    const veggies = optionalVeggies.slice(0, veggieCount);

    // Sauces: garlic (45%), yellow creamy (40%), or both (15%)
    const roll = Math.random();
    let sauces;
    if (roll < 0.45) sauces = ["garlic"];
    else if (roll < 0.85) sauces = ["mustard"];
    else sauces = ["garlic", "mustard"];

    const requiredToppings = ["chicken", ...veggies];
    const descParts = [...veggies.map((v) => TOPPING_LABELS[v]), ...sauces.map((s) => SAUCE_LABELS[s])];

    return {
      toppings: requiredToppings,
      sauces,
      greeting: GREETINGS[Math.floor(Math.random() * GREETINGS.length)],
      text: `1 Chicken Shawarma with ${joinList(descParts)}`,
    };
  }

  function renderOrderBubble(order) {
    el.bubbleGreeting.textContent = order.greeting;
    el.bubbleOrder.textContent = `"${order.text}"`;
    el.bubbleChips.innerHTML = "";

    for (const t of order.toppings) {
      const span = document.createElement("span");
      span.className = "order-chip";
      span.textContent = TOPPING_LABELS[t];
      el.bubbleChips.appendChild(span);
    }
    for (const s of order.sauces) {
      const span = document.createElement("span");
      span.className = "order-chip chip-sauce";
      span.textContent = s === "garlic" ? "Garlic" : "Creamy Yellow";
      el.bubbleChips.appendChild(span);
    }

    el.speechBubble.classList.remove("is-hidden");
  }

  // ==================== PATIENCE TIMER ====================
  function stopPatienceTimer() {
    if (state.patienceTimerId) {
      clearInterval(state.patienceTimerId);
      state.patienceTimerId = null;
    }
  }

  function renderPatienceBar() {
    const pct = Math.max(0, Math.min(100, state.patience * 100));
    el.patienceFill.style.width = `${pct}%`;
    el.patienceFill.classList.toggle("is-mid", pct <= 55 && pct > 25);
    el.patienceFill.classList.toggle("is-low", pct <= 25);
  }

  function startPatienceTimer() {
    stopPatienceTimer();
    state.patience = 1;
    state.lastTickTime = performance.now();
    renderPatienceBar();

    // Slightly faster patience as orders served grows, floored at 26s
    const durationMs = Math.max(26000, PATIENCE_DURATION_MS - state.served * 1500);

    state.patienceTimerId = setInterval(() => {
      if (state.busy || !state.started) return;
      const now = performance.now();
      const dt = now - state.lastTickTime;
      state.lastTickTime = now;
      state.patience = Math.max(0, state.patience - dt / durationMs);
      renderPatienceBar();

      if (state.patience <= 0) {
        handleCustomerTimeout();
      }
    }, 100);
  }

  // ==================== CUSTOMER ANIMATION FLOW ====================
  function setCustomerAnim(cls) {
    el.customerActor.className = "customer-actor";
    void el.customerActor.offsetWidth;
    if (cls) el.customerActor.classList.add(cls);
  }

  function spawnNextCustomer() {
    state.busy = true;
    stopPatienceTimer();
    el.speechBubble.classList.add("is-hidden");

    const order = generateOrder();
    state.currentOrder = order;

    setCustomerAnim("walk-in");
    sfx.arrive();

    setTimeout(() => {
      setCustomerAnim("is-idle");
      renderOrderBubble(order);
      state.busy = false;
      startPatienceTimer();
    }, 860);
  }

  function handleCustomerTimeout() {
    stopPatienceTimer();
    state.busy = true;
    sfx.wrong();
    setCustomerAnim("sad");
    el.speechBubble.classList.add("is-hidden");
    showToast("Customer left — too slow!", "error", 2400);

    setTimeout(() => {
      setCustomerAnim("walk-out");
      resetBoard(false);
      setTimeout(() => {
        spawnNextCustomer();
      }, 680);
    }, 750);
  }

  // ==================== PREP TABLE ACTIONS ====================
  function resetBoard(playSound = true) {
    state.rolled = false;
    state.isSqueezing = false;
    state.lastDropPos = null;
    state.toppings = { chicken: 0, tomato: 0, lettuce: 0, onion: 0 };
    state.sauces = { garlic: 0, mustard: 0 };

    el.toppingsLayer.innerHTML = "";
    el.sauceLayer.innerHTML = "";
    el.flatbreadStage.classList.remove("is-rolling");
    el.rolledWrap.classList.add("is-hidden");
    el.btnRoll.innerHTML = `<span class="btn-icon">🌯</span><span>Roll Shawarma</span>`;

    updateCountUI();
    if (playSound) sfx.trash();
  }

  function selectSauce(sauceKey) {
    if (state.busy || state.rolled) return;
    if (state.selectedSauce === sauceKey) {
      state.selectedSauce = null;
    } else {
      state.selectedSauce = sauceKey;
      sfx.bottle();
    }

    el.bottleBtns.forEach((btn) => {
      btn.classList.toggle("is-selected", btn.dataset.sauce === state.selectedSauce);
    });
    el.flatbreadStage.classList.toggle("sauce-mode", Boolean(state.selectedSauce));
    el.squeezeHint.classList.toggle("is-hidden", !state.selectedSauce);
  }

  function clearSauceSelection() {
    state.selectedSauce = null;
    state.isSqueezing = false;
    state.lastDropPos = null;
    el.bottleBtns.forEach((btn) => btn.classList.remove("is-selected"));
    el.flatbreadStage.classList.remove("sauce-mode");
    el.squeezeHint.classList.add("is-hidden");
  }

  function stampTopping(ingredient) {
    if (!state.started || state.busy) return;
    if (state.rolled) {
      showToast("Already rolled! Serve or Clear to edit.", "warn", 1800);
      return;
    }

    // Random coordinate inside the circular flatbread (safe inner radius)
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.sqrt(Math.random()) * 31; // % from center
    const x = 50 + Math.cos(angle) * radius;
    const y = 50 + Math.sin(angle) * radius;
    const rot = Math.round(Math.random() * 360 - 180);

    const img = document.createElement("img");
    img.src = TOPPING_ASSETS[ingredient];
    img.alt = "";
    img.draggable = false;
    img.className = "stamped-topping";
    img.style.width = `${TOPPING_SIZE[ingredient]}%`;
    img.style.height = `${TOPPING_SIZE[ingredient]}%`;
    img.style.left = `${x.toFixed(1)}%`;
    img.style.top = `${y.toFixed(1)}%`;
    img.style.setProperty("--rot", `${rot}deg`);
    img.style.transform = `translate(-50%, -50%) rotate(${rot}deg)`;

    el.toppingsLayer.appendChild(img);

    state.toppings[ingredient] += 1;
    updateCountUI();
    pulseChip(ingredient);
    sfx.stamp();
  }

  function stampSauceDropAt(clientX, clientY) {
    if (!state.selectedSauce || state.rolled || state.busy) return;

    const rect = el.flatbreadStage.getBoundingClientRect();
    const relX = clientX - rect.left;
    const relY = clientY - rect.top;
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const maxR = Math.min(rect.width, rect.height) * 0.41;

    // Only stamp droplets inside the flatbread circle
    const distFromCenter = Math.hypot(relX - cx, relY - cy);
    if (distFromCenter > maxR) return;

    if (state.lastDropPos) {
      const stepDist = Math.hypot(relX - state.lastDropPos.x, relY - state.lastDropPos.y);
      if (stepDist < DROP_MIN_SPACING_PX) return;
    }

    state.lastDropPos = { x: relX, y: relY };

    const pctX = (relX / rect.width) * 100;
    const pctY = (relY / rect.height) * 100;
    const rot = Math.round(Math.random() * 360);
    const size = 20 + Math.round(Math.random() * 10);

    const drop = document.createElement("img");
    drop.src = SAUCE_DROP_ASSET;
    drop.alt = "";
    drop.draggable = false;
    drop.className = `stamped-drop sauce-${state.selectedSauce}`;
    drop.style.width = `${size}px`;
    drop.style.height = `${size}px`;
    drop.style.left = `${pctX.toFixed(1)}%`;
    drop.style.top = `${pctY.toFixed(1)}%`;
    drop.style.setProperty("--rot", `${rot}deg`);

    el.sauceLayer.appendChild(drop);

    const key = state.selectedSauce;
    state.sauces[key] += 1;
    el.squeezeHint.classList.add("is-hidden");
    updateCountUI();
    pulseChip(key);
    sfx.squeeze();
  }

  function toggleRollWrap() {
    if (!state.started || state.busy) return;

    if (!state.rolled) {
      const totalItems =
        state.toppings.chicken +
        state.toppings.tomato +
        state.toppings.lettuce +
        state.toppings.onion +
        state.sauces.garlic +
        state.sauces.mustard;

      if (totalItems === 0) {
        showToast("Add some fillings before rolling!", "warn", 1800);
        return;
      }

      clearSauceSelection();
      state.rolled = true;
      el.flatbreadStage.classList.add("is-rolling");
      setTimeout(() => {
        if (state.rolled) {
          el.rolledWrap.classList.remove("is-hidden");
        }
      }, 170);
      el.btnRoll.innerHTML = `<span class="btn-icon">↩</span><span>Unroll</span>`;
      sfx.roll();
      updateCountUI();
    } else {
      state.rolled = false;
      el.rolledWrap.classList.add("is-hidden");
      el.flatbreadStage.classList.remove("is-rolling");
      el.btnRoll.innerHTML = `<span class="btn-icon">🌯</span><span>Roll Shawarma</span>`;
      sfx.stamp();
      updateCountUI();
    }
  }

  // ==================== ORDER CHECKING & SERVING ====================
  function evaluateOrder() {
    const order = state.currentOrder;
    const missing = [];
    const extra = [];

    for (const key of ["chicken", "tomato", "lettuce", "onion"]) {
      const want = order.toppings.includes(key);
      const has = state.toppings[key] > 0;
      if (want && !has) missing.push(TOPPING_LABELS[key]);
      if (!want && has) extra.push(TOPPING_LABELS[key]);
    }

    for (const key of ["garlic", "mustard"]) {
      const want = order.sauces.includes(key);
      const has = state.sauces[key] >= MIN_SAUCE_DROPS;
      if (want && !has) missing.push(key === "garlic" ? "Garlic Sauce" : "Creamy Sauce");
      if (!want && has) extra.push(key === "garlic" ? "Garlic Sauce" : "Creamy Sauce");
    }

    return { ok: missing.length === 0 && extra.length === 0, missing, extra };
  }

  function handleServe() {
    if (!state.started || state.busy || !state.currentOrder) return;

    if (!state.rolled) {
      showToast("Roll the shawarma first!", "warn", 1800);
      el.btnRoll.classList.remove("pulse-hint");
      void el.btnRoll.offsetWidth;
      el.btnRoll.classList.add("pulse-hint");
      return;
    }

    const result = evaluateOrder();

    if (result.ok) {
      stopPatienceTimer();
      state.busy = true;
      sfx.win();

      // Calculate speed tip based on remaining patience
      const tip = Math.round((state.patience * MAX_TIP) / 50) * 50;
      const earned = BASE_PRICE + tip;
      state.money += earned;
      state.served += 1;
      updateHud();

      el.moneyWrap.classList.remove("pulse");
      void el.moneyWrap.offsetWidth;
      el.moneyWrap.classList.add("pulse");

      spawnPopup(`+${formatNaira(BASE_PRICE)}`);
      if (tip > 0) {
        setTimeout(() => spawnPopup(`+${formatNaira(tip)} Tip!`, "tip"), 220);
      }

      el.speechBubble.classList.add("is-hidden");
      showToast("Perfect shawarma! Thank you!", "ok", 1800);
      setCustomerAnim("happy");
      resetBoard(false);

      setTimeout(() => {
        setCustomerAnim("walk-out");
        setTimeout(() => spawnNextCustomer(), 680);
      }, 1050);
    } else {
      // Wrong order — show missing/extra, clear table, keep same customer waiting
      sfx.wrong();
      setCustomerAnim("sad");

      const parts = [];
      if (result.missing.length) parts.push(`Missing: ${result.missing.join(", ")}`);
      if (result.extra.length) parts.push(`Extra: ${result.extra.join(", ")}`);
      showToast(parts.join(" · "), "error", 3200);

      // Slight patience penalty for wrong wrap, then let player remake
      state.patience = Math.max(0.08, state.patience - 0.1);
      renderPatienceBar();
      resetBoard(false);

      setTimeout(() => {
        if (!state.busy) setCustomerAnim("is-idle");
      }, 920);
    }
  }

  // ==================== EVENT BINDINGS ====================
  el.trayBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      stampTopping(btn.dataset.ingredient);
    });
  });

  el.bottleBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      selectSauce(btn.dataset.sauce);
    });
  });

  // Drag-to-squeeze sauce pointer events with touch-action: none
  el.flatbreadStage.addEventListener("pointerdown", (e) => {
    if (!state.selectedSauce || state.rolled || state.busy) return;
    e.preventDefault();
    state.isSqueezing = true;
    state.lastDropPos = null;
    if (el.flatbreadStage.setPointerCapture) {
      try {
        el.flatbreadStage.setPointerCapture(e.pointerId);
      } catch (_) {}
    }
    stampSauceDropAt(e.clientX, e.clientY);
  });

  el.flatbreadStage.addEventListener("pointermove", (e) => {
    if (!state.isSqueezing || !state.selectedSauce) return;
    e.preventDefault();
    stampSauceDropAt(e.clientX, e.clientY);
  });

  const endSqueeze = () => {
    state.isSqueezing = false;
    state.lastDropPos = null;
  };
  el.flatbreadStage.addEventListener("pointerup", endSqueeze);
  el.flatbreadStage.addEventListener("pointercancel", endSqueeze);
  window.addEventListener("pointerup", endSqueeze);

  el.btnTrash.addEventListener("click", () => {
    if (!state.started || state.busy) return;
    clearSauceSelection();
    resetBoard(true);
    showToast("Table cleared!", "warn", 1200);
  });

  el.btnRoll.addEventListener("click", toggleRollWrap);
  el.btnServe.addEventListener("click", handleServe);

  el.btnMute.addEventListener("click", () => {
    state.muted = !state.muted;
    el.muteIcon.textContent = state.muted ? "🔇" : "🔊";
  });

  el.btnStart.addEventListener("click", () => {
    ensureAudio();
    state.started = true;
    el.startOverlay.classList.add("is-hidden");
    updateHud();
    updateCountUI();
    spawnNextCustomer();
  });

  // Prevent accidental drag/context menu on game images
  document.addEventListener("dragstart", (e) => e.preventDefault());
})();
