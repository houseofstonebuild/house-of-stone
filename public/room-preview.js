import { roomQRSVG } from './room-qr.js';

// These three heights were confirmed for the first room-preview release.
const confirmedHeights = Object.freeze({
  'hos-queen-mother': 45,
  'zsa-023': 156,
  'zsa-024': 43
});
function recordedHeight(work) {
  if (confirmedHeights[work?.id]) return confirmedHeights[work.id];
  const match = String(work?.dimensions || '').match(/^\s*(\d+(?:\.\d+)?)\s*(?:×|x|cm\b)/i);
  const height = match ? Number(match[1]) : NaN;
  return height > 0 && height < 500 ? height : null;
}

const componentURL = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.4.0/model-viewer.min.js';
let componentPromise;

// Device identity, not viewport width: narrow desktop windows still use the handoff.
export function roomPreviewMobileDevice(device = navigator) {
  return /Android|iPhone|iPad|iPod/i.test(device.userAgent || '') ||
    (/Mac/i.test(device.platform || '') && (device.maxTouchPoints || 0) > 1);
}
export function roomPreviewEligible(work, model) {
  return Boolean(work && model?.file &&
    (!model.uploaded || model.ownerApproved === true) &&
    (model.workId ? model.workId === work.id : model.title === work.title));
}

