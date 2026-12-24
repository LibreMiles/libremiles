import 'd3-transition';
import React, { useEffect, useRef, useState } from 'react';
import ErrorBoundary from '@docusaurus/ErrorBoundary';
import { ErrorBoundaryErrorMessageFallback } from '@docusaurus/theme-common';
import { MermaidContainerClassName, useMermaidRenderResult } from '@docusaurus/theme-mermaid/client';

function Diagram({ result }) {
  const ref = useRef(null);
  useEffect(() => {
    result.bindFunctions?.(ref.current);
  }, [result]);
  return <div ref={ref} className={MermaidContainerClassName} dangerouslySetInnerHTML={{ __html: result.svg }} />;
}

function Viewer({ value }) {
  const result = useMermaidRenderResult({ text: value });
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const dialog = useRef(null);
  const trigger = useRef(null);
  const drag = useRef(null);

  const reset = () => {
    setZoom(1);
    setPosition({ x: 0, y: 0 });
  };
  const changeZoom = (delta) => setZoom((current) => Math.max(0.25, Math.min(8, current + delta)));

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.querySelector('button')?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
      if (event.key === '+' || event.key === '=') changeZoom(0.25);
      if (event.key === '-') changeZoom(-0.25);
      if (event.key === '0') reset();
      if (event.key === 'Tab') {
        const buttons = [...dialog.current.querySelectorAll('button')];
        if (event.shiftKey && document.activeElement === buttons[0]) {
          event.preventDefault();
          buttons[buttons.length - 1].focus();
        } else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) {
          event.preventDefault();
          buttons[0].focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      trigger.current?.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const canvas = dialog.current.querySelector('.diagram-viewer__canvas');
    const wheel = (event) => {
      event.preventDefault();
      changeZoom(event.deltaY < 0 ? 0.25 : -0.25);
    };
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => canvas.removeEventListener('wheel', wheel);
  }, [open]);

  if (!result) return null;
  return <>
    <button ref={trigger} type="button" className="diagram-trigger" aria-label="Open diagram viewer" onClick={() => { reset(); setOpen(true); }}>
      <Diagram result={result} />
      <span className="diagram-trigger__hint" aria-hidden="true">⤢</span>
    </button>
    {open && <div className="diagram-viewer" onClick={() => setOpen(false)}>
      <div ref={dialog} className="diagram-viewer__panel" role="dialog" aria-modal="true" aria-label="Diagram viewer" onClick={(event) => event.stopPropagation()}>
        <div className="diagram-viewer__toolbar">
          <strong>Diagram viewer</strong>
          <div>
            <button type="button" aria-label="Zoom out" onClick={() => changeZoom(-0.25)}>−</button>
            <button type="button" onClick={reset}>Reset</button>
            <button type="button" aria-label="Zoom in" onClick={() => changeZoom(0.25)}>+</button>
            <button type="button" onClick={() => setOpen(false)}>Close</button>
          </div>
        </div>
        <div className="diagram-viewer__canvas"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { x: event.clientX - position.x, y: event.clientY - position.y };
          }}
          onPointerMove={(event) => {
            if (drag.current) setPosition({ x: event.clientX - drag.current.x, y: event.clientY - drag.current.y });
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}>
          <div className="diagram-viewer__content" style={{ transform: `translate(${position.x}px, ${position.y}px) scale(${zoom})` }}>
            <Diagram result={result} />
          </div>
        </div>
        <p>Drag to pan. Use the controls or scroll to zoom. Press +, −, 0 to reset, or Escape to close.</p>
      </div>
    </div>}
  </>;
}

export default function Mermaid(props) {
  return <ErrorBoundary fallback={(params) => <ErrorBoundaryErrorMessageFallback {...params} />}><Viewer {...props} /></ErrorBoundary>;
}
