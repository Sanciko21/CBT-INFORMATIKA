/**
 * timer.js — Timer hitung mundur berbasis tenggat dari server.
 *
 * Sisa waktu = WAKTU_BERAKHIR (server) − perkiraan jam server saat ini.
 * Memuat ulang halaman tidak mereset waktu karena tenggat berasal dari server.
 */

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function timerLevel(leftMs) {
  if (leftMs <= 60000) return 'critical';
  if (leftMs <= 5 * 60000) return 'danger';
  if (leftMs <= 10 * 60000) return 'warn';
  return 'normal';
}

/**
 * @param {{startTime:number, endTime:number, now:()=>number, onTick:Function, onExpire:Function}} o
 */
export function createTimer(o) {
  let endTime = o.endTime;
  let id = null;
  let expired = false;

  const tick = () => {
    const left = endTime - o.now();
    const span = Math.max(1, endTime - o.startTime);
    o.onTick({
      left,
      text: formatClock(left),
      level: timerLevel(left),
      progress: Math.max(0, Math.min(1, left / span)),
    });
    if (left <= 0 && !expired) {
      expired = true;
      stop();
      o.onExpire();
    }
  };

  function start() {
    stop();
    tick();
    if (!expired) id = setInterval(tick, 500);
  }

  function stop() {
    if (id) clearInterval(id);
    id = null;
  }

  return {
    start,
    stop,
    tick,
    setEndTime(value) {
      endTime = value;
      tick();
    },
    get expired() { return expired; },
  };
}
