(() => {
  const get = name => document.getElementById('grain-' + name);
  if (!get('card')) return;
  const file = get('file'), play = get('play'), echo = get('echo');
  const hz = get('hz'), slider = get('slide'), status = get('status');
  const canvas = get('scope'), pen = canvas.getContext('2d');
  const tau = 2 * Math.PI, buildTime = 16;
  let ctx, source, bands, worker, run, animation, request = 0;
  let waveform = new Float32Array(512), periodic;
  let turn = null, sending = false;
  const send = get('send'), message = get('message');

  // Zero is an idle setting, never an oscillator or dish frequency.
  const hasPitch = () => hz.validity.valid && hz.valueAsNumber >= 5;

  function showTurn() {
    get('live').hidden = !turn;
    if (!turn) return;
    const {freq_min, freq_max} = turn.limits;
    const f = hz.valueAsNumber;
    const inRange = hasPitch() && f >= freq_min && f <= freq_max;
    send.disabled = sending || !bands || !turn.enabled || !inRange;
    if (!turn.enabled) message.textContent = 'The bench needs the fractal tone update.';
    else if (!inRange) message.textContent = 'Set pitch to ' + freq_min + '–' + freq_max + ' Hz for the dish.';
    else if (!message.textContent) message.textContent = 'Only the pitch and harmonic pattern go to the dish. The Finder controls amplitude.';
  }

  get('card').addEventListener('dish-turn', event => {
    if (turn?.enabled !== event.detail?.enabled || !event.detail) message.textContent = '';
    turn = event.detail;
    showTurn();
  });

  function dishCommand(command) {
    sending = true;
    message.textContent = 'Sending…';
    showTurn();
    const done = text => {
      sending = false;
      message.textContent = text;
      showTurn();
    };
    get('card').dispatchEvent(new CustomEvent('dish-command', {detail:{command, done}}));
  }

  send.onclick = () => {
    if (!turn?.enabled || !bands || send.disabled) return;
    // Preserve both phase and magnitude. The Finder normalizes the reconstructed cycle.
    const bytes = new Uint8Array(64 * 8);
    const view = new DataView(bytes.buffer);
    for (let k = 1; k <= 64; k++) {
      view.setFloat32((k - 1) * 8, bands.real[k], true);
      view.setFloat32((k - 1) * 8 + 4, bands.imag[k], true);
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
    const phase = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : time / 3 % 1;
    const radius = 103 + 35 * samples[Math.floor(phase * 512)];
    pen.beginPath();
    pen.arc(148 + radius * Math.sin(tau * phase), 152 - radius * Math.cos(tau * phase), 8, 0, tau);
    pen.fillStyle = '#ff8dcc';
    pen.fill();
  }

  function tune() {
    message.textContent = '';
    showTurn();
    const f = hz.valueAsNumber;
    const valid = hasPitch();
    get('period').textContent = valid ? (1000 / f).toFixed(2) + ' ms per cycle' : 'Enter 5–500 Hz';
    if (hz.validity.valid) slider.value = f;
    if (run && f === 0) stop();
    if (!run) play.disabled = echo.disabled = !bands || !valid;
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
      bus.gain.setTargetAtTime(0, ctx.currentTime, .012);
      for (const voice of voices) voice.stop(ctx.currentTime + .08);
      setTimeout(() => bus.disconnect(), 130);
      run = null;
    }
    play.textContent = 'Hear tone';
    echo.disabled = play.disabled = !bands || !hasPitch();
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
    message.textContent = '';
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
      worker = new Worker('grain-worker.js');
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

  function build(start) {
    function grain(at, offset, length, level, pan) {
      const voice = ctx.createBufferSource(), gain = ctx.createGain();
      voice.buffer = source;
      voice.loop = true;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(level, at + Math.min(.04, length / 3));
      gain.gain.linearRampToValueAtTime(0, at + length);
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = pan;
      voice.connect(gain).connect(stereo).connect(run.bus);
      voice.start(at, offset % source.duration, length);
      run.voices.push(voice);
    }
    for (let i = 0; i < 6; i++) {
      grain(start + i * .54, 0, 10, .42 * .67 ** i, .8 * Math.sin(i * 1.4));
    }
    for (let layer = 0; layer < 4; layer++) {
      const size = 1.28 / 2 ** layer, begin = 3 + 2 * layer;
      for (let t = begin; t + size <= buildTime; t += size / 2) {
        const position = (t - begin) / (buildTime - begin) * 2 ** layer;
        grain(start + t, position * source.duration, size, .11 * (1 - t / buildTime),
              .7 * Math.sin(t * tau / 3));
      }
    }
  }

  function animate() {
    if (!run) return;
    const t = Math.max(0, ctx.currentTime - run.start);
    if (run.build && t < buildTime) {
      run.meter.getFloatTimeDomainData(run.samples);
      const period = Math.min(run.samples.length / 3, ctx.sampleRate / run.tone.frequency.value);
      const trace = Float32Array.from({length:1536}, (_, i) =>
        Math.max(-1, Math.min(1, run.samples[Math.min(run.samples.length - 1, Math.floor(i * period / 512))] * 4)));
      draw(t, trace);
      status.textContent = t < 3 ? 'Circling echoes' : t < 8 ? 'Overlapping grains' : 'Settling into the tone';
    } else {
      draw(t);
      status.textContent = 'Sustained tone · local playback';
    }
    animation = requestAnimationFrame(animate);
  }

  async function start(transition) {
    if (run) { stop(); return; }
    if (!bands || !hasPitch()) return;
    tune();
    const id = request;
    play.disabled = echo.disabled = true;
    try {
      await ctx.resume();
      if (id !== request || !hasPitch() || run) return;
      const bus = ctx.createGain(), tone = ctx.createOscillator(), gain = ctx.createGain();
      const meter = ctx.createAnalyser();
      meter.fftSize = 32768;
      bus.connect(meter).connect(ctx.destination);
      const start = ctx.currentTime + .05;
      run = {start, bus, tone, meter, voices:[tone], build:transition, samples:new Float32Array(meter.fftSize)};
      tone.setPeriodicWave(periodic);
      tone.frequency.value = +hz.value;
      tone.connect(gain).connect(bus);
      gain.gain.setValueAtTime(0, start + (transition ? 7 : 0));
      gain.gain.linearRampToValueAtTime(.22, start + (transition ? buildTime : .04));
      tone.start(start);
      if (transition) build(start);
      play.disabled = false;
      play.textContent = 'Stop';
      animate();
    } catch {
      if (id === request) { stop(); status.textContent = 'Playback unavailable. Try again.'; }
    }
  }
  play.onclick = () => start(false);
  echo.onclick = () => start(true);
  window.addEventListener('pagehide', stop);
  tune();
  stop();
})();
