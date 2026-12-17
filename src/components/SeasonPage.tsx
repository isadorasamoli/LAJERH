import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Award, CalendarCheck, ClipboardList, Crown, Gamepad2, Heart, History, Lock, Palette, RefreshCw, Rocket, Sparkles, Star, Trophy, Users, Wrench,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import type { TabType } from '../App';
import { fmtDate, loadMyProfile } from '../lib/portal';
import {
  AVATARS, Achievement, FRAMES, Profile, Ranking, RankingEntry, Season, SeasonStats, XP, XP_RULES, achievementsFor, currentSeason,
  isPreSeason, levelFor, loadMySeason, loadProfiles, loadRanking, pastSeasons, rebuildRanking, refreshRankingIfStale, saveProfileLook,
  titlesFor, touchProfile, xpFor,
} from '../lib/season';
import { Empty, Loading, PageHeader, SectionTitle, btn, chip, chipColor, mono, panel } from './PortalUI';

const ICONS: Record<string, typeof Award> = {
  survey: ClipboardList, task1: Wrench, task5: Rocket, event1: CalendarCheck, event5: Star,
  project: Users, jam: Trophy, jamGame: Gamepad2, thanks: Heart, secret: Sparkles,
};

const SIZES = { sm: 'w-8 h-8 text-lg border', md: 'w-12 h-12 text-2xl border-2', lg: 'w-20 h-20 text-5xl border-[3px]' };

/** Avatar com a moldura escolhida. Sem perfil, mostra o controle padrão. */
export function Avatar({ profile, size = 'md' }: { profile?: Pick<Profile, 'avatar' | 'frame'> | null; size?: keyof typeof SIZES }) {
  const frame = FRAMES.find(f => f.id === (profile?.frame || '')) || FRAMES[0];
  return (
    <span aria-hidden="true" className={`${SIZES[size]} ${frame.style} shrink-0 inline-flex items-center justify-center bg-[rgba(255,255,255,0.04)] leading-none select-none`}>
      {profile?.avatar || '🎮'}
    </span>
  );
}

/** Nível e barra de XP. Usada aqui e no "Meu painel". */
export function LevelCard({ xp, compact = false, season = currentSeason() }: { xp: number; compact?: boolean; season?: Season }) {
  const level = levelFor(xp);
  return (
    <div className={`${panel} p-5 border-l-4 border-l-emerald-500`}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className={`text-[11px] ${mono} uppercase text-gray-400`}>{season.name} · Nível {level.number}</div>
          <div className={`${compact ? 'text-xl' : 'text-2xl'} font-bold text-white`}>{level.name}</div>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-emerald-300">{xp} XP</div>
          <div className="text-xs text-gray-400">{level.next === null ? 'Nível máximo!' : `Faltam ${level.next - xp} XP para o nível ${level.number + 1}`}</div>
        </div>
      </div>
      <div
        className="mt-3 h-2.5 bg-[rgba(255,255,255,0.06)] overflow-hidden"
        role="progressbar" aria-label="Progresso até o próximo nível" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level.progress * 100)}
      >
        <div className="h-full bg-emerald-500 transition-[width] duration-700" style={{ width: `${Math.max(3, level.progress * 100)}%` }} />
      </div>
    </div>
  );
}

