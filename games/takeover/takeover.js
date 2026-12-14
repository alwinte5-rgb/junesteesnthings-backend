'use strict';
const {randomBytes,randomInt,timingSafeEqual,createHash}=require('node:crypto');
const qs=[
["trivia","Lightning Lock-In","What star-shaped lantern is a Filipino Christmas tradition?",["Parol","Belen","Piñata","Wreath"],0,1],
["trivia","Lightning Lock-In","What is the Filipino Christmas Eve feast called?",["Fiesta","Noche Buena","Media Noche","Simbang Gabi"],1,1],
["trivia","Lightning Lock-In","In Home Alone, what is the boy’s first name?",["Harry","Marv","Kevin","Buzz"],2,1],
["trivia","Lightning Lock-In","Which of these is NOT one of Santa’s traditional eight reindeer?",["Dasher","Cupid","Comet","Rudolph"],3,1],
["trivia","Lightning Lock-In","Which country is credited with popularizing the modern Christmas tree tradition?",["Germany","Japan","Brazil","Canada"],0,1],
["estimate","Closest Wins","Count the red ornaments in this picture.",null,17,2,"ornaments"],
["estimate","Closest Wins","How many gifts are given in total across all verses of The Twelve Days of Christmas?",null,364,2],
["estimate","Closest Wins","How many seconds are in one day?",null,86400,2],
["vault","Mystery Vault","Take turns choosing a mystery present.",null,null,0],
["trivia","Head-to-Head Heist","Unscramble this word: M W A N O N S",["SNOWMAN","SNOWMEN","MONSOON","SNOWDAY"],0,2],
["trivia","Head-to-Head Heist","Which object was in the bottom-middle square?",["Star","Candy cane","Stocking","Bell"],1,2,"memory"],
["trivia","Final Showdown","Which gift is different? Look at the ribbons.",["Gift A","Gift B","Gift C","Gift D"],2,2,"gifts"],
["estimate","Final Showdown","TREE = 4, STAR = 4, SNOWMAN = 7. What is GINGERBREAD?",null,11,2]];
const hash=(s)=>createHash("sha256").update(s).digest();
const same=(a,b)=>typeof a==="string"&&typeof b==="string"&&timingSafeEqual(hash(a),hash(b));
const token=()=>randomBytes(32).toString("hex");
const editions=["Christmas","New Year","Birthday","Team Celebration","Halloween","Thanksgiving"];
function shuffle(a){
 for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}
 return a;
}
const specials=[
 [["What tops a traditional parol silhouette?","Star","Cube","Heart","Moon"],["Which plant has bright red bracts?","Poinsettia","Ivy","Pine","Fir"],["Which ballet features the Sugar Plum Fairy?","The Nutcracker","Giselle","Swan Lake","Coppélia"]],
 [["Which month starts the year?","January","March","April","June"],["Which city drops a ball in Times Square?","New York","Chicago","Manila","Paris"],["What does a leap year add?","A day","A week","An hour","A month"]],
 [["Which stone marks April birthdays?","Diamond","Ruby","Emerald","Pearl"],["What do you blow out on a cake?","Candles","Sprinkles","Icing","Ribbons"],["Which sign follows Aries?","Taurus","Cancer","Leo","Pisces"]],
 [["Which tool holds fabric taut for embroidery?","Hoop","Squeegee","Roller","Palette"],["Which city is home to June’s Tees?","Chicago","Denver","Boston","Seattle"],["Complete our slogan: Your Vision. Our …","Craft","Shop","Dream","Design"]],
 [["What is carved into a jack-o’-lantern today?","Pumpkin","Pear","Corn","Potato"],["Which animal uses echolocation?","Bat","Cat","Crow","Wolf"],["Complete the phrase: Trick or …","Treat","Trade","Trip","Tea"]],
 [["Which month includes US Thanksgiving?","November","October","May","July"],["Which tart berry often becomes a holiday sauce?","Cranberry","Blueberry","Grape","Blackberry"],["What is a horn of plenty called?","Cornucopia","Carafe","Cauldron","Carousel"]]
];
const common=[
 ["Which ink is the K in CMYK?","Black","Blue","Green","Red"],
 ["What color combines red and blue paint?","Purple","Green","Yellow","Orange"],
 ["Which Philippine island contains Manila?","Luzon","Cebu","Palawan","Mindoro"],
 ["Which lake borders Chicago?","Michigan","Superior","Erie","Huron"],
 ["Which shape has six sides?","Hexagon","Pentagon","Octagon","Triangle"],
 ["Which fabric comes from a plant?","Cotton","Silk","Wool","Nylon"],
 ["Which is a primary RGB color?","Green","Gold","Violet","Orange"],
 ["Which number is prime?","17","21","33","39"],
 ["Which is the largest ocean?","Pacific","Indian","Atlantic","Arctic"],
 ["What is the capital of Japan?","Tokyo","Kyoto","Osaka","Seoul"],
 ["Which planet has the shortest year?","Mercury","Mars","Earth","Jupiter"],
 ["Which instrument usually has 88 keys?","Piano","Violin","Flute","Guitar"]
];
function deck(theme,game){
 const old=game?.deck||[],fresh=a=>shuffle(a).sort((x,y)=>Number(old.some(q=>q[2]===x[0]))-Number(old.some(q=>q[2]===y[0])));
 const pool=specials[editions.indexOf(theme)].slice();
 if(theme==="Christmas")for(const q of qs.slice(0,5))pool.push([q[2],q[3][q[4]],...q[3].filter((_,i)=>i!==q[4])]);
 const d=structuredClone(qs);
 shuffle([...fresh(pool).slice(0,2),...fresh(common.slice()).slice(0,3)]).forEach(([prompt,...opts],i)=>{
 const right=opts[0];shuffle(opts);d[i]=["trivia",qs[0][1],prompt,opts,opts.indexOf(right),1]});
 const count=randomInt(9,24);
 d[5][4]=count;d[5][7]=shuffle(Array.from({length:35},(_,i)=>i<count?0:randomInt(1,3)));
 const estimates=fresh([["Minutes in a week?",10080],["Seconds in a day?",86400],["Inches in 12 yards?",432],["Days in 8 weeks?",56],["Squares on a chessboard (single cells)?",64],["Hours in 31 days?",744],["Items in 13 dozen?",156],["Minutes in 36 hours?",2160],["Sides on 17 hexagons combined?",102]]);
 for(const i of [6,7,12]){const [prompt,n]=estimates.shift();d[i][2]=prompt;d[i][4]=n}
 const words=shuffle(["RIBBON","BALLOON","CONFETTI","PRESENT","SPARKLE","CUPCAKE","CANDLES","PARTY","DANCING","FESTIVE"]);
 const word=words[0],letters=shuffle([...word]);if(letters.join("")===word)letters.push(letters.shift());
 d[9][2]="Unscramble: "+letters.join(" ");d[9][3]=shuffle(words.filter(w=>w!==word&&w.length===word.length).concat(words.filter(w=>w.length!==word.length)).slice(0,3).concat(word));d[9][4]=d[9][3].indexOf(word);
 const icons=shuffle(["🎁","⭐","🎈","🔔","🎂","🏆","🎯","🎸","🧸"]);
 d[10][7]=icons;d[10][3]=shuffle([icons[7],...icons.slice(0,3)]);d[10][4]=d[10][3].indexOf(icons[7]);
 d[11][4]=randomInt(4);
 const games=shuffle([
  ["flash","Beat the Buzzer","Tap when the light turns green. Early taps are out!",null,null,1],
  ["pattern","Crack the Code","Memorize five digits, then tap them in order.",null,Array.from({length:5},()=>randomInt(1,5)).join(""),1],
  ["target","Star Chase","Tap the moving star. One tap per target!",null,Array.from({length:10},()=>randomInt(9)),1]
 ]);
 const first=games.pop();
 d[9][1]="Word Scramble"; d[10][1]="Memory Grid"; d[11][1]="Spot the Difference"; d[5][1]="Ornament Rush";
 const mix=shuffle([...games,...d.slice(3,8),...d.slice(9,12)]);
 return [first,...mix.slice(0,7),d[8],...mix.slice(7),d[12]];
}

