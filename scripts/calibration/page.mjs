// A mentor's marking page: one file, opened in Chrome on a computer, offline.
// It shows one piece of work at a time with a list of bands to choose from,
// so a sheet cannot come back with 6.3 or a gap nobody saw. The file it saves
// has numbers and marks only, no student's text. Tested in
// tests/e2e/marking-page.mjs. The CSV beside it does the same job.
import { names } from "./sheets.mjs";

const HOW = {
  open: [["Use the IELTS band descriptors you use in class. For homework (short_writing), judge the language at the length the question asks for.", "Darsda ishlatadigan IELTS mezonlari bo‘yicha baholang. Uy vazifasida (short_writing) tilni savol talab qilgan hajmda baholang, qisqaligi uchun ball tushirmang."],
    ["Task 1: \"Task Response\" means Task Achievement.", "Task 1 da \"Task Response\" — Task Achievement degani."]],
  speak: [["Listen to the whole recording, twice if you need to. Use the IELTS band descriptors you use in class.", "Yozuvni oxirigacha tinglang, kerak bo‘lsa ikki marta. Darsda ishlatadigan IELTS mezonlari bo‘yicha baholang."],
    ["A poor phone or an accent is not a mistake: lower Pronunciation only for what is hard to understand.", "Yomon mikrofon yoki aksent xato emas: Pronunciation ballini faqat tushunish qiyin bo‘lsa tushiring."]],
};
const ALL = [["Mark alone. Do not show or discuss the work or your marks, and do not use ChatGPT or any other AI.", "Yolg‘iz baholang. Ishlarni ham, ballaringizni ham hech kimga ko‘rsatmang va muhokama qilmang; ChatGPT yoki boshqa sun’iy intellektdan foydalanmang."],
  ["Four criteria first, then the overall band. Half bands are fine. Mark what is there, not who you think wrote it.", "Avval to‘rtta mezon, keyin umumiy ball. Yarim ballar mumkin. Kim yozganini o‘ylamang, faqat ishning o‘zini baholang."],
  ["Off topic, empty or not in English: still give a band, and write it in the notes.", "Mavzudan tashqari, bo‘sh yoki inglizcha bo‘lmagan ishga ham ball qo‘ying va izohda yozing."],
  ["You recognise the student, or see a name or a phone number: write STOP in the notes and tell the coordinator.", "O‘quvchini tanib qolsangiz yoki ism, telefon raqami ko‘rsangiz: izohga STOP deb yozing va koordinatorga ayting."],
  ["Press \"Save the file\" after every sitting, and send the last one when the counter is full. Do not forward this page to anyone.", "Har safar ishni tugatganda \"Save the file\" tugmasini bosing; hammasi tugagach oxirgi faylni yuboring. Bu sahifani hech kimga yubormang."]];

const safe = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");
/**
 * `as`, for other sheets than the mentors' (scripts/writing-validation.mjs): { criteria, top, overall, how }. Marks go from
 * `top` down to 0 in halves (`step` 1: whole marks); overall false: no mark for the whole. A row may have a `picture` (a data URL).
 */
