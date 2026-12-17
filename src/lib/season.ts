/**
 * Temporada da LAJE: XP, níveis, conquistas, ranking, perfis e o mural de "valeu!".
 *
 * Cada semestre é uma temporada (2027.1 = jan–jun, 2027.2 = jul–dez) e o XP zera na virada.
 * O XP sai do que já fica registrado no portal (tarefas entregues, presenças, jams, projetos,
 * pesquisa e agradecimentos), então ninguém lança ponto à mão.
 *
 *   season/{id}            ranking pronto { entries, updatedAt }     todo membro lê; só a diretoria grava
 *   profiles/{uid}         nome, avatar, título e moldura            todo membro lê; cada um grava o seu
 *   profileEmails/{uid}    { email }                                 só a diretoria lê; liga o uid ao cadastro
 *   thanks/{id}            agradecimento de um membro a outro        todo membro lê; quem enviou pode apagar
 *   bonuses/{id}           XP extra dado pela diretoria, com motivo  todo membro lê; diretoria dá, nunca para si
 *   updates/{id}           novidade publicada no portal              todo membro lê; diretoria publica
 *
 * Só a diretoria pode ler as presenças e as pesquisas de todo mundo. Por isso o ranking é montado
 * quando alguém da diretoria abre a Temporada, e cada membro vê o próprio XP calculado na hora.
 */
import { User } from 'firebase/auth';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { ProjectItem, TaskItem } from './projects';
import type { Jam, JamTeam } from './jams';
import { loadJams } from './jams';
import { AttendanceRecord, loadMyAttendance } from './attendance';
import { isDone, isInProject, isMine, loadProjects, loadTasks, norm, sameEmail } from './portal';
import { loadMySurvey, loadSurveyResponses } from './survey';

// ---------------------------------------------------------------- temporadas

/** Primeira temporada. Antes dela, o portal mostra a pré-temporada de 2027.1. */
const FIRST_YEAR = 2027;
/** A Pesquisa 2027 vale XP nesta temporada (e na retrospectiva de 2027). */
const SURVEY_SEASON = '2027.1';

export interface Season { id: string; name: string; start: number; end: number }

const brt = (y: number, m: number) => new Date(`${y}-${String(m).padStart(2, '0')}-01T00:00:00-03:00`).getTime();

export function seasonById(id: string): Season {
  const [y, half] = id.split('.').map(Number);
  return half === 1
    ? { id, name: `Temporada ${id}`, start: brt(y, 1), end: brt(y, 7) }
    : { id, name: `Temporada ${id}`, start: brt(y, 7), end: brt(y + 1, 1) };
}

/** Temporada do momento (ou a primeira, se ainda for pré-temporada). */
export function currentSeason(now = Date.now()): Season {
  const d = new Date(now - 3 * 3_600_000); // horário de Recife
  if (d.getUTCFullYear() < FIRST_YEAR) return seasonById(`${FIRST_YEAR}.1`);
  return seasonById(`${d.getUTCFullYear()}.${d.getUTCMonth() < 6 ? 1 : 2}`);
}

export const isPreSeason = (s: Season) => Date.now() < s.start;

/** Temporadas já encerradas, da mais recente para a mais antiga. */
export function pastSeasons(now = Date.now()): Season[] {
  const list: Season[] = [];
  let [y, half] = currentSeason(now).id.split('.').map(Number);
  while (true) {
    if (half === 2) half = 1; else { y -= 1; half = 2; }
    if (y < FIRST_YEAR) break;
    list.push(seasonById(`${y}.${half}`));
  }
  return list;
}

/** O ano todo, para a retrospectiva. */
export const yearRange = (year: number): Season => ({ id: String(year), name: String(year), start: brt(year, 1), end: brt(year + 1, 1) });

// ---------------------------------------------------------------- XP e níveis

export const XP = { task: 30, event: 20, jam: 40, jamGame: 30, project: 40, survey: 25, thanks: 10, update: 30 };
const THANKS_CAP = 10;
/** Novidades do portal que valem XP por temporada, por pessoa. */
export const UPDATE_CAP = 5;

