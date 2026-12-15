import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, signInAnonymously, EmailAuthProvider, linkWithCredential } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore, collection, addDoc, query, where, orderBy, onSnapshot, doc, updateDoc, deleteDoc, setDoc, serverTimestamp, runTransaction, limit, startAfter, getDocs } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// Add the public web app configuration from your NEW tcopy Firebase project.
const firebaseConfig = {
  apiKey: "AIzaSyBbNib5kqrEzbWEiypAAN9RuxQhWUYhVeI",
  authDomain: "tcopy-12865.firebaseapp.com",
  projectId: "tcopy-12865",
  storageBucket: "tcopy-12865.firebasestorage.app",
  messagingSenderId: "372989345291",
  appId: "1:372989345291:web:e5802b8ff3a65ba54b910e"
};
const configured = Object.values(firebaseConfig).every(v => v && !v.startsWith("YOUR_"));
// Firebase AI Logic is initialized directly; App Check is not initialized in this client.
const $ = id => document.getElementById(id);
const L = "en-BD", DAY = 86400000;
let app, auth, db, user = null, isAdmin = false, adminModeOn = false, stopAdminControl = null, adminModeBusy = false, stopFeed = null, clips = [], view = "day", qText = "", filterVisibility = "all", selectedTag = "", editing = null, expanded = {}, collapsed = {}, fresh = null, lastDeleted = null, toastTimer = 0, draftTimer = 0, autoTagModelPromise = null, autoTagSetupNotified = false;
let feedStreams=[],feedHasMore=false,feedLoadingMore=false,feedVersion=0;
const FEED_PAGE_SIZE=20;
const fmtDay = new Intl.DateTimeFormat(L,{weekday:"long"}), fmtShort = new Intl.DateTimeFormat(L,{weekday:"short"}), fmtTime = new Intl.DateTimeFormat(L,{hour:"numeric",minute:"2-digit"}), fmtDM = new Intl.DateTimeFormat(L,{day:"numeric",month:"long"}), fmtDMY = new Intl.DateTimeFormat(L,{day:"numeric",month:"long",year:"numeric"}), fmtMY = new Intl.DateTimeFormat(L,{month:"long",year:"numeric"});
const safe = s => String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function updateAccountIdentity(u){
 const button=$("account"),avatar=button?.querySelector(".avatar"),label=$("accountLabel");
 if(!button||!avatar||!label)return;
 const guest=!u||u.isAnonymous,mainAdmin=!!u&&!guest&&u.uid===MAIN_ADMIN_UID;
 button.classList.toggle("is-guest",guest);
 button.classList.toggle("is-account",!guest);
 button.classList.toggle("is-main-admin",mainAdmin);
 button.dataset.identity=guest?"guest":mainAdmin?"admin":"account";
 button.dataset.state=guest?"guest":mainAdmin?"main-admin":"signed-in";
 const displayName=String(u?.displayName||"").trim(),email=String(u?.email||"").trim();
 const initials=(displayName||email.split("@")[0]||"U").split(/[\s._-]+/).filter(Boolean).slice(0,2).map(part=>part[0]).join("").toUpperCase();
 avatar.replaceChildren();
 if(!guest&&u?.photoURL){const photo=document.createElement("img");photo.src=u.photoURL;photo.alt="";photo.referrerPolicy="no-referrer";avatar.append(photo)}
 else avatar.textContent=guest?"G":initials;
 label.textContent=guest?"Guest":mainAdmin?"Admin account":"Account";
 const state=guest?"Guest mode":mainAdmin?"Main Admin account":"Signed-in account";
 button.setAttribute("aria-label",state+" · "+(guest?"Tap to sign in":"Tap to sign out"));
 button.title=guest?"Guest mode · Sign in for private notes":mainAdmin?"Main Admin account · Sign out":"Signed in · Sign out";
}
function setSync(state,message){const label=message||({ok:"All caught up",busy:"Syncing…",off:"You’re offline"}[state]||"Connecting…");$("dot").className="dot"+(state==="ok"?"": " "+state);$("st").textContent=label;const sideDot=$("sideDot"),sideStatus=$("sideStatus");if(sideDot)sideDot.className=$("dot").className;if(sideStatus)sideStatus.textContent=label}
function toast(message,action){const el=$("toast");el.replaceChildren(document.createTextNode(message));if(action){const b=document.createElement("button");b.textContent=action.label;b.onclick=()=>{action.run();el.className="toast"};el.append(b)}el.className="toast on";clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.className="toast",action?5000:1900)}
function dateGroup(ms){const d=new Date(ms),now=new Date(),start=new Date(now.getFullYear(),now.getMonth(),now.getDate()),day=new Date(d.getFullYear(),d.getMonth(),d.getDate());if(view==="day"){const diff=Math.round((start-day)/DAY);if(diff===0)return {key:"today",label:"Today",sub:""};if(diff===1)return {key:"yesterday",label:"Yesterday",sub:""};return {key:"earlier",label:"Earlier",sub:""}}if(view==="week"){const sat=x=>{const z=new Date(x.getFullYear(),x.getMonth(),x.getDate());z.setDate(z.getDate()-((z.getDay()+1)%7));return z};const a=sat(d),b=sat(now),diff=Math.round((b-a)/(7*DAY)),end=new Date(a);end.setDate(end.getDate()+6);const range=fmtDM.format(a)+" – "+fmtDM.format(end);return {key:a.getTime(),label:diff===0?"This week":diff===1?"Last week":range,sub:diff<2?range:""}}const key=d.getFullYear()*12+d.getMonth(),diff=now.getFullYear()*12+now.getMonth()-key;return {key,label:fmtMY.format(d),sub:diff===0?"This month":diff===1?"Last month":""}}
function setReaderToolbarIcon(id,name,title){const el=$(id);if(!el)return;el.replaceChildren();el.insertAdjacentHTML("afterbegin",uiIcon(name));el.classList.add("has-reader-icon");if(title){el.title=title;el.setAttribute("aria-label",title);}}
function setupReaderToolbarIcons(){const map={readerPin:'pin',readerEdit:'edit',readerCancelEdit:'x',readerDelete:'trash',readerCopy:'copy',readerFocus:'focus',readerClose:'x'};for(const [id,name] of Object.entries(map)){const el=$(id);if(el)setReaderToolbarIcon(id,name,el.title||el.getAttribute("aria-label")||name);}}
function uiIcon(name){const p={minus:'<path d="M5 12h14"/>',plus:'<path d="M12 5v14M5 12h14"/>',focus:'<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M9 9h6v6H9z"/>',copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',edit:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',trash:'<path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/>',pin:'<path d="m16 3 5 5-4 1-4 4-1 5-2-2-2-2-2-2 5-1 4-4Z"/><path d="m9 15-5 6"/>',book:'<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22Z"/><path d="M4 5.5V22m4-15h8"/>',check:'<path d="m5 12 4 4L19 6"/>',x:'<path d="m18 6-12 12M6 6l12 12"/>',globe:'<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z"/>',lock:'<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'};return '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+(p[name]||p.copy)+'</svg>';}
setupReaderToolbarIcons();if($("readerClose"))$("readerClose").onclick=closeReader;
function normalizeWebUrl(value){let raw=String(value||"").trim();if(!raw)return "";if(!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw))raw="https://"+raw;return raw}
function safeHref(value){try{const url=new URL(normalizeWebUrl(value));return ["http:","https:","mailto:","tel:"].includes(url.protocol)?url.href:""}catch{return ""}}
function renderCodeText(value){return safe(value).replace(/\./g,".&#8203;")}
function trimUrlPunctuation(raw){const match=raw.match(/[.,;:!?)\]}]+$/);return match?{url:raw.slice(0,-match[0].length),tail:match[0]}:{url:raw,tail:""}}
const WEB_LINK_PATTERN=/(?<![\w@])(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|org|net|edu|gov|mil|int|io|ai|app|dev|co|me|info|biz|xyz|online|site|tech|store|blog|tv|bd|uk|us|ca|au|nz|in|pk|lk|jp|kr|cn|hk|sg|my|id|th|vn|de|fr|es|it|nl|be|ch|at|se|no|dk|fi|is|ie|pt|gr|pl|cz|sk|hu|ro|bg|ua|ru|br|mx|ar|za|ng|ke|gh|eg|sa|ae|tr|il|ir|museum|travel|design|cloud|world|life|live|news|agency|digital|solutions|space|website|email|systems|services|finance|games|media|social|network|global|group|center|community|academy|education|foundation|international|photography|art|wiki|one|link|click|page|rest|sh|fm|gg|ly|to|shop|mobi|name|pro|work|zone|today|company|technology|expert|support|press|plus|run|fun|icu|top|vip|wtf)(?![a-z0-9-])(?:\/[^\s<>"']*)?/gi;
function renderInline(source){
 const tokens=[];
 const hold=html=>{const key="@@TCOPYTOKEN"+tokens.length+"@@";tokens.push(html);return key};
 let text=String(source);
 // Preserve only known, harmless inline formatting tags from legacy notes.
 text=text.replace(/<(strong|b|em|i|u|ins|del|s|strike|code)>([\s\S]*?)<\/\1>/gi,(_,tag,inner)=>{
  const normalized=tag.toLowerCase()==="ins"?"u":tag.toLowerCase()==="strike"?"del":tag.toLowerCase();
  return hold("<"+normalized+">"+(normalized==="code"?safe(inner):renderInline(inner))+"</"+normalized+">");
 });
 // Browsers may serialize execCommand formatting as styled spans instead of semantic tags.
 text=text.replace(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi,(all,attrs,inner)=>{
  const style=(attrs.match(/style\s*=\s*["']([^"']*)["']/i)||[])[1]||"";
  const rules=style.toLowerCase();
  if(!/(font-weight\s*:\s*(?:bold|[6-9]00)|font-style\s*:\s*italic|text-decoration(?:-line)?\s*:[^;]*(?:underline|line-through))/i.test(rules))return all;
  let value=renderInline(inner);
  if(/text-decoration(?:-line)?\s*:[^;]*underline/i.test(rules))value="<u>"+value+"</u>";
  if(/text-decoration(?:-line)?\s*:[^;]*line-through/i.test(rules))value="<del>"+value+"</del>";
  if(/font-style\s*:\s*italic/i.test(rules))value="<em>"+value+"</em>";
  if(/font-weight\s*:\s*(?:bold|[6-9]00)/i.test(rules))value="<strong>"+value+"</strong>";
  return hold(value);
 });
 text=text.replace(/<br\s*\/?\s*>/gi,"\n");
 text=text.replace(/\x60([^\x60\n]+)\x60/g,(_,code)=>hold("<code>"+safe(code).replace(/\./g,".&#8203;")+"</code>"));
 text=text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,(all,label,url)=>{const href=safeHref(url);return href?hold('<a href="'+safe(href)+'" target="_blank" rel="noopener noreferrer">'+renderInline(label)+'</a>'):all});
 text=text.replace(WEB_LINK_PATTERN,raw=>{const part=trimUrlPunctuation(raw),href=safeHref(part.url);return href?hold('<a href="'+safe(href)+'" target="_blank" rel="noopener noreferrer">'+safe(part.url)+'</a>'+safe(part.tail)):raw});
 text=text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,email=>hold('<a href="mailto:'+safe(email)+'">'+safe(email)+'</a>'));
 text=text.replace(/(?<![\w])(?:\+?\d[\d\s().-]{6,}\d)(?!\w)/g,phone=>{const digits=phone.replace(/\D/g,"");return digits.length>=9&&digits.length<=15?hold('<a href="tel:'+safe(phone.replace(/[^\d+]/g,""))+'">'+safe(phone)+'</a>'):phone});
 // Resolve nested bold/italic boundaries before general emphasis rules.
 // Handles editor output such as **Bold *italic*** and *Italic **bold***.
 text=text.replace(/(?<!\*)\*\*([^*\n]+?)\s+\*([^*\n]+?)\*\*\*(?!\*)/g,(_,outer,inner)=>hold("<strong>"+renderInline(outer+" ")+"<em>"+renderInline(inner)+"</em></strong>"));
 text=text.replace(/(?<!\*)\*([^*\n]+?)\s+\*\*([^*\n]+?)\*\*\*(?!\*)/g,(_,outer,inner)=>hold("<em>"+renderInline(outer+" ")+"<strong>"+renderInline(inner)+"</strong></em>"));
 // Markdown emphasis is parsed recursively so mixed/nested styles remain intact.
 text=text.replace(/(?<!\*)\*\*\*([^\n]+?)\*\*\*(?!\*)/g,(_,value)=>hold("<strong><em>"+renderInline(value)+"</em></strong>"));
 text=text.replace(/(?<!_)___([^\n]+?)___(?!_)/g,(_,value)=>hold("<strong><em>"+renderInline(value)+"</em></strong>"));
 text=text.replace(/(?<!\*)\*\*([^\n]+?)\*\*(?!\*)/g,(_,value)=>hold("<strong>"+renderInline(value)+"</strong>"));
 text=text.replace(/__([^\n]+?)__/g,(_,value)=>hold("<strong>"+renderInline(value)+"</strong>"));
 text=text.replace(/~~([^\n]+?)~~/g,(_,value)=>hold("<del>"+renderInline(value)+"</del>"));
 text=text.replace(/\+\+([^+\n]+?)\+\+/g,(_,value)=>hold("<u>"+renderInline(value)+"</u>"));
 text=text.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g,(_,value)=>hold("<em>"+renderInline(value)+"</em>"));
 text=text.replace(/(?<!_)_([^_\n]+)_(?!_)/g,(_,value)=>hold("<em>"+renderInline(value)+"</em>"));
 text=safe(text);
 return text.replace(/@@TCOPYTOKEN(\d+)@@/g,(_,index)=>tokens[Number(index)]||"");
}
function youtubeId(url){try{const u=new URL(url);if(u.hostname==="youtu.be")return u.pathname.slice(1).split("/")[0];if(/(^|\.)youtube\.com$/i.test(u.hostname)){if(u.pathname==="/watch")return u.searchParams.get("v")||"";const m=u.pathname.match(/^\/(?:embed|shorts)\/([^/?]+)/);return m?m[1]:""}}catch{}return ""}
function renderLinkCard(url){
 const id=youtubeId(url),label=id?"YouTube video":"Open website",host=(()=>{try{return new URL(url).hostname.replace(/^www\./,"")}catch{return "External link"}})();
 const preview=id?'<img class="reader-link-thumb" src="https://i.ytimg.com/vi/'+safe(id)+'/hqdefault.jpg" alt="" loading="lazy">':'<span class="reader-link-icon" aria-hidden="true">↗</span>';
 return '<a class="reader-link-card'+(id?' is-video':'')+'" href="'+safe(url)+'" target="_blank" rel="noopener noreferrer">'+preview+'<span class="reader-link-info"><strong>'+label+'</strong><small>'+safe(host)+'</small></span><span class="reader-link-open" aria-hidden="true">↗</span></a>';
}
function renderRichText(source){
 const lines=String(source).replace(/\r\n?/g,"\n").split("\n"),out=[];
 let paragraph=[],listItems=[],quote=[];
 const flushParagraph=()=>{if(paragraph.length){out.push('<p>'+paragraph.map(renderInline).join("<br>")+'</p>');paragraph=[]}};
 const flushList=()=>{
  if(!listItems.length)return;
  const root={children:[]},parents=[root];
  for(const item of listItems){
   const depth=Math.min(item.depth,6);
   parents.length=Math.min(parents.length,depth+1);
   const parent=parents[depth]||root;
   let list=parent.children[parent.children.length-1];
   if(!list||list.type!==item.type){list={type:item.type,start:item.number||1,items:[]};parent.children.push(list)}
   const li={content:item.content,number:item.number||null,children:[]};
   list.items.push(li);parents[depth+1]=li;
  }
  const renderLists=node=>node.children.map(list=>{
   const tag=list.type,attr=tag==="ol"&&list.start!==1?' start="'+list.start+'"':"";
   return "<"+tag+attr+">"+list.items.map((item,index)=>{
    const expected=list.start+index,value=item.number&&item.number!==expected?' value="'+item.number+'"':"";
    return "<li"+value+">"+item.content+renderLists(item)+"</li>";
   }).join("")+"</"+tag+">";
  }).join("");
  out.push(renderLists(root));listItems=[];
 };
 const flushQuote=()=>{if(quote.length){out.push("<blockquote>"+quote.map(line=>"<p>"+renderInline(line)+"</p>").join("")+"</blockquote>");quote=[]}};
 for(let i=0;i<lines.length;i++){
  const line=lines[i],trim=line.trim();
  if(!trim){flushParagraph();flushList();flushQuote();continue}
  if(/^(?:~~~|\x60{3})/.test(trim)){flushParagraph();flushList();flushQuote();const code=[];i++;while(i<lines.length&&!/^(?:~~~|\x60{3})/.test(lines[i].trim()))code.push(lines[i++]);out.push('<pre class="reader-rich-code"><code>'+renderCodeText(code.join("\n"))+'</code></pre>');continue}
  if(/^\|.*\|$/.test(trim)&&i+1<lines.length&&/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(lines[i+1].trim())){
   flushParagraph();flushList();flushQuote();
   const cells=row=>row.trim().replace(/^\|/,"").replace(/\|$/,"").split(/(?<!\\)\|/).map(x=>x.trim().replace(/\\\|/g,"|"));
   const headers=cells(trim);i+=2;const rows=[];
   while(i<lines.length&&/^\|.*\|$/.test(lines[i].trim()))rows.push(cells(lines[i++]));
   i--;
   out.push('<div class="reader-table-wrap"><table class="reader-rich-table"><thead><tr>'+headers.map(x=>"<th>"+renderInline(x)+"</th>").join("")+'</tr></thead><tbody>'+rows.map(row=>"<tr>"+headers.map((_,n)=>"<td>"+renderInline(row[n]||"")+"</td>").join("")+"</tr>").join("")+'</tbody></table></div>');
   continue;
  }
  if(/^(?:-{3,}|_{3,}|\*{3,})$/.test(trim)){flushParagraph();flushList();flushQuote();out.push("<hr>");continue}
  const heading=trim.match(/^(#{1,6})\s+(.+)$/);
  if(heading){flushParagraph();flushList();flushQuote();const level=heading[1].length;out.push("<h"+level+">"+renderInline(heading[2])+"</h"+level+">");continue}
  const quoteMatch=trim.match(/^>\s?(.*)$/);
  if(quoteMatch){flushParagraph();flushList();quote.push(quoteMatch[1]);continue}else flushQuote();
  const checklist=line.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.+)$/);
  const bullet=line.match(/^(\s*)[-*+]\s+(.+)$/);
  const ordered=line.match(/^(\s*)(\d+)[.)]\s+(.+)$/);
  if(checklist||bullet||ordered){
   flushParagraph();flushQuote();
   const indent=(checklist||bullet||ordered)[1].replace(/\t/g,"  ").length;
   const depth=Math.floor(indent/2);
   const type=ordered?"ol":"ul";
   const content=checklist?'<label class="reader-check-item"><input type="checkbox" disabled '+(checklist[2].toLowerCase()==="x"?"checked":"")+'><span>'+renderInline(checklist[3])+'</span></label>':renderInline((bullet||ordered)[ordered?3:2]);
   listItems.push({depth,type,content,number:ordered?(Number(ordered[2])||1):null});
   continue;
  }
  flushList();
  paragraph.push(line);
 }
 flushParagraph();flushList();flushQuote();return out.join("");
}
function escapeLinks(s){let last=0,out="",match;const source=String(s),pattern=new RegExp(WEB_LINK_PATTERN.source,WEB_LINK_PATTERN.flags);while((match=pattern.exec(source))!==null){out+=safe(source.slice(last,match.index));const part=trimUrlPunctuation(match[0]),href=safeHref(part.url);out+=href?'<a href="'+safe(href)+'" target="_blank" rel="noopener noreferrer">'+safe(part.url)+'</a>'+safe(part.tail):safe(match[0]);last=match.index+match[0].length}return out+safe(source.slice(last))}
function isCode(s){const value=String(s);if(/(?:\*\*|__|~~|\+\+|(?<!\*)\*[^*\n]+\*(?!\*)|(?<!_)_[^_\n]+_(?!_)|\x60|<(?:u|ins|strong|em|b|i|del|s|strike)\b|<span\b[^>]*\bstyle\b|^#{1,6}\s|^[-*+]\s|^\d+[.)]\s|^>|^\|.*\|$|^(?:-{3,}|_{3,}|\*{3,})$|^(?:~~~|\x60{3}))/im.test(value))return false;return /\n/.test(value)&&/^(?:git|npm|cd|sudo|pip|const|let|var|function|import)\b/m.test(value)}
function isLong(s){return s.length>260||s.split("\n").length>6}
function find(id){return clips.find(c=>c.id===id)}
function canManageNote(c){if(!c||!user||user.isAnonymous)return false;if(isAdmin)return adminModeOn;return c.ownerUid===user.uid}
const searchTextCache=new WeakMap();
function searchableText(c){let value=searchTextCache.get(c);if(value===undefined){value=c.text.toLowerCase();searchTextCache.set(c,value)}return value}
function normalizeTags(value){const raw=Array.isArray(value)?value:String(value||"").split(",");const seen=new Set();return raw.map(x=>String(x).trim().replace(/\s+/g," ").toLowerCase()).filter(x=>x&&x.length<=24&&!seen.has(x)&&seen.add(x)).slice(0,8)}
function renderFilterControls(){const counts={all:clips.length,public:clips.filter(c=>c.visibility==="public").length,private:clips.filter(c=>c.visibility!=="public").length};document.querySelectorAll("[data-scope]").forEach(b=>{const active=b.dataset.scope===filterVisibility;b.setAttribute("aria-pressed",String(active));const count=$(b.dataset.scope+"Count");if(count)count.textContent=String(counts[b.dataset.scope]||0)});const guest=!!user?.isAnonymous;document.querySelectorAll('[data-scope="private"]').forEach(b=>{b.title=guest?"Sign in to view your Private notes":"Show Private notes"})}
function renderTagFilters(){const counts=new Map();clips.forEach(c=>normalizeTags(c.tags).forEach(t=>counts.set(t,(counts.get(t)||0)+1)));const entries=[...counts.entries()].sort((a,b)=>a[0].localeCompare(b[0]));const markup=entries.length?entries.map(([tag,n])=>'<button type="button" class="side-tag'+(selectedTag===tag?' is-active':'')+'" data-tag="'+safe(tag)+'" aria-pressed="'+String(selectedTag===tag)+'"><span class="tag-hash">#</span><span class="tag-name">'+safe(tag)+'</span><span class="tag-count">'+n+'</span></button>').join(""):'<span class="tag-empty">No tags yet</span>';if($("tagList"))$("tagList").innerHTML=markup;if($("mobileTagList"))$("mobileTagList").innerHTML=entries.map(([tag])=>'<button type="button" class="mobile-tag'+(selectedTag===tag?' is-active':'')+'" data-tag="'+safe(tag)+'" aria-pressed="'+String(selectedTag===tag)+'">#'+safe(tag)+'</button>').join("")}
function draw(){renderFilterControls();renderTagFilters();const queryText=qText.trim().toLowerCase(),arr=clips.filter(c=>(filterVisibility==="all"||(filterVisibility==="public"?c.visibility==="public":c.visibility!=="public"))&&(!selectedTag||normalizeTags(c.tags).includes(selectedTag))&&(!queryText||searchableText(c).includes(queryText)));let html="";const count=$("count");if(count)count.textContent=clips.length?(arr.length+" of "+clips.length):"";if(!arr.length){const filtered=!!queryText||filterVisibility!=="all"||!!selectedTag;html='<div class="empty">'+(filtered?"No matching notes":"Nothing saved yet")+'</div><div class="subempty">'+(filtered?"Try another filter or search term.":"Paste something above to get started.")+'</div>'}else{const groups=[],map=new Map(),pins=arr.filter(c=>c.pinned).sort((a,b)=>b.createdMs-a.createdMs);if(pins.length)groups.push({id:"pinned",label:"Pinned",sub:"",items:pins,pinned:true});for(const c of arr.filter(c=>!c.pinned).sort((a,b)=>b.createdMs-a.createdMs)){const g=dateGroup(c.createdMs),id=view+":"+g.key;if(!map.has(id)){const x={id,label:g.label,sub:g.sub,items:[]};map.set(id,x);groups.push(x)}map.get(id).items.push(c)}groups.forEach((g,i)=>{const closed=collapsed[g.id]!==undefined?collapsed[g.id]:(!g.pinned&&!queryText&&i>=4);html+='<section class="grp"><button class="gh" data-group="'+safe(g.id)+'" aria-expanded="'+(!closed)+'"><span class="chev"></span><b>'+safe(g.label)+'</b>'+(g.sub?'<small>'+safe(g.sub)+'</small>':'')+'<span class="n">'+g.items.length+'</span></button>';if(!closed)html+='<div class="cards">'+g.items.map(renderClip).join("")+'</div>';html+="</section>"})}if(!configured)html+='<p class="foot">Setup needed: add your Firebase web app config to enable sign-in and cloud sync.</p>';if(feedHasMore)html+='<button type="button" class="load-more-notes" data-load-more '+(feedLoadingMore?'disabled':'')+' aria-label="Load older notes">'+(feedLoadingMore?'Loading older notes…':'Load older notes')+'</button>'; $("list").innerHTML=html;fresh=null;if(editing){const ta=document.querySelector("[data-edit]"),c=find(editing);if(ta&&c){ta.value=c.text;const tags=document.querySelector("[data-edit-tags]");if(tags)tags.value=normalizeTags(c.tags).join(", ");grow(ta);ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length)}}}
function getNoteColor(tags){
  const categories=[
    {test:/(music|song|songs|playlist|album|artist|গান|সঙ্গীত|মিউজিক)/i,color:"#6D83B5",name:"Music"},
    {test:/(work|task|project|office|job|কাজ|প্রজেক্ট|অফিস)/i,color:"#56856B",name:"Work"},
    {test:/(study|class|exam|book|learn|পড়া|পড়া|পরীক্ষা|শিক্ষা|বই)/i,color:"#9876AE",name:"Study"},
    {test:/(idea|creative|inspiration|concept|আইডিয়া|আইডিয়া|ধারণা|সৃজনশীল)/i,color:"#B77D3F",name:"Ideas"},
    {test:/(personal|diary|journal|memory|ব্যক্তিগত|ডায়েরি|ডায়েরি|স্মৃতি)/i,color:"#B56F70",name:"Personal"}
  ];
  for(const tag of tags){const category=categories.find(item=>item.test.test(tag));if(category)return category}
  if(!tags.length)return {color:"#A69B88",name:"Uncategorized"};
  const palette=["#6D83B5","#56856B","#9876AE","#B77D3F","#B56F70","#4F9295"];
  let hash=0;for(let i=0;i<tags[0].length;i++)hash=(hash*31+tags[0].charCodeAt(i))|0;
  return {color:palette[Math.abs(hash)%palette.length],name:tags[0]};
}
function renderClip(c){
 const ed=editing===c.id,long=isLong(c.text),url=c.text.match(/https?:\/\/[^\s<>"]+/i),domain=url?(()=>{try{return new URL(url[0]).hostname.replace(/^www\./,"")}catch{return ""}})():"",type=isCode(c.text)?"Snippet":url?"Link":"Note",owned=!!user&&!user.isAnonymous&&c.ownerUid===user.uid,canManage=canManageNote(c),visibility=c.visibility==="public"?"Public":"Private",tags=normalizeTags(c.tags);
 let body;
 if(ed)body='<textarea class="edit" data-edit rows="3" aria-label="Edit note"></textarea><input class="edit-tags" data-edit-tags type="text" maxlength="240" aria-label="Edit note tags" placeholder="Tags · comma separated">';
 else if(isCode(c.text))body='<pre class="txt code'+(long?' clamp':'')+'">'+renderCodeText(c.text)+'</pre>';
 else body=(url?'<div class="link-preview"><span class="link-mark" aria-hidden="true">'+uiIcon("globe")+'</span><span class="link-domain">'+safe(domain)+'</span></div>':'')+'<p class="txt'+(url?' link-text':'')+(long?' clamp':'')+'">'+escapeLinks(c.text)+'</p>';
 const tagMarkup=ed?"":(tags.length?'<div class="clip-tags">'+tags.map(t=>'<button type="button" class="clip-tag" data-tag="'+safe(t)+'">#'+safe(t)+'</button>').join("")+'</div>':"");
 const actions=ed?'<button class="mb" data-action="cancel">'+uiIcon("x")+'<span>Cancel</span></button><button class="mb copy" data-action="confirm">'+uiIcon("check")+'<span>Save edit</span></button>':'<button class="mb copy" data-action="copy" aria-label="Copy note">'+uiIcon("copy")+'<span>Copy</span></button>';
 return '<article class="clip'+(c.pinned?' pinned':'')+(c.id===fresh?' new':'')+'" data-id="'+safe(c.id)+'"><div class="clip-meta-line"><span class="clip-kind">'+type+'</span><span>·</span><span class="clip-time">'+fmtShort.format(c.createdMs)+' '+fmtTime.format(c.createdMs)+'</span><span class="visibility-tag '+(visibility==="Public"?"is-public":"is-private")+'" aria-label="'+visibility+' note" title="'+visibility+' note">'+uiIcon(visibility==="Public"?"globe":"lock")+'</span>'+(c.updatedAt?'<span class="edited-mark" title="Edited" aria-label="Edited">E</span>':'')+'</div>'+body+tagMarkup+'<div class="card-foot"><div class="tools">'+actions+'</div></div></article>';
}
/* Inline long-note expansion; keep the feed compact without hiding note content. */
let readerNoteId=null,pendingDeleteId=null,readerEditMode=false,readerFocusMode=false,readerSaveTimer=0,editorSelectionRange=null;
const readerSizesByNote=new Map();
function openReader(c){if(!c||editing)return;clearTimeout(readerSaveTimer);readerEditMode=false;readerFocusMode=false;lastReaderScrollTop=0;const reader=$("reader");reader.classList.remove("reader-focus","reader-keyboard-open","reader-toolbar-hidden","reader-editing");setReaderToolbarIcon("readerFocus","focus","Focus mode");$("readerFocus").hidden=false;$("readerFocus").setAttribute("aria-pressed","false");$("readerEdit").disabled=false;$("readerCancelEdit").disabled=false;setReaderToolbarIcon("readerEdit","edit","Edit note");$("readerEdit").classList.remove("reader-save-action");$("readerCancelEdit").textContent="Cancel";$("readerCancelEdit").hidden=true;$("readerCopy").hidden=false;$("readerSaveStatus").hidden=true;readerNoteId=c.id;const firstLine=c.text.split("\n").find(line=>line.trim())||"Full note";$("readerTitle").innerHTML=renderInline(firstLine.length>64?firstLine.slice(0,61)+"…":firstLine);const body=$("readerBody");const codeNote=isCode(c.text)||/<pre\b/i.test(c.richContent||"");const content=document.createElement("div");content.className="reader-content";content.innerHTML=c.richContent?sanitizeRichHtml(c.richContent):(codeNote?renderCodeText(c.text):renderRichText(c.text));body.replaceChildren(content);body.scrollTop=0;body.classList.toggle("code",codeNote);const noteLength=c.text.length;const noteLines=c.text.split("\n").length;const longestLine=Math.max(...c.text.split("\n").map(line=>line.length));reader.classList.remove("reader-xs","reader-compact","reader-medium","reader-large","reader-full");const readerSizeClass=noteLength<90&&noteLines<3&&longestLine<75?"reader-xs":noteLength<260&&noteLines<6&&longestLine<100?"reader-compact":noteLength<1100&&noteLines<22?"reader-medium":noteLength<3200&&noteLines<55?"reader-large":"reader-full";reader.classList.add(readerSizeClass);const savedReaderSize=readerSizesByNote.get(c.id);if(savedReaderSize){reader.style.setProperty("--reader-user-width",savedReaderSize.width+"px");reader.style.setProperty("--reader-user-height",savedReaderSize.height+"px")}else{reader.style.removeProperty("--reader-user-width");reader.style.removeProperty("--reader-user-height")}body.style.setProperty("--reader-size",window.matchMedia("(max-width:720px)").matches?"16px":"18px");const canManage=canManageNote(c),canEditAll=canManage;const pin=$("readerPin"),edit=$("readerEdit"),del=$("readerDelete");pin.hidden=!canManage;setReaderToolbarIcon("readerPin","pin",c.pinned?"Unpin note":"Pin note");pin.setAttribute("aria-pressed",String(!!c.pinned));edit.hidden=!canEditAll;if(del)del.hidden=!canManage;if(!reader.open)reader.showModal();const readerCloseButton=$("readerClose");if(readerCloseButton){readerCloseButton.hidden=false;requestAnimationFrame(positionReaderClose)}if(window.visualViewport)document.documentElement.style.setProperty("--tcopy-visual-height",window.visualViewport.height+"px");requestAnimationFrame(updateReaderProgress);$("readerClose").focus({preventScroll:true})}
function positionReaderClose(){/* Close glyph is positioned relative to the dialog by CSS. */}
window.addEventListener("resize",()=>{if($("reader")?.open)requestAnimationFrame(positionReaderClose)},{passive:true});if(window.visualViewport)window.visualViewport.addEventListener("resize",()=>{if($("reader")?.open)requestAnimationFrame(positionReaderClose)},{passive:true});
function closeReader(){if(readerFocusMode)return;if($("reader").open)$("reader").close();const readerCloseButton=$("readerClose");if(readerCloseButton)readerCloseButton.hidden=true;readerNoteId=null;readerEditMode=false;readerFocusMode=false;$("reader").classList.remove("reader-focus","reader-keyboard-open")}
let readerProgressFrame=0;
let lastReaderScrollTop=0;
function updateReaderProgress(){
 if(readerProgressFrame)return;
 readerProgressFrame=requestAnimationFrame(()=>{
  readerProgressFrame=0;
  const body=$("readerBody"),bar=$("readerProgress"),fill=$("readerProgressFill");
  if(!body||!bar||!fill)return;
  const max=body.scrollHeight-body.clientHeight,top=body.scrollTop;
  const progress=max>8?Math.max(0,Math.min(100,top/max*100)):0;
  const reader=$("reader"),large=reader?.classList.contains("reader-large")||reader?.classList.contains("reader-full");
  reader?.classList.toggle("reader-scrolled",top>12);
  if(!large||top<=12||readerFocusMode)reader?.classList.remove("reader-toolbar-hidden");
  else if(top>lastReaderScrollTop+3)reader?.classList.add("reader-toolbar-hidden");
  else if(top<lastReaderScrollTop-3)reader?.classList.remove("reader-toolbar-hidden");
  lastReaderScrollTop=top;
  bar.hidden=max<=8||readerEditMode;
  fill.style.transform="scaleY("+(progress/100)+")";
  bar.setAttribute("aria-valuenow",String(Math.round(progress)));
 });
}
let readerProgressPointerId=null;
function moveReaderToProgress(clientY){const body=$("readerBody"),bar=$("readerProgress");if(!body||!bar||bar.hidden)return;const rect=bar.getBoundingClientRect(),max=body.scrollHeight-body.clientHeight;if(max<=0||rect.height<=0)return;const ratio=Math.max(0,Math.min(1,(clientY-rect.top)/rect.height));body.scrollTop=ratio*max;updateReaderProgress()}
function beginReaderProgressDrag(e){if(e.button!==undefined&&e.button!==0)return;e.preventDefault();readerProgressPointerId=e.pointerId;try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}moveReaderToProgress(e.clientY)}
function continueReaderProgressDrag(e){if(readerProgressPointerId!==e.pointerId)return;moveReaderToProgress(e.clientY)}
function endReaderProgressDrag(e){if(readerProgressPointerId!==e.pointerId)return;readerProgressPointerId=null;try{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}catch{}}
function setReaderFocus(){readerFocusMode=!readerFocusMode;const reader=$("reader");reader.classList.toggle("reader-focus",readerFocusMode);reader.classList.remove("reader-toolbar-hidden");setReaderToolbarIcon("readerFocus","focus",readerFocusMode?"Exit focus mode":"Focus mode");$("readerFocus").setAttribute("aria-pressed",String(readerFocusMode));$("readerClose").hidden=readerFocusMode;requestAnimationFrame(updateReaderProgress)}
function setReaderSaveStatus(message,kind=""){const status=readerEditMode?$("editorSaveStatus"):$("readerSaveStatus");if(!status)return;status.textContent=message;status.hidden=!message;status.dataset.state=kind;}
function updateReaderEditMeta(editor){
 const count=$("noteEditorCount");if(!count||!editor)return;
 const value=editor.innerText||"",words=value.trim()?value.trim().split(/\s+/).length:0;
 count.textContent=words.toLocaleString()+" words · "+value.length.toLocaleString()+" characters";
}
function wrapReaderMarkdown(value,marker){
 const text=String(value);
 let alreadyWrapped=text.length>=marker.length*2&&text.startsWith(marker)&&text.endsWith(marker);
 if(marker==="*")alreadyWrapped=alreadyWrapped&&!text.startsWith("**")&&!text.endsWith("**");
 return alreadyWrapped?text:marker+text+marker;
}
function readerNodeToMarkdown(node){
 if(node.nodeType===Node.TEXT_NODE)return node.nodeValue||"";
 if(node.nodeType!==Node.ELEMENT_NODE)return "";
 const tag=node.tagName.toLowerCase(),children=()=>[...node.childNodes].map(readerNodeToMarkdown).join("");
 if(tag==="br")return "\n";
 if(tag==="strong"||tag==="b")return wrapReaderMarkdown(children(),"**");
 if(tag==="em"||tag==="i")return wrapReaderMarkdown(children(),"*");
 if(tag==="u"||tag==="ins")return wrapReaderMarkdown(children(),"++");
 if(tag==="del"||tag==="s"||tag==="strike")return wrapReaderMarkdown(children(),"~~");
 if(tag==="span"){
  const style=(node.getAttribute("style")||"").toLowerCase();let value=children();
  if(/text-decoration(?:-line)?\s*:[^;]*underline/i.test(style))value=wrapReaderMarkdown(value,"++");
  if(/text-decoration(?:-line)?\s*:[^;]*line-through/i.test(style))value=wrapReaderMarkdown(value,"~~");
  if(/font-style\s*:\s*italic/i.test(style))value=wrapReaderMarkdown(value,"*");
  if(/font-weight\s*:\s*(?:bold|[6-9]00)/i.test(style))value=wrapReaderMarkdown(value,"**");
  return value;
 }
 if(tag==="code"&&node.parentElement?.tagName!=="PRE")return "`"+children()+"`";
 if(tag==="pre")return "\n\n```\n"+(node.innerText||node.textContent||"").replace(/\n+$/,"")+"\n```\n\n";
 if(/^h[1-6]$/.test(tag))return "\n\n"+"#".repeat(Number(tag[1]))+" "+children()+"\n\n";
 if(tag==="hr")return "\n\n---\n\n";
 if(tag==="ul"||tag==="ol")return "\n"+serializeEditorList(node,0)+"\n";
 if(tag==="li")return children();
 if(tag==="table"){
  const rows=[...node.querySelectorAll("tr")].map(row=>[...row.children].filter(cell=>/^(TH|TD)$/.test(cell.tagName)).map(cell=>readerNodeToMarkdown(cell).replace(/\s*\n\s*/g," ").replace(/\|/g,"\\|").trim()));
  if(!rows.length)return "";const width=Math.max(...rows.map(row=>row.length));
  const normalize=row=>Array.from({length:width},(_,i)=>row[i]||"");const header=normalize(rows[0]);
  return "\n\n| "+header.join(" | ")+" |\n| "+header.map(()=>"---").join(" | ")+" |\n"+rows.slice(1).map(row=>"| "+normalize(row).join(" | ")+" |").join("\n")+"\n\n";
 }
 if(tag==="blockquote")return "\n"+children().trim().split("\n").map(line=>"> "+line).join("\n")+"\n";
 if(tag==="p"||tag==="div")return "\n\n"+children()+"\n\n";
 if(tag==="a"){const href=node.getAttribute("href");return href?"["+children()+"]("+href+")":children()}
 if(tag==="th"||tag==="td")return children();
 return children();
}
function serializeEditorList(list,depth=0){
 const items=[...list.children].filter(child=>child.tagName==="LI");
 return items.map((item,index)=>{
  const nested=[...item.children].filter(child=>child.tagName==="UL"||child.tagName==="OL");
  const content=[...item.childNodes].filter(child=>!(child.nodeType===Node.ELEMENT_NODE&&/^(UL|OL)$/.test(child.tagName))).map(readerNodeToMarkdown).join("").replace(/\n+/g," ").trim();
  const ordered=list.tagName==="OL",start=Number(list.getAttribute("start")||1),value=Number(item.getAttribute("value")||start+index);
  const line="  ".repeat(depth)+(ordered?value+". ":"- ")+content;
  return [line,...nested.map(child=>serializeEditorList(child,depth+1))].join("\n");
 }).join("\n");
}
function wrapRichHtml(value,tag){
 const open="<"+tag+">",close="</"+tag+">",text=String(value).trim();
 return text.startsWith(open)&&text.endsWith(close)?value:open+value+close;
}
function serializeRichNode(node){
 if(node.nodeType===Node.TEXT_NODE)return safe(node.nodeValue||"");
 if(node.nodeType!==Node.ELEMENT_NODE)return "";
 let tag=node.tagName.toLowerCase(),value=[...node.childNodes].map(serializeRichNode).join("");
 if(tag==="span"){
  const style=(node.getAttribute("style")||"").toLowerCase();
  if(/text-decoration(?:-line)?\s*:[^;]*underline/i.test(style))value=wrapRichHtml(value,"u");
  if(/text-decoration(?:-line)?\s*:[^;]*line-through/i.test(style))value=wrapRichHtml(value,"s");
  if(/font-style\s*:\s*italic/i.test(style))value=wrapRichHtml(value,"em");
  if(/font-weight\s*:\s*(?:bold|[6-9]00)/i.test(style))value=wrapRichHtml(value,"strong");
  return value;
 }
 const aliases={b:"strong",i:"em",ins:"u",del:"s",strike:"s"};
 tag=aliases[tag]||tag;
 if(tag==="br"||tag==="hr")return "<"+tag+">";
 if(tag==="a"){
  const href=safeHref(node.getAttribute("href")||"");
  return href?'<a href="'+safe(href)+'" target="_blank" rel="noopener noreferrer">'+value+"</a>":value;
 }
 if(!/^(p|strong|em|u|s|h1|h2|ul|ol|li|blockquote|code|pre|hr|br|table|thead|tbody|tr|th|td)$/.test(tag)){
  if(tag==="div")return value?"<p>"+value+"</p>":"";
  return value;
 }
 let attrs="";
 if(tag==="ol"&&node.hasAttribute("start")){const n=Number(node.getAttribute("start"));if(Number.isInteger(n)&&n>1)attrs=' start="'+n+'"'}
 if(tag==="li"&&node.hasAttribute("value")){const n=Number(node.getAttribute("value"));if(Number.isInteger(n))attrs=' value="'+n+'"'}
 return "<"+tag+attrs+">"+value+"</"+tag+">";
}
function serializeReaderHtml(editor){
 if(!editor)return "";
 return [...editor.childNodes].map(serializeRichNode).join("").replace(/(?:<p><br><\/p>){2,}/g,"<p><br></p>").trim();
}
function sanitizeRichHtml(source){
 const parsed=new DOMParser().parseFromString("<!doctype html><body>"+String(source||""),"text/html");
 return [...parsed.body.childNodes].map(serializeRichNode).join("").trim();
}
function richHtmlToText(source){
 const parsed=new DOMParser().parseFromString("<!doctype html><body>"+String(source||""),"text/html");
 const block=new Set(["P","DIV","H1","H2","LI","BLOCKQUOTE","PRE","TR"]);
 const walk=node=>{
  if(node.nodeType===Node.TEXT_NODE)return node.nodeValue||"";
  if(node.nodeType!==Node.ELEMENT_NODE)return "";
  const tag=node.tagName;
  if(tag==="BR")return "\n";
  if(tag==="HR")return "\n---\n";
  let value=[...node.childNodes].map(walk).join("");
  if(tag==="A"){
   const href=safeHref(node.getAttribute("href")||"");
   return href&&href!==value?value+" ("+href+")":value;
  }
  if(tag==="LI"){
   const list=node.parentElement,index=[...list.children].filter(item=>item.tagName==="LI").indexOf(node);
   value=(list?.tagName==="OL"?String(Number(node.getAttribute("value")||Number(list.getAttribute("start")||1)+index)+". "):"• ")+value;
  }
  return block.has(tag)?"\n"+value+"\n":value;
 };
 return [...parsed.body.childNodes].map(walk).join("").replace(/[ \t]+\n/g,"\n").replace(/\n{3,}/g,"\n\n").trim();
}
function serializeReaderContent(editor){return richHtmlToText(serializeReaderHtml(editor))}
function updateReaderHistoryButtons(){const undo=$("editorUndo"),redo=$("editorRedo");if(undo)undo.disabled=!document.queryCommandEnabled("undo");if(redo)redo.disabled=!document.queryCommandEnabled("redo")}
function rememberEditorSelection(){const editor=$("noteEditorContent"),selection=window.getSelection();if(!editor||!selection||!selection.rangeCount||!(document.activeElement===editor||editor.contains(document.activeElement)))return;const range=selection.getRangeAt(0);if(editor.contains(range.commonAncestorContainer))editorSelectionRange=range.cloneRange()}
function restoreEditorSelection(editor){if(!editor)return;editor.focus();const selection=window.getSelection();if(!selection||!editorSelectionRange||!editor.contains(editorSelectionRange.commonAncestorContainer))return;selection.removeAllRanges();selection.addRange(editorSelectionRange)}
function applyReaderFormat(action){
 const editor=$("noteEditorContent");if(!editor)return;restoreEditorSelection(editor);
 const commands={bold:"bold",italic:"italic",underline:"underline",strike:"strikeThrough",bullet:"insertUnorderedList",number:"insertOrderedList"};
 if(action==="h1")document.execCommand("formatBlock",false,"h1");
 else if(action==="h2")document.execCommand("formatBlock",false,"h2");
 else if(action==="quote")document.execCommand("formatBlock",false,"blockquote");
 else if(action==="inline-code"){const selection=window.getSelection(),value=selection?.toString()||"text";document.execCommand("insertHTML",false,"<code>"+safe(value)+"</code>")}
 else if(action==="divider")document.execCommand("insertHorizontalRule");
 else if(action==="link"){
  const selection=window.getSelection(),selected=selection?.toString()||"";
  const raw=prompt("Enter a web link (https://…)", "https://");
  if(raw!==null){
   try{const url=new URL(raw.trim());if(!["http:","https:","mailto:"].includes(url.protocol))throw new Error("Unsupported link type");restoreEditorSelection(editor);document.execCommand("createLink",false,url.href);const links=editor.querySelectorAll('a[href="'+CSS.escape(url.href)+'"]');links.forEach(link=>{link.target="_blank";link.rel="noopener noreferrer"})}
   catch{toast("Enter a valid web link.");}
  }
 }
 else if(action==="clear"){document.execCommand("removeFormat");document.execCommand("formatBlock",false,"p");document.execCommand("unlink");}
 else if(action==="code"){const selection=window.getSelection(),value=selection?.toString()||"code";document.execCommand("insertHTML",false,"<pre><code>"+safe(value)+"</code></pre>")}
 else if(commands[action])document.execCommand(commands[action],false,null);
 updateReaderEditMeta(editor);setReaderSaveStatus("Unsaved changes","dirty");updateReaderHistoryButtons();
}
function startReaderEdit(){
 const c=find(readerNoteId);if(!c||readerEditMode)return;
 if(!canManageNote(c)){toast("Editing is not available in the current mode.");return}
 readerEditMode=true;
 const editor=$("noteEditor"),content=$("noteEditorContent"),tags=$("noteEditorTags");
 content.innerHTML=c.richContent?sanitizeRichHtml(c.richContent):renderRichText(c.text);editorSelectionRange=null;tags.value=normalizeTags(c.tags).join(", ");
 $("noteEditorTitle").innerHTML=renderInline((c.text.split("\n").find(line=>line.trim())||"Edit note").slice(0,72));
 setReaderSaveStatus("Editing","clean");updateReaderEditMeta(content);
 editor.showModal();requestAnimationFrame(()=>content.focus({preventScroll:true}));updateReaderHistoryButtons();
}
function cancelReaderEdit(){if(!$("noteEditor").open)return;$("noteEditor").close();readerEditMode=false;setReaderSaveStatus("","");}
function grow(el,max){el.style.height="auto";el.style.height=Math.min(el.scrollHeight,max||Infinity)+"px"}
function render(){$("list").setAttribute("aria-busy","false");requestAnimationFrame(draw)}
function requireReady(visibility="public"){if(!configured){toast("Firebase setup is not finished yet.");return false}if(!user){toast("Connecting your guest session…");return false}if(visibility==="private"&&user.isAnonymous){toast("Sign in to save a Private note.");openAuth();return false}return true}
async function getAutoTagModel(){
  if(!autoTagModelPromise){
    autoTagModelPromise=(async()=>{
      const aiSdk=await import("https://www.gstatic.com/firebasejs/11.10.0/firebase-ai.js");
      const ai=aiSdk.getAI(app,{backend:new aiSdk.GoogleAIBackend()});
      return aiSdk.getGenerativeModel(ai,{
        model:"gemini-3.8-flash",
        generationConfig:{temperature:0.2,maxOutputTokens:128,responseMimeType:"application/json"}
      });
    })();
  }
  return autoTagModelPromise;
}
async function autoTagSavedNote(noteId,noteText,ownerUid){
  try{
    const model=await getAutoTagModel();
    if(!model){
      return;
    }
    const prompt=[
      "You are a precise note-tagging assistant for a personal notebook.",
      "Return only a JSON array of 1 to 4 short topic tags. No markdown and no explanation.",
      "Use the same language as the note for tags where natural.",
      "Prefer specific, reusable topic labels over generic labels.",
      "Use lowercase for English tags. Do not add hashtags.",
      "Do not infer sensitive personal traits or invent context.",
      "Avoid tags such as note, text, general, miscellaneous, or personal unless clearly essential.",
      "Each tag must be at most 24 characters.",
      "Note content:",
      noteText.slice(0,6000)
    ].join("\n");
    const result=await model.generateContent(prompt);
    const raw=result.response.text().trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"");
    const parsed=JSON.parse(raw);
    const suggested=normalizeTags(Array.isArray(parsed)?parsed:parsed?.tags||[]).slice(0,4);
    if(!suggested.length)return;
    const noteRef=doc(db,"clips",noteId);
    await runTransaction(db,async transaction=>{
      const snapshot=await transaction.get(noteRef);
      if(!snapshot.exists())return;
      const current=snapshot.data();
      if(current.ownerUid!==ownerUid||current.text!==noteText)return;
      const existing=normalizeTags(current.tags||[]);
      const merged=normalizeTags([...existing,...suggested]).slice(0,8);
      if(merged.length===existing.length&&merged.every((tag,index)=>tag===existing[index]))return;
      transaction.update(noteRef,{tags:merged});
    });
  }catch(error){
    console.warn("tcopy auto-tagging failed:",error);
  }
}
async function addNote(text){text=text.trim();const visibility=$("visibility")?.value||"public",tags=normalizeTags($("tagInput")?.value||"");if(!text||!requireReady(visibility))return;try{setSync("busy","Saving…");const ownerUid=user.uid;const ref=await addDoc(collection(db,"clips"),{ownerUid,text,visibility,tags,pinned:false,createdAt:serverTimestamp(),updatedAt:null});void autoTagSavedNote(ref.id,text,ownerUid);fresh=ref.id;$("in").value="";if($("tagInput"))$("tagInput").value="";saveDraft("");if($("visibility"))$("visibility").value="public";updateComposer();$("scroller").scrollTo({top:0,behavior:"smooth"});toast(visibility==="private"?"Private note saved and synced":"Public note saved");if(navigator.vibrate)navigator.vibrate(10)}catch(e){setSync("off","Could not save");toast(errorMessage(e))}}
async function commitEdit(c){
 const canEdit=canManageNote(c);if(!canEdit){toast("Editing is not available in the current mode.");if(readerEditMode)cancelReaderEdit();return;}
 const inReader=readerEditMode,scope=inReader?$("noteEditor"):document;
 const ta=inReader?$("noteEditorContent"):scope.querySelector("[data-edit]"),richContent=inReader?serializeReaderHtml(ta):null,text=(inReader?richHtmlToText(richContent):ta?.value||"").trim(),tags=normalizeTags((inReader?$("noteEditorTags"):scope.querySelector("[data-edit-tags]"))?.value||"");
 if(!text){toast("A note can’t be empty.");ta?.focus();return}
 if(text.length>20000||(richContent&&richContent.length>50000)){toast("This note is too large to save. Please shorten it.");ta?.focus();return}
 if(inReader){$("editorSave").disabled=true;$("editorCancel").disabled=true;setReaderSaveStatus("Saving…","saving")}
 try{
  await updateDoc(doc(db,"clips",c.id),{text,richContent:inReader?richContent:null,contentVersion:1,tags,visibility:c.visibility||"private",updatedAt:serverTimestamp()});
  if(inReader){const scrollTop=$("readerBody").scrollTop;c.text=text;c.richContent=inReader?richContent:null;c.contentVersion=1;c.tags=tags;c.updatedAt=true;readerEditMode=false;$("noteEditor").close();$("editorSave").disabled=false;$("editorCancel").disabled=false;editing=null;render();openReader(c);$("readerBody").scrollTop=scrollTop;setReaderSaveStatus("Saved","saved");clearTimeout(readerSaveTimer);readerSaveTimer=setTimeout(()=>setReaderSaveStatus(""),2200)}else{editing=null;render()}
  toast("Your changes are saved");
 }catch(e){if(inReader){$("editorSave").disabled=false;$("editorCancel").disabled=false;setReaderSaveStatus("Couldn’t save · try again","error")}toast(errorMessage(e))}
}
function errorMessage(e){const code=e?.code||"";return code.includes("permission-denied")?"You don't have permission to do that.":code.includes("network")?"Connection issue. Try again when you're online.":code.includes("email-already-in-use")?"That email is already registered. Try signing in.":code.includes("invalid-credential")?"Email or password doesn't look right.":(e?.message||"Something went wrong. Please try again.").replace("Firebase: ","").slice(0,150)}
let authMode="signin";
function setAuthMode(mode){authMode=mode==="signup"?"signup":"signin";const signup=authMode==="signup";$("authTitle").textContent=signup?"Create your account":"Welcome back";$("authDescription").textContent=signup?"Create an account to unlock Private notes and sync your notebook across devices. Your current Guest notes will stay with this account.":"Sign in to access your private notes and keep your notebook in sync across devices.";$("authsubmit").querySelector("span").textContent=signup?"Create account":"Sign in";$("authModeToggle").textContent=signup?"Sign in instead":"Create an account";$("authSwitchPrompt").textContent=signup?"Already have an account?":"New to tcopy?";$("password").autocomplete=signup?"new-password":"current-password";$("authhint").textContent=""}
function openAuth(){setAuthMode("signin");$("authveil").classList.add("open");$("account").setAttribute("aria-expanded","true");$("email").focus()}
function closeAuth(){$("authveil").classList.remove("open");$("account").setAttribute("aria-expanded","false")}
function saveDraft(value){try{localStorage.setItem("tcopy-draft",value)}catch{}}
function updateComposer(){const ta=$("in");$("save").disabled=!ta.value.trim();grow(ta,140)}
function attachFeed({preserve=false}={}){if(stopFeed)stopFeed();const feedUser=user,version=++feedVersion;setSync("busy","Connecting…");if(!preserve){$("list").setAttribute("aria-busy","true");$("list").innerHTML='<div class="skeleton" aria-hidden="true"><i></i><i></i><i></i></div><div class="skeleton" aria-hidden="true"><i></i><i></i></div>'}const base=collection(db,"clips"),stops=[];const toClip=d=>{const x=d.data();return {id:d.id,...x,createdMs:x.createdAt?.toMillis?.()||Date.now()}};const makeStream=(key,constraints)=>({key,constraints,latest:[],older:[],pageCursor:null,hasMore:true,loadedOlder:false,make(cursor){return query(base,...constraints,...(cursor?[startAfter(cursor)]:[]),limit(FEED_PAGE_SIZE))}});const streams=isAdmin&&feedUser?[makeStream("admin",[orderBy("createdAt","desc")])]:feedUser&&!feedUser.isAnonymous?[makeStream("all",[orderBy("createdAt","desc")])]:[makeStream("public",[where("visibility","==","public"),orderBy("createdAt","desc")])];feedStreams=streams;feedHasMore=false;feedLoadingMore=false;const publish=()=>{if(version!==feedVersion)return;const map=new Map();streams.forEach(stream=>{stream.docs=[...stream.older,...stream.latest].reduce((acc,c)=>{acc.set(c.id,c);return acc},new Map());stream.docs.forEach(c=>map.set(c.id,c))});clips=[...map.values()].sort((a,b)=>b.createdMs-a.createdMs);feedHasMore=streams.some(stream=>stream.hasMore&&!!stream.pageCursor);setSync("ok",!user||user.isAnonymous?"Guest mode · Public notes":"All caught up");if(pullRefreshing)finishPullRefresh();render()};for(const stream of streams){stops.push(onSnapshot(stream.make(null),snap=>{if(version!==feedVersion)return;stream.latest=snap.docs.map(toClip);if(!stream.loadedOlder)stream.pageCursor=snap.docs.at(-1)||null;stream.hasMore=snap.size===FEED_PAGE_SIZE;publish()},err=>{if(version!==feedVersion)return;setSync("off","Sync unavailable");$("list").setAttribute("aria-busy","false");if(pullRefreshing)finishPullRefresh();toast(errorMessage(err))}))}stopFeed=()=>{feedVersion++;stops.forEach(stop=>stop())}}
async function loadOlderNotes(){if(feedLoadingMore)return;const version=feedVersion,targets=feedStreams.filter(stream=>stream.hasMore&&stream.pageCursor);if(!targets.length)return;feedLoadingMore=true;render();try{await Promise.all(targets.map(async stream=>{const snap=await getDocs(stream.make(stream.pageCursor));if(version!==feedVersion)return;const rows=snap.docs.map(d=>toClip(d)),known=new Set([...stream.latest,...stream.older].map(c=>c.id));stream.older.push(...rows.filter(c=>!known.has(c.id)));if(snap.docs.length){stream.pageCursor=snap.docs.at(-1);stream.loadedOlder=true}stream.hasMore=snap.size===FEED_PAGE_SIZE}))}catch(e){toast(errorMessage(e))}finally{if(version===feedVersion){feedLoadingMore=false;const map=new Map();feedStreams.forEach(stream=>[...stream.older,...stream.latest].forEach(c=>map.set(c.id,c)));clips=[...map.values()].sort((a,b)=>b.createdMs-a.createdMs);feedHasMore=feedStreams.some(stream=>stream.hasMore&&!!stream.pageCursor);render()}}}
/* Mobile pull-to-refresh: reattach Firestore listeners for a fresh server snapshot. */
let pullStartY=0,pullDistance=0,pullTracking=false,pullRefreshing=false,lastPullRefresh=0;
const pullScroller=$("scroller"),pullIndicator=$("pullRefresh"),pullLabel=$("pullLabel");
function finishPullRefresh(){pullRefreshing=false;pullTracking=false;pullDistance=0;pullIndicator?.classList.remove("pulling","refreshing","ready");if(pullIndicator)pullIndicator.style.setProperty("--pull-progress","0");if(pullLabel)pullLabel.textContent="Pull to refresh"}
async function refreshFeedNow(){if(pullRefreshing||!db||!navigator.onLine)return;pullRefreshing=true;lastPullRefresh=Date.now();pullIndicator?.classList.add("refreshing");if(pullLabel)pullLabel.textContent="Refreshing…";setSync("busy","Refreshing…");attachFeed()}
pullScroller?.addEventListener("touchstart",e=>{if(e.touches.length!==1||pullRefreshing||pullScroller.scrollTop>0||document.body.classList.contains("keyboard-open")){pullTracking=false;return}pullStartY=e.touches[0].clientY;pullDistance=0;pullTracking=true},{passive:true});
pullScroller?.addEventListener("touchmove",e=>{if(!pullTracking||pullRefreshing||e.touches.length!==1)return;const delta=e.touches[0].clientY-pullStartY;if(delta<=0){pullDistance=0;pullIndicator?.classList.remove("pulling","ready");return}if(pullScroller.scrollTop<=0)e.preventDefault();pullDistance=Math.min(112,delta*.62);if(pullIndicator){pullIndicator.classList.add("pulling");pullIndicator.style.setProperty("--pull-progress",String(Math.min(1,pullDistance/68)));pullIndicator.classList.toggle("ready",pullDistance>=68)}if(pullLabel)pullLabel.textContent=pullDistance>=68?"Release to refresh":"Pull to refresh"},{passive:false});
pullScroller?.addEventListener("touchend",()=>{if(!pullTracking)return;const shouldRefresh=pullDistance>=68&&!pullRefreshing&&Date.now()-lastPullRefresh>1200;finishPullRefresh();if(shouldRefresh)refreshFeedNow()},{passive:true});
pullScroller?.addEventListener("touchcancel",finishPullRefresh,{passive:true});

const MAIN_ADMIN_UID = "GGw0YPM4znURp5ElDPVlpFupUgD2";
function refreshRole(u){return !!u && !u.isAnonymous && u.uid===MAIN_ADMIN_UID}
let startingGuest=false;
if(configured){app=initializeApp(firebaseConfig);auth=getAuth(app);db=getFirestore(app);attachFeed();onAuthStateChanged(auth,async u=>{if(!u){stopAdminControl?.();stopAdminControl=null;adminModeOn=false;user=null;isAdmin=false;document.body.classList.remove("admin");$("admin").hidden=true;$("adminRibbon").hidden=true;$("adminLabel").textContent="Admin";$("admin").setAttribute("aria-pressed","false");$("admin").dataset.state="idle";updateAccountIdentity(null);document.querySelectorAll("[data-mobile-account]").forEach(b=>b.textContent="Sign in");setSync("busy","Starting guest mode…");if(!startingGuest){startingGuest=true;try{await signInAnonymously(auth)}catch(e){setSync("off","Guest mode unavailable");toast(errorMessage(e))}finally{startingGuest=false}}return}stopAdminControl?.();stopAdminControl=null;adminModeOn=false;user=u;editing=null;isAdmin=false;document.body.classList.remove("admin");$("admin").hidden=true;$("adminRibbon").hidden=true;$("adminLabel").textContent="Admin";$("admin").setAttribute("aria-pressed","false");$("admin").dataset.state="idle";const roleCheck=refreshRole(u);const guest=!!u.isAnonymous;updateAccountIdentity(u);document.querySelectorAll(".mobile-nav [data-mobile-account]").forEach(b=>b.textContent=guest?"Sign in":"Sign out");document.querySelectorAll(".sidebar [data-mobile-account]").forEach(b=>b.textContent=guest?"Sign in":"Sign out");const privateOption=$("visibility")?.querySelector('option[value="private"]');if(privateOption){privateOption.disabled=guest;privateOption.textContent="Private"}const privateButton=$("visibilitySwitch")?.querySelector('[data-visibility="private"]');if(privateButton)privateButton.disabled=guest;setVisibility("public");if(!guest||isAdmin)attachFeed({preserve:true});updateComposer();const adminRole=await roleCheck;if(user!==u)return;isAdmin=adminRole;$("admin").hidden=!isAdmin;
 stopAdminControl=onSnapshot(doc(db,"settings","adminControl"),snap=>applyAdminMode(snap.exists()&&snap.data().enabled===true),err=>{adminModeOn=false;applyAdminMode(false);if(isAdmin)toast("Admin mode status could not be synced: "+errorMessage(err))});
 if(isAdmin)attachFeed({preserve:true})})}else{setSync("off","Firebase setup needed");render()}
let accountActionPending=false;
 $("account").onclick=async()=>{
  if(accountActionPending)return;
  if(!user||user.isAnonymous){openAuth();return}
  if(!confirm("Sign out of your tcopy account? Your notes will remain saved."))return;
  accountActionPending=true;const button=$("account");button.disabled=true;button.setAttribute("aria-busy","true");
  try{await signOut(auth);toast("You’re signed out. Guest mode is ready.")}
  catch(e){toast(errorMessage(e))}
  finally{accountActionPending=false;button.disabled=false;button.removeAttribute("aria-busy")}
 };
function applyAdminMode(enabled){
 adminModeOn=!!enabled;
 const active=isAdmin&&adminModeOn;
 document.body.classList.toggle("admin",active);
 $("admin").setAttribute("aria-pressed",String(active));
 $("admin").dataset.state=active?"active":"idle";
 $("admin").setAttribute("aria-label",active?"Exit Main Admin tools":"Open Main Admin tools");
 $("adminLabel").textContent=active?"Exit Admin":"Admin";
 $("admin").title=active?"Exit admin tools":"Open admin tools";
 $("adminRibbon").hidden=!active;
 if(!active&&editing)editing=null;
 if(!active&&readerEditMode){const c=find(readerNoteId);if(c)cancelReaderEdit()}
 render();
}
async function setAdminMode(on){
 if(!isAdmin||adminModeBusy)return;
 adminModeBusy=true;$("admin").disabled=true;$("admin").setAttribute("aria-busy","true");
 try{
  await setDoc(doc(db,"settings","adminControl"),{enabled:!!on,updatedAt:serverTimestamp()},{merge:true});
  toast(on?"Admin tools enabled for all notes":"Admin tools disabled · notes are protected");
 }catch(e){toast(errorMessage(e))}
 finally{adminModeBusy=false;$("admin").disabled=false;$("admin").removeAttribute("aria-busy")}
}
$("admin").onclick=()=>setAdminMode(!adminModeOn);
$("adminRibbonExit").onclick=()=>setAdminMode(false);
$("authclose").onclick=closeAuth;$("authcloseTop").onclick=closeAuth;$("authModeToggle").onclick=()=>setAuthMode(authMode==="signin"?"signup":"signin");$("authveil").addEventListener("click",e=>{if(e.target===$("authveil"))closeAuth()});
$("authform").onsubmit=async e=>{e.preventDefault();if(!configured)return;const email=$("email").value.trim(),password=$("password").value;const b=$("authsubmit");b.disabled=true;$("authhint").textContent="Connecting securely…";try{if(authMode==="signup"){const credential=EmailAuthProvider.credential(email,password);if(auth.currentUser?.isAnonymous)await linkWithCredential(auth.currentUser,credential);else await createUserWithEmailAndPassword(auth,email,password);closeAuth();toast("Your tcopy account is ready.")}else{if(auth.currentUser?.isAnonymous&&!confirm("Signing in to an existing account will switch away from Guest mode. Guest notes will remain public and will not move into that account. Continue?")){$("authhint").textContent="";return}await signInWithEmailAndPassword(auth,email,password);closeAuth();toast("Welcome back to tcopy.")}}catch(err){$("authhint").textContent=errorMessage(err)}finally{b.disabled=false}};
$("cmp").onsubmit=e=>{e.preventDefault();addNote($("in").value)};
const visibilitySelect=$("visibility"),visibilitySwitch=$("visibilitySwitch");
function setVisibility(value){
  if(!visibilitySelect||!visibilitySwitch)return;
  const privateButton=visibilitySwitch.querySelector('[data-visibility="private"]');
  if(value==="private"&&user?.isAnonymous){
    visibilitySelect.value="public";
    visibilitySwitch.querySelectorAll(".visibility-option").forEach(button=>{const active=button.dataset.visibility==="public";button.classList.toggle("is-active",active);button.setAttribute("aria-pressed",String(active))});
    toast("Sign in to save Private notes.");openAuth();return;
  }
  visibilitySelect.value=value;
  visibilitySwitch.querySelectorAll(".visibility-option").forEach(button=>{const active=button.dataset.visibility===value;button.classList.toggle("is-active",active);button.setAttribute("aria-pressed",String(active))});
}
visibilitySwitch?.addEventListener("click",e=>{const button=e.target.closest("[data-visibility]");if(!button||button.disabled)return;setVisibility(button.dataset.visibility)});
$("in").addEventListener("input",()=>{updateComposer();clearTimeout(draftTimer);draftTimer=setTimeout(()=>saveDraft($("in").value),250)});$("in").addEventListener("keydown",e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();$("cmp").requestSubmit()}});
$("paste").onclick=async()=>{try{const text=await navigator.clipboard.readText();if(text){$("in").value+=$("in").value?"\n"+text:text;updateComposer();saveDraft($("in").value)}$("in").focus()}catch{$("in").focus();toast("Clipboard access is blocked. You can still use Ctrl + V.")}};
$("list").addEventListener("click",async e=>{const b=e.target.closest("[data-action],[data-group],[data-tag],[data-load-more]");if(b?.dataset.loadMore!==undefined){loadOlderNotes();return}if(b?.dataset.tag){selectedTag=selectedTag===b.dataset.tag?"":b.dataset.tag;render();return}if(b?.dataset.group){collapsed[b.dataset.group]=b.getAttribute("aria-expanded")==="true";render();return}const article=e.target.closest("[data-id]"),c=article&&find(article.dataset.id);if(!c)return;if(!b){if(editing===c.id||e.target.closest("a,textarea,input,select"))return;openReader(c);return}const action=b.dataset.action;if(action==="open-reader"){openReader(c);return}if(action==="copy"){try{await navigator.clipboard.writeText(c.text);b.innerHTML=uiIcon("check")+'<span>Copied</span>';b.classList.add("is-copied");setTimeout(()=>{if(b.isConnected){b.innerHTML=uiIcon("copy")+'<span>Copy</span>';b.classList.remove("is-copied")}},1300);toast("Copied to clipboard");if(navigator.vibrate)navigator.vibrate(12)}catch{toast("Clipboard access is blocked")}}else if(action==="pin"){try{await updateDoc(doc(db,"clips",c.id),{pinned:!c.pinned,visibility:c.visibility||"private",updatedAt:serverTimestamp()})}catch(x){toast(errorMessage(x))}}else if(action==="edit"){editing=c.id;render()}else if(action==="cancel"){editing=null;render()}else if(action==="confirm")commitEdit(c);else if(action==="delete"){pendingDeleteId=c.id;if(!$("deleteDialog").open)$("deleteDialog").showModal()}});
$("list").addEventListener("input",e=>{if(e.target.matches("[data-edit]"))grow(e.target)});
$("deleteCancel").onclick=()=>{$("deleteDialog").close();pendingDeleteId=null};$("deleteConfirm").onclick=async()=>{const id=pendingDeleteId,c=find(id);if(c&&!(canManageNote(c))){toast("Deleting is not available in the current mode.");$("deleteDialog").close();pendingDeleteId=null;return}if(!c){$("deleteDialog").close();pendingDeleteId=null;return}const button=$("deleteConfirm");button.disabled=true;try{await deleteDoc(doc(db,"clips",id));toast("Deleted")}catch(e){toast(errorMessage(e))}finally{button.disabled=false;$("deleteDialog").close();pendingDeleteId=null}};$("deleteDialog").addEventListener("click",e=>{if(e.target===$("deleteDialog")){$("deleteDialog").close();pendingDeleteId=null}});$("readerPin").onclick=async()=>{const c=find(readerNoteId);if(!c)return;const canManage=canManageNote(c);if(!canManage){toast("Pinning is not available in the current mode.");return}try{await updateDoc(doc(db,"clips",c.id),{pinned:!c.pinned,visibility:c.visibility||"private",updatedAt:serverTimestamp()});setReaderToolbarIcon("readerPin","pin",c.pinned?"Pin note":"Unpin note");$("readerPin").setAttribute("aria-pressed",String(!c.pinned));toast(c.pinned?"Unpinned":"Pinned")}catch(e){toast(errorMessage(e))}};$("readerEdit").onclick=startReaderEdit;$("readerCancelEdit").onclick=cancelReaderEdit;$("editorSave").onclick=()=>{const c=find(readerNoteId);if(c)commitEdit(c)};$("editorCancel").onclick=cancelReaderEdit;$("editorFormatBar").addEventListener("pointerdown",e=>{if(e.target.closest("button"))rememberEditorSelection()});$("editorFormatBar").addEventListener("click",e=>{const button=e.target.closest("[data-format]");if(button)applyReaderFormat(button.dataset.format)});$("editorUndo").onclick=()=>{document.execCommand("undo");$("noteEditorContent").focus();updateReaderHistoryButtons();setReaderSaveStatus("Unsaved changes","dirty")};$("editorRedo").onclick=()=>{document.execCommand("redo");$("noteEditorContent").focus();updateReaderHistoryButtons();setReaderSaveStatus("Unsaved changes","dirty")};$("noteEditorContent").addEventListener("input",()=>{rememberEditorSelection();updateReaderEditMeta($("noteEditorContent"));updateReaderHistoryButtons();setReaderSaveStatus("Unsaved changes","dirty")});document.addEventListener("selectionchange",rememberEditorSelection);
$("noteEditorTags").addEventListener("input",()=>setReaderSaveStatus("Unsaved changes","dirty"));
$("noteEditor").addEventListener("keydown",e=>{
 const mod=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
 if(mod&&key==="s"){e.preventDefault();const c=find(readerNoteId);if(c)commitEdit(c);return}
 if(mod&&["b","i","u"].includes(key)){e.preventDefault();rememberEditorSelection();applyReaderFormat(key==="b"?"bold":key==="i"?"italic":"underline");return}
 if(mod&&key==="k"){e.preventDefault();rememberEditorSelection();applyReaderFormat("link");return}
 if(e.key==="Enter"&&mod){e.preventDefault();const c=find(readerNoteId);if(c)commitEdit(c)}
});$("noteEditor").addEventListener("cancel",e=>{e.preventDefault();cancelReaderEdit()});$("readerDelete").onclick=()=>{if(!readerNoteId)return;pendingDeleteId=readerNoteId;closeReader();if(!$("deleteDialog").open)$("deleteDialog").showModal()};$("readerClose").onclick=closeReader;$("reader").addEventListener("cancel",e=>{if(readerFocusMode)e.preventDefault()});$("reader").addEventListener("click",e=>{if(e.target===$("reader")&&!readerFocusMode)closeReader()});$("readerCopy").onclick=async()=>{const c=find(readerNoteId);if(!c)return;try{await navigator.clipboard.writeText(c.text);toast("Copied to clipboard")}catch{toast("Clipboard access is blocked")}};$("readerFocus").onclick=setReaderFocus;$("readerBody").addEventListener("scroll",updateReaderProgress,{passive:true});
$("readerProgress").addEventListener("pointerdown",beginReaderProgressDrag);$("readerProgress").addEventListener("pointermove",continueReaderProgressDrag);$("readerProgress").addEventListener("pointerup",endReaderProgressDrag);$("readerProgress").addEventListener("pointercancel",endReaderProgressDrag);$("readerProgress").addEventListener("lostpointercapture",()=>{readerProgressPointerId=null});$("readerProgress").addEventListener("keydown",e=>{const body=$("readerBody"),step=Math.max(40,body.clientHeight*.12);if(e.key==="ArrowDown"||e.key==="ArrowRight"){e.preventDefault();body.scrollTop+=step}else if(e.key==="ArrowUp"||e.key==="ArrowLeft"){e.preventDefault();body.scrollTop-=step}else if(e.key==="PageDown"){e.preventDefault();body.scrollTop+=body.clientHeight*.85}else if(e.key==="PageUp"){e.preventDefault();body.scrollTop-=body.clientHeight*.85}else if(e.key==="Home"){e.preventDefault();body.scrollTop=0}else if(e.key==="End"){e.preventDefault();body.scrollTop=body.scrollHeight}updateReaderProgress()});window.visualViewport?.addEventListener("resize",()=>{const vv=window.visualViewport;if(!vv)return;document.documentElement.style.setProperty("--tcopy-visual-height",vv.height+"px");updateReaderProgress();if(readerEditMode&&document.activeElement?.matches("#noteEditorContent[contenteditable=true]"))$("noteEditor").classList.add("keyboard-open")});$("reader").addEventListener("close",()=>{if($("noteEditor").open)cancelReaderEdit();readerNoteId=null;readerFocusMode=false;$("reader").classList.remove("reader-focus","reader-keyboard-open")});$("noteEditor").addEventListener("close",()=>{readerEditMode=false;$("noteEditor").classList.remove("keyboard-open")});
$("list").addEventListener("keydown",e=>{if(!e.target.matches("[data-edit]"))return;if(e.key==="Escape"){editing=null;render()}if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();const c=find(editing);if(c)commitEdit(c)}});