export function AchievementGrid({ items }: { items: Achievement[] }) {
  return (
    <ul className="grid gap-3 grid-cols-2 md:grid-cols-3">
      {items.map(a => {
        const Icon = a.unlocked ? ICONS[a.id] || Award : Lock;
        const hidden = a.secret && !a.unlocked;
        return (
          <li key={a.id} className={`${panel} p-4 flex items-start gap-3 ${a.unlocked ? 'border-emerald-500/40 bg-emerald-500/5' : 'opacity-60'}`}>
            <span className={`p-2 shrink-0 ${a.unlocked ? 'bg-emerald-500/15 text-emerald-300' : 'bg-gray-800 text-gray-500'}`}><Icon size={18} /></span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white">{hidden ? '???' : a.title}</div>
              <div className="text-xs text-gray-400 break-words">{a.unlocked ? 'Desbloqueada' : hidden ? 'Conquista secreta' : a.how}</div>
              {hidden && <div className="text-xs text-gray-500 mt-1 italic">{a.how}</div>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Pódio dos três primeiros. */
export function Podium({ entries, profiles, highlightUid }: { entries: RankingEntry[]; profiles: Map<string, Profile>; highlightUid?: string }) {
  const top = entries.slice(0, 3);
  if (!top.length) return null;
  // Ordem visual: 2º, 1º, 3º.
  const order = [top[1], top[0], top[2]];
  const heights = ['h-20', 'h-28', 'h-14'];
  const places = [2, 1, 3];
  return (
    <div className="grid grid-cols-3 items-end gap-2 sm:gap-4">
      {order.map((e, i) => e ? (
        <div key={`${e.uid}-${e.name}`} className="flex flex-col items-center text-center min-w-0">
          {places[i] === 1 && <Crown size={22} className="text-amber-300 mb-1" aria-hidden="true" />}
          <Avatar profile={profiles.get(e.uid)} size={places[i] === 1 ? 'lg' : 'md'} />
          <div className={`mt-2 text-sm font-bold truncate max-w-full ${e.uid && e.uid === highlightUid ? 'text-emerald-300' : 'text-white'}`}>{e.name}</div>
          {profiles.get(e.uid)?.title && <div className="text-[11px] text-gray-400 truncate max-w-full">{profiles.get(e.uid)!.title}</div>}
          <div className="text-xs text-emerald-300 font-bold">{e.xp} XP</div>
          <div className={`mt-2 w-full ${heights[i]} flex items-start justify-center pt-2 text-2xl font-bold border-t-4 ${
            places[i] === 1 ? 'bg-amber-400/15 border-amber-400 text-amber-200' : places[i] === 2 ? 'bg-gray-300/10 border-gray-300 text-gray-200' : 'bg-[#cd7f32]/15 border-[#cd7f32] text-[#e6a66a]'
          }`}>{places[i]}º</div>
        </div>
      ) : <div key={i} />)}
    </div>
  );
}

function ProfileEditor({ user, profile, achievements, onSaved }: { user: User; profile: Profile; achievements: Achievement[]; onSaved: (p: Profile) => void }) {
  const [look, setLook] = useState({ avatar: profile.avatar, title: profile.title, frame: profile.frame });
  const [saving, setSaving] = useState(false);
  const titles = titlesFor(profile.bestLevel, achievements);
  const changed = look.avatar !== profile.avatar || look.title !== profile.title || look.frame !== profile.frame;

  const save = async () => {
    setSaving(true);
    try {
      onSaved(await saveProfileLook(user, profile, look));
      toast.success('Perfil salvo!');
    } catch (err) {
      console.error(err);
      toast.error('Não consegui salvar o perfil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`${panel} p-5`}>
      <div className="flex items-center gap-4 mb-5">
        <Avatar profile={look} size="lg" />
        <div className="min-w-0">
          <div className="text-lg font-bold text-white truncate">{profile.name}</div>
          <div className="text-sm text-emerald-300">{look.title || 'Sem título'}</div>
          <div className="text-xs text-gray-500">Melhor nível já alcançado: {profile.bestLevel}</div>
        </div>
      </div>

      <div className="text-xs text-gray-400 mb-2">Avatar</div>
      <div className="flex flex-wrap gap-1.5 mb-5" role="radiogroup" aria-label="Avatar">
        {AVATARS.map(a => {
          const locked = a.level > profile.bestLevel;
          const selected = look.avatar === a.emoji;
          return (
            <button
              key={a.emoji} type="button" role="radio" aria-checked={selected} disabled={locked}
              title={locked ? `Libera no nível ${a.level}` : undefined}
              aria-label={locked ? `Bloqueado até o nível ${a.level}` : `Avatar ${a.emoji}`}
              onClick={() => setLook(l => ({ ...l, avatar: a.emoji }))}
              className={`relative w-10 h-10 text-xl flex items-center justify-center border ${selected ? 'border-emerald-400 bg-emerald-500/15' : 'border-[var(--color-ink-faint)]'} ${locked ? 'opacity-30 cursor-not-allowed grayscale' : 'cursor-pointer hover:border-emerald-500/60'}`}
            >
              {a.emoji}
              {locked && <span className="absolute -bottom-1 -right-1 text-[9px] bg-gray-900 px-0.5 text-gray-300">{a.level}</span>}
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-xs text-gray-400">
          Título
          <select className="mt-1 w-full bg-[rgba(255,255,255,0.04)] border border-[var(--color-ink-faint)] text-sm text-gray-100 px-2 py-2" value={look.title} onChange={e => setLook(l => ({ ...l, title: e.target.value }))}>
            <option value="">Sem título</option>
            {titles.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-400">
          Moldura
          <select className="mt-1 w-full bg-[rgba(255,255,255,0.04)] border border-[var(--color-ink-faint)] text-sm text-gray-100 px-2 py-2" value={look.frame} onChange={e => setLook(l => ({ ...l, frame: e.target.value }))}>
            {FRAMES.map(f => <option key={f.id} value={f.id} disabled={f.level > profile.bestLevel}>{f.label}{f.level > profile.bestLevel ? ` (nível ${f.level})` : ''}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-3 text-xs text-gray-500">Subindo de nível você libera mais avatares, títulos e molduras. Eles continuam seus quando a temporada vira.</p>
      <button className={`${btn.primary} mt-4`} disabled={!changed || saving} onClick={() => void save()}>{saving ? 'Salvando…' : 'Salvar perfil'}</button>
    </div>
  );
}

export default function SeasonPage({ user, isAdmin, onNavigate }: { user: User; isAdmin: boolean; onNavigate: (tab: TabType) => void }) {
  const season = useMemo(() => currentSeason(), []);
  const [stats, setStats] = useState<SeasonStats | null>(null);
  const [ranking, setRanking] = useState<Ranking | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [history, setHistory] = useState<Array<{ season: Season; ranking: Ranking }>>([]);
  const [rebuilding, setRebuilding] = useState(false);

  useEffect(() => {
    loadMyProfile(user).catch(() => null).then(p => loadMySeason(user, p?.name, season)).then(s => {
      setStats(s);
      return touchProfile(user, levelFor(xpFor(s)).number).then(setProfile);
    }).catch(err => { console.error(err); setStats(prev => prev || null); });
    loadProfiles().then(setProfiles).catch(() => undefined);
    loadRanking(season)
      .catch(() => null)
      .then(r => (isAdmin ? refreshRankingIfStale(r) : r))
      .then(setRanking);
    Promise.all(pastSeasons().slice(0, 6).map(s => loadRanking(s).catch(() => null).then(r => (r?.entries.length ? { season: s, ranking: r } : null))))
      .then(list => setHistory(list.filter((x): x is { season: Season; ranking: Ranking } => !!x)));
  }, [user, isAdmin, season]);

  const byUid = useMemo(() => {
    const map = new Map(profiles.map(p => [p.uid, p]));
    if (profile) map.set(profile.uid, profile);
    return map;
  }, [profiles, profile]);

  const rebuild = async () => {
    setRebuilding(true);
    try {
      setRanking(await rebuildRanking(season));
      toast.success('Ranking atualizado.');
    } catch (err) {
      console.error(err);
      toast.error('Não consegui atualizar o ranking.');
    } finally {
      setRebuilding(false);
    }
  };

  if (!stats || ranking === undefined) return <Loading>Carregando a temporada…</Loading>;
  const xp = xpFor(stats);
  const achievements = achievementsFor(stats);
  const myPlace = ranking?.entries.findIndex(e => e.uid && e.uid === user.uid) ?? -1;

  return (
    <div className="w-full max-w-5xl mx-auto pb-16 text-left">
      <PageHeader
        icon={<Sparkles size={26} />}
        title={season.name}
        subtitle="Ganhe XP participando da liga, suba de nível e desbloqueie conquistas. O XP zera a cada semestre."
        actions={<>
          <button className={btn.soft} onClick={() => onNavigate('retrospectiva')}><History size={13} /> Sua retrospectiva</button>
          <button className={btn.soft} onClick={() => onNavigate('mural')}><Heart size={13} /> Mural de "valeu!"</button>
          {isAdmin && <button className={btn.ghost} disabled={rebuilding} onClick={() => void rebuild()}><RefreshCw size={13} /> {rebuilding ? 'Atualizando…' : 'Atualizar ranking'}</button>}
        </>}
      />

      {isPreSeason(season) && (
        <p className="mb-6 p-4 border border-amber-500/40 bg-amber-500/10 text-sm text-amber-100" role="status">
          Pré-temporada: a contagem de tarefas, eventos, jams e agradecimentos começa em {fmtDate(season.start)}. Projetos e a Pesquisa 2027 já valem XP.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-[2fr_1fr] mb-10">
        <LevelCard xp={xp} season={season} />
        <div className={`${panel} p-5 flex flex-col justify-center`}>
          <div className={`text-[11px] ${mono} uppercase text-gray-400`}>Sua posição</div>
          <div className="text-2xl font-bold text-white">{myPlace >= 0 ? `${myPlace + 1}º lugar` : '—'}</div>
          <div className="text-xs text-gray-400">{myPlace >= 0 ? `de ${ranking!.entries.length} no ranking` : 'Aparece quando o ranking for atualizado com o seu XP.'}</div>
        </div>
      </div>

      {!stats.survey && (
        <div className="mb-10 p-4 border border-emerald-500/40 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-gray-100">XP fácil: responda a Pesquisa 2027 e ganhe +{XP.survey} XP.</span>
          <button className={btn.primary} onClick={() => onNavigate('pesquisa')}>Responder agora</button>
        </div>
      )}

      {!!ranking?.entries.length && (
        <section className="mb-10">
          <SectionTitle title="Pódio" subtitle="Quem estiver aqui no fim do semestre é premiado na confra!" />
          <div className={`${panel} p-5 pt-6`}><Podium entries={ranking.entries} profiles={byUid} highlightUid={user.uid} /></div>
        </section>
      )}

      <div className="grid gap-10 lg:grid-cols-[3fr_2fr]">
        <section>
          <SectionTitle title="Ranking" subtitle={ranking ? `Atualizado em ${fmtDate(ranking.updatedAt, true)}. Só aparece quem já tem XP.` : undefined} />
          {!ranking?.entries.length ? <Empty>O ranking aparece quando alguém da diretoria abrir a Temporada e houver XP.</Empty> : (
            <ol className={`${panel} divide-y divide-[var(--color-ink-faint)]`}>
              {ranking.entries.slice(0, 30).map((e, i) => {
                const me = e.uid && e.uid === user.uid;
                const p = byUid.get(e.uid);
                return (
                  <li key={`${e.uid}-${e.name}-${i}`} className={`px-4 py-2.5 flex items-center gap-3 ${me ? 'bg-emerald-500/10' : ''}`}>
                    <span className={`w-7 text-center font-bold shrink-0 ${i < 3 ? 'text-amber-300' : 'text-gray-500'}`}>{['🥇', '🥈', '🥉'][i] || `${i + 1}º`}</span>
                    <Avatar profile={p} size="sm" />
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-sm text-gray-100">{e.name}{me && <span className={`${chip} ${chipColor.green} ml-2`}>você</span>}</span>
                      {p?.title && <span className="block truncate text-[11px] text-gray-500">{p.title}</span>}
                    </span>
                    <span className={`${chip} ${chipColor.gray} shrink-0`}>Nv. {levelFor(e.xp).number}</span>
                    <b className="text-sm text-emerald-300 w-16 text-right shrink-0">{e.xp} XP</b>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section>
          <SectionTitle title="Como ganhar XP" />
          <ul className={`${panel} divide-y divide-[var(--color-ink-faint)]`}>
            {XP_RULES.map(r => (
              <li key={r.label} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm text-gray-100">{r.label}</div>
                  <div className="text-xs text-gray-500">{r.note}</div>
                </div>
                <b className="text-sm text-emerald-300 shrink-0">{r.xp ? `+${r.xp}` : "variável"}</b>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="mt-10">
        <SectionTitle title="Seu perfil" subtitle="Aparece no ranking, no pódio e no mural de &quot;valeu!&quot;." />
        {profile ? <ProfileEditor user={user} profile={profile} achievements={achievements} onSaved={setProfile} /> : <Empty><Palette size={14} className="inline mr-1" />Carregando o seu perfil…</Empty>}
      </section>

      <section className="mt-10">
        <SectionTitle title="Suas conquistas" subtitle="Também aparecem no seu portfólio." />
        <AchievementGrid items={achievements} />
      </section>

      {history.length > 0 && (
        <section className="mt-10">
          <SectionTitle title="Hall da fama" subtitle="Pódios das temporadas que já acabaram." />
          <div className="grid gap-4 md:grid-cols-2">
            {history.map(h => (
              <div key={h.season.id} className={`${panel} p-5`}>
                <div className={`text-[11px] ${mono} uppercase text-gray-400 mb-4`}>{h.season.name}</div>
                <Podium entries={h.ranking.entries} profiles={byUid} highlightUid={user.uid} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