export const XP_RULES: Array<{ label: string; xp: number; note: string }> = [
  { label: 'Tarefa entregue', xp: XP.task, note: 'no quadro do projeto ou no mural' },
  { label: 'Presença em evento', xp: XP.event, note: 'pelo QR code do evento' },
  { label: 'Time numa game jam', xp: XP.jam, note: 'por jam' },
  { label: 'Jogo enviado na jam', xp: XP.jamGame, note: 'para todo o time' },
  { label: 'Projeto da LAJE', xp: XP.project, note: 'por projeto ativo em que você está' },
  { label: 'Recebeu um "valeu!"', xp: XP.thanks, note: `por pessoa diferente, até ${THANKS_CAP} por temporada` },
  { label: 'Pesquisa 2027 respondida', xp: XP.survey, note: `vale na temporada ${SURVEY_SEASON}` },
  { label: 'Novidade do portal publicada', xp: XP.update, note: `até ${UPDATE_CAP} por temporada; quem fez a atualização publica` },
  { label: 'Bônus da diretoria', xp: 0, note: 'com o motivo publicado no mural; ninguém dá para si mesmo' },
];

/** Teto de cada bônus da diretoria. */
export const BONUS_MAX = 200;

const LEVELS = [
  { xp: 0, name: 'Novato' },
  { xp: 50, name: 'Aprendiz' },
  { xp: 120, name: 'Jogador' },
  { xp: 200, name: 'Desafiante' },
  { xp: 300, name: 'Veterano' },
  { xp: 450, name: 'Especialista' },
  { xp: 650, name: 'Mestre' },
  { xp: 900, name: 'Lenda' },
  { xp: 1200, name: 'Mítico' },
  { xp: 1600, name: 'Chefão Final' },
];
export const MAX_LEVEL = LEVELS.length;

export function levelFor(xp: number) {
  const index = LEVELS.reduce((found, level, i) => (xp >= level.xp ? i : found), 0);
  const next = LEVELS[index + 1];
  return {
    number: index + 1,
    name: LEVELS[index].name,
    floor: LEVELS[index].xp,
    next: next ? next.xp : null,
    /** De 0 a 1, quanto falta para o próximo nível. */
    progress: next ? (xp - LEVELS[index].xp) / (next.xp - LEVELS[index].xp) : 1,
  };
}

export interface SeasonStats {
  tasks: number;
  events: number;
  jams: number;
  jamGames: number;
  projects: number;
  survey: boolean;
  /** Pessoas diferentes que agradeceram (já limitado ao teto). */
  thanks: number;
  /** Soma dos bônus da diretoria. */
  bonusXp: number;
  /** Novidades do portal publicadas (já limitado ao teto). */
  updates: number;
}

export const xpFor = (s: SeasonStats) =>
  s.tasks * XP.task + s.events * XP.event + s.jams * XP.jam + s.jamGames * XP.jamGame + s.projects * XP.project
  + (s.survey ? XP.survey : 0) + s.thanks * XP.thanks + s.bonusXp + s.updates * XP.update;

// ---------------------------------------------------------------- atividade

export interface Thanks { id: string; fromUid: string; fromName: string; toUid: string; toName: string; message: string; createdAt: number }

/** Novidade publicada no portal. `season` diz em qual temporada o XP conta. */
export interface PortalUpdate { id: string; authorUid: string; authorName: string; title: string; description: string; season: string; createdAt: number }

/** XP extra dado por alguém da diretoria. `season` diz em qual temporada ele conta. */
export interface Bonus { id: string; fromUid: string; fromName: string; toUid: string; toName: string; xp: number; reason: string; season: string; createdAt: number }

/** Tudo o que conta de uma pessoa, já filtrado para ela (sem filtro de data). */
export interface Activity {
  tasks: TaskItem[];
  attendance: Array<Pick<AttendanceRecord, 'eventTitle' | 'eventDate'>>;
  teams: JamTeam[];
  jams: Jam[];
  projects: ProjectItem[];
  survey: boolean;
  thanks: Thanks[];
  bonuses: Bonus[];
  updates: PortalUpdate[];
}

