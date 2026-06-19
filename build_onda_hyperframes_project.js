const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
let babel = null;
try {
  babel = require('@babel/core');
} catch (_) {
  // The script can still build the raw project, but HyperFrames lint/render
  // requires JSX to be compiled before delivery.
}

const source = 'C:/Users/MSI/Downloads/onda_lifting_source.html';
const projectDir = 'C:/Users/MSI/Downloads/onda_hyperframes_render';
const outHtml = path.join(projectDir, 'index.html');
const audioOut = path.join(projectDir, 'audio.mp3');

fs.mkdirSync(projectDir, { recursive: true });

const html = fs.readFileSync(source, 'utf8');
const manifestMatch = html.match(/<script type="__bundler\/manifest">\s*([\s\S]*?)\s*<\/script>/);
const templateMatch = html.match(/<script type="__bundler\/template">\s*([\s\S]*?)\s*<\/script>/);
const extMatch = html.match(/<script type="__bundler\/ext_resources">\s*([\s\S]*?)\s*<\/script>/);

if (!manifestMatch || !templateMatch) {
  throw new Error('Bundled manifest/template not found.');
}

const manifest = JSON.parse(manifestMatch[1]);
const extResources = extMatch ? JSON.parse(extMatch[1]) : [];
let template = JSON.parse(templateMatch[1]);

const assetData = {};
for (const [uuid, entry] of Object.entries(manifest)) {
  let bytes = Buffer.from(entry.data, 'base64');
  if (entry.compressed) bytes = zlib.gunzipSync(bytes);
  assetData[uuid] = { mime: entry.mime, bytes };
}

const audioEntry = extResources.find((entry) => entry.id === 'audio');
if (audioEntry && assetData[audioEntry.uuid]) {
  fs.writeFileSync(audioOut, assetData[audioEntry.uuid].bytes);
}

for (const [uuid, asset] of Object.entries(assetData)) {
  if (audioEntry && uuid === audioEntry.uuid) continue;
  const uri = `data:${asset.mime};base64,${asset.bytes.toString('base64')}`;
  template = template.split(uuid).join(uri);
}

template = template.replace(
  /<body>\s*<div id="root"><\/div>/,
  `<body>
<div data-composition-id="onda" data-start="0" data-duration="57" data-width="1080" data-height="1920" data-track-index="0">
  <div id="root"></div>
  <audio id="onda-audio" data-start="0" data-duration="57" data-track-index="1" src="audio.mp3" data-volume="1"></audio>
</div>`
);

template = template.replace(
  /<style>\s*html,body\{margin:0;height:100%;background:#14110f;overflow:hidden;\}\s*#root\{position:fixed;inset:0;\}\s*<\/style>/,
  `<style>
  html,body{margin:0;height:100%;background:#14110f;overflow:hidden;}
  [data-composition-id="onda"]{position:relative;width:1080px;height:1920px;overflow:hidden;background:#14110f;}
  #root{position:absolute;inset:0;}
</style>
<script>window.__ONDA_EXPORT = true; window.__resources = { audio: undefined };</script>`
);

template = template.replace(
  `const [scale, setScale] = useState(0.35);`,
  `const [scale, setScale] = useState(window.__ONDA_EXPORT ? 1 : 0.35);`
);
template = template.replace(
  `const [playing, setPlaying] = useState(true);`,
  `const [playing, setPlaying] = useState(!window.__ONDA_EXPORT);`
);
template = template.replace(
  `const [muted, setMuted] = useState(false);`,
  `const [muted, setMuted] = useState(true);`
);
template = template.replace(
  `const measure = () => { const barH = 60; const s = Math.min(el.clientWidth / W, (el.clientHeight - barH) / H); setScale(Math.max(0.05, s)); };`,
  `const measure = () => { const barH = window.__ONDA_EXPORT ? 0 : 60; const s = Math.min(el.clientWidth / W, (el.clientHeight - barH) / H); setScale(Math.max(0.05, s)); };`
);
template = template.replace(
  `if (!playing) { lastRef.current = null; return; }`,
  `if (window.__ONDA_EXPORT || !playing) { lastRef.current = null; return; }`
);
template = template.replace(
  `const seek = (val) => { setTime(val); const a = audioRef.current; if (a) a.currentTime = val; };`,
  `const seek = (val) => { setTime(val); const a = audioRef.current; if (a) a.currentTime = val; };
  useEffect(() => {
    window.__ondaSeek = (val) => {
      const next = Math.max(0, Math.min(DUR, Number(val) || 0));
      if (ReactDOM.flushSync) ReactDOM.flushSync(() => setTime(next));
      else setTime(next);
      const a = audioRef.current; if (a) a.currentTime = next;
    };
    window.__ondaReady = true;
    return () => { delete window.__ondaSeek; window.__ondaReady = false; };
  }, []);`
);
template = template.replace(
  `      <div style={{ height:60, flexShrink:0, display:'flex', alignItems:'center', gap:14, padding:'0 18px',`,
  `      <div style={{ height:60, flexShrink:0, display: window.__ONDA_EXPORT ? 'none' : 'flex', alignItems:'center', gap:14, padding:'0 18px',`
);
template = template.replace(
  `ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(OndaVideo,{bg:'transparent'}));`,
  `ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(OndaVideo,{bg:'transparent'}));

window.__timelines = window.__timelines || {};
const ondaClock = { t: 0 };
const ondaTimeline = gsap.timeline({ paused: true });
ondaTimeline.to(ondaClock, {
  t: 57,
  duration: 57,
  ease: 'none',
  onUpdate: () => {
    if (window.__ondaSeek) window.__ondaSeek(ondaClock.t);
  }
}, 0);
window.__timelines.onda = ondaTimeline;`
);
template = template.replace(
  `</head>`,
  `<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
</head>`
);

if (babel) {
  template = template.replace(
    /<script type="text\/babel" data-presets="react">([\s\S]*?)<\/script>/,
    (_match, code) => {
      const compiled = babel.transformSync(code, {
        presets: [[require('@babel/preset-react'), { runtime: 'classic' }]],
        babelrc: false,
        configFile: false,
        compact: false,
      }).code;
      return `<script>\n${compiled}\n</script>`;
    }
  );
}

fs.writeFileSync(outHtml, template, 'utf8');
console.log(JSON.stringify({ projectDir, outHtml, audioOut, compiledJsx: Boolean(babel), bytes: fs.statSync(outHtml).size }, null, 2));
