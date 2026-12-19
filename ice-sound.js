/* Âm thanh băng nứt khi bấm các nút kính băng — chỉ giao diện máy tính. */
(function () {
  const desktopQuery = window.matchMedia("(min-width: 769px)");
  const buttons = document.querySelectorAll("#sidebar > .ice-btn, #themeBtn");
  if (!buttons.length) return;

  let audioCtx = null;

  function isXmas() {
    return document.documentElement.getAttribute("data-xmas") === "1";
  }

  function getAudioContext() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function makeNoiseBuffer(ctx, seconds) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 1.8);
    }
    return buffer;
  }

  function playIceCrack() {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);

    const bursts = [
      { delay: 0, dur: 0.22, gain: 0.34, hp: 900 },
      { delay: 0.035, dur: 0.13, gain: 0.22, hp: 2600 },
      { delay: 0.075, dur: 0.11, gain: 0.18, hp: 3200 }
    ];

    bursts.forEach((b) => {
      const src = ctx.createBufferSource();
      src.buffer = makeNoiseBuffer(ctx, b.dur);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = b.hp;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1700 + Math.random() * 900;
      bp.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(b.gain, now + b.delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + b.delay + b.dur);
      src.connect(hp).connect(bp).connect(g).connect(master);
      src.start(now + b.delay);
    });

    const tinkles = [2300, 3200, 4300, 5600];
    tinkles.forEach((freq, i) => {
      const delay = 0.014 + i * 0.021;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq + Math.random() * 250;
      const g = ctx.createGain();
      const dur = 0.15 + i * 0.02;
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.exponentialRampToValueAtTime(0.045 / (i + 1), now + delay + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(g).connect(master);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    });
  }

  function isDisabled(el) {
    return el.disabled || el.getAttribute("aria-disabled") === "true" || el.classList.contains("disabled");
  }

  buttons.forEach((el) => {
    if (el.tagName === "A") {
      el.addEventListener("click", (e) => {
        if (!desktopQuery.matches || !isXmas()) return;
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (isDisabled(el)) return;
        const href = el.getAttribute("href");
        if (!href) return;
        e.preventDefault();
        playIceCrack();
        setTimeout(() => { window.location.href = href; }, 180);
      });
      return;
    }

    el.addEventListener("click", () => {
      if (!desktopQuery.matches || isDisabled(el)) return;
      if (el.id !== "themeBtn" && !isXmas()) return;
      playIceCrack();
    });
  });
})();