const toTime = (value?: string | number) => {
  if (value === undefined || value === '') return NaN;
  return typeof value === 'number' ? value : new Date(value.length === 10 ? `${value}T12:00:00-03:00` : value).getTime();
};
const within = (range: Season, value?: string | number) => {
  const t = toTime(value);
  return !Number.isNaN(t) && t >= range.start && t < range.end;
};
// Projetos cancelados ou concluídos não dão XP de participação.
const activeProject = (p: ProjectItem) => !['cancelado', 'concluído', 'concluido'].includes(norm(p.status));
const teamDate = (a: Activity, t: JamTeam) => a.jams.find(j => j.id === t.jamId)?.startsAt || t.createdAt;

/** O que aconteceu dentro da temporada (ou do ano, para a retrospectiva). */
export function inRange(a: Activity, range: Season) {
  return {
    tasks: a.tasks.filter(t => within(range, t.deliveredAt || t.claimedAt || t.createdAt)),
    events: a.attendance.filter(e => within(range, e.eventDate)),
    teams: a.teams.filter(t => within(range, teamDate(a, t))),
    thanks: a.thanks.filter(t => within(range, t.createdAt)),
    // Na temporada, vale a temporada marcada no bônus; no ano (retrospectiva), a data em que foi dado.
    bonuses: a.bonuses.filter(b => (range.id.includes('.') ? b.season === range.id : within(range, b.createdAt))),
    updates: a.updates.filter(u => (range.id.includes('.') ? u.season === range.id : within(range, u.createdAt))),
  };
}

export function statsFrom(a: Activity, season: Season): SeasonStats {
  const r = inRange(a, season);
  return {
    tasks: r.tasks.length,
    events: r.events.length,
    jams: r.teams.length,
    jamGames: r.teams.filter(t => t.gameUrl).length,
    // Projetos não têm data de entrada: vale estar num projeto ativo agora.
    projects: a.projects.filter(activeProject).length,
    // A pesquisa é da temporada 2027.1, então conta mesmo respondida na pré-temporada.
    survey: a.survey && (season.id === SURVEY_SEASON || season.id === String(FIRST_YEAR)),
    thanks: Math.min(THANKS_CAP, new Set(r.thanks.map(t => t.fromUid)).size),
    bonusXp: r.bonuses.reduce((sum, b) => sum + Math.min(BONUS_MAX, Math.max(0, Number(b.xp) || 0)), 0),
    updates: Math.min(UPDATE_CAP, r.updates.length),
  };
}

async function loadAllTeams(): Promise<JamTeam[]> {
  const snap = await getDocs(collection(db, 'jamTeams'));
  return snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<JamTeam, 'id'>) }));
}

export async function loadUpdates(): Promise<PortalUpdate[]> {
  const snap = await getDocs(collection(db, 'updates'));
  return snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<PortalUpdate, 'id'>) })).sort((a, b) => b.createdAt - a.createdAt);
}

/** Só diretoria. Quem publica é o autor e ganha o XP. */
export async function publishUpdate(user: User, author: Profile, title: string, description: string) {
  await addDoc(collection(db, 'updates'), {
    authorUid: user.uid, authorName: author.name, title: title.trim().slice(0, 120), description: description.trim().slice(0, 1000),
    season: currentSeason().id, createdAt: Date.now(),
  });
}
export const deleteUpdate = (id: string) => deleteDoc(doc(db, 'updates', id));

export async function loadBonuses(): Promise<Bonus[]> {
  const snap = await getDocs(collection(db, 'bonuses'));
  return snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Bonus, 'id'>) })).sort((a, b) => b.createdAt - a.createdAt);
}

export async function loadThanks(): Promise<Thanks[]> {
  const snap = await getDocs(collection(db, 'thanks'));
  return snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Thanks, 'id'>) })).sort((a, b) => b.createdAt - a.createdAt);
}

