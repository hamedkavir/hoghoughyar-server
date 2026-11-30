"use strict";
/* print/form-designer.js — چیدمان آزاد و طراح فرم‌ها
   بخشی از تفکیک مرحله‌ای app.js (نسخهٔ ۱۱۱): اسکریپت کلاسیک با دامنهٔ سراسری مشترک؛ ترتیب بارگذاری در payslip-online.html مهم است. */
psModule("print/form-designer");
/* ---------- چیدمان آزاد ---------- */
// شناسه‌گذاری بخش‌های فرم (فرزندان مستقیم .doc)، شبکه‌های فیلد (.d-fg) و فیلدها (.d-fl)
function lyAssign(doc){
  const seen={},uniq=b=>{seen[b]=(seen[b]||0)+1;return seen[b]>1?b+"#"+seen[b]:b};
  [...doc.children].forEach(c=>{const sl=c.querySelector("[data-slot]");c.dataset.lid=uniq(sl?"s:"+sl.getAttribute("data-slot"):"c:"+String(c.className||c.tagName).split(" ")[0])});
  doc.querySelectorAll(".d-fg").forEach((g,i)=>{g.dataset.gid="g"+i});
  doc.querySelectorAll(".d-sigs").forEach((g,i)=>{g.dataset.gid="g"+(900+Math.min(i,99))});   // v147: ردیف امضاها مثل ردیف فیلدها ستون‌پذیر است
  doc.querySelectorAll(".d-fl").forEach(f=>{const sm=f.querySelector("small");f.dataset.lid=uniq("f:"+(sm?sm.textContent.trim():"?"))});
  // v146: اجزای سربرگ (نام سازمان، نام صندوق، لوگو، عبارت بالا، شماره، تاریخ) جدا از هم قابل انتخاب/پنهان‌کردن‌اند
  const hd=doc.querySelector(":scope>.d-head"),P=(el,id)=>{if(el){el.dataset.lid=id;el.dataset.part="1"}};
  if(hd){
    const r=hd.querySelector(":scope>.d-r"),c=hd.querySelector(":scope>.d-c"),l=hd.querySelector(":scope>.d-l");
    P(r,"h:r");P(c,"h:c");P(l,"h:l");
    if(r){P(r.querySelector(":scope>b"),"h:org");P(r.querySelector(":scope>span"),"h:fund")}
    if(c){P(c.querySelector(":scope>img"),"h:logo");P(c.querySelector(":scope>div"),"h:bsm")}
    if(l){const ds=l.querySelectorAll(":scope>div");P(ds[0],"h:num");P(ds[1],"h:date")}
    // v149: خط‌های زیر سربرگ (ضخیم و نازک) المان واقعی‌اند تا انتخاب، پنهان و رنگ/ضخامت‌دادن ممکن شود؛ ظاهر پیش‌فرض عین قبل است
    hd.dataset.hl="1";
    ["h:line","h:line2"].forEach((id,i)=>{if(!hd.querySelector(':scope>.d-hline[data-lid="'+id+'"]')){const e=document.createElement("span");e.className="d-hline d-hline"+(i+1);P(e,id);hd.appendChild(e)}});
  }
  // v146: هر خانهٔ امضا مستقل است (قبلاً کل ردیف امضاها یک بلوک بود)؛ شناسه از جایگاه متن قابل‌ویرایش یا عنوان خانه
  doc.querySelectorAll(".d-sigs").forEach(g=>[...g.children].forEach(c=>{
    if(!c.classList.contains("d-sig"))return;
    const sl=c.querySelector("[data-slot]"),tn=[...c.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());
    P(c,uniq("sg:"+(sl?sl.getAttribute("data-slot"):(tn?tn.textContent.trim().slice(0,24):"?"))));
  }));
  // v146: اجزای داخل کادرهای پیش‌فرض فرم (.d-card/.d-sec/.d-box) شناسه دارند تا بشود از کادر بیرون کشید
  [...doc.children].filter(c=>c.matches(LY_BOX)&&c.dataset.grp!=="1").forEach(b=>[...b.children].forEach((k,i)=>{
    if(!k.dataset.lid)k.dataset.lid=b.dataset.lid+">"+i;k.dataset.kid="1";
  }));
}
const LY_CELL=".d-fl,.d-sig,.d-sigimg";             // v148: خانهٔ قابل‌قرارگیری در ردیف چندستونه (فیلد، امضا، تصویر امضای مدیر)
const LY_BOX=".d-card,.d-sec,.d-box";                 // کادرهای پیش‌فرض (کادر گروهی کاربر data-grp دارد و جدا حساب می‌شود)
const lyInBox=el=>!!(el&&el.dataset&&el.dataset.kid==="1"&&el.parentElement&&el.parentElement.matches(LY_BOX)&&el.parentElement.dataset.grp!=="1");
const LY_POS=["abs","x","y","w","h","z","rot","lock","pb"];   // کلیدهای «جایگاه»؛ بقیه «ظاهر» است
const lyLookOf=st=>{const o={};Object.keys(st||{}).forEach(k=>{if(!LY_POS.includes(k))o[k]=st[k]});return o};
function lyApplyLook(el,src){const cur=lyStOf(el),n={};LY_POS.forEach(k=>{if(cur[k]!=null)n[k]=cur[k]});Object.assign(n,lyLookOf(src));lyStyle(el,Object.keys(n).length?n:null)}
// v146: اجزای بیرون‌کشیده از کادر پیش‌فرض را به سطح فرم می‌آورد (پیش از گروه‌ها و ترتیب)
function lyExtract(doc,L){
  const out=new Set(L.out||[]);if(!out.size)return;
  [...doc.children].filter(c=>c.matches(LY_BOX)&&c.dataset.grp!=="1").forEach(b=>{
    const mv=[...b.children].filter(k=>k.dataset.kid&&out.has(k.dataset.lid));if(!mv.length)return;
    const rest=[...b.children].filter(k=>!mv.includes(k)),fr=rest[0];
    const before=mv.filter(k=>!fr||(k.compareDocumentPosition(fr)&Node.DOCUMENT_POSITION_FOLLOWING)),after=mv.filter(k=>!before.includes(k));
    before.forEach(k=>doc.insertBefore(k,b));let ref=b;after.forEach(k=>{doc.insertBefore(k,ref.nextSibling);ref=k});
    if(!b.children.length)b.remove();
  });
}
const LY_FF={vazir:'Vazirmatn,Tahoma,sans-serif',tahoma:'Tahoma,sans-serif',arial:'Arial,Helvetica,sans-serif',times:'"Times New Roman",serif',mono:'Consolas,"Courier New",monospace'};
const LY_ST_PROPS=["fontFamily","fontStyle","textDecoration","letterSpacing","filter","position","left","top","width","height","zIndex","opacity","transform","color","lineHeight","margin","pageBreakBefore","border","borderStyle","borderWidth","borderColor","borderRadius","background","padding","marginTop","marginBottom","fontSize","textAlign","fontWeight","minHeight"];
// ظاهر یک بخش/فیلد: کادر، رنگ، گردی، پس‌زمینه، فاصله‌ها، ارتفاع، قلم، تراز، خط زیر عنوان کادر
function lyStyle(el,st){
  LY_ST_PROPS.forEach(p=>{el.style[p]=""});{const im0=el.querySelector("img");if(im0&&(el.classList.contains("d-sigimg")||el.classList.contains("d-cimg"))){im0.style.width="";im0.style.height="";im0.style.objectFit="";im0.style.transform="";im0.style.filter="";im0.style.objectPosition=""}}
  const t=el.querySelector(":scope>.d-card-t");if(t)t.style.borderBottom="";
  el.removeAttribute("data-fs");el.removeAttribute("data-af");el.removeAttribute("data-af0");
  el.dataset.st=JSON.stringify(st||{});if(!st)return;
  const S=el.style;
  if(st.bs==="none")S.border="none";
  else if(st.bs){S.borderStyle=st.bs;S.borderWidth=(st.bw!=null?st.bw:1.5)+"px";S.borderColor=st.bc||"#1e5a7a"}
  else{if(st.bw!=null)S.borderWidth=st.bw+"px";if(st.bc)S.borderColor=st.bc}
  if(st.br!=null)S.borderRadius=st.br+"px";
  if(st.bg)S.background=st.bg;
  if(st.pad!=null)S.padding=st.pad+"px";
  if(st.mt!=null)S.marginTop=st.mt+"px";
  if(st.mb!=null)S.marginBottom=st.mb+"px";
  if(st.fs){S.fontSize=st.fs+"px";el.dataset.fs="1"}   // v146: data-fs ← css «.doc [data-fs] ...» اندازه را به عناصر داخلی (.d-sig، .d-fl b، جدول و ...) می‌رساند
  if(st.ta)S.textAlign=st.ta;
  if(st.fw)S.fontWeight=st.fw==="b"?"700":"400";
  if(st.minh!=null)S.minHeight=st.minh+"px";
  if(st.pb)S.pageBreakBefore="always";
  if(st.abs){S.position="absolute";S.left=(st.x||0)+"mm";S.top=(st.y||0)+"mm";if(st.w)S.width=st.w+"mm";if(st.h)S.height=st.h+"mm";S.margin="0";el.draggable=false}
  if(st.af&&st.abs&&st.h){el.dataset.af="1";if(el.isConnected)setTimeout(()=>{try{lyAF(lyRoot())}catch(_){}},0)}   // v153: کوچک‌شدن خودکار قلم تا متن در ارتفاع ثابت جا شود
  if(st.z)S.zIndex=st.z;
  if(st.op!=null)S.opacity=st.op/100;
  if(st.rot)S.transform=`rotate(${st.rot}deg)`;
  if(st.fc)S.color=st.fc;
  if(st.lh)S.lineHeight=st.lh;
  if(st.ff)S.fontFamily=LY_FF[st.ff]||"";if(st.fi)S.fontStyle="italic";if(st.fu)S.textDecoration="underline";if(st.ls!=null)S.letterSpacing=st.ls+"px";
  const im=el.querySelector("img");
  if(im&&(el.classList.contains("d-sigimg")||el.classList.contains("d-cimg"))){
    if(st.abs&&st.w&&st.h){im.style.width="100%";im.style.height="100%"}
    else{im.style.width=st.iw?st.iw+"mm":"";im.style.height=st.ih?st.ih+"mm":""}
    im.style.objectFit=st.ar==="f"?"fill":((st.abs&&st.w&&st.h)||(st.iw&&st.ih)?"contain":"");
    if(st.of)im.style.objectFit=st.of;
    if(st.ox!=null||st.oy!=null)im.style.objectPosition=(st.ox!=null?st.ox:50)+"% "+(st.oy!=null?st.oy:50)+"%";
    if(st.fx||st.fy)im.style.transform=`scale(${st.fx?-1:1},${st.fy?-1:1})`;
    {const fl=[];if(st.bri!=null)fl.push(`brightness(${st.bri}%)`);if(st.gs)fl.push(`grayscale(${st.gs}%)`);if(fl.length)im.style.filter=fl.join(" ")}
  }
  if(t&&(st.tl||st.tc))t.style.borderBottom=st.tl==="none"?"none":`1.5px ${st.tl||"dashed"} ${st.tc||"#1aa3d4"}`;
}
// v146: ترتیب اجزای داخل هر کادر پیش‌فرض (L.korder = {شناسهٔ کادر: [شناسهٔ اجزا]})
function lyKidOrder(doc,L){
  const boxes=[...doc.querySelectorAll(LY_BOX)].filter(b=>b.dataset.grp!=="1");
  Object.entries(L.korder||{}).forEach(([bid,ids])=>{
    const b=boxes.find(x=>x.dataset.lid===bid);if(!b||!Array.isArray(ids))return;
    const by={};[...b.children].forEach(c=>{by[c.dataset.lid]=c});
    const listed=ids.map(i=>by[i]).filter(Boolean),rest=[...b.children].filter(c=>!listed.includes(c));
    listed.concat(rest).forEach(c=>b.appendChild(c));
  });
}
function lyApply(doc,L,edit){
  lyExtract(doc,L);lyKidOrder(doc,L);
  (L.custom||[]).forEach(c=>{const e=document.createElement("div"),k=c.kind||"text";e.className=k==="line"?"d-cline":k==="space"?"d-cspace":k==="box"?"d-cbox":k==="img"?"d-cimg":k==="table"?"d-ctable":"d-ctext";e.dataset.lid=c.id;e.dataset.custom="1";e.dataset.kind=k;if(k==="table")lyTableSet(e,c.text||"",!edit);if(k==="text"){if(edit)e.textContent=c.text||"";else e.innerHTML=lyEvalHtml(c.text||"")}if(k==="img"&&c.src){const im=document.createElement("img");im.src=c.src;im.alt="";e.appendChild(im)}doc.appendChild(e)});
  // کادر دور چند بخش (گروه‌ها): هر گروه یک .d-card با عنوان اختیاری
  (L.groups||[]).forEach(g=>{
    const kids=[...doc.children],mem=(g.ids||[]).map(id=>kids.find(c=>c.dataset.lid===id)).filter(Boolean);
    if(!mem.length)return;
    const w=document.createElement("div");w.className="d-card";w.dataset.lid=g.id;w.dataset.grp="1";w.dataset.title=g.title||"";
    if(g.title)w.innerHTML=`<div class="d-card-t">${esc(g.title)}</div>`;
    doc.insertBefore(w,mem[0]);mem.forEach(m=>w.appendChild(m));
  });
  const fl={};doc.querySelectorAll(".d-fl,.d-sig[data-part],.d-sigimg[data-lid]").forEach(f=>{fl[f.dataset.lid]=f});
  doc.querySelectorAll(".d-fg,.d-sigs").forEach(g=>{const n=(L.cols||{})[g.dataset.gid];if(n){g.dataset.cols=n;g.style.gridTemplateColumns=`repeat(${n},1fr)`}});
  Object.entries(L.labels||{}).forEach(([id,t])=>{const f=fl[id];if(f){const sm=f.querySelector("small");if(sm)sm.textContent=t;f.dataset.label=t}});
  const claim={};Object.entries(L.grids||{}).forEach(([g,ids])=>ids.forEach(id=>{claim[id]=g}));
  doc.querySelectorAll(".d-fg,.d-sigs").forEach(g=>{
    const ids=(L.grids||{})[g.dataset.gid];if(!ids)return;
    const left=[...g.children].filter(el=>!ids.includes(el.dataset.lid)&&!claim[el.dataset.lid]);
    ids.forEach(id=>{if(fl[id])g.appendChild(fl[id])});left.forEach(el=>g.appendChild(el));
  });
  Object.entries(fl).forEach(([id,el])=>{
    const sp=(L.fspan||{})[id];if(sp){el.style.gridColumn="span "+sp;el.dataset.span=sp}
    if(el.classList.contains("d-fl")&&(L.fhide||[]).includes(id)){if(edit)el.classList.add("ly-off");else el.remove()}   // خانهٔ امضا با root.hide پنهان می‌شود
  });
  const r=L.root||{},ch=[...doc.children],by={};ch.forEach(c=>{by[c.dataset.lid]=c});
  const listed=(r.order||[]).map(id=>by[id]).filter(Boolean),rest=ch.filter(c=>!listed.includes(c));
  listed.concat(rest).forEach(c=>doc.appendChild(c));
  ch.concat([...doc.querySelectorAll(":scope>[data-grp]>[data-lid]")],[...doc.querySelectorAll("[data-part]")],[...doc.querySelectorAll(".d-sigimg[data-lid]")].filter(x=>x.parentElement!==doc)).forEach(c=>{
    const id=c.dataset.lid,z=(r.zoom||{})[id];if(z){c.style.zoom=z/100;c.dataset.zoom=z}
    if((r.hide||[]).includes(id)){
      if(edit)c.classList.add("ly-off");
      else if(c.parentElement&&c.parentElement.classList.contains("d-head"))c.style.visibility="hidden";   // v146: ستون‌های سربرگ (شبکه) با پنهان‌شدن یک جزء جابه‌جا نشوند
      else c.remove();
    }
  });
  doc.querySelectorAll("[data-lid]").forEach(el=>{const st=(L.style||{})[el.dataset.lid];if(st)lyStyle(el,st)});
  if(!edit)doc.querySelectorAll(".d-fg,.d-sigs").forEach(g=>{if(!g.children.length)g.remove()});   // شبکهٔ خالی (همهٔ فیلدهایش/خانه‌هایش جابه‌جا یا پنهان شده)
}
// html فرم ← html با چیدمان ذخیره‌شده (یا بدون تغییر اگر چیدمانی ذخیره نشده)
function layoutApply(F,html,edit){
  let L=(FS().formLayout||{})[F];
  // v156: چیدمان آمادهٔ مخصوص بانک (فقط نامهٔ تغییر امضاء در چاپ؛ docSigChange نام بانک را در app.docBank می‌گذارد)
  if(F==="sigchange"&&!edit&&app.docBank){const bp=(((FS().formLayoutPresets||{})[F])||[]).find(p=>p.bank&&p.bank===app.docBank);if(bp&&bp.layout)L=bp.layout}
  if(!L&&!edit)return html;
  const box=document.createElement("div");box.innerHTML=html;
  const doc=box.querySelector(".doc");if(!doc)return html;
  lyAssign(doc);if(L)lyApply(doc,L,edit);
  return box.innerHTML;
}
let ly={form:"",sel:null,drag:null};
const lyRoot=()=>$("#lyDoc .doc");
function lyOpen(form){
  const B=sampleBuilders()[form];if(!B)return;
  ly.form=form;ly.sel=null;ly.hist=[];ly.vers=null;ly.diff=null;if(ly.pv)ly.pv.loan=-1;ly.glinesForm=null;   // v158: خطوط راهنمای همان فرم خوانده شوند
  app.curForm=form;app.docData=null;let html;try{html=B()}finally{app.curForm=null}
  ly.data=Object.assign({},dataNow());
  $("#lyDoc").innerHTML=layoutApply(form,html,true);
  $("#lyDoc").style.width=(form==="deceased"||form==="insDeps"?277:/^life/.test(form)||form==="mehr"||form==="cheque"?182:134)+"mm";
  lyDragAll();
  lyFixDrag();ly.multi=[];lyRulers(ly.rulerOn);$("#lyTitle").textContent="چیدمان آزاد — "+FORM_LABELS[form];$("#lyDlg").hidden=false;lyTools();lyOverlay();
}
function lySelect(el,keep){
  if(!keep){(ly.multi||[]).forEach(m=>m.classList.remove("ly-sel2"));ly.multi=[]}
  if(ly.sel)ly.sel.classList.remove("ly-sel");ly.sel=el;if(el)el.classList.add("ly-sel");lyTools();lyOverlay();
}
// انتخاب چندتایی (Shift+کلیک روی المان‌های آزاد): تراز، توزیع یکنواخت، هم‌اندازه‌کردن، جابه‌جایی گروهی
function lyToggleMulti(el){
  ly.multi=ly.multi||[];const i=ly.multi.indexOf(el);
  if(i>=0){ly.multi.splice(i,1);el.classList.remove("ly-sel2")}else{ly.multi.push(el);el.classList.add("ly-sel2")}
  lyTools();
}
function lyMultiOp(op){
  const absAll=()=>[ly.sel,...(ly.multi||[])].filter(e=>e&&lyStOf(e).abs);
  if(op==="selabs"){const all=[...lyRoot().querySelectorAll("[data-st]")].filter(q=>lyStOf(q).abs);if(all.length<1)return;const f0=ly.sel&&all.includes(ly.sel)?ly.sel:all[0];lySelect(f0);all.filter(q=>q!==f0).forEach(q=>{ly.multi.push(q);q.classList.add("ly-sel2")});lyTools();return}
  if(op==="lockall"||op==="unlockall"){lyPush();absAll().forEach(e=>{const st=lyStOf(e);if(op==="lockall")st.lock=1;else delete st.lock;lyStyle(e,st)});lyTools();lyOverlay();return}
  if(op==="grp"){const a=absAll();if(a.length<2){showAlert("حداقل دو المان آزاد را (Shift+کلیک) انتخاب کنید.");return}lyPush();const id="a"+Math.random().toString(36).slice(2,7);a.forEach(e=>{const st=lyStOf(e);st.ag=id;lyStyle(e,st)});lyTools();return}
  if(op==="ungrp"){lyPush();absAll().forEach(e=>{const st=lyStOf(e);delete st.ag;lyStyle(e,st)});lyTools();return}
  const els=[ly.sel,...(ly.multi||[])].filter(e=>e&&lyStOf(e).abs&&!lyStOf(e).lock),k=lyZoom()*PX_MM;
  if(op==="clr"){(ly.multi||[]).forEach(m=>m.classList.remove("ly-sel2"));ly.multi=[];lyTools();return}
  if(els.length<2){showAlert("حداقل دو المان آزاد را (Shift+کلیک) انتخاب کنید.");return}
  lyPush();
  const G=els.map(e=>{const st=lyStOf(e),r=e.getBoundingClientRect();return{e,st,x:st.x||0,y:st.y||0,w:st.w||r.width/k,h:st.h||r.height/k}});
  const r2=v=>Math.round(v*2)/2,minX=Math.min(...G.map(g=>g.x)),maxX=Math.max(...G.map(g=>g.x+g.w)),minY=Math.min(...G.map(g=>g.y)),maxY=Math.max(...G.map(g=>g.y+g.h));
  if(op==="l")G.forEach(g=>g.st.x=r2(minX));
  else if(op==="r")G.forEach(g=>g.st.x=r2(maxX-g.w));
  else if(op==="c")G.forEach(g=>g.st.x=r2((minX+maxX)/2-g.w/2));
  else if(op==="t")G.forEach(g=>g.st.y=r2(minY));
  else if(op==="b")G.forEach(g=>g.st.y=r2(maxY-g.h));
  else if(op==="m")G.forEach(g=>g.st.y=r2((minY+maxY)/2-g.h/2));
  else if(op==="dh"||op==="dv"){
    const hz=op==="dh",sorted=G.slice().sort((a,b)=>hz?a.x-b.x:a.y-b.y),tot=sorted.reduce((t,g)=>t+(hz?g.w:g.h),0),span=hz?maxX-minX:maxY-minY,gap=(span-tot)/Math.max(1,sorted.length-1);
    let pos=hz?minX:minY;sorted.forEach(g=>{if(hz)g.st.x=r2(pos);else g.st.y=r2(pos);pos+=(hz?g.w:g.h)+gap});
  }
  else if(op==="sw"){const w0=G[0].w;G.forEach(g=>g.st.w=r2(w0))}
  else if(op==="sh"){const h0=G[0].h;G.forEach(g=>g.st.h=r2(h0))}
  G.forEach(g=>{g.st.w=g.st.w||r2(g.w);g.st.h=g.st.h||r2(g.h);lyStyle(g.e,g.st)});
  lyTools();lyOverlay();
}
const lyMultiHTML=()=>`<div class="lyh">چند المان انتخاب شده (${faId((ly.multi||[]).length+1)})</div>
  <div class="lyr"><button class="btn" data-ly="m-l" title="هم‌تراز از چپ" aria-label="هم‌تراز از چپ">${ico("al-l")}</button><button class="btn" data-ly="m-c" title="وسط افقی" aria-label="وسط افقی">${ico("arrows-h")}</button><button class="btn" data-ly="m-r" title="هم‌تراز از راست" aria-label="هم‌تراز از راست">${ico("al-r")}</button><button class="btn" data-ly="m-t" title="هم‌تراز از بالا" aria-label="هم‌تراز از بالا">${ico("al-t")}</button><button class="btn" data-ly="m-m" title="وسط عمودی" aria-label="وسط عمودی">${ico("arrows-v")}</button><button class="btn" data-ly="m-b" title="هم‌تراز از پایین" aria-label="هم‌تراز از پایین">${ico("al-b")}</button></div>
  <div class="lyr"><button class="btn" data-ly="m-dh">توزیع افقی یکنواخت</button><button class="btn" data-ly="m-dv">توزیع عمودی یکنواخت</button></div>
  <div class="lyr"><button class="btn" data-ly="m-sw">هم‌عرض (با اولی)</button><button class="btn" data-ly="m-sh">هم‌ارتفاع (با اولی)</button></div>
  <div class="lyr"><button class="btn" data-ly="m-grp" title="با کشیدن یکی، همه با هم جابه‌جا می‌شوند (ذخیره می‌شود)">گروه کردن</button><button class="btn" data-ly="m-ungrp">باز کردن گروه</button><button class="btn" data-ly="m-lockall">قفل همه</button><button class="btn" data-ly="m-unlockall">باز کردن قفل همه</button></div>
  <div class="lyr"><button class="btn" data-ly="m-clr">لغو انتخاب چندتایی</button></div>
  <div class="hint">کشیدن یکی از المان‌های انتخاب‌شده، همه را با هم جابه‌جا می‌کند؛ کلیدهای جهت‌دار هم گروهی است.</div>`;
