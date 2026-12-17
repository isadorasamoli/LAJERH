import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { ArrowLeft, Copy, Download, History } from 'lucide-react';
import { toast } from 'react-hot-toast';
import type { TabType } from '../App';
import { loadMyProfile } from '../lib/portal';
import {
  Activity, Profile, achievementsFor, inRange, levelFor, loadMyActivity, statsFrom, touchProfile, xpFor, yearRange,
} from '../lib/season';
import { Avatar } from './SeasonPage';
import { Loading, PageHeader, btn, mono, panel } from './PortalUI';

const FIRST_YEAR = 2026;

/** Uma frase para resumir o ano, puxada pelo que a pessoa mais fez. */
function vibe(s: { tasks: number; events: number; jams: number; projects: number; thanks: number }) {
  const total = s.tasks + s.events + s.jams + s.projects + s.thanks;
  if (!total) return 'Seu ano na LAJE está só começando. O próximo é seu!';
  const top = Object.entries({ tasks: s.tasks, events: s.events * 0.8, jams: s.jams * 2, projects: s.projects * 1.5, thanks: s.thanks })
    .sort((a, b) => b[1] - a[1])[0][0];
  return {
    tasks: 'Você foi pura mão na massa: tarefa pegou, tarefa saiu.',
    events: 'Você estava em todas: presença garantida nos eventos.',
    jams: 'Jam é com você: noites viradas e jogo entregue.',
    projects: 'Você mergulhou nos projetos e fez a liga andar.',
    thanks: 'Você foi a pessoa que todo mundo quis agradecer.',
  }[top]!;
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export default function Retrospective({ user, onNavigate }: { user: User; onNavigate: (tab: TabType) => void }) {
  const now = new Date().getFullYear();
  const years = Array.from({ length: Math.max(1, now - FIRST_YEAR + 1) }, (_, i) => now - i);
  const [year, setYear] = useState(now);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    loadMyProfile(user).catch(() => null).then(p => loadMyActivity(user, p?.name)).then(setActivity).catch(() => toast.error('Não consegui montar a retrospectiva.'));
    touchProfile(user).then(setProfile).catch(() => undefined);
  }, [user]);

  const data = useMemo(() => {
    if (!activity) return null;
    const range = yearRange(year);
    const r = inRange(activity, range);
    const stats = statsFrom(activity, range);
    const xp = xpFor(stats);
    return {
      r, stats, xp, level: levelFor(xp),
      achievements: achievementsFor(stats).filter(a => a.unlocked && !a.secret),
      thanksCount: r.thanks.length,
      vibe: vibe({ ...stats, thanks: r.thanks.length }),
    };
  }, [activity, year]);

  if (!data) return <Loading>Montando a sua retrospectiva…</Loading>;
  const name = profile?.name || user.displayName || 'Membro';
  const numbers = [
    { label: 'tarefas entregues', value: data.stats.tasks },
    { label: 'eventos', value: data.stats.events },
    { label: 'game jams', value: data.stats.jams },
    { label: 'jogos enviados', value: data.stats.jamGames },
    { label: 'projetos', value: data.stats.projects },
    { label: '"valeu!" recebidos', value: data.thanksCount },
  ];

  const shareText = [
    `Meu ${year} na LAJE 🎮`,
    ...numbers.filter(n => n.value).map(n => `• ${n.value} ${n.label}`),
    `Nível ${data.level.number}: ${data.level.name} (${data.xp} XP)`,
    data.vibe,
    '#LAJE #GameDev #UFPE',
  ].join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success('Texto copiado!');
    } catch {
      toast.error('Não consegui copiar.');
    }
  };

  const downloadImage = async () => {
    const W = 1080, H = 1350;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    if (!g) return;
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0c0c0e'); bg.addColorStop(1, '#063b2c');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#10b981'; g.lineWidth = 8; g.strokeRect(32, 32, W - 64, H - 64);

    const logo = await loadImage('./laje.png');
    if (logo) g.drawImage(logo, 80, 80, 120, 120);
    g.fillStyle = '#34d399'; g.font = 'bold 30px Inter, sans-serif';
    g.fillText('RETROSPECTIVA LAJE', 230, 130);
    g.fillStyle = '#f2f2f2'; g.font = 'bold 72px Inter, sans-serif';
    g.fillText(String(year), 230, 200);

    g.font = '90px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    g.fillText(profile?.avatar || '🎮', 80, 340);
    g.fillStyle = '#f2f2f2'; g.font = 'bold 52px Inter, sans-serif';
    g.fillText(name.slice(0, 28), 200, 300);
    g.fillStyle = '#34d399'; g.font = '34px Inter, sans-serif';
    g.fillText(`Nível ${data.level.number} · ${data.level.name} · ${data.xp} XP`, 200, 350);

    numbers.forEach((n, i) => {
      const x = 80 + (i % 2) * 470, y = 440 + Math.floor(i / 2) * 200;
      g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x, y, 450, 170);
      g.fillStyle = '#f2f2f2'; g.font = 'bold 88px Inter, sans-serif'; g.fillText(String(n.value), x + 30, y + 100);
      g.fillStyle = '#a1a1aa'; g.font = '30px Inter, sans-serif'; g.fillText(n.label, x + 30, y + 145);
    });

    g.fillStyle = '#f2f2f2'; g.font = 'italic 36px Inter, sans-serif';
    const words = data.vibe.split(' ');
    let line = '', y = 1110;
    for (const w of words) {
      if (g.measureText(`${line}${w} `).width > W - 160) { g.fillText(line, 80, y); line = ''; y += 48; }
      line += `${w} `;
    }
    g.fillText(line, 80, y);
    g.fillStyle = '#34d399'; g.font = '28px Inter, sans-serif';
    g.fillText('Liga Acadêmica de Jogos Eletrônicos · UFPE', 80, H - 80);

    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `retrospectiva-laje-${year}.png`;
    a.click();
  };

  return (
    <div className="w-full max-w-4xl mx-auto pb-16 text-left">
      <PageHeader
        icon={<History size={26} />}
        title={`Seu ${year} na LAJE`}
        subtitle="Tudo o que você fez na liga no ano, pronto para postar"
        actions={<>
          <button className={btn.ghost} onClick={() => onNavigate('temporada')}><ArrowLeft size={13} /> Temporada</button>
          {years.length > 1 && (
            <select aria-label="Ano" value={year} onChange={e => setYear(Number(e.target.value))} className="bg-gray-800 border border-gray-700 text-sm text-gray-100 px-2 py-1.5">
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          )}
        </>}
      />

      <div className={`${panel} p-6 md:p-8 bg-[linear-gradient(135deg,rgba(16,185,129,0.12),transparent_60%)] border-emerald-500/30`}>
        <div className="flex items-center gap-4">
          <Avatar profile={profile} size="lg" />
          <div className="min-w-0">
            <div className={`text-[11px] ${mono} uppercase tracking-[0.2em] text-emerald-300`}>Retrospectiva {year}</div>
            <div className="text-2xl md:text-3xl font-bold text-white truncate">{name}</div>
            <div className="text-sm text-gray-300">Nível {data.level.number} · {data.level.name} · <b className="text-emerald-300">{data.xp} XP</b> no ano</div>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-2 md:grid-cols-3 gap-3">
          {numbers.map(n => (
            <div key={n.label} className="p-4 bg-[rgba(255,255,255,0.04)]">
              <div className="text-4xl font-bold text-white">{n.value}</div>
              <div className="text-xs text-gray-400">{n.label}</div>
            </div>
          ))}
        </div>

        <p className="mt-8 text-lg italic text-gray-100">"{data.vibe}"</p>

        <div className="mt-8 grid gap-6 md:grid-cols-2 text-sm">
          {!!data.r.events.length && (
            <div>
              <div className="text-xs text-gray-400 mb-2">Eventos em que você esteve</div>
              <ul className="space-y-1 text-gray-100">{data.r.events.slice(0, 6).map((e, i) => <li key={i}>• {e.eventTitle}</li>)}</ul>
            </div>
          )}
          {!!activity!.projects.length && (
            <div>
              <div className="text-xs text-gray-400 mb-2">Projetos</div>
              <ul className="space-y-1 text-gray-100">{activity!.projects.slice(0, 6).map(p => <li key={p.id}>• {p.name}</li>)}</ul>
            </div>
          )}
          {!!data.r.teams.length && (
            <div>
              <div className="text-xs text-gray-400 mb-2">Game jams</div>
              <ul className="space-y-1 text-gray-100">{data.r.teams.map(t => <li key={t.id}>• {activity!.jams.find(j => j.id === t.jamId)?.title || 'Jam'} com {t.name}{t.gameTitle ? `: ${t.gameTitle}` : ''}</li>)}</ul>
            </div>
          )}
          {!!data.achievements.length && (
            <div>
              <div className="text-xs text-gray-400 mb-2">Conquistas</div>
              <ul className="space-y-1 text-gray-100">{data.achievements.map(a => <li key={a.id}>🏅 {a.title}</li>)}</ul>
            </div>
          )}
        </div>

        {!!data.r.thanks.length && (
          <div className="mt-8">
            <div className="text-xs text-gray-400 mb-2">Alguns "valeu!" que você recebeu</div>
            <ul className="grid gap-2 md:grid-cols-2">
              {data.r.thanks.slice(0, 4).map(t => <li key={t.id} className="p-3 bg-[rgba(255,255,255,0.04)] text-sm text-gray-100">"{t.message}" <span className="text-gray-500">({t.fromName})</span></li>)}
            </ul>
          </div>
        )}
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        <button className={btn.primary} onClick={() => void downloadImage()}><Download size={13} /> Baixar imagem para postar</button>
        <button className={btn.soft} onClick={() => void copy()}><Copy size={13} /> Copiar texto</button>
      </div>
    </div>
  );
}