/* Two-theme switch: Normal / Paper (Sepia). This only changes presentation. */
(function setupTheme(){
  const root=document.documentElement,button=$("themeToggle"),meta=document.querySelector('meta[name="theme-color"]');
  const choices=["normal","paper"];
  let choice=choices.includes(root.dataset.themeChoice)?root.dataset.themeChoice:"normal";
  const apply=(next,{persist=true}={})=>{
    choice=choices.includes(next)?next:"normal";
    root.dataset.theme=choice;
    root.dataset.themeChoice=choice;
    if(meta)meta.content=choice==="paper"?"#F4ECD8":"#F7F7F5";
    if(button){
      const paper=choice==="paper";
      button.setAttribute("aria-label",paper?"Switch to Normal theme":"Switch to Paper (Sepia) theme");
      button.title=paper?"Paper (Sepia) · Switch to Normal":"Normal · Switch to Paper (Sepia)";
      button.setAttribute("aria-pressed",String(paper));
       button.dataset.state=paper?"paper":"normal";
      button.innerHTML=paper
        ? '<svg class="ui-icon theme-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5z"/><path d="M4 6v12m4-11h8m-8 4h8m-8 4h6"/></svg>'
        : '<svg class="ui-icon theme-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>';
    }
    if(persist){try{localStorage.setItem("tcopy-theme",choice)}catch{}}
  };
  apply(choice,{persist:false});
  requestAnimationFrame(()=>requestAnimationFrame(()=>root.setAttribute("data-theme-ready","true")));
  button?.addEventListener("click",()=>apply(choice==="normal"?"paper":"normal"));
})();