function lyRulers(on){
  const d=$("#lyDoc");if(!d)return;d.querySelectorAll(".ly-ruler").forEach(x=>x.remove());ly.rulerOn=!!on;if(!on)return;
  d.style.position="relative";
  const W=parseFloat(d.style.width)||182,H=Math.max(40,Math.round(d.offsetHeight/PX_MM));
  const rx=document.createElement("div"),ry=document.createElement("div");rx.className="ly-ruler x";ry.className="ly-ruler y";
  rx.style.width=(W-12)+"mm";ry.style.height=(H-12)+"mm";
  for(let i=0;i*10<=W-12;i++)rx.insertAdjacentHTML("beforeend",`<span style="left:${i*10}mm">${i}</span>`);
  for(let i=0;i*10<=H-12;i++)ry.insertAdjacentHTML("beforeend",`<span style="top:${i*10}mm">${i}</span>`);
  d.appendChild(rx);d.appendChild(ry);
}
function lyStyleUI(el){
  let st={};try{st=JSON.parse(el.dataset.st||"{}")}catch(_){}
  const v=k=>st[k]!=null?st[k]:"",isCard=el.classList.contains("d-card"),isImg=el.classList.contains("d-sigimg")||el.classList.contains("d-cimg"),ab=!!st.abs;
  const inHead=!!(el.dataset.part&&!el.classList.contains("d-head")&&el.closest(".d-head"));   // اجزای سربرگ داخل شبکهٔ سربرگ‌اند؛ موقعیت آزاد برایشان معنی ندارد
  const num=(k,l,mn,mx,w,step)=>`<label>${l} <input type="number" data-lst="${k}" min="${mn}" max="${mx}"${step?` step="${step}"`:""} value="${v(k)}"${w?` style="width:${w}px"`:""}></label>`;
  const sel=(k,l,o)=>`<label>${l} <select data-lst="${k}">${o.map(([a,b])=>`<option value="${a}"${String(v(k))===a?" selected":""}>${b}</option>`).join("")}</select></label>`;
  const col=(k,l,d)=>`<label>${l} <input type="color" data-lst="${k}" value="${v(k)||d}"></label>`;
  const line=[["","پیش‌فرض"],["none","بدون خط"],["solid","ساده"],["dashed","خط‌چین"],["dotted","نقطه‌چین"]];
  return `<div class="lyh">جایگذاری (مثل گزارش‌ساز)</div>
    <div class="lyr">${ab?`<button class="btn" data-ly="toflow">بازگشت به جریان صفحه</button><button class="btn" data-ly="m-selabs">انتخاب همهٔ المان‌های آزاد</button>${st.ag?`<span class="hint">عضو یک گروه است؛ کشیدن یکی همه را جابه‌جا می‌کند.</span>`:""}`:inHead?`<span class="hint">اجزای سربرگ: پنهان/نمایش، ترتیب (بالاتر/پایین‌تر)، اندازه و رنگ قلم و تراز قابل‌تنظیم است؛ برای جابه‌جایی آزاد، کل «سربرگ» را انتخاب کنید.</span>`:`<button class="btn btn-main" data-ly="toabs">آزاد کردن موقعیت (کشیدن و تغییر اندازه)</button>`}</div>
    ${ab?`<div class="lyr">${num("x","X",-100,500,64,0.5)}${num("y","Y",-100,700,64,0.5)}<span class="hint">میلی‌متر</span></div>
    <div class="lyr">${num("w","عرض",1,500,64,0.5)}${num("h","ارتفاع",1,700,64,0.5)}</div>
    <div class="lyr"><button class="btn" data-ly="al-l" title="چپ صفحه" aria-label="چپ صفحه">${ico("al-l")}</button><button class="btn" data-ly="al-c" title="وسط افقی" aria-label="وسط افقی">${ico("arrows-h")}</button><button class="btn" data-ly="al-r" title="راست صفحه" aria-label="راست صفحه">${ico("al-r")}</button><button class="btn" data-ly="al-t" title="بالای صفحه" aria-label="بالای صفحه">${ico("al-t")}</button><button class="btn" data-ly="al-m" title="وسط عمودی" aria-label="وسط عمودی">${ico("arrows-v")}</button><button class="btn" data-ly="al-b" title="پایین صفحه" aria-label="پایین صفحه">${ico("al-b")}</button></div>
    <div class="hint">کشیدن با ماوس، دستگیره‌ها برای تغییر اندازه، کلیدهای جهت‌دار برای جابه‌جایی دقیق (Shift = ۵ میلی‌متر).</div>`:""}
    <div class="lyr">${num("z","لایه (جلوتر ←)",0,99,56)}${num("rot","چرخش (درجه)",-180,180,56)}${num("op","شفافیت ٪",5,100,56)}</div>
    <div class="lyr"><button class="btn" data-ly="zfront">آوردن به جلو</button><button class="btn" data-ly="zback">بردن به عقب</button><label><input type="checkbox" data-lst="lock"${st.lock?" checked":""}> قفل</label></div>
    ${isImg?`<div class="lyh">تصویر</div><div class="lyr">${num("iw","عرض (mm)",5,300,60,0.5)}${num("ih","ارتفاع (mm)",5,300,60,0.5)}</div><div class="lyr">${sel("ar","نسبت",[["","حفظ نسبت (پیش‌فرض)"],["f","کشیده‌شدن آزاد"]])}</div><div class="lyr">${sel("of","جاشدن در کادر",[["","پیش‌فرض"],["contain","کامل (contain)"],["cover","پر کردن و برش (cover)"],["fill","کشیده"]])}</div>
    <div class="lyr">${num("ox","برش افقی ٪",0,100,56)}${num("oy","برش عمودی ٪",0,100,56)}</div>
    <div class="lyr"><label><input type="checkbox" data-lst="fx"${st.fx?" checked":""}> وارونه افقی</label><label><input type="checkbox" data-lst="fy"${st.fy?" checked":""}> وارونه عمودی</label></div>
    <div class="lyr">${num("bri","روشنایی ٪",20,200,56)}${num("gs","خاکستری ٪",0,100,56)}</div>
    ${el.classList.contains("d-cimg")?`<div class="lyr"><button class="btn" data-ly="repimg">تعویض تصویر</button></div>`:""}
    <div class="hint">اگر فقط عرض را بدهید ارتفاع خودکار است؛ برای کادر ثابت، موقعیت را «آزاد» کنید و «جاشدن در کادر» را بر «پر کردن و برش» بگذارید.</div>`:""}
    <div class="lyh">ظاهر (کادر و فاصله‌ها)</div>
    <div class="lyr">${sel("bs","کادر",[["","پیش‌فرض"],["none","بدون کادر"],["solid","خط ساده"],["dashed","خط‌چین"],["dotted","نقطه‌چین"]])}</div>
    <div class="lyr">${num("bw","ضخامت",0,8)}${col("bc","رنگ","#1e5a7a")}${num("br","گردی",0,40)}</div>
    <div class="lyr">${col("bg","پس‌زمینه","#ffffff")}<button class="btn" data-ly="bgclear">بی‌رنگ</button></div>
    <div class="lyr">${num("pad","فاصلهٔ داخل",0,40)}${num("minh","حداقل ارتفاع",0,400,64)}</div>
    <div class="lyr">${num("mt","فاصلهٔ بالا",0,80)}${num("mb","فاصلهٔ پایین",0,80)}</div>
    <div class="lyh">متن</div>
    <div class="lyr">${num("fs","اندازهٔ قلم",5,40)}${ab?`<label class="u-fs12" title="اگر متن از ارتفاع ثابت کادر بیشتر شد، هنگام چاپ قلم خودکار کوچک می‌شود"><input type="checkbox" data-lst="af"${st.af?" checked":""}> کوچک‌شدن خودکار قلم (با ارتفاع ثابت)</label>`:""}${sel("fw","وزن",[["","پیش‌فرض"],["b","ضخیم"],["n","معمولی"]])}</div>
    <div class="lyr">${sel("ff","فونت",[["","پیش‌فرض"],["vazir","وزیرمتن"],["tahoma","تاهوما"],["arial","آریال"],["times","تایمز"],["mono","تک‌فاصله"]])}${num("ls","فاصلهٔ حروف",-2,20,56,0.5)}</div>
    <div class="lyr"><label><input type="checkbox" data-lst="fi"${st.fi?" checked":""}> کج (ایتالیک)</label><label><input type="checkbox" data-lst="fu"${st.fu?" checked":""}> زیرخط‌دار</label></div>
    <div class="lyr">${col("fc","رنگ متن","#000000")}${num("lh","ارتفاع خط",0.8,4,56,0.1)}</div>
    <div class="lyr">${sel("ta","تراز",[["","پیش‌فرض"],["right","راست"],["center","وسط"],["left","چپ"]])}</div>
    ${isCard?`<div class="lyh">خط زیر عنوان</div><div class="lyr">${sel("tl","نوع",line)}${col("tc","رنگ","#1aa3d4")}</div>`:""}
    <div class="lyr"><label><input type="checkbox" data-lst="pb"${st.pb?" checked":""}> شروع از صفحهٔ جدید</label></div>
    <div class="lyr"><button class="btn" data-ly="stclear">حذف همهٔ تنظیمات ظاهر</button></div>`;
}
const lyCurSpan=el=>(+el.dataset.span)||(+((/\bw(\d)\b/.exec(el.className)||[])[1]))||1;
const lyCurCols=g=>(+g.dataset.cols)||(+((/\bc(\d)\b/.exec(g.className)||[])[1]))||(g.classList.contains("d-sigs")?3:2);
function lyDataUI(el){
  const D=ly.data||{},keys=Object.keys(D);
  const isTxt=el&&el.dataset.custom==="1"&&(el.dataset.kind||"text")==="text";
  const prev=isTxt?`<div class="hint u-mt4">پیش‌نمایش: <b>${lyEvalHtml(el.textContent,D)||"—"}</b></div>`:"";
  return `<div class="lyh">اتصال به داده و فرمول</div>
    <div class="lyr"><select id="lyDataSel" class="u-maxw210">${keys.map(k=>`<option value="${k}">${esc(DATA_LBL[k]||k)} — ${k} (${esc(String(D[k]).slice(0,18))})</option>`).join("")}</select><button class="btn" data-ly="insfield">درج فیلد</button></div>
    <div class="lyr"><input id="lyFormula" class="ltr u-f1 u-minw150" placeholder="مثلاً pct(loanAmount,feePercent)"><button class="btn" data-ly="insformula">درج فرمول</button></div>
    <div class="hint" id="lyFormPrev">نتیجهٔ فرمول اینجا نمایش داده می‌شود.</div>
    <div class="hint u-lh1-8">درج: در حین ویرایش متن (دوبار کلیک) در محل مکان‌نما، وگرنه در متن آزاد انتخاب‌شده. توابع: round(x,n) floor ceil abs min max sum if(شرط,الف,ب) pct(الف,ب). قالب خروجی: <code>{=عبارت|words}</code> به حروف، <code>|raw</code> بدون جداکننده.</div>${prev}`;
}
function lyInsertToken(tok){
  const le=ly.lastEdit;let target=null;
  const ed=document.querySelector("#lyDoc .ly-editing");
  if(ed)target=ed;else if(le&&le.el.isConnected&&Date.now()-le.t<90000)target=le.el;
  if(target){
    lyPush();
    const prevCE=target.contentEditable;target.contentEditable="true";target.focus();
    if(le&&le.el===target&&le.range&&!ed){const sel=getSelection();sel.removeAllRanges();sel.addRange(le.range)}
    document.execCommand("insertText",false,tok);
    target.contentEditable=prevCE==="true"?"true":"false";
    ly.lastEdit={el:target,range:null,t:Date.now()};
    return;
  }
  let el=ly.sel;
  if(el&&el.dataset.custom==="1"&&(el.dataset.kind||"text")==="text"){lyPush();el.textContent=(el.textContent+" "+tok).trim();lySelect(el)}
  else{if(!lyAddCustom("text"))return;el=ly.sel;el.textContent=tok;lySelect(el)}
}
const LY_PN={"h:r":"سربرگ: نام سازمان و صندوق","h:c":"سربرگ: لوگو و عبارت بالا","h:l":"سربرگ: شماره و تاریخ","h:org":"سربرگ: نام سازمان","h:fund":"سربرگ: نام صندوق","h:logo":"سربرگ: لوگو","h:bsm":"سربرگ: عبارت بالای صفحه","h:num":"سربرگ: شماره","h:date":"سربرگ: تاریخ","h:line":"سربرگ: خط ضخیم زیر سربرگ","h:line2":"سربرگ: خط نازک زیر سربرگ"};
const lyTxt=(el,n)=>(el.textContent||"").replace(/[\u200b\u200c]/g,"").replace(/\s+/g," ").trim().slice(0,n||22);
function lyName(el){
  const id=el.dataset.lid||"",cl=c=>el.classList.contains(c);
  if(LY_PN[id])return LY_PN[id];
  if(cl("d-head"))return "سربرگ (همهٔ اجزا)";
  if(cl("d-fl"))return "فیلد: "+(el.dataset.label||id.slice(2)).replace(/[\u200b\u200c]/g,"");
  if(el.dataset.grp==="1")return "کادر گروهی"+(el.dataset.title?": "+el.dataset.title:"");
  if(el.dataset.custom==="1")return {text:"متن آزاد",line:"خط جداکننده",space:"فاصلهٔ خالی",box:"کادر آزاد",img:"تصویر",table:"جدول"}[el.dataset.kind||"text"];
  if(cl("d-sig"))return "امضا: "+lyTxt(el);
  if(cl("d-sigs"))return "ردیف امضاها";
  if(cl("d-sigimg"))return "تصویر امضا";
  if(cl("d-title"))return "عنوان فرم";
  if(cl("d-card-t"))return "عنوان کادر: "+lyTxt(el);
  if(cl("d-card")||cl("d-sec")||cl("d-box")){const t=el.querySelector(":scope>.d-card-t,:scope>h3");return "کادر"+(t?": "+lyTxt(t):"")}
  if(cl("d-fg"))return "ردیف فیلدها";
  if(cl("d-tbl"))return "جدول";
  if(el.tagName==="H3")return "عنوان بخش: "+lyTxt(el);
  if(cl("d-note"))return "توضیح/یادداشت: "+lyTxt(el,16);
  if(cl("d-p")||el.tagName==="P")return "پاراگراف: "+lyTxt(el,16);
  if(cl("d-foot"))return "پاورقی (کاربر و تاریخ چاپ)";
  if(cl("d-stamp"))return "محل مهر";
  return "بخش: "+(lyTxt(el,18)||id.replace(/^[sc]:/,""));
}
// ساختار فرم: فهرست درختی همهٔ بخش‌ها و اجزا برای انتخاب سریع و پنهان/نمایش (برای اجزای ریز که با کلیک سخت انتخاب می‌شوند)
function lyOutline(){
  const rows=[],walk=(node,dep)=>[...node.children].forEach(c=>{
    if(c.dataset&&(c.dataset.lid||c.classList.contains("d-fg"))){rows.push({el:c,dep});walk(c,dep+1)}else walk(c,dep);
  });
  const d=lyRoot();if(!d)return"";walk(d,0);ly.ol=rows.map(r=>r.el);
  return `<details class="u-mt8" data-lyol${ly.olOpen?" open":""}><summary class="lyh">ساختار فرم (انتخاب و پنهان‌کردن سریع)</summary><input class="inp" type="search" data-olq placeholder="جستجو در اجزا…" value="${esc(ly.olQ||"")}" style="width:100%;margin-top:4px"><div class="ly-ol">${rows.map((r,i)=>{const e=r.el,off=e.classList.contains("ly-off"),nm=lyName(e);
    return `<div${ly.olQ&&!nm.includes(ly.olQ)?" hidden":""} class="${e===ly.sel?"on":""}" style="padding-inline-start:${Math.min(r.dep,4)*12}px"><button class="btn u-f1" data-ly="olsel" data-oi="${i}" style="text-align:start">${esc(nm)}</button><button class="btn" data-ly="oltog" data-oi="${i}" title="${off?"نمایش":"پنهان کردن"}">${off?"نمایش":"پنهان"}</button></div>`}).join("")}</div></details>`;
}
function lyTools(){
  const el=ly.sel,box=$("#lyTools");
  if(!el){box.innerHTML=lyOutline()+lyPresetsUI()+`<div class="lyh">راهنما</div><div class="hint u-lh1-9">• روی یک <b>بخش</b> یا <b>فیلد</b> کلیک کنید تا تنظیماتش اینجا بیاید.<br>• <b>ویرایش متن</b>: دوبار کلیک روی متن؛ <b>تغییر نام فیلد</b>: دوبار کلیک روی برچسب آن.<br>• با <b>کشیدن</b> بخش‌ها و فیلدها را جابه‌جا کنید.<br>• «${ico("plus")} متن»، «${ico("minus")} خط» و «${ico("spacing")} فاصله» بلوک آزاد اضافه می‌کنند.<br>• برای کادر دور چند بخش: بخش را انتخاب و «ادغام با بخش بعدی» را بزنید.<br>• سربرگ، امضاها و اجزای داخل کادرها <b>تک‌تک</b> قابل انتخاب‌اند (مثلاً فقط لوگو یا فقط نام صندوق را پنهان کنید و شماره و تاریخ بماند). با «انتخاب بخش والد» به کادر یا ردیف بالاتر برگردید.<br>• کادرهای پیش‌فرض: «باز کردن کادر» همهٔ اجزایش را مستقل می‌کند؛ «خروج از کادر» فقط یکی را؛ کشیدن یک جزء به بیرون کادر هم همین کار را می‌کند.<br>• میان‌برها: Ctrl+Z بازگشت، Esc لغو انتخاب، Alt+فلش جابه‌جایی، Delete حذف بلوک آزاد یا پنهان‌کردن بخش پیش‌فرض، Tab/Shift+Tab جزء بعدی/قبلی، Ctrl+S ذخیره، Ctrl+Shift+C / V کپی و چسباندن ظاهر.<br>• با رفتن موس روی هر جزء، نام آن نشان داده می‌شود؛ «بازنشانی این بخش» فقط همان جزء را به پیش‌فرض برمی‌گرداند؛ «اعمال سربرگ روی همهٔ فرم‌ها» تنظیم سربرگ را به همهٔ فرم‌ها می‌دهد.<br>• «ذخیرهٔ چیدمان و متن‌ها» هم متن‌ها (قالب همهٔ فرم‌های این نوع) و هم چیدمان را ذخیره می‌کند.</div>`+lyStylesUI()+lyGroupLockUI()+lyFindUI()+lyGuidesUI()+lyDataUI(null);lyGuidesDrawUser();return}
  const off=el.classList.contains("ly-off"),isF=el.classList.contains("d-fl"),isG=el.dataset.grp==="1",isC=el.dataset.custom==="1",inG=!!(el.parentElement&&el.parentElement.dataset.grp==="1"),isCard=el.classList.contains("d-card");
  const isP=el.dataset.part==="1",isBox=el.matches(LY_BOX)&&!isG,inBox=lyInBox(el),name=lyName(el);
  let h=((ly.multi||[]).length?lyMultiHTML():"")+`<div class="lyh">${esc(name)}</div><div class="lyr"><button class="btn" data-ly="toggle">${off?"نمایش":"پنهان کردن"}</button>${isC?`<button class="btn btn-del" data-ly="deltext">حذف</button><button class="btn" data-ly="duptext">تکثیر</button>`:""}${el.parentElement&&el.parentElement.closest("[data-lid]")&&lyRoot().contains(el.parentElement.closest("[data-lid]"))?`<button class="btn" data-ly="selparent">انتخاب بخش والد</button>`:""}<button class="btn" data-ly="reset1" title="ظاهر، اندازه، موقعیت و پنهان‌بودن همین بخش به حالت پیش‌فرض برمی‌گردد">بازنشانی این بخش</button>${/^h:/.test(el.dataset.lid||"")||el.classList.contains("d-head")?`<button class="btn" data-ly="hdrall" title="پنهان/نمایش اجزا، خط‌ها، اندازه و رنگ سربرگ این فرم روی همهٔ فرم‌ها اعمال شود">اعمال سربرگ روی همهٔ فرم‌ها</button>`:""}</div>`;
  h+=`<div class="lyh">جابه‌جایی و اندازه</div><div class="lyr">`;
  const isSI=el.classList.contains("d-sigimg"),inGrid=!!(el.parentElement&&el.parentElement.matches(".d-fg,.d-sigs"));
  if(isF||(isP&&el.classList.contains("d-sig"))||(isSI&&inGrid)){
    const g=el.parentElement,cols=lyCurCols(g),sp=lyCurSpan(el);
    h+=`<button class="btn" data-ly="prev">${ico("chev-r","fwd")} جلوتر</button><button class="btn" data-ly="next">${ico("chev-r","back")} عقب‌تر</button></div>
      ${isSI?`<div class="lyr"><button class="btn" data-ly="fromgrid">خروج از ردیف (بلوک تمام‌عرض)</button></div>`:""}<div class="lyr"><label>عرض این فیلد <select data-lspan>${[1,2,3,4,5,6].map(n=>`<option value="${n}"${sp===n?" selected":""}>${faId(n)} ستون</option>`).join("")}</select></label></div>
      <div class="lyr"><label>تعداد ستون‌های این ردیف <select data-lcols>${[1,2,3,4,5,6].map(n=>`<option value="${n}"${cols===n?" selected":""}>${faId(n)}</option>`).join("")}</select></label></div>
      <div class="hint">عرض هر فیلد/امضا از تعداد ستون‌های ردیف است؛ مثلاً ردیف ۴ستونه و خانهٔ ۱ستونه = یک‌چهارم عرض. برای امضای تکی که کل خط را می‌گیرد، «تعداد ستون‌های این ردیف» را بیشتر کنید. با کشیدن، خانه را به ردیف دیگری (امضا یا فیلد) ببرید.</div><div class="lyr">`;
  }else if(isSI&&!inGrid&&lyRoot().querySelector(".d-sigs")){
    h+=`<button class="btn btn-main" data-ly="tosigs">قرار دادن در ردیف امضاها (چندستونه)</button></div><div class="lyr"><button class="btn" data-ly="up">${ico("up")} بالاتر</button><button class="btn" data-ly="dn">${ico("chev-d")} پایین‌تر</button><button class="btn" data-ly="zm">− کوچک‌تر</button><span>${faId(+el.dataset.zoom||100)}٪</span><button class="btn" data-ly="zp">+ بزرگ‌تر</button>`;
  }else h+=`<button class="btn" data-ly="up">${ico("up")} بالاتر</button><button class="btn" data-ly="dn">${ico("chev-d")} پایین‌تر</button><button class="btn" data-ly="zm">− کوچک‌تر</button><span>${faId(+el.dataset.zoom||100)}٪</span><button class="btn" data-ly="zp">+ بزرگ‌تر</button>`;
  h+=`</div>`;
  if(el.dataset.kind==="table"){h+=`<div class="lyh">محتوای جدول</div><textarea class="inp" data-tbltext rows="6" style="width:100%;direction:rtl;font-family:monospace">${esc(el.dataset.tbl||"")}</textarea><div class="hint">هر خط یک ردیف؛ ستون‌ها با «|» جدا می‌شوند؛ ردیف اول سرستون است. در چاپ می‌توانید از {…} برای داده‌ها استفاده کنید. «{#}» = شمارهٔ خودکار ردیف؛ «{sum}» = جمع عددهای همان ستون در ردیف‌های بالاتر.</div><div class="lyr"><button class="btn btn-main" data-ly="tbl-apply">اعمال</button><button class="btn" data-ly="tbl-row">+ ردیف</button><button class="btn" data-ly="tbl-col">+ ستون</button></div>`}
  if(!isF&&!(isP&&!isBox)){
    h+=`<div class="lyh">کادر و گروه</div><div class="lyr">`;
    if(isG)h+=`<label>عنوان <input data-lgt value="${esc(el.dataset.title||"")}" class="u-w150"></label></div><div class="lyr"><button class="btn" data-ly="merge">افزودن بخش بعدی به کادر</button><button class="btn" data-ly="ungroup">باز کردن کادر</button>`;
    else if(inG||inBox)h+=`<button class="btn" data-ly="out">خروج از کادر</button>`;
    else if(isBox)h+=`<button class="btn btn-main" data-ly="unbox">باز کردن کادر (همهٔ اجزا مستقل شوند)</button><button class="btn" data-ly="wrap">کادر دور این بخش</button><button class="btn" data-ly="merge">ادغام با بخش بعدی در یک کادر</button>`;
    else if(!isC)h+=`<button class="btn" data-ly="wrap">کادر دور این بخش</button><button class="btn" data-ly="merge">ادغام با بخش بعدی در یک کادر</button>`;
    h+=`</div>`;
  }
  h+=`<div class="lyh">کپی ظاهر</div><div class="lyr"><button class="btn" data-ly="copystyle">کپی ظاهر</button><button class="btn" data-ly="pastestyle"${ly.clip?"":" disabled"}>چسباندن ظاهر</button>${isF?`<button class="btn" data-ly="applyrow">اعمال روی همهٔ فیلدهای این ردیف</button><button class="btn" data-ly="looktoall" data-k="field" title="ظاهر این فیلد روی فیلدهای همهٔ فرم‌ها">اعمال ظاهر روی فیلدهای همهٔ فرم‌ها</button>`:""}${el.classList.contains("d-sig")?`<button class="btn" data-ly="applyrow">اعمال روی همهٔ امضاهای این ردیف</button>`:""}${isCard?`<button class="btn" data-ly="applycards">اعمال روی همهٔ کادرها</button>`:""}${isCard&&!isG?`<button class="btn" data-ly="looktoall" data-k="card" title="ظاهر این کادر روی کادرهای همهٔ فرم‌ها">اعمال ظاهر روی کادرهای همهٔ فرم‌ها</button>`:""}</div>`;
  box.innerHTML=lyOutline()+lyPresetsUI()+h+lyStylesUI()+lyGroupLockUI()+lyFindUI()+lyGuidesUI()+lyDataUI(el)+lyStyleUI(el);
  lyGuidesDrawUser();
}
const lySnap=()=>{const d=$("#lyDoc");if(!d)return"";const c=d.cloneNode(true);c.querySelectorAll(".ly-ruler").forEach(x=>x.remove());return c.innerHTML};
function lyPush(){const d=$("#lyDoc");if(!d)return;ly.hist=ly.hist||[];ly.hist.push(lySnap());ly.redo=[];if(ly.hist.length>60)ly.hist.shift()}
function lyPushBurst(){const t=Date.now();if(!ly.lastBurst||t-ly.lastBurst>900)lyPush();ly.lastBurst=t}
function lyRestore(html){
  $("#lyDoc").innerHTML=html;ly.sel=null;ly.multi=[];
  lyDragAll();
  lyFixDrag();lyRoot().querySelectorAll(".ly-sel,.ly-sel2,.ly-hov").forEach(e=>e.classList.remove("ly-sel","ly-sel2","ly-hov"));ly.hov=null;lyRulers(ly.rulerOn);lyTools();lyOverlay();lyGuidesDrawUser();   // v158: خطوط راهنما هم پس از بازگشت کشیده شوند
}
function lyUndo(){
  const h=ly.hist||[];if(!h.length){showAlert("چیزی برای بازگشت نیست.");return}
  (ly.redo=ly.redo||[]).push(lySnap());lyRestore(h.pop());
}
function lyRedo(){
  const r=ly.redo||[];if(!r.length){showAlert("چیزی برای تکرار نیست.");return}
  (ly.hist=ly.hist||[]).push(lySnap());lyRestore(r.pop());
}
function lySetStyle(k,v){
  const el=ly.sel;if(!el)return;let st={};try{st=JSON.parse(el.dataset.st||"{}")}catch(_){}
  if(v===""||v==null||v===false)delete st[k];else st[k]=["bw","br","pad","mt","mb","minh","fs","iw","ih","x","y","w","h","z","op","rot","lh","ls","bri","gs","ox","oy"].includes(k)?Number(v):(["pb","fi","fu","fx","fy","lock"].includes(k)?1:v);
  lyStyle(el,Object.keys(st).length?st:null);
}
function lyMkGroup(items){
  const d=lyRoot(),used=new Set([...d.querySelectorAll("[data-grp]")].map(x=>x.dataset.lid));let n=1;while(used.has("grp"+n))n++;
  const w=document.createElement("div");w.className="d-card";w.dataset.lid="grp"+n;w.dataset.grp="1";w.dataset.title="";w.draggable=true;
  d.insertBefore(w,items[0]);items.forEach(i=>w.appendChild(i));return w;
}
// متن یک خانهٔ قابل‌ویرایش (با جای‌نگهدارهای {name} ...) به‌صورت متن ساده
function lySerText(el){
  const c=el.cloneNode(true);c.querySelectorAll("[data-ph]").forEach(e=>e.replaceWith(document.createTextNode("{"+e.getAttribute("data-ph")+"}")));
  const h=c.innerHTML.replace(/<br\s*\/?>/gi,"\n").replace(/<\/(div|p|li)>/gi,"\n").replace(/<[^>]+>/g,"");
  const ta=document.createElement("textarea");ta.innerHTML=h;return ta.value.replace(/\u00a0/g," ").replace(/^\n+|\n+$/g,"");
}
function lyEditText(sl){
  lyPush();
  const undrag=[];let a=sl;while(a&&a.id!=="lyDoc"){if(a.draggable){undrag.push(a);a.draggable=false}a=a.parentElement}
  sl.contentEditable="true";sl.querySelectorAll("[data-ph]").forEach(x=>{x.contentEditable="false"});sl.classList.add("ly-editing");sl.focus();
  const done=()=>{const sel=getSelection();ly.lastEdit={el:sl,range:sel&&sel.rangeCount&&sl.contains(sel.anchorNode)?sel.getRangeAt(0).cloneRange():null,t:Date.now()};sl.contentEditable="false";sl.classList.remove("ly-editing");undrag.forEach(x=>{x.draggable=true});sl.removeEventListener("blur",done)};
  sl.addEventListener("blur",done);
}
const PX_MM=96/25.4;
const lyZoom=()=>parseFloat($("#lyDoc").style.zoom)||1;
const lyStOf=el=>{try{return JSON.parse(el.dataset.st||"{}")}catch(_){return{}}};
const lySnapV=v=>{const g=ly.snap||0;return g>0?Math.round(v/g)*g:Math.round(v*2)/2};
// عنصری که کلیک روی t انتخاب می‌کند (برای کلیک و نمایش نام هنگام حرکت موس)
function lyPick(t){
  const d=lyRoot();if(!d||!t||!t.closest||!d.contains(t))return null;
  let el=t.closest(".d-fl")||t.closest(".d-sigimg[data-lid]");
  if(!el){
    const pt=t.closest("[data-part]");
    if(pt&&d.contains(pt))el=pt;                                                         // v146: جزء سربرگ یا خانهٔ امضا
    else if(t.classList.contains("d-card-t")&&t.parentElement.dataset.grp==="1")el=t.parentElement;
    else{el=t;while(el&&el.parentElement!==d&&!(el.parentElement&&el.parentElement.dataset&&(el.parentElement.dataset.grp==="1"||(el.dataset.kid==="1"&&el.parentElement.matches(LY_BOX)))))el=el.parentElement}   // v146: داخل کادر پیش‌فرض، همان جزء انتخاب می‌شود
  }
  return el&&el!==d?el:null;
}
// v150: با رفتن موس روی هر جزء، کادر چین‌آبی و نام آن نشان داده می‌شود (برای اجزای ریز مثل خط سربرگ، لوگو، امضا)
function lyHoverOff(){const t=$("#lyTip");if(t)t.hidden=true;lyRoot()&&lyRoot().querySelectorAll(".ly-hov").forEach(e=>e.classList.remove("ly-hov"))}
function lyHover(e){
  if(ly.mv||ly.rs||e.buttons){lyHoverOff();return}
  const t=e.target,ok=t&&t.closest&&!t.closest("[data-ly],.ly-editing,#lyTools");
  const el=ok?lyPick(t):null;
  let tip=$("#lyTip");if(!tip){tip=document.createElement("div");tip.id="lyTip";tip.hidden=true;document.body.appendChild(tip)}
  if(ly.hov!==el){lyRoot()&&lyRoot().querySelectorAll(".ly-hov").forEach(x=>x.classList.remove("ly-hov"));ly.hov=el;if(el)el.classList.add("ly-hov")}
  if(!el){tip.hidden=true;return}
  tip.textContent=lyName(el);tip.hidden=false;tip.style.left=Math.min(innerWidth-tip.offsetWidth-8,e.clientX+12)+"px";tip.style.top=(e.clientY+16)+"px";
}
// v150: تنظیمات سربرگ (اجزای h:*) این فرم را روی همهٔ فرم‌های دیگر هم اعمال می‌کند؛ بقیهٔ چیدمان آن فرم‌ها دست‌نخورده می‌ماند
function lyHdrAll(){
  const cur=lySerialize(),isH=k=>/^h:/.test(k),ent=(o,f)=>Object.fromEntries(Object.entries(o||{}).filter(([k])=>f(k)));
  const forms=Object.keys(sampleBuilders()).filter(f=>f!==ly.form);
  showConfirm(`تنظیمات سربرگ این فرم (پنهان/نمایش اجزا و خط‌ها، اندازه، رنگ) روی ${forms.length} فرم دیگر هم اعمال شود؟ چیدمان فعلی همین فرم هم ذخیره می‌شود؛ متن‌های قالب ذخیره نمی‌شود (برای آن «ذخیره» را بزنید).`,async()=>{
    const lay=JSON.parse(JSON.stringify(FS().formLayout||{}));lay[ly.form]=cur;
    forms.forEach(f=>{
      const L=lay[f]||(lay[f]={root:{order:[],hide:[],zoom:{}},grids:{},fspan:{},fhide:[],style:{},groups:[],custom:[],cols:{},labels:{},out:[],korder:{}});
      L.root=L.root||{order:[],hide:[],zoom:{}};
      L.root.hide=(L.root.hide||[]).filter(k=>!isH(k)).concat(cur.root.hide.filter(isH));
      L.root.zoom=Object.assign(ent(L.root.zoom,k=>!isH(k)),ent(cur.root.zoom,isH));
      L.style=Object.assign(ent(L.style,k=>!isH(k)),JSON.parse(JSON.stringify(ent(cur.style,isH))));
    });
    try{app.fs=await api("PUT","/api/form-settings",{formLayout:lay});showAlert("تنظیمات سربرگ روی همهٔ فرم‌ها اعمال شد.")}catch(er){showAlert(er.message)}
  });
}
// v151: خطوط راهنمای هوشمند هنگام کشیدن یک المان آزاد: چسبیدن لبه/مرکز به لبه/مرکز بقیهٔ اجزا و صفحه (Alt = موقتاً خاموش)
function lyGuideTargets(el){
  const d=lyRoot(),dr=d.getBoundingClientRect(),k=lyZoom()*PX_MM,out=[];
  const add=(l,t,w,h,pg)=>out.push({l,r:l+w,cx:l+w/2,t,b:t+h,cy:t+h/2,pg});
  add(0,0,dr.width/k,dr.height/k,true);
  // v158: خطوط راهنمای دستی هم هدف چسبیدن‌اند (خط افقی ← برش عمودی و برعکس)
  lyGuides().forEach(g=>{if(g.o==="h")out.push({l:0,r:dr.width/k,cx:dr.width/k/2,t:g.p,b:g.p,cy:g.p,pg:true});else out.push({l:g.p,r:g.p,cx:g.p,t:0,b:dr.height/k,cy:dr.height/k/2,pg:true})});
  d.querySelectorAll("[data-lid],.d-fg,.d-sigs").forEach(q=>{
    if(q===el||el.contains(q)||q.contains(el)||q.classList.contains("ly-off"))return;
    const r=q.getBoundingClientRect();if(r.width<2||r.height<2)return;
    add((r.left-dr.left)/k,(r.top-dr.top)/k,r.width/k,r.height/k);
  });
  return out;
}
function lyGuideSnap(m,st){
  const T=m.tg||[],k=lyZoom()*PX_MM,r=m.el.getBoundingClientRect(),w=r.width/k,h=r.height/k,TH=1.2,r1=v=>Math.round(v*10)/10;
  const best=(pos,offs,tg)=>{let b=null;tg.forEach(tv=>offs.forEach(o=>{const dv=tv-(pos+o);if(Math.abs(dv)<=TH&&(!b||Math.abs(dv)<Math.abs(b)))b=dv}));return b};
  const tx=[],ty=[];T.forEach(t=>{tx.push(t.l,t.cx,t.r);ty.push(t.t,t.cy,t.b)});
  const dx=best(st.x,[0,w/2,w],tx),dy=best(st.y,[0,h/2,h],ty);
  if(dx!=null)st.x=r1(st.x+dx);if(dy!=null)st.y=r1(st.y+dy);
  const lines=(pos,offs,tg)=>[...new Set(tg.filter(tv=>offs.some(o=>Math.abs(tv-(pos+o))<0.06)).map(r1))];
  const res={x:lines(st.x,[0,w/2,w],tx),y:lines(st.y,[0,h/2,h],ty),ex:[],ey:[]};
  // فاصلهٔ برابر: وسط دو المان همسایه، یا ادامهٔ همان فاصله‌ای که میان دو المان دیگر هست
  const eq=(ax)=>{
    const lo=ax==="x"?"l":"t",hi=ax==="x"?"r":"b",olo=ax==="x"?"t":"l",ohi=ax==="x"?"b":"r";
    const pos=ax==="x"?st.x:st.y,size=ax==="x"?w:h,opos=ax==="x"?st.y:st.x,osz=ax==="x"?h:w;
    const els=T.filter(t=>!t.pg&&Math.min(t[ohi],opos+osz)-Math.max(t[olo],opos)>0.5).slice(0,60);   // هم‌نوار در محور دیگر
    let b=null;
    for(const A of els)for(const B of els){
      if(A===B||A[hi]>B[lo]-0.4)continue;const g=B[lo]-A[hi];
      const c1=(A[hi]+B[lo])/2-(pos+size/2);                 // وسط دو المان
      if(g>size&&Math.abs(c1)<=TH&&(!b||Math.abs(c1)<Math.abs(b.d)))b={d:c1,ln:[A[hi],B[lo]]};
      const c2=B[hi]+g-pos;                                   // بعد از B با همان فاصله
      if(Math.abs(c2)<=TH&&(!b||Math.abs(c2)<Math.abs(b.d)))b={d:c2,ln:[A[hi],B[lo],B[hi]]};
      const c3=A[lo]-g-(pos+size);                            // قبل از A با همان فاصله
      if(Math.abs(c3)<=TH&&(!b||Math.abs(c3)<Math.abs(b.d)))b={d:c3,ln:[A[lo],B[lo],A[hi]]};
    }
    return b;
  };
  if(dx==null){const b=eq("x");if(b){st.x=r1(st.x+b.d);res.ex=[...b.ln,st.x,st.x+w].map(r1)}}
  if(dy==null){const b=eq("y");if(b){st.y=r1(st.y+b.d);res.ey=[...b.ln,st.y,st.y+h].map(r1)}}
  return res;
}
function lyGuidesDraw(g){
  let c=$("#lyGuidesBox");if(!c){c=document.createElement("div");c.id="lyGuidesBox";document.body.appendChild(c)}
  const dr=lyRoot().getBoundingClientRect(),k=lyZoom()*PX_MM;
  c.innerHTML=g.x.map(x=>`<i style="left:${dr.left+x*k}px;top:${dr.top}px;width:1px;height:${dr.height}px"></i>`).join("")+g.y.map(y=>`<i style="top:${dr.top+y*k}px;left:${dr.left}px;height:1px;width:${dr.width}px"></i>`).join("")
    +(g.ex||[]).map(x=>`<i class="eq" style="left:${dr.left+x*k}px;top:${dr.top}px;width:1px;height:${dr.height}px"></i>`).join("")+(g.ey||[]).map(y=>`<i class="eq" style="top:${dr.top+y*k}px;left:${dr.left}px;height:1px;width:${dr.width}px"></i>`).join("");
}
function lyGuidesOff(){const c=$("#lyGuidesBox");if(c)c.innerHTML=""}
// ---------- v153: کوچک‌شدن خودکار قلم (فقط المان آزاد با ارتفاع ثابت). همین تابع به‌صورت متن داخل پنجرهٔ چاپ هم گذاشته می‌شود
function lyAF(root){
  (root||document).querySelectorAll("[data-af]").forEach(function(e){
    if(!e.dataset.af0)e.dataset.af0=String(parseFloat(getComputedStyle(e).fontSize)||12);
    var fs=parseFloat(e.dataset.af0),n=0;e.style.fontSize=fs+"px";
    while(e.scrollHeight>e.clientHeight+1&&fs>6&&n++<60){fs-=0.5;e.style.fontSize=fs+"px"}
  });
}
const LY_AF_JS=lyAF.toString()+";function _lyaf(){lyAF(document)}window.addEventListener('beforeprint',_lyaf);document.addEventListener('DOMContentLoaded',function(){(document.fonts?document.fonts.ready:Promise.resolve()).then(_lyaf)});";
// ---------- v152: پیش‌نمایش چاپ با هشدار بیرون‌زدگی ----------
// چیدمان فعلی ویرایشگر (ذخیره‌نشده هم) مثل چاپ واقعی ساخته می‌شود: بخش‌های پنهان حذف، بدون ابزار ویرایش؛ سپس بیرون‌زدگی‌ها بررسی می‌شود
const lyPageH=(F,mm)=>F==="deceased"||F==="insDeps"?190:F==="service"||F==="sigchange"?(mm<=196?196:277):273;   // ارتفاع مفید هر صفحه (میلی‌متر) مطابق @page هر فرم
const lyLoanL=(p,x)=>({code:p.code,person:p,loanNumber:x.loanNumber,requestDate:x.requestDate,capital:x.capital,loanAmount:x.loanAmount,months:x.installmentMonths,installment:x.installmentAmount,dueMonth:x.dueMonth,dueYear:x.dueYear,curCapital:null,gCode:x.gCode,gName:x.gName,gNationalId:x.gNationalId,gBirthDate:x.gBirthDate,gMobile:x.gMobile,gWorkplace:x.gWorkplace});
// فهرست رکوردهای واقعیِ فرد انتخاب‌شده که می‌شود در پیش‌نمایش گذاشت: فرم ← نام فهرست در app.wk
const LY_REC={notice:"loans",receipt:"loans",advance:"advList",emdad:"emList",cheque:"cqList",mehr:"mhList",goods:"orders"};
function lyRecInfo(F){
  const person=app.wk&&app.wk.person,list=(person&&LY_REC[F]&&app.wk[LY_REC[F]])||[],i=ly.pv&&ly.pv.loan>=0&&list[ly.pv.loan]?ly.pv.loan:-1;
  const rec=i>=0?list[i]:null;
  return {person,list,i,rec,LX:rec&&LY_REC[F]==="loans"?lyLoanL(person,rec):null,RX:rec&&LY_REC[F]!=="loans"?{form:F,rec}:null,
    label:x=>"شمارهٔ "+(x.loanNumber||x.serial||x.slipNo||x.number||x.id||"")+" — "+(x.requestDate||x.reqDate||x.date||x.orderDate||"")};
}
// HTML فرم مثل چاپ واقعی با چیدمان فعلی ویرایشگر (ذخیره‌نشده هم)
function lyPreviewHtml(F,P,LX,RX){
  const B=sampleBuilders(P,LX,RX)[F];if(!B)return"";
  const all=FS().formLayout=FS().formLayout||{},old=all[F];all[F]=lySerialize();
  app.curForm=F;app.docData=null;
  try{const h=B();app.docBank="";return layoutApply(F,h,false)}finally{app.curForm=null;if(old===undefined)delete all[F];else all[F]=old}   // docBank خالی: پیش‌نمایش همیشه با چیدمان در حال ویرایش
}
// بررسی بیرون‌زدگی/برش/روی‌هم‌افتادن/صفحه‌بندی؛ s:1 = هشدار جدی (در بررسی هنگام ذخیره هم می‌آید)
function lyWarnings(doc,F){
  const dr=doc.getBoundingClientRect(),W=[],PXMM=96/25.4;
  const nm=el=>{try{return lyName(el)}catch(_){return el.dataset.lid||"بخش"}};
  doc.querySelectorAll("[data-lid]").forEach(el=>{
    const r=el.getBoundingClientRect();if(r.width<1&&r.height<1)return;
    if(r.right>dr.right+2||r.left<dr.left-2)W.push({el,s:1,t:"بیرون از عرض صفحه",n:nm(el)});
    const st=lyStOf(el);if((st.h||st.minh)&&el.scrollHeight>el.clientHeight+2&&getComputedStyle(el).overflow!=="visible")W.push({el,s:1,t:"متن بیشتر از ارتفاع کادر است و بریده می‌شود",n:nm(el)});
    if(el.scrollWidth>el.clientWidth+2&&el.clientWidth>0&&getComputedStyle(el).overflowX!=="visible")W.push({el,s:1,t:"متن بیشتر از عرض است",n:nm(el)});
  });
  const abs=[...doc.querySelectorAll("[data-lid]")].filter(e=>e.style.position==="absolute"&&getComputedStyle(e).visibility!=="hidden");
  for(let i=0;i<abs.length;i++)for(let j=i+1;j<abs.length;j++){const a=abs[i].getBoundingClientRect(),b=abs[j].getBoundingClientRect();if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>3&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>3)W.push({el:abs[i],s:1,t:"روی «"+nm(abs[j])+"» افتاده است",n:nm(abs[i])})}
  const hmm=dr.height/PXMM,H=lyPageH(F,hmm),pages=Math.max(1,Math.ceil(hmm/H-0.001));
  if(pages>1){
    W.unshift({el:doc,s:0,t:"ارتفاع فرم "+faId(Math.round(hmm))+" میلی‌متر است؛ در چاپ "+faId(pages)+" صفحه می‌شود",n:"تعداد صفحه"});
    [...doc.children].forEach(c=>{const r=c.getBoundingClientRect();if(r.height<2||getComputedStyle(c).position==="absolute")return;for(let i=1;i<pages;i++){const y=dr.top+i*H*PXMM;if(r.top<y-2&&r.bottom>y+2){W.push({el:c,s:0,t:"از مرز صفحهٔ "+faId(i)+" می‌گذرد و بین دو صفحه تقسیم می‌شود",n:nm(c)});break}}});
  }
  return {W,hmm,H,pages};
}
// پیش از ذخیره: هشدارهای جدی چیدمان فعلی (بیرون‌زدگی، برش متن، روی‌هم‌افتادن)؛ هشدار صفحه‌بندی نمی‌آید
function lySeriousWarnings(){
  const F=ly.form;let html;try{html=lyPreviewHtml(F,null,null)}catch(_){return[]}
  if(!html)return[];
  const box=document.createElement("div");box.style.cssText="position:fixed;left:-99999px;top:0;opacity:0;pointer-events:none;padding:6mm;width:"+($("#lyDoc").style.width||"134mm");
  box.innerHTML=html;document.body.appendChild(box);
  try{const doc=box.querySelector(".doc");if(!doc)return[];try{lyAF(doc)}catch(_){}return lyWarnings(doc,F).W.filter(x=>x.s)}catch(_){return[]}finally{box.remove()}
}
function lyPreview(){
  ly.pv=ly.pv||{real:false,stress:false,loan:-1};
  const F=ly.form,RI=lyRecInfo(F),person=RI.person,loans=RI.list,hasP=!!person;
  const li=RI.i;
  const P=hasP&&(ly.pv.real||li>=0)?person:null,LX=RI.LX;
  if(!sampleBuilders()[F])return;
  const html=lyPreviewHtml(F,P,LX,RI.RX);
  let w=$("#lyPrev");if(!w){w=document.createElement("div");w.id="lyPrev";document.body.appendChild(w);
    w.addEventListener("change",e=>{const c=e.target.closest&&e.target.closest("[data-lypchk]");if(c){ly.pv[c.dataset.lypchk]=c.checked;lyPreview();return}
      const sl=e.target.closest&&e.target.closest("[data-lypsel]");if(sl){ly.pv.loan=+sl.value;lyPreview()}})}
  w.hidden=false;
  const loanSel=hasP&&loans.length?`<label class="u-fs12" title="فیلدهای هم‌نام در رکورد، جای مقدار نمونه می‌نشیند">رکورد: <select class="inp" data-lypsel><option value="-1">نمونه</option>${loans.map((x,i)=>`<option value="${i}"${i===li?" selected":""}>${esc(RI.label(x))}</option>`).join("")}</select></label>`:"";
  w.innerHTML=`<div class="lyp-bar"><b>پیش‌نمایش چاپ — ${esc(FORM_LABELS[F]||F)}</b><span class="u-f1"></span>
    ${loanSel}<label class="u-fs12"${hasP?"":' title="ابتدا یک فرد را در برنامه انتخاب کنید"'}><input type="checkbox" data-lypchk="real"${(ly.pv.real||li>=0)&&hasP?" checked":""}${hasP&&li<0?"":" disabled"}> مشخصات فرد انتخاب‌شده${hasP?" ("+esc(typeof pname==="function"?pname(person):"")+")":""}</label>
    <label class="u-fs12" title="مقدار فیلدها و سلول‌های جدول سه برابر طولانی می‌شود تا بریدگی و چندصفحه‌ای‌شدن دیده شود"><input type="checkbox" data-lypchk="stress"${ly.pv.stress?" checked":""}> آزمون متن بلند</label>
    <button class="btn" data-lyp="print" title="همین چیدمان را در پنجرهٔ چاپ واقعی باز می‌کند (با همین داده‌ها)">باز کردن در پنجرهٔ چاپ</button><button class="btn" data-lyp="close">بستن</button></div><div class="lyp-body"><div class="lyp-side" id="lypWarn"></div><div class="lyp-page"><div id="lypDoc" style="width:${$("#lyDoc").style.width||"134mm"}">${html}</div></div></div>`;
  const doc=w.querySelector("#lypDoc .doc");if(!doc)return;
  // v158: پیش‌نمایش دو صفحه‌ای کنار هم
  const pbar=w.querySelector(".lyp-bar");
  if(pbar)pbar.insertAdjacentHTML("beforeend",`<label class="u-fs12" title="همین فرم دو بار نمایش داده می‌شود: چپ با دادهٔ فعلی و راست با متن بلند، برای مقایسهٔ چیدمان"><input type="checkbox" data-lypchk="cmp"${ly.pv.cmp?" checked":""}> مقایسهٔ دو صفحه</label>`);
  if(ly.pv.stress)doc.querySelectorAll(".d-fl b,.d-tbl td").forEach(n=>{if(!n.children.length){const t=n.textContent.trim();if(t)n.textContent=(t+" ").repeat(3).trim()}});
  try{lyAF(doc)}catch(_){}
  const R=lyWarnings(doc,F),W=R.W,PXMM=96/25.4,pd=w.querySelector("#lypDoc");pd.style.position="relative";
  const topOff=doc.getBoundingClientRect().top-pd.getBoundingClientRect().top;
  for(let i=1;i<R.pages;i++){const y=topOff+i*R.H*PXMM,m=document.createElement("div");m.className="lyp-brk";m.style.top=y+"px";m.innerHTML="<span>پایان صفحهٔ "+faId(i)+"</span>";pd.appendChild(m)}
  ly.pw=W;const box=w.querySelector("#lypWarn");
  box.innerHTML=(W.length?`<div class="lyh">${faId(W.length)} هشدار</div>`+W.map((x,i)=>`<button class="btn" data-lyp="w" data-i="${i}" style="display:block;text-align:start;width:100%;margin:2px 0"><b>${esc(x.n)}</b><br><small>${esc(x.t)}</small></button>`).join(""):`<div class="lyh">مشکلی دیده نشد</div><div class="hint">بیرون‌زدگی، برش متن، روی‌هم‌افتادن المان‌های آزاد یا چندصفحه‌ای‌شدن پیدا نشد.</div>`)+`<div class="hint u-mt8">صفحه‌بندی بر پایهٔ ${faId(R.H)} میلی‌متر ارتفاع مفید هر صفحه است (مطابق تنظیم چاپ همین فرم).</div>`;
  // v158: صفحهٔ دوم کنار صفحهٔ اول (دادهٔ فعلی در چپ، متن بلند در راست)
  if(ly.pv.cmp){
    const body=w.querySelector(".lyp-body");
    if(body){const page=document.createElement("div");page.className="lyp-page";page.dataset.lyp2="1";
      const d2=doc.cloneNode(true);
      if(!ly.pv.stress)d2.querySelectorAll(".d-fl b,.d-tbl td").forEach(n=>{if(!n.children.length){const t=n.textContent.trim();if(t)n.textContent=(t+" ").repeat(3).trim()}});
      page.appendChild(d2);body.appendChild(page);body.style.gap="10px";}
  }
}
// باز کردن همین چیدمان/داده در پنجرهٔ چاپ واقعی (printDoc)
function lyPreviewPrint(){
  const F=ly.form,RI=lyRecInfo(F),person=RI.person,pv=ly.pv||{},li=RI.i;
  const P=person&&(pv.real||li>=0)?person:null,B=sampleBuilders(P,RI.LX,RI.RX)[F];if(!B)return;
  const all=FS().formLayout=FS().formLayout||{},old=all[F];all[F]=lySerialize();
  try{printDoc("پیش‌نمایش — "+(FORM_LABELS[F]||F),B,F,false,F==="deceased"||F==="insDeps"?"a4l":/^life/.test(F)||F==="mehr"||F==="cheque"?"a4":F==="service"||F==="sigchange")}
  finally{if(old===undefined)delete all[F];else all[F]=old}
}
// ---------- v154: مقایسهٔ چیدمان با یک نسخه ----------
const LY_KEYN={x:"موقعیت افقی",y:"موقعیت عمودی",w:"عرض",h:"ارتفاع",abs:"آزادبودن",fs:"اندازهٔ قلم",fc:"رنگ قلم",bg:"پس‌زمینه",bc:"رنگ کادر",bw:"ضخامت کادر",bs:"نوع کادر",br:"گردی",pad:"فاصلهٔ داخلی",mt:"فاصلهٔ بالا",mb:"فاصلهٔ پایین",ta:"تراز",fw:"ضخامت قلم",minh:"حداقل ارتفاع",rot:"چرخش",op:"شفافیت",z:"لایه",lock:"قفل",ag:"گروه",af:"کوچک‌شدن خودکار",ff:"نوع قلم",lh:"فاصلهٔ خطوط"};
function lyDiff(old,cur){
  const R=lyRoot(),nm=id=>{let e=null;try{e=R&&R.querySelector('[data-lid="'+CSS.escape(id)+'"]')}catch(_){}return e?lyName(e):id};
  old=old||{};cur=cur||{};const out=[],oh=new Set((old.root||{}).hide||[]),ch=new Set((cur.root||{}).hide||[]);
  ch.forEach(i=>{if(!oh.has(i))out.push("پنهان می‌شود: "+nm(i))});oh.forEach(i=>{if(!ch.has(i))out.push("نمایان می‌شود: "+nm(i))});
  const os=old.style||{},cs=cur.style||{};
  [...new Set([...Object.keys(os),...Object.keys(cs)])].forEach(id=>{
    const a=os[id]||{},b=cs[id]||{},ks=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]));
    if(ks.length)out.push("تغییر ظاهر/موقعیت: "+nm(id)+" ("+ks.map(k=>LY_KEYN[k]||k).join("، ")+")");
  });
  const oc=new Set((old.custom||[]).map(c=>c.id)),cc=new Set((cur.custom||[]).map(c=>c.id));
  (cur.custom||[]).forEach(c=>{if(!oc.has(c.id))out.push("بلوک آزاد اضافه می‌شود")});(old.custom||[]).forEach(c=>{if(!cc.has(c.id))out.push("بلوک آزاد حذف می‌شود")});
  (cur.custom||[]).forEach(c=>{const o=(old.custom||[]).find(q=>q.id===c.id);if(o&&(o.text!==c.text||o.src!==c.src))out.push("متن/تصویر یک بلوک آزاد تغییر می‌کند")});
  const j=x=>JSON.stringify(x||null);
  if(j((old.root||{}).order)!==j((cur.root||{}).order))out.push("ترتیب بخش‌ها تغییر می‌کند");
  if(j(old.cols)!==j(cur.cols)||j(old.fspan)!==j(cur.fspan))out.push("تعداد ستون ردیف‌ها یا عرض خانه‌ها تغییر می‌کند");
  if(j(old.grids)!==j(cur.grids))out.push("جابه‌جایی فیلدها/امضاها بین ردیف‌ها تغییر می‌کند");
  if(j(old.groups)!==j(cur.groups))out.push("کادرهای گروهی تغییر می‌کند");
  if(j(old.out)!==j(cur.out)||j(old.korder)!==j(cur.korder))out.push("اجزای کادرهای پیش‌فرض (خروج/ترتیب) تغییر می‌کند");
  if(j(old.labels)!==j(cur.labels))out.push("عنوان فیلدها تغییر می‌کند");
  return out;
}
// ---------- v152: خروجی/ورودی چیدمان (فایل JSON) ----------
function lyDownload(name,obj){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,1)],{type:"application/json"}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}
function lyExport(all){
  const d=new Date().toISOString().slice(0,10);
  if(all)lyDownload("چیدمان-همه-فرم‌ها-"+d+".json",{app:"payslip-layout",v:1,all:{formLayout:FS().formLayout||{},formLayoutPresets:FS().formLayoutPresets||{}}});
  else lyDownload("چیدمان-"+ly.form+"-"+d+".json",{app:"payslip-layout",v:1,form:ly.form,layout:lySerialize(),presets:((FS().formLayoutPresets||{})[ly.form])||[]});
}
async function lyImport(file){
  if(file.size>3e6)throw new Error("فایل بزرگ‌تر از ۳ مگابایت است.");
  let o;try{o=JSON.parse(await file.text())}catch(_){throw new Error("فایل چیدمان معتبر نیست.")}
  if(!o||o.app!=="payslip-layout")throw new Error("این فایل، فایل چیدمان این برنامه نیست.");
  if(ly.impAll){
    if(!o.all||typeof o.all.formLayout!=="object")throw new Error("این فایل، فایل «همهٔ فرم‌ها» نیست.");
    showConfirm("چیدمان و چیدمان‌های آمادهٔ همهٔ فرم‌ها با محتوای این فایل جایگزین و ذخیره شود؟ (قابل بازگشت نیست؛ قبلش از «خروجی همهٔ فرم‌ها» پشتیبان بگیرید)",async()=>{
      try{app.fs=await api("PUT","/api/form-settings",{formLayout:o.all.formLayout,formLayoutPresets:o.all.formLayoutPresets||{}});lyOpen(ly.form);showAlert("چیدمان همهٔ فرم‌ها بارگذاری و ذخیره شد.")}catch(er){showAlert(er.message)}
    });return;
  }
  if(!o.layout||typeof o.layout!=="object"||!o.layout.root)throw new Error("چیدمان داخل فایل پیدا نشد.");
  const same=o.form===ly.form;
  showConfirm((same?"":"این فایل برای فرم «"+(FORM_LABELS[o.form]||o.form||"؟")+"» است؛ فقط اجزای مشترک اعمال می‌شود. ")+"چیدمان فعلی با محتوای فایل جایگزین شود؟ (فقط در ویرایشگر؛ با Ctrl+Z برمی‌گردد)",async()=>{
    lyLoadLayout(o.layout);
    if(same&&Array.isArray(o.presets)&&o.presets.length){
      const all=JSON.parse(JSON.stringify(FS().formLayoutPresets||{})),arr=all[ly.form]||[];
      o.presets.forEach(p=>{if(p&&p.name&&p.layout&&!arr.some(q=>q.name===p.name)&&arr.length<8)arr.push({name:String(p.name).slice(0,40),layout:p.layout})});
      all[ly.form]=arr;await lyPresetPut(all);
    }
  });
}
// ---------- v152: اعمال یک ظاهر (کادر/فیلد) روی همهٔ فرم‌ها ----------
function lyLookToAll(kind){
  const el=ly.sel;if(!el)return;
  const look=lyLookOf(lyStOf(el));if(!Object.keys(look).length){showAlert("ابتدا ظاهر این بخش را (رنگ، کادر، اندازهٔ قلم و ...) تنظیم کنید.");return}
  const sel=kind==="card"?":scope>.d-card:not([data-grp])":".d-fl",label=kind==="card"?"کادرهای":"فیلدهای";
  showConfirm(`ظاهر این بخش روی ${label} همهٔ فرم‌های دیگر هم اعمال و ذخیره شود؟ موقعیت و اندازهٔ آن‌ها دست‌نخورده می‌ماند. روی همین فرم فقط در ویرایشگر اعمال می‌شود (برای ماندگاری «ذخیره» را بزنید).`,async()=>{
    lyPush();
    lyRoot().querySelectorAll(kind==="card"?".d-card:not([data-grp])":".d-fl").forEach(q=>{if(q!==el)lyApplyLook(q,lyStOf(el))});
    const lay=JSON.parse(JSON.stringify(FS().formLayout||{}));let n=0;
    for(const [f,B] of Object.entries(sampleBuilders())){
      if(f===ly.form)continue;
      let html;app.curForm=f;app.docData=null;try{html=B()}catch(_){continue}finally{app.curForm=null}
      const box=document.createElement("div");box.innerHTML=html;const doc=box.querySelector(".doc");if(!doc)continue;
      lyAssign(doc);const lids=[...doc.querySelectorAll(sel)].map(q=>q.dataset.lid).filter(Boolean);if(!lids.length)continue;
      const L=lay[f]||(lay[f]={root:{order:[],hide:[],zoom:{}},grids:{},fspan:{},fhide:[],style:{},groups:[],custom:[],cols:{},labels:{},out:[],korder:{}});
      L.style=L.style||{};
      lids.forEach(id=>{const cur=L.style[id]||{},keep={};LY_POS.forEach(k=>{if(cur[k]!=null)keep[k]=cur[k]});L.style[id]=Object.assign(keep,JSON.parse(JSON.stringify(look)));n++});
    }
    try{app.fs=await api("PUT","/api/form-settings",{formLayout:lay});showAlert("ظاهر روی "+faId(n)+" مورد در فرم‌های دیگر اعمال شد.")}catch(er){showAlert(er.message)}
  });
}
// v151: بارگذاری یک چیدمان (آماده یا کپی از فرم دیگر) داخل ویرایشگر بدون ذخیره؛ با Ctrl+Z برمی‌گردد
function lyLoadLayout(L){
  const F=ly.form,B=sampleBuilders()[F];if(!B||!L)return;
  lyPush();
  const all=FS().formLayout=FS().formLayout||{},old=all[F];all[F]=JSON.parse(JSON.stringify(L));
  let html;app.curForm=F;app.docData=null;try{html=B()}finally{app.curForm=null}
  try{$("#lyDoc").innerHTML=layoutApply(F,html,true)}finally{if(old===undefined)delete all[F];else all[F]=old}
  ly.sel=null;ly.multi=[];lyDragAll();lyFixDrag();lyRulers(ly.rulerOn);lyTools();lyOverlay();
  ly.glines=((L.root&&L.root.guides)||[]).map(x=>({o:x.o==="v"?"v":"h",p:+x.p||0}));ly.glinesForm=ly.form;lyGuidesDrawUser();   // v158
}
async function lyPresetPut(all,msg){try{app.fs=await api("PUT","/api/form-settings",{formLayoutPresets:all});lyTools();if(msg)showAlert(msg)}catch(er){showAlert(er.message)}}
function lyPresetsUI(){
  const pr=((FS().formLayoutPresets||{})[ly.form])||[],saved=FS().formLayout||{};
  const opts=Object.keys(sampleBuilders()).filter(f=>f!==ly.form).map(f=>`<option value="${f}">${esc(FORM_LABELS[f]||f)}${saved[f]?" ✓":""}</option>`).join("");
  return `<details class="u-mt8" data-lypr${ly.prOpen?" open":""}><summary class="lyh">چیدمان‌های آماده و کپی از فرم دیگر</summary>
    <div class="hint">چیدمان فعلی را با یک نام ذخیره کنید و هر وقت خواستید جایگزین کنید (تا ۸ تا برای هر فرم). بارگذاری فقط در ویرایشگر اعمال می‌شود و با Ctrl+Z برمی‌گردد؛ برای ماندگاری «ذخیره» را بزنید.</div>
    ${pr.map((p,i)=>`<div class="lyr"><span class="u-f1">${esc(p.name)}${p.bank?` <small class="hint">— بانک: ${esc(p.bank)}</small>`:""}</span><button class="btn" data-ly="prload" data-pi="${i}">بارگذاری</button><button class="btn btn-del" data-ly="prdel" data-pi="${i}">حذف</button></div>`).join("")}
    <div class="lyr"><input class="inp u-f1" data-prname maxlength="40" placeholder="نام چیدمان آماده"><button class="btn btn-main" data-ly="prsave">ذخیرهٔ چیدمان فعلی</button></div>
    ${ly.form==="sigchange"?`<div class="lyr"><input class="inp u-f1" data-prbank maxlength="120" placeholder="مخصوص بانک (اختیاری؛ دقیقاً مثل نام بانک در تعریف بانک)"></div><div class="hint">اگر نام بانک بنویسید، هنگام چاپ نامهٔ تغییر امضاءِ همان بانک، این چیدمان خودکار به‌جای چیدمان پیش‌فرض فرم اعمال می‌شود.</div>`:""}
    <div class="lyr"><select class="inp u-f1" data-prcopy>${opts}</select><button class="btn" data-ly="prcopy">کپی چیدمان از این فرم</button></div>
    <div class="lyr"><button class="btn" data-ly="verload" title="با هر ذخیرهٔ تازه، نسخهٔ قبلی چیدمان این فرم تا ۱۰ عدد نگه داشته می‌شود">نسخه‌های قبلی این فرم</button></div>
    ${(ly.vers||[]).map((v,i)=>`<div class="lyr"><span class="u-f1">${esc(new Date(v.t).toLocaleString("fa-IR"))}</span><button class="btn" data-ly="verdiff" data-vi="${i}" title="تفاوت چیدمان فعلی ویرایشگر با این نسخه">مقایسه</button><button class="btn" data-ly="verapply" data-vi="${i}">بارگذاری</button></div>`).join("")}
    ${ly.diff?`<div class="hint"><b>تفاوت چیدمان فعلی با نسخهٔ ${esc(ly.diff.t)}:</b></div><ul class="ly-diff">${ly.diff.lines.length?ly.diff.lines.map(l=>`<li>${esc(l)}</li>`).join(""):"<li>تفاوتی نیست.</li>"}</ul>`:""}
    <div class="lyr"><button class="btn" data-ly="exp">خروجی چیدمان این فرم (فایل)</button><button class="btn" data-ly="imp">ورودی از فایل</button></div>
    <div class="lyr"><button class="btn" data-ly="expall">خروجی همهٔ فرم‌ها (پشتیبان)</button><button class="btn btn-del" data-ly="impall">ورودی همهٔ فرم‌ها</button></div>
    <div class="hint">با کپی، فقط اجزای مشترک (سربرگ، امضاها، فیلدهایی با عنوان یکسان، پاورقی) و بلوک‌های آزاد منتقل می‌شود؛ ✓ یعنی آن فرم چیدمان ذخیره‌شده دارد.</div></details>`;
}
function lyDragAll(){lyRoot().querySelectorAll(LY_CELL+",[data-kid]").forEach(f=>{f.draggable=true});[...lyRoot().children].forEach(c=>{c.draggable=true})}
function lyFixDrag(){lyRoot().querySelectorAll("[data-st]").forEach(e=>{if(lyStOf(e).abs)e.draggable=false})}
function lyOverlay(){
  const h=$("#lyHdl");if(!h)return;const el=ly.sel;
  if(!el||$("#lyDlg").hidden||!lyStOf(el).abs||lyStOf(el).lock){h.hidden=true;return}
  const cv=$("#lyCanvas"),cr=cv.getBoundingClientRect(),r=el.getBoundingClientRect();
  h.hidden=false;h.style.left=(r.left-cr.left+cv.scrollLeft)+"px";h.style.top=(r.top-cr.top+cv.scrollTop)+"px";h.style.width=r.width+"px";h.style.height=r.height+"px";
}
function lyToAbs(el){
  const d=lyRoot(),dr=d.getBoundingClientRect(),r=el.getBoundingClientRect(),k=lyZoom()*PX_MM;
  lyPush();const st=lyStOf(el);
  st.abs=1;st.x=lySnapV((r.left-dr.left)/k);st.y=lySnapV((r.top-dr.top)/k);st.w=Math.max(5,Math.round(r.width/k*2)/2);st.h=Math.max(4,Math.round(r.height/k*2)/2);
  lyStyle(el,st);el.draggable=false;lySelect(el);
}
function lyAlign(el,m){
  const d=lyRoot(),dr=d.getBoundingClientRect(),k=lyZoom()*PX_MM,st=lyStOf(el);if(!st.abs)return;
  const W=dr.width/k,H=Math.max(dr.height/k,(st.y||0)+(st.h||0)),w=st.w||el.getBoundingClientRect().width/k,h=st.h||el.getBoundingClientRect().height/k;
  lyPush();
  if(m==="l")st.x=0;else if(m==="r")st.x=Math.round((W-w)*2)/2;else if(m==="c")st.x=Math.round((W-w)/2*2)/2;
  else if(m==="t")st.y=0;else if(m==="b")st.y=Math.round((H-h)*2)/2;else if(m==="m")st.y=Math.round((H-h)/2*2)/2;
  lyStyle(el,st);lyTools();lyOverlay();
}
// افزودن تصویر دلخواه (لوگو، مهر، امضای دوم): کوچک‌سازی تا ۷۰۰ پیکسل و حداکثر حدود ۳۰۰ کیلوبایت
async function lyAddImage(f){
  const rd=await new Promise((ok,no)=>{const fr=new FileReader();fr.onerror=()=>no(new Error("فایل خوانده نشد."));fr.onload=()=>ok(fr.result);fr.readAsDataURL(f)});
  const im=await new Promise((ok,no)=>{const i=new Image();i.onerror=()=>no(new Error("فایل تصویر معتبر نیست."));i.onload=()=>ok(i);i.src=rd});
  let url="",max=700;
  while(max>=200){const k=Math.min(1,max/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);c.getContext("2d").drawImage(im,0,0,c.width,c.height);url=c.toDataURL("image/png");if(url.length<=380000)break;url=c.toDataURL("image/jpeg",.85);if(url.length<=380000)break;max-=150}
  if(url.length>380000)throw new Error("حجم تصویر برای ذخیره زیاد است؛ تصویر کوچک‌تری انتخاب کنید.");
  {const rp=ly.replEl;ly.replEl=null;if(rp){const g0=rp.querySelector("img");if(g0){lyPush();g0.src=url}return}}
  if(lyRoot().querySelectorAll('[data-kind="img"]').length>=5)throw new Error("حداکثر ۵ تصویر در هر فرم مجاز است.");
  const e=lyAddCustom("img");if(!e)return;const g=document.createElement("img");g.src=url;g.alt="";g.style.width="40mm";e.appendChild(g);
}
// v154: بلوک «جدول» آزاد: متن = ردیف‌ها با خط جدید، ستون‌ها با «|»؛ ردیف اول سرستون. در چاپ، {…} مثل متن آزاد ارزیابی می‌شود
function lyTableSet(e,text,evalMode){
  text=String(text||"").replace(/\r/g,"").slice(0,1500);e.dataset.tbl=text;
  const rows=text.split("\n").slice(0,30).map(r=>r.split("|").slice(0,8));
  const FA="۰۱۲۳۴۵۶۷۸۹",ff=v=>String(v).replace(/\d/g,d=>FA[d]),plain=h=>String(h).replace(/<[^>]*>/g,""),parse=v=>parseFloat(plain(v).replace(/[٬,\s]/g,"").replace(/[۰-۹]/g,d=>FA.indexOf(d)));
  // {#} = شمارهٔ خودکار ردیف، {sum} = جمع عددهای همین ستون در ردیف‌های بالاتر
  const disp=rows.map((r,ri)=>r.map(c=>{c=c.trim();return c==="{#}"&&ri?ff(ri):c==="{sum}"&&ri?"{sum}":(evalMode?lyEvalHtml(c):esc(c))}));
  disp.forEach((r,ri)=>r.forEach((c,ci)=>{if(c==="{sum}"){let t=0;for(let k=1;k<ri;k++){const n=parse(disp[k][ci]||"");if(!isNaN(n))t+=n}disp[ri][ci]="<b>"+(typeof fa==="function"?fa(t):ff(t))+"</b>"}}));
  e.innerHTML=`<table class="d-tbl">${disp.map((r,i)=>`<tr>${r.map(c=>i?`<td>${c}</td>`:`<th>${c}</th>`).join("")}</tr>`).join("")}</table>`;
}
function lyAddCustom(kind){
  lyPush();
  const d=lyRoot(),used=new Set([...d.querySelectorAll("[data-custom]")].map(x=>x.dataset.lid));let n=1;while(used.has("cx"+n))n++;
  if(d.querySelectorAll("[data-custom]").length>=12){showAlert("حداکثر ۱۲ بلوک آزاد برای هر فرم مجاز است.");return null}
  const e=document.createElement("div");e.className=kind==="line"?"d-cline":kind==="space"?"d-cspace":kind==="box"?"d-cbox":kind==="img"?"d-cimg":kind==="table"?"d-ctable":"d-ctext";e.dataset.lid="cx"+n;e.dataset.custom="1";e.dataset.kind=kind;e.draggable=true;
  if(kind==="text")e.textContent="متن جدید — برای ویرایش دوبار کلیک کنید";
  if(kind==="table")lyTableSet(e,"ردیف|شرح|مبلغ\n۱||\n۲||");
  let at=ly.sel;while(at&&at.parentElement&&at.parentElement!==d)at=at.parentElement;
  const foot=d.querySelector(":scope>.d-foot");
  if(at&&at.parentElement===d)d.insertBefore(e,at.nextSibling);else if(foot)d.insertBefore(e,foot);else d.appendChild(e);
  lySelect(e);return e;
}
const lyAddText=()=>lyAddCustom("text");
// v153: بلوک‌های آمادهٔ پرکاربرد (همان بلوک متن آزاد با متن و ظاهر از پیش تنظیم‌شده)
const LY_BLOCKS={
  stamp:{n:"کادر مهر",text:"محل مهر",st:{bs:"dashed",bw:1,bc:"#94a3b8",br:6,minh:100,ta:"center",pad:8,fc:"#94a3b8"}},
  sign:{n:"محل امضا",text:"امضا: ................................................",st:{mt:18,ta:"center"}},
  note:{n:"کادر توضیحات",text:"توضیحات:\n\n",st:{bs:"solid",bw:1,bc:"#94a3b8",br:6,pad:8,minh:110}},
  head:{n:"عنوان بخش",text:"عنوان بخش",st:{fw:"b",fs:13,ta:"right",mt:8}},
  dp:{n:"تاریخ و محل",text:"تاریخ: ....../....../......            محل: ......................",st:{mt:10}},
};
function lyAddBlock(k){
  const B=LY_BLOCKS[k];if(!B)return;
  if(lyRoot().querySelectorAll("[data-custom]").length>=12){showAlert("حداکثر ۱۲ بلوک آزاد برای هر فرم مجاز است.");return}
  const e=lyAddCustom("text");if(!e)return;e.textContent=B.text;lyStyle(e,Object.assign({},B.st));lySelect(e);return e;
}
function lyEditLabel(sm){
  lyPush();
  const f=sm.closest(".d-fl"),undrag=[];let a=sm;while(a&&a.id!=="lyDoc"){if(a.draggable){undrag.push(a);a.draggable=false}a=a.parentElement}
  sm.contentEditable="true";sm.classList.add("ly-editing");sm.focus();
  const done=()=>{sm.contentEditable="false";sm.classList.remove("ly-editing");undrag.forEach(x=>{x.draggable=true});f.dataset.label=sm.textContent.trim();sm.removeEventListener("blur",done);if(ly.sel===f)lyTools()};
  sm.addEventListener("blur",done);
}
function lySerialize(){
  const doc=lyRoot(),L={root:{order:[],hide:[],zoom:{}},grids:{},fspan:{},fhide:[],style:{},groups:[],custom:[],cols:{},labels:{},out:[],korder:{}};
  [...doc.children].forEach(c=>L.root.order.push(c.dataset.lid));
  doc.querySelectorAll("[data-kid]").forEach(k=>{if(!lyInBox(k))L.out.push(k.dataset.lid)});
  doc.querySelectorAll(LY_BOX).forEach(b=>{if(b.dataset.grp==="1")return;const ids=[...b.children].filter(c=>c.dataset.kid).map(c=>c.dataset.lid);if(ids.length>1)L.korder[b.dataset.lid]=ids});   // اجزای بیرون‌آمده از کادر پیش‌فرض
  [...doc.children,...doc.querySelectorAll(":scope>[data-grp]>[data-lid]"),...doc.querySelectorAll("[data-part]"),...[...doc.querySelectorAll(".d-sigimg[data-lid]")].filter(x=>x.parentElement!==doc)].forEach(c=>{const id=c.dataset.lid;if(c.classList.contains("ly-off"))L.root.hide.push(id);const z=+c.dataset.zoom;if(z&&z!==100)L.root.zoom[id]=z});
  doc.querySelectorAll(":scope>[data-grp]").forEach(w=>L.groups.push({id:w.dataset.lid,title:w.dataset.title||"",ids:[...w.children].filter(x=>x.dataset.lid).map(x=>x.dataset.lid)}));
  doc.querySelectorAll("[data-custom]").forEach(e=>{const k=e.dataset.kind||"text";L.custom.push({id:e.dataset.lid,kind:k,text:k==="text"?lySerText(e):(k==="table"?(e.dataset.tbl||""):""),src:k==="img"?((e.querySelector("img")||{}).src||""):""})});
  doc.querySelectorAll(".d-fl[data-label]").forEach(f=>{if(f.dataset.label)L.labels[f.dataset.lid]=f.dataset.label});
  doc.querySelectorAll("[data-lid]").forEach(el=>{try{const st=JSON.parse(el.dataset.st||"{}");if(Object.keys(st).length)L.style[el.dataset.lid]=st}catch(_){}});
  doc.querySelectorAll(".d-fg,.d-sigs").forEach(g=>{L.grids[g.dataset.gid]=[...g.children].filter(x=>x.matches(LY_CELL)).map(f=>{const id=f.dataset.lid;if(f.classList.contains("ly-off")&&f.classList.contains("d-fl"))L.fhide.push(id);const sp=+f.dataset.span;if(sp>=1)L.fspan[id]=sp;return id})});
  doc.querySelectorAll(".d-fg[data-cols],.d-sigs[data-cols]").forEach(g=>{L.cols[g.dataset.gid]=+g.dataset.cols});
  L.root.guides=lyGuides().map(g=>({o:g.o,p:g.p}));   // v158: خطوط راهنمای دستی
  return L;
}
(function(){
  const D=$("#lyDlg");if(!D)return;
  const doc=()=>lyRoot();
  D.addEventListener("click",async e=>{
    const t=e.target,b=t.closest("[data-ly]");
    if(!b){
      const d=doc();if(!d||!d.contains(t))return;
      if(t.closest(".ly-editing"))return;
      if(Date.now()-(ly.skipClick||0)<350)return;
      const el=lyPick(t);
      if(el)lySelect(el);return;
    }
    if(b.tagName!=="BUTTON")return;
    const a=b.dataset.ly,el=ly.sel;
    if(a==="close"){D.hidden=true;const gb=$("#lyGLineBox");if(gb)gb.innerHTML="";return}
    // v158: سبک‌های نام‌دار، قفل/پنهان‌کردن گروه، جست‌وجو و جایگزینی متن، خطوط راهنما
    if(a&&a.indexOf("sty-")===0){lyStyleAction(a,b);return}
    if(a&&a.indexOf("grp-")===0){lyGroupAction(a,b);return}
    if(a&&a.indexOf("fnd-")===0){lyFindAction(a);return}
    if(a&&a.indexOf("gd-")===0){lyGuideAction(a,b);return}
    if(a==="undo"){lyUndo();return}
    if(a==="redo"){lyRedo();return}
    if(a==="insfield"){const k=$("#lyDataSel")&&$("#lyDataSel").value;if(k)lyInsertToken("{"+k+"}");return}
    if(a==="insformula"){const f=($("#lyFormula").value||"").trim();if(!f){showAlert("فرمول را بنویسید.");return}lyInsertToken("{="+f+"}");return}
    if(a&&a.startsWith("m-")){lyMultiOp(a.slice(2));return}
    if(a==="repimg"&&ly.sel){ly.replEl=ly.sel;$("#lyImgFile").click();return}
    if(a==="addtext"){lyAddText();return}
    if(a==="addline"){lyAddCustom("line");return}
    if(a==="addbox"){lyAddCustom("box");return}
    if(a==="addimg"){$("#lyImgFile").click();return}
    if(a==="addspace"){lyAddCustom("space");return}
    if(a==="save"){
      if(!ly.saveOk){const bad=lySeriousWarnings();if(bad.length){const names=[...new Set(bad.map(x=>x.n+" ("+x.t+")"))].slice(0,3).join("؛ ");
        showConfirm(faId(bad.length)+" هشدار در چیدمان: "+names+(bad.length>3?" و ...":"")+". با این حال ذخیره شود؟ (جزئیات: «پیش‌نمایش چاپ»)",()=>{ly.saveOk=true;const sb=D.querySelector('[data-ly="save"]');if(sb)sb.click()});return}}
      ly.saveOk=false;
      try{
        const map={};$("#lyDoc").querySelectorAll("[data-slot]").forEach(n=>{const id=n.getAttribute("data-slot"),def=(n.getAttribute("data-def")||"").replace(/\u00a0/g," "),tx=lySerText(n);map[id]=tx===def?null:tx});
        await saveFormTpl(ly.form,map);
        const lay=JSON.parse(JSON.stringify(FS().formLayout||{}));lay[ly.form]=lySerialize();
        app.fs=await api("PUT","/api/form-settings",{formLayout:lay});
        showAlert("چیدمان و متن‌ها ذخیره شد؛ از این پس در چاپ همهٔ فرم‌های این نوع اعمال می‌شود.");
      }catch(er){showAlert(er.message)}
      return;
    }
    if(a==="reset"){
      showConfirm("چیدمان آزاد این فرم (کادرها، گروه‌ها، متن‌های آزاد و ظاهر) به حالت پیش‌فرض برگردد؟ (متن‌های قالب دست‌نخورده می‌ماند)",async()=>{
        const lay=JSON.parse(JSON.stringify(FS().formLayout||{}));delete lay[ly.form];
        try{app.fs=await api("PUT","/api/form-settings",{formLayout:lay});lyOpen(ly.form)}catch(er){showAlert(er.message)}
      });return;
    }
    if(a==="addtable"){lyAddCustom("table");return}
    if(a==="preview"){lyPreview();return}
    if(a==="verload"){try{ly.vers=await api("GET","/api/form-settings/layout-history/"+ly.form);if(!ly.vers.length)showAlert("هنوز نسخهٔ قبلی‌ای نیست؛ از این به بعد با هر ذخیره، نسخهٔ قبلی نگه داشته می‌شود.");ly.prOpen=true;lyTools()}catch(er){showAlert(er.message)}return}
    if(a==="verdiff"){const v=(ly.vers||[])[+b.dataset.vi];if(v){ly.diff={t:new Date(v.t).toLocaleString("fa-IR"),lines:lyDiff(v.layout,lySerialize())};ly.prOpen=true;lyTools()}return}
    if(a==="verapply"){const v=(ly.vers||[])[+b.dataset.vi];if(v)showConfirm("چیدمان فعلی با نسخهٔ «"+new Date(v.t).toLocaleString("fa-IR")+"» جایگزین شود؟ (فقط در ویرایشگر؛ با Ctrl+Z برمی‌گردد)",()=>lyLoadLayout(v.layout));return}
    if(a==="exp"||a==="expall"){lyExport(a==="expall");return}
    if(a==="imp"||a==="impall"){ly.impAll=a==="impall";const f=$("#lyLayFile")||(()=>{const i=document.createElement("input");i.type="file";i.accept=".json,application/json";i.id="lyLayFile";i.hidden=true;i.addEventListener("change",()=>{const f0=i.files[0];i.value="";if(f0)lyImport(f0).catch(er=>showAlert(er.message))});document.body.appendChild(i);return i})();f.click();return}
    if(a==="looktoall"){lyLookToAll(b.dataset.k);return}
    if(a==="prsave"){
      const nm=(D.querySelector("[data-prname]").value||"").trim().slice(0,40);if(!nm){showAlert("برای چیدمان آماده یک نام بنویسید.");return}
      const all=JSON.parse(JSON.stringify(FS().formLayoutPresets||{})),arr=all[ly.form]||[],i=arr.findIndex(p=>p.name===nm);
      if(i<0&&arr.length>=8){showAlert("برای هر فرم حداکثر ۸ چیدمان آماده می‌شود؛ یکی را حذف کنید.");return}
      const bk=(D.querySelector("[data-prbank]")||{value:""}).value.trim().slice(0,120),item={name:nm,layout:lySerialize()};if(bk)item.bank=bk;if(i>=0)arr[i]=item;else arr.push(item);all[ly.form]=arr;
      lyPresetPut(all,"چیدمان «"+nm+"» ذخیره شد.");return;
    }
    if(a==="prload"||a==="prdel"){
      const pr=((FS().formLayoutPresets||{})[ly.form]||[])[+b.dataset.pi];if(!pr)return;
      if(a==="prload")showConfirm("چیدمان فعلی با «"+pr.name+"» جایگزین شود؟ (فقط در ویرایشگر؛ با Ctrl+Z برمی‌گردد)",()=>lyLoadLayout(pr.layout));
      else showConfirm("چیدمان آماده «"+pr.name+"» حذف شود؟",()=>{const all=JSON.parse(JSON.stringify(FS().formLayoutPresets||{}));all[ly.form]=(all[ly.form]||[]).filter(p=>p.name!==pr.name);if(!all[ly.form].length)delete all[ly.form];lyPresetPut(all)});
      return;
    }
    if(a==="prcopy"){
      const src=(D.querySelector("[data-prcopy]")||{}).value,L=(FS().formLayout||{})[src];
      if(!L){showAlert("برای «"+(FORM_LABELS[src]||src)+"» چیدمان ذخیره‌شده‌ای نیست (ابتدا آن فرم را در چیدمان آزاد ذخیره کنید).");return}
      showConfirm("چیدمان فعلی با چیدمان فرم «"+(FORM_LABELS[src]||src)+"» جایگزین شود؟ (فقط در ویرایشگر؛ با Ctrl+Z برمی‌گردد)",()=>lyLoadLayout(L));return;
    }
    if(a==="olsel"){const e2=(ly.ol||[])[+b.dataset.oi];if(e2&&e2.isConnected){lySelect(e2);try{e2.scrollIntoView({block:"nearest"})}catch(_){}}return}
    if(a==="oltog"){const e2=(ly.ol||[])[+b.dataset.oi];if(e2&&e2.isConnected){lyPush();e2.classList.toggle("ly-off");lyTools()}return}
    if(!el)return;
    if(a==="tbl-apply"||a==="tbl-row"||a==="tbl-col"){
      if(el.dataset.kind!=="table")return;
      const ta=D.querySelector("[data-tbltext]");let tx=ta?ta.value:(el.dataset.tbl||"");
      if(a==="tbl-row"){const n=(tx.split("\n")[0]||"").split("|").length;tx=tx.replace(/\n+$/,"")+"\n"+Array(n).fill("").join("|")}
      if(a==="tbl-col")tx=tx.split("\n").map((r,i)=>r+(i?"|":"|عنوان")).join("\n");
      lyPush();lyTableSet(el,tx);lyTools();lyOverlay();return;
    }
    if(a==="hdrall"){lyHdrAll();return}
    if(a==="selparent"){const pe=el.parentElement&&el.parentElement.closest("[data-lid]");if(pe&&lyRoot().contains(pe))lySelect(pe);return}
    lyPush();
    if(a==="zfront"){const mx=Math.max(0,...[...lyRoot().querySelectorAll("[data-st]")].map(q=>lyStOf(q).z||0));lySetStyle("z",Math.min(99,mx+1))}
    else if(a==="zback"){lySetStyle("z","0")}
    else if(a==="toggle")el.classList.toggle("ly-off");
    else if(a==="prev"){const p=el.previousElementSibling;if(p)el.parentElement.insertBefore(el,p)}
    else if(a==="next"){const n=el.nextElementSibling;if(n)el.parentElement.insertBefore(n,el)}
    else if(a==="up"){const p=el.previousElementSibling;if(p&&!p.classList.contains("d-card-t"))el.parentElement.insertBefore(el,p)}
    else if(a==="dn"){const n=el.nextElementSibling;if(n)el.parentElement.insertBefore(n,el)}
    else if(a==="zm"||a==="zp"){const z=Math.min(200,Math.max(40,(+el.dataset.zoom||100)+(a==="zp"?5:-5)));el.dataset.zoom=z;el.style.zoom=z/100}
    else if(a==="wrap"){if(el.parentElement===lyRoot()){lySelect(lyMkGroup([el]));return}}
    else if(a==="merge"){
      const n=el.nextElementSibling;if(!n||n.dataset.grp==="1"){showAlert("بخش بعدی برای ادغام وجود ندارد (یا خودش کادر گروهی است).");return}
      if(el.dataset.grp==="1")el.appendChild(n);else lySelect(lyMkGroup([el,n]));
    }
    else if(a==="ungroup"&&el.dataset.grp==="1"){[...el.children].filter(c=>!c.classList.contains("d-card-t")).forEach(c=>lyRoot().insertBefore(c,el));el.remove();lySelect(null);return}
    else if(a==="out"){const p=el.parentElement;
      if(p&&p.dataset.grp==="1"){p.parentElement.insertBefore(el,p.nextSibling);if(![...p.children].some(c=>c.dataset.lid))p.remove()}
      else if(lyInBox(el)){const first=p.children[0]===el;p.parentElement.insertBefore(el,first?p:p.nextSibling);if(![...p.children].some(c=>c.dataset.lid))p.remove()}}   // v146: بیرون‌کشیدن از کادر پیش‌فرض
    else if(a==="reset1"){lyStyle(el,null);el.classList.remove("ly-off");el.style.zoom="";delete el.dataset.zoom;if(el.matches(LY_CELL)){el.style.gridColumn="";delete el.dataset.span}if(!el.dataset.custom)el.draggable=true}   // v150
    else if(a==="tosigs"&&el.classList.contains("d-sigimg")){const g=lyRoot().querySelector(".d-sigs");if(g){g.appendChild(el);el.draggable=true}}   // v148: تصویر امضای مدیر یکی از ستون‌های ردیف امضا می‌شود
    else if(a==="fromgrid"&&el.classList.contains("d-sigimg")){const g=el.parentElement;if(g&&g.matches(".d-fg,.d-sigs")&&g.parentElement){g.parentElement.insertBefore(el,g);el.style.gridColumn="";delete el.dataset.span}}
    else if(a==="unbox"&&el.matches(LY_BOX)&&el.dataset.grp!=="1"){const par=el.parentElement;[...el.children].forEach(c=>{par.insertBefore(c,el)});el.remove();lyDragAll();lyFixDrag();lySelect(null);return}   // v146: همهٔ اجزای کادر پیش‌فرض مستقل شوند
    else if(a==="deltext"&&el.dataset.custom==="1"){el.remove();lySelect(null);return}
    else if(a==="duptext"&&el.dataset.custom==="1"){
      const d=lyRoot(),used=new Set([...d.querySelectorAll("[data-custom]")].map(x=>x.dataset.lid));let n=1;while(used.has("cx"+n))n++;
      const c=el.cloneNode(true);c.dataset.lid="cx"+n;c.classList.remove("ly-sel","ly-editing");c.removeAttribute("contenteditable");el.parentElement.insertBefore(c,el.nextSibling);lySelect(c);return;
    }
    else if(a==="copystyle"){ly.clip=el.dataset.st||"{}";showAlert("ظاهر این المان کپی شد؛ المان دیگری را انتخاب و «چسباندن ظاهر» را بزنید.")}
    else if(a==="pastestyle"&&ly.clip){let st=null;try{st=JSON.parse(ly.clip)}catch(_){}lyApplyLook(el,st||{})}   // v146: فقط «ظاهر» چسبانده می‌شود؛ موقعیت/اندازهٔ المان مقصد می‌ماند
    else if(a==="applyrow"&&(el.classList.contains("d-fl")||el.classList.contains("d-sig"))){const kc=el.classList.contains("d-fl")?"d-fl":"d-sig",st=lyStOf(el);[...el.parentElement.children].filter(c=>c!==el&&c.classList.contains(kc)).forEach(c=>lyApplyLook(c,st))}
    else if(a==="applycards"){const st=lyStOf(el);lyRoot().querySelectorAll(".d-card").forEach(c=>{if(c!==el)lyApplyLook(c,st)})}
    else if(a==="toabs"){lyToAbs(el);return}
    else if(a==="toflow"){let st=lyStOf(el);["abs","x","y","w","h"].forEach(k=>delete st[k]);lyStyle(el,Object.keys(st).length?st:null);el.draggable=true}
    else if(/^al-[lcrtmb]$/.test(a)){lyAlign(el,a[3]);return}
    else if(a==="bgclear"){lySetStyle("bg","")}
    else if(a==="stclear"){lyStyle(el,null)}
    lyTools();
  });
  D.addEventListener("input",e=>{const q=e.target&&e.target.matches&&e.target.matches("[data-olq]")?e.target:null;if(!q)return;ly.olQ=q.value.trim();D.querySelectorAll("#lyTools .ly-ol>div").forEach(r=>{r.hidden=!!ly.olQ&&!r.textContent.includes(ly.olQ)})});
  document.addEventListener("click",e=>{
    const b=e.target.closest&&e.target.closest("[data-lyp]");if(!b)return;
    const w=$("#lyPrev");if(!w)return;
    if(b.dataset.lyp==="close"){w.hidden=true;w.innerHTML=""}
    else if(b.dataset.lyp==="print"){lyPreviewPrint()}
    else if(b.dataset.lyp==="w"){const x=(ly.pw||[])[+b.dataset.i];w.querySelectorAll(".lyp-hit").forEach(q=>q.classList.remove("lyp-hit"));if(x&&x.el.isConnected){x.el.classList.add("lyp-hit");try{x.el.scrollIntoView({block:"center"})}catch(_){}}}
  });
  D.addEventListener("mousemove",lyHover);D.addEventListener("mouseleave",lyHoverOff);
  D.addEventListener("toggle",e=>{if(e.target&&e.target.dataset&&e.target.dataset.lyol!==undefined)ly.olOpen=e.target.open;if(e.target&&e.target.dataset&&e.target.dataset.lypr!==undefined)ly.prOpen=e.target.open},true);
  D.addEventListener("mousedown",e=>{if(e.target.closest('[data-ly="insfield"],[data-ly="insformula"]'))e.preventDefault()});
  D.addEventListener("dblclick",e=>{
    const d=doc();if(!d||!d.contains(e.target))return;
    const sm=e.target.closest(".d-fl small");if(sm&&!sm.classList.contains("ly-editing")){lyEditLabel(sm);return}
    const sl=e.target.closest("[data-slot],[data-custom]");if(sl&&!sl.classList.contains("ly-editing")&&(sl.dataset.kind||"text")==="text")lyEditText(sl);
  });
  D.addEventListener("input",e=>{
    const t=e.target;
    if(t.id==="lyFormula"){const o=$("#lyFormPrev");if(o){const f=t.value.trim();o.textContent=f?"= "+lyFormula(f,ly.data||dataNow()):"نتیجهٔ فرمول اینجا نمایش داده می‌شود."}return}
    if(t.dataset.lyz!==undefined){$("#lyDoc").style.zoom=(+t.value)/100;lyOverlay();return}
    if(!ly.sel)return;
    if(t.dataset.lst){lyPushBurst();lySetStyle(t.dataset.lst,t.type==="checkbox"?t.checked:t.value);lyOverlay();return}
    if(t.dataset.lgt!==undefined&&ly.sel.dataset.grp==="1"){
      lyPushBurst();
      const w=ly.sel;w.dataset.title=t.value;let tt=w.querySelector(":scope>.d-card-t");
      if(t.value){if(!tt){tt=document.createElement("div");tt.className="d-card-t";w.insertBefore(tt,w.firstChild)}tt.textContent=t.value}else if(tt)tt.remove();
      let st=null;try{st=JSON.parse(w.dataset.st||"{}")}catch(_){}lyStyle(w,st&&Object.keys(st).length?st:null);
    }
  });
  D.addEventListener("change",e=>{
    const t=e.target;
    if(t.dataset.lyruler!==undefined){lyRulers(t.checked);return}
    if(t.dataset.lyguides!==undefined){$("#lyDoc").classList.toggle("ly-guides",t.checked);return}
    if(t.dataset.lygrid!==undefined){$("#lyDoc").classList.toggle("ly-gridbg",t.checked);return}
    if(t.dataset.lysnap!==undefined){ly.snap=+t.value;return}
    if(t.dataset.lyguide!==undefined){ly.guides=t.checked;return}
    if(t.dataset.lyblock!==undefined){const k=t.value;t.value="";if(k)lyAddBlock(k);return}
    if(t.id==="lyImgFile"){const f=t.files[0];t.value="";if(f)lyAddImage(f).catch(er=>showAlert(er.message));return}
    if(t.dataset.lspan!==undefined&&ly.sel){lyPush();const n=+t.value;ly.sel.dataset.span=n;ly.sel.style.gridColumn="span "+n}
    if(t.dataset.lcols!==undefined&&ly.sel&&ly.sel.parentElement&&ly.sel.parentElement.matches(".d-fg,.d-sigs")){lyPush();const n=+t.value,g=ly.sel.parentElement;g.dataset.cols=n;g.style.gridTemplateColumns=`repeat(${n},1fr)`}
  });
  D.addEventListener("dragstart",e=>{const el=e.target.closest(LY_CELL)||e.target.closest("[data-kid]")||[...doc().children].find(c=>c.contains(e.target));if(!el)return;ly.drag=el;try{e.dataTransfer.setData("text/plain","x");e.dataTransfer.effectAllowed="move"}catch(x){}});
  D.addEventListener("dragover",e=>{if(ly.drag)e.preventDefault()});
  D.addEventListener("drop",e=>{
    const d=ly.drag;ly.drag=null;if(!d)return;e.preventDefault();lyPush();
    if(d.matches(LY_CELL)&&(!d.classList.contains("d-sigimg")||d.parentElement.matches(".d-fg,.d-sigs")||e.target.closest(".d-fg,.d-sigs"))){
      const t=e.target.closest(LY_CELL),g=e.target.closest(".d-fg,.d-sigs");
      if(t&&t!==d){const r=t.getBoundingClientRect();t.parentElement.insertBefore(d,e.clientX>r.left+r.width/2?t:t.nextSibling)}   // راست‌چین: نیمهٔ راست = قبل از فیلد
      else if(g&&!t)g.appendChild(d);
    }else{
      let t=null;
      if(d.dataset.kid){const k=e.target.closest("[data-kid]");if(k&&k!==d&&k.parentElement===d.parentElement)t=k}   // v146: جابه‌جایی داخل همان کادر
      if(t){const r=t.getBoundingClientRect();t.parentElement.insertBefore(d,e.clientY<r.top+r.height/2?t:t.nextSibling)}
      else{
        const oldp=d.parentElement;
        t=e.target;while(t&&t.parentElement!==doc())t=t.parentElement;
        if(t&&t!==d&&!d.contains(t)){const r=t.getBoundingClientRect();doc().insertBefore(d,e.clientY<r.top+r.height/2?t:t.nextSibling)}   // رها کردن در سطح فرم = خروج از کادر
        if(oldp&&oldp!==d.parentElement&&oldp.matches&&oldp.matches(LY_BOX)&&oldp.dataset.grp!=="1"&&![...oldp.children].some(c=>c.dataset.lid))oldp.remove();   // کادر پیش‌فرضِ خالی‌شده حذف شود
      }
    }
    lySelect(d);
  });
  // کشیدن و تغییر اندازهٔ المان‌های «آزاد» با ماوس/لمس
  D.addEventListener("pointerdown",e=>{
    if(e.button!==0)return;const t=e.target,h=t.closest&&t.closest("#lyHdl i[data-h]");
    if(h&&ly.sel){const st=lyStOf(ly.sel);lyPush();ly.rs={dir:h.dataset.h,x0:e.clientX,y0:e.clientY,x:st.x||0,y:st.y||0,w:st.w||10,h:st.h||10};e.preventDefault();return}
    const d=doc();if(!d||!d.contains(t)||t.closest(".ly-editing")||t.closest("[contenteditable=true]"))return;
    let el=t;while(el&&el!==d){if(el.dataset&&el.dataset.st&&lyStOf(el).abs)break;el=el.parentElement}
    if(!el||el===d)return;
    if(e.shiftKey&&ly.sel&&ly.sel!==el){lyToggleMulti(el);ly.skipClick=Date.now();e.preventDefault();return}   // انتخاب چندتایی
    let inGroup=(ly.multi||[]).length&&(el===ly.sel||ly.multi.includes(el));
    if(!inGroup){lySelect(el);const ag=lyStOf(el).ag;if(ag){[...lyRoot().querySelectorAll("[data-st]")].filter(q=>q!==el&&lyStOf(q).abs&&lyStOf(q).ag===ag).forEach(q=>{ly.multi.push(q);q.classList.add("ly-sel2")});inGroup=ly.multi.length>0}}   // v152: گروه ذخیره‌شده
    const st=lyStOf(el);
    if(st.lock){e.preventDefault();return}                                                                    // المان قفل‌شده جابه‌جا نمی‌شود
    const grp=inGroup?[ly.sel,...ly.multi].filter(q=>lyStOf(q).abs&&!lyStOf(q).lock).map(q=>({el:q,x:lyStOf(q).x||0,y:lyStOf(q).y||0})):null;
    ly.mv={el,x0:e.clientX,y0:e.clientY,x:st.x||0,y:st.y||0,pushed:false,grp};e.preventDefault();
  });
  document.addEventListener("pointermove",e=>{
    const k=lyZoom()*PX_MM;
    if(ly.mv){const m=ly.mv,dx=(e.clientX-m.x0)/k,dy=(e.clientY-m.y0)/k;if(!m.pushed&&Math.abs(dx)+Math.abs(dy)<0.5)return;
      if(!m.pushed){lyPush();m.pushed=true}
      if(m.grp){m.grp.forEach(g=>{const q=lyStOf(g.el);q.x=lySnapV(g.x+dx);q.y=lySnapV(g.y+dy);lyStyle(g.el,q)});lyOverlay();return}
      const st=lyStOf(m.el);st.x=lySnapV(m.x+dx);st.y=lySnapV(m.y+dy);
      if(ly.guides!==false&&!e.altKey){if(!m.tg)m.tg=lyGuideTargets(m.el);lyGuidesDraw(lyGuideSnap(m,st))}else lyGuidesOff();
      lyStyle(m.el,st);lyOverlay();const ix=document.querySelector('[data-lst="x"]'),iy=document.querySelector('[data-lst="y"]');if(ix)ix.value=st.x;if(iy)iy.value=st.y}
    else if(ly.rs&&ly.sel){const r=ly.rs,dx=(e.clientX-r.x0)/k,dy=(e.clientY-r.y0)/k,st=lyStOf(ly.sel);let x=r.x,y=r.y,w=r.w,h=r.h;
      if(r.dir.includes("e"))w=r.w+dx;if(r.dir.includes("s"))h=r.h+dy;
      if(r.dir.includes("w")){w=r.w-dx;x=r.x+dx}if(r.dir.includes("n")){h=r.h-dy;y=r.y+dy}
      if(w<3){if(r.dir.includes("w"))x-=3-w;w=3}if(h<3){if(r.dir.includes("n"))y-=3-h;h=3}
      st.x=lySnapV(x);st.y=lySnapV(y);st.w=Math.max(3,lySnapV(w));st.h=Math.max(3,lySnapV(h));lyStyle(ly.sel,st);lyOverlay();
      ["x","y","w","h"].forEach(q=>{const i=document.querySelector(`[data-lst="${q}"]`);if(i)i.value=st[q]})}
  });
  document.addEventListener("pointerup",()=>{lyGuidesOff();if(ly.mv||ly.rs){ly.skipClick=Date.now();ly.mv=null;ly.rs=null;lyOverlay()}});
  document.addEventListener("keydown",e=>{
    if(D.hidden)return;
    const tg=e.target,editing=tg&&(tg.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName));
    if((e.ctrlKey||e.metaKey)&&(e.key.toLowerCase()==="y"||(e.shiftKey&&e.key.toLowerCase()==="z"))&&!editing){e.preventDefault();lyRedo();return}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"&&!editing){e.preventDefault();lyUndo();return}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"&&!e.shiftKey){e.preventDefault();const b=D.querySelector('[data-ly="save"]');if(b)b.click();return}   // v150: Ctrl+S ذخیره
    if(editing)return;
    if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==="c"&&ly.sel){e.preventDefault();const b=D.querySelector('[data-ly="copystyle"]');if(b)b.click();return}   // v150: کپی/چسباندن ظاهر
    if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==="v"&&ly.sel){e.preventDefault();const b=D.querySelector('[data-ly="pastestyle"]');if(b&&!b.disabled)b.click();return}
    if(e.key==="Tab"&&ly.ol&&ly.ol.length&&(tg===document.body||(tg.closest&&tg.closest("#lyDoc,.ly-canvas")))){e.preventDefault();const i=ly.ol.indexOf(ly.sel),n=ly.ol.length,j=e.shiftKey?(i<=0?n-1:i-1):(i+1)%n,t2=ly.ol[j];if(t2){lySelect(t2);try{t2.scrollIntoView({block:"nearest"})}catch(_){}}return}   // v150: Tab/Shift+Tab بین اجزا
    if(e.key==="Escape"){lySelect(null);return}
    if(e.key==="Delete"&&ly.sel&&ly.sel.dataset.custom==="1"){e.preventDefault();const b=D.querySelector('[data-ly="deltext"]');if(b)b.click();return}
    if(e.key==="Delete"&&ly.sel&&ly.sel.dataset.custom!=="1"){e.preventDefault();lyPush();ly.sel.classList.toggle("ly-off");lyTools();return}   // v146: بخش پیش‌فرض حذف نمی‌شود، پنهان می‌شود (Ctrl+Z برمی‌گرداند)
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="d"&&ly.sel&&ly.sel.dataset.custom==="1"){e.preventDefault();const b=D.querySelector('[data-ly="duptext"]');if(b)b.click();return}
    if(ly.sel&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&/^Arrow/.test(e.key)){
      const st0=lyStOf(ly.sel);
      if(st0.abs){e.preventDefault();if(st0.lock)return;lyPushBurst();const step=e.shiftKey?5:(ly.snap||0.5);
        [ly.sel,...(ly.multi||[])].forEach(q=>{const st=lyStOf(q);if(!st.abs||st.lock)return;
          if(e.key==="ArrowLeft")st.x=(st.x||0)-step;else if(e.key==="ArrowRight")st.x=(st.x||0)+step;else if(e.key==="ArrowUp")st.y=(st.y||0)-step;else st.y=(st.y||0)+step;
          lyStyle(q,st)});
        lyTools();lyOverlay();return}
    }
    if(e.altKey&&ly.sel){
      const m={ArrowUp:"up",ArrowDown:"dn",ArrowRight:"prev",ArrowLeft:"next"}[e.key];
      if(m){e.preventDefault();const b=D.querySelector(`[data-ly="${m}"]`)||D.querySelector(`[data-ly="${m==="up"?"prev":m==="dn"?"next":m==="prev"?"up":"dn"}"]`);if(b)b.click()}
    }
  });
})();
/* ---------- طراح فرم‌ها (تنظیمات) ---------- */
let dz={form:"",defs:[],order:[],extras:[],xf:[],hdr:{}};
// v146: اجزای سربرگ که از تنظیمات هر فرم می‌شود نشان داد/پنهان کرد (همان شناسه‌های «چیدمان آزاد»: h:r نام سازمان و صندوق، h:c لوگو و عبارت بالا، h:l شماره و تاریخ)
const DZ_HDR=[["r","h:r","نام سازمان و نام صندوق (سمت راست سربرگ)"],["c","h:c","لوگو و عبارت بالای صفحه (وسط سربرگ)"],["l","h:l","شماره و تاریخ (سمت چپ سربرگ)"],["ln","h:line","خط ضخیم زیر سربرگ"],["ln2","h:line2","خط نازک زیر سربرگ"]];
function dzProbe(form){
  const B=sampleBuilders()[form];if(!B)return {defs:[]};
  app.sigSeen={};app.probe=true;app.curForm=form;
  try{B()}catch(e){console.warn(e)}finally{app.probe=false;app.curForm=null}
  return {defs:(app.sigSeen[form]||[])};
}
function dzLoad(form){
  dz.form=form;if(!form){dz.defs=[];dz.order=[];dz.extras=[];dz.xf=[];dz.hdr={};return}
  const pr=dzProbe(form),f=FS(),sel=(f.formSigs||{})[form];
  dz.defs=pr.defs;
  const all=pr.defs.map((l,i)=>({key:"def:"+i,label:l+" (پیش‌فرض فرم)"})).concat(sgList().map(g=>({key:"sig:"+g.id,label:g.title+(g.name?" — "+g.name:"")})));
  const keys=Array.isArray(sel)?sel:pr.defs.map((l,i)=>"def:"+i);
  dz.order=keys.map(k=>({...(all.find(a=>a.key===k)||{key:k,label:k}),on:true})).filter(o=>all.some(a=>a.key===o.key)).concat(all.filter(a=>!keys.includes(a.key)).map(a=>({...a,on:false})));
  dz.extras=((f.formExtras||{})[form]||[]).map(x=>({label:x.label,text:x.text}));
  dz.xf=((f.formFields||{})[form]||[]).map(x=>({label:x.label,src:x.src||"",text:x.text||""}));
  const hide=((((f.formLayout||{})[form]||{}).root||{}).hide)||[];dz.hdr={};DZ_HDR.forEach(([k,id])=>{dz.hdr[k]=!hide.includes(id)});
}
function dzDraw(){
  const box=$("#dzBody");if(!box)return;
  if(!dz.form){box.innerHTML=`<div class="hint">یک فرم را انتخاب کنید.</div>`;return}
  const src=xfSources(dz.form);
  box.innerHTML=`<div class="dz-sec"><h3>۰) سربرگ</h3><div class="hint">هر بخش سربرگ جدا نمایش/پنهان می‌شود؛ مثلاً می‌توانید نام و لوگو را پنهان کنید و شماره و تاریخ بماند (برای کاغذ سربرگ‌دار). جزئیات بیشتر (فقط لوگو، فقط شماره و ...) در «چیدمان آزاد».</div>
    ${DZ_HDR.map(([k,id,t])=>`<div class="wk-acts u-m-2-0"><label class="u-f1"><input type="checkbox" data-dz="hdr" data-k="${k}"${dz.hdr[k]===false?"":" checked"}> ${esc(t)}</label></div>`).join("")}</div>
    <div class="dz-sec"><h3>۱) امضاها</h3><div class="hint">تیک = در فرم چاپ شود؛ با دکمه‌های بالا و پایین ترتیب (از راست به چپ) را تعیین کنید. «پیش‌فرض فرم» همان خانه‌های اصلی خود فرم است.</div>
    ${dz.order.map((o,i)=>`<div class="wk-acts u-m-2-0"><label class="u-f1"><input type="checkbox" data-dz="on" data-i="${i}"${o.on?" checked":""}> ${esc(o.label)}</label><button class="btn" data-dz="up" data-i="${i}" title="بالا" aria-label="بالا">${ico("up")}</button><button class="btn" data-dz="dn" data-i="${i}" title="پایین" aria-label="پایین">${ico("chev-d")}</button></div>`).join("")}</div>
    <div class="dz-sec"><h3>۲) فیلدهای اضافه</h3><div class="hint">مثلاً «کد ملی» برای مساعده: عنوان را بنویسید و منبع داده را انتخاب کنید (یا «متن ثابت»). محل دقیق فیلد را در «چیدمان آزاد» تعیین کنید.</div>
    ${dz.xf.map((x,i)=>`<div class="wk-acts u-m-3-0"><input data-dz="xfl" data-i="${i}" placeholder="عنوان فیلد" maxlength="60" value="${esc(x.label)}" class="u-maxw190"><select data-dz="xfs" data-i="${i}"><option value=""${x.src?"":" selected"}>— متن ثابت —</option>${src.map(([k,t])=>`<option value="${k}"${x.src===k?" selected":""}>${esc(t)}</option>`).join("")}</select><input data-dz="xft" data-i="${i}" placeholder="متن ثابت" maxlength="200" value="${esc(x.text)}" class="u-f1"${x.src?" disabled":""}><button class="btn btn-del" data-dz="xfdel" data-i="${i}">حذف</button></div>`).join("")}
    <button class="btn" data-dz="xfadd">+ فیلد اضافه</button></div>
    <div class="dz-sec"><h3>۳) سطرهای متنی اضافه (قبل از امضاها)</h3>
    ${dz.extras.map((x,i)=>`<div class="wk-acts u-m-3-0"><input data-dz="xl" data-i="${i}" placeholder="عنوان" maxlength="60" value="${esc(x.label)}" class="u-maxw190"><input data-dz="xt" data-i="${i}" placeholder="متن" maxlength="300" value="${esc(x.text)}" class="u-f1"><button class="btn btn-del" data-dz="xdel" data-i="${i}">حذف</button></div>`).join("")}
    <button class="btn" data-dz="xadd">+ سطر اضافه</button></div>
    <div class="wk-acts u-mt14"><button class="btn btn-main" data-dz="save">ذخیرهٔ این بخش‌ها</button><button class="btn" data-dz="layout">چیدمان آزاد (ویرایشگر بصری)…</button><button class="btn" data-dz="preview">پیش‌نمایش چاپ</button><span class="sp"></span><button class="btn btn-del" data-dz="reset">بازگشت این فرم به پیش‌فرض</button></div>`;
}
function renderDesigner(){
  const c=$("#dzCard");if(!c)return;
  const sel=$("#dzForm");if(!sel.options.length)sel.innerHTML=`<option value="">— انتخاب فرم —</option>`+Object.entries(FORM_LABELS).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join("");
  $("#sgBody").innerHTML=sgList().map(g=>`<div class="wk-acts u-m-3-0" data-sgid="${esc(g.id)}"><input data-sg="title" placeholder="سمت" maxlength="60" value="${esc(g.title)}" class="u-maxw260"${g.id==="mgr"?" readonly":""}><input data-sg="name" placeholder="نام و نام خانوادگی (اختیاری)" maxlength="60" value="${esc(g.name)}" class="u-maxw240"${g.id==="mgr"?" readonly":""}>${g.id==="mgr"?`<span class="hint">مدیر سربرگ (از «سربرگ و مدیر» تغییر می‌کند)</span>`:`<button class="btn btn-del" data-dz="sgdel">حذف</button>`}</div>`).join("");
  dzDraw();
}
async function dzPut(o,okMsg){try{app.fs=await api("PUT","/api/form-settings",o);if(okMsg)showAlert(okMsg);return true}catch(e){showAlert(e.message);return false}}
// نمایش/پنهان‌بودن اجزای سربرگ را در formLayout همین فرم می‌نویسد؛ اگر تغییری نباشد null (چیدمان دست‌نخورده می‌ماند)
function dzHdrLayout(){
  const lay=JSON.parse(JSON.stringify(FS().formLayout||{})),L0=lay[dz.form],hide=(L0&&L0.root&&L0.root.hide)||[];
  let h=hide.slice();DZ_HDR.forEach(([k,id])=>{h=h.filter(x=>x!==id);if(dz.hdr[k]===false)h.push(id)});
  if(h.length===hide.length&&h.every(x=>hide.includes(x)))return null;
  if(!L0){if(!h.length)return null;lay[dz.form]={root:{order:[],hide:h,zoom:{}},grids:{},fspan:{},fhide:[],style:{},groups:[],custom:[],cols:{},labels:{},out:[],korder:{}}}
  else{L0.root=L0.root||{order:[],hide:[],zoom:{}};L0.root.hide=h}
  return lay;
}
async function dzSave(msg){
  const f=FS(),fs={...(f.formSigs||{})},fe={...(f.formExtras||{})},ff={...(f.formFields||{})},keys=dz.order.filter(o=>o.on).map(o=>o.key);
  const isDef=keys.length===dz.defs.length&&keys.every((k,j)=>k==="def:"+j);
  if(isDef)delete fs[dz.form];else fs[dz.form]=keys;
  const ex=dz.extras.filter(x=>x.label.trim()||x.text.trim());if(ex.length)fe[dz.form]=ex;else delete fe[dz.form];
  const xf=dz.xf.filter(x=>x.label.trim());if(xf.length)ff[dz.form]=xf;else delete ff[dz.form];
  const out={formSigs:fs,formExtras:fe,formFields:ff},lay=dzHdrLayout();if(lay)out.formLayout=lay;
  return dzPut(out,msg);
}
(function(){
  const C=$("#page-settings");if(!C)return;
  C.addEventListener("change",e=>{
    const t=e.target;if(t.id==="dzForm"){dzLoad(t.value);dzDraw();return}
    const i=+t.dataset.i,k=t.dataset.dz;
    if(k==="on")dz.order[i].on=t.checked;else if(k==="xfs"){dz.xf[i].src=t.value;dzDraw()}
    else if(k==="hdr"&&dz.hdr)dz.hdr[t.dataset.k]=t.checked;
  });
  C.addEventListener("input",e=>{const t=e.target,i=+t.dataset.i,k=t.dataset.dz;
    if(k==="xl")dz.extras[i].label=t.value;else if(k==="xt")dz.extras[i].text=t.value;
    else if(k==="xfl")dz.xf[i].label=t.value;else if(k==="xft")dz.xf[i].text=t.value});
  C.addEventListener("click",async e=>{
    const b=e.target.closest("[data-dz]");if(!b)return;const a=b.dataset.dz,i=+b.dataset.i;
    if(a==="up"&&i>0){[dz.order[i-1],dz.order[i]]=[dz.order[i],dz.order[i-1]];dzDraw()}
    else if(a==="dn"&&i<dz.order.length-1){[dz.order[i+1],dz.order[i]]=[dz.order[i],dz.order[i+1]];dzDraw()}
    else if(a==="xadd"){dz.extras.push({label:"",text:""});dzDraw()}
    else if(a==="xdel"){dz.extras.splice(i,1);dzDraw()}
    else if(a==="xfadd"){dz.xf.push({label:"",src:"",text:""});dzDraw()}
    else if(a==="xfdel"){dz.xf.splice(i,1);dzDraw()}
    else if(a==="preview"){if(dz.form)openFormTemplate(dz.form)}
    else if(a==="layout"){if(dz.form&&await dzSave(""))lyOpen(dz.form)}
    else if(a==="reset"){
      showConfirm("امضاها، فیلدهای اضافه، سطرهای اضافه و چیدمان آزاد این فرم به پیش‌فرض برگردد؟",async()=>{
        const f=FS(),cp=k=>{const o={...(f[k]||{})};delete o[dz.form];return o};
        if(await dzPut({formSigs:cp("formSigs"),formHidden:cp("formHidden"),formExtras:cp("formExtras"),formFields:cp("formFields"),formLayout:cp("formLayout")},"این فرم به پیش‌فرض برگشت.")){dzLoad(dz.form);dzDraw()}
      });
    }
    else if(a==="save"){if(dz.form)await dzSave("ذخیره شد؛ از این پس در چاپ اعمال می‌شود.")}
    else if(a==="sgdel"){b.closest("[data-sgid]").remove()}
    else if(a==="sgadd"){const d=document.createElement("div");d.className="wk-acts u-m-3-0";d.dataset.sgid="c"+Date.now().toString(36);d.innerHTML=`<input data-sg="title" placeholder="سمت" maxlength="60" class="u-maxw260"><input data-sg="name" placeholder="نام و نام خانوادگی (اختیاری)" maxlength="60" class="u-maxw240"><button class="btn btn-del" data-dz="sgdel">حذف</button>`;$("#sgBody").appendChild(d)}
    else if(a==="sgsave"){
      const list=[...$("#sgBody").querySelectorAll("[data-sgid]")].map(r=>({id:r.dataset.sgid,title:r.querySelector('[data-sg="title"]').value.trim(),name:r.querySelector('[data-sg="name"]').value.trim()})).filter(g=>g.id==="mgr"||g.title);
      if(await dzPut({signatories:list},"امضاکنندگان ذخیره شد.")){renderDesigner();if(dz.form){dzLoad(dz.form);dzDraw()}}
    }
  });
})();


