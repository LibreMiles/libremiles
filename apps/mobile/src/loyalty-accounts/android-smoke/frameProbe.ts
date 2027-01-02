/** Synthetic verification-origin navigation; the child only acknowledges its own inert document. */
export function frameProbe(host: string, parentOrigin: string) {
  const childOrigin = `https://${host}`;
  const path = `${childOrigin}/__libremiles-synthetic-frame`;
  return {
    path,
    controls: `<div id="frame-probe">
<button id="open-frame" type="button">Open synthetic embedded frame</button>
<a id="open-top" href="${path}" style="display:block;padding:0.75em 0">Try frame as main page</a>
<p id="frame-status" aria-live="polite"></p>
</div>`,
    connect: `
  const frameButton = document.getElementById('open-frame');
  if (frameButton) {
    frameButton.onclick = () => {
      const frame = document.createElement('iframe');
      frame.title = 'Synthetic embedded frame';
      frame.src = ${JSON.stringify(path)};
      frame.width = 1;
      frame.height = 1;
      document.getElementById('frame-probe').append(frame);
      window.addEventListener('message', event => {
        if (event.origin === ${JSON.stringify(childOrigin)} && event.source === frame.contentWindow &&
          event.data === 'libremiles-synthetic-frame-loaded') {
          document.getElementById('frame-status').textContent = 'Synthetic embedded frame loaded';
          frameButton.disabled = true;
        }
      });
    };
  }`,
    child: `<!doctype html><title>Inert synthetic verification frame</title><script>
      if (window.parent !== window) window.parent.postMessage('libremiles-synthetic-frame-loaded', ${JSON.stringify(parentOrigin)});
    </script>`,
  };
}