const viewNavHandler=e=>{const b=e.target.closest("button[data-v]");if(!b||!e.currentTarget.contains(b))return;e.preventDefault();view=b.dataset.v;document.querySelectorAll(".seg [data-v],.mobile-nav [data-v]").forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.v===view)));$("scroller").scrollTop=0;render()};
document.querySelectorAll(".seg,.mobile-nav").forEach(nav=>nav.addEventListener("click",viewNavHandler));
function scopeClick(e){const b=e.target.closest("[data-scope]");if(!b)return;if(b.dataset.scope==="private"&&user?.isAnonymous){openAuth();toast("Sign in to view your Private notes.");return}filterVisibility=b.dataset.scope;selectedTag="";document.querySelectorAll("[data-scope]").forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.scope===filterVisibility)));render()}
document.querySelectorAll(".scope-nav,.mobile-scope").forEach(nav=>nav.addEventListener("click",scopeClick));
function tagFilterClick(e){const b=e.target.closest("[data-tag]");if(!b)return;selectedTag=selectedTag===b.dataset.tag?"":b.dataset.tag;render()}
$("tagList")?.addEventListener("click",tagFilterClick);$("mobileTagList")?.addEventListener("click",tagFilterClick);
$("mobileAdd")?.addEventListener("click",()=>{$("in").focus({preventScroll:true});$("cmp").scrollIntoView({behavior:"smooth",block:"center"})});
document.querySelectorAll("[data-mobile-account]").forEach(button=>button.addEventListener("click",()=> $("account").click()));
let searchTimer;$("q").oninput=e=>{clearTimeout(searchTimer);const v=e.target.value;searchTimer=setTimeout(()=>{qText=v;render()},100)};
async function consumeSharedText(){if(!new URLSearchParams(location.search).has("shared")||!("indexedDB" in window))return;const shared=await new Promise(resolve=>{let req;try{req=indexedDB.open("tcopy-share",1)}catch{return resolve("")}req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains("incoming"))req.result.createObjectStore("incoming",{keyPath:"id",autoIncrement:true})};req.onerror=()=>resolve("");req.onsuccess=()=>{const database=req.result;let value="";try{const tx=database.transaction("incoming","readwrite"),store=tx.objectStore("incoming"),cursor=store.openCursor(null,"prev");cursor.onsuccess=()=>{const item=cursor.result;if(item){value=item.value.text||"";item.delete()}};tx.oncomplete=()=>{database.close();resolve(value)};tx.onerror=()=>{database.close();resolve("")}}catch{database.close();resolve("")}}});if(shared){$("in").value=shared;updateComposer();saveDraft(shared);$("in").focus();toast("Shared content is ready to save")}history.replaceState({},document.title,location.pathname)}
try{const draft=localStorage.getItem("tcopy-draft");if(draft)$("in").value=draft}catch{}updateComposer();consumeSharedText();
document.addEventListener("keydown",e=>{const typing=e.target.matches?.("input,textarea");if(e.key==="/"&&!typing){e.preventDefault();$("q").focus()}if(e.key==="Escape"&&$("reader").open){if(readerFocusMode){e.preventDefault();e.stopImmediatePropagation();return}closeReader();return}if(e.key==="Escape"&&e.target===$("q")){$("q").value="";qText="";e.target.blur();render()}});
window.addEventListener("online",()=>{if(user)setSync("busy","Reconnecting…")});window.addEventListener("offline",()=>setSync("off","You're offline"));
if("serviceWorker" in navigator && location.protocol!=="file:")window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).then(reg=>reg.update()).catch(()=>{}));

