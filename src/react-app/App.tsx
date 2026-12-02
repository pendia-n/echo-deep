import type { createTrenchView } from '../game/trench-view';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { drawScene } from '../game/scene';
import { advance, diveBatchSize, diveFrameMs, diveTickScale, newDive, rewardSteps, repairSteps, type Dive } from '../game/simulation';
import './App.css';

type Profile = { user: { id: string; username: string } | null; balance?: number | null };
type Run = { id: string; dive: Dive; finished: boolean; paid: number; earned?: number };
type Payload = { run?: Run | null; balance?: number; error?: string };
type Controls = {
  shown: Dive; run: Run | null; queue: number[]; direction: number; sonar: boolean;
  sending: boolean; ending: boolean; retryAt: number; generation: number; pending: string | null;
};
const preview = newDive(451879);
const directions = [
  { code: 8, icon: '↖', label: 'Up left' }, { code: 1, icon: '↑', label: 'Up' },
  { code: 2, icon: '↗', label: 'Up right' }, { code: 7, icon: '←', label: 'Left' },
  { code: 5, icon: '↓', label: 'Dive down' }, { code: 3, icon: '→', label: 'Right' },
  { code: 6, icon: '↙', label: 'Down left' }, { code: 0, icon: '■', label: 'Hold' },
  { code: 4, icon: '↘', label: 'Down right' },
];
const keys: Record<string, number> = {
  ArrowUp: 1, KeyW: 1, KeyQ: 8, KeyE: 2, ArrowRight: 3, KeyD: 3,
  ArrowDown: 5, KeyS: 5, KeyC: 4, KeyZ: 6, ArrowLeft: 7, KeyA: 7, KeyX: 0, Escape: 0,
};
const duration = (steps: number) => {
  const sec = Math.floor(steps / 10);
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
};

async function api<T>(path: string, data?: object) {
  const result = await fetch('/api/' + path, data ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  } : { cache: 'no-store' });
  return { status: result.status, data: await result.json() as T };
}