/** Atividade da pessoa logada, com o que ela pode ler. */
export async function loadMyActivity(user: User, profileName?: string): Promise<Activity> {
  const [tasks, attendance, teams, jams, projects, survey, thanks, bonuses, updates] = await Promise.all([
    loadTasks().catch(() => [] as TaskItem[]),
    loadMyAttendance(user).catch(() => [] as AttendanceRecord[]),
    loadAllTeams().catch(() => [] as JamTeam[]),
    loadJams().catch(() => [] as Jam[]),
    loadProjects().catch(() => [] as ProjectItem[]),
    loadMySurvey(user).catch(() => null),
    loadThanks().catch(() => [] as Thanks[]),
    loadBonuses().catch(() => [] as Bonus[]),
    loadUpdates().catch(() => [] as PortalUpdate[]),
  ]);
  return {
    tasks: tasks.filter(t => isMine(t, user) && isDone(t)),
    attendance,
    teams: teams.filter(t => t.memberEmails.some(e => sameEmail(e, user.email))),
    jams,
    projects: projects.filter(p => isInProject(p, user, profileName)),
    survey: !!survey,
    thanks: thanks.filter(t => t.toUid === user.uid),
    bonuses: bonuses.filter(b => b.toUid === user.uid),
    updates: updates.filter(u => u.authorUid === user.uid),
  };
}

export async function loadMySeason(user: User, profileName?: string, season = currentSeason()): Promise<SeasonStats> {
  return statsFrom(await loadMyActivity(user, profileName), season);
}

// ---------------------------------------------------------------- conquistas

export interface Achievement {
  id: string;
  title: string;
  how: string;
  unlocked: boolean;
  secret?: boolean;
}

const SECRET_KEY = 'laje_konami';
export const secretUnlocked = () => typeof window !== 'undefined' && localStorage.getItem(SECRET_KEY) === '1';
export const unlockSecret = () => localStorage.setItem(SECRET_KEY, '1');

export function achievementsFor(s: SeasonStats): Achievement[] {
  return [
    { id: 'survey', title: 'Voz ativa', how: 'Responda a Pesquisa 2027', unlocked: s.survey },
    { id: 'task1', title: 'Primeira entrega', how: 'Entregue 1 tarefa', unlocked: s.tasks >= 1 },
    { id: 'task5', title: 'Mão na massa', how: 'Entregue 5 tarefas', unlocked: s.tasks >= 5 },
    { id: 'event1', title: 'Primeira presença', how: 'Vá a 1 evento', unlocked: s.events >= 1 },
    { id: 'event5', title: 'Presença garantida', how: 'Vá a 5 eventos', unlocked: s.events >= 5 },
    { id: 'project', title: 'Em equipe', how: 'Entre num projeto', unlocked: s.projects >= 1 },
    { id: 'jam', title: 'Sobreviveu a uma jam', how: 'Entre num time de game jam', unlocked: s.jams >= 1 },
    { id: 'jamGame', title: 'Jogo entregue', how: 'Envie o jogo do seu time numa jam', unlocked: s.jamGames >= 1 },
    { id: 'thanks', title: 'Querido pela galera', how: 'Receba "valeu!" de 3 pessoas', unlocked: s.thanks >= 3 },
    { id: 'secret', title: 'Código secreto', how: 'Dizem que o logo esconde alguma coisa…', unlocked: secretUnlocked(), secret: true },
  ];
}

// ---------------------------------------------------------------- perfis

export interface Profile { uid: string; name: string; avatar: string; title: string; frame: string; bestLevel: number; updatedAt: number }

/** Avatares liberados pelo melhor nível que a pessoa já alcançou. */
export const AVATARS: Array<{ emoji: string; level: number }> = [
  ...['🎮', '👾', '🕹️', '🐸', '🦊', '🐱'].map(emoji => ({ emoji, level: 1 })),
  { emoji: '🤖', level: 2 }, { emoji: '👻', level: 2 }, { emoji: '🍄', level: 3 }, { emoji: '🧙', level: 3 },
  { emoji: '⚔️', level: 4 }, { emoji: '🛡️', level: 4 }, { emoji: '🐉', level: 5 }, { emoji: '🦄', level: 6 },
  { emoji: '🔥', level: 7 }, { emoji: '👑', level: 8 }, { emoji: '🏆', level: 9 }, { emoji: '💎', level: 10 },
];

