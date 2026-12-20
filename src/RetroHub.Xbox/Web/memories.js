"use strict";

// Regras puras das Memórias, iguais no Xbox (memories.js) e no Android (memorias.js).
// Cada sessão é {key, start, duration?, attempt?} em milissegundos e pertence ao dia
// local em que começou. Só entram partidas que o jogador confirmou.
const memories = (() => {
  const sum = list => list.reduce((total, s) => total + s.duration, 0);
  const startOfDay = (time, shift = 0) => {
    const d = new Date(time);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift).getTime();
  };

  function clean(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).filter(s => {
      if (typeof s?.key !== "string" || !Number.isFinite(s.start)) return false;
      if (s.attempt && seen.has(s.attempt)) return false;
      seen.add(s.attempt);
      return true;
    }).map(s => ({...s, duration: s.duration > 0 && Number.isFinite(s.duration) ? s.duration : 0}))
      .sort((a, b) => a.start - b.start);
  }

  function byDay(list) {
    const days = new Map();
    for (const s of list) {
      const day = startOfDay(s.start);
      if (!days.has(day)) days.set(day, []);
      days.get(day).push(s);
    }
    return days;
  }

  function summary(list) {
    const games = new Map();
    for (const s of list) {
      const g = games.get(s.key) || {key: s.key, count: 0, duration: 0};
      g.count++;
      g.duration += s.duration;
      games.set(s.key, g);
    }
    const ranking = [...games.values()].sort((a, b) => b.count - a.count || b.duration - a.duration);
    return {total: list.length, distinct: games.size, played: byDay(list).size,
      duration: sum(list), ranking, top: ranking[0]?.key ?? null};
  }

  function month(sessions, year, index) {
    const first = new Date(year, index, 1);
    const list = clean(sessions).filter(s => {
      const d = new Date(s.start);
      return d.getFullYear() === year && d.getMonth() === index;
    });
    const days = byDay(list);
    return {...summary(list), lead: first.getDay(),
      days: Array.from({length: new Date(year, index + 1, 0).getDate()}, (_, i) => {
        const day = new Date(year, index, i + 1).getTime();
        const played = days.get(day) || [];
        return {day, list: played, duration: sum(played)};
      })};
  }

  const year = (sessions, value) =>
    summary(clean(sessions).filter(s => new Date(s.start).getFullYear() === value));

  function bests(sessions) {
    const list = clean(sessions), days = byDay(list);
    let longest = null, busiest = null, streak = 0, run = 0, previous = null;
    for (const s of list) if (s.duration > (longest?.duration || 0)) longest = s;
    for (const [day, played] of days) {
      const duration = sum(played);
      if (!busiest || duration > busiest.duration ||
          duration === busiest.duration && played.length > busiest.count)
        busiest = {day, duration, count: played.length};
      // Calendar arithmetic, because a day can last 23 or 25 hours.
      run = previous !== null && startOfDay(previous, 1) === day ? run + 1 : 1;
      streak = Math.max(streak, run);
      previous = day;
    }
    return {longest, busiest, streak, days: days.size};
  }

  function badges(sessions) {
    const {streak, days} = bests(sessions);
    return [
      {name: "Três dias seguidos", count: streak, target: 3, unit: "dias"},
      {name: "Semana completa", count: streak, target: 7, unit: "dias seguidos"},
      {name: "De casa", count: days, target: 30, unit: "dias com partida"}
    ];
  }

  return {month, year, bests, badges};
})();
