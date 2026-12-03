// hud.js — DOM overlay: lap/position/time, speed, best/last laps, minimap,
// countdown lights, finish banner and the results panel.
const $ = (id) => document.getElementById(id);

export function fmtTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.floor((t * 1000) % 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function makeHud(track) {
  const els = {
    lapBox: $('lapBox'), timesBox: $('timesBox'), speedBox: $('speedBox'),
    mapBox: $('mapBox'), lights: $('lights'), banner: $('banner'),
    title: $('title'), results: $('results'), resultsRows: $('resultsRows'),
    resultsTitle: $('resultsTitle'), muteBtn: $('muteBtn'),
    speedNum: document.querySelector('#speedBox .num'),
    speedFill: $('speedFill'),
    lapText: document.querySelector('#lapBox .lap'),
    posText: document.querySelector('#lapBox .pos'),
    raceTime: document.querySelector('#lapBox .time'),
    bestText: document.querySelector('#timesBox b'),
    map: $('minimap'),
  };
  const mapCtx = els.map.getContext('2d');
  // minimap: pre-render the track outline once
  const mapBg = document.createElement('canvas');
  mapBg.width = 220; mapBg.height = 150;
  const bg = mapBg.getContext('2d');
  {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of track.pts) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    const sx = 200 / (maxX - minX), sz = 130 / (maxZ - minZ);
    const sc = Math.min(sx, sz);
    const ox = 10 + (200 - (maxX - minX) * sc) / 2;
    const oy = 10 + (130 - (maxZ - minZ) * sc) / 2;
    bg.strokeStyle = 'rgba(255,255,255,0.85)';
    bg.lineWidth = 4;
    bg.beginPath();
    track.pts.forEach((p, i) => {
      const x = ox + (p.x - minX) * sc;
      const y = oy + (p.z - minZ) * sc;
      if (i === 0) bg.moveTo(x, y); else bg.lineTo(x, y);
    });
    bg.closePath();
    bg.stroke();
    mapBg._proj = { minX, minZ, sc, ox, oy };
  }

  return {
    els,
    showRace() {
      els.lapBox.classList.remove('hidden');
      els.timesBox.classList.remove('hidden');
      els.speedBox.classList.remove('hidden');
      els.mapBox.classList.remove('hidden');
      els.muteBtn.classList.remove('hidden');
      els.title.classList.add('hidden');
      els.results.style.display = 'none';
    },
    showTitle() {
      els.lapBox.classList.add('hidden');
      els.timesBox.classList.add('hidden');
      els.speedBox.classList.add('hidden');
      els.mapBox.classList.add('hidden');
      els.muteBtn.classList.add('hidden');
      els.title.classList.remove('hidden');
      els.results.style.display = 'none';
    },
    setLights(n) {
      // n: 0..3 reds lit, or -1 for GO (green)
      els.lights.classList.remove('hidden');
      const dots = els.lights.querySelectorAll('.light');
      dots.forEach((d, i) => {
        d.classList.remove('on', 'go');
        if (n === -1) d.classList.add('go');
        else if (i < n) d.classList.add('on');
      });
    },
    hideLights() { els.lights.classList.add('hidden'); },
    flashBanner(text, ms = 900) {
      els.banner.textContent = text;
      els.banner.style.display = 'block';
      setTimeout(() => { els.banner.style.display = 'none'; }, ms);
    },
    update(player, cars, raceTime, totalLaps) {
      els.lapText.textContent = `LAP ${Math.min(player.lap, totalLaps)}/${totalLaps}`;
      const pos = 1 + cars.filter((c) => c !== player && c.progress > player.progress).length;
      els.posText.textContent = `POS ${pos}/${cars.length}`;
      els.posText.style.color = pos === 1 ? '#7dff9a' : '#ffd23f';
      els.raceTime.textContent = fmtTime(raceTime);
      const kmh = Math.round(Math.abs(player.speed) * 3.6);
      els.speedNum.textContent = String(kmh);
      els.speedFill.style.width = `${Math.min(100, kmh / 260 * 100)}%`;
      const best = player.lapTimes.length ? Math.min(...player.lapTimes) : null;
      const last = player.lapTimes.length ? player.lapTimes[player.lapTimes.length - 1] : null;
      const bs = document.querySelectorAll('#timesBox b');
      bs[0].textContent = fmtTime(best);
      bs[1].textContent = fmtTime(last);
      // minimap
      const { minX, minZ, sc, ox, oy } = mapBg._proj;
      mapCtx.clearRect(0, 0, 220, 150);
      mapCtx.drawImage(mapBg, 0, 0);
      for (const c of cars) {
        const x = ox + (c.mesh.position.x - minX) * sc;
        const y = oy + (c.mesh.position.z - minZ) * sc;
        mapCtx.fillStyle = c.isPlayer ? '#ff5533' : '#ffffff';
        mapCtx.beginPath();
        mapCtx.arc(x, y, c.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
        mapCtx.fill();
      }
    },
    showResults(player, cars) {
      const order = [...cars].sort((a, b) => b.progress - a.progress);
      const myPlace = order.indexOf(player) + 1;
      els.resultsTitle.textContent = myPlace === 1 ? 'YOU WIN!' : `FINISH — P${myPlace}`;
      const best = player.lapTimes.length ? Math.min(...player.lapTimes) : null;
      els.resultsRows.innerHTML = order.map((c, i) => {
        const cls = c === player ? ' class="me"' : '';
        const lt = c.lapTimes.length ? fmtTime(Math.min(...c.lapTimes)) : '--:--.---';
        return `<div${cls}>${i + 1}. ${c.name} &nbsp;·&nbsp; best ${lt}</div>`;
      }).join('') + `<div style="margin-top:8px;color:#ffd23f">Your best lap: ${fmtTime(best)} &nbsp;·&nbsp; total ${fmtTime(player.finishTime)}</div>`;
      els.results.style.display = 'flex';
    },
  };
}