/* Keep the capture dock inside the visible viewport when the mobile keyboard opens. */
(function setupVisualViewport(){
  const vv=window.visualViewport;
  const root=document.documentElement;
  const update=()=>{
    const height=vv?.height||window.innerHeight;
    const top=vv?.offsetTop||0;
    root.style.setProperty("--app-height",Math.round(height)+"px");
    root.style.setProperty("--reader-visual-height",Math.round(height)+"px");
    root.style.setProperty("--reader-visual-top",Math.round(top)+"px");
    const active=document.activeElement;
    const editing=active&&(/^(TEXTAREA|INPUT)$/.test(active.tagName));
    const keyboardOpen=!!(editing&&vv&&window.innerHeight-vv.height>120);
    const keyboardInset=keyboardOpen?Math.max(0,window.innerHeight-vv.height-top):0;
    root.style.setProperty("--keyboard-inset",Math.round(keyboardInset)+"px");
    document.body.classList.toggle("keyboard-open",keyboardOpen);
    const reader=document.getElementById("reader");
    if(reader?.classList.contains("reader-editing"))reader.classList.toggle("reader-keyboard-open",keyboardOpen);
  };
  update();
  vv?.addEventListener("resize",update,{passive:true});
  vv?.addEventListener("scroll",update,{passive:true});
  window.addEventListener("resize",update,{passive:true});
  document.addEventListener("focusin",event=>{
    update();
    const target=event.target;
    if(target&&target.closest?.(".cmp"))requestAnimationFrame(()=>target.scrollIntoView({block:"nearest",inline:"nearest"}));
  });
  document.addEventListener("focusout",()=>setTimeout(update,80));
})();


