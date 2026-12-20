(() => {
  const get = name => document.getElementById('grain-' + name);
  if (!get('card')) return;
  const file = get('file'), play = get('play');
  const hz = get('hz'), slider = get('slide'), status = get('status');
  const canvas = get('scope'), pen = canvas.getContext('2d');
  const tau = 2 * Math.PI, orbit = 3.2, spacing = .46;
  const duration = get('duration');
  let ctx, source, bands, worker, run, animation, request = 0;
  let waveform = new Float32Array(512), periodic;
  let turn = null, sending = false;
  const send = get('send'), message = get('message');

  // Zero is an idle setting, never an oscillator or dish frequency.
  const hasPitch = () => hz.validity.valid && hz.valueAsNumber >= 5;

  let result = '';

  // The button always shows; the line under it says what is missing, if anything.
  function showTurn() {
    get('live').hidden = false;
    get('stop').hidden = !turn?.driving;
    const f = hz.valueAsNumber;
    const inRange = turn && hasPitch() && f >= turn.limits.freq_min && f <= turn.limits.freq_max;
    send.disabled = sending || !bands || !turn?.enabled || !inRange;
    const hint = !turn ? 'The dish is offline right now.' :
      !turn.enabled ? 'The dish isn’t ready for sounds right now.' :
      !bands ? 'Choose a sound above to play it on the dish.' :
      !inRange ? 'Set pitch to ' + turn.limits.freq_min + '–' + turn.limits.freq_max + ' Hz for the dish.' :
      turn.driving ? 'Ready. Press Play on dish.' : 'Ready. Press Play on dish and it takes your turn for you.';
    const text = result || hint;
    if (message.textContent !== text) message.textContent = text;
  }

  function clearResult() {
    if (!sending) result = '';
  }

  get('card').addEventListener('dish-turn', event => {
    const next = event.detail;
    if (!next || turn?.enabled !== next.enabled || (turn.driving && !next.driving)) clearResult();
    turn = next;
    showTurn();
  });

  function dishCommand(command) {
    sending = true;
    const say = text => { result = text; showTurn(); };
    say('Sending…');
    const done = text => { sending = false; say(text); };
    get('card').dispatchEvent(new CustomEvent('dish-command', {detail:{command, done, wait:say}}));
  }

  send.onclick = () => {
    if (!turn?.enabled || !bands || send.disabled) return;
    // Preserve both phase and magnitude. The Finder normalizes the reconstructed cycle.
    const bytes = new Uint8Array(64 * 8);
    const view = new DataView(bytes.buffer);
    // The dish gets the sound's mirror (its loudness, then upside down), as the
    // Finder's own "mirror" sound: its first harmonic leads, so the water is driven.
    const wave = bands.mirror || bands;
    for (let k = 1; k <= 64; k++) {
      view.setFloat32((k - 1) * 8, wave.real[k], true);
      view.setFloat32((k - 1) * 8 + 4, wave.imag[k], true);
    }
    dishCommand({type:'fractal', freq:hz.valueAsNumber, wave:btoa(String.fromCharCode(...bytes))});
  };
  get('stop').onclick = () => dishCommand({type:'stop'});

  function draw(time = 0, samples = waveform) {
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.strokeStyle = '#414975';
    pen.lineWidth = 2;
    pen.beginPath();
    pen.arc(148, 152, 103, 0, tau);
    pen.stroke();
    pen.beginPath();
    pen.moveTo(302, 152);
    pen.lineTo(692, 152);
    pen.stroke();
    pen.strokeStyle = bands ? '#8ae3de' : '#657095';
    pen.lineWidth = 3;
    for (const ring of [true, false]) {
      pen.beginPath();
      for (let i = 0; i <= 1536; i++) {
        const phase = i / 1536;
        const sample = samples[Math.floor(phase * (ring ? 1 : 3) * 512) % samples.length];
        const radius = 103 + 35 * sample;
        const x = ring ? 148 + radius * Math.sin(tau * phase) : 302 + 390 * phase;
        const y = ring ? 152 - radius * Math.cos(tau * phase) : 152 - 105 * sample;
        if (i) pen.lineTo(x,y);
        else pen.moveTo(x,y);
      }
      pen.stroke();
    }
    if (!bands) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const progress = run?.build ? Math.min(1, time / run.length) : 0;
    pen.fillStyle = '#ff8dcc';
    for (let i = 0; i <= 8; i++) {
      const lag = spacing * i;
      if (i && time < run?.length * .1 + lag) continue;
      const angle = tau * ((reduced ? 0 : time) - lag) / orbit;
      pen.globalAlpha = i ? Math.min(1, Math.max(0, (progress - .1 - lag / run.length) / .19)) * .83 ** i : 1;
      pen.beginPath();
      pen.arc(148 + 137 * Math.sin(angle), 152 - 137 * Math.cos(angle), i ? 5 : 8, 0, tau);
      pen.fill();
      if (!run?.build) break;
    }
    pen.globalAlpha = 1;
  }

  function tune() {
    clearResult();
    showTurn();
    const f = hz.valueAsNumber;
    const valid = hasPitch();
    get('period').textContent = valid ? (1000 / f).toFixed(2) + ' ms per cycle' : 'Enter 5–500 Hz';
    if (hz.validity.valid) slider.value = f;
    if (run && f === 0) stop();
    if (!run) play.disabled = !bands || !valid;
    if (!valid && run) return;
    if (!bands) return;
    const limit = valid ? Math.min(64, Math.floor(.47 * ctx.sampleRate / f)) : 64;
    const real = bands.real.slice(0, limit + 1), imag = bands.imag.slice(0, limit + 1);
    waveform.fill(0);
    for (let j = 0; j < 512; j++) {
      for (let k = 1; k <= limit; k++) {
        const angle = tau * j * k / 512;
        waveform[j] += real[k] * Math.cos(angle) + imag[k] * Math.sin(angle);
      }
    }
    const peak = Math.max(...waveform.map(Math.abs));
    for (let i = 0; i < 512; i++) waveform[i] /= peak;
    periodic = ctx.createPeriodicWave(real, imag);
    if (run) {
      run.tone.setPeriodicWave(periodic);
      run.tone.frequency.setTargetAtTime(f, ctx.currentTime, .02);
    }
    draw();
  }
  slider.oninput = () => { hz.value = slider.value; tune(); };
  hz.oninput = tune;
  hz.onchange = () => {
    if (!hz.value || !hz.validity.valid) hz.value = slider.value;
    tune();
  };

  function stop() {
    cancelAnimationFrame(animation);
    if (run) {
      const {bus, voices} = run;
      clearTimeout(run.timer);
      bus.gain.setTargetAtTime(0, ctx.currentTime, .012);
      for (const voice of voices) voice.stop(ctx.currentTime + .08);
      setTimeout(() => bus.disconnect(), 130);
      run = null;
    }
    duration.disabled = false;
    play.textContent = 'Play';
    play.disabled = !bands || !hasPitch();
    if (bands) status.textContent = 'Ready · 4 grain sizes · up to 64 harmonics';
    draw();
  }

  async function decode(clip, id) {
    const data = await clip.arrayBuffer();
    try {
      return await ctx.decodeAudioData(data.slice(0));
    } catch (error) {
      if (id !== request || !/\.(m4a|mp4)$/i.test(clip.name)) throw error;
    }
    // Some browsers play AAC but lack Apple Lossless support.
    const result = await new Promise((resolve, reject) => {
      const decoder = new Worker('alac-worker.js');
      worker = decoder;
      const timeout = setTimeout(() => finish(null), 30000);
      function finish(value) {
        clearTimeout(timeout);
        decoder.terminate();
        if (value) resolve(value);
        else reject(new Error('Unsupported M4A'));
      }
      decoder.onmessage = event => finish(event.data);
      decoder.onerror = () => finish(null);
      decoder.postMessage(data, [data]);
    });
    const {samples, channelsPerFrame: channels, sampleRate} = result;
    const audio = ctx.createBuffer(channels, samples.length / channels, sampleRate);
    for (let c = 0; c < channels; c++) {
      const channel = audio.getChannelData(c);
      for (let i = 0; i < channel.length; i++) channel[i] = samples[i * channels + c];
    }
    return audio;
  }

  file.onchange = async () => {
    const clip = file.files[0];
    if (!clip) return;
    const id = ++request;
    worker?.terminate();
    bands = source = null;
    clearResult();
    showTurn();
    waveform.fill(0);
    stop();
    status.textContent = 'Reading ' + clip.name + '…';
    try {
      ctx ??= new (window.AudioContext || window.webkitAudioContext)();
      const buffer = await decode(clip, id);
      if (request !== id) return;
      if (!hz.value || !hz.validity.valid) hz.value = slider.value;
      const samples = new Float32Array(buffer.length);
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        const channel = buffer.getChannelData(c);
        for (let i = 0; i < samples.length; i++) samples[i] += channel[i] / buffer.numberOfChannels;
      }
      if (!samples.some(value => value !== 0)) samples.set(buffer.getChannelData(0));
      source = buffer;
      status.textContent = 'Averaging overlapping grains…';
      worker = new Worker('grain-worker.js?v=mirror');
      worker.onmessage = event => {
        if (id !== request) return;
        worker.terminate();
        bands = event.data;
        if (!bands) { status.textContent = 'No audible signal. Choose another recording.'; return; }
        tune();
        stop();
      };
      worker.onerror = () => {
        if (request === id) status.textContent = 'Analysis failed. Reload and try again.';
      };
      worker.postMessage({samples, rate: buffer.sampleRate}, [samples.buffer]);
    } catch {
      if (request === id) status.textContent = 'Could not read this recording. Try a WAV or MP3.';
    }
  };

  function build(start, length) {
    const {bus, voices} = run;
    const at = fraction => start + length * fraction;
    // A clean opening, then eight taps of the same recording around the orbit.
    const original = ctx.createBufferSource(), dry = ctx.createGain();
    original.buffer = source;
    original.loop = source.duration < length;
    dry.gain.setValueAtTime(.56, at(.25));
    dry.gain.linearRampToValueAtTime(0, at(.83));
    original.connect(dry).connect(bus);
    original.start(start);
    original.stop(at(.84));
    voices.add(original);
    for (let i = 1; i <= 8; i++) {
      const delay = ctx.createDelay(4), pan = ctx.createStereoPanner(), tap = ctx.createGain();
      const lag = spacing * i, level = .27 * .81 ** (i - 1);
      delay.delayTime.value = lag;
      pan.pan.value = .86 * Math.sin(tau * lag / orbit);
      tap.gain.setValueAtTime(0, at(.10) + lag);
      tap.gain.linearRampToValueAtTime(level, at(.29) + lag);
      tap.gain.setValueAtTime(level, at(.67));
      tap.gain.linearRampToValueAtTime(0, at(.94));
      original.connect(delay).connect(pan).connect(tap).connect(bus);
    }

    // Each finer layer scans the whole file twice as often. Schedule ahead
    // in batches so full-length recordings don't allocate every grain at once.
    const curve = Float32Array.from({length:128}, (_, i) => Math.sin(Math.PI * i / 127) ** 2);
    const layers = Array.from({length:4}, (_, i) => {
      const gain = ctx.createGain(), begin = at(.29 + i * .105), end = at(.86 + i * .04);
      gain.gain.setValueAtTime(0, begin);
      gain.gain.linearRampToValueAtTime(.24, begin + length * .15);
      gain.gain.linearRampToValueAtTime(0, end);
      gain.connect(bus);
      return {gain, begin, end, next:begin, size:1.28 / 2 ** i, scans:2 ** i};
    });
    function schedule() {
      const now = ctx.currentTime;
      for (const layer of layers) {
        const {gain, begin, end, size, scans} = layer;
        while (layer.next < Math.min(end, now + 2)) {
          const t = layer.next;
          layer.next += size / 2;
          if (t < now) continue;
          const position = ((t - begin) / (end - begin) * scans) % 1;
          const grain = ctx.createBufferSource(), envelope = ctx.createGain();
          grain.buffer = source;
          grain.loop = source.duration < size;
          envelope.gain.setValueCurveAtTime(curve, t, size);
          grain.connect(envelope).connect(gain);
          voices.add(grain);
          grain.onended = () => voices.delete(grain);
          grain.start(t, position * Math.max(0, source.duration - size), size);
        }
      }
      if (layers.some(layer => layer.next < layer.end)) run.timer = setTimeout(schedule, 250);
    }
    schedule();
  }

  function animate() {
    if (!run) return;
    const t = Math.max(0, ctx.currentTime - run.start);
    if (run.build && t < run.length) {
      const progress = t / run.length;
      run.meter.getFloatTimeDomainData(run.samples);
      const period = Math.min(run.samples.length / 3, ctx.sampleRate / run.tone.frequency.value);
      const first = run.samples.length - Math.ceil(3 * period);
      const trace = Float32Array.from({length:1536}, (_, i) =>
        Math.max(-1, Math.min(1, run.samples[first + Math.floor(i * period / 512)] * 3.3)));
      draw(t, trace);
      const phase = progress < .1 ? 'Original recording' : progress < .29 ? 'Circling echoes' :
        progress < .52 ? 'Overlapping grains' : 'Grains + sustained tone';
      status.textContent = phase + ' · ' + Math.floor(t) + ' / ' + Math.round(run.length) + ' s';
    } else {
      draw(t);
      status.textContent = 'Sustained tone · local playback';
    }
    animation = requestAnimationFrame(animate);
  }

  async function start() {
    if (run) { stop(); return; }
    if (!bands || !hasPitch()) return;
    tune();
    const id = request;
    play.disabled = true;
    try {
      await ctx.resume();
      if (id !== request || !hasPitch() || run) return;
      const bus = ctx.createGain(), tone = ctx.createOscillator(), gain = ctx.createGain();
      const meter = ctx.createAnalyser();
      meter.fftSize = 32768;
      bus.connect(meter).connect(ctx.destination);
      // The final delay must finish fading in before 67% of the build.
      const length = duration.value === 'full' ? Math.max(10, source.duration) : Number(duration.value);
      const transition = length > 0;
      const start = ctx.currentTime + (transition ? .18 : .05);
      duration.disabled = true;
      run = {start, bus, tone, meter, length, voices:new Set([tone]), build:transition, samples:new Float32Array(meter.fftSize)};
      tone.setPeriodicWave(periodic);
      tone.frequency.value = +hz.value;
      tone.connect(gain).connect(bus);
      const onset = start + (transition ? length * .52 : 0);
      gain.gain.setValueAtTime(0, onset);
      if (transition) gain.gain.linearRampToValueAtTime(.16, start + length * .78);
      gain.gain.linearRampToValueAtTime(.22, start + (transition ? length : .04));
      tone.start(onset);
      if (transition) build(start, length);
      play.disabled = false;
      play.textContent = 'Stop';
      animate();
    } catch {
      if (id === request) { stop(); status.textContent = 'Playback unavailable. Try again.'; }
    }
  }
  play.onclick = start;
  window.addEventListener('pagehide', stop);
  tune();
  stop();
})();