export function initializeRoomPreview(root, onAR = () => {}) {
  const dialog = root.querySelector('#hos-ar-dialog');
  const stage = root.querySelector('#hos-ar-stage');
  const title = root.querySelector('#hos-ar-title');
  const status = root.querySelector('#hos-ar-status');
  const note = root.querySelector('#hos-ar-note');
  const intro=dialog.querySelector('.hos-ar-intro'),hint=dialog.querySelector('.hos-ar-move-hint');
  let opener, generation = 0;

  function close() { if (dialog.open) dialog.close(); }
  dialog.querySelector('[data-ar-close]').addEventListener('click', close);
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    }
  });
  dialog.addEventListener('close', () => {
    generation++;
    stage.replaceChildren();
    dialog.classList.remove('hos-ar-handoff');
    document.body.classList.remove('hos-ar-open');
    opener?.focus({preventScroll:true});
  });

  function show3DAction(container) {
    const button=document.createElement('button');button.type='button';
    button.className='hos-ar-fallback-action';button.textContent='Explore in 3D instead';
    button.addEventListener('click',()=>{
      close();requestAnimationFrame(()=>{
        const tab=root.querySelector('[data-work-visual="model"]');
        if(tab&&!tab.closest('[hidden]')){tab.click();tab.focus({preventScroll:true});}
        else root.querySelector('#hos-work-model')?.click();
      });
    });
    container.append(button);
  }
  function showHandoff(work) {
    dialog.classList.add('hos-ar-handoff');
    intro.textContent='Scan with your phone camera to open this sculpture, then select View in your space.';
    hint.hidden=true;note.textContent='Camera placement requires a compatible phone or tablet.';
    const url=new URL('/works/'+encodeURIComponent(work.slug || work.id), 'https://houseofmabwe.com').href;
    const panel=document.createElement('div');panel.className='hos-ar-handoff-panel';
    const qr=roomQRSVG(url,document);if(qr)panel.append(qr);
    const link=document.createElement('a');link.href=url;link.textContent=url;link.className='hos-ar-handoff-link';panel.append(link);
    const copy=document.createElement('button');copy.type='button';copy.className='hos-ar-fallback-action';copy.textContent='Copy sculpture link';
    copy.addEventListener('click',async()=>{
      try{await navigator.clipboard.writeText(url);status.textContent='Link copied.';}
      catch{status.textContent='Copy the sculpture link shown above.';}
    });
    panel.append(copy);show3DAction(panel);stage.replaceChildren(panel);
    status.textContent='';
  }
  async function open(work, model, trigger) {
    if (!roomPreviewEligible(work, model)) return;
    if (dialog.open) close();
    opener = trigger;
    const request = ++generation;
    title.textContent = work.title;
    const knownHeight = recordedHeight(work);
    note.textContent = knownHeight
      ? 'Digital preview at the recorded height. The physical sculpture and its finish may vary from the model.'
      : 'Illustrative starting size; physical dimensions are on inquiry. Pinch in camera view to compare sizes.';
    dialog.classList.remove('hos-ar-handoff');
    intro.textContent='Open your camera to see how this sculpture looks in your room.';
    hint.hidden=false;
    status.textContent = 'Preparing the camera view…';
    stage.replaceChildren();
    dialog.showModal();
    document.body.classList.add('hos-ar-open');
    if(!roomPreviewMobileDevice()){showHandoff(work);return;}
    try {
      componentPromise ||= import(componentURL).catch(error => { componentPromise = null; throw error; });
      await componentPromise;
      await customElements.whenDefined('model-viewer');
      if (request !== generation || !dialog.open) return;
      // Uploaded sculpture GLBs use EXT_meshopt_compression. Configure the
      // decoder before model-viewer creates its internal GLTFLoader.
      customElements.get('model-viewer').meshoptDecoderLocation = new URL('/vendor/meshopt_decoder_classic.js', location.href).href;
      const viewer = document.createElement('model-viewer');
      viewer.className = 'hos-ar-viewer';
      viewer.setAttribute('src', model.file);
      const height = knownHeight || 40;
      viewer.setAttribute('alt', knownHeight ? `${work.title} at approximately ${height} centimetres high` : `${work.title} in an adjustable room preview`);
      viewer.setAttribute('ar', '');
      viewer.setAttribute('ar-modes', 'webxr quick-look');
      viewer.setAttribute('ar-scale', knownHeight ? 'fixed' : 'auto');
      viewer.setAttribute('camera-controls', '');
      viewer.setAttribute('touch-action', 'pan-y');
      viewer.setAttribute('environment-image', 'neutral');
      viewer.setAttribute('shadow-intensity', '0.6');
      viewer.setAttribute('loading', 'eager');
      const place = document.createElement('button');
      place.type = 'button';
      place.className = 'hos-ar-place';
      place.textContent = 'Preparing camera…';
      place.disabled = true;
      place.addEventListener('click', () => {
        if(!viewer.canActivateAR){place.disabled=true;status.textContent='Camera placement is unavailable on this device. Explore the sculpture in 3D instead.';return;}
        onAR(work);
        viewer.activateAR();
      });
      const gesture = document.createElement('p');
      gesture.className = 'hos-ar-gesture-tip';
      gesture.textContent = 'Press and hold to move it around the room. Drag to fine-tune; use two fingers to turn.';
      viewer.append(gesture);
      const fallback=document.createElement('div');fallback.className='hos-ar-mobile-fallback';fallback.hidden=true;show3DAction(fallback);
      let modelReady=false;
      function updateCamera(){
        if(request!==generation||!dialog.open||!modelReady)return;
        const supported=Boolean(viewer.canActivateAR);
        place.disabled=!supported;place.hidden=!supported;fallback.hidden=supported;hint.hidden=!supported;
        place.textContent='Open camera';
        status.textContent=supported?(knownHeight?'Ready for camera placement at approximately '+height+' cm high.':'Illustrative size. Open camera, then pinch to resize in your room.'):'Camera placement is unavailable on this device. You can still explore this sculpture in 3D.';
      }
      viewer.addEventListener('load', () => {
        if (request !== generation) return;
        const dimensions = viewer.getDimensions();
        const modelHeight = dimensions?.y;
        if (!Number.isFinite(modelHeight) || modelHeight <= 0) {
          status.textContent = 'We could not prepare this sculpture for the camera view. Please try again later.';
          return;
        }
        const factor = height / 100 / modelHeight;
        if (!Number.isFinite(factor) || factor <= 0 || factor > 1000) {
          status.textContent = 'We could not prepare this sculpture for the camera view. Please try again later.';
          return;
        }
        viewer.scale = `${factor} ${factor} ${factor}`;
        viewer.updateFraming();
        modelReady=true;updateCamera();
        // Some browsers resolve the asynchronous WebXR support probe after model load.
        for(const delay of [300,1000,2500])setTimeout(updateCamera,delay);
      }, {once:true});
      viewer.addEventListener('error', event => {
        viewer.dataset.errorType = String(event.detail?.type || 'unknown');
        viewer.dataset.errorSource = String(event.detail?.source || '');
        if (request === generation) status.textContent = 'The camera view could not load. Please close and try again.';
      });
      viewer.addEventListener('ar-status', event => {
        if (request === generation && event.detail?.status === 'failed')
          status.textContent = 'Camera placement could not start on this device.';
      });
      const launchPanel = document.createElement('div');
      launchPanel.className = 'hos-ar-launch-panel';
      launchPanel.setAttribute('aria-hidden', 'true');
      launchPanel.innerHTML = '<span class="hos-ar-camera-symbol" aria-hidden="true"><svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h4l2-2h6l2 2h4v12H3z"/><circle cx="12" cy="13" r="3.5"/></svg></span><span>See this sculpture in your room</span>';
      stage.append(viewer, launchPanel, place, fallback);
    } catch {
      if (request === generation) {
        status.textContent = 'The camera view could not load. Explore the sculpture in 3D instead.';
        hint.hidden=true;stage.replaceChildren();show3DAction(stage);
      }
    }
  }
  return {open, close};
}