function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const point = useRef({ x: 0, y: 0 });
  const trenchCanvas = useRef<HTMLCanvasElement>(null);
  const trenchView = useRef<ReturnType<typeof createTrenchView> | null>(null);
  const viewMode = useRef<'chase' | 'pilot' | 'map'>('chase');
  const [cameraMode, setCameraMode] = useState(viewMode.current);
  const [trenchReady, setTrenchReady] = useState(false);
  const camera = useRef({ x: preview.x, y: preview.y });
  const control = useRef<Controls>({
    shown: structuredClone(preview), run: null, queue: [], direction: 5, sonar: false,
    sending: false, ending: false, retryAt: 0, generation: 0, pending: null,
  });
  const [profile, setProfile] = useState<Profile>();
  const [saved, setSaved] = useState<Run | null>(null);
  const [hud, setHud] = useState<Dive>(preview);
  const [screen, changeScreen] = useState<'harbor' | 'playing' | 'results'>('harbor');
  const [aim, setAim] = useState(5);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [paid, setPaid] = useState(0);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await api<Profile>('profile');
        if (!active) return;
        if (result.status !== 200) throw new Error('Harbor is unavailable. Reload to reconnect.');
        setProfile(result.data);
        if (result.data.user) {
          const status = await api<Payload>('run');
          if (!active) return;
          if (status.status === 200 && status.data.run && !status.data.run.finished) setSaved(status.data.run);
          if (typeof status.data.balance === 'number') {
            setProfile(value => value ? { ...value, balance: status.data.balance } : value);
          }
        }
      } catch {
        if (active) setNotice('The harbor is unavailable. Reload to reconnect.');
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const target = trenchCanvas.current;
    if (!target) return;
    let active = true;
    void import('../game/trench-view').then(({ createTrenchView }) => {
      if (!active) return;
      trenchView.current = createTrenchView(target);
      setTrenchReady(true);
    }).catch(() => {});
    return () => { active = false; trenchView.current?.dispose(); trenchView.current = null; };
  }, []);
  const selectCamera = () => {
    const next = cameraMode === 'pilot' ? 'chase' : 'pilot';
    viewMode.current = next;
    setCameraMode(next);
  };
  useEffect(() => {
    const board = canvas.current;
    const ctx = board?.getContext('2d', { alpha: false });
    if (!board || !ctx) return;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let frame = 0;
    let previous = 0;
    let timeInFrame = 0;
    let lastHud = 0;
    let drawn = { x: preview.x, y: preview.y };
    const resize = new ResizeObserver(([entry]) => {
      width = entry.contentRect.width;
      height = entry.contentRect.height;
      pixelRatio = Math.min(1.6, window.devicePixelRatio || 1);
      board.width = Math.max(1, Math.round(width * pixelRatio));
      board.height = Math.max(1, Math.round(height * pixelRatio));
    });
    resize.observe(board);
    const keyDown = (e: KeyboardEvent) => {
      if (!control.current.run || control.current.run.finished || e.altKey || e.metaKey || e.ctrlKey) return;
      if ((e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName))) return;
      if (Object.prototype.hasOwnProperty.call(keys, e.code)) {
        e.preventDefault();
        control.current.direction = keys[e.code];
        setAim(keys[e.code]);
      } else if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        control.current.sonar = true;
      }
    };
    window.addEventListener('keydown', keyDown);
    async function submit(state: Controls, frames: number[]) {
      const current = state.run;
      if (!current) return;
      const generation = state.generation;
      state.sending = true;
      try {
        const result = await api<Payload & { wait?: number }>('step', { id: current.id, from: current.dive.step, frames });
        if (generation !== state.generation) return;
        if (result.status === 429) {
          state.retryAt = performance.now() + (result.data.wait ?? 250);
          return;
        }
        if (result.status !== 200 || !result.data.run) throw new Error(result.data.error ?? 'Poor connection. Retrying.');
        const tokenBalance = result.data.balance;
        if (typeof tokenBalance === 'number') setProfile(value => value ? { ...value, balance: tokenBalance } : value);
        const next = result.data.run;
        state.queue.splice(0, Math.min(state.queue.length, Math.max(0, next.dive.step - current.dive.step)));
        state.run = next;
        setPaid(next.earned ?? next.paid * 10);
        setNotice('');
        state.shown = structuredClone(next.dive);
        if (next.finished) {
          state.queue = [];
          setHud(state.shown);
          setSaved(null);
          changeScreen('results');
          return;
        }
        for (const value of state.queue) advance(state.shown, value);
      } catch (err) {
        if (generation === state.generation) {
          state.retryAt = performance.now() + 1100;
          setNotice(err instanceof Error ? err.message : 'Poor connection. Retrying.');
        }
      } finally {
        if (state.generation === generation) state.sending = false;
      }
    }
    const tick = (now: number) => {
      const delta = previous ? Math.min(120, now - previous) : 0;
      previous = now;
      const state = control.current;
      if (state.run && !state.run.finished && !state.ending && !document.hidden) {
        const frameMs = diveFrameMs(state.run.dive.model);
        const batchSize = diveBatchSize(state.run.dive.model);
        timeInFrame += delta;
        while (timeInFrame >= frameMs) {
          timeInFrame -= frameMs;
          if (state.queue.length >= batchSize * 4 || state.shown.hull <= 0) break;
          const value = state.direction | (state.sonar ? 16 : 0);
          state.sonar = false;
          advance(state.shown, value);
          state.queue.push(value);
        }
        if (!state.sending && now >= state.retryAt
          && (state.queue.length >= batchSize || (state.shown.hull <= 0 && state.queue.length))) {
          void submit(state, state.queue.slice(0, batchSize));
        }
        if (now - lastHud >= 110) {
          setHud({ ...state.shown });
          lastHud = now;
        }
      } else timeInFrame = 0;
      const dive = state.run ? state.shown : preview;
      const view = camera.current;
      const smoothing = 1 - Math.exp(-delta * .014);
      view.x += (dive.x - view.x) * smoothing;
      view.y += (dive.y - view.y) * smoothing;
      if (Math.hypot(dive.x - drawn.x, dive.y - drawn.y) > 130) drawn = { x: dive.x, y: dive.y };
      const travel = 1 - Math.exp(-delta * .045);
      drawn.x += (dive.x - drawn.x) * travel;
      drawn.y += (dive.y - drawn.y) * travel;
      if (state.run && trenchView.current && viewMode.current !== 'map') {
        trenchView.current.render(dive, drawn.x, drawn.y, viewMode.current === 'pilot', delta / 1000);
      } else if (width > 0 && height > 0) {
        ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        point.current = drawScene(ctx, width, height, { ...dive, ...drawn }, view, now / 1000, Math.max(.68, Math.min(1.5, width / 580)));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', keyDown);
    };
  }, []);

  function steer(direction: number) {
    control.current.direction = direction;
    setAim(direction);
  }

  function aimAt(event: PointerEvent<HTMLCanvasElement>) {
    if (screen !== 'playing') return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (trenchReady) {
      const horizontal = (event.clientX - bounds.left) / bounds.width - .5;
      const vertical = (event.clientY - bounds.top) / bounds.height - .35;
      if(Math.abs(horizontal)<.12&&Math.abs(vertical)<.10){steer(0);return;}
      const octant=Math.round(Math.atan2(horizontal,-vertical)/(Math.PI/4));
      steer(1+(octant+8)%8);
      return;
    }
    const x = event.clientX - bounds.left - point.current.x;
    const y = event.clientY - bounds.top - point.current.y;
    if (Math.hypot(x, y) < 26) return;
    const octant = Math.round(Math.atan2(x, -y) / (Math.PI / 4));
    steer(1 + (octant + 8) % 8);
  }

  async function launch(mode: 'random' | 'daily' | 'resume') {
    const state = control.current;
    setBusy(true);
    setNotice('');
    try {
      state.pending ??= crypto.randomUUID();
      const result = mode === 'resume'
        ? await api<Payload>('run')
        : await api<Payload>('enter', { id: state.pending, mode });
      if (result.status !== 200 || !result.data.run || result.data.run.finished) {
        if (result.status < 500) state.pending = null;
        throw new Error(result.data.error ?? 'This expedition has ended.');
      }
      const next = result.data.run;
      const balance = result.data.balance;
      if (typeof balance === 'number') setProfile(value => value ? { ...value, balance } : value);
      state.run = next;
      state.shown = structuredClone(next.dive);
      state.pending = null;
      state.queue = [];
      state.generation += 1;
      state.sending = false;
      state.retryAt = 0;
      state.sonar = false;
      steer(mode === 'resume' ? 0 : 5);
      camera.current = { x: next.dive.x, y: next.dive.y };
      setHud(state.shown);
      setPaid(next.earned ?? next.paid * 10);
      setSaved(null);
      setHelp(false);
      changeScreen('playing');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not launch. Try again.');
    } finally { setBusy(false); }
  }

  async function end() {
    const state = control.current;
    if (!state.run) return;
    setBusy(true);
    const directionBefore = state.direction;
    steer(0);
    state.generation += 1;
    state.sending = true;
    state.ending = true;
    try {
      const input = { id: state.run.id, from: state.run.dive.step, frames: state.queue.slice() };
      let result = await api<Payload & { wait?: number }>('end', input);
      if (result.status === 429) {
        await new Promise(resolve => setTimeout(resolve, result.data.wait ?? 350));
        result = await api<Payload>('end', input);
      }
      if (result.status !== 200 || !result.data.run?.finished) throw new Error(result.data.error ?? 'Could not end the dive.');
      const balance = result.data.balance;
      if (typeof balance === 'number') setProfile(value => value ? { ...value, balance } : value);
      state.run = result.data.run;
      state.shown = state.run.dive;
      state.queue = [];
      setHud(state.run.dive);
      setPaid(state.run.earned ?? state.run.paid * 10);
      setSaved(null);
      setNotice('');
      changeScreen('results');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not end the dive.');
      steer(directionBefore);
    } finally {
      state.sending = false;
      state.ending = false;
      setBusy(false);
    }
  }

  const inGame = screen === 'playing';
  const remaining = rewardSteps - hud.active % rewardSteps;
  const repairRemaining = Math.ceil((repairSteps - (hud.repairProgress ?? 0)) / 10) * 10;
  const depth = Math.max(0, Math.floor(hud.y - 148));
  const furthest = Math.max(0, Math.floor(hud.deepest - 148));
  const zone = depth < 1350 ? 'Twilight shelf' : depth < 3600 ? 'Midnight trench' : depth < 7100 ? 'Abyssal plain' : 'Hadal deep';
  return <main className={'shell ' + (inGame ? 'shell--playing' : '')}>
    <header className="topbar">
      <a className="back" href="https://balagan.live/#solo">← Balagan</a>
      <span className="bar-game"><img src="/brand.svg" width="26" height="26" alt="" /> Echo Deep</span>
      {inGame
        ? <button className="stop" type="button" onClick={() => steer(0)} aria-pressed={aim === 0}>■ Stop</button>
        : profile?.user
          ? <a className="balance" href="https://balagan.live/wallet">{profile.balance ?? '–'} tokens</a>
          : <a className="back sign-in" href="/auth/start" data-l10n="Sign in">Sign in</a>}
    </header>
    <section className="flight" aria-label="Echo Deep expedition">
      <canvas ref={trenchCanvas} className={Boolean(control.current.run)&&trenchReady&&cameraMode!=='map' ? 'trench-webgl trench-visible' : 'trench-webgl'} onPointerDown={aimAt} aria-label="Three-dimensional trench" />
      <canvas ref={canvas} style={{ visibility: trenchReady&&control.current.run&&viewMode.current!=='map' ? 'hidden' : 'visible' }} onPointerDown={aimAt} aria-label="Underwater trench. During a dive, tap in any direction to steer." />
      {screen === 'harbor' && <aside className="intro">
        <p className="eyebrow">Submarine survival</p>
        <h1>Echo <br />Deep</h1>
        <p className="deck">Take a light into the abyss. Follow the cliff’s bends, scan strange creatures, and keep your hull intact.</p>
        <div className="entry"><span>Launch <strong>5 tokens</strong></span><span>Survive 10 active minutes <strong>+5</strong></span></div>
        {profile?.user
          ? <div className="actions">
            <button className="primary" disabled={busy} type="button" onClick={() => void launch(saved ? 'resume' : 'random')}>{busy ? 'Connecting…' : saved ? 'Resume dive' : 'Launch dive'}</button>
            {!saved && <button className="secondary" disabled={busy} type="button" onClick={() => void launch('daily')}>Daily trench</button>}
          </div>
          : <div className="actions"><a className="primary" href="/auth/start">Sign in to dive</a><a className="secondary" href="/auth/start?action=register" data-l10n="Create account">Create account</a></div>}
        <button className="text-button" type="button" aria-expanded={help} onClick={() => setHelp(!help)}>How to play {help ? '−' : '+'}</button>
        {help && <ul className="help">
          <li>Tap the water, use the helm, or press arrow keys or WASD. One press sets your course.</li>
          <li>Tap Stop or press X to hold. Use Sonar or Space to spot and record creatures.</li>
          <li>Each separate wall strike takes 25% hull. Deeper creatures hit harder.</li>
          <li>Recover 10% hull after two damage-free minutes of active navigation. Stopping or taking damage resets repairs.</li>
          <li>Earn 5 tokens each time you finish 10 minutes of active navigation.</li>
        </ul>}
        {notice && <p className="message" role="status">{notice} {profile?.user && <a href="https://balagan.live/wallet" data-l10n="Open wallet">Open wallet</a>}</p>}
      </aside>}
      {inGame && <>
        <div className="instruments">
          <div className="hull">
            <div className="readout"><span>HULL</span><strong>{hud.hull}%</strong></div>
            <meter aria-label="Hull integrity" min={0} max={100} value={hud.hull} low={35} high={75}/>
            {hud.hull < 100 && <div className="repair-readout">{aim === 0 ? 'Repair reset' : 'Repair in'} <span>{duration(repairRemaining)}</span></div>}
          </div>
          <div className="depth"><small>{zone}</small><strong>{depth.toLocaleString()} <span>m</span></strong></div>
          <div className="survival"><small>Next +5</small><strong>{duration(remaining)}</strong></div>
        </div>
        <div className="flight-tools">
          <div className="control-note"><span>{aim === 0 ? 'HOLDING' : 'THRUST ON'}</span><span>{hud.discoveries.length} scanned</span></div>
          <div className="helm">
            {directions.map(dir => <button key={dir.code} type="button" aria-label={dir.label} aria-pressed={aim === dir.code} onPointerDown={event=>{event.preventDefault();steer(dir.code);}} onClick={event=>{if(event.detail===0)steer(dir.code);}}>{dir.icon}</button>)}
          </div>
          <div className="flight-actions">
            {trenchReady && <button className="text-button" type="button" onClick={selectCamera}>{cameraMode==='pilot'?'Chase view':'Pilot view'}</button>}
            <button className="sonar" type="button" onClick={() => { control.current.sonar = true; }} disabled={(hud.step - hud.sonar) * diveTickScale(hud.model) < 34}>◉ Sonar</button>
            <button className="text-button" type="button" onClick={() => void end()} disabled={busy}>End dive</button>
          </div>
        </div>
        {notice && <p className="flight-notice" role="status">{notice}</p>}
      </>}
      {screen === 'results' && <aside className="intro intro--results">
        <p className="eyebrow">Expedition report</p>
        <h1>{hud.hull > 0 ? 'Dive ended' : 'Hull lost'}</h1>
        <dl className="stats">
          <div><dt>Deepest</dt><dd>{furthest.toLocaleString()} m</dd></div>
          <div><dt>Active time</dt><dd>{duration(hud.active)}</dd></div>
          <div><dt>Scanned</dt><dd>{hud.discoveries.length}</dd></div>
          <div><dt>Tokens earned</dt><dd>{paid}</dd></div>
        </dl>
        <div className="actions"><button className="primary" type="button" onClick={() => changeScreen('harbor')}>Back to harbor</button></div>
      </aside>}
    </section>
  </main>;
}

export default App;