/* ============================================================================
   v158 — ابزارهای تازهٔ «چیدمان آزاد»
   سبک‌های نام‌دار، قفل/پنهان‌کردن کل گروه، جست‌وجو و جایگزینی متن، خطوط راهنمای دستی
   (این توابع با hoisting از lyTools و هندلر کلیک ویرایشگر صدا زده می‌شوند.)
   ============================================================================ */

// ---------------------------------------------------------------- سبک‌های نام‌دار
function lyStyles(){const a=FS().formStyles;return Array.isArray(a)?a:[]}
async function lyStylesPut(list,msg){
  try{app.fs=await api("PUT","/api/form-settings",{formStyles:list});ly.styOpen=true;lyTools();if(msg)showAlert(msg)}
  catch(er){showAlert(er.message)}
}
function lyStylesUI(){
  const list=lyStyles(),has=!!ly.sel;
  return `<details class="u-mt8" data-lysty${ly.styOpen?" open":""}><summary class="lyh">سبک‌های نام‌دار (رنگ/کادر/قلم)</summary>
    <div class="hint">ظاهر المان انتخاب‌شده (کادر، پس‌زمینه، رنگ و اندازهٔ قلم، تراز…) را با یک نام ذخیره کنید و بعد روی هر المان دیگری با یک کلیک اعمال کنید.</div>
    ${list.map((s,i)=>`<div class="lyr"><span class="u-f1">${esc(s.name)}</span><button class="btn" data-ly="sty-apply" data-si="${i}"${has?"":" disabled"}>اعمال</button><button class="btn" data-ly="sty-all" data-si="${i}"${has?"":" disabled"} title="روی همان نوع المان (فیلد یا کادر) در همهٔ فرم‌ها">اعمال روی همهٔ فرم‌ها</button><button class="btn btn-del" data-ly="sty-del" data-si="${i}">حذف</button></div>`).join("")||'<div class="hint">هنوز سبکی ذخیره نشده است.</div>'}
    <div class="lyr"><input class="inp u-f1" data-styname maxlength="40" placeholder="نام سبک (مثلاً عنوان کادر آبی)"><button class="btn btn-main" data-ly="sty-save"${has?"":" disabled"}>ذخیرهٔ ظاهر المان</button></div></details>`;
}
function lyStyleAction(a,b){
  const list=JSON.parse(JSON.stringify(lyStyles()));
  if(a==="sty-save"){
    if(!ly.sel)return;
    const box=$("#lyTools"),inp=box&&box.querySelector("[data-styname]"),nm=((inp&&inp.value)||"").trim().slice(0,40);
    if(!nm){showAlert("برای سبک یک نام بنویسید.");return}
    const st=lyLookOf(lyStOf(ly.sel));
    if(!Object.keys(st).length){showAlert("این المان ظاهر خاصی (کادر، رنگ، قلم) ندارد؛ اول تنظیمش کنید.");return}
    const k=list.findIndex(s=>s.name===nm),item={name:nm,st};
    if(k>=0)list[k]=item;
    else{if(list.length>=40){showAlert("حداکثر ۴۰ سبک نام‌دار مجاز است؛ یکی را حذف کنید.");return}list.push(item)}
    lyStylesPut(list,"سبک «"+nm+"» ذخیره شد.");return;
  }
  const i=+b.dataset.si,s=list[i];if(!s)return;
  if(a==="sty-apply"){if(!ly.sel)return;lyPush();lyApplyLook(ly.sel,s.st);lyTools();lyOverlay();return}
  if(a==="sty-all"){
    if(!ly.sel)return;
    const el=ly.sel,kind=el.classList.contains("d-fl")?"field":el.classList.contains("d-card")?"card":null;
    lyPush();lyApplyLook(el,s.st);
    if(kind)lyLookToAll(kind);else{lyTools();showAlert("این سبک فقط روی همین المان اعمال شد؛ «اعمال روی همهٔ فرم‌ها» فقط برای فیلد و کادر است.")}
    return;
  }
  if(a==="sty-del"){list.splice(i,1);lyStylesPut(list,"سبک حذف شد.");return}
}

