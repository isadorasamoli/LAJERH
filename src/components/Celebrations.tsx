/**
 * Efeitos comemorativos do portal: confete e o easter egg do logo.
 * Quem pede menos movimento no sistema vê só a mensagem, sem animação.
 */
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { unlockSecret } from '../lib/season';

const COLORS = ['#10b981', '#34d399', '#f59e0b', '#f472b6', '#60a5fa', '#a78bfa', '#f2f2f2'];
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function Confetti({ pieces = 90, seconds = 6 }: { pieces?: number; seconds?: number }) {
  const [on, setOn] = useState(!reducedMotion());
  useEffect(() => {
    const t = window.setTimeout(() => setOn(false), seconds * 1000 + 1500);
    return () => window.clearTimeout(t);
  }, [seconds]);
  const bits = useMemo(() => Array.from({ length: pieces }, (_, i) => ({
    left: Math.random() * 100,
    delay: Math.random() * (seconds * 0.6),
    duration: 2.5 + Math.random() * 2.5,
    size: 6 + Math.random() * 7,
    color: COLORS[i % COLORS.length],
    drift: (Math.random() - 0.5) * 160,
    round: Math.random() > 0.6,
  })), [pieces, seconds]);
  if (!on) return null;
  return (
    <div aria-hidden="true" className="fixed inset-0 pointer-events-none overflow-hidden z-[300]">
      <style>{`@keyframes laje-fall { 0% { transform: translate(0, -5vh) rotate(0deg); opacity: 1; } 100% { transform: translate(var(--drift), 105vh) rotate(720deg); opacity: .9; } }`}</style>
      {bits.map((b, i) => (
        <span
          key={i}
          style={{
            position: 'absolute', top: 0, left: `${b.left}%`, width: b.size, height: b.size * (b.round ? 1 : 0.45),
            background: b.color, borderRadius: b.round ? '50%' : 1, ['--drift' as string]: `${b.drift}px`,
            animation: `laje-fall ${b.duration}s ${b.delay}s linear both`,
          }}
        />
      ))}
    </div>
  );
}

/**
 * 7 cliques (ou toques) rápidos no logo do topo mostram a surpresa, no computador e no celular.
 * O logo precisa ter data-easter-egg.
 */
export function KonamiEasterEgg() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let taps: number[] = [];
    const trigger = () => {
      setOpen(true);
      unlockSecret();
      toast.success('Conquista secreta desbloqueada: Código secreto!', { icon: '🕹️' });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest('[data-easter-egg]')) return;
      const now = Date.now();
      taps = [...taps.filter(t => now - t < 3000), now];
      if (taps.length >= 7) { taps = []; trigger(); }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('click', onClick);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('click', onClick); };
  }, []);

  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Surpresa da LAJE" className="fixed inset-0 z-[250] bg-black/85 flex items-center justify-center p-6" onClick={() => setOpen(false)}>
      <Confetti pieces={140} seconds={5} />
      <style>{`@keyframes laje-bounce { 0%,100% { transform: translateY(0) rotate(-6deg) scale(1); } 50% { transform: translateY(-28px) rotate(6deg) scale(1.08); } }`}</style>
      <div className="text-center max-w-sm">
        <img src="./laje.png" alt="" className="w-36 h-36 mx-auto object-contain" style={reducedMotion() ? undefined : { animation: 'laje-bounce 1.1s ease-in-out infinite' }} />
        <p className="mt-6 text-xs tracking-[0.3em] text-emerald-300 uppercase">Player 1 entrou na LAJE</p>
        <h2 className="mt-2 text-3xl font-bold text-white">Você achou o código secreto!</h2>
        <p className="mt-3 text-sm text-gray-300">A conquista "Código secreto" agora aparece no seu portfólio. Não conta para ninguém. 🤫</p>
        <button autoFocus className="mt-6 px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-gray-950 font-bold cursor-pointer" onClick={() => setOpen(false)}>Continuar jogando</button>
      </div>
    </div>
  );
}
