import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { AlertTriangle, ArrowRight, Briefcase, CalendarDays, CheckCircle2, ClipboardList, Gamepad2, Home, Hourglass, Megaphone, Kanban, MessageSquareText, PartyPopper, Sparkles } from 'lucide-react';
import type { TabType } from '../App';
import type { OpeningItem, ProjectItem, ProposalItem, TaskItem } from '../lib/projects';
import {
  CalendarEvent, MemberProfile, daysSince, fmtDate, isDone, isInProject, isMine,
  loadEvents, loadMyProfile, loadMyProposals, loadOpenings, loadProjects, loadTasks, norm, openOpportunities,
} from '../lib/portal';
import { Empty, Loading, PageHeader, SectionTitle, Stat, btn, chip, chipColor, mono, panel } from './PortalUI';
import { Jam, loadJams } from '../lib/jams';
import { dayMonth } from '../lib/birthdays';
import { loadMySurvey } from '../lib/survey';
import { PortalUpdate, XP, countGames, loadMySeason, loadUpdates, xpFor } from '../lib/season';
import { isOpen, loadConfig, loadMyApplication } from '../lib/rhSelection';
import { LevelCard } from './SeasonPage';
import { Confetti } from './Celebrations';

/** "Faltam 3 dias", "É amanhã", "É hoje, às 19:00". */
function countdownText(when: Date) {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(when) - startOfDay(new Date())) / 86_400_000);
  if (days <= 0) return `É hoje${when.getHours() || when.getMinutes() ? `, às ${when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}!`;
  if (days === 1) return 'É amanhã!';
  return `Faltam ${days} dias`;
}

/** Palavras que ligam a área do membro às vagas e tarefas avulsas. */
const AREA_WORDS: Record<string, string[]> = {
  programacao: ['program', 'codigo', 'dev', 'gml', 'unity', 'godot', 'gamemaker'],
  arte: ['arte', 'artista', 'pixel', 'sprite', 'ilustra', '2d', '3d', 'tileset', 'concept'],
  som: ['som', 'audio', 'musica', 'sound', 'trilha', 'sfx'],
  narrativa: ['narrativa', 'roteiro', 'escrita', 'dialogo', 'historia'],
  'game design': ['game design', 'design', 'level', 'balance'],
  testes: ['teste', 'qa', 'playtest'],
  divulgacao: ['divulga', 'marketing', 'social', 'instagram'],
};

function matchesArea(text: string, profile: MemberProfile | null) {
  if (!profile) return false;
  const mine = norm(`${profile.leagueRole} ${profile.roleFocus}`);
  const target = norm(text);
  return Object.values(AREA_WORDS).some(words => words.some(w => mine.includes(w)) && words.some(w => target.includes(w)));
}

export default function HomePanel({ user, isAdmin, onNavigate }: { user: User; isAdmin: boolean; onNavigate: (tab: TabType) => void }) {
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [openings, setOpenings] = useState<OpeningItem[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [proposals, setProposals] = useState<ProposalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [jams, setJams] = useState<Jam[]>([]);
  const [surveyDone, setSurveyDone] = useState<boolean | null>(null);
  const [seasonXp, setSeasonXp] = useState<number | null>(null);
  const [games, setGames] = useState<{ total: number; projects: number; jams: number } | null>(null);
  const [news, setNews] = useState<PortalUpdate | null>(null);
  /** Prazo das inscrições do RH, se estiverem abertas e a pessoa ainda não se inscreveu. */
  const [rhDeadline, setRhDeadline] = useState(0);

  useEffect(() => {
    Promise.allSettled([loadMyProfile(user), loadProjects(), loadTasks(), loadOpenings(), loadEvents(), loadMyProposals(user)]).then(([p, pr, t, o, e, pp]) => {
      if (p.status === 'fulfilled') setProfile(p.value);
      if (pr.status === 'fulfilled') setProjects(pr.value);
      if (t.status === 'fulfilled') setTasks(t.value);
      if (o.status === 'fulfilled') setOpenings(o.value);
      if (e.status === 'fulfilled') setEvents(e.value);
      if (pp.status === 'fulfilled') setProposals(pp.value);
      setLoading(false);
      loadMySeason(user, p.status === 'fulfilled' ? p.value?.name : undefined).then(s => setSeasonXp(xpFor(s))).catch(() => undefined);
    });
    loadJams().then(setJams).catch(() => undefined);
    countGames().then(setGames).catch(() => undefined);
    // Mostra a novidade mais recente por 7 dias.
    loadUpdates().then(list => setNews(list.find(u => Date.now() - u.createdAt < 7 * 86_400_000) || null)).catch(() => undefined);
    loadMySurvey(user).then(r => setSurveyDone(!!r)).catch(() => undefined);
    loadConfig().then(async c => { if (isOpen(c) && !(await loadMyApplication(user))) setRhDeadline(c.deadlineAt); }).catch(() => undefined);
  }, [user]);

  const openProject = (projectId?: string) => {
    if (projectId) sessionStorage.setItem('laje_open_project', projectId);
    onNavigate('projects');
  };
  // Propostas respondidas nos últimos 60 dias, ou aprovadas ainda sem projeto criado.
  const proposalNews = proposals.filter(p => p.respondedAt && p.status !== 'recebido'
    && ((daysSince(p.respondedAt) ?? 999) <= 60 || (p.status.startsWith('aprovado') && !p.projectId)));

  const name = profile?.name || user.displayName || user.email?.split('@')[0] || 'membro';
  const myProjects = useMemo(() => projects.filter(p => isInProject(p, user, profile?.name)), [projects, user, profile]);
  const myTasks = tasks.filter(t => isMine(t, user) && !isDone(t) && t.status !== 'cancelada');
  const myDone = tasks.filter(t => isMine(t, user) && isDone(t)).length;
  const upcoming = events.filter(e => new Date(e.date).getTime() >= Date.now() - 3 * 3_600_000).slice(0, 4);
  const openOpenings = openings.filter(o => o.status === 'aberta');
  const forMe = openOpenings.filter(o => matchesArea(`${o.role} ${o.description}`, profile));
  const muralOpen = tasks.filter(t => t.status === 'aberta' && !t.boardStatus);
  const muralForMe = muralOpen.filter(t => matchesArea(`${t.area} ${t.title} ${t.deliverySpecs}`, profile));

  // Vagas e tarefas abertas nos últimos 7 dias, o mesmo prazo do aviso de novidade do portal.
  const fresh = openOpportunities(openings, tasks).filter(o => Date.now() - o.createdAt < 7 * 86_400_000);
  const freshJobs = fresh.filter(o => o.kind === 'vaga').length;
  const freshTasks = fresh.length - freshJobs;
  const freshText = [
    freshJobs ? `${freshJobs} ${freshJobs === 1 ? 'vaga nova' : 'vagas novas'}` : '',
    freshTasks ? `${freshTasks} ${freshTasks === 1 ? 'tarefa nova' : 'tarefas novas'}` : '',
  ].filter(Boolean).join(' e ');

  const leaderWarnings = myProjects
    .filter(p => p.leaderUid === user.uid || norm(p.leader) === norm(profile?.name || user.displayName))
    .flatMap(p => {
      const last = p.devlogs?.[0]?.date || p.lastCheckInDate;
      const age = daysSince(last);
      const out: string[] = [];
      if (age === null) out.push(`${p.name}: nenhum check-in registrado`);
      else if (age > 14) out.push(`${p.name}: check-in atrasado há ${age - 14} dias`);
      if (!p.gddUrl) out.push(`${p.name}: o GDD ainda não está conectado`);
      return out;
    });

  const today = new Date();
  const isBirthday = !!profile?.birthday && dayMonth(profile.birthday) === `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}`;

  // O que vem primeiro: o próximo evento do calendário ou o início/fim de uma jam.
  const nextUp = [
    ...events.filter(e => new Date(e.date).getTime() > Date.now()).map(e => ({ title: e.title, when: new Date(e.date), kind: 'Próximo evento' })),
    ...jams.filter(j => j.phase === 'inscricoes' && j.startsAt).map(j => ({ title: j.title, when: new Date(`${j.startsAt}T00:00:00`), kind: 'Começa a jam' })),
    ...jams.filter(j => j.phase === 'andamento' && j.endsAt).map(j => ({ title: j.title, when: new Date(`${j.endsAt}T23:59:00`), kind: 'Acaba a jam' })),
  ].filter(x => !Number.isNaN(x.when.getTime()) && x.when.getTime() > Date.now() - 12 * 3_600_000)
    .sort((a, b) => a.when.getTime() - b.when.getTime())[0];

  if (loading) return <Loading>Montando o seu painel…</Loading>;

  return (
    <div className="w-full max-w-5xl mx-auto pb-16 text-left">
      <PageHeader
        icon={<Home size={26} />}
        title={`Olá, ${name.split(' ')[0]}!`}
        subtitle={profile?.leagueRole ? `${profile.leagueRole}${profile.course ? ` · ${profile.course}` : ''}` : 'Seu resumo na LAJE'}
      />

      {isBirthday && (
        <>
          <Confetti />
          <div role="status" className="mb-6 p-5 border border-pink-400/40 bg-pink-500/10 flex items-center gap-4">
            <span className="text-4xl" aria-hidden="true">🎂</span>
            <div>
              <div className="text-lg font-bold text-white">Feliz aniversário, {name.split(' ')[0]}!</div>
              <div className="text-sm text-gray-300">A LAJE inteira deseja um dia incrível para você. Que venham muitos jogos pela frente!</div>
            </div>
          </div>
        </>
      )}

      {rhDeadline > 0 && (
        <div className="mb-6 p-4 border border-purple-400/40 bg-purple-500/10 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-gray-100"><b className="text-white">O RH está com inscrições abertas!</b> Participe do processo seletivo até {fmtDate(rhDeadline)}.</span>
          <button className={btn.primary} onClick={() => onNavigate('psel')}>Quero participar <ArrowRight size={13} /></button>
        </div>
      )}

      {news && (
        <button type="button" onClick={() => onNavigate('novidades')} className="w-full text-left mb-6 p-4 border border-sky-400/40 bg-sky-500/10 flex items-center gap-3 cursor-pointer hover:bg-sky-500/15">
          <Megaphone size={20} className="text-sky-300 shrink-0" aria-hidden="true" />
          <span className="min-w-0 text-sm text-gray-100">
            <b className="text-white">Novidade no portal:</b> {news.title}
            <span className="block text-xs text-gray-400">por {news.authorName} · {fmtDate(news.createdAt)}</span>
          </span>
          <ArrowRight size={14} className="ml-auto text-sky-300 shrink-0" aria-hidden="true" />
        </button>
      )}

      {fresh.length > 0 && (
        <button type="button" onClick={() => onNavigate('novidades')} className="w-full text-left mb-6 p-4 border border-amber-400/40 bg-amber-500/10 flex items-center gap-3 cursor-pointer hover:bg-amber-500/15">
          <Briefcase size={20} className="text-amber-300 shrink-0" aria-hidden="true" />
          <span className="min-w-0 text-sm text-gray-100">
            <b className="text-white">{freshText} nesta semana</b>
            <span className="block text-xs text-gray-400 break-words">{fresh.slice(0, 3).map(o => `${o.title} (${o.project})`).join(', ')}{fresh.length > 3 ? ` e mais ${fresh.length - 3}` : ''}</span>
          </span>
          <ArrowRight size={14} className="ml-auto text-amber-300 shrink-0" aria-hidden="true" />
        </button>
      )}

      {surveyDone === false && (
        <div className="mb-6 p-4 border border-emerald-500/40 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-3 text-sm text-gray-100">
            <ClipboardList size={20} className="text-emerald-400 shrink-0" />
            Você ainda não respondeu a Pesquisa 2027. São poucos minutos, quase tudo de marcar, e vale +{XP.survey} XP.
          </span>
          <button className={btn.primary} onClick={() => onNavigate('pesquisa')}>Responder <ArrowRight size={13} /></button>
        </div>
      )}

      <div className={`grid gap-4 mb-8 ${nextUp ? 'lg:grid-cols-2' : ''}`}>
        {seasonXp !== null && (
          <button type="button" onClick={() => onNavigate('temporada')} className="text-left cursor-pointer group" aria-label="Abrir a Temporada">
            <LevelCard xp={seasonXp} compact />
            <span className={`mt-2 inline-flex items-center gap-1 text-xs text-emerald-300 group-hover:underline ${mono}`}><Sparkles size={12} /> Ver ranking e conquistas</span>
          </button>
        )}
        {nextUp && (
          <div className={`${panel} p-5 flex items-center gap-4 border-l-4 border-l-amber-400`}>
            <Hourglass size={28} className="text-amber-300 shrink-0" />
            <div className="min-w-0">
              <div className={`text-[11px] ${mono} uppercase text-gray-400`}>{nextUp.kind}</div>
              <div className="text-2xl font-bold text-white">{countdownText(nextUp.when)}</div>
              <div className="text-sm text-gray-300 truncate">{nextUp.title} · {fmtDate(nextUp.when.getTime(), true)}</div>
            </div>
          </div>
        )}
      </div>

      {games && games.total > 0 && (
        <div className={`${panel} mb-8 p-6 flex flex-wrap items-center gap-6 bg-[linear-gradient(120deg,rgba(16,185,129,0.12),transparent_55%)]`}>
          <div className="text-6xl md:text-7xl font-bold text-emerald-300 leading-none tabular-nums">{games.total}</div>
          <div>
            <div className="text-xl font-bold text-white">{games.total === 1 ? 'jogo feito' : 'jogos feitos'} pela LAJE</div>
            <div className="text-sm text-gray-400">{games.projects} de projetos concluídos ou publicados · {games.jams} de game jams</div>
          </div>
          <Gamepad2 size={48} className="ml-auto text-emerald-500/40 hidden sm:block" aria-hidden="true" />
        </div>
      )}

      {!profile && (
        <div className="mb-8 p-4 border border-amber-500/40 bg-amber-500/10 text-sm text-amber-100 flex flex-wrap items-center justify-between gap-3">
          <span>Você ainda não preencheu o Formulário RH. Com ele, o painel sugere vagas e tarefas da sua área.</span>
          <button className={btn.amber} onClick={() => onNavigate('form')}>Preencher agora <ArrowRight size={13} /></button>
        </div>
      )}

      {proposalNews.map(p => {
        const approved = p.status === 'aprovado' || p.status === 'aprovado com escopo menor';
        const tone = approved ? 'border-emerald-500/40 bg-emerald-500/10' : p.status === 'não aprovado' ? 'border-gray-700 bg-[rgba(255,255,255,0.02)]' : 'border-amber-500/40 bg-amber-500/10';
        return (
          <div key={p.id} className={`mb-6 p-4 border ${tone} flex flex-wrap items-center justify-between gap-3`}>
            <div className="flex items-start gap-3 min-w-0">
              {approved ? <PartyPopper size={20} className="text-emerald-400 shrink-0 mt-0.5" /> : <MessageSquareText size={20} className="text-amber-300 shrink-0 mt-0.5" />}
              <div className="min-w-0">
                <div className="font-bold text-white">
                  {approved ? `Sua proposta "${p.projectTitle}" foi aprovada!` : `A diretoria respondeu sua proposta "${p.projectTitle}"`}
                </div>
                <div className="text-sm text-gray-300">
                  {p.status === 'aprovado com escopo menor' ? 'Aprovada com escopo menor. ' : !approved ? `Decisão: ${p.status}. ` : ''}
                  {approved && !p.projectId ? 'A diretoria vai criar a página do projeto em breve.' : ''}
                  {approved && p.projectId ? 'A página do projeto já existe e você é o líder.' : ''}
                </div>
                {p.boardFeedback && <div className="text-xs text-gray-400 mt-1">Retorno da diretoria: {p.boardFeedback}</div>}
              </div>
            </div>
            {approved && p.projectId
              ? <button className={btn.primary} onClick={() => openProject(p.projectId)}>Abrir página do projeto <ArrowRight size={13} /></button>
              : <button className={btn.ghost} onClick={() => onNavigate('projects')}>Ver proposta</button>}
          </div>
        );
      })}

      {leaderWarnings.length > 0 && (
        <div role="status" className="mb-8 flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 border border-amber-500/40 bg-amber-500/10 text-sm">
          <span className="inline-flex items-center gap-2 text-amber-300 font-bold"><AlertTriangle size={14} /> Seus projetos precisam de atenção</span>
          {leaderWarnings.map(w => <span key={w} className="text-gray-100">{w}</span>)}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
        <Stat label="Tarefas abertas" value={myTasks.length} tone="text-emerald-300" />
        <Stat label="Tarefas entregues" value={myDone} />
        <Stat label="Meus projetos" value={myProjects.length} />
        <Stat label="Próximos eventos" value={upcoming.length} />
      </div>

      <div className="grid gap-10 lg:grid-cols-2">
        <section>
          <SectionTitle title="Minhas tarefas" subtitle="O que está com você, em todos os projetos." />
          {myTasks.length ? (
            <ul className="space-y-2">
              {myTasks.slice(0, 8).map(t => (
                <li key={t.id} className={`${panel} p-3 flex flex-wrap items-center justify-between gap-2`}>
                  <div className="min-w-0">
                    <div className="text-sm text-gray-100 font-medium">{t.title}</div>
                    <div className="text-xs text-gray-500">{t.projectName}{t.deadline ? ` · prazo ${fmtDate(t.deadline)}` : ''}</div>
                  </div>
                  <span className={`${chip} ${t.boardStatus === 'doing' || t.status === 'pegaram' ? chipColor.amber : chipColor.gray}`}>
                    {t.boardStatus === 'doing' || t.status === 'pegaram' ? 'Fazendo' : 'A fazer'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty action={<button className={btn.soft} onClick={() => onNavigate('projects')}><Kanban size={13} /> Ver o mural</button>}>
              Nenhuma tarefa com você agora.
            </Empty>
          )}
        </section>

        <section>
          <SectionTitle title="Próximos eventos" />
          {upcoming.length ? (
            <ul className="space-y-2">
              {upcoming.map(e => (
                <li key={e.id} className={`${panel} p-3 flex items-start gap-3`}>
                  <CalendarDays size={16} className="text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-sm text-gray-100 font-medium">{e.title}</div>
                    <div className="text-xs text-gray-500">{fmtDate(e.date, true)} · {e.duration || '1 hora'}</div>
                  </div>
                </li>
              ))}
            </ul>
          ) : <Empty action={<button className={btn.ghost} onClick={() => onNavigate('calendar')}>Abrir calendário</button>}>Nenhum evento marcado.</Empty>}
        </section>

        <section>
          <SectionTitle title="Meus projetos" />
          {myProjects.length ? (
            <ul className="space-y-2">
              {myProjects.map(p => (
                <li key={p.id} className={`${panel} p-3 flex items-center justify-between gap-2`}>
                  <div className="flex items-center gap-3 min-w-0">
                    <Gamepad2 size={16} className="text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm text-gray-100 font-medium truncate">{p.name}</div>
                      <div className="text-xs text-gray-500">{p.genre} · {p.engine}</div>
                    </div>
                  </div>
                  <span className={`${chip} ${chipColor.green}`}>{p.status}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty action={<button className={btn.amber} onClick={() => onNavigate('projects')}><Briefcase size={13} /> Ver vagas</button>}>
              Você ainda não está em nenhum projeto.
            </Empty>
          )}
        </section>

        <section>
          <SectionTitle
            title={forMe.length || muralForMe.length ? 'Oportunidades na sua área' : 'Oportunidades abertas'}
            subtitle={profile?.leagueRole ? `Pelo que você marcou no Formulário RH: ${profile.leagueRole}.` : undefined}
          />
          {(() => {
            const list = [
              ...(forMe.length ? forMe : openOpenings).slice(0, 3).map(o => ({ key: `o-${o.id}`, kind: 'Vaga', title: o.role, project: o.projectName, color: chipColor.amber })),
              ...(muralForMe.length ? muralForMe : muralOpen).slice(0, 3).map(t => ({ key: `t-${t.id}`, kind: 'Tarefa avulsa', title: t.title, project: t.projectName, color: chipColor.green })),
            ];
            return list.length ? (
              <ul className="space-y-2">
                {list.map(item => (
                  <li key={item.key} className={`${panel} p-3 flex flex-wrap items-center justify-between gap-2`}>
                    <div className="min-w-0">
                      <div className="text-sm text-gray-100 font-medium">{item.title}</div>
                      <div className="text-xs text-gray-500">{item.project}</div>
                    </div>
                    <span className={`${chip} ${item.color}`}>{item.kind}</span>
                  </li>
                ))}
                <li><button className={btn.ghost} onClick={() => onNavigate('projects')}>Ver todas <ArrowRight size={13} /></button></li>
              </ul>
            ) : <Empty>Nenhuma vaga ou tarefa avulsa aberta agora.</Empty>;
          })()}
        </section>
      </div>

      {isAdmin && (
        <p className={`mt-10 text-xs text-gray-500 ${mono}`}>
          <CheckCircle2 size={12} className="inline mr-1 text-emerald-500" />
          Diretoria: a visão geral de todos os projetos está em "Saúde dos projetos".
        </p>
      )}
    </div>
  );
}
