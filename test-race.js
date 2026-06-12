/* Prueba: carrera desde OCTAVOS (4 aciertos) con cupo máximo de 4 jugadores */
const { io } = require('socket.io-client');
const URL = 'http://localhost:3000';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const host = io(URL);
  let state = null, question = null;
  host.on('race:state', s => { state = s; });
  host.on('race:question', q => { question = q; });
  host.on('errmsg', e => console.log('  ERR:', e));

  const bank = require('./data/questions-carrera.json');
  const code = await new Promise(res => host.emit('race:create', { qTime: 5, startRound: 'r16', maxPlayers: 4 }, r => res(r.code)));
  console.log('Sala:', code);

  const names = ['Ana', 'Beto', 'Caro', 'Dani'];
  const teams = ['bra', 'arg', 'mex', 'col'];
  const players = [];
  for (let i = 0; i < 4; i++) {
    const s = io(URL);
    players.push({ name: names[i], sock: s });
    const r = await new Promise(res => s.emit('race:join', { code, name: names[i], teamKey: teams[i] }, res));
    if (!r.ok) throw new Error('join falló: ' + r.error);
    if (r.state.rounds[0] !== 'Octavos') throw new Error('el jugador NO recibió la ronda inicial correcta: ' + r.state.rounds[0]);
  }
  console.log('Los jugadores reciben la ronda inicial correcta ✓');
  console.log('Rondas:', state.rounds.join(' → '));
  if (state.rounds.length !== 5 || state.rounds[0] !== 'Octavos') throw new Error('rondas mal configuradas');

  // el 5to jugador debe ser rechazado por cupo
  const extra = io(URL);
  const rx = await new Promise(res => extra.emit('race:join', { code, name: 'Quinto', teamKey: 'esp' }, res));
  if (rx.ok) throw new Error('permitió superar el cupo máximo');
  console.log('Cupo máximo respetado ✓ (' + rx.error + ')');
  extra.close();

  host.emit('race:start');
  await sleep(300);
  if (state.phase !== 'race') throw new Error('no arrancó');

  // Ana siempre acierta → campeona en 4 preguntas (Octavos→Cuartos→Semis→Final→🏆)
  for (let qn = 1; qn <= 12 && state.phase !== 'finished'; qn++) {
    question = null;
    host.emit('race:nextQuestion');
    await sleep(300);
    if (!question) throw new Error('no llegó pregunta ' + qn);
    const correct = bank.find(b => b.text === question.text).correct;
    players.forEach((p, i) => {
      const choice = i === 0 ? correct : (correct + 1 + (i % 3)) % 4;
      setTimeout(() => p.sock.emit('race:answer', { choice }), 30 + i * 40);
    });
    await sleep(1200);
  }

  if (state.phase !== 'finished') throw new Error('no terminó');
  const champ = state.players.find(p => p.id === state.champion);
  console.log('🏆 CAMPEÓN:', champ.name, '(' + champ.team.name + ') en', state.qCount, 'preguntas');
  if (champ.name !== 'Ana' || state.qCount !== 4) throw new Error('debió ganar Ana en 4 preguntas');
  console.log('PRUEBA: OK ✅');
  process.exit(0);
}
main().catch(e => { console.error('PRUEBA FALLÓ ❌', e.message); process.exit(1); });
