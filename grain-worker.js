// Radix-2 transform shared with Standing Tone.
function fft(re,im,inv){
  const n=re.length;
  for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}
  for(let len=2;len<=n;len<<=1){
    const a=2*Math.PI/len*(inv?1:-1),cr=Math.cos(a),ci=Math.sin(a),h=len>>1;
    for(let i=0;i<n;i+=len){let wr=1,wi=0;
      for(let j=0;j<h;j++){const p=i+j,q=p+h,vr=re[q]*wr-im[q]*wi,vi=re[q]*wi+im[q]*wr;
        re[q]=re[p]-vr;im[q]=im[p]-vi;re[p]+=vr;im[p]+=vi;const t=wr*cr-wi*ci;wi=wr*ci+wi*cr;wr=t;}}
  }
  if(inv)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n;}
}

// Match standing_tone.harmonic_grains. The reference fixes the relative
// placement of the bands, so retuning never requires a second analysis.
self.onmessage = ({data: {samples, rate}}) => {
  const energy = new Float64Array(65);
  const peaks = new Float64Array(65);
  const phase = new Float64Array(65);
  for (const size of [1024, 2048, 4096, 8192]) {
    const count = Math.min(512, Math.max(1, Math.ceil(samples.length * 2 / size)));
    const window = Float64Array.from({length: size}, (_, i) =>
      .5 - .5 * Math.cos(2 * Math.PI * i / (size - 1)));
    const real = new Float64Array(size), imag = new Float64Array(size);
    for (let frame = 0; frame < count; frame++) {
      const start = Math.floor((frame + .5) * samples.length / count) - size / 2;
      for (let i = 0; i < size; i++) real[i] = (samples[start + i] || 0) * window[i];
      imag.fill(0);
      fft(real, imag, false);
      for (let k = 1; k <= size / 2; k++) {
        const band = Math.round(k * rate / (size * 150));
        if (band > 64) break;
        if (!band) continue;
        const power = (real[k] ** 2 + imag[k] ** 2) / (size * size);
        energy[band] += power / count;
        if (power > peaks[band]) {
          peaks[band] = power;
          phase[band] = Math.atan2(imag[k], real[k]);
        }
      }
    }
  }
  const peak = Math.max(...energy);
  if (!(peak > 0)) return self.postMessage(null);
  energy[1] = Math.max(energy[1], .36 * peak);
  const real = new Float32Array(65), imag = new Float32Array(65);
  for (let i = 1; i <= 64; i++) {
    real[i] = Math.sqrt(energy[i]) * Math.cos(phase[i]);
    imag[i] = -Math.sqrt(energy[i]) * Math.sin(phase[i]);
  }
  self.postMessage({real, imag});
};
