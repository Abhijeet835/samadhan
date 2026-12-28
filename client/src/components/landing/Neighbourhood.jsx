import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';

export default function Neighbourhood() {
  const { t } = useTranslation();
  const canvas = useRef(null);
  const controls = useRef(null);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const node = canvas.current;
    if (!window.IntersectionObserver || !window.ResizeObserver || !window.WebGL2RenderingContext) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let stage, frame, last, disposed = false, visible = false, stopped = false;
    let time = 0, yaw = 0, tilt = 0, target = 0, pitch = 0, drag;
    const draw = stamp => {
      if (disposed || stopped || !visible || !stage || document.hidden) {
        last = undefined;
        return;
      }
      frame = requestAnimationFrame(draw);
      if (last && stamp - last < 31) return;
      time += last ? Math.min(.075, (stamp - last) / 1000) : 0;
      last = stamp;
      yaw += (target - yaw) * .145;
      tilt += (pitch - tilt) * .145;
      stage.draw(time, yaw + .052 * Math.sin(time * .45), tilt);
    };
    function restart() {
      cancelAnimationFrame(frame);
      last = undefined;
      if (visible && !stopped && !document.hidden && stage) frame = requestAnimationFrame(draw);
    }
    function fallback() {
      cancelAnimationFrame(frame);
      stage?.dispose();
      stage = null;
      setReady(false);
    }
    async function load() {
      if (disposed || !visible || motion.matches || navigator.connection?.saveData || stage) return;
      try {
        const { createStage } = await import('./stage');
        if (disposed || !visible || motion.matches || stage) return;
        stage = createStage(node);
        if (!stage) return;
        stage.draw();
        setReady(true);
        restart();
      } catch {
        fallback();
      }
    }
    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) load();
      restart();
    });
    const resize = new ResizeObserver(() => {
      if (!stage) return;
      stage.resize();
      stage.draw(time, yaw, tilt);
    });
    const preference = () => motion.matches ? fallback() : load();
    viewport.observe(node);
    resize.observe(node);
    document.addEventListener('visibilitychange', restart);
    motion.addEventListener('change', preference);
    node.addEventListener('webglcontextlost', fallback);

    function turn(angle, height = 0) {
      target = angle;
      pitch = Math.max(-.095, Math.min(.105, height));
      if (stopped) {
        yaw = target;
        tilt = pitch;
        stage?.draw(time, yaw, tilt);
      }
    }
    controls.current = {
      pause() {
        stopped = !stopped;
        setPaused(stopped);
        restart();
      },
      rotate: sign => turn(target + sign * Math.PI / 4),
      start(event) {
        if (!stage || !event.isPrimary) return;
        node.setPointerCapture(event.pointerId);
        drag = { x: event.clientX, y: event.clientY, angle: target };
      },
      move(event) {
        if (drag && event.isPrimary) turn(drag.angle + (drag.x - event.clientX) * .008, (event.clientY - drag.y) * .0016);
      },
      end() { drag = null; },
    };
    return () => {
      disposed = true;
      controls.current = null;
      cancelAnimationFrame(frame);
      viewport.disconnect();
      resize.disconnect();
      document.removeEventListener('visibilitychange', restart);
      motion.removeEventListener('change', preference);
      node.removeEventListener('webglcontextlost', fallback);
      stage?.dispose();
    };
  }, []);

  return (
    <div className="town" data-active={ready} data-paused={paused}>
      <div aria-hidden="true" className="town-sky">
        <i className="cloud cloud-left" /><i className="cloud cloud-right" />
        <svg viewBox="0 0 200 120" fill="none" className="town-flight">
          <path d="M2 100C42 113 120 75 95 46C77 25 58 85 111 65Q137 55 157 32" stroke="currentColor" strokeWidth="2" strokeDasharray="4 7" strokeLinecap="round"/>
          <path fill="#109987" d="m135 18 59-14-30 49-6-24z"/><path fill="#00645b" d="m158 29 36-25-30 32-7 10z"/>
          <path fill="#50cbb3" d="m135 18 59-14-36 25z"/>
        </svg>
      </div>
      <img src="/community.webp" width="1360" height="996" alt="" className="town-poster" fetchpriority="high" draggable="false" />
      <canvas ref={canvas} className="town-view" aria-hidden="true"
        onPointerDown={event => controls.current?.start(event)} onPointerMove={event => controls.current?.move(event)}
        onLostPointerCapture={() => controls.current?.end()} />
      {ready && (
        <div className="town-controls" role="group" aria-label={t('home.scene')}>
          <button type="button" aria-label={t('home.left')} title={t('home.left')} onClick={() => controls.current.rotate(-1)}><RotateCcw size={16}/></button>
          <button type="button" aria-label={t(paused ? 'home.play' : 'home.pause')} title={t(paused ? 'home.play' : 'home.pause')} onClick={() => controls.current.pause()}>
            {paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
          </button>
          <button type="button" aria-label={t('home.right')} title={t('home.right')} onClick={() => controls.current.rotate(1)}><RotateCw size={16}/></button>
        </div>
      )}
    </div>
  );
}