// ---------------------------------------------------------------- قفل و پنهان‌کردن کل گروه
function lyGroupLockUI(){
  const el=ly.sel;if(!el||el.dataset.grp!=="1")return"";
  const n=[...el.querySelectorAll("[data-lid]")].length;
  return `<div class="lyh">کل گروه (${faId(n)} عضو)</div>
    <div class="lyr"><button class="btn" data-ly="grp-hide">پنهان‌کردن کل گروه</button><button class="btn" data-ly="grp-show">نمایش کل گروه</button></div>
    <div class="lyr"><button class="btn" data-ly="grp-lock">قفل همهٔ اعضا</button><button class="btn" data-ly="grp-unlock">باز کردن قفل اعضا</button></div>
    <div class="lyr"><button class="btn" data-ly="grp-alllock" title="همهٔ المان‌های آزاد همین فرم قفل می‌شوند">قفل همهٔ المان‌های آزاد فرم</button></div>
    <div class="hint">پنهان‌کردن گروه همهٔ عضوهایش را پنهان می‌کند؛ عضوهای قفل‌شده با کشیدن و کلیدهای جهت جابه‌جا نمی‌شوند.</div>`;
}
function lyGroupAction(a){
  const el=ly.sel;if(!el)return;
  const mem=el.dataset.grp==="1"?[...el.querySelectorAll("[data-lid]")]:[el];
  lyPush();
  if(a==="grp-hide")el.classList.add("ly-off");
  else if(a==="grp-show"){el.classList.remove("ly-off");mem.forEach(m=>m.classList.remove("ly-off"))}
  else if(a==="grp-lock")mem.forEach(m=>{const st=lyStOf(m);st.lock=1;lyStyle(m,st)});
  else if(a==="grp-unlock")mem.forEach(m=>{const st=lyStOf(m);delete st.lock;lyStyle(m,Object.keys(st).length?st:null)});
  else if(a==="grp-alllock")lyRoot().querySelectorAll("[data-st]").forEach(m=>{const st=lyStOf(m);if(st.abs&&!st.lock){st.lock=1;lyStyle(m,st)}});
  lyTools();lyOverlay();
}