function create(names,cap,theme="Christmas",previous=null){
 if(!editions.includes(theme))throw Error("Unknown edition");
 if(!Array.isArray(names)||names.length!==2||names.some(n=>typeof n!=="string"||!n.trim()||n.trim().length>40)||new Set(names.map(n=>n.trim().toLowerCase())).size!==2||!Number.isInteger(cap)||cap<0||cap>50000)throw Error("Enter two distinct names and a valid prize pool.");
 let g={theme,deck:deck(theme,previous),id:token(),players:names.map(name=>({name:name.trim(),token:token(),bank:0,points:0,shield:false,steal:false,used:false})),cap,idx:0,phase:"ready",deadline:0,answers:{},carry:0,turn:0,eligible:null,result:"",boxes:[{kind:"cash",value:Math.floor(cap*2/25)},{kind:"cash",value:Math.floor(cap*4/25)},{kind:"shield"},{kind:"steal"}],alloc:qs.map(q=>Math.floor(cap*q[5]/25))};
 for(let i=3;i>0;i--){let j=randomInt(i+1);[g.boxes[i],g.boxes[j]]=[g.boxes[j],g.boxes[i]]}
 g.alloc[g.alloc.length-1]+=cap-g.alloc.reduce((a,b)=>a+b,0)-g.boxes.reduce((a,b)=>a+(b.value||0),0);return g;
}
function total(g){return g.players.reduce((s,p)=>s+p.bank,0)}
function add(g,i,n){if(!Number.isInteger(n)||n<0||total(g)+n>g.cap)throw Error("Prize cap exceeded");g.players[i].bank+=n}
const arcade=q=>["flash","pattern","target"].includes(q[0]);
function scores(g,q){
 return [0,1].map(i=>q[0]==="target"?g.taps[i].hits:g.answers[i]);
}
function arcadeWinners(g,q){
 const values=scores(g,q);
 return [0,1].filter(i=>q[0]==="flash"?values[i]>=0&&!(values[1-i]>=0&&values[1-i]<values[i]):values[i]>0&&values[i]===Math.max(...values.map(v=>v||0)));
}
function clock(g,now){if(g.phase==="memory"&&now>=g.deadline){g.phase="open";g.deadline+=30000}if(g.phase==="open"&&now>=g.deadline)g.phase="locked"}
function action(g,role,op,v,now=Date.now()){
 clock(g,now);const q=(g.deck||qs)[g.idx],host=role==="host";if(g.phase==="final")throw Error("Show already finalized");
 if(op==="start"&&host&&g.phase==="ready"){if(arcade(q)){
   g.started=now;g.go=now+randomInt(3500,7501);
   g.taps=[{last:-1,hits:0},{last:-1,hits:0}];
   g.phase=q[0]==="pattern"?"memory":"open";
   g.deadline=now+(q[0]==="pattern"?6000:q[0]==="flash"?12500:18000);
   return;
 }g.phase=q[0]==="vault"?"vault":q[6]==="memory"?"memory":"open";g.deadline=now+(g.phase==="memory"?12000:q[0]==="estimate"?45000:30000);return}
 if(op==="answer"&&!host&&g.phase==="open"&&arcade(q)&&!Object.hasOwn(g.answers,role)){
   if(q[0]==="flash"){
     if(v!=="tap")throw Error("Tap to play");
     g.answers[role]=now<g.go?-1:now-g.go;
   }else if(q[0]==="pattern"){
     if(typeof v!=="string"||!/^([1-4]){5}$/.test(v))throw Error("Enter five symbols");
     g.answers[role]=v===q[4]?1:0;
   }else{
     const beat=Math.floor((now-g.started)/1800);
     if(!Array.isArray(v)||v[0]!==beat||!Number.isInteger(v[1])||v[1]<0||v[1]>8||g.taps[role].last===beat)throw Error("Target changed");
     g.taps[role].last=beat;
     if(v[1]===q[4][beat])g.taps[role].hits++;
     return;
   }
   if(Object.keys(g.answers).length===2)g.phase="locked";
   return;
 }
 if(op==="answer"&&!host&&g.phase==="open"&&!Object.hasOwn(g.answers,role)){if(typeof v!=="number"||!Number.isFinite(v)||(q[0]==="trivia"&&(!Number.isInteger(v)||v<0||v>3))||(q[0]==="estimate"&&(v<0||v>1e12)))throw Error("Invalid answer");g.answers[role]=v;if(Object.keys(g.answers).length===2)g.phase="locked";return}
 if(op==="reveal"&&host&&g.phase==="locked"){let w=[];if(arcade(q))w=arcadeWinners(g,q);else if(q[0]==="trivia")w=[0,1].filter(i=>g.answers[i]===q[4]);else{let d=[0,1].map(i=>Object.hasOwn(g.answers,i)?Math.abs(g.answers[i]-q[4]):Infinity);let m=Math.min(...d);if(Number.isFinite(m))w=[0,1].filter(i=>d[i]===m)}let a=g.alloc[g.idx];if(g.idx===qs.length-1){a+=g.carry;g.carry=0}if(w.length){if(g.idx%2)w.reverse();w.forEach((i,j)=>{add(g,i,Math.floor(a/w.length)+(j<a%w.length?1:0));g.players[i].points++});g.result=w.map(i=>g.players[i].name).join(" & ")+(w.length===2?" split $":" wins $")+(a/100).toFixed(2)+"!"}else{g.carry+=a;g.result=g.idx===qs.length-1?"No winner • balance stays unclaimed.":"No winner • added to the finale."}g.phase="revealed";if(g.idx>=9&&w.length===1&&!g.players[w[0]].used){g.players[w[0]].steal=true;g.eligible=w[0]}return}
 if(op==="gift"&&g.phase==="vault"&&((!host&&role===g.turn%2)||(host&&v===-1))){let i=host?g.boxes.findIndex(b=>!b.opened):v;if(!Number.isInteger(i)||i<0||i>3||g.boxes[i].opened)throw Error("Gift unavailable");let who=g.turn%2,b=g.boxes[i];b.opened=true;b.by=who;if(b.kind==="cash")add(g,who,b.value);else g.players[who][b.kind]=true;g.turn++;g.result=g.players[who].name+" opened a gift!";if(g.turn===4){g.phase="revealed";g.eligible=g.players.findIndex(p=>p.steal);g.result="Vault unlocked! Use your one heist now or save it for a solo win."}return}
 if(g.phase==="revealed"&&g.eligible!==null&&((!host&&g.eligible===role&&(op==="steal"||op==="skip"))||(host&&op==="skip"))){let who=g.eligible,p=g.players[who],t=g.players[1-who];g.eligible=null;if(op==="skip"){g.result="Heist declined.";return}if(p.used||!p.steal)throw Error("Heist unavailable");p.used=true;p.steal=false;if(t.shield&&t.bank>0){t.shield=false;g.result="Shield blocked the heist!"}else{let a=Math.min(t.bank,Math.floor(g.cap*2/25));t.bank-=a;add(g,who,a);g.result=p.name+" steals $"+(a/100).toFixed(2)+"!"}return}
 if(op==="next"&&host&&g.phase==="revealed"&&g.eligible===null){if(g.idx===qs.length-1){g.phase="final";g.result="That’s a wrap!";return}g.idx++;g.phase="ready";g.answers={};g.result="";g.deadline=0;return}
 throw Error("Action not available");
}
function view(g,role,now=Date.now()){const s=structuredClone(g);clock(s,now);let q=(s.deck||qs)[s.idx],revealed=["revealed","final"].includes(s.phase),memory=q[6]==="memory";const beat=Math.floor((now-s.started)/1800);
 const extras={};
 if(role==="host")extras.lineup=(s.deck||qs).map(x=>x[1]);
 if(q[0]==="pattern"&&s.phase==="memory")extras.code=q[4];
 if(q[0]==="flash"&&s.phase==="open")extras.go=s.go;
 if(q[0]==="target"&&s.phase==="open"){
   extras.beat=beat;extras.tile=q[4][beat];
   if(role!=="host"){extras.hits=s.taps[role].hits;extras.tapped=s.taps[role].last===beat}
 }
 if(arcade(q)&&revealed)extras.scores=scores(s,q).map(v=>v===undefined?"No play":q[0]==="flash"?(v<0?"Too early":v+" ms"):q[0]==="pattern"?(v?"Correct":"Miss"):v+" / 10");
 return {...extras,theme:s.theme||"Christmas",art:s.phase==="ready"?null:q[6]==="memory"?(s.phase==="memory"?q[7]:null):q[6]==="gifts"?q[4]:q[7],id:s.id,role,cap:s.cap,unclaimed:s.cap-total(s),idx:s.idx,total:qs.length,round:q[1],kind:q[0],prompt:arcade(q)?(q[0]==="pattern"&&s.phase==="open"?"Repeat the code on your controller":q[2]):s.phase==="ready"?(memory?"Get ready to memorize the board":q[0]==="vault"?"Four gifts. Two cash prizes, a shield and a heist.":q[0]==="estimate"?"Closest estimate wins • 45 seconds":"Choose one answer • 30 seconds"):memory&&s.phase==="memory"?"Memorize the objects and positions!":memory&&s.phase==="ready"?"Get ready for the memory challenge!":q[2],choices:s.phase==="ready"||memory&&["ready","memory"].includes(s.phase)?null:q[3],visual:s.phase==="ready"?null:memory?(s.phase==="memory"?"memory":null):q[6],phase:s.phase,deadline:s.deadline,serverTime:now,count:Object.keys(s.answers).length,submitted:role!=="host"&&Object.hasOwn(s.answers,role),answer:revealed&&q[0]!=="target"?q[4]:null,result:s.result,players:s.players.map(({token,...p})=>p),eligible:s.eligible,sequence:s.turn,turn:s.turn%2,boxes:s.boxes.map(b=>b.opened?b:{opened:false}),...(role==="host"?{invites:s.players.map(({name,token})=>({name,token}))}:{})}}