export function markingPage(name, type, rows, seed, as = {}) {
  const data = safe({ name, type, rows, top: 9, step: 0.5, overall: true, criteria: names(type), how: [...ALL.slice(0, 1), ...HOW[type], ...ALL.slice(1)], ...as, store: `jamy-marks:${name}:${seed}` });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${name}: marking</title>
<style>
body{font:16px/1.55 system-ui,sans-serif;margin:0;background:#f6f4f0;color:#1c2722}main,header>div{max-width:1100px;margin:auto;padding:14px 18px}
header{position:sticky;top:0;background:#15392c;color:#fff}header>div{display:flex;gap:10px;align-items:center;flex-wrap:wrap}header b{margin-right:auto}
button,select,input,textarea{font:inherit;padding:7px 11px;border:1px solid #b9b4aa;border-radius:7px;background:#fff;color:#1c2722}button{cursor:pointer}button.main{background:#e9b949;border-color:#e9b949}
details,section{background:#fff;border:1px solid #ddd8ce;border-radius:10px;padding:12px 16px;margin:0 0 14px}li{margin:0 0 7px}li small{display:block;color:#5d6660}
.work{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:14px}@media(max-width:800px){.work{grid-template-columns:1fr}}.text{white-space:pre-wrap;overflow-wrap:anywhere}h2{font-size:14px;margin:0 0 4px;color:#5d6660}
label{display:block;margin:0 0 10px;font-size:14px}label select,label input,label textarea{display:block;width:100%;box-sizing:border-box;margin-top:3px}audio{width:100%}.missing{outline:2px solid #c0432f}
nav{display:flex;flex-wrap:wrap;gap:5px}nav button{padding:3px 8px;font-size:13px}nav .done{background:#cfe6d8}nav .now{outline:2px solid #15392c}
</style>
<header><div><b id="count"></b><button id="load">Continue from a saved file</button><button id="save" class="main">Save the file</button><input id="file" type="file" accept=".csv" hidden></div></header>
<main><details id="how" open><summary><b>How to mark · Qanday baholash kerak</b></summary><ol id="rules"></ol></details><p id="say" role="status"></p>
<div class="work"><section id="work"></section><section id="marks"></section></div><section><nav id="all"></nav></section></main>
<script>
const D=${data};
const BAND="Overall band",NEED=[...D.criteria,...(D.overall?[BAND]:[])],FIELDS=[...NEED,"minutes","notes"],$=(i)=>document.getElementById(i),el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};
let marks={},at=0;try{marks=JSON.parse(localStorage.getItem(D.store))||{}}catch{}
const done=(r)=>NEED.every((f)=>marks[r.number]?.[f]);
const keep=()=>{try{localStorage.setItem(D.store,JSON.stringify(marks))}catch{$("say").textContent="This browser does not remember your marks: press Save the file often."}};
const cell=(v)=>'"'+String(v??"").replace(/^[=+\\-@\\t\\r]/,"'$&").replace(/"/g,'""')+'"';
function csv(){return "\\uFEFF"+[["number",...FIELDS],...D.rows.map((r)=>[r.number,...FIELDS.map((f)=>marks[r.number]?.[f]??"")])].map((r)=>r.map(cell).join(",")).join("\\r\\n")+"\\r\\n"}
function read(t){const rows=[[]];let c="",q=false;t=t.replace(/^\\uFEFF/,"");for(let i=0;i<t.length;i++){const x=t[i];if(q){if(x=='"'&&t[i+1]=='"'){c+='"';i++}else if(x=='"')q=false;else c+=x}else if(x=='"')q=true;else if(x==","){rows.at(-1).push(c);c=""}else if(x=="\\n"){rows.at(-1).push(c.replace(/\\r$/,""));c="";rows.push([])}else c+=x}const[h,...b]=rows;return b.filter((r)=>r.length>1).map((r)=>Object.fromEntries(h.map((k,i)=>[k,r[i]??""])))}
function count(){const n=D.rows.filter(done).length;$("count").textContent=D.name+": "+n+" of "+D.rows.length+" marked";[...$("all").children].forEach((b,i)=>{b.className=(done(D.rows[i])?"done ":"")+(i==at?"now":"")})}
function show(i){at=Math.max(0,Math.min(D.rows.length-1,i));const r=D.rows[at],m=marks[r.number]??={};
 $("work").replaceChildren(el("h2",{textContent:r.number+" · "+r.task}),el("p",{className:"text",textContent:r.question}),...(r.picture?[el("img",{src:r.picture,alt:"The picture of the task",style:"max-width:100%"})]:[]),...(r.material?[el("h2",{textContent:"Material"}),el("p",{className:"text",textContent:r.material})]:[]),
  ...(D.type=="speak"?[el("audio",{controls:true,src:r.recording})]:[el("h2",{textContent:"Answer · "+r.answer.trim().split(/\\s+/).length+" words"}),el("p",{className:"text",id:"answer",textContent:r.answer})]));
 const avg=el("small"),tell=()=>{const v=D.criteria.map((f)=>m[f]).filter(Boolean).map(Number);avg.textContent=v.length==D.criteria.length?"Average of the four: "+v.reduce((a,b)=>a+b,0)/4:""};
 const inputs=FIELDS.map((f)=>{const band=NEED.includes(f),x=band?el("select",{},el("option",{value:"",textContent:"–"}),...Array.from({length:D.top/D.step+1},(_,k)=>el("option",{value:String(D.top-k*D.step),textContent:D.top-k*D.step}))):f=="notes"?el("textarea",{rows:2}):el("input",{type:"number",min:0,max:120});
  x.name=f;x.value=m[f]??"";x.onchange=()=>{m[f]=x.value;x.classList.remove("missing");tell();keep();count()};return el("label",{},f+(f=="minutes"||f=="notes"?" (optional)":""),x,...(f==NEED.at(-1)?[avg]:[]))});
 const go=(d)=>el("button",{textContent:d<0?"← Back":"Next →",className:d<0?"":"main",onclick:()=>{if(d>0&&!done(r)){for(const s of $("marks").querySelectorAll("select"))s.classList.toggle("missing",!s.value);if(!confirm("Not all bands are chosen. Go on and come back later?"))return}show(at+d);scrollTo(0,0)}});
 $("marks").replaceChildren(...inputs,go(-1)," ",go(1));tell();count()}
$("rules").append(...D.how.map(([a,b])=>el("li",{},a,el("small",{lang:"uz",textContent:b}))));$("all").append(...D.rows.map((r,i)=>el("button",{textContent:r.number,onclick:()=>show(i)})));
$("save").onclick=()=>{const left=D.rows.filter((r)=>!done(r)).length,a=el("a",{href:URL.createObjectURL(new Blob([csv()],{type:"text/csv"})),download:D.name+"-marks.csv"});a.click();$("say").textContent=left?"Saved. "+left+" still to mark.":"Saved, and complete. Send "+D.name+"-marks.csv to the coordinator."};
$("load").onclick=()=>$("file").click();$("file").onchange=async(e)=>{const f=e.target.files[0];if(!f)return;const known=new Set(D.rows.map((r)=>r.number)),rows=read(await f.text()).filter((r)=>known.has(r.number));for(const r of rows)marks[r.number]=Object.fromEntries(FIELDS.map((k)=>[k,r[k]??""]));keep();show(at);$("say").textContent=rows.length?"Loaded "+rows.length+" rows.":"That file is not for this sheet."};
$("how").open=!Object.keys(marks).length;show(Math.max(0,D.rows.findIndex((r)=>!done(r))));
</script></html>
`;
}