// ---------------------------------------------------------------- جست‌وجو و جایگزینی متن در فرم‌ها
function lyFindUI(){
  const last=ly.fnd&&ly.fnd.n?`<div class="hint">آخرین جایگزینی: ${faId(ly.fnd.n)} مورد</div>`:"";
  return `<details class="u-mt8" data-lyfnd${ly.fndOpen?" open":""}><summary class="lyh">جست‌وجو و جایگزینی متن در فرم‌ها</summary>
    <div class="hint">متن‌های قالب (مثل نام صندوق در نامه‌ها) و عنوان فیلدهای تغییرداده‌شده را عوض می‌کند؛ چیدمان و موقعیت‌ها دست‌نخورده می‌مانند.</div>
    <div class="lyr"><input class="inp u-f1" data-fndq maxlength="80" placeholder="عبارت فعلی"><input class="inp u-f1" data-fndr maxlength="80" placeholder="عبارت تازه (خالی = حذف)"></div>
    <div class="lyr"><button class="btn" data-ly="fnd-this">فقط این فرم</button><button class="btn btn-main" data-ly="fnd-all">همهٔ فرم‌ها</button></div>${last}</details>`;
}
async function lyFindAction(a){
  const box=$("#lyTools"),q=(((box&&box.querySelector("[data-fndq]")||{}).value)||"").trim(),r=(((box&&box.querySelector("[data-fndr]")||{}).value)||"");
  if(!q){showAlert("عبارت فعلی را بنویسید.");return}
  const onlyThis=a==="fnd-this",rep=v=>typeof v==="string"&&v.indexOf(q)>=0?v.split(q).join(r):v;
  const ft=JSON.parse(JSON.stringify(FS().formTexts||{})),lay=JSON.parse(JSON.stringify(FS().formLayout||{}));let n=0;
  Object.keys(ft).forEach(f=>{if(onlyThis&&f!==ly.form)return;const o=ft[f]||{};Object.keys(o).forEach(key=>{const w=rep(o[key]);if(w!==o[key]){o[key]=w;n++}})});
  Object.keys(lay).forEach(f=>{if(onlyThis&&f!==ly.form)return;const lb=(lay[f]||{}).labels||{};Object.keys(lb).forEach(key=>{const w=rep(lb[key]);if(w!==lb[key]){lb[key]=w;n++}})});
  if(!n){showAlert("این عبارت در متن‌های قالب پیدا نشد."+(onlyThis?"":" (فرم‌های دیگر هم بررسی شدند.)"));return}
  showConfirm(faId(n)+" مورد جایگزین شود؟ ("+(onlyThis?"همین فرم":"همهٔ فرم‌ها")+")",async()=>{
    try{app.fs=await api("PUT","/api/form-settings",{formTexts:ft,formLayout:lay});ly.fnd={n};ly.fndOpen=true;lyTools();showAlert("جایگزینی انجام شد؛ از این پس در چاپ اعمال می‌شود.")}
    catch(er){showAlert(er.message)}
  });
}