const security={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","X-Robots-Tag":"noindex, nofollow","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>JTees Games • Holiday Takeover</title><link rel="stylesheet" href="/games/style.css"><script src="/games/app.js" defer></script></head><body><main><header><b>JUNE’S TEES &amp; THINGS</b><span>YOUR VISION. OUR CRAFT.</span><button id="sound" class="secondary" aria-pressed="false">Sound off</button><button id="meet" hidden>Meet view</button><button id="leave" hidden>Leave</button></header><section class="hero"><small>JTEES PRESENTS · CHRISTMAS EDITION</small><h1>The Holiday<br>Takeover</h1><p>Play it. Win it. Protect it. Steal it back!</p><svg viewBox="0 0 280 230" aria-hidden="true"><g stroke="#211819" stroke-width="4" stroke-linejoin="round"><path fill="#168c69" d="M188 20L127 92h30l-55 64h45l-61 51h194l-57-51h38l-53-64h28z"/><path fill="#ffd166" d="M188 2l7 16 18 1-14 12 5 18-16-10-16 10 5-18-14-12 18-1z"/><circle fill="#e94765" cx="166" cy="100" r="9"/><circle fill="#ffd166" cx="215" cy="142" r="11"/><g transform="rotate(-9 67 155)"><rect fill="#e94765" x="16" y="125" width="105" height="75" rx="9"/><rect fill="#fff8e9" x="11" y="115" width="115" height="24" rx="5"/><path fill="#ffd166" d="M60 115h19v85H60zM70 115c-43 0-42-38-21-32 12 4 19 21 21 32 9-23 29-43 41-26 10 16-14 25-41 26z"/></g></g></svg></section><p id="status" role="status"></p><section id="login" class="panel"><h2>Enter the game room</h2><p>Players, use your private invitation link or enter your player code. <a href="/admin/games">Host sign-in</a></p><label>Access key<input type="password" id="key" autocomplete="off"></label><button id="enter">Enter game room</button></section><section id="setup" class="panel" hidden><h2>Set up the show</h2><p>Randomized show • Two players • Google Meet</p><label>Occasion<select id="theme"><option>Christmas</option><option>New Year</option><option>Birthday</option><option>Team Celebration</option><option>Halloween</option><option>Thanksgiving</option></select></label><label>Player 1<input id="p1" maxlength="40" placeholder="Player 1"></label><label>Player 2<input id="p2" maxlength="40" placeholder="Player 2"></label><label>Prize pool (USD)<input type="number" id="cap" value="25" min="0" max="500" step=".01"></label><button id="create">Create private event</button></section><section id="room" hidden><details id="invites" class="panel" hidden><summary>Host-only invitations · do not share this panel on Meet</summary><div id="inviteList"></div></details><div id="banks" class="banks"></div><section class="stage panel"><div class="top"><span id="round" class="tag"></span><span id="timer" class="timer"></span></div><h2 id="prompt"></h2><div id="visual"></div><div id="answers"></div><p id="result" role="status"></p><div id="controls"></div><p id="progress"></p></section></section><footer>Private event • No entry fee or automatic payments • Prizes are separate from wages and benefits.</footer></main><div id="confetti" aria-hidden="true"></div></body></html>';
const css='*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 10% 10%,#ffe3df,transparent 40%),#f8f4e9;color:#211819;font:16px/1.5 system-ui,sans-serif}main{max-width:1050px;margin:auto;padding:18px}header{display:flex;align-items:center;gap:10px;flex-wrap:wrap;color:#a52429}header b{font-weight:950}header span{font-size:11px;color:#211819;font-weight:700;flex:1}.hero{isolation:isolate;position:relative;overflow:hidden;background:repeating-conic-gradient(from 5deg at 80% 50%,#a52429 0 14deg,#bc2d35 14deg 28deg);color:#fff;border:3px solid #211819;box-shadow:0 6px #211819;border-radius:22px;padding:26px;margin:15px 0 25px}.hero h1{font-size:clamp(34px,6.5vw,70px);letter-spacing:-.055em;line-height:1.02;max-width:75%;margin:8px 0;text-shadow:0 4px #65161b}.hero small,.tag{background:#ffd166;color:#211819;border-radius:30px;padding:6px 11px;font-weight:900;font-size:12px}.hero svg{position:absolute;right:0;bottom:0;width:32%;height:100%;z-index:-1}.hero p{font-weight:800}.panel{background:white;border:2px solid #211819;border-radius:18px;padding:20px;box-shadow:0 4px #211819;margin:15px 0}.banks{display:grid;grid-template-columns:1fr 1fr;gap:12px}.bank{background:#211819;color:white;border-radius:15px;padding:14px;overflow-wrap:anywhere}.bank strong{display:block;color:#ffd166;font-size:clamp(26px,5vw,48px)}.bank small{display:block}.stage{text-align:center;background:radial-gradient(ellipse,#fff,#fff2d2)}.stage h2{font-size:clamp(25px,4.3vw,48px);line-height:1.1;margin:24px 0}.top{display:flex;justify-content:space-between;align-items:center;gap:8px}.timer{background:#211819;color:#ffd166;padding:7px 13px;border-radius:10px;font-weight:900;font-size:26px;font-variant-numeric:tabular-nums}#controls,#answers{display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin:12px 0}button,input{font:inherit;border:2px solid #211819;border-radius:10px;padding:10px 13px}button{font-weight:800;background:#a52429;color:white;cursor:pointer;box-shadow:0 3px #211819}button.secondary,button.choice{background:#fff;color:#211819}button:disabled{opacity:.6;cursor:not-allowed}button:focus-visible,input:focus-visible{outline:3px solid #168c69;outline-offset:3px}button.choice{min-width:44%}.gift{min-width:20%;min-height:120px;font-size:24px;background:#168c69}.gift:nth-child(2){background:#a52429}.gift:nth-child(3){background:#6b3998}.gift:nth-child(4){background:#9b631c}label{display:block;margin:10px 0}input{background:white;max-width:100%;width:100%}#result{color:#11684d;font-weight:900;font-size:23px}#status{color:#a52429;font-weight:700}#visual svg{max-width:640px;width:100%;height:auto}.memory{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:420px;margin:auto}.memory span{font-size:42px;background:#fff;border:2px solid #211819;border-radius:12px;padding:8px}footer{font-size:13px;color:#625253;margin:25px 0}[hidden]{display:none!important}#confetti{position:fixed;inset:0;pointer-events:none;overflow:hidden}#confetti i{position:absolute;top:-20px;width:10px;height:15px;animation:fall 1.6s ease-in forwards}@keyframes fall{to{transform:translateY(105vh) rotate(700deg);opacity:.4}}@media(max-width:600px){main{padding:10px}.hero svg{opacity:.28;width:50%}.hero h1{max-width:100%}.gift{min-width:43%}.bank{padding:10px}}@media(prefers-reduced-motion:reduce){#confetti{display:none}*{animation:none!important}}';
const skin=String.raw`select{display:block;padding:10px;font:inherit;border-radius:10px;width:100%}
.playing{background:radial-gradient(ellipse at 50% -30%,#b42c39,transparent 65%),repeating-conic-gradient(from 2deg at 50% 0,#25171b 0 10deg,#30191f 10deg 20deg);min-height:100vh}
.playing header,.playing header span,.playing footer,.playing #status{color:#fff4db}
.playing .hero,.meet #invites,.meet #setup,.meet #leave,.meet footer,.meet header span,.meet #controls .secondary{display:none}
.playing header{margin-bottom:12px}.playing header b{margin-right:auto;letter-spacing:.08em}
.bank{border:2px solid #f4d38b;background:linear-gradient(120deg,#761820,#a52429);box-shadow:0 5px 0 #150b0e}
.bank+.bank{background:linear-gradient(120deg,#064536,#11765a)}
.bank strong{line-height:1.15;font-variant-numeric:tabular-nums}
.stage{border:5px solid #ffd166;outline:2px dashed #fff4db;outline-offset:3px;margin-top:24px}
.option,.choice{flex:1 1 42%;padding:10px;border-radius:12px;background:white;border:2px solid #211819;font-size:clamp(16px,2vw,24px)}
#answers p{flex-basis:100%;margin:0;font-weight:800}
#progress{margin:0;font-size:14px}.gift:disabled{opacity:.9}
.memory svg{height:1em!important}.memory span{line-height:1.1}
.meet main{max-width:1250px;padding:10px 20px}.meet .bank{padding:8px 16px}.meet .bank strong{float:right;font-size:32px}.meet .bank b{font-size:22px}.meet .stage{padding:12px}.meet h2{font-size:clamp(24px,4.6vh,52px);margin:10px}.meet #visual>svg{max-height:32vh}.meet .memory span{font-size:5vh}.meet #result{margin:5px}.meet button{padding:6px 12px}
[data-phase=final] .stage{background:radial-gradient(white,#ffe39c)}
@media(prefers-reduced-motion:no-preference){
@keyframes pop{from{transform:translateY(12px) scale(.96);opacity:.35}}
@keyframes glow{to{box-shadow:0 0 18px #ffd166}}
.gift,.choice,.option,.bank strong,#visual>svg{animation:pop .32s ease-out}
[data-phase=open] .timer,.gift:enabled{animation:glow .75s alternate infinite}
button:enabled:hover{transform:translateY(-2px)}}
`;
const arcadeCSS=String.raw`
.buzzer{font-size:clamp(34px,6vw,70px);min-height:155px;width:min(420px,95%);border-radius:90px;background:#a52429;letter-spacing:.06em;box-shadow:0 8px #59111b}.buzzer.go{background:#087758;box-shadow:0 8px #094d3e,0 0 40px #32d981}.buzzer:disabled,.tile:disabled{opacity:1}
.targetboard{display:grid;grid-template-columns:repeat(3,1fr);width:min(100%,34vh,360px);gap:8px}.tile{aspect-ratio:1;padding:0;background:#392132;font-size:clamp(26px,5vh,54px);color:#947587}.tile.hit{background:#ffd166;color:#721727}.sequence{width:100%;font-weight:900;font-size:clamp(32px,6vw,66px);letter-spacing:.1em;color:#771d2a}.pad{font-size:28px;min-width:18%;background:#60234b}.pad:nth-child(odd){background:#096551}.meet #schedule{display:none}#schedule{margin:12px auto;color:#fff}#schedule summary{cursor:pointer;font-weight:bold}
`;
const js=String.raw`
"use strict";
const $=id=>document.getElementById(id),money=n=>"$"+(n/100).toFixed(2);const hosting=location.pathname.replace(/\/$/,"")==="/admin/games";let key=hosting?"owner":sessionStorage.getItem("jtees-player-v1")||"",state=null,busy=false,serial=0,refreshing=false,signature="",offset=0,sound=false,ctx=null;
if(hosting){$("login").hidden=true;status("Opening your show…")}
if(!hosting&&location.hash.startsWith("#invite=")){key=location.hash.slice(8);history.replaceState(null,"",location.pathname);sessionStorage.setItem("jtees-player-v1",key)}
function el(tag,text,cls){const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x}
function button(text,fn,cls){const b=el("button",text,cls);b.onclick=fn;return b}
function status(t){$("status").textContent=t}
async function api(path,body){const r=await fetch((hosting?"/admin/games/":"/games/")+path,{method:body?"POST":"GET",headers:{...(hosting?{}:{Authorization:"Bearer "+key}),...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok){const e=new Error(d.error||"Request failed");e.status=r.status;throw e}return d}
$("meet").onclick=()=>{const on=document.body.classList.toggle("meet");$("invites").open=false;$("meet").textContent=on?"Exit Meet view":"Meet view";window.scrollTo(0,0)};
function logout(){if(hosting){location.assign("/admin");return}document.body.className="";$("meet").hidden=true;$("meet").textContent="Meet view";$("invites").open=false;key="";sessionStorage.removeItem("jtees-player-v1");state=null;signature="";serial++;$("login").hidden=false;$("room").hidden=true;$("setup").hidden=true;$("leave").hidden=true;$("inviteList").replaceChildren();$("key").value="";status("")}
$("leave").onclick=logout;$("enter").onclick=()=>{key=$("key").value.trim();if(!key)return;sessionStorage.setItem("jtees-player-v1",key);$("key").value="";refresh()};
async function refresh(){if(!key||refreshing||busy)return;refreshing=true;const n=++serial;try{const started=Date.now(),s=await api("state");if(n!==serial)return;const old=state;state=s;offset=(s.serverTime||Date.now())-(started+Date.now())/2;status("");render(old)}catch(e){if(n!==serial)return;if(hosting&&[401,403].includes(e.status)){key="";status("Owner sign-in required. Reload to sign in.")}else if(e.status===401){logout();status("Invalid or expired access key.")}else status("Connection interrupted — retrying.")}finally{refreshing=false}}
async function send(op,value){if(busy||!state)return;busy=true;const n=++serial;try{await api("action",{id:state.id,idx:state.idx,turn:state.sequence,op,value});const old=state,s=await api("state");if(n!==serial)return;state=s;offset=s.serverTime-Date.now();status("");render(old)}catch(e){if(n===serial)status(e.message)}finally{busy=false}}
$("create").onclick=async()=>{if(busy)return;const v=$("cap").value,n=Number(v);if(!v||!Number.isFinite(n)||Math.abs(n*100-Math.round(n*100))>1e-6){status("Enter a valid USD amount");return}busy=true;const seq=++serial;try{await api("create",{theme:$("theme").value,names:[$("p1").value,$("p2").value],cap:Math.round(n*100)});const s=await api("state");if(seq!==serial)return;state=s;render(null);status("")}catch(e){if(seq===serial)status(e.message)}finally{busy=false}};
function svg(tag,attrs){const e=document.createElementNS("http://www.w3.org/2000/svg",tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,String(v)));return e}
function visual(s){const v=$("visual");v.replaceChildren();if(s.visual==="ornaments"){const a=svg("svg",{viewBox:"0 0 630 280",role:"img","aria-label":"Red, green and gold ornaments"});for(let i=0;i<35;i++){const x=45+i%7*90,y=30+Math.floor(i/7)*54;a.append(svg("circle",{cx:x,cy:y,r:19,fill:s.art?["#a52429","#168c69","#ffd166"][s.art[i]]:(i*13)%35<17?"#a52429":i%2?"#168c69":"#ffd166",stroke:"#211819","stroke-width":2}),svg("rect",{x:x-6,y:y-24,width:12,height:7,rx:2,fill:"#8a651e"}))}v.append(a)}else if(s.visual==="memory"){const g=el("div",undefined,"memory");(s.art||["🎄","⛄","🧸","🎁","🎅","🔔","🧦","🍬","⭐"]).forEach((x,i)=>{const cell=el("span",!s.art&&i===7?"":x);if(!s.art&&i===7){const a=svg("svg",{viewBox:"0 0 90 90",role:"img","aria-label":"Candy cane"});a.append(svg("path",{d:"M35 79V27a16 16 0 0 1 32 0v9",fill:"none",stroke:"#a52429","stroke-width":20,"stroke-linecap":"round"}),svg("path",{d:"M35 79V27a16 16 0 0 1 32 0v9",fill:"none",stroke:"#fff","stroke-width":15,"stroke-dasharray":"8 8","stroke-linecap":"round"}));cell.append(a)}g.append(cell)});v.append(g)}else if(s.visual==="gifts"){const a=svg("svg",{viewBox:"0 0 640 200",role:"img","aria-label":"Four labelled gift boxes"});for(let i=0;i<4;i++){const g=svg("g",{transform:"translate("+(i*160+10)+" 0)"});for(const [x,y,w,h,fill] of [[10,60,120,100,"#a52429"],[4,50,132,25,"#e94765"],[60,50,18,110,"#ffd166"],[10,i===(s.art??2)?112:96,120,12,"#ffd166"]])g.append(svg("rect",{x,y,width:w,height:h,fill,rx:2}));const t=svg("text",{x:70,y:190,"text-anchor":"middle"});t.textContent="Gift "+["A","B","C","D"][i];g.append(t);a.append(g)}v.append(a)}}
$("sound").onclick=async()=>{try{if(sound)sound=false;else{ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();await ctx.resume();sound=ctx.state==="running"}}catch{sound=false}$("sound").textContent="Sound "+(sound?"on":"off");$("sound").setAttribute("aria-pressed",String(sound))};
function celebrate(){if(!matchMedia("(prefers-reduced-motion: reduce)").matches){const v=$("confetti");v.replaceChildren();for(let i=0;i<35;i++){const x=el("i");x.style.left=Math.random()*100+"%";x.style.background=["#a52429","#ffd166","#168c69","#e94765"][i%4];x.style.animationDelay=Math.random()*.25+"s";v.append(x)}setTimeout(()=>v.replaceChildren(),2100)}if(sound&&ctx?.state==="running"){[523,659,784].forEach((f,i)=>{let o=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+i*.12;o.frequency.value=f;g.gain.setValueAtTime(.07,t);g.gain.exponentialRampToValueAtTime(.001,t+.24);o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+.25)})}}
async function copy(t){try{await navigator.clipboard.writeText(t);status("Copied. Share privately.")}catch{status("Clipboard unavailable; use your browser's copy controls.")}}
let patternEntry="",patternId="";
function arcadeBoard(s,a,host){
 const open=s.phase==="open",play=open&&!host&&!s.submitted;
 if(s.phase==="ready")return;
 if(["revealed","final"].includes(s.phase)){
   s.scores.forEach((score,i)=>a.append(el("strong",s.players[i].name+" · "+score,"option")));
   if(s.kind==="pattern")a.append(el("p","Sequence: "+s.answer.split("").join("  ")));
   return;
 }
 if(s.phase==="locked"){a.append(el("p","Time to reveal!"));return}
 if(s.kind==="flash"){
   if(s.submitted){a.append(el("p","Tap locked!"));return}
   const b=button("WAIT",()=>send("answer","tap"),"buzzer");b.disabled=host;b.id="buzzer";a.append(b);light();return;
 }
 if(s.kind==="target"){
   const board=el("div",undefined,"targetboard");
   for(let i=0;i<9;i++){
     const x=button(i===s.tile?"★":"·",()=>send("answer",[s.beat,i]),"tile"+(i===s.tile?" hit":""));
     x.setAttribute("aria-label","Tile "+(i+1)+(i===s.tile?" star":""));x.disabled=!play||s.tapped;board.append(x);
   }
   a.append(board,el("p","Target "+(s.beat+1)+" / 10"+(host?"":" · "+s.hits+" hits")));return;
 }
 if(s.phase==="memory"){a.append(el("div",s.code.split("").join("  "),"sequence"));return}
 if(!play){a.append(el("p",host?s.count+" of 2 locked":"Sequence locked"));return}
 const id=s.id+"-"+s.idx;if(patternId!==id){patternId=id;patternEntry=""}
 const output=el("div",undefined,"sequence");
 const submit=button("Lock sequence",()=>send("answer",patternEntry));
 function show(){output.textContent=patternEntry.padEnd(5,"_").split("").join("  ");submit.disabled=patternEntry.length!==5}
 a.append(output);
 for(let i=1;i<=4;i++)a.append(button(String(i),()=>{if(patternEntry.length<5)patternEntry+=i;show()},"pad"));
 a.append(button("Clear",()=>{patternEntry="";show()},"secondary"),submit);show();
}
function light(){
 const b=$("buzzer");
 if(!b||!state||state.kind!=="flash")return;
 const go=Date.now()+offset>=state.go;
 b.classList.toggle("go",go);b.textContent=go?"TAP!":"WAIT";
}
setInterval(light,35);

function render(old){const s=state;if(!s)return;$("login").hidden=true;$("leave").hidden=false;$("setup").hidden=!(s.empty||s.role==="host"&&s.phase==="final");$("room").hidden=!!s.empty;document.body.classList.toggle("playing",!s.empty);if(s.empty){signature="";return}const sig=JSON.stringify({...s,serverTime:0});if(sig===signature)return;signature=sig;const host=s.role==="host";$("meet").hidden=!host;document.body.dataset.phase=s.phase;$("invites").hidden=!host;$("inviteList").replaceChildren();if(host)s.invites.forEach(p=>{const row=el("p",p.name+" — ");row.append(button("Copy private invite",()=>copy(location.origin+"/games#invite="+p.token)));$("inviteList").append(row)});
$("banks").replaceChildren();s.players.forEach((p,i)=>{const b=el("div",undefined,"bank");b.append(el("b",p.name+(i===s.role?" • YOU":"")),el("strong",money(p.bank)),el("small",p.points+" points • "+(p.shield?"🛡 Shield":"No shield")+" • "+(p.used?"Heist used":p.steal?"⚡ Heist ready":"No heist")));$("banks").append(b)});$("round").textContent=s.theme+" • "+s.round+" • "+(s.idx+1)+"/"+s.total;$("prompt").textContent=s.phase==="final"?(s.players[0].bank===s.players[1].bank?"It’s a tie!":(s.players[0].bank>s.players[1].bank?s.players[0].name:s.players[1].name)+" wins!"):s.prompt;$("result").textContent=s.result;$("progress").textContent=money(s.cap)+" pool • "+money(s.unclaimed)+" unclaimed • "+(s.phase==="final"?"final, not paid":"provisional");visual(s);const a=$("answers"),c=$("controls");const focused=a.contains(document.activeElement);const typed=a.querySelector("input")?.value;a.replaceChildren();c.replaceChildren();
if(host&&s.lineup){
 let d=$("schedule");if(!d){d=el("details");d.id="schedule";$("room").append(d)}
 const list=el("ol");s.lineup.forEach((title,i)=>list.append(el("li",(s.idx===i?"▶ ":"")+title)));
 d.replaceChildren(el("summary","Show lineup · 13 rounds"),list);
}
if(["flash","target","pattern"].includes(s.kind))arcadeBoard(s,a,host);
else if(s.phase==="vault"||s.kind==="vault"&&s.phase==="revealed"){s.boxes.forEach((b,i)=>{const x=button(b.opened?(b.kind==="cash"?money(b.value):b.kind==="shield"?"🛡 Shield":"⚡ Heist")+" • "+s.players[b.by].name:"🎁 Gift "+(i+1),()=>send("gift",i),"gift");x.disabled=host||s.turn!==s.role||b.opened;a.append(x)});if(s.phase==="vault"){c.append(el("p",s.players[s.turn].name+" is choosing."));if(host)c.append(button("Open next gift for disconnected player",()=>{if(confirm("Open a gift for this player?"))send("gift",-1)},"secondary"))}}
else if(s.phase==="open"&&!host&&!s.submitted){if(s.choices)s.choices.forEach((q,i)=>a.append(button(q,()=>send("answer",i),"choice")));else{const input=el("input");input.type="number";input.min="0";input.placeholder="Your estimate";input.value=typed||"";a.append(input,button("Lock in answer",()=>{if(input.value.trim()==="")return status("Enter an estimate.");send("answer",Number(input.value))}));if(focused)input.focus()}}
else if(["open","locked"].includes(s.phase)){if(host&&s.choices)s.choices.forEach(q=>a.append(el("strong",q,"option")));a.append(el("p",host?s.count+" of 2 answers locked":s.submitted?"Answer locked!":"Time is up."))}
else if(["revealed","final"].includes(s.phase)&&s.answer!==null){a.append(el("p","Answer: "+(s.choices?s.choices[s.answer]:s.answer)))}
if(host&&s.phase==="ready")c.append(button("Start challenge",()=>send("start")));if(host&&s.phase==="locked")c.append(button("Reveal answers",()=>send("reveal")));
if(s.phase==="revealed"){if(s.eligible!==null){c.append(el("p",s.players[s.eligible].name+" can use a heist!"));if(s.eligible===s.role)c.append(button("⚡ Steal up to "+money(Math.floor(s.cap*2/25)),()=>send("steal")),button("Skip heist",()=>send("skip")));if(host)c.append(button("Skip for disconnected player",()=>{if(confirm("Skip this heist?"))send("skip")},"secondary"))}else if(host)c.append(button(s.idx===s.total-1?"Finalize prize banks":"Next challenge →",()=>send("next")))}
if(s.phase==="final"&&host)c.append(button("Copy unpaid Wise totals",()=>copy(["JTees — unpaid prizes",...s.players.map(p=>p.name+": "+money(p.bank)),"Total: "+money(s.cap-s.unclaimed)].join("\n"))));if(old&&(old.phase!==s.phase||old.result!==s.result)&&["revealed","final","vault"].includes(s.phase))celebrate()}
setInterval(()=>{if(state?.deadline&&["open","memory"].includes(state.phase)){const n=Math.max(0,Math.ceil((state.deadline-Date.now()-offset)/1000));$("timer").textContent=String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0")}else $("timer").textContent="—"},200);setInterval(()=>{if(state?.kind==="target"&&state.phase==="open")refresh()},300);setInterval(refresh,850);refresh();
`;
// Shared PostgreSQL store, independent namespaces for Quest and game prizes.
const eventKey='private:jtees:takeover:v1';
function gameHandlers(app,{pool,currentActor,clientIp,fromAnotherSite}) {
  const limits=new Map();
  function guard(req,res,next){
    res.set(security);
    if(req.method==='POST' && (fromAnotherSite(req)||!req.is('application/json')||
        !req.body||Array.isArray(req.body)||typeof req.body!=='object'||
        Buffer.byteLength(JSON.stringify(req.body))>8192))return res.status(400).json({error:'Invalid request'});
    const ip=clientIp(req),now=Date.now();
    if(limits.size>1000)for(const [k,v] of limits)if(v.end<=now)limits.delete(k);
    if(!limits.has(ip)&&limits.size>5000)return res.status(429).json({error:'Busy'});
    let bucket=limits.get(ip);
    if(!bucket||bucket.end<=now){bucket={end:now+60000,n:0};limits.set(ip,bucket)}
    if(++bucket.n>600)return res.status(429).json({error:'Please slow down'});
    return next();
  }
  function owner(req,res,next){
    if(currentActor()?.kind!=='owner')return res.status(403).json({error:'Owner sign-in required'});
    return next();
  }
  function api(host,op){
    return async(req,res)=>{
      const bearer=host?null:req.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
      const denied=()=>res.status(401).json({error:'Invalid or expired invitation'});
      if(!host&&!bearer)return denied();
      let db,inTransaction=false;
      try {
        db=await pool.connect();
        const write=op!=='state';
        if(write){
          await db.query('BEGIN');inTransaction=true;
          if(op==='create')await db.query("INSERT INTO shop_settings(key,value) VALUES($1,'null'::jsonb) ON CONFLICT DO NOTHING",[eventKey]);
        }
        const game=(await db.query('SELECT value FROM shop_settings WHERE key=$1'+(write?' FOR UPDATE':''),[eventKey])).rows[0]?.value;
        const role=host?'host':game?.players.findIndex(p=>same(bearer,p.token));
        if(!host&&!(role>=0)){
          if(inTransaction){await db.query('ROLLBACK');inTransaction=false}
          return denied();
        }
        if(!write)return res.json(game?view(game,role):{empty:true,role,serverTime:Date.now()});
        const b=req.body;
        let next;
        try{
          if(op==='create'){
            if(!host||game&&game.phase!=='final')throw Error('Finish the current show first.');
            next=create(b.names,b.cap,b.theme,game);
          }else{
            if(!game||b.id!==game.id||b.idx!==game.idx||b.op==='gift'&&b.turn!==game.turn)throw Error('Round changed. Refresh and retry.');
            next=structuredClone(game);
            action(next,role,b.op,b.value);
          }
          if(next.players.some(p=>!Number.isSafeInteger(p.bank)||p.bank<0)||total(next)>next.cap)throw Error('Invalid prize totals');
        }catch(e){
          await db.query('ROLLBACK');inTransaction=false;
          return res.status(400).json({error:e.message});
        }
        if(op==='create'&&game){
          const summary={theme:game.theme,cap:game.cap,players:game.players.map(({name,bank,points})=>({name,bank,points}))};
          await db.query('INSERT INTO shop_settings(key,value) VALUES($1,$2::jsonb) ON CONFLICT DO NOTHING',[eventKey+':final:'+game.id,JSON.stringify(summary)]);
        }
        await db.query('UPDATE shop_settings SET value=$2::jsonb,updated_at=NOW() WHERE key=$1',[eventKey,JSON.stringify(next)]);
        await db.query('COMMIT');inTransaction=false;
        return res.json({ok:true});
      }catch{
        if(inTransaction)await db.query('ROLLBACK').catch(()=>{});
        return res.status(503).json({error:'Game storage unavailable. Refresh before retrying.'});
      }finally{if(db)db.release()}
    };
  }

  const page=(_req,res)=>res.type('html').send(html);
  app.get('/games',guard,page);
  app.get('/games/style.css',guard,(_req,res)=>res.type('css').send(css+skin+arcadeCSS));
  app.get('/games/app.js',guard,(_req,res)=>res.type('js').send(js));
  app.get('/games/state',guard,api(false,'state'));
  app.post('/games/action',guard,api(false,'action'));
  return {guard,owner,page,api};
}
module.exports={gameHandlers};