export const FRAMES: Array<{ id: string; label: string; level: number; style: string }> = [
  { id: '', label: 'Sem moldura', level: 1, style: 'border-[var(--color-ink-faint)]' },
  { id: 'bronze', label: 'Bronze', level: 3, style: 'border-[#cd7f32] shadow-[0_0_0_2px_rgba(205,127,50,0.25)]' },
  { id: 'prata', label: 'Prata', level: 5, style: 'border-[#d4d4d8] shadow-[0_0_0_2px_rgba(212,212,216,0.25)]' },
  { id: 'ouro', label: 'Ouro', level: 7, style: 'border-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.55)]' },
  { id: 'lendaria', label: 'Lendária', level: 9, style: 'border-fuchsia-400 shadow-[0_0_14px_rgba(232,121,249,0.7)]' },
];

/** Títulos: um por nível alcançado, mais um por conquista desbloqueada. */
export function titlesFor(bestLevel: number, achievements: Achievement[]) {
  return [
    ...LEVELS.slice(0, bestLevel).map(l => `${l.name} da LAJE`),
    ...achievements.filter(a => a.unlocked).map(a => a.title),
  ];
}

export async function loadProfiles(): Promise<Profile[]> {
  const snap = await getDocs(collection(db, 'profiles'));
  return snap.docs.map(d => ({ uid: d.id, ...(d.data() as Omit<Profile, 'uid'>) })).sort((a, b) => a.name.localeCompare(b.name));
}

/** O nome do perfil é o da conta Google (a regra do banco confere). */
export const profileName = (user: User) => (user.displayName || user.email?.split('@')[0] || 'Membro').slice(0, 120);

/**
 * Cria ou atualiza o perfil público ao entrar no portal e grava o e-mail à parte (só a diretoria lê),
 * para o ranking saber de quem é cada uid.
 */
export async function touchProfile(user: User, level?: number): Promise<Profile> {
  const ref = doc(db, 'profiles', user.uid);
  const snap = await getDoc(ref);
  const old = snap.exists() ? (snap.data() as Omit<Profile, 'uid'>) : null;
  const next = {
    name: profileName(user),
    avatar: old?.avatar || '🎮',
    title: old?.title || '',
    frame: old?.frame || '',
    bestLevel: Math.min(MAX_LEVEL, Math.max(old?.bestLevel || 1, level || 1)),
    updatedAt: old?.updatedAt || Date.now(),
  };
  if (!old || old.name !== next.name || old.bestLevel !== next.bestLevel) {
    next.updatedAt = Date.now();
    await setDoc(ref, next);
  }
  const email = (user.email || '').toLowerCase();
  if (email && !old) await setDoc(doc(db, 'profileEmails', user.uid), { email }).catch(() => undefined);
  return { uid: user.uid, ...next };
}

export async function saveProfileLook(user: User, current: Profile, look: Pick<Profile, 'avatar' | 'title' | 'frame'>) {
  const data = { name: current.name, bestLevel: current.bestLevel, ...look, updatedAt: Date.now() };
  await setDoc(doc(db, 'profiles', user.uid), data);
  return { uid: user.uid, ...data };
}

// ---------------------------------------------------------------- mural de "valeu!"

export async function sendThanks(user: User, from: Profile, to: Profile, message: string) {
  await addDoc(collection(db, 'thanks'), {
    fromUid: user.uid, fromName: from.name, toUid: to.uid, toName: to.name,
    message: message.trim().slice(0, 280), createdAt: Date.now(),
  });
}
export const deleteThanks = (id: string) => deleteDoc(doc(db, 'thanks', id));

/** Só diretoria, e nunca para si mesma (a regra do banco também barra). Conta na temporada atual. */
export async function giveBonus(user: User, from: Profile, to: Profile, xp: number, reason: string) {
  if (to.uid === user.uid) throw new Error('Ninguém pode dar bônus para si mesmo.');
  await addDoc(collection(db, 'bonuses'), {
    fromUid: user.uid, fromName: from.name, toUid: to.uid, toName: to.name,
    xp: Math.round(Math.min(BONUS_MAX, Math.max(1, xp))), reason: reason.trim().slice(0, 200),
    season: currentSeason().id, createdAt: Date.now(),
  });
}
export const deleteBonus = (id: string) => deleteDoc(doc(db, 'bonuses', id));

// ---------------------------------------------------------------- ranking

export interface RankingEntry { uid: string; name: string; xp: number }
export interface Ranking { entries: RankingEntry[]; updatedAt: number }