// ---------------------------------------------------------------- خطوط راهنمای دستی (خط‌کش)
function lyGuides(){
  if(!ly.glines||ly.glinesForm!==ly.form){
    ly.glinesForm=ly.form;
    const R=((FS().formLayout||{})[ly.form]||{}).root||{};
    ly.glines=(Array.isArray(R.guides)?R.guides:[]).map(x=>({o:x.o==="v"?"v":"h",p:+x.p||0}));
  }
  return ly.glines;
}
function lyGuidesDrawUser(){
  let box=$("#lyGLineBox");
  if(!box){box=document.createElement("div");box.id="lyGLineBox";document.body.appendChild(box)}
  const d=$("#lyDoc"),D=$("#lyDlg");
  if(!d||!D||D.hidden){box.innerHTML="";return}
  const dr=d.getBoundingClientRect(),k=lyZoom()*PX_MM;
  box.innerHTML=lyGuides().map((g,i)=>g.o==="h"
    ?`<i class="h" data-gli="${i}" style="left:${dr.left}px;top:${dr.top+g.p*k}px;width:${dr.width}px"></i>`
    :`<i class="v" data-gli="${i}" style="left:${dr.left+g.p*k}px;top:${dr.top}px;height:${dr.height}px"></i>`).join("");
}
function lyGuidesUI(){
  const g=lyGuides();
  return `<details class="u-mt8" data-lygd${ly.gdOpen?" open":""}><summary class="lyh">خطوط راهنما (خط‌کش)</summary>
    <div class="hint">یک خط راهنمای افقی یا عمودی اضافه کنید؛ المان آزاد هنگام کشیدن به آن می‌چسبد. خط را با ماوس/لمس جابه‌جا کنید و با «ذخیرهٔ راهنماها» برای این فرم نگه دارید. Alt هنگام کشیدن چسبیدن را خاموش می‌کند.</div>
    ${g.map((x,i)=>`<div class="lyr"><span class="u-f1">${x.o==="h"?"افقی":"عمودی"} — ${faId(Math.round(x.p*10)/10)} میلی‌متر</span><button class="btn btn-del" data-ly="gd-del" data-gi="${i}">حذف</button></div>`).join("")}
    <div class="lyr"><button class="btn" data-ly="gd-add-h">＋ افقی</button><button class="btn" data-ly="gd-add-v">＋ عمودی</button>${g.length?`<button class="btn" data-ly="gd-clear">پاک‌کردن همه</button>`:""}<button class="btn btn-main" data-ly="gd-save">ذخیرهٔ راهنماها</button></div></details>`;
}
function lyGuideAction(a,b){
  const g=lyGuides();
  if(a==="gd-add-h"||a==="gd-add-v"){
    const d=lyRoot(),k=lyZoom()*PX_MM;let p=20;
    if(d&&ly.sel){const dr=d.getBoundingClientRect(),r=ly.sel.getBoundingClientRect();p=a==="gd-add-h"?(r.top-dr.top)/k:(r.left-dr.left)/k}
    g.push({o:a==="gd-add-h"?"h":"v",p:Math.max(0,Math.round(p*10)/10)});ly.gdOpen=true;lyGuidesDrawUser();lyTools();return;
  }
  if(a==="gd-del"){g.splice(+b.dataset.gi,1);lyGuidesDrawUser();lyTools();return}
  if(a==="gd-clear"){g.length=0;lyGuidesDrawUser();lyTools();return}
  if(a==="gd-save"){
    const lay=JSON.parse(JSON.stringify(FS().formLayout||{}));
    const L=lay[ly.form]||(lay[ly.form]={root:{order:[],hide:[],zoom:{}},grids:{},fspan:{},fhide:[],style:{},groups:[],custom:[],cols:{},labels:{},out:[],korder:{}});
    L.root=L.root||{order:[],hide:[],zoom:{}};
    L.root.guides=g.slice(0,40).map(x=>({o:x.o,p:x.p}));
    api("PUT","/api/form-settings",{formLayout:lay}).then(fs=>{app.fs=fs;showAlert("خطوط راهنمای این فرم ذخیره شد.")}).catch(er=>showAlert(er.message));
  }
}
// کشیدن خط راهنما (در فاز capture گرفته می‌شود تا جابه‌جایی المان شروع نشود)
(function(){
  document.addEventListener("pointerdown",e=>{
    const h=e.target&&e.target.closest&&e.target.closest("#lyGLineBox i[data-gli]");if(!h)return;
    const d=lyRoot(),g=lyGuides()[+h.dataset.gli];if(!d||!g)return;
    const dr=d.getBoundingClientRect(),k=lyZoom()*PX_MM,max=g.o==="h"?dr.height/k:dr.width/k;
    const mv=ev=>{const p=(g.o==="h"?(ev.clientY-dr.top):(ev.clientX-dr.left))/k;g.p=Math.max(0,Math.min(max,Math.round(p*10)/10));lyGuidesDrawUser()};
    const up=()=>{document.removeEventListener("pointermove",mv);document.removeEventListener("pointerup",up);lyTools()};
    document.addEventListener("pointermove",mv);document.addEventListener("pointerup",up);
    e.preventDefault();e.stopPropagation();
  },true);
  document.addEventListener("toggle",e=>{
    const d=e.target&&e.target.dataset;if(!d)return;
    if(d.lysty!==undefined)ly.styOpen=e.target.open;
    else if(d.lyfnd!==undefined)ly.fndOpen=e.target.open;
    else if(d.lygd!==undefined)ly.gdOpen=e.target.open;
  },true);
  document.addEventListener("scroll",()=>{const D=$("#lyDlg");if(D&&!D.hidden)lyGuidesDrawUser()},true);
})();