/* Custom desktop reader resize: reliable pointer-driven sizing instead of native dialog resize. */
(function setupReaderResize(){
  const reader=document.getElementById("reader");
  const handle=document.getElementById("readerResizeHandle");
  if(!reader||!handle)return;
  let drag=null;
  const desktop=()=>window.matchMedia("(min-width:821px)").matches;
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  function applySize(width,height){
    const maxWidth=Math.max(360,window.innerWidth-48);
    const maxHeight=Math.max(280,window.innerHeight*.88);
    const nextWidth=clamp(width,360,maxWidth),nextHeight=clamp(height,280,maxHeight);
    reader.style.setProperty("--reader-user-width",nextWidth+"px");
    reader.style.setProperty("--reader-user-height",nextHeight+"px");
    if(readerNoteId)readerSizesByNote.set(readerNoteId,{width:nextWidth,height:nextHeight});
  }
  let resizeFrame=0,pendingSize=null;
  function queueSize(width,height){
    pendingSize={width,height};
    if(resizeFrame)return;
    resizeFrame=requestAnimationFrame(()=>{
      resizeFrame=0;
      if(pendingSize){applySize(pendingSize.width,pendingSize.height);pendingSize=null}
    });
  }
  handle.addEventListener("pointerdown",event=>{
    if(!desktop()||!reader.open||event.button!==0)return;
    event.preventDefault();
    const rect=reader.getBoundingClientRect();
    drag={pointerId:event.pointerId,x:event.clientX,y:event.clientY,width:rect.width,height:rect.height};
    try{handle.setPointerCapture(event.pointerId)}catch{}
  });
  handle.addEventListener("pointermove",event=>{
    if(!drag||drag.pointerId!==event.pointerId)return;
    event.preventDefault();
    queueSize(drag.width+(event.clientX-drag.x),drag.height+(event.clientY-drag.y));
  });
  const end=event=>{
    if(!drag||event.pointerId!==drag.pointerId)return;
    drag=null;
    if(resizeFrame){cancelAnimationFrame(resizeFrame);resizeFrame=0}
    if(pendingSize){applySize(pendingSize.width,pendingSize.height);pendingSize=null}
    try{if(handle.hasPointerCapture(event.pointerId))handle.releasePointerCapture(event.pointerId)}catch{}
  };
  handle.addEventListener("pointerup",end);
  handle.addEventListener("pointercancel",end);
  handle.addEventListener("lostpointercapture",()=>{drag=null});
  handle.addEventListener("keydown",event=>{
    if(!desktop()||!reader.open)return;
    const rect=reader.getBoundingClientRect(),step=event.shiftKey?40:12;
    let width=rect.width,height=rect.height,handled=true;
    if(event.key==="ArrowRight")width+=step;
    else if(event.key==="ArrowLeft")width-=step;
    else if(event.key==="ArrowDown")height+=step;
    else if(event.key==="ArrowUp")height-=step;
    else handled=false;
    if(handled){event.preventDefault();applySize(width,height)}
  });
  window.addEventListener("resize",()=>{
    if(!reader.open||!desktop())return;
    const rect=reader.getBoundingClientRect();
    applySize(rect.width,rect.height);
  },{passive:true});
})();