export async function loadRanking(season: Season): Promise<Ranking | null> {
  const snap = await getDoc(doc(db, 'season', season.id));
  return snap.exists() ? (snap.data() as Ranking) : null;
}

/** Só a diretoria: lê a atividade de todos os membros ativos e grava o ranking da temporada. */
export async function rebuildRanking(season = currentSeason()): Promise<Ranking> {
  const [members, tasks, attendance, teams, jams, projects, surveys, thanks, emails, bonuses, updates] = await Promise.all([
    getDocs(collection(db, 'responses')).then(s => s.docs.map(d => d.data())),
    loadTasks(),
    getDocs(collection(db, 'attendance')).then(s => s.docs.map(d => d.data() as AttendanceRecord)),
    loadAllTeams(),
    loadJams(),
    loadProjects(),
    loadSurveyResponses(),
    loadThanks().catch(() => [] as Thanks[]),
    getDocs(collection(db, 'profileEmails')).then(s => s.docs.map(d => ({ uid: d.id, email: String(d.data().email || '') }))).catch(() => []),
    loadBonuses().catch(() => [] as Bonus[]),
    loadUpdates().catch(() => [] as PortalUpdate[]),
  ]);

  const seen = new Set<string>();
  const entries: RankingEntry[] = [];
  for (const m of members) {
    const email = norm(m.email);
    if (m.status === 'Ex-membro' || !email.includes('@') || seen.has(email)) continue;
    seen.add(email);
    // O uid vem de registros que a própria pessoa fez: o userId do cadastro pode ser de quem a cadastrou.
    const uid = emails.find(e => sameEmail(e.email, email))?.uid
      || attendance.find(a => sameEmail(a.email, email))?.uid
      || surveys.find(r => sameEmail(r.email, email))?.uid || '';
    const person = { uid, email, displayName: m.name } as User;
    const xp = xpFor(statsFrom({
      tasks: tasks.filter(t => isMine(t, person) && isDone(t)),
      attendance: attendance.filter(a => sameEmail(a.email, email) || (uid && a.uid === uid)),
      teams: teams.filter(t => t.memberEmails.some(e => sameEmail(e, email))),
      jams,
      projects: projects.filter(p => isInProject(p, person, m.name)),
      survey: surveys.some(r => sameEmail(r.email, email)),
      thanks: uid ? thanks.filter(t => t.toUid === uid) : [],
      bonuses: uid ? bonuses.filter(b => b.toUid === uid) : [],
      updates: uid ? updates.filter(u => u.authorUid === uid) : [],
    }, season));
    if (xp > 0) entries.push({ uid, name: String(m.name || 'Membro').slice(0, 120), xp });
  }
  entries.sort((a, b) => b.xp - a.xp || a.name.localeCompare(b.name));
  const ranking = { entries: entries.slice(0, 200), updatedAt: Date.now() };
  await setDoc(doc(db, 'season', season.id), ranking);
  return ranking;
}

let refreshing: Promise<Ranking | null> | null = null;
/** Para a diretoria: refaz o ranking da temporada atual se a última versão tiver mais de 30 minutos. */
export function refreshRankingIfStale(current: Ranking | null) {
  if (current && Date.now() - current.updatedAt < 30 * 60_000) return Promise.resolve(current);
  refreshing ??= rebuildRanking().catch(err => {
    console.error('Falha ao atualizar o ranking da temporada', err);
    return current;
  }).finally(() => { refreshing = null; });
  return refreshing;
}

// ---------------------------------------------------------------- jogos feitos pela LAJE

/** Projetos concluídos ou publicados no itch.io, mais os jogos enviados nas jams. */
export async function countGames(): Promise<{ total: number; projects: number; jams: number }> {
  const [projects, teams] = await Promise.all([loadProjects().catch(() => [] as ProjectItem[]), loadAllTeams().catch(() => [] as JamTeam[])]);
  const done = projects.filter(p => ['concluído', 'concluido'].includes(norm(p.status)) || !!p.itchUrl).length;
  const jamGames = teams.filter(t => t.gameUrl).length;
  return { total: done + jamGames, projects: done, jams: jamGames };
}
