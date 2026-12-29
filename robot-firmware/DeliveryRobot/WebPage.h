// The dashboard page. It loads nothing from the internet, because the robot's Wi-Fi has none.
#pragma once

static const char WEB_PAGE[] = R"HTML(<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:,">
<title>Group 15 Delivery Robot</title>
<style>
:root{color-scheme:dark;--bg:#17191b;--card:#222527;--line:#3a3e41;--mute:#a9aeb2;--go:#f7cb2d;--stop:#ff6b57}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:#f3f4f4;font:16px/1.4 system-ui,sans-serif}
main{max-width:480px;margin:auto;padding:16px 16px 96px;display:grid;gap:12px}
section{background:var(--card);border-radius:12px;padding:16px}
h1{font-size:18px;margin:0}h2{font-size:14px;font-weight:600;color:var(--mute);margin:0 0 8px}
p{margin:0}
#status{font-size:28px;font-weight:700;line-height:1.2}
#message{color:var(--mute);margin-top:4px}
.row{display:flex;gap:8px}.row>*{flex:1;min-width:0}
button{font:inherit;font-weight:600;min-height:52px;border:1px solid var(--line);border-radius:10px;background:#2d3134;color:inherit;
touch-action:manipulation;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
button:disabled{opacity:.4}
button:focus-visible{outline:3px solid #58cfe6;outline-offset:2px}
button.on{background:var(--go);border-color:var(--go);color:#17191b}
#ir i{display:block;text-align:center;font-style:normal;font-size:13px;color:var(--mute)}
#ir i::before{content:"";display:block;width:28px;height:28px;margin:0 auto 4px;border-radius:50%;background:#f3f4f4}
#ir i.black::before{background:#000;box-shadow:0 0 0 3px var(--go)}
.big{font-size:22px;font-weight:600;font-variant-numeric:tabular-nums}
#pad{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
#pad button{min-height:68px;touch-action:none}#pad button.held{background:var(--go);color:#17191b}
#stopbar{position:fixed;left:0;right:0;bottom:0;padding:12px 16px;background:var(--bg)}
#stop{display:block;width:100%;max-width:448px;margin:auto;background:var(--stop);border-color:var(--stop);color:#17191b;font-size:18px}
label{display:flex;justify-content:space-between;margin-top:8px}
input{width:100%;height:32px;accent-color:var(--go)}
summary{font-weight:600;min-height:28px;cursor:pointer}
#save{width:100%;margin-top:12px}
</style>
</head>
<body>
<main>
<h1>Group 15 Delivery Robot</h1>
<section aria-live="polite"><p id="status">CONNECTING</p><p id="message">Looking for the robot.</p></section>
<div class="row"><button id="auto">Auto</button><button id="manual">Manual</button></div>

<section id="where" hidden><h2>Which line is the robot just past?</h2>
<div class="row"><button data-at="0">Home</button><button data-at="1">Station A</button><button data-at="2">Station B</button></div></section>

<section id="dispatch"><h2>Send to</h2>
<div class="row"><button data-go="1">Station A</button><button data-go="2">Station B</button><button data-go="0">Home</button></div>
<p id="queue" style="margin-top:12px"></p></section>

<section id="drive" hidden><h2>Hold to drive</h2>
<div id="pad"><span></span><button data-dir="F">Forward</button><span></span>
<button data-dir="L">Left</button><button data-dir="S">Stop</button><button data-dir="R">Right</button>
<span></span><button data-dir="B">Back</button><span></span></div></section>

<section><h2>Line sensors</h2><div class="row" id="ir"><i>IR1</i><i>IR2</i><i>IR3</i><i>IR4</i><i>IR5</i></div></section>
<section class="row"><div><h2>Distance</h2><p class="big" id="cm">-</p></div>
<div><h2>Left motor</h2><p class="big" id="left">-</p></div><div><h2>Right motor</h2><p class="big" id="right">-</p></div></section>

<section><details><summary>Tuning</summary>
<label>Speed <span></span></label><input type="range" id="cruise" min="15" max="50" step="1" aria-label="Speed">
<label>Steering <span></span></label><input type="range" id="kp" min="0" max="40" step="0.5" aria-label="Steering">
<label>Damping <span></span></label><input type="range" id="kd" min="0" max="3" step="0.05" aria-label="Damping">
<button id="save">Save on the robot</button></details></section>
</main>
<div id="stopbar"><button id="stop">STOP</button></div>
<script>
const $=id=>document.getElementById(id), all=q=>[...document.querySelectorAll(q)];
const NAMES=['Home','Station A','Station B'], sliders=['cruise','kp','kd'];
const COLORS={'IDLE':'#d5d8da','EN ROUTE':'#3ddc8a','OBSTACLE DETECTED':'#ff6b57','UNLOADING':'#f7cb2d','MANUAL':'#58cfe6'};
let ws, lastReply=0, held='', shown=false;

const send=t=>{ if(ws&&ws.readyState===1) ws.send(t); };
function connect(){
  const s=ws=new WebSocket('ws://'+location.host+'/ws');
  lastReply=Date.now();
  s.onopen=()=>s.send('?');
  s.onmessage=e=>{ if(s!==ws) return; lastReply=Date.now(); show(JSON.parse(e.data)); };
}
function offline(){
  $('status').textContent='NOT CONNECTED'; $('status').style.color='#ff6b57';
  $('message').textContent='Check that this phone is still on the robot\u2019s Wi-Fi.';
  release();
  all('main button').forEach(b=>b.disabled=true);
}
function text(el,t){ if(el.textContent!==t) el.textContent=t; }
function show(s){
  const manual=s.status==='MANUAL', idle=s.status==='IDLE';
  text($('status'),s.status); $('status').style.color=COLORS[s.status];
  text($('message'),s.message);
  all('main button').forEach(b=>b.disabled=false);
  $('auto').classList.toggle('on',!manual); $('manual').classList.toggle('on',manual);
  $('drive').hidden=!manual; $('dispatch').hidden=manual||!s.known; $('where').hidden=manual||s.known;
  if(!manual) release();
  all('#ir i').forEach((e,i)=>e.classList.toggle('black',!!s.ir[i]));
  text($('cm'),!s.sonar?'No signal':s.cm<0?'Clear':s.cm+' cm');
  text($('left'),s.left+'%'); text($('right'),s.right+'%');
  text($('queue'),s.queue.length?'Next: '+s.queue.map(n=>NAMES[n]).join(', then '):'Last passed: '+NAMES[s.last]);
  $('save').disabled=!idle;
  if(!shown){ shown=true; sliders.forEach(k=>$(k).value=s[k]); labels(); }
}
function labels(){ sliders.forEach(k=>$(k).previousElementSibling.lastElementChild.textContent=$(k).value); }

// Holding a button repeats the command. The robot stops by itself if the repeats stop.
function press(d){ held=d; send('drive '+d); all('#pad button').forEach(b=>b.classList.toggle('held',b.dataset.dir===d)); }
function release(){ if(!held) return; held=''; send('drive S'); all('#pad button').forEach(b=>b.classList.remove('held')); }

all('#pad button').forEach(b=>{
  b.onpointerdown=e=>{ e.preventDefault(); press(b.dataset.dir); };
  b.oncontextmenu=e=>e.preventDefault();
});
addEventListener('pointerup',release); addEventListener('pointercancel',release); addEventListener('blur',release);
const KEYS={ArrowUp:'F',ArrowDown:'B',ArrowLeft:'L',ArrowRight:'R'};
addEventListener('keydown',e=>{ if(!$('drive').hidden&&KEYS[e.key]&&e.target.type!=='range'){ e.preventDefault(); if(!e.repeat) press(KEYS[e.key]); } });
addEventListener('keyup',e=>{ if(KEYS[e.key]) release(); });

all('[data-go]').forEach(b=>b.onclick=()=>send('go '+b.dataset.go));
all('[data-at]').forEach(b=>b.onclick=()=>send('at '+b.dataset.at));
$('auto').onclick=()=>send('auto'); $('manual').onclick=()=>send('manual');
$('stop').onclick=()=>{ release(); send('stop'); };
$('save').onclick=()=>send('tune '+sliders.map(k=>$(k).value).join(' '));
sliders.forEach(k=>$(k).oninput=labels);

setInterval(()=>send(held?'drive '+held:'?'),120);
setInterval(()=>{ if(Date.now()-lastReply>1500){ offline(); if(ws) ws.close(); connect(); } },500);
connect();
</script>
</body>
</html>
)HTML";
