// ---- Icons: one hand-drawn line set (the <svg> sprite in index.html), used instead of emoji ----
function icon(name,extraClass){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("class","ico ico-"+name+(extraClass?" "+extraClass:""));
  svg.setAttribute("aria-hidden","true");
  svg.setAttribute("focusable","false");
  const use=document.createElementNS("http://www.w3.org/2000/svg","use");
  use.setAttribute("href","#i-"+name);
  svg.append(use);
  return svg;
}
function setIcon(el,name,text){
  if(!el) return;
  el.replaceChildren(icon(name));
  if(text){ const label=document.createElement("span"); label.textContent=text; el.append(label); }
}
// The version this page is running, from index.html's script.js?v=... — compared against the
// live index.html to spot when a newer version has been deployed (see "Stay up to date" below).
const RUNNING_VERSION=(()=>{ try{ return new URL(document.currentScript.src).searchParams.get("v")||""; }catch{ return ""; } })();
// ---- Private access gate ----
// Logins (username -> password) live in Firebase (Firestore: config/passwords), not here,
// so they don't sit in plain text in this file on GitHub. To add/remove a person, edit that
// document directly in the Firebase console. Still not real auth against someone who opens
// dev tools and reads the network request — just not visible from "view page source" anymore.
function withSession(callback){
  if(window.weflixSession){ callback(window.weflixSession); }
  else { window.addEventListener("weflix-session-ready",()=>callback(window.weflixSession),{once:true}); }
}
function withAuth(callback){
  if(window.weflixAuth){ callback(window.weflixAuth); }
  else { window.addEventListener("weflix-session-ready",()=>callback(window.weflixAuth),{once:true}); }
}
function withActivity(callback){
  if(window.weflixActivity){ callback(window.weflixActivity); }
  else { window.addEventListener("weflix-session-ready",()=>callback(window.weflixActivity),{once:true}); }
}
// ---- Account activity feed (watchlist adds / started watching), shared via Firebase so it
// shows up for you even if it happened on a different device under the same login ----
let currentDeviceId=null;
function loggedInUser(){
  try{ return localStorage.getItem("weflix.auth.v1"); }catch{ return null; }
}
// Declared up here (not down by the rest of the direct-sources/admin code) because the
// auth-gate IIFE below calls isAdminUser() synchronously, on page load, for anyone already
// logged in — a `const` declared further down the file would still be in its temporal dead
// zone at that point and throw, crashing the whole script for every returning visitor.
const ADMIN_USER="Fabs";
function isAdminUser(){ const user=loggedInUser(); return Boolean(user)&&user.toLowerCase()===ADMIN_USER.toLowerCase(); }
function logActivity(type,title){
  const user=loggedInUser();
  if(!user||!title) return;
  withActivity(activity=>{
    if(!activity) return;
    activity.log(user,type,title,currentDeviceId).catch(()=>{});
  });
}
function activitySeenKey(user){ return "weflix.activity.seen."+user+".v1"; }
function showActivityToast(events){
  const toast=document.querySelector("#activityToast");
  const list=document.querySelector("#activityToastList");
  if(!toast||!list||!events.length) return;
  list.replaceChildren();
  events.slice(0,6).forEach(event=>{
    const li=document.createElement("li");
    const strong=document.createElement("b");
    strong.textContent=event.title||"a title";
    li.append(event.type==="watching"?"Someone started watching ":"Someone added ",strong,event.type==="watching"?"":" to the watchlist");
    list.appendChild(li);
  });
  if(events.length>6){
    const li=document.createElement("li");
    li.textContent="+"+(events.length-6)+" more";
    list.appendChild(li);
  }
  toast.hidden=false;
  clearTimeout(showActivityToast._timer);
  showActivityToast._timer=setTimeout(()=>{ toast.hidden=true; },15000);
}
function checkActivity(user){
  if(!user) return;
  let lastSeen;
  try{ lastSeen=localStorage.getItem(activitySeenKey(user)); }catch{ lastSeen=null; }
  if(!lastSeen){
    try{ localStorage.setItem(activitySeenKey(user),String(Date.now())); }catch{}
    return;
  }
  withActivity(activity=>{
    if(!activity) return;
    activity.since(user,Number(lastSeen),currentDeviceId).then(events=>{
      if(events&&events.length) showActivityToast(events);
      try{ localStorage.setItem(activitySeenKey(user),String(Date.now())); }catch{}
    }).catch(()=>{});
  });
}

// Logins are checked by Firebase Authentication (see window.weflixAuth in index.html); this file
// never sees anyone else's password. Friendly messages for the errors people can actually hit:
function loginErrorText(error){
  const code=error&&error.code||"";
  if(code==="auth/invalid-credential"||code==="auth/wrong-password"||code==="auth/user-not-found"||code==="auth/invalid-email") return "Wrong username or password.";
  if(code==="weflix/no-access") return "This account doesn't have access any more. Ask "+ADMIN_USER+".";
  if(code==="auth/too-many-requests") return "Too many tries — wait a few minutes, then try again.";
  if(code==="auth/weak-password") return "Your password is too short for the new secure login (it needs 6+ characters). Ask "+ADMIN_USER+" to make you a new one.";
  if(code==="weflix/not-set-up") return "Your account isn't set up on the new login yet. Ask "+ADMIN_USER+" to create it (Admin → Accounts).";
  if(code==="auth/operation-not-allowed") return "Logins aren't switched on in Firebase yet (Authentication → Email/Password).";
  if(code==="auth/network-request-failed") return "Couldn't reach the login server — check your connection.";
  return "Couldn't log in right now — try again in a moment."+(code?" ("+code+")":"");
}

(function authGate(){
  const AUTH_KEY="weflix.auth.v1";
  const DEVICE_KEY="weflix.device.v1";
  const gate=document.querySelector("#authGate");
  const form=document.querySelector("#authForm");
  const errorEl=document.querySelector("#authError");
  const profileName=document.querySelector("#profileName");
  let unwatch=null;

  function getDeviceId(){
    let id;
    try{ id=localStorage.getItem(DEVICE_KEY); }catch{ id=null; }
    if(!id){
      id=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():("dev-"+Math.random().toString(36).slice(2)+Date.now());
      try{ localStorage.setItem(DEVICE_KEY,id); }catch{}
    }
    return id;
  }
  const deviceId=getDeviceId();
  currentDeviceId=deviceId;

  function isLoggedIn(){
    try{ return !!localStorage.getItem(AUTH_KEY); }catch{ return false; }
  }
  function currentUser(){
    try{ return localStorage.getItem(AUTH_KEY); }catch{ return null; }
  }
  function findCanonicalUser(input,credentials){
    const target=input.toLowerCase();
    return Object.keys(credentials||{}).find(key=>key.toLowerCase()===target)||null;
  }
  function reveal(){
    if(gate) gate.classList.add("is-hidden");
    document.body.classList.remove("auth-locked");
    const user=currentUser();
    if(profileName&&user) profileName.textContent=user;
    setTimeout(()=>renderNavAvatar(),0);
    updateAdminButtonVisibility();
  }
  function forceLogout(message){
    stopCloudSync();
    updateAdminButtonVisibility();
    if(room) leaveRoom();
    try{ localStorage.removeItem(AUTH_KEY); }catch{}
    if(window.weflixAuth) window.weflixAuth.signOut();
    if(unwatch){ try{ unwatch(); }catch{} unwatch=null; }
    if(gate) gate.classList.remove("is-hidden");
    document.body.classList.add("auth-locked");
    if(errorEl){ errorEl.textContent=message||"Signed out."; errorEl.hidden=false; }
  }
  // Why this device should be signed out (or "" if it's fine): renamed, access removed, or bumped
  // because the account was signed in on its maximum number of other devices.
  function signedOutReason(session,data){
    if(!data) return "";
    if(data.renamedTo) return "Your username was changed to “"+String(data.renamedTo).slice(0,40)+"” — log in again with the new name.";
    if(data.removed) return "Your access to WeFlix was removed.";
    if(!session.isActive(data,deviceId)){
      const max=session.maxDevices||2;
      return "Your account was signed in on "+max+" other device"+(max===1?"":"s")+", so you've been signed out here. Each account can be used on "+max+" device"+(max===1?"":"s")+" at a time.";
    }
    return "";
  }
  function deviceLabel(){
    const ua=navigator.userAgent||"";
    const os=/iPhone/.test(ua)?"iPhone":/iPad/.test(ua)?"iPad":/Android/.test(ua)?"Android":/Windows/.test(ua)?"Windows":/Mac OS X/.test(ua)?"Mac":/Linux/.test(ua)?"Linux":"device";
    const browser=/Edg\//.test(ua)?"Edge":/OPR\//.test(ua)?"Opera":/Firefox\//.test(ua)?"Firefox":/Chrome\//.test(ua)?"Chrome":/Safari\//.test(ua)?"Safari":"browser";
    return browser+" on "+os;
  }
  let lastTouch=0;
  function touchDevice(user){
    if(Date.now()-lastTouch<10*60*1000) return;
    lastTouch=Date.now();
    withSession(session=>{ if(session&&session.touch) session.touch(user,deviceId).catch(()=>{}); });
  }
  document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="visible"&&isLoggedIn()) touchDevice(currentUser()); });
  function watchForTakeover(user){
    if(unwatch){ try{ unwatch(); }catch{} unwatch=null; }
    withSession(session=>{
      if(!session) return;
      try{
        unwatch=session.watch(user,data=>{
          const reason=signedOutReason(session,data);
          if(reason) forceLogout(reason);
        });
      }catch{}
    });
  }

  // Once Firebase says who's really signed in: a device that only "remembers" a username (or the
  // old plain-text login) gets the login screen; a renamed account picks up its new name.
  withAuth(()=>{
    const who=window.weflixSignedIn;
    if(who===undefined) return; // couldn't tell (offline) — leave things as they are
    if(!who||!who.username){
      if(who&&!who.username&&window.weflixAuth) window.weflixAuth.signOut();
      if(isLoggedIn()) forceLogout("WeFlix has a new, more secure login — please log in again with your usual username and password.");
      return;
    }
    if(currentUser()!==who.username){ try{ localStorage.setItem(AUTH_KEY,who.username); }catch{} location.reload(); }
  });

  if(isLoggedIn()){
    reveal();
    const user=currentUser();
    if(user){
      checkActivity(user);
      requestCloudSync(user);
      withSession(session=>{
        if(!session) return;
        session.check(user).then(data=>{
          const reason=signedOutReason(session,data);
          if(reason){ forceLogout(reason); return; }
          if(!data) session.claim(user,deviceId,deviceLabel()).catch(()=>{}); // first device on record
          else touchDevice(user);
          watchForTakeover(user);
        }).catch(()=>{ watchForTakeover(user); });
      });
    }
  }else{
    document.body.classList.add("auth-locked");
  }

  if(form){
    form.addEventListener("submit",async event=>{
      event.preventDefault();
      const typed=document.querySelector("#authUser").value.trim();
      const pass=document.querySelector("#authPass").value;
      const submitBtn=form.querySelector("button[type=submit]");
      if(!typed||!pass) return;
      const auth=await new Promise(resolve=>withAuth(resolve));
      if(!auth){ if(errorEl){ errorEl.textContent="Couldn't reach the login server — try again in a moment."; errorEl.hidden=false; } return; }
      if(submitBtn) submitBtn.disabled=true;
      try{
        const who=await auth.signIn(typed,pass,ADMIN_USER);
        try{ localStorage.setItem(AUTH_KEY,who.username); }catch{}
        if(errorEl) errorEl.hidden=true;
        const session=await new Promise(resolve=>withSession(resolve));
        if(session){ try{ await session.claim(who.username,deviceId,deviceLabel()); }catch{} }
        location.reload(); // start fresh as the signed-in account
      }catch(error){
        if(errorEl){ errorEl.textContent=loginErrorText(error); errorEl.hidden=false; }
        document.querySelector("#authPass").value="";
        if(submitBtn) submitBtn.disabled=false;
      }
    });
  }
  window.weflixAuthGate={deviceId,authKey:AUTH_KEY,findCanonicalUser};
  const logoutLink=document.querySelector("#logoutLink");
  if(logoutLink) logoutLink.addEventListener("click",async event=>{
    event.preventDefault();
    try{ localStorage.removeItem(AUTH_KEY); }catch{}
    if(unwatch){ try{ unwatch(); }catch{} }
    if(window.weflixAuth) await window.weflixAuth.signOut();
    location.reload();
  });

  // ---- Profile dropdown ----
  const profileBtn=document.querySelector("#profileBtn");
  const profileDropdown=document.querySelector("#profileDropdown");
  function closeProfileDropdown(){
    if(profileDropdown) profileDropdown.hidden=true;
    if(profileBtn) profileBtn.setAttribute("aria-expanded","false");
  }
  if(profileBtn&&profileDropdown){
    profileBtn.addEventListener("click",event=>{
      event.stopPropagation();
      const willOpen=profileDropdown.hidden;
      if(willOpen){
        const rect=profileBtn.getBoundingClientRect();
        profileDropdown.style.top=(rect.bottom+8)+"px";
        profileDropdown.style.left="auto";
        profileDropdown.style.right=(window.innerWidth-rect.right)+"px";
      }
      profileDropdown.hidden=!willOpen;
      profileBtn.setAttribute("aria-expanded",willOpen?"true":"false");
    });
    document.addEventListener("click",event=>{
      if(!profileDropdown.hidden&&!document.querySelector("#profileMenu").contains(event.target)) closeProfileDropdown();
    });
  }

  // ---- Account settings / change password ----
  const settingsModal=document.querySelector("#settingsModal");
  const openSettingsBtn=document.querySelector("#openSettingsBtn");
  const closeSettingsBtn=document.querySelector("#closeSettingsBtn");
  const settingsUserLabel=document.querySelector("#settingsUserLabel");
  const changePasswordForm=document.querySelector("#changePasswordForm");
  const settingsMessage=document.querySelector("#settingsMessage");
  function openSettings(){
    closeProfileDropdown();
    const user=currentUser();
    if(settingsUserLabel) settingsUserLabel.textContent=user?("Signed in as "+user):"Signed in";
    if(settingsMessage) settingsMessage.hidden=true;
    if(changePasswordForm) changePasswordForm.reset();
    if(settingsModal) settingsModal.classList.remove("is-hidden");
    onSettingsOpened(user);
  }
  function closeSettings(){
    if(settingsModal) settingsModal.classList.add("is-hidden");
  }
  if(openSettingsBtn) openSettingsBtn.addEventListener("click",openSettings);
  if(closeSettingsBtn) closeSettingsBtn.addEventListener("click",closeSettings);
  const activityToastClose=document.querySelector("#activityToastClose");
  if(activityToastClose) activityToastClose.addEventListener("click",()=>{
    const toast=document.querySelector("#activityToast");
    if(toast) toast.hidden=true;
  });
  if(changePasswordForm){
    changePasswordForm.addEventListener("submit",async event=>{
      event.preventDefault();
      const user=currentUser();
      const currentPassVal=document.querySelector("#currentPass").value;
      const newPassVal=document.querySelector("#newPass").value;
      const newPassConfirmVal=document.querySelector("#newPassConfirm").value;
      if(!user){ closeSettings(); return; }
      if(newPassVal!==newPassConfirmVal){
        if(settingsMessage){ settingsMessage.textContent="New passwords don't match."; settingsMessage.hidden=false; }
        return;
      }
      if(newPassVal.length<6){
        if(settingsMessage){ settingsMessage.textContent="Use at least 6 characters."; settingsMessage.hidden=false; }
        return;
      }
      withAuth(auth=>{
        if(!auth){
          if(settingsMessage){ settingsMessage.textContent="Can't save right now — try again in a moment."; settingsMessage.hidden=false; }
          return;
        }
        auth.changePassword(currentPassVal,newPassVal).then(()=>{
          if(settingsMessage){ settingsMessage.textContent="Password updated."; settingsMessage.hidden=false; }
          if(changePasswordForm) changePasswordForm.reset();
        }).catch(error=>{
          const code=error&&error.code||"";
          const text=(code==="auth/invalid-credential"||code==="auth/wrong-password")?"Current password is wrong."
            :code==="auth/weak-password"?"Use at least 6 characters."
            :code==="auth/too-many-requests"?"Too many tries — wait a few minutes."
            :"Couldn't save the new password — check your connection and try again.";
          if(settingsMessage){ settingsMessage.textContent=text; settingsMessage.hidden=false; }
        });
      });
    });
  }
})();

// ---- Direct TMDB / AniList API access (no backend needed) ----
const TMDB_TOKEN="eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJlY2E2OTQ2NzViNDJjYTdhZGJiM2UyNjdiNjUwMzMwMSIsIm5iZiI6MTczOTIzNDQ1OC4zNDIwMDAyLCJzdWIiOiI2N2FhOWM5YTdjOTkxMDgxNGY5YjkyM2EiLCJzY29wZXMiOlsiYXBpX3JlYWQiXSwidmVyc2lvbiI6MX0.8qwpnBHSrLxJD1Wh8s9YjpuIjI7M_MgKzLuB6AH5xJs";
const TMDB_BASE="https://api.themoviedb.org/3/";
const ANILIST_URL="https://graphql.anilist.co";
const animeMediaCache={};

// ---- Response cache ----
// Every TMDB/AniList answer is kept in memory (so the same request is never sent twice, even
// when two parts of the page ask at the same moment) and in localStorage (so coming back to the
// site later shows rows instantly). Fresh for 30 min; after that a saved copy is still shown
// straight away while a new one downloads in the background for next time. Searches are only
// kept in memory.
const API_CACHE_PREFIX="weflix.api.v1:";
const API_CACHE_INDEX="weflix.api.index.v1";
const API_FRESH_MS=30*60*1000;
const API_STALE_MS=24*60*60*1000;
const API_CACHE_MAX_ENTRIES=150;
const API_CACHE_MAX_CHARS=1500000;
const apiMemo=new Map();
function cloneJson(data){
  try{ return typeof structuredClone==="function"?structuredClone(data):JSON.parse(JSON.stringify(data)); }catch{ return data; }
}
function readApiIndex(){
  try{ const index=JSON.parse(localStorage.getItem(API_CACHE_INDEX)||"{}"); return index&&typeof index==="object"?index:{}; }catch{ return {}; }
}
function clearApiCache(){
  try{
    Object.keys(readApiIndex()).forEach(key=>localStorage.removeItem(API_CACHE_PREFIX+key));
    localStorage.removeItem(API_CACHE_INDEX);
  }catch{}
}
function storeApiResponse(key,data,time){
  try{
    const text=JSON.stringify({t:time,d:data});
    if(text.length>200000) return;
    const index=readApiIndex();
    index[key]={t:time,n:text.length};
    // keep the cache small so it never crowds out My List / watch progress in localStorage
    const keys=Object.keys(index).sort((a,b)=>index[b].t-index[a].t);
    let total=0;
    keys.forEach((other,position)=>{
      total+=index[other].n||0;
      if(position>=API_CACHE_MAX_ENTRIES||total>API_CACHE_MAX_CHARS){ localStorage.removeItem(API_CACHE_PREFIX+other); delete index[other]; }
    });
    if(!index[key]) return;
    localStorage.setItem(API_CACHE_PREFIX+key,text);
    localStorage.setItem(API_CACHE_INDEX,JSON.stringify(index));
  }catch{ clearApiCache(); }
}
function readStoredApiResponse(key){
  try{
    const raw=localStorage.getItem(API_CACHE_PREFIX+key);
    if(!raw) return null;
    const saved=JSON.parse(raw);
    return saved&&typeof saved.t==="number"?saved:null;
  }catch{ return null; }
}
function hashKey(text){
  // short stable id for long request keys (cyrb53)
  let h1=0xdeadbeef,h2=0x41c6ce57;
  for(let i=0;i<text.length;i++){ const ch=text.charCodeAt(i); h1=Math.imul(h1^ch,2654435761); h2=Math.imul(h2^ch,1597334677); }
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  return (4294967296*(2097151&h2)+(h1>>>0)).toString(36);
}
function cachedApi(rawKey,loader,persist){
  const key=hashKey(rawKey);
  const now=Date.now();
  const memo=apiMemo.get(key);
  if(memo&&now-memo.t<API_FRESH_MS) return memo.promise.then(cloneJson);
  const start=()=>{
    const time=Date.now();
    const promise=loader().then(data=>{ if(persist) storeApiResponse(key,data,time); return data; });
    apiMemo.set(key,{t:time,promise});
    promise.catch(()=>{ if(apiMemo.get(key)&&apiMemo.get(key).promise===promise) apiMemo.delete(key); });
    return promise;
  };
  if(persist&&!memo){
    const saved=readStoredApiResponse(key);
    if(saved&&now-saved.t<API_STALE_MS){
      apiMemo.set(key,{t:saved.t,promise:Promise.resolve(saved.d)});
      if(now-saved.t>=API_FRESH_MS) setTimeout(()=>{ start().catch(()=>{}); },1500);
      return Promise.resolve(cloneJson(saved.d));
    }
  }
  return start().then(cloneJson);
}

async function tmdbFetch(path,params={}){
  const url=new URL(TMDB_BASE+path);
  url.searchParams.set("language","en-US");
  Object.entries(params).forEach(([key,value])=>url.searchParams.set(key,value));
  const cacheKey="tmdb:"+path+"?"+url.searchParams.toString();
  return cachedApi(cacheKey,()=>tmdbFetchNetwork(url),!path.startsWith("search/"));
}
async function tmdbFetchNetwork(url){
  const response=await fetch(url.toString(),{headers:{Accept:"application/json",Authorization:"Bearer "+TMDB_TOKEN}});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok){
    const message=(response.status===401||response.status===403)?"TMDB rejected the configured credentials.":(response.status===429?"TMDB rate limit reached. Try again shortly.":"TMDB could not complete the request.");
    throw new Error(message);
  }
  return payload;
}

function anilistFetch(query,variables){
  const body=JSON.stringify({query:query.replace(/\s+/g," ").trim(),variables:variables||{}});
  const isSearch=Boolean(variables&&(variables.search||variables.query));
  return cachedApi("anilist:"+body,()=>anilistFetchNetwork(body),!isSearch);
}
async function anilistFetchNetwork(body){
  const response=await fetch(ANILIST_URL,{
    method:"POST",
    headers:{Accept:"application/json","Content-Type":"application/json"},
    body
  });
  const payload=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(response.status===429?"AniList is busy right now. Try again in a minute.":"AniList is temporarily unavailable.");
  if(!payload.data&&payload.errors) throw new Error("AniList could not complete the request.");
  return payload;
}

function mapTmdbResults(results){
  return (results||[]).filter(item=>{
    const title=item.title||item.name;
    return title&&Number.isInteger(item.id)&&!item.adult;
  }).map(item=>{
    const title=item.title||item.name;
    const releaseDate=item.release_date||item.first_air_date||"";
    return {id:item.id,title,year:releaseDate.slice(0,4),poster_path:item.poster_path,backdrop_path:item.backdrop_path};
  });
}

function mapAnilistResults(media){
  return (media||[]).filter(item=>{
    const titleData=item.title||{};
    return (titleData.english||titleData.romaji)&&Number.isInteger(item.id);
  }).map(item=>{
    const titleData=item.title||{};
    return {
      id:item.id,
      title:titleData.english||titleData.romaji,
      year:String((item.startDate&&item.startDate.year)||"Year unknown"),
      poster_path:item.coverImage&&item.coverImage.large,
      backdrop_path:item.bannerImage,
      genre:(item.genres&&item.genres[0])||"Anime",
      genres:item.genres||[],
      tags:(item.tags||[]).map(tag=>tag&&tag.name).filter(Boolean),
      episodes:item.episodes
    };
  });
}

async function fetchTmdbCatalog(apiType,page,query,filters={}){
  const safePage=Math.min(Math.max(page,1),500);
  let endpoint;
  const params={page:String(safePage)};
  if(query){
    endpoint="search/"+apiType;
    params.query=query.slice(0,120);
    params.include_adult="false";
  }else if(filters.genre||filters.year){
    endpoint="discover/"+apiType;
    params.sort_by="popularity.desc";
    if(filters.genre) params.with_genres=String(filters.genre);
    if(filters.year) params[apiType==="movie"?"primary_release_year":"first_air_date_year"]=String(filters.year);
  }else{
    endpoint=apiType+"/popular";
  }
  const payload=await tmdbFetch(endpoint,params);
  const results=mapTmdbResults(payload.results);
  return {
    page:payload.page||safePage,
    total_pages:Math.max(1,Math.min(500,payload.total_pages||1)),
    total_results:payload.total_results||results.length,
    results
  };
}

async function fetchAnimeCatalog(page,query,filters={}){
  const safePage=Math.min(Math.max(page,1),500);
  const selectedValues=filters.genre?filters.genre.split("|").filter(Boolean):[];
  const tagLookup=new Set(GENRES.anime.filter(genreDef=>genreDef.kind==="tag").map(genreDef=>genreDef.id));
  const genreList=selectedValues.filter(value=>!tagLookup.has(value));
  const tagList=selectedValues.filter(value=>tagLookup.has(value));
  // AniList's genre_in + tag_in already require a title to have EVERY selected genre and tag.
  // Tags are fan-voted with a 0-100% "how much does this apply" score, so we only count a tag
  // when it clearly applies — otherwise e.g. Bleach (Isekai 50%) shows up as an isekai.
  const MIN_TAG_RANK=60;
  // Only send the filters that are actually set. AniList doesn't ignore `season: null` — it
  // quietly treats it as the upcoming season, which flooded the default list with unreleased anime.
  const variables={page:safePage,perPage:20};
  const varDefs=["$page: Int","$perPage: Int"];
  const mediaArgs=["type: ANIME","sort: POPULARITY_DESC","isAdult: false"];
  const addFilter=(name,type,arg,value)=>{
    if(value===null||value===undefined||value==="") return;
    variables[name]=value;
    varDefs.push("$"+name+": "+type);
    mediaArgs.push(arg+": $"+name);
  };
  addFilter("search","String","search",query?query.slice(0,120):null);
  addFilter("genreIn","[String]","genre_in",genreList.length?genreList:null);
  addFilter("tagIn","[String]","tag_in",tagList.length?tagList:null);
  addFilter("minTagRank","Int","minimumTagRank",tagList.length?MIN_TAG_RANK:null);
  addFilter("seasonYear","Int","seasonYear",filters.year?Number(filters.year):null);
  addFilter("season","MediaSeason","season",filters.season||null);
  // upcoming anime only show up when you ask for them (search, or picking a season/year)
  addFilter("statusNot","MediaStatus","status_not",(query||filters.year||filters.season)?null:"NOT_YET_RELEASED");
  const graphqlQuery=`query (${varDefs.join(", ")}) {
    Page(page: $page, perPage: $perPage) {
      pageInfo { currentPage hasNextPage }
      media(${mediaArgs.join(", ")}) {
        id
        title { english romaji }
        coverImage { large }
        bannerImage
        startDate { year }
        genres
        tags { name }
        episodes
      }
    }
  }`;
  const payload=await anilistFetch(graphqlQuery,variables);
  const pageData=(payload.data&&payload.data.Page)||{};
  const pageInfo=pageData.pageInfo||{};
  const results=mapAnilistResults(pageData.media);
  // AniList's total/lastPage numbers are unreliable (usually a made-up 5,000 / 250), but
  // hasNextPage is accurate — so page through with that and don't show a fake total.
  const currentPage=pageInfo.currentPage||safePage;
  return {
    page:currentPage,
    total_pages:pageInfo.hasNextPage?currentPage+1:currentPage,
    total_results:null,
    has_next_page:Boolean(pageInfo.hasNextPage),
    results
  };
}

async function fetchTmdbRow(path,params){
  const payload=await tmdbFetch(path,params);
  return mapTmdbResults(payload.results).slice(0,16);
}

async function fetchAnimeRow(variables){
  const graphqlQuery=`query ($page: Int, $perPage: Int, $sort: [MediaSort], $genre: String) {
    Page(page: $page, perPage: $perPage) {
      media(type: ANIME, sort: $sort, genre: $genre, status_not: NOT_YET_RELEASED, isAdult: false) {
        id
        title { english romaji }
        coverImage { large }
        bannerImage
        startDate { year }
        genres
        episodes
      }
    }
  }`;
  const payload=await anilistFetch(graphqlQuery,{page:1,perPage:16,sort:["POPULARITY_DESC"],genre:null,...variables});
  const media=(payload.data&&payload.data.Page&&payload.data.Page.media)||[];
  return mapAnilistResults(media).slice(0,16);
}

async function fetchTvSeasons(showId){
  const payload=await tmdbFetch("tv/"+showId);
  const seasons=(payload.seasons||[]).filter(item=>Number.isInteger(item.season_number)&&item.season_number>0)
    .map(item=>({season_number:item.season_number,name:item.name,episode_count:item.episode_count||0}));
  return {seasons};
}

async function fetchTvEpisodes(showId,seasonNumber){
  const payload=await tmdbFetch("tv/"+showId+"/season/"+seasonNumber);
  const episodes=(payload.episodes||[]).filter(item=>Number.isInteger(item.episode_number)&&item.episode_number>0)
    .map(item=>({episode_number:item.episode_number,name:item.name||("Episode "+item.episode_number),runtime:item.runtime,overview:item.overview||"",still_path:item.still_path}));
  return {episodes};
}

async function fetchAnimeMedia(mediaId){
  if(animeMediaCache[mediaId]) return animeMediaCache[mediaId];
  const graphqlQuery=`query ($id: Int) {
    Media(id: $id, type: ANIME) {
      id
      format
      episodes
      duration
      averageScore
      description(asHtml: false)
      genres
      tags { name rank isMediaSpoiler isGeneralSpoiler }
      title { english romaji }
      coverImage { large }
      bannerImage
      startDate { year }
      trailer { id site thumbnail }
      characters(perPage: 14, sort: [ROLE, RELEVANCE, ID]) {
        edges {
          role
          node { name { full } image { medium } }
          voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { name { full } image { medium } }
        }
      }
      relations {
        edges {
          relationType
          node {
            id type format episodes
            title { english romaji }
            coverImage { large }
            bannerImage
            startDate { year }
            genres
          }
        }
      }
    }
  }`;
  const payload=await anilistFetch(graphqlQuery,{id:mediaId});
  const media=payload.data&&payload.data.Media;
  if(!media) throw new Error("Anime season data was not found.");
  animeMediaCache[mediaId]=media;
  return media;
}

function animeSeasonRecord(media){
  const titleData=media.title||{};
  return {
    id:media.id,
    title:titleData.english||titleData.romaji||"Anime season",
    episodes:media.episodes,
    year:media.startDate&&media.startDate.year,
    poster_path:media.coverImage&&media.coverImage.large
  };
}

async function fetchAnimeSeasons(mediaId){
  const seasons={};
  const pending=[mediaId];
  const visited=new Set();
  while(pending.length&&visited.size<20){
    const currentId=pending.shift();
    if(visited.has(currentId)) continue;
    visited.add(currentId);
    const media=await fetchAnimeMedia(currentId);
    const record=animeSeasonRecord(media);
    seasons[record.id]=record;
    const edges=(media.relations&&media.relations.edges)||[];
    for(const edge of edges){
      const node=edge.node||{};
      if((edge.relationType==="PREQUEL"||edge.relationType==="SEQUEL")&&node.type==="ANIME"&&["TV","TV_SHORT","ONA"].includes(node.format)&&Number.isInteger(node.id)){
        seasons[node.id]=animeSeasonRecord(node);
        if(!visited.has(node.id)) pending.push(node.id);
      }
    }
  }
  const ordered=Object.values(seasons).sort((a,b)=>((a.year||9999)-(b.year||9999))||(a.id-b.id));
  return {seasons:ordered};
}

async function fetchItemDetails(type,id){
  if(type==="Movie"){
    const data=await tmdbFetch("movie/"+id);
    return {
      title:data.title,type:"Movie",tmdbId:id,
      year:(data.release_date||"").slice(0,4)||"Year unknown",
      genre:(data.genres&&data.genres[0]&&data.genres[0].name)||"Movie",
      image:data.poster_path?"https://image.tmdb.org/t/p/w500"+data.poster_path:"",
      backdrop:data.backdrop_path?"https://image.tmdb.org/t/p/w1280"+data.backdrop_path:""
    };
  }
  if(type==="TV"){
    const data=await tmdbFetch("tv/"+id);
    return {
      title:data.name,type:"TV",tmdbId:id,
      year:(data.first_air_date||"").slice(0,4)||"Year unknown",
      genre:(data.genres&&data.genres[0]&&data.genres[0].name)||"TV series",
      image:data.poster_path?"https://image.tmdb.org/t/p/w500"+data.poster_path:"",
      backdrop:data.backdrop_path?"https://image.tmdb.org/t/p/w1280"+data.backdrop_path:""
    };
  }
  const media=await fetchAnimeMedia(Number(id));
  const titleData=media.title||{};
  return {
    title:titleData.english||titleData.romaji||"Anime",type:"Anime",anilistId:Number(id),
    episodes:media.episodes,
    year:String((media.startDate&&media.startDate.year)||"Year unknown"),
    genre:(media.genres&&media.genres[0])||"Anime",
    image:media.coverImage&&media.coverImage.large,
    backdrop:media.bannerImage||(media.coverImage&&media.coverImage.large)
  };
}

const trailerKeyCache={};
async function fetchTrailerKey(item){
  const cacheKey=(item.type==="Movie"?"movie":item.type==="TV"?"tv":"anime")+":"+(item.tmdbId||item.anilistId);
  if(cacheKey in trailerKeyCache) return trailerKeyCache[cacheKey];
  try{
    let trailerKey=null;
    if(item.type==="Movie"||item.type==="TV"){
      const payload=await tmdbFetch((item.type==="Movie"?"movie/":"tv/")+item.tmdbId+"/videos");
      const videos=payload.results||[];
      const trailer=videos.find(v=>v.site==="YouTube"&&v.type==="Trailer")||videos.find(v=>v.site==="YouTube"&&v.type==="Teaser");
      trailerKey=trailer?trailer.key:null;
    }else if(item.type==="Anime"){
      const media=await fetchAnimeMedia(item.anilistId);
      trailerKey=media.trailer&&String(media.trailer.site||"").toLowerCase()==="youtube"?media.trailer.id:null;
    }
    trailerKeyCache[cacheKey]=trailerKey;
    return trailerKey;
  }catch{
    trailerKeyCache[cacheKey]=null;
    return null;
  }
}

// Cast with faces. TMDB gives actor headshots; for anime the "cast" is the characters, each
// with their Japanese voice actor.
function castImage(url){
  if(!url||!isSafeImageUrl(url)) return "";
  if(typeof ANILIST_DEFAULT_IMAGE!=="undefined"&&ANILIST_DEFAULT_IMAGE.test(url)) return "";
  return url;
}
function tmdbCastPeople(credits){
  return ((credits&&credits.cast)||[]).filter(person=>person&&person.name).slice(0,15).map(person=>({
    name:person.name,
    role:person.character||"",
    image:person.profile_path?castImage("https://image.tmdb.org/t/p/w185"+person.profile_path):""
  }));
}
function anilistCastPeople(characters){
  return ((characters&&characters.edges)||[]).filter(edge=>edge&&edge.node&&edge.node.name&&edge.node.name.full).slice(0,14).map(edge=>{
    const actor=(edge.voiceActors||[]).find(person=>person&&person.name&&person.name.full);
    return {
      name:edge.node.name.full,
      role:actor?"Voiced by "+actor.name.full:(edge.role==="MAIN"?"Main character":""),
      image:castImage(edge.node.image&&edge.node.image.medium),
      badgeImage:actor?castImage(actor.image&&actor.image.medium):"",
      badgeLabel:actor?actor.name.full:""
    };
  });
}
function castInitials(name){
  return String(name||"?").split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0].toUpperCase()).join("")||"?";
}
function makeCastFace(url,name,className){
  const face=document.createElement("div");
  face.className=className;
  const fallback=()=>{ face.replaceChildren(); face.classList.add("is-initials"); face.textContent=castInitials(name); };
  if(!url){ fallback(); return face; }
  const img=document.createElement("img");
  img.src=url; img.alt=""; img.loading="lazy"; img.decoding="async"; img.referrerPolicy="no-referrer";
  img.onerror=fallback;
  face.append(img);
  return face;
}
function renderInfoCast(people){
  infoCastStrip.replaceChildren();
  if(!people||!people.length){ infoCastSection.hidden=true; return; }
  people.forEach(person=>{
    const card=document.createElement("div");
    card.className="cast-card";
    const photo=document.createElement("div");
    photo.className="cast-photo-wrap";
    photo.append(makeCastFace(person.image,person.name,"cast-photo"));
    if(person.badgeImage||person.badgeLabel){
      const badge=makeCastFace(person.badgeImage,person.badgeLabel,"cast-badge");
      badge.title=person.badgeLabel;
      photo.append(badge);
    }
    const name=document.createElement("strong");
    name.className="cast-name";
    name.textContent=person.name;
    card.append(photo,name);
    if(person.role){
      const role=document.createElement("small");
      role.className="cast-role";
      role.textContent=person.role;
      card.append(role);
    }
    infoCastStrip.append(card);
  });
  infoCastSection.hidden=false;
  const wrapper=wrapRowScroller(infoCastStrip);
  if(wrapper&&wrapper._updateArrows) requestAnimationFrame(wrapper._updateArrows);
}

async function fetchInfoDetails(item){
  if(item.type==="Movie"){
    const data=await tmdbFetch("movie/"+item.tmdbId,{append_to_response:"credits,videos"});
    const videos=(data.videos&&data.videos.results)||[];
    const trailer=videos.find(v=>v.site==="YouTube"&&v.type==="Trailer")||videos.find(v=>v.site==="YouTube"&&v.type==="Teaser");
    return {
      overview:data.overview||"",
      genres:(data.genres||[]).map(g=>g.name),
      cast:tmdbCastPeople(data.credits),
      runtime:data.runtime?data.runtime+" min":"",
      rating:data.vote_average?data.vote_average.toFixed(1):"",
      trailerKey:trailer?trailer.key:null
    };
  }
  if(item.type==="TV"){
    const data=await tmdbFetch("tv/"+item.tmdbId,{append_to_response:"credits,videos"});
    const videos=(data.videos&&data.videos.results)||[];
    const trailer=videos.find(v=>v.site==="YouTube"&&v.type==="Trailer")||videos.find(v=>v.site==="YouTube"&&v.type==="Teaser");
    const runMin=(data.episode_run_time&&data.episode_run_time[0])||null;
    return {
      overview:data.overview||"",
      genres:(data.genres||[]).map(g=>g.name),
      cast:tmdbCastPeople(data.credits),
      runtime:data.number_of_seasons?data.number_of_seasons+(data.number_of_seasons===1?" season":" seasons"):(runMin?runMin+" min":""),
      rating:data.vote_average?data.vote_average.toFixed(1):"",
      trailerKey:trailer?trailer.key:null
    };
  }
  const media=await fetchAnimeMedia(item.anilistId);
  const trailer=media.trailer&&String(media.trailer.site||"").toLowerCase()==="youtube"?media.trailer.id:null;
  const cast=anilistCastPeople(media.characters);
  const tags=(media.tags||[])
    .filter(tag=>tag&&tag.name&&!tag.isMediaSpoiler&&!tag.isGeneralSpoiler&&(Number(tag.rank)||0)>=60)
    .sort((a,b)=>(b.rank||0)-(a.rank||0))
    .map(tag=>tag.name);
  return {
    overview:(media.description||"").replace(/<[^>]+>/g,""),
    genres:media.genres||[],
    tags,
    cast,
    runtime:media.episodes?media.episodes+(media.episodes===1?" episode":" episodes"):"",
    rating:media.averageScore?(media.averageScore/10).toFixed(1):"",
    trailerKey:trailer
  };
}
// ---- end direct API access ----

const GENRES={
  movies:[{id:28,label:"Action"},{id:35,label:"Comedy"},{id:27,label:"Horror"},{id:878,label:"Sci-Fi"},{id:18,label:"Drama"},{id:16,label:"Animation"}],
  tv:[{id:10759,label:"Action & Adventure"},{id:35,label:"Comedy"},{id:18,label:"Drama"},{id:10765,label:"Sci-Fi & Fantasy"},{id:80,label:"Crime"},{id:16,label:"Animation"}],
  anime:[{id:"Action",label:"Action"},{id:"Comedy",label:"Comedy"},{id:"Romance",label:"Romance"},{id:"Fantasy",label:"Fantasy"},{id:"Drama",label:"Drama"},{id:"Horror",label:"Horror"},{id:"Isekai",label:"Isekai",kind:"tag"},{id:"Adventure",label:"Adventure"},{id:"Ecchi",label:"Ecchi"},{id:"Mahou Shoujo",label:"Mahou Shoujo"},{id:"Mecha",label:"Mecha"},{id:"Music",label:"Music"},{id:"Mystery",label:"Mystery"},{id:"Psychological",label:"Psychological"},{id:"Sci-Fi",label:"Sci-Fi"},{id:"Slice of Life",label:"Slice of Life"},{id:"Sports",label:"Sports"},{id:"Supernatural",label:"Supernatural"},{id:"Thriller",label:"Thriller"}]
};

const views={
  movies:{title:"Movies",type:"Movie",source:"tmdb",apiType:"movie",eyebrow:"POPULAR FILMS",note:"TMDB catalog"},
  tv:{title:"TV Shows",type:"TV",source:"tmdb",apiType:"tv",eyebrow:"SERIES TO WATCH",note:"TMDB catalog"},
  anime:{title:"Anime",type:"Anime",source:"anilist",apiType:"anime",eyebrow:"ANIMATION & ADVENTURE",note:"AniList catalog"},
  list:{title:"My List",type:null,source:"list",apiType:null,eyebrow:"YOUR LIST",note:"Saved by you"},
  schedule:{title:"Airing Schedule",type:"Anime",source:"schedule",apiType:null,eyebrow:"ANIME THIS WEEK",note:"Times shown in your local time"},
  friends:{title:"Friends",type:null,source:"friends",apiType:null,eyebrow:"WATCH WITH YOUR PEOPLE",note:"Friends, requests and your shared lists"},
  ours:{title:"Our List",type:null,source:"ours",apiType:null,eyebrow:"YOUR SHARED LIST",note:"Shared with your friend · updates live"}
};
const SOCIAL_VIEW=["friends","ours"];
// ---- Addresses ----
// Clean paths: /movies, /tv, /anime, /schedule, /my-list, /friends, /our-list/<friend>, page N as
// /movies/page/N, room invites as /room/<code>; search and filters stay as ?q=…&genre=…&year=….
// Old-style links (?view=movies&page=1, ?room=CODE, ?view=ours&with=…) are still understood and
// tidied into the clean form. GitHub Pages only serves real files, so 404.html hands those
// paths back to index.html, which restores them before this runs (see both files).
const ROUTE_PATHS={movies:"movies",tv:"tv",anime:"anime",schedule:"schedule",list:"my-list",friends:"friends",ours:"our-list"};
function parseRoute(href){
  const url=new URL(href);
  const parts=url.pathname.split("/").filter(Boolean).map(part=>{ try{ return decodeURIComponent(part); }catch{ return part; } });
  const route={view:url.searchParams.get("view")||"",page:url.searchParams.get("page")||"",withUser:url.searchParams.get("with")||"",room:url.searchParams.get("room")||"",
    q:url.searchParams.get("q")||"",genre:url.searchParams.get("genre")||"",year:url.searchParams.get("year")||"",season:url.searchParams.get("season")||""};
  if(parts[0]==="room"&&parts[1]) route.room=parts[1];
  else if(parts.length){
    const key=Object.keys(ROUTE_PATHS).find(name=>ROUTE_PATHS[name]===parts[0]);
    if(key){
      route.view=key;
      if(key==="ours"&&parts[1]&&parts[1]!=="page") route.withUser=parts[1];
      const pageAt=parts.indexOf("page");
      if(pageAt>=0&&parts[pageAt+1]) route.page=parts[pageAt+1];
    }
  }
  return route;
}
function routeHref({view="movies",page=1,q="",genre="",year="",season="",withUser=""}={}){
  let path="/"+(ROUTE_PATHS[view]||"movies");
  if(view==="ours"&&withUser) path+="/"+encodeURIComponent(withUser);
  if(Number(page)>1) path+="/page/"+Number(page);
  const params=new URLSearchParams();
  if(q) params.set("q",q);
  if(genre) params.set("genre",genre);
  if(year) params.set("year",year);
  if(season) params.set("season",season);
  const query=params.toString();
  return path+(query?"?"+query:"");
}
const pageUrl=new URL(location.href);
const route=parseRoute(location.href);
const viewKey=views[route.view]?route.view:"movies";
const view=views[viewKey];
const requestedPage=Math.max(1,Number.parseInt(route.page,10)||1);
const searchQuery=route.q.trim();
const requestedGenre=route.genre;
const requestedYear=route.year;
const requestedSeason=route.season;
// show the clean address straight away (keeps a bare "/" as the home page)
(()=>{
  const clean=routeHref({view:viewKey,page:requestedPage,q:searchQuery,genre:requestedGenre,year:requestedYear,season:requestedSeason,withUser:route.withUser});
  const isHome=location.pathname==="/"&&!location.search&&viewKey==="movies";
  if(!isHome&&clean!==location.pathname+location.search) history.replaceState(null,"",clean+location.hash);
})();
let selectedGenres=requestedGenre?requestedGenre.split("|").filter(Boolean):[];
const grid=document.querySelector("#posterGrid");
const search=document.querySelector("#search");
const status=document.querySelector("#catalogStatus");
const pagination=document.querySelector("#pagination");
const yearFilter=document.querySelector("#yearFilter");
const genreFilterField=document.querySelector("#genreFilterField");
const genreFilterBtn=document.querySelector("#genreFilterBtn");
const genreFilterLabel=document.querySelector("#genreFilterLabel");
const genreFilterPanel=document.querySelector("#genreFilterPanel");
const seasonFilterField=document.querySelector("#seasonFilterField");
const seasonFilterCatalog=document.querySelector("#seasonFilterCatalog");
function currentGenreParam(){ return selectedGenres.join("|"); }
function currentSeasonParam(){ return (seasonFilterCatalog&&viewKey==="anime")?seasonFilterCatalog.value:""; }
function markFiltersPending(){
  const applyBtn=document.querySelector("#applyFiltersBtn");
  if(applyBtn) applyBtn.classList.add("is-pending");
}
const homeRows=document.querySelector("#homeRows");
const modal=document.querySelector("#playerModal");
const frame=document.querySelector("#videoPlayer");
const embedFrame=document.querySelector("#embedPlayer");
const directVideoEl=document.querySelector("#directPlayer");
const ytHost=document.querySelector("#ytPlayerHost");
// ---- YouTube player (for Watch Together on YouTube links) ----
// Wraps YouTube's official embed player so the rest of the code can treat it like a <video>:
// play()/pause(), paused, currentTime, and play/pause/seeked/timeupdate/loadeddata/error events.
const youtubePlayer=(()=>{
  const target=new EventTarget();
  let apiPromise=null,player=null,ready=false,wantId="",wantPlay=false,wantTime=null,state=-1,lastTime=0,lastAt=0,poll=null,build=0;
  const waiting=[];
  const fire=type=>target.dispatchEvent(new Event(type));
  function loadApi(){
    if(window.YT&&window.YT.Player) return Promise.resolve(window.YT);
    if(apiPromise) return apiPromise;
    apiPromise=new Promise((resolve,reject)=>{
      const previous=window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady=()=>{ if(typeof previous==="function") try{ previous(); }catch{} resolve(window.YT); };
      const script=document.createElement("script");
      script.src="https://www.youtube.com/iframe_api"; script.async=true;
      script.onerror=()=>{ apiPromise=null; reject(new Error("youtube")); };
      document.head.appendChild(script);
    });
    return apiPromise;
  }
  function now(){ try{ return Number(player.getCurrentTime())||0; }catch{ return 0; } }
  function settle(ok){ waiting.splice(0).forEach(entry=>{ clearTimeout(entry.timer); ok?entry.resolve():entry.reject(new Error("blocked")); }); }
  function startPoll(){
    clearInterval(poll);
    poll=setInterval(()=>{
      if(!player||!ready) return;
      const t=now(), at=Date.now(), playing=state===1;
      if(lastAt&&Math.abs(t-(lastTime+(playing?(at-lastAt)/1000:0)))>1.5) fire("seeked"); // they dragged the bar
      lastTime=t; lastAt=at;
      if(playing) fire("timeupdate");
    },500);
  }
  function create(id){
    const mine=++build;
    loadApi().then(YT=>{
      if(mine!==build||wantId!==id) return;
      const mount=document.createElement("div");
      ytHost.replaceChildren(mount);
      ready=false; state=-1;
      player=new YT.Player(mount,{
        videoId:id,width:"100%",height:"100%",
        playerVars:{playsinline:1,rel:0,modestbranding:1,origin:location.origin,start:wantTime?Math.floor(wantTime):0},
        events:{
          onReady:()=>{
            if(mine!==build) return;
            ready=true;
            if(wantTime!=null) try{ player.seekTo(wantTime,true); }catch{}
            if(wantPlay) try{ player.playVideo(); }catch{}
            lastTime=now(); lastAt=Date.now();
            fire("loadeddata"); startPoll();
          },
          onStateChange:event=>{
            if(mine!==build) return;
            state=event.data;
            if(state===1){ settle(true); fire("play"); fire("timeupdate"); }
            else if(state===2||state===0) fire("pause");
          },
          onError:()=>{ if(mine===build){ settle(false); fire("error"); } }
        }
      });
    }).catch(()=>fire("error"));
  }
  return {
    addEventListener:(type,handler)=>target.addEventListener(type,handler),
    load(id){ this.stop(); wantId=id; create(id); },
    stop(){
      build++; wantId=""; wantPlay=false; wantTime=null; state=-1; lastAt=0;
      clearInterval(poll); settle(false);
      if(player) try{ player.destroy(); }catch{}
      player=null; ready=false; ytHost.replaceChildren();
    },
    play(){
      wantPlay=true;
      if(player&&ready) try{ player.playVideo(); }catch{}
      if(state===1) return Promise.resolve();
      // a browser that blocks autoplay leaves it unstarted: report that so we can ask for a tap
      return new Promise((resolve,reject)=>{
        const entry={resolve,reject,timer:setTimeout(()=>{ const i=waiting.indexOf(entry); if(i>=0){ waiting.splice(i,1); state===1?resolve():reject(new Error("blocked")); } },3000)};
        waiting.push(entry);
      });
    },
    pause(){ wantPlay=false; if(player&&ready) try{ player.pauseVideo(); }catch{} },
    get paused(){ return !(state===1||(state===3&&wantPlay)); },
    get currentTime(){ return player&&ready?now():(wantTime||0); },
    set currentTime(value){
      wantTime=Math.max(0,Number(value)||0);
      if(player&&ready) try{ player.seekTo(wantTime,true); }catch{}
      lastTime=wantTime; lastAt=Date.now();
    },
    get title(){ try{ return player&&ready&&player.getVideoData?String(player.getVideoData().title||""):""; }catch{ return ""; } }
  };
})();
// "directPlayer": the <video> for Direct video files, or the YouTube player when its source is
// "youtube:<id>". Everything else talks to this one object.
const directPlayer=(()=>{
  let src="", hiddenFlag=true;
  const isYouTube=()=>src.startsWith("youtube:");
  const show=()=>{ directVideoEl.hidden=hiddenFlag||isYouTube(); ytHost.hidden=hiddenFlag||!isYouTube(); };
  return {
    addEventListener(type,handler){ directVideoEl.addEventListener(type,handler); youtubePlayer.addEventListener(type,handler); },
    get hidden(){ return hiddenFlag; },
    set hidden(value){ hiddenFlag=Boolean(value); show(); },
    get src(){ return src; },
    set src(value){
      src=String(value||"");
      if(isYouTube()){ directVideoEl.pause(); directVideoEl.removeAttribute("src"); directVideoEl.load(); youtubePlayer.load(src.slice(8)); }
      else{ youtubePlayer.stop(); directVideoEl.src=src; }
      show();
    },
    getAttribute(name){ return name==="src"?(src||null):directVideoEl.getAttribute(name); },
    removeAttribute(name){
      if(name!=="src") return directVideoEl.removeAttribute(name);
      src=""; youtubePlayer.stop(); directVideoEl.removeAttribute("src"); show();
    },
    load(){ if(!isYouTube()) directVideoEl.load(); },
    play(){ return isYouTube()?youtubePlayer.play():directVideoEl.play(); },
    pause(){ if(isYouTube()) youtubePlayer.pause(); else directVideoEl.pause(); },
    get paused(){ return isYouTube()?youtubePlayer.paused:directVideoEl.paused; },
    get currentTime(){ return isYouTube()?youtubePlayer.currentTime:directVideoEl.currentTime; },
    set currentTime(value){ if(isYouTube()) youtubePlayer.currentTime=value; else directVideoEl.currentTime=value; }
  };
})();
const YOUTUBE_ID_RE=/^[A-Za-z0-9_-]{11}$/;
function parseYouTubeId(text){
  const raw=String(text||"").trim();
  if(YOUTUBE_ID_RE.test(raw)) return raw;
  let u; try{ u=new URL(/^[a-z]+:\/\//i.test(raw)?raw:"https://"+raw); }catch{ return ""; }
  const host=u.hostname.replace(/^(www|m|music)\./,"");
  let id="";
  if(host==="youtu.be") id=u.pathname.slice(1).split("/")[0];
  else if(host==="youtube.com"||host==="youtube-nocookie.com"){
    id=u.searchParams.get("v")||"";
    const m=u.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/);
    if(!id&&m) id=m[1];
  }
  return YOUTUBE_ID_RE.test(id)?id:"";
}
function youtubeItem(id,title){
  return {type:"YouTube",youtubeId:id,title:String(title||"YouTube video").slice(0,200),tmdbId:null,anilistId:null,episodes:null,year:"",genre:"YouTube",image:"https://i.ytimg.com/vi/"+id+"/hqdefault.jpg",backdrop:""};
}
const playerPanel=modal.querySelector(".player-panel");
const playerFrameWrap=document.querySelector("#playerFrameWrap");
const watchTogetherControl=document.querySelector("#watchTogetherBtn");
let activePlayerServer="main",playerServerChooser=null,playerSizeToggle=null,playerServerNotice=null;
// ---- Direct sources (admin-managed) ----
// Some licensed movies (Creative Commons / freely distributed ones, say) never get scraped
// into embed catalogs like the main server's because there's nothing to pirate — the scraper has no source for
// them even though the title/ID is perfectly valid. For those, a chosen TMDB movie can be
// pointed straight at an official file instead. This list is shared via Firestore (config/
// directSources) so every account sees the same set; only the admin account can add to it
// (see ADMIN_USER near the top of this file) — enforced in the UI only, same "not real
// security" caveat as the password-override pattern earlier in this file.
// A raw media file loaded directly in the sandboxed player iframe gets treated as a download
// and blocked (sandbox has no allow-downloads, deliberately, since the iframe also hosts
// third-party embeds) — so a direct source plays in its own plain <video> element instead.
// Built-in seed; Firestore overlays/extends this. Blender's own download server now only offers
// .zip files (not playable in a <video>), so this points at the Internet Archive's copy of the
// same CC-licensed release, which serves a real streamable .mp4.
let directSources={10378:{url:"https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4",title:"Big Buck Bunny"}};
// A direct source is either a video file (played in our own <video>) or anything else — an embed
// page, a YouTube/Vimeo/archive.org link, another site's player — played in the unsandboxed embed
// frame. Ordinary page links on well-known hosts are turned into their embed-player URLs, since
// their normal pages refuse to load inside a frame.
const VIDEO_FILE_RE=/\.(mp4|webm|ogv|ogg|m4v|mov)(?:[?#]|$)/i;
function extractIframeSrc(text){
  const value=String(text||"").trim();
  const match=value.match(/<iframe[^>]*\ssrc\s*=\s*["']([^"']+)["']/i);
  return (match?match[1]:value).replace(/&amp;/g,"&");
}
function toEmbedUrl(raw){
  let u; try{ u=new URL(raw); }catch{ return raw; }
  const host=u.hostname.replace(/^(www|m)\./,"");
  let m;
  if(host==="youtu.be"){ const id=u.pathname.slice(1).split("/")[0]; if(id) return "https://www.youtube-nocookie.com/embed/"+id; }
  if(host==="youtube.com"||host==="youtube-nocookie.com"){
    if(u.pathname==="/watch"&&u.searchParams.get("v")) return "https://www.youtube-nocookie.com/embed/"+u.searchParams.get("v");
    if((m=u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)/))) return "https://www.youtube-nocookie.com/embed/"+m[1];
  }
  if(host==="vimeo.com"&&(m=u.pathname.match(/^\/(\d+)/))) return "https://player.vimeo.com/video/"+m[1];
  if(host==="archive.org"&&(m=u.pathname.match(/^\/details\/([^/?#]+)/))) return "https://archive.org/embed/"+m[1];
  if(host==="dailymotion.com"&&(m=u.pathname.match(/^\/video\/([a-z0-9]+)/i))) return "https://www.dailymotion.com/embed/video/"+m[1];
  if(host==="dai.ly"){ const id=u.pathname.slice(1).split("/")[0]; if(id) return "https://www.dailymotion.com/embed/video/"+id; }
  if(host==="drive.google.com"&&(m=u.pathname.match(/^\/file\/d\/([^/]+)/))) return "https://drive.google.com/file/d/"+m[1]+"/preview";
  return u.toString();
}
function directSourceEntry(item){
  if(item&&item.type==="YouTube") return YOUTUBE_ID_RE.test(item.youtubeId||"")?{url:"youtube:"+item.youtubeId,kind:"video"}:null;
  return item?directSources[Number(item.tmdbId)]||null:null;
}
function directSourceFor(item){ const entry=directSourceEntry(item); return entry?entry.url:""; }
// Entries saved before embeds existed have no kind: a video-file extension means video, else embed.
function directSourceKind(entry){
  if(!entry) return "";
  if(entry.kind==="video"||entry.kind==="embed") return entry.kind;
  return VIDEO_FILE_RE.test(entry.url)?"video":"embed";
}
function withDirectSources(callback){
  if(window.weflixDirectSources){ callback(window.weflixDirectSources); }
  else { window.addEventListener("weflix-session-ready",()=>callback(window.weflixDirectSources),{once:true}); }
}
function normalizeDirectSources(raw){
  const out={};
  Object.entries(raw||{}).forEach(([id,entry])=>{
    if(entry&&typeof entry.url==="string"&&entry.url) out[Number(id)]={url:entry.url,kind:entry.kind||"",title:entry.title||"",addedBy:entry.addedBy||"",ts:Number(entry.ts)||0};
  });
  return out;
}
withDirectSources(store=>{
  if(!store) return;
  store.watch(raw=>{
    directSources={...directSources,...normalizeDirectSources(raw)};
    renderAdminSourceList();
    refreshServerChooser();
  });
});
function stopDirectPlayer(){ directPlayer.pause(); directPlayer.removeAttribute("src"); directPlayer.load(); directPlayer.hidden=true; }
function stopMainFrame(){ frame.src="about:blank"; frame.hidden=true; }
function stopEmbedFrame(){ embedFrame.src="about:blank"; embedFrame.hidden=true; }
function stopAllPlayers(){ stopMainFrame(); stopEmbedFrame(); stopDirectPlayer(); }
// Titles with a Direct source get a picker: Main server or Direct. It stays above the player after
// a choice (with the active one highlighted) so people can switch without closing the player.
function serverOptionsFor(item){
  const options=[["main","Main server"]];
  // in a room, Direct is offered only when it's a video file — an embed page can't be synced
  if(directSourceFor(item)&&!(room&&directSourceKind(directSourceEntry(item))!=="video")) options.push(["direct","Direct"]);
  return options;
}
// The server a room is on: Direct only when the host is playing a Direct *video file* (we can read
// and control its position); everything else plays on the main server.
function roomServerNow(){
  return activePlayerServer==="direct"&&directSourceKind(directSourceEntry(activeItem))==="video"?"direct":"main";
}
function roomServerFor(data){
  return data&&data.playback&&data.playback.server==="direct"&&directSourceKind(directSourceEntry(data.item))==="video"?"direct":"main";
}
function renderServerChoices(item){
  if(!playerServerChooser) return;
  const choices=playerServerChooser.querySelector(".player-server-options");
  choices.replaceChildren();
  serverOptionsFor(item).forEach(([server,label])=>{
    const button=document.createElement("button"); button.type="button"; button.className="player-server-option"; button.textContent=label;
    const playing=!playerFrameWrap.hidden&&server===activePlayerServer;
    if(playing){ button.classList.add("is-active"); button.setAttribute("aria-pressed","true"); }
    button.addEventListener("click",()=>loadPlayerServer(server)); choices.append(button);
  });
}
// Called when the shared Direct list changes (live, or from the admin panel) while a player is open.
function refreshServerChooser(){
  if(!playerServerChooser||!activeItem||!modal.classList.contains("open")||activeItem.type==="YouTube") return;
  if(!directSourceFor(activeItem)){
    // its Direct source was removed: drop the picker, and fall back to the main server if on Direct
    playerServerChooser.hidden=true;
    if(activePlayerServer==="direct"||playerFrameWrap.hidden) loadPlayerServer("main");
    return;
  }
  if(!room){ playerServerChooser.hidden=false; renderServerChoices(activeItem); }
}
function showPlayerServerChooser(){
  ensurePlayerExtras(); activePlayerServer="main"; stopAllPlayers(); playerFrameWrap.hidden=true;
  renderServerChoices(activeItem); playerServerChooser.hidden=false; watchTogetherControl.hidden=false; hideLoadingSpinner(); updateServerNotice();
}
function serverUrlFor(server,item){
  if(server==="direct"){
    const entry=directSourceEntry(item);
    if(!entry) return "";
    return directSourceKind(entry)==="video"?entry.url:toEmbedUrl(entry.url);
  }
  return anthraUrl(item,{seasonNumber:playingSeason,episodeNumber:playingEpisode});
}
function ensurePlayerExtras(){
  if(!playerServerChooser){
    playerServerChooser=document.createElement("div");
    playerServerChooser.className="player-server-chooser";
    playerServerChooser.setAttribute("aria-label","Choose a playback server");
    playerServerChooser.hidden=true;
    const heading=document.createElement("p"); heading.textContent="Choose a server";
    const choices=document.createElement("div"); choices.className="player-server-options";
    playerServerChooser.append(heading,choices); playerFrameWrap.before(playerServerChooser);
  }
  if(!playerServerNotice){
    // Direct embed pages play on the other site's own player, ads and all; Main is locked down.
    playerServerNotice=document.createElement("div");
    playerServerNotice.className="player-server-notice"; playerServerNotice.setAttribute("role","note"); playerServerNotice.hidden=true;
    const text=document.createElement("p");
    const strong=document.createElement("strong"); strong.textContent="You're watching on Direct.";
    text.append(strong," This plays on the source website's own player, which may show ads or pop-ups. For ad-free viewing, use the Main server.");
    const toMain=document.createElement("button"); toMain.type="button"; toMain.className="player-server-notice-btn"; toMain.textContent="Switch to Main";
    toMain.addEventListener("click",()=>loadPlayerServer("main"));
    playerServerNotice.append(text,toMain); playerFrameWrap.before(playerServerNotice); // above the video, where it's seen
  }
  if(!playerSizeToggle){
    playerSizeToggle=document.createElement("button"); playerSizeToggle.type="button"; playerSizeToggle.className="player-size-toggle"; playerSizeToggle.textContent="Expand player";
    playerSizeToggle.addEventListener("click",()=>{
      const expanded=playerPanel.classList.toggle("is-expanded"); playerSizeToggle.textContent=expanded?"Restore size":"Expand player"; playerSizeToggle.setAttribute("aria-pressed",String(expanded));
    });
    document.querySelector(".player-heading-actions").insertBefore(playerSizeToggle,document.querySelector(".player-heading-actions").firstChild);
  }
}
function updateServerNotice(){
  if(!playerServerNotice) return;
  playerServerNotice.hidden=!(activeItem&&modal.classList.contains("open")&&!playerFrameWrap.hidden&&activePlayerServer==="direct"
    &&directSourceKind(directSourceEntry(activeItem))==="embed");
}
function loadPlayerServer(server){
  if(!activeItem)return; ensurePlayerExtras();
  // In a room, a Direct embed page can't be synced (its position can't be read), so it plays on Main.
  const directOk=directSourceFor(activeItem)&&!(room&&directSourceKind(directSourceEntry(activeItem))!=="video");
  activePlayerServer=server==="direct"&&directOk?"direct":"main";
  playerFrameWrap.hidden=false; playerServerChooser.hidden=!directSourceFor(activeItem)||Boolean(room&&!room.isHost); renderServerChoices(activeItem);
  // watch together works on Main and on Direct video files (not on Direct embed pages)
  watchTogetherControl.hidden=activePlayerServer==="direct"&&directSourceKind(directSourceEntry(activeItem))!=="video"; hideUnavailable(); armLoadingSpinner();
  stopAllPlayers();
  if(activePlayerServer==="direct"&&directSourceKind(directSourceEntry(activeItem))==="embed"){
    embedFrame.hidden=false; embedFrame.src=serverUrlFor("direct",activeItem);
  }else if(activePlayerServer==="direct"){
    directPlayer.hidden=false; directPlayer.src=serverUrlFor("direct",activeItem); directPlayer.load();
    directPlayer.play().catch(()=>{}); // autoplay can be blocked until the user interacts; controls still work
  }else{
    frame.hidden=false; frame.src=serverUrlFor("main",activeItem);
  }
  // host switched server mid-room: tell everyone (they wait until this player reports)
  updateServerNotice();
  if(room&&room.isHost){ room.published=null; room.myState=null; publishPlayback(null,true,true); }
}
directPlayer.addEventListener("loadeddata",hideLoadingSpinner);
// Direct video files report their position to the room like the main player does.
["play","pause","seeked","timeupdate"].forEach(type=>directPlayer.addEventListener(type,()=>{
  if(!room||activePlayerServer!=="direct"||directPlayer.hidden||!directPlayer.getAttribute("src")) return;
  roomReportState({currentTime:directPlayer.currentTime,paused:directPlayer.paused,direct:true});
}));
directPlayer.addEventListener("error",()=>{ if(activePlayerServer==="direct") showUnavailable(); });
const kind=document.querySelector("#playerKind");
const episodeBrowser=document.querySelector("#episodeBrowser");
const episodeList=document.querySelector("#episodeList");
const episodeStatus=document.querySelector("#episodeStatus");
const seasonField=document.querySelector("#playerSeasonField");
const seasonSelect=document.querySelector("#playerSeasonSelect");
const episodeSearch=document.querySelector("#episodeSearch");
const loadMoreEpisodes=document.querySelector("#loadMoreEpisodes");
const topbar=document.querySelector("#topbar");
const heroBackdrop=document.querySelector("#heroBackdrop");
const heroEyebrow=document.querySelector("#heroEyebrow");
const heroTitle=document.querySelector("#heroTitle");
const heroMeta=document.querySelector("#heroMeta");
const heroPlay=document.querySelector("#heroPlay");
const surpriseBtn=document.querySelector("#surpriseBtn");
const heroInfo=document.querySelector("#heroInfo");
const moreLikeThis=document.querySelector("#moreLikeThis");
const moreLikeThisStrip=document.querySelector("#moreLikeThisStrip");
const infoModal=document.querySelector("#infoModal");
const infoBackdrop=document.querySelector("#infoBackdrop");
const infoTrailer=document.querySelector("#infoTrailer");
const infoMuteBtn=document.querySelector("#infoMuteBtn");
const infoTitle=document.querySelector("#infoTitle");
const infoPlay=document.querySelector("#infoPlay");
const infoListBtn=document.querySelector("#infoListBtn");
const infoLikeBtn=document.querySelector("#infoLikeBtn");
const infoMetaRow=document.querySelector("#infoMetaRow");
const infoOverview=document.querySelector("#infoOverview");
const infoCastSection=document.querySelector("#infoCastSection");
const infoCastStrip=document.querySelector("#infoCastStrip");
const infoGenres=document.querySelector("#infoGenres");
const infoTagsRow=document.querySelector("#infoTagsRow");
const infoTags=document.querySelector("#infoTags");
const infoMoreLikeThis=document.querySelector("#infoMoreLikeThis");
const infoMoreLikeThisStrip=document.querySelector("#infoMoreLikeThisStrip");
const closeInfoBtn=document.querySelector("#closeInfo");
let heroItem=null;
let infoItem=null;
let infoRequestVersion=0;
const PLAYER_ORIGIN="https://player.anthra.to";
const PROGRESS_KEY="weflix.anthra.progress.v1";
const WATCHLIST_KEY="weflix.watchlist.v1";
const LIKES_KEY="weflix.likes.v1";
let currentEpisode=null;
let progress={};
let watchlist={};
let likes={};
let searchTimer;
let requestVersion=0;
let episodeRequestVersion=0;
let rowsVersion=0;
let activeItem=null;
let selectedSeason=1;
let playingSeason=1;
let playingEpisode=1;
let availableEpisodes=[];
let animeSeasons=[];
let visibleAnimeEpisodes=50;

try { progress=JSON.parse(localStorage.getItem(PROGRESS_KEY)||"{}")||{}; } catch { progress={}; }
try { watchlist=JSON.parse(localStorage.getItem(WATCHLIST_KEY)||"{}")||{}; } catch { watchlist={}; }
try { likes=JSON.parse(localStorage.getItem(LIKES_KEY)||"{}")||{}; } catch { likes={}; }

// ---- Cloud sync ----
// My List, likes and all watch progress (which drives Continue Watching) live in Firebase under
// users/{username}/{watchlist|likes|progress}/{item}. Every item carries a timestamp, and
// removals are kept as "deleted" markers rather than wiped, so the newest change always wins on
// every device: removing something on one browser removes it everywhere, instead of the other
// browser quietly adding it back. localStorage stays as an instant/offline cache.
const SYNC_META_KEY="weflix.sync.meta.v1";
const SYNC_MAPS=["watchlist","likes","progress"];
const SYNC_STORAGE={watchlist:WATCHLIST_KEY,likes:LIKES_KEY,progress:PROGRESS_KEY};
const PROGRESS_PUSH_INTERVAL=15000;
let syncMeta=null;
let syncMetaTimer=null;
let syncUser=null;
let syncUnsubs=[];
let syncStartToken=0;
const pushTimers={};
const lastPushAt={};
let syncRenderTimer=null;
const syncRenderPending=new Set();
let homeRowsRendering=false;
let homeRowsNeedRefresh=false;

function hasOwn(obj,key){ return Object.prototype.hasOwnProperty.call(obj,key); }
function syncMapObject(name){ return name==="watchlist"?watchlist:name==="likes"?likes:progress; }
function loadSyncMeta(){
  try{ syncMeta=JSON.parse(localStorage.getItem(SYNC_META_KEY)||"null"); }catch{ syncMeta=null; }
  if(!syncMeta||typeof syncMeta!=="object"||!syncMeta.maps) syncMeta={owner:null,legacyImported:false,maps:{}};
  SYNC_MAPS.forEach(name=>{ if(!syncMeta.maps[name]||typeof syncMeta.maps[name]!=="object") syncMeta.maps[name]={}; });
}
loadSyncMeta();
function saveSyncMeta(){
  clearTimeout(syncMetaTimer);
  syncMetaTimer=setTimeout(saveSyncMetaNow,300);
}
function saveSyncMetaNow(){
  clearTimeout(syncMetaTimer);
  try{ localStorage.setItem(SYNC_META_KEY,JSON.stringify(syncMeta)); }catch{}
}
function persistMapLocal(name){
  try{ localStorage.setItem(SYNC_STORAGE[name],JSON.stringify(syncMapObject(name))); }catch{}
}
// Best-guess age for data saved before syncing existed, so a newer change elsewhere still wins.
function legacyTs(name,value){
  const row=value||{};
  return Number(name==="watchlist"?row.addedAt:name==="likes"?row.likedAt:row.ts)||1;
}

// Called after every local change (add/remove/progress update).
function markSynced(name,key){
  const obj=syncMapObject(name);
  const previous=syncMeta.maps[name][key];
  const ts=Math.max(Date.now(),previous?previous.ts+1:0);
  syncMeta.maps[name][key]={ts,del:!hasOwn(obj,key)};
  saveSyncMeta();
  schedulePush(name,key);
}
function schedulePush(name,key){
  if(!syncUser) return; // recorded in meta; gets uploaded on the next login/sync
  if(name!=="progress"){ pushNow(name,key); return; }
  // progress updates arrive every few seconds while playing: send at most one per 15s per episode
  const id=name+"|"+key;
  const since=Date.now()-(lastPushAt[id]||0);
  if(since>=PROGRESS_PUSH_INTERVAL){ pushNow(name,key); return; }
  if(pushTimers[id]) return;
  pushTimers[id]=setTimeout(()=>{ delete pushTimers[id]; pushNow(name,key); },PROGRESS_PUSH_INTERVAL-since);
}
function pushNow(name,key){
  const id=name+"|"+key;
  if(pushTimers[id]){ clearTimeout(pushTimers[id]); delete pushTimers[id]; }
  const user=syncUser;
  const cloud=window.weflixCloud;
  const entry=syncMeta.maps[name][key];
  if(!user||!cloud||!entry) return;
  lastPushAt[id]=Date.now();
  const value=syncMapObject(name)[key];
  cloud.put(user,name,key,{
    k:key,
    v:entry.del||value===undefined?null:value,
    del:Boolean(entry.del),
    ts:entry.ts,
    dev:currentDeviceId||""
  }).catch(err=>{ console.warn("[weflix sync] upload failed:",name,key,err&&err.code); });
}
function flushPendingPushes(){
  Object.keys(pushTimers).forEach(id=>{
    const split=id.indexOf("|");
    pushNow(id.slice(0,split),id.slice(split+1));
  });
}
window.addEventListener("pagehide",flushPendingPushes);
document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="hidden") flushPendingPushes(); });

function applyRemoteChanges(name,changes,isInitial){
  const obj=syncMapObject(name);
  const metaMap=syncMeta.maps[name];
  const remoteKeys=new Set();
  let changed=false;
  changes.forEach(({type,data})=>{
    if(!data||typeof data.k!=="string") return;
    const key=data.k;
    remoteKeys.add(key);
    if(type==="removed"){
      // someone deleted the record directly in the Firebase console
      if(hasOwn(obj,key)){ delete obj[key]; changed=true; }
      delete metaMap[key];
      return;
    }
    const remoteTs=Number(data.ts)||0;
    const local=metaMap[key];
    const localTs=local?local.ts:(hasOwn(obj,key)?legacyTs(name,obj[key]):-1);
    if(remoteTs>localTs){
      if(data.del){
        if(hasOwn(obj,key)){ delete obj[key]; changed=true; }
      }else if(JSON.stringify(obj[key])!==JSON.stringify(data.v)){
        obj[key]=data.v;
        changed=true;
      }
      metaMap[key]={ts:remoteTs,del:Boolean(data.del)};
    }else if(remoteTs<localTs){
      // this device has the newer version (e.g. it was changed offline): send it up
      if(!local) metaMap[key]={ts:localTs,del:!hasOwn(obj,key)};
      pushNow(name,key);
    }
  });
  if(isInitial){
    // anything this device knows about that the cloud has never seen gets uploaded
    Object.keys(obj).forEach(key=>{
      if(remoteKeys.has(key)) return;
      if(!metaMap[key]) metaMap[key]={ts:legacyTs(name,obj[key]),del:false};
      pushNow(name,key);
    });
    Object.keys(metaMap).forEach(key=>{
      if(!remoteKeys.has(key)&&metaMap[key].del) pushNow(name,key);
    });
  }
  saveSyncMeta();
  if(changed){
    persistMapLocal(name);
    scheduleSyncRender(name);
  }
}

function waitForFirebase(){
  return new Promise(resolve=>{
    if(window.weflixFirebaseReady) resolve(window.weflixCloud||null);
    else window.addEventListener("weflix-session-ready",()=>resolve(window.weflixCloud||null),{once:true});
  });
}
function requestCloudSync(user){ setTimeout(()=>{ startCloudSync(user); startSocial(user); },0); }
async function startCloudSync(user){
  if(!user||syncUser===user) return;
  stopCloudSync();
  const token=++syncStartToken;
  const cloud=await waitForFirebase();
  if(!cloud||token!==syncStartToken) return;
  if(syncMeta.owner&&syncMeta.owner!==user){
    // a different person logged in on this browser: start from their cloud data only,
    // so the previous person's list/progress never leaks into this account
    watchlist={}; likes={}; progress={};
    SYNC_MAPS.forEach(name=>{ syncMeta.maps[name]={}; persistMapLocal(name); });
    syncMeta.legacyImported=true;
    scheduleSyncRender("all");
  }
  syncMeta.owner=user;
  saveSyncMetaNow();
  if(!syncMeta.legacyImported&&window.weflixWatchlist){
    // one-time pickup of anything saved by the earlier "shared list" version
    try{
      const legacy=await Promise.race([
        window.weflixWatchlist.getAll(user),
        new Promise(resolve=>setTimeout(()=>resolve({}),6000))
      ]);
      let added=false;
      Object.keys(legacy||{}).forEach(key=>{
        if(!hasOwn(watchlist,key)&&!syncMeta.maps.watchlist[key]){ watchlist[key]=legacy[key]; added=true; }
      });
      if(added){ persistMapLocal("watchlist"); scheduleSyncRender("watchlist"); }
    }catch{}
    syncMeta.legacyImported=true;
    saveSyncMetaNow();
  }
  if(token!==syncStartToken) return;
  syncUser=user;
  syncUnsubs.push(cloud.watchProfile(user,data=>{
    applyProfile(user,data);
  }));
  if(pendingRoomCode){
    const code=pendingRoomCode;
    pendingRoomCode=null;
    setTimeout(()=>joinRoom(code),300);
  }
  SYNC_MAPS.forEach(name=>{
    let initial=true;
    const unsubscribe=cloud.watch(user,name,changes=>{
      applyRemoteChanges(name,changes,initial);
      initial=false;
    });
    syncUnsubs.push(unsubscribe);
  });
}
function stopCloudSync(){
  try{ stopSocial(); }catch{}
  syncStartToken++;
  flushPendingPushes();
  syncUnsubs.forEach(unsubscribe=>{ try{ unsubscribe(); }catch{} });
  syncUnsubs=[];
  syncUser=null;
  saveSyncMetaNow();
}

// ---- Keep what's on screen in step with changes that arrive from another device ----
function scheduleSyncRender(name){
  syncRenderPending.add(name);
  clearTimeout(syncRenderTimer);
  syncRenderTimer=setTimeout(runSyncRender,250);
}
function runSyncRender(){
  const names=new Set(syncRenderPending);
  syncRenderPending.clear();
  const all=names.has("all");
  const listChanged=all||names.has("watchlist");
  const likesChanged=all||names.has("likes");
  const progressChanged=all||names.has("progress");
  if(listChanged){
    refreshBookmarkButtons();
    if(viewKey==="list") loadWatchlistView(search.value.trim());
  }
  if(viewKey==="schedule"&&(listChanged||progressChanged)) refreshScheduleMine();
  if((listChanged||likesChanged)&&infoItem) syncInfoButtons(infoItem);
  if(!homeRows.hidden&&(listChanged||progressChanged)) refreshPersonalRows(progressChanged,listChanged);
}
function refreshBookmarkButtons(){
  document.querySelectorAll(".poster-bookmark-btn[data-key]").forEach(button=>{
    const inList=hasOwn(watchlist,button.dataset.key);
    button.classList.toggle("active",inList);
    setIcon(button,inList?"check":"plus");
    button.setAttribute("aria-label",inList?"Remove from My List":"Add to My List");
  });
}
function replaceHomeRow(id,newRow,afterId){
  const existing=document.getElementById(id);
  if(existing){
    if(newRow) existing.replaceWith(newRow); else existing.remove();
    return;
  }
  if(!newRow) return;
  const after=afterId&&document.getElementById(afterId);
  if(after) after.after(newRow); else homeRows.prepend(newRow);
}
async function refreshPersonalRows(doContinue,doList){
  if(homeRowsRendering){ homeRowsNeedRefresh=true; return; }
  const version=rowsVersion;
  if(doList){
    const listItems=Object.values(watchlist).sort((a,b)=>(b.addedAt||0)-(a.addedAt||0));
    replaceHomeRow("rowMyList",buildRow("My List",listItems,"rowMyList"),"rowContinue");
  }
  if(doContinue){
    try{
      const continueItems=await buildContinueWatchingItems();
      if(version!==rowsVersion||homeRows.hidden||homeRowsRendering) return;
      replaceHomeRow("rowContinue",buildRow("Continue Watching",continueItems.map(item=>({...item,_resume:item.resumeSelection})),"rowContinue",true),null);
    }catch{}
  }
}

const unavailableOverlay=document.querySelector("#playerUnavailable");
const retryPlayerBtn=document.querySelector("#retryPlayer");
const troubleButton=document.querySelector("#troubleButton");
const playerLoading=document.querySelector("#playerLoading");
let loadingTimer=null;
function hideUnavailable(){ unavailableOverlay.hidden=true; }
function showUnavailable(){
  unavailableOverlay.hidden=false; playerLoading.hidden=true; clearTimeout(loadingTimer);
  const link=document.querySelector("#openSourceLink");
  if(!link) return;
  // Some sites refuse to be shown inside any frame; for Direct sources, offer the link itself.
  const entry=activePlayerServer==="direct"?directSourceEntry(activeItem):null;
  link.hidden=!entry;
  if(entry) link.href=entry.url;
}
function armLoadingSpinner(){
  clearTimeout(loadingTimer);
  playerLoading.hidden=false;
  loadingTimer=setTimeout(()=>{ playerLoading.hidden=true; },3000);
}
function hideLoadingSpinner(){
  clearTimeout(loadingTimer);
  playerLoading.hidden=true;
}

function progressKey(item,seasonNumber=1,episodeNumber=1){
  if(item.type==="Movie") return "movie:"+item.tmdbId+":play";
  if(item.type==="TV") return "tv:"+item.tmdbId+":s"+seasonNumber+"e"+episodeNumber;
  return "anime:"+item.anilistId+":ep"+episodeNumber;
}
function savedSeconds(key){
  const row=progress[key];
  return row&&!row.completed?Math.max(0,Math.floor(Number(row.position)||0)):0;
}
function storeProgress(key,row){
  progress[key]=row;
  try { localStorage.setItem(PROGRESS_KEY,JSON.stringify(progress)); } catch {}
  markSynced("progress",key);
}
function episodeProgressKey(episode){
  if(episode.anilistId&&Number.isInteger(episode.anilistEpisode)) return "anime:"+episode.anilistId+":ep"+episode.anilistEpisode;
  if(episode.tmdbId&&Number.isInteger(episode.seasonNumber)&&Number.isInteger(episode.episodeNumber)) return "tv:"+episode.tmdbId+":s"+episode.seasonNumber+"e"+episode.episodeNumber;
  if(episode.tmdbId) return "movie:"+episode.tmdbId+":play";
  return episode.titleId+":"+episode.episodeId;
}
function anthraUrl(item,selection={}){
  let url;
  let seasonNumber=1;
  let episodeNumber=1;
  if(item.type==="Movie") url=new URL("/movie/"+item.tmdbId,PLAYER_ORIGIN);
  else if(item.type==="TV"){
    const last=progress["tv:"+item.tmdbId+":last"]||{};
    seasonNumber=selection.seasonNumber|| (Number.isInteger(last.seasonNumber)&&last.seasonNumber>0?last.seasonNumber:1);
    episodeNumber=selection.episodeNumber|| (Number.isInteger(last.episodeNumber)&&last.episodeNumber>0?last.episodeNumber:1);
    url=new URL("/tv/"+item.tmdbId+"/"+seasonNumber+"/"+episodeNumber,PLAYER_ORIGIN);
  } else {
    const last=progress["anime:"+item.anilistId+":last"]||{};
    episodeNumber=selection.episodeNumber|| (Number.isInteger(last.episodeNumber)&&last.episodeNumber>0?last.episodeNumber:1);
    url=new URL("/anime/"+item.anilistId+"/"+episodeNumber,PLAYER_ORIGIN);
  }
  url.searchParams.set("color","F0F1F3");
  const start=savedSeconds(progressKey(item,seasonNumber,episodeNumber));
  if(start) url.searchParams.set("t",String(start));
  return url.toString();
}

function watchlistKey(item){
  if(item.type==="YouTube") return "youtube:"+item.youtubeId;
  return (item.type==="Movie"?"movie":item.type==="TV"?"tv":"anime")+":"+(item.tmdbId||item.anilistId);
}
function isInWatchlist(item){ return Boolean(watchlist[watchlistKey(item)]); }
function toggleWatchlist(item){
  const key=watchlistKey(item);
  if(watchlist[key]){
    delete watchlist[key];
  }else{
    const {_resume,resumeSelection,...clean}=item;
    watchlist[key]={...clean,addedAt:Date.now()};
    logActivity("watchlist_add",item.title||item.name);
  }
  try { localStorage.setItem(WATCHLIST_KEY,JSON.stringify(watchlist)); } catch {}
  markSynced("watchlist",key);
  scheduleSyncRender("watchlist");
}

function isLiked(item){ return Boolean(likes[watchlistKey(item)]); }
function toggleLike(item){
  const key=watchlistKey(item);
  if(likes[key]) delete likes[key];
  else{
    const {_resume,resumeSelection,...clean}=item;
    likes[key]={...clean,likedAt:Date.now()};
  }
  try { localStorage.setItem(LIKES_KEY,JSON.stringify(likes)); } catch {}
  markSynced("likes",key);
  scheduleSyncRender("likes");
}

function pickDisplayGenre(result,type){
  if(type==="Anime"&&Array.isArray(result.genres)&&result.genres.length){
    if(selectedGenres&&selectedGenres.length){
      const genreMatch=result.genres.find(genreName=>selectedGenres.includes(genreName));
      if(genreMatch) return genreMatch;
      const tagMatch=Array.isArray(result.tags)&&result.tags.find(tagName=>selectedGenres.includes(tagName));
      if(tagMatch) return tagMatch;
    }
    return result.genres[0];
  }
  return result.genre;
}
function toItem(result,typeOverride){
  const type=typeOverride||view.type;
  const source=type==="Anime"?"anilist":"tmdb";
  return {
    title:result.title,
    type,
    tmdbId:source==="tmdb"?result.id:null,
    anilistId:source==="anilist"?result.id:null,
    episodes:source==="anilist"?result.episodes:null,
    year:result.year||"Year unknown",
    genre:pickDisplayGenre(result,type)||(type==="Movie"?"Movie":type==="TV"?"TV series":"Anime"),
    image:result.poster_path?(result.poster_path.startsWith("http")?result.poster_path:"https://image.tmdb.org/t/p/w500"+result.poster_path):"",
    backdrop:result.backdrop_path?(result.backdrop_path.startsWith("http")?result.backdrop_path:"https://image.tmdb.org/t/p/w1280"+result.backdrop_path):""
  };
}

function clearContinueWatchingProgress(item){
  const prefix=item.type==="Movie"?"movie:"+item.tmdbId:item.type==="TV"?"tv:"+item.tmdbId:"anime:"+item.anilistId;
  const removed=[];
  Object.keys(progress).forEach(key=>{
    if(key===prefix+":play"||key===prefix+":last"||key.startsWith(prefix+":s")||key.startsWith(prefix+":ep")){
      delete progress[key];
      removed.push(key);
    }
  });
  if(removed.length){
    try{ localStorage.setItem(PROGRESS_KEY,JSON.stringify(progress)); }catch{}
    removed.forEach(key=>markSynced("progress",key));
  }
  return removed.length>0;
}

// TMDB serves every poster in several widths; let the browser pick the smallest one that still
// looks sharp on this screen instead of always downloading the 500px version.
const TMDB_POSTER_RE=/^(https:\/\/image\.tmdb\.org\/t\/p\/)w\d+(\/.+)$/;
const GRID_POSTER_SIZES="(max-width:520px) 46vw, (max-width:850px) 31vw, 19vw";
const ROW_POSTER_SIZES="160px";
function setPosterSource(img,url,sizes){
  if(!url) return;
  const match=url.match(TMDB_POSTER_RE);
  if(match){
    img.srcset=match[1]+"w185"+match[2]+" 185w, "+match[1]+"w342"+match[2]+" 342w, "+match[1]+"w500"+match[2]+" 500w";
    img.sizes=sizes;
    img.src=match[1]+"w342"+match[2];
  }else{
    img.src=url;
  }
}
function makeStripCard(item){
  const card=makeCard(item);
  const poster=card.querySelector("img.poster-image");
  if(poster&&poster.srcset) poster.sizes="130px";
  return card;
}
function makeCard(item,showBadge=false,removable=false){
  const card=document.createElement("article"); card.className="poster-card";
  const wrap=document.createElement("div"); wrap.className="poster-wrap";
  const img=document.createElement("img"); img.className="poster-image";
  setPosterSource(img,item.image,GRID_POSTER_SIZES);
  if(!item.image) img.src="https://placehold.co/500x750/171923/ffffff?text="+encodeURIComponent(item.title);
  img.alt=item.title+" poster"; img.loading="lazy"; img.decoding="async";
  img.onerror=()=>{img.onerror=null;img.removeAttribute("srcset");img.removeAttribute("sizes");img.src="https://placehold.co/500x750/171923/ffffff?text="+encodeURIComponent(item.title)};
  const overlay=document.createElement("div"); overlay.className="poster-overlay";
  const playBtn=document.createElement("button"); playBtn.type="button"; playBtn.className="poster-play-btn"; setIcon(playBtn,"play");
  playBtn.setAttribute("aria-label","Play "+item.title);
  playBtn.addEventListener("click",event=>{event.stopPropagation();openPlayer(item)});
  const bookmarkBtn=document.createElement("button"); bookmarkBtn.type="button"; bookmarkBtn.className="poster-bookmark-btn";
  bookmarkBtn.dataset.key=watchlistKey(item);
  const inList=isInWatchlist(item);
  if(inList) bookmarkBtn.classList.add("active");
  setIcon(bookmarkBtn,inList?"check":"plus");
  bookmarkBtn.setAttribute("aria-label",inList?"Remove from My List":"Add to My List");
  bookmarkBtn.addEventListener("click",event=>{
    event.stopPropagation();
    toggleWatchlist(item);
    const nowIn=bookmarkBtn.classList.toggle("active");
    setIcon(bookmarkBtn,nowIn?"check":"plus");
    bookmarkBtn.setAttribute("aria-label",nowIn?"Remove from My List":"Add to My List");
    if(viewKey==="list"&&!nowIn){
      card.remove();
      if(!grid.children.length){
        const empty=document.createElement("p"); empty.className="empty-state";
        empty.textContent="Your list is empty — tap + on any title to save it here.";
        grid.append(empty);
        status.textContent="";
      }
    }
  });
  const ometa=document.createElement("div"); ometa.className="poster-overlay-meta"; ometa.textContent=item.year+" · "+item.genre;
  overlay.append(playBtn,bookmarkBtn,ometa);
  wrap.append(img,overlay);

  if(removable){
    const removeBtn=document.createElement("button"); removeBtn.type="button"; removeBtn.className="poster-remove-btn";
    removeBtn.innerHTML="&#10005;";
    removeBtn.setAttribute("aria-label","Remove "+item.title+" from Continue Watching");
    removeBtn.addEventListener("click",event=>{
      event.stopPropagation();
      clearContinueWatchingProgress(item);
      const strip=card.closest(".content-row-strip");
      card.remove();
      const section=strip&&strip.closest(".content-row");
      if(strip&&!strip.children.length&&section) section.remove();
      status.textContent="Removed from Continue Watching.";
    });
    wrap.append(removeBtn);
  }

  let previewFrame=null;
  let previewTimer=null;
  let previewToken=0;
  function clearPreview(){
    clearTimeout(previewTimer);
    if(previewFrame){ previewFrame.remove(); previewFrame=null; }
    img.style.visibility="";
  }
  wrap.addEventListener("mouseenter",()=>{
    const token=++previewToken;
    previewTimer=setTimeout(async ()=>{
      const trailerKey=await fetchTrailerKey(item);
      if(token!==previewToken||!trailerKey||previewFrame) return;
      previewFrame=document.createElement("iframe");
      previewFrame.className="poster-preview-frame";
      previewFrame.src="https://www.youtube.com/embed/"+trailerKey+"?autoplay=1&mute=1&controls=0&loop=1&playlist="+trailerKey+"&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3";
      previewFrame.setAttribute("allow","autoplay; encrypted-media");
      previewFrame.setAttribute("frameborder","0");
      previewFrame.title=item.title+" trailer preview";
      img.style.visibility="hidden";
      wrap.insertBefore(previewFrame,overlay);
    },600);
  });
  wrap.addEventListener("mouseleave",()=>{
    previewToken++;
    clearPreview();
  });

  if(showBadge&&item.type){
    const badge=document.createElement("span"); badge.className="poster-type-badge"; badge.textContent=item.type;
    wrap.append(badge);
  }
  const title=document.createElement("div"); title.className="poster-title"; title.textContent=item.title;
  card.addEventListener("click",()=>openInfo(item));
  card.append(wrap,title);
  return card;
}

function renderHero(item){
  heroItem=item||null;
  if(!item){
    heroTitle.textContent="No titles to feature yet";
    heroMeta.textContent="";
    heroBackdrop.style.backgroundImage="none";
    return;
  }
  heroEyebrow.textContent=view.eyebrow;
  heroTitle.textContent=item.title;
  heroMeta.textContent=item.year+" · "+item.genre+(item.type!=="Movie"&&item.episodes?" · "+item.episodes+" episodes":"");
  const bg=item.backdrop||item.image;
  heroBackdrop.style.backgroundImage=bg?"url('"+bg+"')":"none";
}
heroPlay.addEventListener("click",()=>{if(heroItem) openPlayer(heroItem)});
heroInfo.addEventListener("click",()=>{if(heroItem) openInfo(heroItem)});
window.addEventListener("scroll",()=>{topbar.classList.toggle("scrolled",window.scrollY>10)},{passive:true});

function pageHref(page,query=search.value.trim(),genre=currentGenreParam(),year=yearFilter.value,season=currentSeasonParam()){
  return routeHref({view:viewKey,page,q:query,genre,year,season,withUser:route.withUser});
}
function addPageLink(label,page,className=""){
  const anchor=document.createElement("a");
  anchor.href=pageHref(page); anchor.textContent=label;
  if(className) anchor.className=className;
  if(page===state.page) anchor.setAttribute("aria-current","page");
  pagination.append(anchor);
}
function renderPagination(){
  pagination.replaceChildren();
  if(state.totalPages<1) return;
  if(state.page>1) addPageLink("Previous",state.page-1,"page-step");
  const first=Math.max(1,state.page-2);
  const last=Math.min(state.totalPages,state.page+2);
  if(first>1){
    addPageLink("1",1);
    if(first>2){const gap=document.createElement("span");gap.textContent="…";gap.className="page-gap";pagination.append(gap);}
  }
  for(let page=first;page<=last;page++) addPageLink(String(page),page);
  if(last<state.totalPages){
    if(last<state.totalPages-1){const gap=document.createElement("span");gap.textContent="…";gap.className="page-gap";pagination.append(gap);}
    addPageLink(String(state.totalPages),state.totalPages);
  }
  if(state.page<state.totalPages) addPageLink("Next",state.page+1,"page-step");
}

function updateAddress(page,query,genre=currentGenreParam(),year=yearFilter.value,season=currentSeasonParam()){
  history.replaceState(null,"",routeHref({view:viewKey,page,q:query,genre,year,season,withUser:route.withUser})+location.hash);
}

function renderSkeletonCards(container,count=10){
  container.replaceChildren();
  for(let index=0;index<count;index++){
    const card=document.createElement("div"); card.className="poster-card skeleton";
    const wrap=document.createElement("div"); wrap.className="poster-wrap";
    card.append(wrap);
    container.append(card);
  }
}

let trendingAnimeHero=null;
async function featureTrendingAnime(version){
  try{
    if(!trendingAnimeHero){
      const trending=await fetchAnimeRow({sort:["TRENDING_DESC"]});
      const pick=trending.find(result=>result.backdrop_path)||trending[0];
      if(pick) trendingAnimeHero=toItem(pick,"Anime");
    }
    if(version!==requestVersion||!trendingAnimeHero) return Boolean(trendingAnimeHero);
    renderHero(trendingAnimeHero);
    heroEyebrow.textContent="#1 TRENDING ANIME";
    return true;
  }catch{ return false; }
}
async function loadCatalog(page=1,query=searchQuery,filters={genre:currentGenreParam(),year:yearFilter.value,season:currentSeasonParam()}){
  const version=++requestVersion;
  renderSkeletonCards(grid,10);
  pagination.replaceChildren();
  status.textContent="Loading titles…";
  // start the home rows and the anime banner right away, alongside the main grid
  const isHome=page===1&&!query&&!filters.genre&&!filters.year&&!filters.season;
  const animeHome=view.source==="anilist"&&isHome;
  renderHomeRows(isHome);
  const heroReady=animeHome?featureTrendingAnime(version):null;
  try{
    const payload=view.source==="anilist"?await fetchAnimeCatalog(page,query,filters):await fetchTmdbCatalog(view.apiType,page,query,filters);
    if(version!==requestVersion) return;
    state.page=Math.max(1,Number(payload.page)||page);
    state.totalPages=Math.max(1,Math.min(500,Number(payload.total_pages)||1));
    state.totalResults=Math.max(0,Number(payload.total_results)||0);
    if(state.page>state.totalPages){
      state.page=state.totalPages;
      updateAddress(state.page,query);
      return loadCatalog(state.page,query,filters);
    }
    const items=(payload.results||[]).map(result=>toItem(result));
    grid.replaceChildren();
    items.forEach(item=>grid.append(makeCard(item)));
    if(heroReady) heroReady.then(ok=>{ if(!ok&&version===requestVersion) renderHero(items[0]||null); });
    else renderHero(items[0]||null);
    if(payload.total_results===null){
      const filtered=Boolean(filters.genre||filters.year||filters.season);
      status.textContent=!items.length&&state.page===1
        ?(filtered?"No anime match all of those filters.":"No matching titles.")
        :"Page "+state.page+(payload.has_next_page?"":" · last page")+(filtered?" · matching all selected filters":"");
    }else{
      status.textContent=state.totalResults.toLocaleString()+" titles · Page "+state.page+" of "+state.totalPages;
    }
    if(!items.length){const empty=document.createElement("p");empty.className="empty-state";empty.textContent=query?"No matching titles.":"No titles found on this page.";grid.append(empty);}
    renderPagination();
    updateAddress(state.page,query,filters.genre,filters.year,filters.season);
  }catch(error){
    if(version!==requestVersion) return;
    status.textContent=error.message||"Could not load titles. Try again.";
    grid.replaceChildren();
    const retry=document.createElement("button"); retry.className="load-more"; retry.type="button"; retry.textContent="Retry";
    retry.addEventListener("click",()=>loadCatalog(page,query,filters));
    pagination.replaceChildren(retry);
  }
}

async function loadUnifiedSearch(query){
  const version=++requestVersion;
  renderSkeletonCards(grid,12);
  pagination.replaceChildren();
  status.textContent="Searching…";
  renderHomeRows(false);
  try{
    const [movies,tvShows,anime]=await Promise.all([
      fetchTmdbCatalog("movie",1,query).catch(()=>({results:[]})),
      fetchTmdbCatalog("tv",1,query).catch(()=>({results:[]})),
      fetchAnimeCatalog(1,query).catch(()=>({results:[]}))
    ]);
    if(version!==requestVersion) return;
    const items=[
      ...movies.results.map(result=>toItem(result,"Movie")),
      ...tvShows.results.map(result=>toItem(result,"TV")),
      ...anime.results.map(result=>toItem(result,"Anime"))
    ];
    state.page=1; state.totalPages=1; state.totalResults=items.length;
    grid.replaceChildren();
    items.forEach(item=>grid.append(makeCard(item,true)));
    renderHero(items[0]||null);
    status.textContent=items.length?items.length.toLocaleString()+" results across Movies, TV & Anime":"No matching titles.";
    if(!items.length){const empty=document.createElement("p");empty.className="empty-state";empty.textContent="No matching titles.";grid.append(empty);}
    pagination.replaceChildren();
    updateAddress(1,query,"","","");
  }catch(error){
    if(version!==requestVersion) return;
    status.textContent=error.message||"Could not search. Try again.";
    grid.replaceChildren();
  }
}

function loadWatchlistView(query=search.value.trim()){
  requestVersion++;
  pagination.replaceChildren();
  renderHomeRows(false);
  const items=Object.values(watchlist)
    .sort((a,b)=>(b.addedAt||0)-(a.addedAt||0))
    .filter(item=>!query||item.title.toLowerCase().includes(query.toLowerCase()));
  grid.replaceChildren();
  items.forEach(item=>grid.append(makeCard(item,true)));
  renderHero(items[0]||null);
  status.textContent=items.length?items.length.toLocaleString()+(items.length===1?" title saved":" titles saved"):"";
  if(!items.length){
    const empty=document.createElement("p"); empty.className="empty-state";
    empty.textContent=query?"No matching titles in your list.":"Your list is empty — tap + on any title to save it here.";
    grid.append(empty);
  }
  updateAddress(1,query,"","","");
}

async function surpriseMe(){
  if(!surpriseBtn||surpriseBtn.disabled) return;
  surpriseBtn.disabled=true;
  surpriseBtn.classList.add("is-rolling");
  setIcon(surpriseBtn,"dice","Picking…");
  try{
    const pool=["Movie","TV","Anime"];
    const type=pool[Math.floor(Math.random()*pool.length)];
    const randomPage=1+Math.floor(Math.random()*20);
    const fetchPage=page=>type==="Anime"
      ?fetchAnimeCatalog(page,"",{})
      :fetchTmdbCatalog(type==="Movie"?"movie":"tv",page,"",{});
    let results=(await fetchPage(randomPage)).results;
    if(!results.length) results=(await fetchPage(1)).results;
    if(!results.length) throw new Error("Couldn't find anything to surprise you with. Try again.");
    const pick=results[Math.floor(Math.random()*results.length)];
    const item=toItem(pick,type);
    openPlayer(item);
  }catch(error){
    status.textContent=error.message||"Couldn't find a surprise. Try again.";
  }finally{
    surpriseBtn.disabled=false;
    surpriseBtn.classList.remove("is-rolling");
    setIcon(surpriseBtn,"dice","Surprise Me");
  }
}
if(surpriseBtn) surpriseBtn.addEventListener("click",surpriseMe);

function runCatalog(page,query=search.value.trim()){
  if(viewKey==="list") return loadWatchlistView(query);
  if(viewKey==="schedule"){ renderScheduleDays(); renderSchedule(); return; }
  if(SOCIAL_VIEW.includes(viewKey)){ renderSocialViews(); return; }
  if(query) loadUnifiedSearch(query);
  else loadCatalog(page,query,{genre:currentGenreParam(),year:yearFilter.value,season:currentSeasonParam()});
}

async function buildContinueWatchingItems(){
  const seen={};
  Object.keys(progress).forEach(key=>{
    let match;
    if((match=key.match(/^movie:(\d+):play$/))){
      const row=progress[key];
      if(row&&!row.completed&&row.position>0){
        seen["movie:"+match[1]]={type:"Movie",id:match[1],ts:row.ts||0,selection:{}};
      }
    }else if((match=key.match(/^tv:(\d+):s(\d+)e(\d+)$/))){
      const row=progress[key];
      if(row&&!row.completed){
        const showKey="tv:"+match[1];
        const ts=row.ts||0;
        if(!seen[showKey]||ts>=seen[showKey].ts){
          seen[showKey]={type:"TV",id:match[1],ts,selection:{seasonNumber:Number(match[2]),episodeNumber:Number(match[3])}};
        }
      }
    }else if((match=key.match(/^anime:(\d+):ep(\d+)$/))){
      const row=progress[key];
      if(row&&!row.completed){
        const showKey="anime:"+match[1];
        const ts=row.ts||0;
        if(!seen[showKey]||ts>=seen[showKey].ts){
          seen[showKey]={type:"Anime",id:match[1],ts,selection:{episodeNumber:Number(match[2])}};
        }
      }
    }
  });
  const entries=Object.values(seen).sort((a,b)=>b.ts-a.ts).slice(0,10);
  const hydrated=await Promise.all(entries.map(async entry=>{
    try{
      const item=await fetchItemDetails(entry.type,entry.id);
      item.resumeSelection=entry.selection;
      return item;
    }catch{ return null; }
  }));
  return hydrated.filter(Boolean);
}

function wrapRowScroller(strip){
  let wrapper=strip.parentElement;
  if(!wrapper||!wrapper.classList.contains("row-scroller")){
    wrapper=document.createElement("div"); wrapper.className="row-scroller";
    if(strip.parentElement) strip.parentElement.insertBefore(wrapper,strip);
    wrapper.appendChild(strip);
    const prevBtn=document.createElement("button"); prevBtn.type="button"; prevBtn.className="row-arrow row-arrow-prev"; prevBtn.setAttribute("aria-label","Scroll left"); prevBtn.innerHTML="<span>&#10094;</span>";
    const nextBtn=document.createElement("button"); nextBtn.type="button"; nextBtn.className="row-arrow row-arrow-next"; nextBtn.setAttribute("aria-label","Scroll right"); nextBtn.innerHTML="<span>&#10095;</span>";
    prevBtn.addEventListener("click",()=>{ strip.scrollBy({left:-strip.clientWidth*0.85,behavior:"smooth"}); });
    nextBtn.addEventListener("click",()=>{ strip.scrollBy({left:strip.clientWidth*0.85,behavior:"smooth"}); });
    const updateArrows=()=>{
      const max=strip.scrollWidth-strip.clientWidth-2;
      prevBtn.classList.toggle("is-hidden",strip.scrollLeft<=2);
      nextBtn.classList.toggle("is-hidden",max<=2||strip.scrollLeft>=max);
    };
    strip.addEventListener("scroll",updateArrows,{passive:true});
    window.addEventListener("resize",updateArrows,{passive:true});
    wrapper.addEventListener("mouseenter",updateArrows);
    if(window.ResizeObserver){
      new ResizeObserver(updateArrows).observe(strip);
    }
    wrapper._updateArrows=updateArrows;
    wrapper.append(prevBtn,nextBtn);
  }
  requestAnimationFrame(()=>wrapper._updateArrows&&wrapper._updateArrows());
  return wrapper;
}

function buildRow(titleText,items,id,removable=false){
  if(!items.length) return null;
  const section=document.createElement("section"); section.className="content-row";
  if(id) section.id=id;
  const heading=document.createElement("h3"); heading.className="content-row-title"; heading.textContent=titleText;
  const strip=document.createElement("div"); strip.className="content-row-strip";
  items.forEach(item=>{
    const card=makeCard(item,true,removable);
    const poster=card.querySelector("img.poster-image");
    if(poster&&poster.srcset) poster.sizes=ROW_POSTER_SIZES;
    if(item.resumeSelection) card.addEventListener("click",event=>{
      if(event.target.closest(".poster-bookmark-btn")) return;
    },{capture:true});
    strip.append(card);
  });
  const wrapper=wrapRowScroller(strip);
  section.append(heading,wrapper);
  return section;
}

function makeSkeletonRow(){
  const placeholder=document.createElement("section"); placeholder.className="content-row is-loading";
  const title=document.createElement("div"); title.className="content-row-title skeleton-title";
  const strip=document.createElement("div"); strip.className="content-row-strip";
  renderSkeletonCards(strip,7);
  placeholder.append(title,strip);
  return placeholder;
}
async function renderHomeRows(active){
  const version=++rowsVersion;
  if(!active){
    homeRowsRendering=false;
    homeRows.hidden=true;
    homeRows.replaceChildren();
    return;
  }
  homeRowsRendering=true;
  homeRows.hidden=false;

  // Every row gets a slot in its final position straight away, all the downloads start at the
  // same time, and each row appears the moment its own data arrives (instead of one after another).
  const slots=[];
  const addSlot=(loader,skeleton)=>{
    const holder=skeleton?makeSkeletonRow():document.createElement("div");
    if(!skeleton) holder.hidden=true;
    slots.push({holder,loader});
  };
  const hasProgress=Object.keys(progress).length>0;
  addSlot(async()=>{
    const continueItems=await buildContinueWatchingItems();
    const row=buildRow("Continue Watching",continueItems.map(item=>({...item,_resume:item.resumeSelection})),"rowContinue",true);
    return row?[row]:[];
  },hasProgress);
  addSlot(async()=>{
    const listItems=Object.values(watchlist).sort((a,b)=>(b.addedAt||0)-(a.addedAt||0));
    const row=buildRow("My List",listItems,"rowMyList");
    return row?[row]:[];
  },false);
  addSlot(()=>buildBecauseYouWatchedRows(view.type,2),recentlyWatchedIds(view.type,true).length>0);
  addSlot(()=>buildPairHomeRow(view.type),false);
  addSlot(async()=>{
    const trendingRaw=view.source==="anilist"?await fetchAnimeRow({sort:["TRENDING_DESC"]}):await fetchTmdbRow("trending/"+view.apiType+"/week",{});
    const row=buildRow("Trending Now",trendingRaw.map(result=>toItem(result,view.type)));
    return row?[row]:[];
  },true);
  GENRES[viewKey].slice(0,4).forEach(genreDef=>addSlot(async()=>{
    const raw=view.source==="anilist"
      ?await fetchAnimeRow({genre:genreDef.id,sort:["POPULARITY_DESC"]})
      :await fetchTmdbRow("discover/"+view.apiType,{with_genres:String(genreDef.id),sort_by:"popularity.desc"});
    const row=buildRow(genreDef.label,raw.map(result=>toItem(result,view.type)));
    return row?[row]:[];
  },true));

  homeRows.replaceChildren(...slots.map(slot=>slot.holder));
  await Promise.all(slots.map(async slot=>{
    let rows=[];
    try{ rows=await slot.loader(); }catch{}
    if(version!==rowsVersion) return;
    if(rows&&rows.length) slot.holder.replaceWith(...rows);
    else slot.holder.remove();
  }));

  if(version!==rowsVersion) return;
  homeRowsRendering=false;
  if(homeRowsNeedRefresh){ homeRowsNeedRefresh=false; refreshPersonalRows(true,true); }
}

function fillOptions(select,options){
  select.replaceChildren();
  options.forEach(option=>{
    const element=document.createElement("option");
    element.value=String(option.value);
    element.textContent=option.label;
    select.append(element);
  });
}

function updateGenreFilterLabel(){
  if(!genreFilterLabel) return;
  if(!selectedGenres.length) genreFilterLabel.textContent="Select genre";
  else if(selectedGenres.length===1){
    const match=GENRES[viewKey].find(genreDef=>String(genreDef.id)===String(selectedGenres[0]));
    genreFilterLabel.textContent=match?match.label:"1 genre";
  }else{
    genreFilterLabel.textContent=selectedGenres.length+" genres selected";
  }
}

function renderGenreFilterOptions(){
  if(!genreFilterPanel) return;
  selectedGenres=selectedGenres.filter(value=>GENRES[viewKey].some(genreDef=>String(genreDef.id)===String(value)));
  genreFilterPanel.replaceChildren();
  GENRES[viewKey].forEach(genreDef=>{
    const row=document.createElement("label"); row.className="filter-checkbox-row";
    const box=document.createElement("input"); box.type="checkbox"; box.value=String(genreDef.id);
    box.checked=selectedGenres.includes(String(genreDef.id));
    const span=document.createElement("span"); span.textContent=genreDef.label;
    row.append(box,span);
    genreFilterPanel.append(row);
  });
  updateGenreFilterLabel();
}

if(genreFilterPanel) genreFilterPanel.addEventListener("change",event=>{
  if(event.target.type!=="checkbox") return;
  const value=event.target.value;
  if(event.target.checked){ if(!selectedGenres.includes(value)) selectedGenres.push(value); }
  else { selectedGenres=selectedGenres.filter(existing=>existing!==value); }
  updateGenreFilterLabel();
  markFiltersPending();
});
if(genreFilterBtn) genreFilterBtn.addEventListener("click",event=>{
  event.stopPropagation();
  const willOpen=genreFilterPanel.hidden;
  genreFilterPanel.hidden=!willOpen;
  genreFilterBtn.setAttribute("aria-expanded",String(willOpen));
});
document.addEventListener("click",event=>{
  if(genreFilterField&&!genreFilterField.contains(event.target)&&genreFilterPanel&&!genreFilterPanel.hidden){
    genreFilterPanel.hidden=true;
    genreFilterBtn.setAttribute("aria-expanded","false");
  }
});
document.addEventListener("keydown",event=>{
  if(event.key==="Escape"&&genreFilterPanel&&!genreFilterPanel.hidden){
    genreFilterPanel.hidden=true;
    genreFilterBtn.setAttribute("aria-expanded","false");
  }
});

function populateFilterOptions(){
  renderGenreFilterOptions();
  const currentYear=new Date().getFullYear();
  const yearOptions=[{value:"",label:"All Years"}];
  for(let year=currentYear+1;year>=1980;year--) yearOptions.push({value:String(year),label:String(year)});
  fillOptions(yearFilter,yearOptions);
  yearFilter.value=requestedYear||"";
  if(seasonFilterCatalog){
    const seasonOptions=[{value:"",label:"All Seasons"},{value:"WINTER",label:"Winter"},{value:"SPRING",label:"Spring"},{value:"SUMMER",label:"Summer"},{value:"FALL",label:"Fall"}];
    fillOptions(seasonFilterCatalog,seasonOptions);
    seasonFilterCatalog.value=requestedSeason||"";
  }
}

function renderEpisodeRow(number,title,details,image,seasonNumber=selectedSeason){
  const row=document.createElement("button");
  row.type="button";
  row.className="episode-row";
  const isActive=(activeItem.type==="TV"&&playingSeason===seasonNumber&&playingEpisode===number)||(activeItem.type==="Anime"&&playingEpisode===number);
  if(isActive) row.classList.add("active");
  const paddedNumber=String(number).padStart(2,"0");
  if(image){
    const stillWrap=document.createElement("span");
    stillWrap.className="episode-still-wrap";
    const still=document.createElement("img");
    still.className="episode-still";
    still.src="https://image.tmdb.org/t/p/w300"+image;
    still.alt="";
    still.loading="lazy";
    const stillNumber=document.createElement("span");
    stillNumber.className="episode-still-number";
    stillNumber.textContent=paddedNumber;
    const stillPlay=document.createElement("span");
    stillPlay.className="episode-still-play";
    setIcon(stillPlay,"play");
    stillWrap.append(still,stillNumber,stillPlay);
    row.append(stillWrap);
  }else{
    const badge=document.createElement("span");
    badge.className="episode-badge";
    badge.textContent=paddedNumber;
    row.append(badge);
  }
  const copy=document.createElement("span");
  copy.className="episode-copy";
  const name=document.createElement("strong");
  name.textContent=title||"Episode "+number;
  copy.append(name);
  if(details){
    const description=document.createElement("span");
    description.className="episode-description";
    description.textContent=details;
    copy.append(description);
  }
  const chevron=document.createElement("span");
  chevron.className="episode-chevron";
  setIcon(chevron,"chevron-right");
  chevron.setAttribute("aria-hidden","true");
  row.append(copy,chevron);
  row.addEventListener("click",()=>switchEpisode(number,seasonNumber));
  episodeList.append(row);
}

function renderEpisodeTile(number){
  const tile=document.createElement("button");
  tile.type="button";
  tile.className="episode-tile";
  if(playingEpisode===number) tile.classList.add("active");
  tile.textContent=number;
  tile.setAttribute("aria-label","Episode "+number);
  tile.addEventListener("click",()=>switchEpisode(number,1));
  episodeList.append(tile);
}

function renderEpisodeList(){
  episodeList.replaceChildren();
  const query=episodeSearch.value.trim().toLowerCase();
  if(!activeItem){return;}
  episodeList.classList.toggle("episode-grid",activeItem.type!=="TV");
  if(activeItem.type==="TV"){
    const matches=availableEpisodes.filter(episode=>{
      const number=String(episode.episode_number);
      return !query||number.includes(query)||episode.name.toLowerCase().includes(query)||(episode.overview||"").toLowerCase().includes(query);
    });
    matches.forEach(episode=>renderEpisodeRow(episode.episode_number,episode.name,
      [episode.runtime?episode.runtime+" min":"",episode.overview||""].filter(Boolean).join(" · "),episode.still_path,selectedSeason));
    episodeStatus.textContent=matches.length===availableEpisodes.length?availableEpisodes.length+" episodes":matches.length+" matching episodes";
    loadMoreEpisodes.hidden=true;
    if(!matches.length){const empty=document.createElement("p");empty.className="empty-state";empty.textContent="No matching episodes.";episodeList.append(empty);}
    return;
  }

  const count=Number(activeItem.episodes)||0;
  let episodeNumbers;
  if(/^\d+$/.test(query)){
    const requested=Number(query);
    episodeNumbers=requested>0&&(!count||requested<=count)?[requested]:[];
  }else{
    const limit=count?Math.min(count,visibleAnimeEpisodes):visibleAnimeEpisodes;
    episodeNumbers=Array.from({length:limit},(_,index)=>index+1);
    if(query) episodeNumbers=episodeNumbers.filter(number=>("episode "+number).includes(query));
  }
  episodeNumbers.forEach(number=>renderEpisodeTile(number));
  const shown=episodeNumbers.length;
  episodeStatus.textContent=count?"Showing "+Math.min(count,visibleAnimeEpisodes)+" of "+count+" episodes":("Showing "+shown+" episodes");
  loadMoreEpisodes.hidden=Boolean(count&&visibleAnimeEpisodes>=count)||/^\d+$/.test(query);
  if(!episodeNumbers.length){const empty=document.createElement("p");empty.className="empty-state";empty.textContent="No matching episodes.";episodeList.append(empty);}
}

async function loadTvEpisodes(showId,seasonNumber,version=episodeRequestVersion){
  episodeStatus.textContent="Loading episodes…";
  episodeList.replaceChildren();
  loadMoreEpisodes.hidden=true;
  try{
    const payload=await fetchTvEpisodes(showId,seasonNumber);
    if(version!==episodeRequestVersion) return;
    availableEpisodes=payload.episodes||[];
    renderEpisodeList();
  }catch(error){
    if(version!==episodeRequestVersion) return;
    episodeStatus.textContent=error.message||"Could not load episodes.";
  }
}

async function loadTvSeasons(item,preferredSeason){
  const version=++episodeRequestVersion;
  episodeStatus.textContent="Loading seasons…";
  seasonSelect.disabled=true;
  try{
    const payload=await fetchTvSeasons(item.tmdbId);
    if(version!==episodeRequestVersion) return;
    const seasons=payload.seasons||[];
    fillOptions(seasonSelect,seasons.map(season=>({value:season.season_number,label:season.name||"Season "+season.season_number})));
    if(!seasons.length){episodeStatus.textContent="No seasons listed for this show.";return;}
    selectedSeason=seasons.some(season=>season.season_number===preferredSeason)?preferredSeason:seasons[0].season_number;
    seasonSelect.value=String(selectedSeason);
    seasonSelect.disabled=false;
    await loadTvEpisodes(item.tmdbId,selectedSeason,version);
  }catch(error){
    if(version===episodeRequestVersion) episodeStatus.textContent=error.message||"Could not load seasons.";
  }
}

async function loadAnimeSeasons(item,preferredId){
  const version=++episodeRequestVersion;
  seasonSelect.disabled=true;
  episodeStatus.textContent="Loading seasons…";
  try{
    const payload=await fetchAnimeSeasons(item.anilistId);
    if(version!==episodeRequestVersion) return;
    animeSeasons=(payload.seasons||[]).map((season,index)=>({
      title:season.title,
      type:"Anime",
      anilistId:season.id,
      episodes:season.episodes,
      year:season.year||"Year unknown",
      genre:item.genre,
      image:season.poster_path||item.image,
      seasonNumber:index+1
    }));
    if(!animeSeasons.length) animeSeasons=[item];
    fillOptions(seasonSelect,animeSeasons.map(season=>({
      value:season.anilistId,
      label:/season/i.test(season.title)?season.title:"Season "+season.seasonNumber+" · "+season.title
    })));
    const selected=animeSeasons.find(season=>season.anilistId===preferredId)||animeSeasons.find(season=>season.anilistId===item.anilistId)||animeSeasons[0];
    seasonSelect.value=String(selected.anilistId);
    seasonSelect.disabled=false;
    activateAnimeSeason(selected,false);
  }catch(error){
    if(version!==episodeRequestVersion) return;
    animeSeasons=[item];
    fillOptions(seasonSelect,[{value:item.anilistId,label:"Season 1 · "+item.title}]);
    seasonSelect.value=String(item.anilistId);
    seasonSelect.disabled=false;
    episodeStatus.textContent=error.message||"Could not load anime seasons.";
    renderEpisodeList();
  }
}

function activateAnimeSeason(season,updatePlayer=true){
  // When the season list first loads for the title that's already playing, keep the episode
  // that was asked for (e.g. "Watch ep 11" from the schedule, or a watch-together room)
  // instead of resetting it to the last saved episode.
  const keepEpisode=!updatePlayer&&activeItem&&activeItem.anilistId===season.anilistId&&Number.isInteger(playingEpisode)&&playingEpisode>0;
  activeItem=season;
  playingSeason=season.seasonNumber||1;
  if(!keepEpisode){
    const last=progress["anime:"+season.anilistId+":last"]||{};
    playingEpisode=Number.isInteger(last.episodeNumber)&&last.episodeNumber>0?last.episodeNumber:1;
  }
  visibleAnimeEpisodes=50;
  episodeSearch.value="";
  document.querySelector("#playerTitle").textContent=season.title;
  if(updatePlayer){
    currentEpisode=null;
    frame.src=anthraUrl(season,{episodeNumber:playingEpisode});
    hideUnavailable();
    armLoadingSpinner();
    roomAfterLocalNav();
  }
  renderEpisodeList();
}

function switchEpisode(episodeNumber,seasonNumber=selectedSeason){
  if(!activeItem) return;
  currentEpisode=null;
  playingEpisode=episodeNumber;
  if(activeItem.type==="TV") playingSeason=seasonNumber;
  frame.src=anthraUrl(activeItem,{seasonNumber:playingSeason,episodeNumber:playingEpisode});
  hideUnavailable();
  armLoadingSpinner();
  renderEpisodeList();
  roomAfterLocalNav();
}

function attemptAutoplayNext(){
  if(!activeItem) return;
  if(activeItem.type==="TV"){
    const nextEpisode=playingEpisode+1;
    if(availableEpisodes.some(episode=>episode.episode_number===nextEpisode)){
      switchEpisode(nextEpisode,playingSeason);
      return;
    }
    const seasonOptions=Array.from(seasonSelect.options).map(option=>Number(option.value));
    const currentIndex=seasonOptions.indexOf(playingSeason);
    const nextSeason=currentIndex>=0?seasonOptions[currentIndex+1]:undefined;
    if(nextSeason!==undefined){
      selectedSeason=nextSeason;
      seasonSelect.value=String(nextSeason);
      loadTvEpisodes(activeItem.tmdbId,nextSeason,++episodeRequestVersion).then(()=>switchEpisode(1,nextSeason));
    }
  }else if(activeItem.type==="Anime"){
    const nextEpisode=playingEpisode+1;
    const count=Number(activeItem.episodes)||0;
    if(!count||nextEpisode<=count){
      switchEpisode(nextEpisode,1);
      return;
    }
    const currentIndex=animeSeasons.findIndex(season=>season.anilistId===activeItem.anilistId);
    const nextSeason=currentIndex>=0?animeSeasons[currentIndex+1]:undefined;
    if(nextSeason){
      seasonSelect.value=String(nextSeason.anilistId);
      activateAnimeSeason(nextSeason);
    }
  }
}

async function fetchRelatedItems(item){
  let raw=[];
  if(item.type==="Movie"){
    raw=mapTmdbResults((await tmdbFetch("movie/"+item.tmdbId+"/recommendations")).results);
  }else if(item.type==="TV"){
    raw=mapTmdbResults((await tmdbFetch("tv/"+item.tmdbId+"/recommendations")).results);
  }else if(item.type==="Anime"){
    const media=await fetchAnimeMedia(item.anilistId);
    const edges=(media.relations&&media.relations.edges)||[];
    const nodes=edges.map(edge=>edge.node).filter(node=>node&&node.type==="ANIME"&&Number.isInteger(node.id));
    raw=mapAnilistResults(nodes);
  }
  return raw.slice(0,12).map(result=>toItem(result,item.type));
}

async function loadMoreLikeThis(item){
  moreLikeThis.hidden=true;
  moreLikeThisStrip.replaceChildren();
  moreLikeThisStrip.scrollLeft=0;
  try{
    const related=await fetchRelatedItems(item);
    if(related.length){
      related.forEach(relatedItem=>moreLikeThisStrip.append(makeStripCard(relatedItem)));
      moreLikeThis.hidden=false;
      const wrapper=wrapRowScroller(moreLikeThisStrip);
      requestAnimationFrame(()=>wrapper._updateArrows&&wrapper._updateArrows());
    }
  }catch{}
}

async function loadInfoMoreLikeThis(item,version){
  try{
    const related=await fetchRelatedItems(item);
    if(version!==infoRequestVersion) return;
    infoMoreLikeThisStrip.replaceChildren();
    infoMoreLikeThisStrip.scrollLeft=0;
    if(related.length){
      related.forEach(relatedItem=>infoMoreLikeThisStrip.append(makeStripCard(relatedItem)));
      infoMoreLikeThis.hidden=false;
      const wrapper=wrapRowScroller(infoMoreLikeThisStrip);
      requestAnimationFrame(()=>wrapper._updateArrows&&wrapper._updateArrows());
    }
  }catch{}
}

function syncInfoButtons(item){
  const inList=isInWatchlist(item);
  infoListBtn.classList.toggle("active",inList);
  setIcon(infoListBtn,inList?"check":"plus");
  infoListBtn.setAttribute("aria-label",inList?"Remove from My List":"Add to My List");
  const liked=isLiked(item);
  infoLikeBtn.classList.toggle("active",liked);
  infoLikeBtn.setAttribute("aria-label",liked?"Remove like":"Like this title");
}

async function openInfo(item){
  const version=++infoRequestVersion;
  infoItem=item;
  if(typeof refreshInfoOursButton==="function"){ infoOursMenu.hidden=true; refreshInfoOursButton(); }
  infoTitle.textContent=item.title;
  infoBackdrop.style.backgroundImage=item.backdrop||item.image?"url('"+(item.backdrop||item.image)+"')":"none";
  infoTrailer.src="about:blank"; infoTrailer.hidden=true;
  infoMuteBtn.hidden=true; infoMuteBtn.dataset.muted="true"; setIcon(infoMuteBtn,"volume-x");
  infoMetaRow.replaceChildren();
  const yearBadge=document.createElement("span"); yearBadge.className="badge"; yearBadge.textContent=item.year||"Year unknown";
  infoMetaRow.append(yearBadge);
  infoOverview.textContent="Loading details…";
  infoCastStrip.replaceChildren();
  infoCastSection.hidden=true;
  infoGenres.textContent=item.genre||"—";
  infoTagsRow.hidden=true;
  infoTags.textContent="";
  infoMoreLikeThis.hidden=true;
  infoMoreLikeThisStrip.replaceChildren();
  syncInfoButtons(item);
  infoModal.classList.add("open"); infoModal.setAttribute("aria-hidden","false"); document.body.style.overflow="hidden";
  closeInfoBtn.focus();
  loadInfoMoreLikeThis(item,version);
  try{
    const details=await fetchInfoDetails(item);
    if(version!==infoRequestVersion) return;
    infoOverview.textContent=details.overview||"No description available.";
    infoGenres.textContent=details.genres.length?details.genres.join(", "):(item.genre||"—");
    if(details.tags&&details.tags.length){
      const filtered=details.tags.filter(tag=>selectedGenres.includes(tag));
      const rest=details.tags.filter(tag=>!selectedGenres.includes(tag));
      infoTags.textContent=[...filtered,...rest].slice(0,8).join(", ");
      infoTagsRow.hidden=false;
    }
    renderInfoCast(details.cast);
    if(details.runtime){
      const runtimeBadge=document.createElement("span"); runtimeBadge.className="badge"; runtimeBadge.textContent=details.runtime;
      infoMetaRow.append(runtimeBadge);
    }
    if(details.rating){
      const ratingBadge=document.createElement("span"); ratingBadge.className="badge badge-rating"; setIcon(ratingBadge,"star",details.rating);
      infoMetaRow.append(ratingBadge);
    }
    if(details.trailerKey){
      infoTrailer.src="https://www.youtube.com/embed/"+details.trailerKey+"?autoplay=1&mute=1&controls=0&loop=1&playlist="+details.trailerKey+"&modestbranding=1&rel=0&playsinline=1";
      infoTrailer.hidden=false;
      infoMuteBtn.hidden=false;
    }
  }catch{
    if(version!==infoRequestVersion) return;
    infoOverview.textContent="Couldn't load details for this title.";
  }
}

function closeInfo(){
  infoRequestVersion++;
  infoModal.classList.remove("open"); infoModal.setAttribute("aria-hidden","true");
  infoTrailer.src="about:blank"; infoTrailer.hidden=true;
  document.body.style.overflow="";
  infoItem=null;
  if(infoOursMenu) infoOursMenu.hidden=true;
}

infoPlay.addEventListener("click",()=>{ if(infoItem){ const item=infoItem; closeInfo(); openPlayer(item); } });
infoListBtn.addEventListener("click",()=>{
  if(!infoItem) return;
  toggleWatchlist(infoItem);
  syncInfoButtons(infoItem);
});
infoLikeBtn.addEventListener("click",()=>{
  if(!infoItem) return;
  toggleLike(infoItem);
  syncInfoButtons(infoItem);
});
infoMuteBtn.addEventListener("click",()=>{
  const muted=infoMuteBtn.dataset.muted!=="false";
  const nowMuted=!muted;
  infoMuteBtn.dataset.muted=String(nowMuted);
  setIcon(infoMuteBtn,nowMuted?"volume-x":"volume");
  infoTrailer.src=infoTrailer.src.replace(/([?&])mute=\d/,"$1mute="+(nowMuted?1:0));
});
closeInfoBtn.addEventListener("click",closeInfo);
infoModal.addEventListener("click",event=>{ if(event.target===infoModal) closeInfo(); });
document.addEventListener("keydown",event=>{ if(event.key==="Escape"&&infoModal.classList.contains("open")) closeInfo(); });

function openPlayer(item,selection={}){
  activeItem=item;
  logActivity("watching",item.title);
  document.querySelector("#playerTitle").textContent=item.title;
  frame.title="WeFlix player - "+item.title;
  currentEpisode=null;
  kind.textContent="NOW PLAYING";
  episodeBrowser.hidden=item.type!=="TV"&&item.type!=="Anime";
  episodeList.replaceChildren();
  episodeSearch.value="";
  const resumeSelection={...(item.resumeSelection||item._resume||{}),...selection};
  if(item.type==="TV"){
    const last=progress["tv:"+item.tmdbId+":last"]||{};
    playingSeason=resumeSelection.seasonNumber||(Number.isInteger(last.seasonNumber)&&last.seasonNumber>0?last.seasonNumber:1);
    playingEpisode=resumeSelection.episodeNumber||(Number.isInteger(last.episodeNumber)&&last.episodeNumber>0?last.episodeNumber:1);
    selectedSeason=playingSeason;
    availableEpisodes=[];
    seasonField.hidden=false;
    seasonSelect.disabled=true;
    fillOptions(seasonSelect,[{value:selectedSeason,label:"Season "+selectedSeason}]);
    loadTvSeasons(item,playingSeason);
  }else if(item.type==="Anime"){
    const last=progress["anime:"+item.anilistId+":last"]||{};
    playingEpisode=resumeSelection.episodeNumber||(Number.isInteger(last.episodeNumber)&&last.episodeNumber>0?last.episodeNumber:1);
    playingSeason=1;
    availableEpisodes=[];
    animeSeasons=[];
    seasonField.hidden=false;
    seasonSelect.disabled=true;
    fillOptions(seasonSelect,[{value:item.anilistId,label:"Loading seasons…"}]);
    loadAnimeSeasons(item,item.anilistId);
  }
  ensurePlayerExtras();
  playerPanel.classList.remove("is-expanded");
  if(playerSizeToggle){playerSizeToggle.textContent="Expand player";playerSizeToggle.setAttribute("aria-pressed","false");}
  if(item.type==="YouTube"){
    // YouTube links play in YouTube's own player, which Watch Together can keep in step
    playerServerChooser.hidden=true; playerFrameWrap.hidden=false; stopMainFrame(); stopEmbedFrame();
    activePlayerServer="direct"; updateServerNotice(); watchTogetherControl.hidden=false;
    directPlayer.hidden=false; directPlayer.src="youtube:"+item.youtubeId;
    if(!room||room.isHost) directPlayer.play().catch(()=>{});
  }
  else if(directSourceFor(item)&&(!room||room.isHost)) showPlayerServerChooser();
  else{playerServerChooser.hidden=true;playerFrameWrap.hidden=false;activePlayerServer="main";updateServerNotice();watchTogetherControl.hidden=false;stopAllPlayers();frame.hidden=false;frame.src=anthraUrl(item,resumeSelection);hideUnavailable();armLoadingSpinner();}
  hideUnavailable();
  armLoadingSpinner();
  modal.classList.add("open"); modal.setAttribute("aria-hidden","false"); document.body.style.overflow="hidden";
  document.querySelector("#closePlayer").focus();
  if(item.type==="YouTube"){ moreLikeThis.hidden=true; moreLikeThisStrip.replaceChildren(); }
  else loadMoreLikeThis(item);
  roomAfterLocalNav();
}
function closePlayer(){
  if(!modal.classList.contains("open")) return;
  flushPendingPushes();
  setTimeout(flushRatePrompts,400);
  if(room&&room.isHost) hostStepAway();
  else if(room) leaveRoom();
  hideUnavailable();
  hideLoadingSpinner();
  moreLikeThis.hidden=true;
  moreLikeThisStrip.replaceChildren();
  modal.classList.remove("open"); modal.setAttribute("aria-hidden","true"); stopAllPlayers(); frame.hidden=false; episodeBrowser.hidden=true; playerFrameWrap.hidden=false; if(playerServerChooser)playerServerChooser.hidden=true; if(playerServerNotice)playerServerNotice.hidden=true; if(playerSizeToggle){playerPanel.classList.remove("is-expanded");playerSizeToggle.textContent="Expand player";} activePlayerServer="main"; activeItem=null; episodeRequestVersion++; document.body.style.overflow="";
  updateRoomPill();
}

frame.addEventListener("load",()=>{
  if(frame.src.startsWith(PLAYER_ORIGIN+"/")) frame.contentWindow.postMessage({v:1,source:"anthra-host",type:"hello"},PLAYER_ORIGIN);
});
window.addEventListener("message",event=>{
  if(event.origin!==PLAYER_ORIGIN||event.source!==frame.contentWindow) return;
  const message=event.data;
  if(!message||message.v!==1||message.source!=="anthra") return;
  if(message.type==="episode"){
    hideUnavailable();
    hideLoadingSpinner();
    currentEpisode=message;
    if(activeItem?.type==="Anime"&&Number.isInteger(message.anilistEpisode)){
      const currentSeason=animeSeasons.find(season=>season.anilistId===message.anilistId);
      if(currentSeason&&currentSeason.anilistId!==activeItem.anilistId){
        activeItem=currentSeason;
        seasonSelect.value=String(currentSeason.anilistId);
        document.querySelector("#playerTitle").textContent=currentSeason.title;
      }
      playingEpisode=message.anilistEpisode;
      renderEpisodeList();
    }else if(activeItem?.type==="TV"&&Number.isInteger(message.seasonNumber)&&Number.isInteger(message.episodeNumber)){
      playingSeason=message.seasonNumber;
      playingEpisode=message.episodeNumber;
      if(playingSeason!==selectedSeason&&Array.from(seasonSelect.options).some(option=>Number(option.value)===playingSeason)){
        selectedSeason=playingSeason;
        seasonSelect.value=String(selectedSeason);
        loadTvEpisodes(activeItem.tmdbId,selectedSeason,++episodeRequestVersion);
      }else renderEpisodeList();
    }
    roomAfterLocalNav();
    return;
  }
  if(message.type==="state"){
    hideUnavailable();
    hideLoadingSpinner();
    roomReportState(message);
    const episode=currentEpisode&&currentEpisode.titleId===message.titleId&&currentEpisode.episodeId===message.episodeId?currentEpisode:message;
    const key=episodeProgressKey(episode);
    const previous=progress[key]||{};
    storeProgress(key,{position:Math.max(0,Number(message.currentTime)||0),duration:Math.max(0,Number(message.duration)||0),paused:Boolean(message.paused),completed:previous.completed===true||message.completed===true,ts:Date.now()});
    if(episode.anilistId&&Number.isInteger(episode.anilistEpisode)) storeProgress("anime:"+episode.anilistId+":last",{episodeNumber:episode.anilistEpisode,ts:Date.now()});
    else if(episode.tmdbId&&Number.isInteger(episode.seasonNumber)&&Number.isInteger(episode.episodeNumber)) storeProgress("tv:"+episode.tmdbId+":last",{seasonNumber:episode.seasonNumber,episodeNumber:episode.episodeNumber,ts:Date.now()});
    return;
  }
  if(message.type==="ended"&&currentEpisode){
    const key=episodeProgressKey(currentEpisode); const previous=progress[key]||{};
    storeProgress(key,{...previous,completed:true,position:previous.duration||previous.position||0,ts:Date.now()});
    if(room&&!room.isHost) return; // guests move on when the host does
    attemptAutoplayNext();
  }
});

const state={page:requestedPage,totalPages:1,totalResults:0};
document.querySelectorAll("nav[data-catalog-nav] a").forEach(anchor=>{
  if(anchor.dataset.view===viewKey) anchor.classList.add("active");
});
document.querySelector("#catalogTitle").textContent=view.title;
document.querySelector("#catalogEyebrow").textContent=view.eyebrow;
document.querySelector("#catalogNote").textContent=view.note;
search.placeholder=viewKey==="list"?"Search your list...":viewKey==="schedule"?"Search this week's anime...":viewKey==="friends"?"Search your friends...":viewKey==="ours"?"Search your Our List...":"Search "+view.title.toLowerCase()+"...";
search.value=searchQuery;
document.title="WeFlix | "+view.title;
document.querySelector(".catalog-filters").hidden=viewKey==="list"||viewKey==="schedule"||SOCIAL_VIEW.includes(viewKey);
if(seasonFilterField) seasonFilterField.hidden=viewKey!=="anime";
if(viewKey!=="list"&&viewKey!=="schedule"&&!SOCIAL_VIEW.includes(viewKey)) populateFilterOptions();
search.addEventListener("input",()=>{
  clearTimeout(searchTimer);
  searchTimer=setTimeout(()=>{
    runCatalog(1,search.value.trim());
  },300);
});
yearFilter.addEventListener("change",markFiltersPending);
if(seasonFilterCatalog) seasonFilterCatalog.addEventListener("change",markFiltersPending);
const applyFiltersBtn=document.querySelector("#applyFiltersBtn");
if(applyFiltersBtn) applyFiltersBtn.addEventListener("click",()=>{
  if(genreFilterPanel){ genreFilterPanel.hidden=true; if(genreFilterBtn) genreFilterBtn.setAttribute("aria-expanded","false"); }
  applyFiltersBtn.classList.remove("is-pending");
  if(!search.value.trim()) loadCatalog(1,"",{genre:currentGenreParam(),year:yearFilter.value,season:currentSeasonParam()});
});
  seasonSelect.addEventListener("change",()=>{
      if(!activeItem) return;
      if(activeItem.type==="TV"){
        selectedSeason=Number(seasonSelect.value);
        loadTvEpisodes(activeItem.tmdbId,selectedSeason,++episodeRequestVersion);
      }else if(activeItem.type==="Anime"){
        const season=animeSeasons.find(item=>item.anilistId===Number(seasonSelect.value));
        if(season) activateAnimeSeason(season);
      }
  });
  episodeSearch.addEventListener("input",renderEpisodeList);
  loadMoreEpisodes.addEventListener("click",()=>{
    if(activeItem?.type!=="Anime") return;
    visibleAnimeEpisodes+=50;
    renderEpisodeList();
  });
retryPlayerBtn.addEventListener("click",()=>{
  if(!activeItem) return;
  hideUnavailable();
  if(room&&!room.isHost){ guestResyncNow(); return; }
  armLoadingSpinner();
  if(activePlayerServer==="direct"&&directSourceKind(directSourceEntry(activeItem))==="embed"){ embedFrame.src=serverUrlFor("direct",activeItem); }
  else if(activePlayerServer==="direct"){ directPlayer.src=serverUrlFor("direct",activeItem); directPlayer.load(); directPlayer.play().catch(()=>{}); }
  else{ frame.src=serverUrlFor("main",activeItem); }
});
troubleButton.addEventListener("click",showUnavailable);
document.querySelector("#closePlayer").addEventListener("click",closePlayer);
modal.addEventListener("click",event=>{if(event.target===modal&&!room)closePlayer();});
document.addEventListener("keydown",event=>{if(event.key==="Escape")closePlayer();});
window.addEventListener("popstate",()=>location.reload());
document.querySelector("#year").textContent=new Date().getFullYear();
if(viewKey==="schedule") setTimeout(()=>loadScheduleView(),0);
else if(SOCIAL_VIEW.includes(viewKey)){ /* drawn by the friends module */ }
else if(viewKey==="list") loadWatchlistView(searchQuery);
else if(searchQuery) loadUnifiedSearch(searchQuery);
else loadCatalog(requestedPage,searchQuery,{genre:requestedGenre,year:requestedYear,season:requestedSeason});

// =====================================================================
// Profile pictures — picked from avatars built into the site: anime characters (AniList),
// show & movie posters (TMDB) and a set of original "classic" avatars. Saved per account
// in Firebase (users/{username}/profile/main) so it follows you to every device.
// =====================================================================
const AVATAR_CACHE_PREFIX="weflix.avatar.v1.";
const CLASSIC_AVATARS=[
  {bg:"linear-gradient(135deg,#e50914,#6d0409)",glyph:"popcorn"},
  {bg:"linear-gradient(135deg,#ff8a00,#e52e71)",glyph:"film"},
  {bg:"linear-gradient(135deg,#7f5af0,#2cb67d)",glyph:"ghost"},
  {bg:"linear-gradient(135deg,#00c6ff,#0072ff)",glyph:"wave"},
  {bg:"linear-gradient(135deg,#f7971e,#ffd200)",glyph:"bolt"},
  {bg:"linear-gradient(135deg,#ee0979,#ff6a00)",glyph:"flame"},
  {bg:"linear-gradient(135deg,#56ab2f,#a8e063)",glyph:"leaf"},
  {bg:"linear-gradient(135deg,#ff9a9e,#fad0c4)",glyph:"flower"},
  {bg:"linear-gradient(135deg,#141e30,#243b55)",glyph:"moon"},
  {bg:"linear-gradient(135deg,#c471f5,#fa71cd)",glyph:"sparkle"},
  {bg:"linear-gradient(135deg,#f12711,#f5af19)",glyph:"fox"},
  {bg:"linear-gradient(135deg,#434343,#111111)",glyph:"paw"},
  {bg:"linear-gradient(135deg,#1d976c,#93f9b9)",glyph:"gem"},
  {bg:"linear-gradient(135deg,#4568dc,#b06ab3)",glyph:"rocket"},
  {bg:"linear-gradient(135deg,#e96443,#904e95)",glyph:"bowl"},
  {bg:"linear-gradient(135deg,#00b09b,#96c93d)",glyph:"gamepad"},
  {bg:"linear-gradient(135deg,#536976,#292e49)",glyph:"sword"},
  {bg:"linear-gradient(135deg,#ffafbd,#ffc3a0)",glyph:"cat"}
];
let currentAvatar=null;
let currentAvatarUser=null;
let avatarSource="anime";
let avatarSearchTimer=null;
let avatarLoadToken=0;

function cachedAvatar(user){
  try{ return JSON.parse(localStorage.getItem(AVATAR_CACHE_PREFIX+user)||"null"); }catch{ return null; }
}
function cacheAvatar(user,avatar){
  try{ localStorage.setItem(AVATAR_CACHE_PREFIX+user,JSON.stringify(avatar||null)); }catch{}
}
function isSafeImageUrl(url){
  return typeof url==="string"&&/^https:\/\/(s4\.anilist\.co|image\.tmdb\.org|i\.ytimg\.com)\//.test(url);
}
function avatarFor(user){
  if(user&&user===currentAvatarUser) return currentAvatar;
  return user?cachedAvatar(user):null;
}
function renderAvatarInto(el,avatar,user){
  if(!el) return;
  el.replaceChildren();
  el.style.background="";
  el.classList.add("avatar");
  el.classList.remove("avatar-has-img");
  if(avatar&&avatar.kind==="img"&&isSafeImageUrl(avatar.url)){
    const img=document.createElement("img");
    img.src=avatar.url; img.alt=""; img.loading="lazy"; img.referrerPolicy="no-referrer";
    img.onerror=()=>renderAvatarInto(el,null,user);
    el.classList.add("avatar-has-img");
    el.append(img);
    return;
  }
  const classic=avatar&&avatar.kind==="classic"&&CLASSIC_AVATARS[avatar.id];
  if(classic){ el.style.background=classic.bg; el.append(icon(classic.glyph,"avatar-glyph")); return; }
  el.style.background="linear-gradient(135deg,#3b3e4b,#1b1d25)";
  el.textContent=(user||"?").charAt(0).toUpperCase();
}
function renderNavAvatar(){
  const user=loggedInUser();
  if(!user) return;
  const avatar=avatarFor(user);
  renderAvatarInto(document.querySelector("#navAvatar"),avatar,user);
  renderAvatarInto(document.querySelector("#settingsAvatar"),avatar,user);
}
function applyProfile(user,data){
  if(user!==loggedInUser()) return;
  const avatar=(data&&data.avatar)||null;
  currentAvatar=avatar;
  currentAvatarUser=user;
  cacheAvatar(user,avatar);
  renderNavAvatar();
  markSelectedAvatar();
  if(room) roomPublishAvatar();
}
function saveAvatar(avatar){
  const user=loggedInUser();
  if(!user) return;
  currentAvatar=avatar;
  currentAvatarUser=user;
  cacheAvatar(user,avatar);
  renderNavAvatar();
  markSelectedAvatar();
  if(room) roomPublishAvatar();
  const status=document.querySelector("#avatarStatus");
  const cloud=window.weflixCloud;
  if(!cloud){ status.textContent="Saved on this device — couldn't reach the server to sync it."; return; }
  status.textContent="Saving…";
  cloud.setProfile(user,{avatar,updatedAt:Date.now()})
    .then(()=>{ status.textContent="Profile picture updated."; })
    .catch(()=>{ status.textContent="Couldn't save — check your connection and try again."; });
}
function onSettingsOpened(){
  renderNavAvatar();
  document.querySelector("#avatarStatus").textContent="";
  setAvatarSource(avatarSource);
}
document.querySelectorAll("[data-settings-tab]").forEach(tab=>tab.addEventListener("click",()=>{
  const name=tab.dataset.settingsTab;
  document.querySelectorAll("[data-settings-tab]").forEach(other=>other.classList.toggle("is-active",other===tab));
  document.querySelectorAll("[data-settings-pane]").forEach(pane=>{ pane.hidden=pane.dataset.settingsPane!==name; });
}));
document.querySelectorAll("[data-avatar-source]").forEach(button=>button.addEventListener("click",()=>setAvatarSource(button.dataset.avatarSource)));
const avatarSearchInput=document.querySelector("#avatarSearch");
avatarSearchInput.addEventListener("input",()=>{
  clearTimeout(avatarSearchTimer);
  avatarSearchTimer=setTimeout(()=>loadAvatarOptions(avatarSearchInput.value.trim()),350);
});
function setAvatarSource(source){
  avatarSource=source;
  document.querySelectorAll("[data-avatar-source]").forEach(button=>button.classList.toggle("is-active",button.dataset.avatarSource===source));
  avatarSearchInput.hidden=source==="classic";
  avatarSearchInput.value="";
  avatarSearchInput.placeholder=source==="anime"?"Search anime characters…":"Search shows & movies…";
  loadAvatarOptions("");
}
async function loadAvatarOptions(query){
  const token=++avatarLoadToken;
  const grid=document.querySelector("#avatarGrid");
  const status=document.querySelector("#avatarStatus");
  if(avatarSource==="classic"){
    renderAvatarGroups([{heading:"",options:CLASSIC_AVATARS.map((_,index)=>({avatar:{kind:"classic",id:index},label:""}))}]);
    return;
  }
  grid.replaceChildren(...Array.from({length:12},()=>{
    const skeleton=document.createElement("div");
    skeleton.className="avatar-option-skeleton";
    return skeleton;
  }));
  try{
    const groups=avatarSource==="anime"?await fetchAnimeAvatarGroups(query):await fetchShowAvatarGroups(query);
    if(token!==avatarLoadToken) return;
    renderAvatarGroups(groups);
    if(!groups.some(group=>group.options.length)) status.textContent=query?"Nothing found for “"+query+"”.":"Couldn't load pictures right now.";
  }catch{
    if(token!==avatarLoadToken) return;
    grid.replaceChildren();
    status.textContent="Couldn't load pictures right now — try again in a moment.";
  }
}
function renderAvatarGroups(groups){
  const grid=document.querySelector("#avatarGrid");
  const nodes=[];
  const seen=new Set();
  groups.forEach(group=>{
    const options=group.options.filter(option=>{
      const key=JSON.stringify(option.avatar);
      if(seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if(!options.length) return;
    if(group.heading){
      const heading=document.createElement("p");
      heading.className="avatar-group-title";
      heading.textContent=group.heading;
      nodes.push(heading);
    }
    options.forEach(option=>nodes.push(makeAvatarOption(option)));
  });
  grid.replaceChildren(...nodes);
  grid.scrollTop=0;
  markSelectedAvatar();
}
function makeAvatarOption({avatar,label}){
  const button=document.createElement("button");
  button.type="button";
  button.className="avatar-option";
  button.dataset.avatar=JSON.stringify(avatar);
  button.title=label||"Avatar";
  button.setAttribute("aria-label","Use "+(label||"this picture")+" as your profile picture");
  const picture=document.createElement("span");
  renderAvatarInto(picture,avatar,loggedInUser());
  picture.classList.add("avatar-md");
  button.append(picture);
  if(label){
    const caption=document.createElement("span");
    caption.className="avatar-option-label";
    caption.textContent=label;
    button.append(caption);
  }
  button.addEventListener("click",()=>saveAvatar(avatar));
  return button;
}
function markSelectedAvatar(){
  const key=JSON.stringify(currentAvatar||null);
  document.querySelectorAll(".avatar-option").forEach(button=>button.classList.toggle("is-selected",button.dataset.avatar===key));
}
const ANILIST_DEFAULT_IMAGE=/\/default\.(jpg|png)$/i;
function characterOptions(characters){
  return (characters||[])
    .filter(character=>character&&character.image&&isSafeImageUrl(character.image.large)&&!ANILIST_DEFAULT_IMAGE.test(character.image.large))
    .map(character=>({avatar:{kind:"img",url:character.image.large},label:(character.name&&character.name.full)||"Character"}));
}
async function fetchAnimeAvatarGroups(query){
  const fields="id name{full} image{large}";
  if(query){
    const payload=await anilistFetch(`query($s:String){Page(perPage:36){characters(search:$s,sort:[FAVOURITES_DESC]){${fields}}}}`,{s:query.slice(0,60)});
    return [{heading:"Results",options:characterOptions(payload.data&&payload.data.Page&&payload.data.Page.characters)}];
  }
  const groups=[];
  const watchedIds=recentlyWatchedIds("Anime").slice(0,4).map(Number);
  if(watchedIds.length){
    try{
      const payload=await anilistFetch(`query($ids:[Int]){Page(perPage:4){media(id_in:$ids,type:ANIME){id title{english romaji} characters(sort:[ROLE,FAVOURITES_DESC],perPage:8){nodes{${fields}}}}}}`,{ids:watchedIds});
      const media=(payload.data&&payload.data.Page&&payload.data.Page.media)||[];
      media.sort((a,b)=>watchedIds.indexOf(a.id)-watchedIds.indexOf(b.id));
      media.forEach(entry=>{
        const title=(entry.title&&(entry.title.english||entry.title.romaji))||"your anime";
        groups.push({heading:"From "+title,options:characterOptions(entry.characters&&entry.characters.nodes)});
      });
    }catch{}
  }
  const payload=await anilistFetch(`query{Page(perPage:42){characters(sort:[FAVOURITES_DESC]){${fields}}}}`,{});
  groups.push({heading:"Popular characters",options:characterOptions(payload.data&&payload.data.Page&&payload.data.Page.characters)});
  return groups;
}
function posterOptions(results){
  return mapTmdbResults(results)
    .filter(result=>result.poster_path)
    .map(result=>({avatar:{kind:"img",url:"https://image.tmdb.org/t/p/w185"+result.poster_path},label:result.title}));
}
async function fetchShowAvatarGroups(query){
  if(query){
    const payload=await tmdbFetch("search/multi",{query:query.slice(0,80),include_adult:"false"});
    const results=(payload.results||[]).filter(result=>result.media_type==="movie"||result.media_type==="tv");
    return [{heading:"Results",options:posterOptions(results)}];
  }
  const groups=[];
  const mine=Object.values(watchlist)
    .filter(item=>item.type!=="Anime"&&typeof item.image==="string"&&item.image.startsWith("https://image.tmdb.org/"))
    .map(item=>({avatar:{kind:"img",url:item.image.replace("/w500/","/w185/")},label:item.title}));
  if(mine.length) groups.push({heading:"From My List",options:mine.slice(0,12)});
  const [shows,movies]=await Promise.all([tmdbFetch("trending/tv/week"),tmdbFetch("trending/movie/week")]);
  groups.push({heading:"Trending shows",options:posterOptions(shows.results).slice(0,18)});
  groups.push({heading:"Trending movies",options:posterOptions(movies.results).slice(0,18)});
  return groups;
}

// =====================================================================
// "Because you watched X" — recommendation rows seeded from what you've actually watched
// =====================================================================
// Did you actually finish it? The player reports how far in you are and how long it is, so
// 85% through counts (nobody has to sit through the credits). If the length is unknown, fall
// back to a long stretch: 70 min of a movie or 15 min of an episode.
function finishedWatching(row,isMovie){
  if(!row) return false;
  if(row.completed===true) return true;
  const position=Number(row.position)||0, duration=Number(row.duration)||0;
  if(duration>0) return position/duration>=0.85;
  return position>=(isMovie?70*60:15*60);
}
// titles you've watched, most recent first. finishedOnly: just the ones you got through (a
// movie finished, or at least one episode of a show finished)
function recentlyWatchedIds(type,finishedOnly=false){
  const prefix=type==="Movie"?"movie":type==="TV"?"tv":"anime";
  const latest={};
  Object.keys(progress).forEach(key=>{
    const match=key.match(/^(movie|tv|anime):(\d+):(play|s\d+e\d+|ep\d+)$/);
    if(!match||match[1]!==prefix) return;
    if(finishedOnly&&!finishedWatching(progress[key],match[1]==="movie")) return;
    const ts=Number((progress[key]||{}).ts)||0;
    if(!(match[2] in latest)||ts>latest[match[2]]) latest[match[2]]=ts;
  });
  return Object.keys(latest).sort((a,b)=>latest[b]-latest[a]);
}
async function fetchRecommendationsFor(type,id){
  if(type==="Anime"){
    const payload=await anilistFetch(`query($id:Int){Media(id:$id,type:ANIME){recommendations(sort:[RATING_DESC],perPage:20){nodes{mediaRecommendation{id title{english romaji} coverImage{large} bannerImage startDate{year} genres episodes isAdult}}}}}`,{id:Number(id)});
    const nodes=((((payload.data||{}).Media||{}).recommendations||{}).nodes)||[];
    return mapAnilistResults(nodes.map(node=>node&&node.mediaRecommendation).filter(media=>media&&!media.isAdult));
  }
  const payload=await tmdbFetch((type==="Movie"?"movie/":"tv/")+id+"/recommendations");
  return mapTmdbResults(payload.results);
}
const becauseCache={};
async function buildBecauseYouWatchedRows(type,maxRows){
  const watched=recentlyWatchedIds(type,true);            // only things you finished
  const watchedSet=new Set(recentlyWatchedIds(type));   // but never suggest anything you've started
  const rows=[];
  const lookups=watched.slice(0,maxRows+2).map(seedId=>{
    const cacheKey=type+":"+seedId;
    if(!becauseCache[cacheKey]){
      becauseCache[cacheKey]=Promise.all([fetchItemDetails(type,seedId),fetchRecommendationsFor(type,seedId)])
        .catch(error=>{ delete becauseCache[cacheKey]; throw error; });
    }
    return becauseCache[cacheKey].catch(()=>null);
  });
  for(const lookup of lookups){
    if(rows.length>=maxRows) break;
    const found=await lookup;
    if(!found) continue;
    const [seed,recommendations]=found;
    const items=recommendations.filter(result=>!watchedSet.has(String(result.id))).slice(0,16).map(result=>toItem(result,type));
    if(items.length<4) continue;
    const row=buildRow("Because you watched "+seed.title,items,"rowBecause"+rows.length);
    if(row) rows.push(row);
  }
  return rows;
}

// =====================================================================
// Watch together — the host is in charge. Everyone else automatically follows the host's
// title/episode, starts when the host presses play, pauses when the host pauses and jumps
// when the host skips. The video player can't be paused from outside, so a guest's player is
// put on hold (with a "Paused by host" screen) while the host is paused, and reloaded at the
// host's exact spot when the host plays again. The host can also kick, mute (chat), make
// someone else host, and re-sync everyone.
// =====================================================================
// Bump when a change makes rooms incompatible with older copies of the site. Rooms made before
// this existed: ones with a playback record are version 2; older ones (countdown-style) are 1.
// 3: rooms follow the host's server (Main or a Direct video file).
const ROOM_PROTOCOL=3;
const ROOM_MEMBER_INTERVAL=5000;   // how often each person's position is shared
const ROOM_HOST_INTERVAL=4000;     // how often the host re-sends playback while playing
const ROOM_HEARTBEAT=15000;
const ROOM_ONLINE_WINDOW=40000;
const ROOM_DRIFT_LIMIT=4;          // seconds out of sync before a guest is pulled back in line
const ROOM_RELOAD_COOLDOWN=15000;  // minimum gap between automatic catch-ups
const ROOM_HOST_GONE_GRACE=15000;  // host closed the room page: wait this long before someone takes over
const ROOM_HOST_SILENT_LIMIT=180000; // host's device stopped responding entirely for this long
const ROOM_LOAD_DELAY_KEY="weflix.room.loaddelay.v1";
const ROOM_AUTOPLAY_KEY="weflix.room.autoplay.v1";
const ROOM_CUE_LEAD=4;              // seconds of head start when the guest has to tap play
function savedAutoplay(){
  try{ const value=localStorage.getItem(ROOM_AUTOPLAY_KEY); return value==="yes"?true:value==="no"?false:null; }catch{ return null; }
}
function rememberAutoplay(works){
  if(!room) return;
  room.autoplay=works;
  try{ localStorage.setItem(ROOM_AUTOPLAY_KEY,works?"yes":"no"); }catch{}
}
function savedLoadDelay(){
  try{
    const raw=localStorage.getItem(ROOM_LOAD_DELAY_KEY);
    const value=raw==null?NaN:Number(raw);
    return Number.isFinite(value)&&value>=0&&value<=15?value:3;
  }catch{ return 3; }
}
let room=null;
let pendingRoomCode=(route.room||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6)||null;
const watchTogetherBtn=document.querySelector("#watchTogetherBtn");
const roomPanel=document.querySelector("#roomPanel");
const roomCodeEl=document.querySelector("#roomCode");
const roomMembersEl=document.querySelector("#roomMembers");
const roomMessagesEl=document.querySelector("#roomMessages");
const roomHintEl=document.querySelector("#roomHint");
const roomRoleEl=document.querySelector("#roomRole");
const roomResyncBtn=document.querySelector("#roomSyncBtn");
const roomSyncAllBtn=document.querySelector("#roomCountdownBtn");
const roomCopyBtn=document.querySelector("#roomCopyBtn");
const roomOverlay=document.querySelector("#roomCountdown");
const roomOverlayIcon=document.querySelector("#roomCountdownNum");
const roomOverlayText=document.querySelector("#roomCountdownText");
const roomChatInput=document.querySelector("#roomChatInput");
const roomYtForm=document.querySelector("#roomYtForm"), roomYtLink=document.querySelector("#roomYtLink"), roomYtError=document.querySelector("#roomYtError");
const roomChatSend=document.querySelector("#roomChatForm button[type=submit]");
const joinRoomModal=document.querySelector("#joinRoomModal");
const joinRoomInput=document.querySelector("#joinRoomCode");
const joinRoomError=document.querySelector("#joinRoomError");

function waitForRooms(){ return waitForFirebase().then(()=>window.weflixRooms||null); }
function randomRoomCode(){
  const chars="ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code="";
  crypto.getRandomValues(new Uint8Array(6)).forEach(byte=>{ code+=chars[byte%chars.length]; });
  return code;
}
function cleanRoomItem(item){
  const {_resume,resumeSelection,...rest}=item||{};
  return rest;
}
function sanitizeRoomItem(item){
  if(item&&item.type==="YouTube") return YOUTUBE_ID_RE.test(String(item.youtubeId||""))?youtubeItem(String(item.youtubeId),item.title):null;
  if(!item||!["Movie","TV","Anime"].includes(item.type)) return null;
  const tmdbId=Number(item.tmdbId), anilistId=Number(item.anilistId);
  if(item.type==="Anime"?!(Number.isInteger(anilistId)&&anilistId>0):!(Number.isInteger(tmdbId)&&tmdbId>0)) return null;
  const clean={
    title:String(item.title||"Untitled").slice(0,200),
    type:item.type,
    tmdbId:item.type==="Anime"?null:tmdbId,
    anilistId:item.type==="Anime"?anilistId:null,
    episodes:Number.isInteger(Number(item.episodes))?Number(item.episodes):null,
    year:String(item.year||"").slice(0,20),
    genre:String(item.genre||"").slice(0,40),
    image:isSafeImageUrl(item.image)?item.image:"",
    backdrop:isSafeImageUrl(item.backdrop)?item.backdrop:""
  };
  if(Number.isInteger(Number(item.seasonNumber))&&Number(item.seasonNumber)>0) clean.seasonNumber=Number(item.seasonNumber);
  return clean;
}
function sanitizeSelection(selection){
  const out={};
  const season=Number(selection&&selection.seasonNumber), episode=Number(selection&&selection.episodeNumber);
  if(Number.isInteger(season)&&season>0&&season<500) out.seasonNumber=season;
  if(Number.isInteger(episode)&&episode>0&&episode<10000) out.episodeNumber=episode;
  return out;
}
function sanitizePlayback(playback){
  if(!playback||typeof playback!=="object") return null;
  const pos=playback.pos==null||playback.pos===""?NaN:Number(playback.pos);
  return {
    key:String(playback.key||"").slice(0,200),
    pos:Number.isFinite(pos)&&pos>=0&&pos<100000?pos:null,
    paused:playback.paused!==false,
    browsing:playback.browsing===true,
    server:playback.server==="direct"?"direct":"main",
    seq:Number.isInteger(Number(playback.seq))?Number(playback.seq):0
  };
}
function cleanUserMap(map){
  const out={};
  if(map&&typeof map==="object") Object.entries(map).forEach(([user,value])=>{ if(user&&Number(value)>0) out[String(user).slice(0,60)]=Number(value); });
  return out;
}
function currentSelection(){
  if(!activeItem) return {};
  if(activeItem.type==="TV") return {seasonNumber:playingSeason,episodeNumber:playingEpisode};
  if(activeItem.type==="Anime") return {episodeNumber:playingEpisode};
  return {};
}
function roomKeyFor(item,selection){
  if(!item) return "";
  const sel=selection||{};
  return watchlistKey(item)+"|"+(sel.seasonNumber||"")+"|"+(sel.episodeNumber||"");
}
function describeSelection(item,selection){
  if(!item) return "something";
  const sel=selection||{};
  if(item.type==="TV") return item.title+" S"+(sel.seasonNumber||1)+" E"+(sel.episodeNumber||1);
  if(item.type==="Anime") return item.title+" ep "+(sel.episodeNumber||1);
  return item.title;
}
function formatClock(seconds){
  const total=Math.max(0,Math.floor(seconds||0));
  const hours=Math.floor(total/3600), minutes=Math.floor(total%3600/60), secs=total%60;
  return (hours?hours+":"+String(minutes).padStart(2,"0"):String(minutes))+":"+String(secs).padStart(2,"0");
}
function memberOnline(member){
  return Boolean(member)&&!member.leftAt&&Date.now()-(member.seen||0)<ROOM_ONLINE_WINDOW;
}
// Positions are estimated from when *this* device received an update, so it doesn't matter
// if two phones' clocks disagree.
function memberPosition(member){
  if(!room||!member||typeof member.pos!=="number") return null;
  const seen=room.memberSeen[member.user];
  const at=seen?seen.at:Date.now();
  return member.paused?member.pos:member.pos+Math.max(0,(Date.now()-at)/1000);
}
function myPosition(){
  if(!room||!room.myState) return null;
  return room.myState.paused?room.myState.pos:room.myState.pos+Math.max(0,(Date.now()-room.myState.at)/1000);
}
function hostPlayback(){
  if(!room||!room.data||!room.data.playback) return null;
  const playback=room.data.playback;
  if(playback.key!==roomKeyFor(room.data.item,room.data.selection)||playback.pos==null) return null;
  const pos=playback.paused?playback.pos:playback.pos+Math.max(0,(Date.now()-room.playbackAt)/1000);
  return {...playback,pos};
}
function isMutedIn(data,user){ return Boolean(data&&data.muted&&data.muted[user]); }
function showRoomHint(text,duration=7000){
  if(!room) return;
  roomHintEl.textContent=text;
  room.hintLockUntil=Date.now()+duration;
}
function addRoomSystemLine(text,iconName){
  if(!room) return;
  room.systemLines.push({system:true,text,iconName,ts:Date.now()});
  renderRoomMessages();
}

// ---- joining / leaving ----
async function createRoom(){
  const user=loggedInUser();
  if(!user||!activeItem) return;
  watchTogetherBtn.disabled=true;
  try{
    const rooms=await waitForRooms();
    if(!rooms) throw new Error("offline");
    let code=randomRoomCode();
    for(let attempt=0;attempt<4&&(await rooms.get(code));attempt++) code=randomRoomCode();
    const now=Date.now();
    const selection=currentSelection();
    const mine=room&&room.myState;
    await rooms.create(code,{
      code,host:user,createdAt:now,updatedAt:now,item:cleanRoomItem(activeItem),selection,
      playback:{key:roomKeyFor(activeItem,selection),pos:null,paused:true,browsing:false,server:roomServerNow(),seq:1,sentAt:now},
      syncSeq:0,kicked:{},muted:{},protocol:ROOM_PROTOCOL
    });
    await enterRoom(code,true);
    if(mine) room.myState=mine;
    // the server picker was drawn before the room existed: redraw it for room rules, and move off a
    // Direct embed (can't be synced) onto the main server
    if(activePlayerServer==="direct"&&roomServerNow()!=="direct") loadPlayerServer("main");
    else if(playerServerChooser&&!playerServerChooser.hidden) renderServerChoices(activeItem);
    addRoomSystemLine("Room created. You're the host — when you play, pause or skip, everyone follows. Copy the invite link and send it.");
  }catch{
    setIcon(watchTogetherBtn,"users","Couldn't start a room — try again");
    setTimeout(()=>{ if(!room) setIcon(watchTogetherBtn,"users","Watch together"); },3500);
  }finally{
    watchTogetherBtn.disabled=false;
  }
}
async function joinRoom(rawCode){
  const code=String(rawCode||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6);
  const fail=message=>{ openJoinRoomModal(code,message); };
  if(code.length!==6) return fail("Room codes are 6 letters/numbers.");
  const user=loggedInUser();
  if(!user){ pendingRoomCode=code; return; }
  const rooms=await waitForRooms();
  if(!rooms) return fail("Couldn't reach the server — try again in a moment.");
  let data;
  try{ data=await rooms.get(code); }catch{ return fail("Couldn't reach the server — try again in a moment."); }
  if(!data) return fail("No room with that code — double-check it.");
  if(cleanUserMap(data.kicked)[user]) return fail("The host removed you from this room.");
  const roomItem=sanitizeRoomItem(data.item);
  if(!roomItem) return fail("That room isn't playing anything valid.");
  closeJoinRoomModal();
  if(room&&room.code===code){ roomPanel.scrollIntoView({behavior:"smooth",block:"start"}); return; }
  if(room) await leaveRoom();
  const isHost=data.host===user;
  openPlayer(roomItem,sanitizeSelection(data.selection));
  await enterRoom(code,isHost);
  if(room&&!room.isHost) holdGuestPlayer("joining");
}
async function enterRoom(code,isHost){
  const rooms=window.weflixRooms;
  const user=loggedInUser();
  const key=roomKeyFor(activeItem,currentSelection());
  const now=Date.now();
  room={
    code,user,isHost:Boolean(isHost),data:null,members:{},memberSeen:{},messages:[],systemLines:[],unsubs:[],
    joinedAt:now,myKey:key,myState:null,lastMemberWrite:0,lastPaused:null,
    published:null,publishSeq:1,playbackAt:now,playbackSeq:null,handledSyncSeq:null,
    guestLoaded:false,lastGuestLoad:0,loadTarget:null,loadCalibrated:true,loadDelay:savedLoadDelay(),
    autoplay:savedAutoplay(),cueAt:0,cueTimer:null,startedSinceLoad:false,lastFollow:0,followKey:"",
    holdReason:"",tapHintShown:false,hintLockUntil:0,heartbeat:null,ticker:null,memberChips:{},claimingHost:false,firstMembers:true
  };
  showRoomPanel(code);
  await rooms.setMember(code,user,{user,avatar:avatarFor(user)||null,joinedAt:now,seen:now,leftAt:null,pos:null,paused:true,ts:now,key,protocol:ROOM_PROTOCOL}).catch(()=>{});
  if(!room||room.code!==code) return;
  room.unsubs.push(rooms.watchRoom(code,onRoomData));
  room.unsubs.push(rooms.watchMembers(code,onRoomMembers));
  room.unsubs.push(rooms.watchMessages(code,messages=>{ if(room){ room.messages=messages; renderRoomMessages(); } }));
  room.heartbeat=setInterval(()=>{
    if(room) rooms.setMember(room.code,room.user,{seen:Date.now(),leftAt:null}).catch(()=>{});
  },ROOM_HEARTBEAT);
  room.ticker=setInterval(()=>{ guestTick(); renderRoomMembers(); updateRoomPill(); socialRoomTick(); },1000);
}
async function leaveRoom(){
  if(!room) return;
  const left=room;
  room=null;
  left.unsubs.forEach(unsubscribe=>{ try{ unsubscribe(); }catch{} });
  clearInterval(left.heartbeat);
  clearInterval(left.ticker);
  clearInterval(left.cueTimer);
  hideRoomPanel();
  // a guest whose player was on hold gets it back where they were
  if(!left.isHost&&!left.guestLoaded&&activePlayerServer!=="direct"&&activeItem&&modal.classList.contains("open")){
    const pos=left.myState?left.myState.pos:(left.data&&left.data.playback&&left.data.playback.pos)||0;
    reloadPlayerAt(pos);
  }
  if(window.weflixRooms){
    try{ await window.weflixRooms.setMember(left.code,left.user,{leftAt:Date.now(),seen:Date.now()}); }catch{}
  }
}
window.addEventListener("pagehide",()=>{
  if(room&&window.weflixRooms) window.weflixRooms.setMember(room.code,room.user,{leftAt:Date.now()}).catch(()=>{});
});

// ---- room updates ----
function onRoomData(data){
  if(!room) return;
  if(!data){ addRoomSystemLine("This room no longer exists."); return; }
  const previous=room.data;
  const playback=sanitizePlayback(data.playback);
  room.data={
    item:sanitizeRoomItem(data.item),
    selection:sanitizeSelection(data.selection),
    host:String(data.host||"").slice(0,60),
    playback,
    syncSeq:Number(data.syncSeq)||0,
    kicked:cleanUserMap(data.kicked),
    muted:cleanUserMap(data.muted),
    versionMismatch:""
  };
  // A room made by an out-of-date copy of WeFlix (e.g. a tab left open for days) never sends the
  // playback info this version follows, so guests would wait forever. Say so instead.
  const protocol=Number(data.protocol)||(data.playback?2:1);
  room.data.versionMismatch=protocol<ROOM_PROTOCOL?"host":protocol>ROOM_PROTOCOL?"me":"";
  if(!room.isHost&&room.data.versionMismatch&&!(previous&&previous.versionMismatch===room.data.versionMismatch)){
    if(room.data.versionMismatch==="host") addRoomSystemLine(room.data.host+"'s WeFlix is out of date, so your players can't sync. Ask "+room.data.host+" to refresh the page (or close and reopen the app), then start a new room.","refresh");
    else{ addRoomSystemLine("This room was made with a newer version of WeFlix. Reload the page, then rejoin.","refresh"); updateAvailable=true; showUpdateBanner(); }
  }
  // remember when this device heard about the host's position (see memberPosition)
  if(playback&&(!previous||!previous.playback||previous.playback.seq!==playback.seq||previous.playback.pos!==playback.pos||previous.playback.paused!==playback.paused)) room.playbackAt=Date.now();

  if(room.data.kicked[room.user]){
    const code=room.code;
    leaveRoom();
    openJoinRoomModal("","The host removed you from room "+code+".");
    return;
  }
  const wasHost=room.isHost;
  room.isHost=room.data.host===room.user;
  if(room.isHost) room.claimingHost=false;
  if(previous){
    if(previous.host!==room.data.host) addRoomSystemLine(room.isHost?"You're the host now — everyone follows your player.":room.data.host+" is the host now.");
    if(!previous.muted[room.user]&&room.data.muted[room.user]) addRoomSystemLine("The host muted you in chat.");
    if(previous.muted[room.user]&&!room.data.muted[room.user]) addRoomSystemLine("The host unmuted you.");
    if(!room.isHost&&playback&&playback.browsing&&!(previous.playback&&previous.playback.browsing)) addRoomSystemLine(room.data.host+" is choosing what to watch next.","film");
    if(!room.isHost&&previous.playback&&playback&&!playback.browsing&&previous.playback.key===playback.key&&previous.playback.seq!==playback.seq){
      if(playback.paused&&!previous.playback.paused) addRoomSystemLine(room.data.host+" paused"+(playback.pos!=null?" at "+formatClock(playback.pos):"")+".","pause");
      else if(!playback.paused&&previous.playback.paused) addRoomSystemLine(room.data.host+" pressed play"+(playback.pos!=null?" at "+formatClock(playback.pos):"")+".","play");
      else if(!playback.paused) addRoomSystemLine(room.data.host+" skipped to "+formatClock(playback.pos)+".","forward");
    }
  }
  if(room.isHost&&!wasHost){
    // just became host: make sure our own player is running, then take over the remote
    room.published=null;
    hideRoomOverlay();
    if(!room.guestLoaded&&activeItem){ const pb=hostPlayback(); reloadPlayerAt(pb?pb.pos:(room.myState?room.myState.pos:0)); }
    room.guestLoaded=true;
  }
  updateRoomRoleUi();
  guestTick();
  renderRoomMembers();
  renderRoomMessages();
}
function onRoomMembers(members,fromCache){
  if(!room) return;
  const before=room.members;
  const now=Date.now();
  room.members=members;
  Object.values(members).forEach(member=>{
    const seen=room.memberSeen[member.user];
    if(!seen||seen.ts!==member.ts||seen.pos!==member.pos) room.memberSeen[member.user]={ts:member.ts,pos:member.pos,at:now};
    if(member.user===room.user||room.firstMembers) return;
    const previous=before[member.user];
    if(memberOnline(member)&&(!previous||previous.leftAt)) addRoomSystemLine(member.user+" joined the room.");
    if(previous&&!previous.leftAt&&member.leftAt&&!(room.data&&room.data.kicked[member.user])) addRoomSystemLine(member.user+" left the room.");
  });
  room.firstMembers=false;
  // Only take over when the host has really gone: they closed the room/page (and didn't come
  // back within a few seconds) or their device has been silent for minutes. A host who just
  // switched apps to send the invite link (their phone pauses the tab) keeps the room.
  // Never decide from this device's partial local copy of the member list.
  if(!fromCache&&room.data&&hostHasGone(members[room.data.host])){
    const successor=Object.values(members).filter(member=>memberOnline(member)&&!room.data.kicked[member.user]).sort((a,b)=>(a.joinedAt||0)-(b.joinedAt||0))[0];
    if(successor&&successor.user===room.user&&window.weflixRooms&&room.data.host!==room.user&&!room.claimingHost){
      room.claimingHost=true;
      setTimeout(()=>{ if(room) room.claimingHost=false; },15000);
      window.weflixRooms.update(room.code,{host:room.user,item:cleanRoomItem(activeItem),selection:currentSelection(),updatedAt:Date.now()}).catch(()=>{});
      addRoomSystemLine("The host left, so you're the host now.");
    }
  }
  renderRoomMembers();
}

// The host closed the player to find something else: keep the room, tell everyone they're
// browsing, and whatever they open next becomes the room's title.
function hostStepAway(){
  if(!room||!room.isHost||!window.weflixRooms) return;
  const now=Date.now();
  const pos=myPosition();
  room.publishSeq++;
  room.published=null;
  room.myKey="";
  room.myState=null;
  window.weflixRooms.update(room.code,{playback:{key:roomKeyFor(activeItem,currentSelection()),pos:pos==null?null:Math.round(pos*10)/10,paused:true,browsing:true,server:roomServerNow(),seq:room.publishSeq,sentAt:now},updatedAt:now}).catch(()=>{});
  window.weflixRooms.setMember(room.code,room.user,{pos:null,paused:true,ts:now,key:"",seen:now}).catch(()=>{});
}
const roomPill=document.querySelector("#roomPill");
const roomPillLabel=document.querySelector("#roomPillLabel");
function updateRoomPill(){
  if(!roomPill) return;
  const show=Boolean(room)&&!modal.classList.contains("open");
  roomPill.hidden=!show;
  if(show){
    const others=Object.values(room.members).filter(member=>member&&member.user!==room.user&&memberOnline(member)).length;
    roomPillLabel.textContent="Room "+room.code+(room.isHost?" · pick something and everyone follows":"")+(others?" · "+others+" watching with you":"");
  }
}
if(roomPill){
  document.querySelector("#roomPillBack").addEventListener("click",()=>{
    if(!room) return;
    if(room.data&&room.data.item) openPlayer(room.data.item,room.data.selection);
  });
  document.querySelector("#roomPillLeave").addEventListener("click",()=>{ leaveRoom(); });
}
function hostHasGone(host){
  if(!room||Date.now()-room.joinedAt<ROOM_HOST_GONE_GRACE) return false;
  if(!host) return false;
  const now=Date.now();
  if(host.leftAt&&now-host.leftAt>ROOM_HOST_GONE_GRACE&&(host.seen||0)<=host.leftAt) return true;
  return now-(host.seen||0)>ROOM_HOST_SILENT_LIMIT;
}
// when a backgrounded tab comes back, say "still here" straight away
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible"&&room&&window.weflixRooms){
    window.weflixRooms.setMember(room.code,room.user,{seen:Date.now(),leftAt:null}).catch(()=>{});
    guestTick();
  }
});

// ---- host: publish what the host's player is doing ----
function publishPlayback(pos,paused,discontinuity){
  if(!room||!room.isHost||!window.weflixRooms||!activeItem) return;
  const now=Date.now();
  if(discontinuity) room.publishSeq++;
  const key=roomKeyFor(activeItem,currentSelection());
  room.published={key,pos,paused,at:now};
  window.weflixRooms.update(room.code,{playback:{key,pos:pos==null?null:Math.round(pos*10)/10,paused,browsing:false,server:roomServerNow(),seq:room.publishSeq,sentAt:now},updatedAt:now}).catch(()=>{});
}
// called whenever this device starts a title or changes episode
function roomAfterLocalNav(){
  updateRoomPill();
  flushRatePrompts();
  if(!room||!activeItem||!window.weflixRooms) return;
  const key=roomKeyFor(activeItem,currentSelection());
  if(key===room.myKey) return;
  room.myKey=key;
  room.lastPaused=null;
  room.myState=null;
  const now=Date.now();
  window.weflixRooms.setMember(room.code,room.user,{key,seen:now,pos:null,paused:true,ts:now,leftAt:null}).catch(()=>{});
  if(room.isHost){
    room.publishSeq++;
    room.published={key,pos:null,paused:true,at:now};
    window.weflixRooms.update(room.code,{item:cleanRoomItem(activeItem),selection:currentSelection(),playback:{key,pos:null,paused:true,browsing:false,server:roomServerNow(),seq:room.publishSeq,sentAt:now},updatedAt:now}).catch(()=>{});
    addRoomSystemLine("Everyone's switching to "+describeSelection(activeItem,currentSelection())+".");
  }else if(room.data&&room.data.item&&key!==roomKeyFor(room.data.item,room.data.selection)){
    showRoomHint(room.data.host+" is in control of what plays — taking you back.",5000);
    room.lastFollow=0;
    setTimeout(guestTick,1200);
  }
}
// called for every position update the player sends
function roomReportState(message){
  if(!room||!window.weflixRooms) return;
  const pos=Math.max(0,Number(message.currentTime)||0);
  const paused=Boolean(message.paused);
  const now=Date.now();
  const firstAfterLoad=!message.direct&&!room.isHost&&room.loadTarget!=null&&!paused;
  room.myState={pos,paused,at:now};
  if(!message.direct&&!room.isHost&&!paused&&!room.startedSinceLoad&&room.guestLoaded){
    room.startedSinceLoad=true;
    // started on its own within a few seconds of loading → this device can auto-start
    if(!room.cueAt&&now-room.lastGuestLoad<7000&&room.autoplay!==true) rememberAutoplay(true);
    // started well before the countdown finished, without anyone tapping → it auto-starts after all
    if(room.cueAt&&now<room.cueAt-2500&&now-room.lastGuestLoad<9000) rememberAutoplay(true);
    stopCue();
  }
  // guests: learn how long this device's player takes to start, so catch-ups land on time
  if(firstAfterLoad){
    const pb=hostPlayback();
    if(pb&&!pb.paused&&Math.abs(pos-room.loadTarget)<8){
      const behind=pb.pos-pos;
      room.loadDelay=Math.min(15,Math.max(0,room.loadDelay+behind*0.7));
      try{ localStorage.setItem(ROOM_LOAD_DELAY_KEY,room.loadDelay.toFixed(2)); }catch{}
    }
    room.loadTarget=null;
  }
  if(!room.isHost&&!paused){ room.tapHintShown=false; if(room.holdReason==="starting"||room.holdReason==="cue") hideRoomOverlay(); }
  const pausedChanged=room.lastPaused!==null&&paused!==room.lastPaused;
  room.lastPaused=paused;
  if(room.isHost){
    const last=room.published;
    const key=roomKeyFor(activeItem,currentSelection());
    const expected=last&&last.pos!=null?(last.paused?last.pos:last.pos+(now-last.at)/1000):null;
    const jump=expected==null||Math.abs(pos-expected)>3;
    const discontinuity=!last||last.key!==key||last.paused!==paused||jump;
    if(discontinuity||(!paused&&now-last.at>=ROOM_HOST_INTERVAL)) publishPlayback(pos,paused,discontinuity);
  }
  if(!pausedChanged&&now-room.lastMemberWrite<ROOM_MEMBER_INTERVAL) return;
  room.lastMemberWrite=now;
  window.weflixRooms.setMember(room.code,room.user,{pos,paused,ts:now,seen:now,leftAt:null,key:roomKeyFor(activeItem,currentSelection())}).catch(()=>{});
}
function roomPublishAvatar(){
  if(room&&window.weflixRooms) window.weflixRooms.setMember(room.code,room.user,{avatar:avatarFor(room.user)||null}).catch(()=>{});
}
function reloadPlayerAt(seconds){
  if(!activeItem) return;
  if(activeItem.type==="YouTube"){
    stopMainFrame(); stopEmbedFrame();
    if(playerServerChooser) playerServerChooser.hidden=true;
    playerFrameWrap.hidden=false; activePlayerServer="direct"; updateServerNotice();
    const url="youtube:"+activeItem.youtubeId;
    directPlayer.hidden=false;
    if(directPlayer.getAttribute("src")!==url) directPlayer.src=url;
    directPlayer.currentTime=Math.max(0,seconds||0);
    directPlayer.play().catch(()=>{});
    hideUnavailable();
    return;
  }
  const url=new URL(anthraUrl(activeItem,currentSelection()));
  if(seconds>1) url.searchParams.set("t",String(Math.floor(seconds))); else url.searchParams.delete("t");
  currentEpisode=null;
  // rooms always play on the main server: make sure its player is the one showing (a guest who
  // joined a title that has a Direct source may still have the Main/Direct picker up)
  stopEmbedFrame(); stopDirectPlayer();
  if(playerServerChooser) playerServerChooser.hidden=true;
  playerFrameWrap.hidden=false; frame.hidden=false; activePlayerServer="main"; updateServerNotice();
  frame.src=url.toString();
  hideUnavailable();
  armLoadingSpinner();
}

// ---- guests: follow the host ----
function showRoomOverlay(iconName,text,reason){
  if(!room) return;
  room.holdReason=reason;
  roomOverlay.classList.remove("is-cue");
  setIcon(roomOverlayIcon,iconName);
  roomOverlayText.textContent=text;
  roomOverlay.classList.toggle("is-solid",reason!=="starting"&&reason!=="tap");
  roomOverlay.classList.toggle("is-tap",reason==="tap");
  roomOverlay.hidden=false;
}
function hideRoomOverlay(){
  roomOverlay.hidden=true;
  roomOverlay.classList.remove("is-solid","is-cue","is-tap");
  if(room) room.holdReason="";
}
// put the guest's player on hold (it can't be paused from outside, so it's unloaded)
function holdGuestPlayer(reason,pos){
  if(!room||room.isHost) return;
  if(frame.src&&frame.src!=="about:blank") frame.src="about:blank";
  if(!directPlayer.paused) directPlayer.pause();
  if(playerServerChooser) playerServerChooser.hidden=true;
  playerFrameWrap.hidden=false;
  stopCue();
  room.guestLoaded=false;
  room.loadTarget=null;
  hideLoadingSpinner();
  hideUnavailable();
  const host=room.data?room.data.host:"the host";
  if(reason==="paused") showRoomOverlay("pause","Paused by "+host+(pos!=null?" at "+formatClock(pos):""),reason);
  else if(reason==="joining") showRoomOverlay("users","Joining "+host+"…",reason);
  else if(reason==="browsing") showRoomOverlay("film",host+" is picking something to watch…",reason);
  else if(reason==="outdated-host") showRoomOverlay("refresh",host+"'s WeFlix is out of date, so you can't sync. Ask "+host+" to refresh the page (or close and reopen the app), then start a new room.",reason);
  else if(reason==="outdated-me") showRoomOverlay("refresh","This room needs the latest WeFlix. Reload the page, then rejoin.",reason);
  else showRoomOverlay("hourglass","Waiting for "+host+" to press play",reason);
}
function stopCue(){
  if(!room) return;
  clearInterval(room.cueTimer);
  room.cueTimer=null;
  room.cueAt=0;
  if(room.holdReason==="cue") hideRoomOverlay();
}
function runCue(){
  if(!room||!room.cueAt) return;
  const left=(room.cueAt-Date.now())/1000;
  if(left>0.15){
    roomOverlayIcon.textContent=String(Math.ceil(left));
    roomOverlayText.textContent="Tap play in the player when this hits 0";
  }else{
    setIcon(roomOverlayIcon,"play");
    roomOverlayText.textContent="Tap play now!";
  }
}
// load the guest's player at the host's spot. If this device's player starts by itself, aim
// for where the host will be once it has loaded. If it needs a tap, load a few seconds ahead
// and count down to the exact moment the host reaches that spot.
function loadGuestAt(hostPos,why){
  if(!room||room.isHost||!activeItem) return;
  stopCue();
  const needsTap=room.autoplay===false;
  const lead=needsTap?Math.max(ROOM_CUE_LEAD,room.loadDelay+3):room.loadDelay;
  const target=Math.max(0,Math.floor(hostPos+lead)); // the player only takes whole seconds
  room.guestLoaded=true;
  room.startedSinceLoad=false;
  room.lastGuestLoad=Date.now();
  room.loadTarget=needsTap?null:target;
  room.tapHintShown=false;
  reloadPlayerAt(target);
  if(needsTap){
    room.cueAt=Date.now()+(target-hostPos)*1000;
    room.holdReason="cue";
    roomOverlay.classList.remove("is-solid");
    roomOverlay.classList.add("is-cue");
    roomOverlay.hidden=false;
    runCue();
    room.cueTimer=setInterval(()=>{
      if(!room||!room.cueAt) return;
      runCue();
      if(Date.now()>room.cueAt+4000) stopCue();
    },150);
    return;
  }
  showRoomOverlay("play",why==="drift"?"Catching up with "+room.data.host+"…":"Starting with "+room.data.host+" at "+formatClock(target)+"…","starting");
  setTimeout(()=>{ if(room&&room.holdReason==="starting") hideRoomOverlay(); },2500);
}
function guestTick(){
  if(!room||room.isHost||!room.data||!room.data.item) return;
  const now=Date.now();
  const data=room.data;
  const hostKey=roomKeyFor(data.item,data.selection);
  if(data.versionMismatch&&data.host!==room.user){
    const reason=data.versionMismatch==="host"?"outdated-host":"outdated-me";
    if(room.guestLoaded||room.holdReason!==reason) holdGuestPlayer(reason);
    return;
  }
  if(data.playback&&data.playback.browsing){
    if(room.guestLoaded||room.holdReason!=="browsing") holdGuestPlayer("browsing");
    return;
  }
  // 1. be on the same title/episode as the host
  if(roomKeyFor(activeItem,currentSelection())!==hostKey){
    if(room.followKey===hostKey&&now-room.lastFollow<8000) return;
    room.followKey=hostKey;
    room.lastFollow=now;
    addRoomSystemLine("Following "+data.host+" to "+describeSelection(data.item,data.selection)+".");
    openPlayer(data.item,data.selection);
    holdGuestPlayer("waiting");
    return;
  }
  // 2. be on the same server as the host
  if(roomServerFor(data)==="direct"){ guestFollowDirect(data); return; }
  if(activePlayerServer==="direct"){ stopDirectPlayer(); activePlayerServer="main"; updateServerNotice(); frame.hidden=false; room.guestLoaded=false; }
  const pb=hostPlayback();
  // 2. host hasn't started yet, or is paused → hold
  if(!pb||pb.paused){
    const reason=pb?"paused":"waiting";
    if(room.guestLoaded||room.holdReason!==reason||(pb&&roomOverlayText.textContent.indexOf(formatClock(pb.pos))<0)) holdGuestPlayer(reason,pb?pb.pos:null);
    room.playbackSeq=pb?pb.seq:room.playbackSeq;
    return;
  }
  // 3. host is playing
  const target=pb.pos;
  if(!room.guestLoaded){ room.playbackSeq=pb.seq; room.handledSyncSeq=data.syncSeq; loadGuestAt(target,"start"); return; }
  if(room.handledSyncSeq==null) room.handledSyncSeq=data.syncSeq;
  if(data.syncSeq!==room.handledSyncSeq){
    room.handledSyncSeq=data.syncSeq;
    room.playbackSeq=pb.seq;
    const mine=myPosition();
    // Only force a full reload when paused, not yet playing, or clearly drifted — otherwise this
    // button was just interrupting someone who was already fine.
    if(mine==null||!room.myState||room.myState.paused||Math.abs(mine-target)>2.5){
      loadGuestAt(target,"sync");
    }else{
      showRoomOverlay("sync","Synced with "+(room.data.host||"host"),"starting");
      setTimeout(()=>{ if(room&&room.holdReason==="starting") hideRoomOverlay(); },1400);
    }
    return;
  }
  const mine=myPosition();
  const hostJumped=room.playbackSeq!==pb.seq;
  room.playbackSeq=pb.seq;
  if(mine==null||!room.myState||room.myState.at<room.lastGuestLoad){
    // loaded but not playing. If it was meant to start by itself and didn't, this device
    // needs a tap: remember that and reload a few seconds ahead with a tap countdown.
    if(!room.cueAt&&room.autoplay!==false&&now-room.lastGuestLoad>9000){
      rememberAutoplay(false);
      loadGuestAt(target,"cue");
    }else if(room.autoplay===false&&!room.cueAt&&now-room.lastGuestLoad>20000&&!room.tapHintShown){
      room.tapHintShown=true;
      showRoomHint("Missed the countdown? Tap “Re-sync me” for another go.",12000);
    }
    return;
  }
  const drift=mine-pb.pos;
  if(Math.abs(drift)>ROOM_DRIFT_LIMIT&&(hostJumped||now-room.lastGuestLoad>ROOM_RELOAD_COOLDOWN)){
    loadGuestAt(target,"drift");
  }
}
// Guests following a host on a Direct video file: same file, kept in step directly (seek/play/pause).
function seekDirect(pos){ try{ directPlayer.currentTime=Math.max(0,pos); }catch{} }
function guestFollowDirect(data,force){
  const url=directSourceFor(data.item);
  if(activePlayerServer!=="direct"||directPlayer.hidden||directPlayer.getAttribute("src")!==url){
    stopMainFrame(); stopEmbedFrame(); stopCue();
    if(playerServerChooser) playerServerChooser.hidden=true;
    playerFrameWrap.hidden=false; activePlayerServer="direct";
    directPlayer.hidden=false; directPlayer.src=url; directPlayer.load();
    hideUnavailable();
  }
  room.guestLoaded=true;
  const pb=hostPlayback();
  if(!pb||pb.paused){
    if(!directPlayer.paused) directPlayer.pause();
    if(pb&&pb.pos!=null&&Math.abs(directPlayer.currentTime-pb.pos)>1) seekDirect(pb.pos);
    const reason=pb?"paused":"waiting";
    if(room.holdReason!==reason||(pb&&roomOverlayText.textContent.indexOf(formatClock(pb.pos))<0)){
      const host=data.host||"the host";
      if(reason==="paused") showRoomOverlay("pause","Paused by "+host+" at "+formatClock(pb.pos),reason);
      else showRoomOverlay("hourglass","Waiting for "+host+" to press play",reason);
    }
    return;
  }
  const youtube=data.item&&data.item.type==="YouTube";
  const off=Math.abs(directPlayer.currentTime-pb.pos);
  // YouTube needs a moment to buffer after a jump, so aim a little ahead of the host
  if(force||(youtube?off>1.2&&Date.now()-(room.lastDirectSeek||0)>4000:off>2)){ seekDirect(pb.pos+(youtube?1:0)); room.lastDirectSeek=Date.now(); }
  if(directPlayer.paused){
    if(room.holdReason==="tap"&&!force) return; // waiting for a tap; don't spam play()
    directPlayer.play().then(()=>{ if(room&&room.holdReason) hideRoomOverlay(); })
      .catch(()=>{ if(room) showRoomOverlay("play","Tap to start watching with "+(data.host||"the host"),"tap"); });
  }else if(room.holdReason) hideRoomOverlay();
}
if(roomOverlay) roomOverlay.addEventListener("click",()=>{
  if(!room||room.holdReason!=="tap"||!room.data) return;
  hideRoomOverlay();
  guestFollowDirect(room.data,true); // a real tap, so play() is allowed now
});
function guestResyncNow(){
  if(!room||room.isHost) return;
  if(room.data&&roomServerFor(room.data)==="direct"){ guestFollowDirect(room.data,true); return; }
  const pb=hostPlayback();
  if(!pb){ showRoomHint(room.data?room.data.host+" hasn't pressed play yet.":"Waiting for the host."); return; }
  if(pb.paused){ holdGuestPlayer("paused",pb.pos); return; }
  loadGuestAt(pb.pos,"sync");
}

// ---- host controls ----
function hostSyncEveryone(){
  if(!room||!room.isHost||!window.weflixRooms) return;
  roomSyncAllBtn.disabled=true;
  setTimeout(()=>{ roomSyncAllBtn.disabled=false; },4000);
  if(room.myState) publishPlayback(myPosition(),room.myState.paused,true);
  window.weflixRooms.update(room.code,{syncSeq:(room.data.syncSeq||0)+1,updatedAt:Date.now()})
    .then(()=>showRoomHint("Everyone's being lined up with you.",4000))
    .catch(()=>showRoomHint("Couldn't reach the room — check your connection."));
}
function hostSetMuted(user,muted){
  if(!room||!room.isHost||!window.weflixRooms) return;
  window.weflixRooms.update(room.code,{muted:{[user]:muted?Date.now():0},updatedAt:Date.now()}).catch(()=>{});
  addRoomSystemLine((muted?"You muted ":"You unmuted ")+user+".",muted?"volume-x":"volume");
}
function hostKick(user){
  if(!room||!room.isHost||!window.weflixRooms||user===room.user) return;
  const now=Date.now();
  window.weflixRooms.update(room.code,{kicked:{[user]:now},updatedAt:now}).catch(()=>{});
  window.weflixRooms.setMember(room.code,user,{leftAt:now}).catch(()=>{});
  addRoomSystemLine("You removed "+user+" from the room.","logout");
}
function hostMakeHost(user){
  if(!room||!room.isHost||!window.weflixRooms||user===room.user) return;
  window.weflixRooms.update(room.code,{host:user,updatedAt:Date.now()}).catch(()=>{});
}

// ---- UI ----
function showRoomPanel(code){
  roomPanel.hidden=false;
  modal.classList.add("in-room");
  roomCodeEl.textContent=code;
  roomMembersEl.replaceChildren();
  roomMessagesEl.replaceChildren();
  roomHintEl.textContent="";
  roomMembersEl.dataset.code=code;
  setIcon(watchTogetherBtn,"users","Room "+code);
  watchTogetherBtn.classList.add("is-active");
  updateRoomPill();
}
function hideRoomPanel(){
  roomPanel.hidden=true;
  modal.classList.remove("in-room");
  hideRoomOverlay();
  modal.classList.remove("room-guest-mode");
  roomChatInput.disabled=false;
  roomChatSend.disabled=false;
  roomChatInput.placeholder="Say something…";
  setIcon(watchTogetherBtn,"users","Watch together");
  watchTogetherBtn.classList.remove("is-active");
  if(roomPill) roomPill.hidden=true;
}
function updateRoomRoleUi(){
  if(!room||!room.data) return;
  roomResyncBtn.hidden=room.isHost;
  roomSyncAllBtn.hidden=!room.isHost;
  roomYtForm.hidden=!room.isHost;
  if(!room.isHost) roomYtError.hidden=true;
  modal.classList.toggle("room-guest-mode",!room.isHost);
  roomRoleEl.textContent=room.isHost
    ?"You're the host — play, pause and skip in your player and everyone follows."
    :room.data.host+" is the host and controls playback. Your player follows them automatically.";
  const muted=isMutedIn(room.data,room.user);
  roomChatInput.disabled=muted;
  roomChatSend.disabled=muted;
  roomChatInput.placeholder=muted?"The host muted you":"Say something…";
}
function makeChipButton(label,title,handler){
  const button=document.createElement("button");
  button.type="button";
  button.className="room-member-action";
  setIcon(button,label);
  button.title=title;
  button.setAttribute("aria-label",title);
  button.addEventListener("click",event=>{ event.stopPropagation(); handler(button); });
  return button;
}
function renderRoomMembers(){
  if(!room) return;
  const data=room.data||{kicked:{},muted:{}};
  const hostName=data.host;
  const hostKey=data.item?roomKeyFor(data.item,data.selection):"";
  const myKey=roomKeyFor(activeItem,currentSelection());
  const pb=hostPlayback();
  const people=Object.values(room.members)
    .filter(member=>member&&member.user&&(member.user===room.user||memberOnline(member)||(member.user===hostName&&!member.leftAt))&&!data.kicked[member.user])
    .sort((a,b)=>(a.user===hostName?-1:b.user===hostName?1:(a.joinedAt||0)-(b.joinedAt||0)));
  const present=new Set();
  people.forEach(member=>{
    const user=String(member.user).slice(0,60);
    present.add(user);
    const isMe=user===room.user;
    let chip=room.memberChips[user];
    if(!chip){
      const element=document.createElement("div");
      const picture=document.createElement("span");
      picture.classList.add("avatar-sm");
      const text=document.createElement("div");
      text.className="room-member-text";
      const name=document.createElement("strong");
      const status=document.createElement("small");
      text.append(name,status);
      const actions=document.createElement("div");
      actions.className="room-member-actions";
      const muteBtn=makeChipButton("volume-x","Mute in chat",()=>hostSetMuted(user,!isMutedIn(room.data,user)));
      const hostBtn=makeChipButton("crown","Make host",()=>hostMakeHost(user));
      const kickBtn=makeChipButton("x","Remove from room",button=>{
        if(button.dataset.confirm!=="1"){
          button.dataset.confirm="1"; button.textContent="Remove?"; button.classList.add("is-confirm");
          setTimeout(()=>{ button.dataset.confirm=""; setIcon(button,"x"); button.classList.remove("is-confirm"); },3000);
          return;
        }
        hostKick(user);
      });
      actions.append(muteBtn,hostBtn,kickBtn);
      element.append(picture,text,actions);
      chip=room.memberChips[user]={element,picture,name,status,actions,muteBtn,avatarKey:null};
    }
    chip.element.className="room-member"+(isMe?" is-me":"")+(user===hostName?" is-host":"");
    const avatar=isMe?avatarFor(user):member.avatar;
    const avatarKey=JSON.stringify(avatar||null);
    if(chip.avatarKey!==avatarKey){ chip.avatarKey=avatarKey; renderAvatarInto(chip.picture,avatar,user); }
    const muted=isMutedIn(data,user);
    const nameKey=user+"|"+isMe+"|"+(user===hostName)+"|"+muted;
    if(chip.nameKey!==nameKey){
      chip.nameKey=nameKey;
      chip.name.replaceChildren(document.createTextNode(user+(isMe?" (you)":"")));
      if(user===hostName) chip.name.append(icon("crown","ico-tag ico-gold"));
      if(muted) chip.name.append(icon("volume-x","ico-tag"));
    }
    chip.actions.hidden=!room.isHost||isMe;
    if(chip.muteState!==muted){ chip.muteState=muted; setIcon(chip.muteBtn,muted?"volume":"volume-x"); }
    chip.muteBtn.title=chip.muteBtn.ariaLabel=muted?"Unmute in chat":"Mute in chat";
    const position=isMe?myPosition():memberPosition(member);
    const paused=isMe?(room.myState?room.myState.paused:true):member.paused;
    const key=isMe?myKey:member.key;
    let statusText;
    if(user===hostName&&data.playback&&data.playback.browsing) statusText="choosing what's next";
    else if(isMe&&!activeItem) statusText="browsing";
    else if(key&&hostKey&&key!==hostKey) statusText="switching…";
    else if(!isMe&&user!==hostName&&pb&&pb.paused) statusText="paused by host";
    else if(isMe&&!room.isHost&&room.holdReason&&room.holdReason!=="starting") statusText=room.holdReason==="paused"?"paused by host":"waiting for host";
    else if(position==null) statusText="not started yet";
    else{
      statusText=(paused?"Paused · ":"Playing · ")+formatClock(position);
      if(user!==hostName&&pb&&!pb.paused&&!paused){
        const diff=position-pb.pos;
        statusText+=Math.abs(diff)<3?" · in sync":" · "+Math.round(Math.abs(diff))+"s "+(diff<0?"behind":"ahead");
      }
    }
    if(chip.status.textContent!==statusText) chip.status.textContent=statusText;
    roomMembersEl.append(chip.element); // keeps the sorted order; existing nodes just move
  });
  Object.keys(room.memberChips).forEach(user=>{
    if(!present.has(user)){ room.memberChips[user].element.remove(); delete room.memberChips[user]; }
  });
  if(Date.now()>=room.hintLockUntil){
    const others=people.filter(member=>member.user!==room.user);
    roomHintEl.textContent=others.length?"":"Waiting for someone to join — copy the invite link and send it.";
  }
}
function renderRoomMessages(){
  if(!room) return;
  const nearBottom=roomMessagesEl.scrollHeight-roomMessagesEl.scrollTop-roomMessagesEl.clientHeight<50;
  const muted=(room.data&&room.data.muted)||{};
  const entries=[...room.messages.filter(entry=>!(muted[entry.user]&&(entry.ts||0)>=muted[entry.user])),...room.systemLines]
    .sort((a,b)=>(a.ts||0)-(b.ts||0)).slice(-80);
  const nodes=entries.map(entry=>{
    const line=document.createElement("div");
    if(entry.system){
      line.className="room-message is-system";
      if(entry.iconName) line.append(icon(entry.iconName));
      const textNode=document.createElement("span"); textNode.textContent=entry.text; line.append(textNode);
      return line;
    }
    const isMe=entry.user===room.user;
    line.className="room-message"+(isMe?" is-me":"");
    const picture=document.createElement("span");
    picture.classList.add("avatar-xs");
    const member=room.members[entry.user];
    renderAvatarInto(picture,isMe?avatarFor(entry.user):(member&&member.avatar),entry.user);
    const body=document.createElement("div");
    body.className="room-message-body";
    const meta=document.createElement("small");
    meta.textContent=(isMe?"You":String(entry.user||"").slice(0,60))+" · "+new Date(entry.ts||Date.now()).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
    const textEl=document.createElement("p");
    textEl.textContent=String(entry.text||"").slice(0,300);
    body.append(meta,textEl);
    line.append(picture,body);
    return line;
  });
  roomMessagesEl.replaceChildren(...nodes);
  if(nearBottom||entries.length<=3) roomMessagesEl.scrollTop=roomMessagesEl.scrollHeight;
}

watchTogetherBtn.addEventListener("click",()=>{
  if(room) roomPanel.scrollIntoView({behavior:"smooth",block:"start"});
  else createRoom();
});
document.querySelector("#roomLeaveBtn").addEventListener("click",()=>{ leaveRoom(); });
roomResyncBtn.addEventListener("click",guestResyncNow);
roomSyncAllBtn.addEventListener("click",hostSyncEveryone);
roomCopyBtn.addEventListener("click",()=>{
  if(!room) return;
  const link=location.origin+"/room/"+room.code;
  const done=()=>{ roomCopyBtn.textContent="Link copied"; setTimeout(()=>{ roomCopyBtn.textContent="Copy invite link"; },2200); };
  if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done).catch(()=>showRoomHint("Invite link: "+link,20000));
  else showRoomHint("Invite link: "+link,20000);
});
document.querySelector("#roomChatForm").addEventListener("submit",event=>{
  event.preventDefault();
  const text=roomChatInput.value.trim().slice(0,300);
  if(!room||!text||!window.weflixRooms) return;
  if(isMutedIn(room.data,room.user)){ showRoomHint("The host muted you in chat."); return; }
  roomChatInput.value="";
  window.weflixRooms.sendMessage(room.code,{user:room.user,text,ts:Date.now()}).catch(()=>addRoomSystemLine("That message didn't send — check your connection."));
});

function openJoinRoomModal(prefill,error){
  const dropdown=document.querySelector("#profileDropdown");
  if(dropdown) dropdown.hidden=true;
  joinRoomInput.value=prefill||"";
  joinRoomError.textContent=error||"";
  joinRoomError.hidden=!error;
  joinRoomModal.classList.remove("is-hidden");
  setTimeout(()=>joinRoomInput.focus(),50);
}
function closeJoinRoomModal(){ joinRoomModal.classList.add("is-hidden"); }
document.querySelector("#openJoinRoomBtn").addEventListener("click",()=>openJoinRoomModal(""));
document.querySelector("#closeJoinRoomBtn").addEventListener("click",closeJoinRoomModal);
joinRoomInput.addEventListener("input",()=>{ joinRoomInput.value=joinRoomInput.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6); });
document.querySelector("#joinRoomForm").addEventListener("submit",event=>{
  event.preventDefault();
  joinRoomError.hidden=true;
  joinRoom(joinRoomInput.value);
});

// ---- Watch Together on a YouTube link ----
const ytRoomForm=document.querySelector("#ytRoomForm"), ytRoomLink=document.querySelector("#ytRoomLink"), ytRoomError=document.querySelector("#ytRoomError"), ytRoomBtn=document.querySelector("#ytRoomBtn");
// checks the link with YouTube (also gets the video's name), then opens it in the player
async function openYouTubeLink(text,showError){
  const id=parseYouTubeId(text);
  if(!id){ showError("That doesn't look like a YouTube link. Copy it from the Share button on YouTube."); return false; }
  let title="";
  try{
    const response=await fetch("https://www.youtube.com/oembed?format=json&url="+encodeURIComponent("https://www.youtube.com/watch?v="+id));
    if(response.status===401||response.status===403){ showError("The person who posted that video doesn't allow it to play outside YouTube. Try another one."); return false; }
    if(response.status===404||response.status===400){ showError("Couldn't find that video. It may be private or deleted."); return false; }
    if(response.ok){ const info=await response.json(); title=info&&info.title||""; }
  }catch{} // YouTube's info check is unreachable: play it anyway
  openPlayer(youtubeItem(id,title||"YouTube video"));
  return true;
}
ytRoomForm.addEventListener("submit",async event=>{
  event.preventDefault();
  ytRoomError.hidden=true;
  if(room&&!room.isHost){ ytRoomError.textContent="You're in "+(room.data?room.data.host:"someone")+"'s room, and only the host picks what plays. Leave the room first to start your own."; ytRoomError.hidden=false; return; }
  ytRoomBtn.disabled=true;
  const opened=await openYouTubeLink(ytRoomLink.value,message=>{ ytRoomError.textContent=message; ytRoomError.hidden=false; });
  ytRoomBtn.disabled=false;
  if(!opened) return;
  ytRoomLink.value="";
  closeJoinRoomModal();
  if(!room) createRoom(); // already hosting a room: opening it switches everyone over
});
roomYtForm.addEventListener("submit",async event=>{
  event.preventDefault();
  roomYtError.hidden=true;
  if(!room||!room.isHost||!roomYtLink.value.trim()) return;
  const opened=await openYouTubeLink(roomYtLink.value,message=>{ roomYtError.textContent=message; roomYtError.hidden=false; });
  if(opened) roomYtLink.value="";
});

// ---- Admin: direct sources panel (Fabs-only; see ADMIN_USER near directSources above) ----
const openAdminBtn=document.querySelector("#openAdminBtn");
const adminModal=document.querySelector("#adminModal");
const adminMovieSearch=document.querySelector("#adminMovieSearch");
const adminSearchResults=document.querySelector("#adminSearchResults");
const adminSelected=document.querySelector("#adminSelected");
const adminSelectedLabel=document.querySelector("#adminSelectedLabel");
const adminSourceForm=document.querySelector("#adminSourceForm");
const adminSourceUrl=document.querySelector("#adminSourceUrl");
const adminMessage=document.querySelector("#adminMessage");
const adminList=document.querySelector("#adminList");
const adminListNote=document.querySelector("#adminListNote");
let adminPickedMovie=null;
function updateAdminButtonVisibility(){
  // Queries fresh rather than closing over the `openAdminBtn` const below: reveal()/forceLogout()
  // in the auth-gate IIFE near the top of this file can call this synchronously on page load
  // (for an already-logged-in visitor), before that later const has been initialized.
  const btn=document.querySelector("#openAdminBtn");
  if(btn) btn.hidden=!isAdminUser();
}
function adminShowMessage(text,ok){
  if(!adminMessage) return;
  adminMessage.textContent=text; adminMessage.hidden=!text; adminMessage.classList.toggle("is-ok",Boolean(ok));
}
function openAdminModal(){
  const dropdown=document.querySelector("#profileDropdown");
  if(dropdown) dropdown.hidden=true;
  if(!isAdminUser()) return;
  adminMovieSearch.value=""; adminSearchResults.replaceChildren(); adminSelected.hidden=true; adminPickedMovie=null;
  adminShowMessage("");
  renderAdminSourceList();
  renderAdminAccounts();
  adminModal.classList.remove("is-hidden");
  setTimeout(()=>{ const box=document.querySelector("#adminNewUser"); if(box) box.focus(); },50);
}
function closeAdminModal(){ adminModal.classList.add("is-hidden"); }

// ---- Admin: accounts (Firebase Authentication; only accounts made here can log in) ----
const adminAccountForm=document.querySelector("#adminAccountForm");
const adminAccountList=document.querySelector("#adminAccountList");
const adminAccountMessage=document.querySelector("#adminAccountMessage");
const adminLegacyNote=document.querySelector("#adminLegacyNote");
function adminAccountSay(text,ok){
  if(!adminAccountMessage) return;
  adminAccountMessage.textContent=text; adminAccountMessage.hidden=!text; adminAccountMessage.classList.toggle("is-ok",Boolean(ok));
}
async function renderAdminAccounts(){
  if(!adminAccountList||!window.weflixAuth) return;
  let accounts=[];
  try{ accounts=await window.weflixAuth.listAccounts(); }catch{ adminAccountSay("Couldn't load accounts — check your connection."); return; }
  adminAccountList.replaceChildren();
  accounts.sort((a,b)=>String(a.username).localeCompare(String(b.username))).forEach(account=>{
    const row=document.createElement("div"); row.className="admin-list-row";
    const label=document.createElement("span"); label.textContent=account.username||"(unnamed)";
    if(account.admin){ const badge=document.createElement("small"); badge.className="admin-badge"; badge.textContent="admin"; label.append(badge); }
    row.append(label);
    if(!account.admin){
      const remove=document.createElement("button"); remove.type="button"; remove.textContent="Remove access";
      let armed=false;
      remove.addEventListener("click",async()=>{
        if(!armed){ armed=true; remove.textContent="Click again to remove"; remove.classList.add("is-confirming"); setTimeout(()=>{ armed=false; remove.textContent="Remove access"; remove.classList.remove("is-confirming"); },4000); return; }
        remove.disabled=true;
        try{ await window.weflixAuth.removeAccess(account.uid); adminAccountSay(account.username+" can't log in any more.",true); renderAdminAccounts(); }
        catch{ remove.disabled=false; adminAccountSay("Couldn't remove that — check your connection."); }
      });
      row.append(remove);
    }
    adminAccountList.append(row);
  });
  try{
    const left=await window.weflixAuth.legacyCount();
    adminLegacyNote.hidden=!left;
    if(left) adminLegacyNote.textContent="The old plain-text login list still exists. Once everyone has logged in once (they'll appear above), delete it in Firebase (Firestore → config → passwords) and turn on the security rules.";
  }catch{}
}
if(adminAccountForm) adminAccountForm.addEventListener("submit",async event=>{
  event.preventDefault();
  if(!isAdminUser()||!window.weflixAuth) return;
  const username=document.querySelector("#adminNewUser").value.trim();
  const password=document.querySelector("#adminNewPass").value;
  if(!/^[A-Za-z0-9_.-]{2,24}$/.test(username)){ adminAccountSay("Usernames are 2–24 letters, numbers, dots, dashes or underscores (no spaces)."); return; }
  if(/^pair__/i.test(username)){ adminAccountSay("That name isn't allowed."); return; }
  if(password.length<6){ adminAccountSay("Passwords need at least 6 characters."); return; }
  const button=document.querySelector("#adminCreateBtn");
  button.disabled=true; adminAccountSay("");
  try{
    if(await window.weflixAuth.nameTaken(username,{ignoreOldList:true})){ adminAccountSay("“"+username+"” already has an account."); return; }
    await window.weflixAuth.createAccount(username,password);
    adminAccountForm.reset();
    adminAccountSay("Done — "+username+" can log in now.",true);
    renderAdminAccounts();
  }catch(error){
    const code=error&&error.code||"";
    adminAccountSay(code==="auth/operation-not-allowed"?"Logins aren't switched on in Firebase yet (Authentication → Email/Password)."
      :code==="auth/weak-password"?"Passwords need at least 6 characters."
      :"Couldn't create the account — check your connection and try again.");
  }finally{ button.disabled=false; }
});
function renderAdminSourceList(){
  if(!adminList) return;
  const entries=Object.entries(directSources);
  adminListNote.hidden=entries.length===0;
  adminList.replaceChildren();
  entries.sort((a,b)=>(b[1].ts||0)-(a[1].ts||0)).forEach(([tmdbId,entry])=>{
    const row=document.createElement("div"); row.className="admin-list-row";
    const label=document.createElement("span"); label.textContent=(entry.title?entry.title:("TMDB #"+tmdbId))+" · "+(directSourceKind(entry)==="video"?"video file":"embed"); label.title=entry.url;
    const remove=document.createElement("button"); remove.type="button"; remove.textContent="Remove";
    remove.addEventListener("click",()=>{
      if(!isAdminUser()) return;
      withDirectSources(store=>{
        if(!store){ adminShowMessage("Can't reach the shared store right now — try again shortly."); return; }
        store.remove(tmdbId).then(()=>{
          delete directSources[Number(tmdbId)];
          renderAdminSourceList();
          refreshServerChooser();
        }).catch(()=>adminShowMessage("Couldn't remove that — check your connection and try again."));
      });
    });
    row.append(label,remove); adminList.append(row);
  });
}
let adminSearchTimer=null;
if(adminMovieSearch) adminMovieSearch.addEventListener("input",()=>{
  clearTimeout(adminSearchTimer);
  const query=adminMovieSearch.value.trim();
  if(!query){ adminSearchResults.replaceChildren(); return; }
  adminSearchTimer=setTimeout(async()=>{
    let results=[];
    try{ results=mapTmdbResults((await tmdbFetch("search/movie",{query})).results); }catch{ return; }
    adminSearchResults.replaceChildren();
    results.slice(0,8).forEach(movie=>{
      const button=document.createElement("button"); button.type="button"; button.className="admin-result";
      const img=document.createElement("img");
      img.src=movie.poster_path?("https://image.tmdb.org/t/p/w92"+movie.poster_path):"/icons/favicon-32.png";
      img.alt="";
      const span=document.createElement("span"); span.textContent=movie.title+(movie.year?" ("+movie.year+")":"");
      button.append(img,span);
      button.addEventListener("click",()=>{
        adminPickedMovie={id:movie.id,title:movie.title+(movie.year?" ("+movie.year+")":"")};
        adminSelectedLabel.textContent="Direct source for: "+adminPickedMovie.title;
        adminSourceUrl.value=(directSources[movie.id]&&directSources[movie.id].url)||"";
        adminSelected.hidden=false;
        adminShowMessage("");
      });
      adminSearchResults.append(button);
    });
  },300);
});
// Works out how a pasted link should play: a video file plays in our own <video>; anything else
// (embed page, YouTube/Vimeo/archive.org link, other site's player, pasted <iframe> code) is
// saved as an embed. A link that looks like a video file but won't load is refused, so a dead
// file isn't saved and broken for everyone.
function probeVideoUrl(url,timeoutMs=20000){
  return new Promise(resolve=>{
    const probe=document.createElement("video");
    probe.muted=true; probe.preload="metadata";
    let settled=false;
    const finish=ok=>{ if(settled) return; settled=true; clearTimeout(timer); probe.removeAttribute("src"); probe.load(); resolve(ok); };
    const timer=setTimeout(()=>finish(false),timeoutMs);
    probe.addEventListener("loadedmetadata",()=>finish(true),{once:true});
    probe.addEventListener("error",()=>finish(false),{once:true});
    probe.src=url;
  });
}
if(adminSourceForm) adminSourceForm.addEventListener("submit",async event=>{
  event.preventDefault();
  if(!adminPickedMovie||!isAdminUser()) return;
  const picked=adminPickedMovie; // the movie being saved, even if another result is clicked mid-check
  const url=extractIframeSrc(adminSourceUrl.value);
  if(!url){ return; }
  let parsed=null; try{ parsed=new URL(url); }catch{}
  if(!parsed||!/^https?:$/.test(parsed.protocol)){
    adminShowMessage("That doesn't look like a link. Paste a full address starting with https://, or a site's <iframe> embed code.");
    return;
  }
  const saveButton=adminSourceForm.querySelector("button[type=submit]");
  if(saveButton){ saveButton.disabled=true; saveButton.textContent="Checking the link…"; }
  adminShowMessage("");
  const looksLikeFile=VIDEO_FILE_RE.test(url);
  const plays=await probeVideoUrl(url,looksLikeFile?20000:6000);
  if(saveButton){ saveButton.disabled=false; saveButton.textContent="Save direct source"; }
  if(looksLikeFile&&!plays){
    adminShowMessage("That video file didn't load — the link may be dead, or need a login. Check it opens in a new tab.");
    return;
  }
  const kind=plays?"video":"embed";
  withDirectSources(store=>{
    if(!store){ adminShowMessage("Can't reach the shared store right now — try again shortly."); return; }
    const entry={url,kind,title:picked.title,addedBy:loggedInUser()||ADMIN_USER,ts:Date.now()};
    store.set(picked.id,entry).then(()=>{
      directSources[Number(picked.id)]=entry;
      refreshServerChooser();
      adminShowMessage(kind==="video"?"Saved as a video file — everyone will see a Direct option for this title.":"Saved as an embed — everyone will see a Direct option for this title. Test it once: some sites refuse to be shown inside other sites.",true);
      renderAdminSourceList();
    }).catch(()=>adminShowMessage("Couldn't save — check your connection and try again."));
  });
});
if(openAdminBtn) openAdminBtn.addEventListener("click",openAdminModal);
document.querySelector("#closeAdminBtn").addEventListener("click",closeAdminModal);
updateAdminButtonVisibility();

// =====================================================================
// Airing schedule — anime episodes airing over the next 7 days (AniList), in local time,
// with live countdowns. Shows you watch / have in My List are highlighted and get their own
// "Up next for you" strip; a new season of something you watched counts too.
// =====================================================================
const SCHEDULE_DAYS=7;
const SCHEDULE_POPULAR_MIN=1000;
let scheduleEntries=[];
let scheduleDayIndex=0;
let scheduleScope="popular";
let scheduleTicker=null;
let scheduleHeroEntry=null;
const scheduleView=document.querySelector("#scheduleView");
const scheduleListEl=document.querySelector("#scheduleList");
const scheduleDaysEl=document.querySelector("#scheduleDays");

function scheduleDayBounds(index){
  const start=new Date();
  start.setHours(0,0,0,0);
  start.setDate(start.getDate()+index);
  const end=new Date(start);
  end.setDate(end.getDate()+1);
  return [start.getTime(),end.getTime()];
}
function myAnimeIds(){
  const ids=new Set(recentlyWatchedIds("Anime"));
  Object.values(watchlist).forEach(item=>{ if(item&&item.type==="Anime"&&item.anilistId) ids.add(String(item.anilistId)); });
  return ids;
}
async function fetchAiringSchedule(fromMs,toMs){
  const query=`query($page:Int,$from:Int,$to:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage} airingSchedules(airingAt_greater:$from,airingAt_lesser:$to,sort:[TIME]){episode airingAt media{id title{english romaji} coverImage{large} bannerImage startDate{year} genres episodes isAdult popularity format relations{edges{relationType node{id}}}}}}}`;
  const vars={from:Math.floor(fromMs/1000)-1,to:Math.floor(toMs/1000)};
  const loadPage=async page=>{
    const payload=await anilistFetch(query,{page,...vars});
    const data=payload.data&&payload.data.Page;
    if(!data) throw new Error("AniList is temporarily unavailable.");
    return data;
  };
  // a week is usually 5-6 pages: grab them three at a time instead of one after another
  const out=[];
  let page=1;
  while(page<=10){
    const batch=page===1?[1]:[page,page+1,page+2].filter(number=>number<=10);
    const results=await Promise.all(batch.map(number=>loadPage(number).catch(error=>number===batch[0]?Promise.reject(error):null)));
    let more=true;
    for(const data of results){
      if(!data){ more=false; break; }
      out.push(...(data.airingSchedules||[]));
      if(!data.pageInfo||!data.pageInfo.hasNextPage){ more=false; break; }
    }
    if(!more) break;
    page+=batch.length;
  }
  return out;
}
function scheduleReason(entry,mine){
  const id=String(entry.item.anilistId);
  if(watchlist[watchlistKey(entry.item)]) return "In My List";
  if(mine.has(id)) return "Watching";
  if(entry.prequelIds.some(prequel=>mine.has(prequel))) return "New season of something you watched";
  return "";
}
function buildScheduleEntries(raw){
  const seen=new Set();
  const entries=[];
  raw.forEach(slot=>{
    const media=slot&&slot.media;
    if(!media||media.isAdult||media.format==="MUSIC") return;
    const [result]=mapAnilistResults([media]);
    if(!result) return;
    const key=media.id+":"+slot.episode;
    if(seen.has(key)) return;
    seen.add(key);
    const prequelIds=((media.relations&&media.relations.edges)||[])
      .filter(edge=>edge&&edge.relationType==="PREQUEL"&&edge.node)
      .map(edge=>String(edge.node.id));
    entries.push({key,airingAt:slot.airingAt*1000,episode:slot.episode,item:toItem(result,"Anime"),popularity:media.popularity||0,prequelIds,reason:"",mine:false});
  });
  return entries;
}
function refreshScheduleMine(){
  const mine=myAnimeIds();
  scheduleEntries.forEach(entry=>{
    entry.reason=scheduleReason(entry,mine);
    entry.mine=Boolean(entry.reason);
  });
  if(viewKey!=="schedule") return;
  renderScheduleDays();
  renderSchedule();
  renderScheduleUpNext();
}
function scheduleVisible(){
  const query=search.value.trim().toLowerCase();
  return scheduleEntries.filter(entry=>{
    if(query&&!entry.item.title.toLowerCase().includes(query)) return false;
    if(scheduleScope==="mine") return entry.mine;
    if(scheduleScope==="popular") return entry.mine||entry.popularity>=SCHEDULE_POPULAR_MIN;
    return true;
  });
}
function scheduleCountdown(at){
  const diff=at-Date.now();
  if(diff<=0) return diff>-30*60000?"Airing now":"Aired";
  const totalMinutes=Math.max(1,Math.round(diff/60000));
  const hours=Math.floor(totalMinutes/60), minutes=totalMinutes%60, days=Math.floor(hours/24);
  if(days>=1) return "in "+days+"d "+(hours%24)+"h";
  if(hours>=1) return "in "+hours+"h "+minutes+"m";
  return "in "+minutes+"m";
}
function formatAiringTime(at,withDay){
  const date=new Date(at);
  const time=date.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
  return withDay?date.toLocaleDateString([], {weekday:"short"})+" "+time:time;
}
async function loadScheduleView(){
  document.querySelector("#catalogPage").classList.add("is-schedule");
  scheduleView.hidden=false;
  grid.hidden=true;
  pagination.hidden=true;
  const timeZone=(Intl.DateTimeFormat().resolvedOptions().timeZone||"").replace(/_/g," ");
  document.querySelector("#catalogNote").textContent="Times shown in your local time"+(timeZone?" ("+timeZone+")":"");
  document.querySelector("#scheduleFootnote").textContent="Air times are when an episode first broadcasts in Japan. It can take a few hours after that before it's available to watch.";
  scheduleListEl.replaceChildren(...Array.from({length:6},()=>{
    const skeleton=document.createElement("div");
    skeleton.className="schedule-row schedule-skeleton";
    return skeleton;
  }));
  status.textContent="Loading this week's schedule…";
  try{
    const [from]=scheduleDayBounds(0);
    const [,to]=scheduleDayBounds(SCHEDULE_DAYS-1);
    scheduleEntries=buildScheduleEntries(await fetchAiringSchedule(from,to));
    refreshScheduleMine();
    featureScheduleHero();
    status.textContent=scheduleEntries.length+" episodes airing this week";
  }catch{
    status.textContent="";
    const message=document.createElement("div");
    message.className="schedule-empty";
    message.textContent="Couldn't load the schedule right now. ";
    const retry=document.createElement("button");
    retry.type="button";
    retry.className="room-btn";
    retry.textContent="Try again";
    retry.addEventListener("click",loadScheduleView);
    message.append(retry);
    scheduleListEl.replaceChildren(message);
    renderHero(null);
  }
  clearInterval(scheduleTicker);
  scheduleTicker=setInterval(tickSchedule,30000);
}
function renderScheduleDays(){
  const visible=scheduleVisible();
  const buttons=[];
  for(let index=0;index<SCHEDULE_DAYS;index++){
    const [start,end]=scheduleDayBounds(index);
    const dayEntries=visible.filter(entry=>entry.airingAt>=start&&entry.airingAt<end);
    const date=new Date(start);
    const button=document.createElement("button");
    button.type="button";
    button.setAttribute("role","tab");
    button.setAttribute("aria-selected",index===scheduleDayIndex?"true":"false");
    button.className="schedule-day"+(index===scheduleDayIndex?" is-active":"")+(dayEntries.some(entry=>entry.mine)?" has-mine":"");
    const name=document.createElement("strong");
    name.textContent=index===0?"Today":index===1?"Tomorrow":date.toLocaleDateString([], {weekday:"short"});
    const sub=document.createElement("small");
    sub.textContent=date.toLocaleDateString([], {day:"numeric",month:"short"})+" · "+dayEntries.length;
    button.append(name,sub);
    button.addEventListener("click",()=>{
      scheduleDayIndex=index;
      renderScheduleDays();
      renderSchedule();
    });
    buttons.push(button);
  }
  scheduleDaysEl.replaceChildren(...buttons);
}
function renderSchedule(){
  const [start,end]=scheduleDayBounds(scheduleDayIndex);
  const entries=scheduleVisible()
    .filter(entry=>entry.airingAt>=start&&entry.airingAt<end)
    .sort((a,b)=>a.airingAt-b.airingAt||b.popularity-a.popularity);
  if(!entries.length){
    const empty=document.createElement("div");
    empty.className="schedule-empty";
    empty.textContent=search.value.trim()
      ?"Nothing matching “"+search.value.trim()+"” airs this day."
      :scheduleScope==="mine"
        ?"None of your shows air this day. Anime you add to My List or start watching will show up here."
        :"Nothing airing this day.";
    scheduleListEl.replaceChildren(empty);
    return;
  }
  const nodes=[];
  let nowMarked=scheduleDayIndex!==0;
  entries.forEach(entry=>{
    if(!nowMarked&&entry.airingAt>Date.now()){
      nowMarked=true;
      const marker=document.createElement("div");
      marker.className="schedule-now";
      marker.textContent="Now · "+formatAiringTime(Date.now());
      nodes.push(marker);
    }
    nodes.push(makeScheduleRow(entry));
  });
  if(!nowMarked){
    // everything today has already aired
    const marker=document.createElement("div");
    marker.className="schedule-now";
    marker.textContent="Now · "+formatAiringTime(Date.now());
    nodes.push(marker);
  }
  scheduleListEl.replaceChildren(...nodes);
}
function makeScheduleRow(entry){
  const aired=entry.airingAt<=Date.now();
  const row=document.createElement("div");
  row.className="schedule-row"+(entry.mine?" is-mine":"")+(aired?" is-aired":"");
  row.dataset.key=entry.key;
  const time=document.createElement("div");
  time.className="schedule-time";
  time.textContent=formatAiringTime(entry.airingAt);
  const cover=document.createElement("img");
  cover.className="schedule-cover";
  cover.alt="";
  cover.loading="lazy";
  if(entry.item.image) cover.src=entry.item.image;
  const info=document.createElement("button");
  info.type="button";
  info.className="schedule-info";
  info.setAttribute("aria-label","More info about "+entry.item.title);
  const title=document.createElement("strong");
  title.textContent=entry.item.title;
  const meta=document.createElement("small");
  meta.textContent="Episode "+entry.episode+(entry.item.episodes?" of "+entry.item.episodes:"")+" · "+entry.item.genre;
  meta.dataset.time=formatAiringTime(entry.airingAt)+" · ";
  info.append(title,meta);
  if(entry.reason){
    const badge=document.createElement("span");
    badge.className="schedule-badge";
    badge.textContent=entry.reason;
    info.append(badge);
  }
  info.addEventListener("click",()=>openInfo(entry.item));
  const right=document.createElement("div");
  right.className="schedule-right";
  const countdown=document.createElement("span");
  countdown.className="schedule-countdown"+(aired?" is-aired":"");
  countdown.dataset.airingAt=String(entry.airingAt);
  countdown.textContent=scheduleCountdown(entry.airingAt);
  const action=document.createElement("button");
  action.type="button";
  action.className="schedule-action";
  if(aired){
    setIcon(action,"play","Watch");
    action.setAttribute("aria-label","Watch "+entry.item.title+" episode "+entry.episode);
    action.addEventListener("click",()=>openPlayer(entry.item,{episodeNumber:entry.episode}));
  }else{
    const updateListButton=()=>{
      const inList=Boolean(watchlist[watchlistKey(entry.item)]);
      setIcon(action,inList?"check":"plus","My List");
      action.classList.toggle("is-active",inList);
    };
    updateListButton();
    action.addEventListener("click",()=>{ toggleWatchlist(entry.item); updateListButton(); });
  }
  right.append(countdown,action);
  row.append(time,cover,info,right);
  return row;
}
function renderScheduleUpNext(){
  const section=document.querySelector("#scheduleUpNext");
  const strip=document.querySelector("#scheduleUpNextStrip");
  const now=Date.now();
  const upcoming=scheduleEntries.filter(entry=>entry.mine&&entry.airingAt>now).sort((a,b)=>a.airingAt-b.airingAt);
  const nextPerShow=[];
  const shows=new Set();
  upcoming.forEach(entry=>{
    if(shows.has(entry.item.anilistId)) return;
    shows.add(entry.item.anilistId);
    nextPerShow.push(entry);
  });
  if(!nextPerShow.length){ section.hidden=true; return; }
  strip.replaceChildren(...nextPerShow.slice(0,10).map(entry=>{
    const card=document.createElement("button");
    card.type="button";
    card.className="schedule-next-card";
    const cover=document.createElement("img");
    cover.alt="";
    cover.loading="lazy";
    if(entry.item.image) cover.src=entry.item.image;
    const text=document.createElement("div");
    const title=document.createElement("strong");
    title.textContent=entry.item.title;
    const when=document.createElement("small");
    when.textContent="Ep "+entry.episode+" · "+formatAiringTime(entry.airingAt,true);
    const countdown=document.createElement("span");
    countdown.className="schedule-countdown";
    countdown.dataset.airingAt=String(entry.airingAt);
    countdown.textContent=scheduleCountdown(entry.airingAt);
    text.append(title,when,countdown);
    card.append(cover,text);
    card.addEventListener("click",()=>openInfo(entry.item));
    return card;
  }));
  section.hidden=false;
}
function featureScheduleHero(){
  const now=Date.now();
  const upcoming=scheduleEntries.filter(entry=>entry.airingAt>now);
  const mine=upcoming.filter(entry=>entry.mine).sort((a,b)=>a.airingAt-b.airingAt)[0];
  const soon=upcoming.filter(entry=>entry.airingAt-now<24*3600000).sort((a,b)=>b.popularity-a.popularity)[0];
  scheduleHeroEntry=mine||soon||upcoming.sort((a,b)=>b.popularity-a.popularity)[0]||null;
  if(!scheduleHeroEntry){ renderHero(null); return; }
  renderHero(scheduleHeroEntry.item);
  updateScheduleHeroText();
}
function updateScheduleHeroText(){
  if(!scheduleHeroEntry) return;
  const entry=scheduleHeroEntry;
  const countdown=scheduleCountdown(entry.airingAt);
  heroEyebrow.textContent=(entry.mine?"NEXT UP FOR YOU · ":"AIRING SOON · ")+"EPISODE "+entry.episode+" "+countdown.toUpperCase();
  heroMeta.textContent="Airs "+formatAiringTime(entry.airingAt,true)+" · "+entry.item.genre+(entry.item.episodes?" · "+entry.item.episodes+" episodes":"");
}
function tickSchedule(){
  if(viewKey!=="schedule") return;
  let crossed=false;
  document.querySelectorAll("[data-airing-at]").forEach(element=>{
    const at=Number(element.dataset.airingAt);
    element.textContent=scheduleCountdown(at);
    if(at<=Date.now()&&!element.classList.contains("is-aired")){ element.classList.add("is-aired"); crossed=true; }
  });
  if(crossed){ renderSchedule(); renderScheduleUpNext(); }
  if(scheduleHeroEntry&&scheduleHeroEntry.airingAt<=Date.now()) featureScheduleHero();
  else updateScheduleHeroText();
}
document.querySelectorAll("[data-schedule-scope]").forEach(button=>button.addEventListener("click",()=>{
  scheduleScope=button.dataset.scheduleScope;
  document.querySelectorAll("[data-schedule-scope]").forEach(other=>other.classList.toggle("is-active",other===button));
  renderScheduleDays();
  renderSchedule();
}));

// =====================================================================
// Friends, "Our List" and "Picked for you two"
// ---------------------------------------------------------------------
// Friends:   users/{me}/friends/{them}  {user, status: incoming|outgoing|friends, since}
// Our List:  users/pair__{a}__{b}/ourlist/{titleKey}   (a/b = the two usernames, sorted)
//            {key, item, features, addedBy, addedAt, watched, together, watchedAt, ratings:{user:like|dislike}}
// Presence:  users/{me}/profile/main {lastSeen}
// Recommendations are worked out here in the browser from the pair's Our List: every title you
// watched/rated becomes a "seed" with a weight (both liked > one liked > watched > just added >
// disliked), its genres build a taste profile, similar titles to the seeds are pulled from
// TMDB/AniList, and every candidate is scored on how many liked seeds point to it, how well it
// fits the taste profile and how well rated it is. More watching + rating = sharper picks.
// =====================================================================
const SOCIAL_ONLINE_WINDOW=150000;
const SOCIAL_TOUCH_INTERVAL=60000;
const TOGETHER_MOVIE_SECONDS=600;   // 10 min watched together → counts as watched together
const TOGETHER_EPISODE_SECONDS=300; // 5 min of an episode
const RATE_LIKE="like", RATE_DISLIKE="dislike";
const social={
  user:null,started:false,friends:{},profiles:{},lists:{},unsubs:[],pairUnsubs:{},profileUnsubs:{},
  touchTimer:null,ready:false,readyWaiters:[],together:{},recorded:{},pendingRates:[],recCache:{},knownIncoming:null
};
const friendsBadge=document.querySelector("#friendsBadge");
const socialToast=document.querySelector("#socialToast");

function cleanUsername(value){
  const name=String(value||"").trim().slice(0,60);
  return /^[\w.\- ]+$/.test(name)?name:"";
}
function pairIdFor(a,b){ return "pair__"+[a,b].sort().join("__"); }
function friendNames(){
  return Object.values(social.friends).filter(entry=>entry.status==="friends").map(entry=>entry.user).sort((a,b)=>a.localeCompare(b));
}
function isFriend(name){ return Boolean(social.friends[name]&&social.friends[name].status==="friends"); }
function friendOnline(name){
  const profile=social.profiles[name];
  return Boolean(profile&&profile.lastSeen&&Date.now()-profile.lastSeen<SOCIAL_ONLINE_WINDOW);
}
function friendPresenceText(name){
  const profile=social.profiles[name];
  if(friendOnline(name)) return "Online now";
  if(!profile||!profile.lastSeen) return "Not seen yet";
  const mins=Math.round((Date.now()-profile.lastSeen)/60000);
  if(mins<60) return "Seen "+mins+"m ago";
  const hours=Math.round(mins/60);
  if(hours<48) return "Seen "+hours+"h ago";
  return "Seen "+Math.round(hours/24)+"d ago";
}
function ourListFor(friend){ return social.lists[pairIdFor(social.user,friend)]||{}; }
function whenSocialReady(){
  return new Promise(resolve=>{
    if(social.ready) return resolve(true);
    social.readyWaiters.push(resolve);
    setTimeout(()=>resolve(social.ready),8000);
  });
}

// ---- start / stop ----
async function startSocial(user){
  if(!user||social.user===user&&social.started) return;
  stopSocial();
  social.user=user;
  social.started=true;
  await waitForFirebase();
  if(social.user!==user||!window.weflixSocial) return;
  touchPresence();
  social.touchTimer=setInterval(()=>{ if(document.visibilityState==="visible") touchPresence(); },SOCIAL_TOUCH_INTERVAL);
  social.unsubs.push(window.weflixSocial.watchFriends(user,onFriendsChanged));
}
function stopSocial(){
  try{ stopChat(); }catch{}
  social.unsubs.forEach(stop=>{ try{ stop(); }catch{} });
  Object.values(social.pairUnsubs).forEach(stop=>{ try{ stop(); }catch{} });
  Object.values(social.profileUnsubs).forEach(stop=>{ try{ stop(); }catch{} });
  clearInterval(social.touchTimer);
  // (readyWaiters are kept: the home page may already be waiting for the next login's data)
  Object.assign(social,{user:null,started:false,friends:{},profiles:{},lists:{},unsubs:[],pairUnsubs:{},profileUnsubs:{},touchTimer:null,ready:false,together:{},recorded:{},pendingRates:[],recCache:{},knownIncoming:null});
  updateFriendsBadge();
}
function touchPresence(){
  if(social.user&&window.weflixCloud) window.weflixCloud.setProfile(social.user,{name:social.user,lastSeen:Date.now()}).catch(()=>{});
}
document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="visible") touchPresence(); });

function onFriendsChanged(raw){
  const next={};
  Object.entries(raw||{}).forEach(([id,data])=>{
    const name=cleanUsername(data&&data.user||id);
    const statusValue=data&&data.status;
    if(!name||name===social.user||!["incoming","outgoing","friends"].includes(statusValue)) return;
    next[name]={user:name,status:statusValue,since:Number(data.since)||0};
  });
  // someone new sent a request while you're here → let you know
  const incoming=Object.values(next).filter(entry=>entry.status==="incoming").map(entry=>entry.user);
  if(social.knownIncoming){
    const fresh=incoming.filter(name=>!social.knownIncoming.includes(name));
    if(fresh.length) showSocialToast("Friend request","“"+fresh[0]+"” wants to be friends"+(fresh.length>1?" (+"+(fresh.length-1)+" more)":"")+".",[{label:"View",primary:true,run:()=>{ location.href="/friends"; }},{label:"Later"}],false,"user-plus");
  }
  social.knownIncoming=incoming;
  // someone accepted your request
  Object.values(next).forEach(entry=>{
    const before=social.friends[entry.user];
    if(before&&before.status==="outgoing"&&entry.status==="friends") showSocialToast("New friend",entry.user+" accepted your friend request.",[{label:"Open Our List",primary:true,run:()=>{ location.href=routeHref({view:"ours",withUser:entry.user}); }},{label:"OK"}],false,"sparkle");
  });
  social.friends=next;
  // listen to each friend's profile (avatar + online) and each shared list
  const wanted=new Set(Object.keys(next));
  Object.keys(social.profileUnsubs).forEach(name=>{ if(!wanted.has(name)){ try{ social.profileUnsubs[name](); }catch{} delete social.profileUnsubs[name]; } });
  wanted.forEach(name=>{
    if(social.profileUnsubs[name]||!window.weflixCloud) return;
    social.profileUnsubs[name]=window.weflixCloud.watchProfile(name,data=>{
      social.profiles[name]={avatar:data&&data.avatar||null,lastSeen:Number(data&&data.lastSeen)||0};
      renderSocialViews();
    });
  });
  const pairs=new Set(friendNames().map(name=>pairIdFor(social.user,name)));
  Object.keys(social.pairUnsubs).forEach(pair=>{ if(!pairs.has(pair)){ try{ social.pairUnsubs[pair](); }catch{} delete social.pairUnsubs[pair]; delete social.lists[pair]; } });
  pairs.forEach(pair=>{
    if(social.pairUnsubs[pair]) return;
    social.pairUnsubs[pair]=window.weflixSocial.watchOurList(pair,items=>{
      social.lists[pair]=sanitizeOurList(items);
      markSocialReady();
      renderSocialViews();
      refreshInfoOursButton();
    });
  });
  markSocialReady();
  syncChatSubscriptions();
  updateFriendsBadge();
  renderSocialViews();
  refreshInfoOursButton();
}
// "ready" once the friends list and every shared list have arrived at least once
function markSocialReady(){
  if(social.ready) return;
  const pairs=friendNames().map(name=>pairIdFor(social.user,name));
  if(pairs.some(pair=>!social.lists[pair])) return;
  social.ready=true;
  social.readyWaiters.splice(0).forEach(resolve=>resolve(true));
  // home rows already drawn without the "Picked for you & …" row → add it now
  setTimeout(addPairRowIfMissing,300);
}
async function addPairRowIfMissing(){
  if(!view.type||homeRows.hidden||!homeRows.children.length||document.querySelector("#rowPairPicks")) return;
  const version=rowsVersion;
  try{
    const rows=await buildPairHomeRow(view.type);
    if(version!==rowsVersion||!rows.length||document.querySelector("#rowPairPicks")) return;
    const anchor=homeRows.querySelector(".content-row:not(#rowContinue):not(#rowMyList):not([id^='rowBecause'])");
    if(anchor) anchor.before(...rows); else homeRows.append(...rows);
  }catch{}
}
function sanitizeOurList(raw){
  const out={};
  Object.values(raw||{}).forEach(entry=>{
    if(!entry||typeof entry!=="object") return;
    const item=sanitizeRoomItem(entry.item);
    if(!item) return;
    const key=watchlistKey(item);
    const ratings={};
    Object.entries(entry.ratings||{}).forEach(([name,value])=>{ const clean=cleanUsername(name); if(clean&&(value===RATE_LIKE||value===RATE_DISLIKE)) ratings[clean]=value; });
    out[key]={
      key,item,
      features:Array.isArray(entry.features)?entry.features.filter(feature=>typeof feature==="string").slice(0,30).map(feature=>feature.slice(0,40)):[],
      addedBy:cleanUsername(entry.addedBy),addedAt:Number(entry.addedAt)||0,
      watched:entry.watched===true,together:entry.together===true,watchedAt:Number(entry.watchedAt)||0,
      lastEpisode:String(entry.lastEpisode||"").slice(0,40),
      ratings
    };
  });
  return out;
}
function updateFriendsBadge(){
  if(!friendsBadge) return;
  const count=Object.values(social.friends).filter(entry=>entry.status==="incoming").length;
  friendsBadge.hidden=!count;
  friendsBadge.textContent=count?String(count):"";
}

// ---- friend actions ----
async function sendFriendRequest(rawName){
  const me=social.user;
  const statusEl=document.querySelector("#addFriendStatus");
  const say=(text,isError)=>{ statusEl.textContent=text; statusEl.classList.toggle("is-error",Boolean(isError)); };
  const typed=String(rawName||"").trim();
  if(!me){ say("Log in first.",true); return; }
  if(!typed){ say("Type their WeFlix username.",true); return; }
  say("Looking them up…");
  let name=null;
  try{ name=await window.weflixAuth.lookupUser(typed); }catch{ say("Couldn't reach the server — try again in a moment.",true); return; }
  if(!name){ say("There's no WeFlix account called “"+typed.slice(0,40)+"”.",true); return; }
  if(name===me){ say("That's you.",true); return; }
  const existing=social.friends[name];
  if(existing&&existing.status==="friends"){ say("You're already friends with "+name+".",false); return; }
  if(existing&&existing.status==="outgoing"){ say("Request already sent — waiting for "+name+" to accept.",false); return; }
  if(existing&&existing.status==="incoming"){ await acceptFriend(name); say("You and "+name+" are now friends!",false); return; }
  const now=Date.now();
  try{
    await Promise.all([
      window.weflixSocial.setFriend(me,name,{user:name,status:"outgoing",since:now}),
      window.weflixSocial.setFriend(name,me,{user:me,status:"incoming",since:now})
    ]);
    say("Request sent to "+name+". They'll see it on their Friends page.",false);
    document.querySelector("#addFriendInput").value="";
  }catch{ say("Couldn't send the request — check your connection.",true); }
}
function findCanonicalUsername(input,accounts){
  const target=input.toLowerCase();
  return Object.keys(accounts||{}).find(key=>key.toLowerCase()===target)||null;
}
async function acceptFriend(name){
  const me=social.user, now=Date.now();
  await Promise.all([
    window.weflixSocial.setFriend(me,name,{user:name,status:"friends",since:now}),
    window.weflixSocial.setFriend(name,me,{user:me,status:"friends",since:now})
  ]).catch(()=>{});
}
async function removeFriend(name){
  const me=social.user;
  await Promise.all([window.weflixSocial.removeFriend(me,name),window.weflixSocial.removeFriend(name,me)]).catch(()=>{});
}

// ---- Our List actions ----
// genres (+ anime tags) for a title, normalised so TMDB and AniList speak the same language
const TMDB_GENRE_NAMES={28:"Action",12:"Adventure",16:"Animation",35:"Comedy",80:"Crime",99:"Documentary",18:"Drama",10751:"Family",14:"Fantasy",36:"History",27:"Horror",10402:"Music",9648:"Mystery",10749:"Romance",878:"Science Fiction",10770:"TV Movie",53:"Thriller",10752:"War",37:"Western",10759:"Action & Adventure",10762:"Kids",10763:"News",10764:"Reality",10765:"Sci-Fi & Fantasy",10766:"Soap",10767:"Talk",10768:"War & Politics"};
const GENRE_ALIASES={"science fiction":["Sci-Fi"],"sci-fi & fantasy":["Sci-Fi","Fantasy"],"action & adventure":["Action","Adventure"],"war & politics":["War"],"kids":["Family"],"tv movie":[],"news":[],"talk":[],"soap":["Drama"]};
function normalizeGenres(names){
  const out=new Set();
  (names||[]).forEach(name=>{
    const raw=String(name||"").trim();
    if(!raw) return;
    const alias=GENRE_ALIASES[raw.toLowerCase()];
    (alias||[raw]).forEach(value=>out.add(value));
  });
  return [...out];
}
// TMDB genre ids for a normalised genre, per type, for "discover" searches
const GENRE_TO_TMDB={
  movie:{Action:28,Adventure:12,Animation:16,Comedy:35,Crime:80,Documentary:99,Drama:18,Family:10751,Fantasy:14,History:36,Horror:27,Music:10402,Mystery:9648,Romance:10749,"Sci-Fi":878,Thriller:53,War:10752,Western:37},
  tv:{Action:10759,Adventure:10759,Animation:16,Comedy:35,Crime:80,Documentary:99,Drama:18,Family:10751,Fantasy:10765,Mystery:9648,"Sci-Fi":10765,War:10768,Western:37}
};
const ANILIST_GENRES=new Set(["Action","Adventure","Comedy","Drama","Ecchi","Fantasy","Horror","Mahou Shoujo","Mecha","Music","Mystery","Psychological","Romance","Sci-Fi","Slice of Life","Sports","Supernatural","Thriller"]);
async function featuresFor(item){
  try{
    const details=await fetchInfoDetails(item);
    const genres=normalizeGenres(details.genres);
    const tags=(details.tags||[]).slice(0,5).map(tag=>"tag:"+tag);
    return [...genres,...tags,"type:"+item.type];
  }catch{ return ["type:"+item.type]; }
}
async function ourListAdd(friend,item,extra={}){
  const pair=pairIdFor(social.user,friend);
  const clean=sanitizeRoomItem(cleanRoomItem(item));
  if(!clean) return;
  const key=watchlistKey(clean);
  const existing=(social.lists[pair]||{})[key];
  const data={key,item:clean,updatedAt:Date.now(),...extra};
  if(!existing){ data.addedBy=social.user; data.addedAt=Date.now(); data.features=await featuresFor(clean); }
  else if(!existing.features||!existing.features.length) data.features=await featuresFor(clean);
  await window.weflixSocial.ourPut(pair,key,data).catch(()=>{});
}
async function ourListRemove(friend,key){
  await window.weflixSocial.ourRemove(pairIdFor(social.user,friend),key).catch(()=>{});
}
async function ourListSetWatched(friend,item,watched,together){
  const extra={watched:Boolean(watched),watchedAt:watched?Date.now():0};
  if(together!==undefined) extra.together=Boolean(together);
  await ourListAdd(friend,item,extra);
}
async function ourListRate(friend,item,rating){
  const value=rating===RATE_LIKE||rating===RATE_DISLIKE?rating:null;
  await ourListAdd(friend,item,{watched:true,watchedAt:Date.now(),ratings:{[social.user]:value}});
}

// ---- Watching together counts automatically ----
// Called every second from the watch-together room. Time only counts while you and a friend are
// both playing the same title. Past the threshold it's saved to your Our List as watched
// together, and you are asked to rate it (thumbs up/down) when you move on.
function socialRoomTick(){
  if(!room||!social.user||!activeItem||!room.myState||room.myState.paused) return;
  const myKey=roomKeyFor(activeItem,currentSelection());
  const showKey=watchlistKey(activeItem);
  Object.values(room.members||{}).forEach(member=>{
    const name=cleanUsername(member&&member.user);
    if(!name||name===social.user||!isFriend(name)||!memberOnline(member)) return;
    if(member.key!==myKey||member.paused) return;
    const id=pairIdFor(social.user,name)+"|"+showKey;
    social.together[id]=(social.together[id]||0)+1;
    const needed=activeItem.type==="Movie"?TOGETHER_MOVIE_SECONDS:TOGETHER_EPISODE_SECONDS;
    if(social.together[id]>=needed&&!social.recorded[id]){
      social.recorded[id]=true;
      const sel=currentSelection();
      const episodeLabel=activeItem.type==="TV"?"S"+(sel.seasonNumber||1)+" E"+(sel.episodeNumber||1):activeItem.type==="Anime"?"Episode "+(sel.episodeNumber||1):"";
      ourListAdd(name,activeItem,{watched:true,together:true,watchedAt:Date.now(),lastEpisode:episodeLabel});
      if(!social.pendingRates.some(entry=>entry.id===id)) social.pendingRates.push({id,friend:name,item:cleanRoomItem(activeItem)});
    }
  });
}
// ask for ratings when you move on from what you watched together
function flushRatePrompts(){
  if(!social.pendingRates.length) return;
  const next=social.pendingRates.shift();
  const entry=ourListFor(next.friend)[watchlistKey(next.item)];
  if(entry&&entry.ratings[social.user]){ flushRatePrompts(); return; }
  const verb=next.item.type==="Movie"?"How was":"How's";
  showSocialToast("You watched this with "+next.friend,verb+" “"+next.item.title+"”"+(next.item.type==="Movie"?"?":" so far?"),[
    {label:"Liked it",icon:"thumb-up",primary:true,run:()=>{ ourListRate(next.friend,next.item,RATE_LIKE); setTimeout(flushRatePrompts,600); }},
    {label:"Not for me",icon:"thumb-down",run:()=>{ ourListRate(next.friend,next.item,RATE_DISLIKE); setTimeout(flushRatePrompts,600); }},
    {label:"Later",run:()=>setTimeout(flushRatePrompts,600)}
  ],true,"film");
}

// ---- small toast for requests and rating prompts ----
function showSocialToast(title,text,actions,sticky,iconName){
  if(!socialToast) return;
  const titleEl=socialToast.querySelector(".social-toast-title");
  titleEl.replaceChildren();
  if(iconName){ const badge=document.createElement("span"); badge.className="social-toast-icon"; badge.append(icon(iconName)); titleEl.append(badge); }
  titleEl.append(document.createTextNode(title));
  socialToast.querySelector(".social-toast-text").textContent=text;
  const actionsEl=socialToast.querySelector(".social-toast-actions");
  actionsEl.replaceChildren(...(actions||[]).map(action=>{
    const button=document.createElement("button");
    button.type="button";
    button.className="social-toast-btn"+(action.primary?" is-primary":"");
    if(action.icon) setIcon(button,action.icon,action.label); else button.textContent=action.label;
    button.addEventListener("click",()=>{ hideSocialToast(); if(action.run) action.run(); });
    return button;
  }));
  socialToast.hidden=false;
  clearTimeout(showSocialToast.timer);
  if(!sticky) showSocialToast.timer=setTimeout(hideSocialToast,15000);
}
function hideSocialToast(){ if(socialToast) socialToast.hidden=true; }

// =====================================================================
// The recommender
// =====================================================================
function seedWeight(entry,now){
  const ratings=Object.values(entry.ratings||{});
  const likes=ratings.filter(value=>value===RATE_LIKE).length;
  const dislikes=ratings.filter(value=>value===RATE_DISLIKE).length;
  let weight=likes*1.0-dislikes*1.3;
  if(likes>=2) weight+=0.6;                       // you both loved it
  if(!ratings.length) weight+=entry.watched?0.5:0.25; // watched but not rated / just added
  else if(entry.watched&&likes&&!dislikes) weight+=0.2;
  if(entry.together) weight+=0.15;
  const age=(now-(entry.watchedAt||entry.addedAt||now))/86400000;
  return weight*(1+0.3*Math.exp(-age/30));          // recent picks count a little more
}
function tasteProfile(seeds){
  const profile={};
  const typeShare={};
  seeds.forEach(({entry,weight})=>{
    const features=(entry.features||[]).filter(feature=>!feature.startsWith("type:"));
    const scale=weight/Math.sqrt(Math.max(1,features.length));
    features.forEach(feature=>{ profile[feature]=(profile[feature]||0)+scale*(feature.startsWith("tag:")?0.7:1); });
    if(weight>0) typeShare[entry.item.type]=(typeShare[entry.item.type]||0)+weight;
  });
  const max=Math.max(0.0001,...Object.values(profile).map(Math.abs));
  Object.keys(profile).forEach(feature=>{ profile[feature]/=max; });
  const totalType=Object.values(typeShare).reduce((a,b)=>a+b,0)||1;
  Object.keys(typeShare).forEach(type=>{ typeShare[type]/=totalType; });
  return {profile,typeShare};
}
// similar titles to one seed, with the details needed for scoring
async function similarTo(item){
  if(item.type==="Anime"){
    const payload=await anilistFetch(`query($id:Int){Media(id:$id,type:ANIME){recommendations(sort:[RATING_DESC],perPage:20){nodes{mediaRecommendation{id title{english romaji} coverImage{large} bannerImage startDate{year} genres episodes averageScore isAdult status}}}}}`,{id:Number(item.anilistId)});
    const nodes=((((payload.data||{}).Media||{}).recommendations||{}).nodes)||[];
    return nodes.map(node=>node&&node.mediaRecommendation).filter(media=>media&&!media.isAdult&&media.status!=="NOT_YET_RELEASED").map(anilistCandidate).filter(Boolean);
  }
  const apiType=item.type==="Movie"?"movie":"tv";
  const payload=await tmdbFetch(apiType+"/"+item.tmdbId+"/recommendations");
  return (payload.results||[]).map(result=>tmdbCandidate(result,item.type)).filter(Boolean);
}
function tmdbCandidate(result,type){
  const title=result&&(result.title||result.name);
  if(!title||!Number.isInteger(result.id)||result.adult) return null;
  const mapped=mapTmdbResults([result])[0];
  if(!mapped) return null;
  const item=toItem(mapped,type);
  return {
    item,key:watchlistKey(item),
    features:normalizeGenres((result.genre_ids||[]).map(id=>TMDB_GENRE_NAMES[id]).filter(Boolean)),
    quality:(result.vote_count||0)>=50?(result.vote_average||0)/10:0.55,
    popularity:Math.min(1,Math.log10(1+(result.popularity||0))/3)
  };
}
function anilistCandidate(media){
  const mapped=mapAnilistResults([media])[0];
  if(!mapped) return null;
  const item=toItem(mapped,"Anime");
  return {
    item,key:watchlistKey(item),
    features:normalizeGenres(media.genres||[]),
    quality:media.averageScore?media.averageScore/100:0.55,
    popularity:0.5
  };
}
// broader searches built from your favourite genres, so even scattered picks give good results
async function discoverByTaste(profile,typeShare){
  const top=Object.entries(profile).filter(([feature,value])=>value>0.2&&!feature.startsWith("tag:")).sort((a,b)=>b[1]-a[1]).map(([feature])=>feature).slice(0,3);
  if(!top.length) return [];
  const jobs=[];
  const combos=[top.slice(0,2),[top[0]],top[2]?[top[2]]:null].filter(Boolean);
  Object.keys(typeShare).forEach(type=>{
    combos.forEach(combo=>{
      if(type==="Anime"){
        const genres=combo.filter(name=>ANILIST_GENRES.has(name));
        if(!genres.length) return;
        jobs.push(anilistFetch(`query($genres:[String]){Page(page:1,perPage:25){media(type:ANIME,genre_in:$genres,sort:[POPULARITY_DESC],isAdult:false,status_not:NOT_YET_RELEASED){id title{english romaji} coverImage{large} bannerImage startDate{year} genres episodes averageScore isAdult status}}}`,{genres})
          .then(payload=>(((payload.data||{}).Page||{}).media||[]).map(anilistCandidate).filter(Boolean)).catch(()=>[]));
      }else{
        const apiType=type==="Movie"?"movie":"tv";
        const ids=[...new Set(combo.map(name=>GENRE_TO_TMDB[apiType][name]).filter(Boolean))];
        if(!ids.length) return;
        jobs.push(tmdbFetch("discover/"+apiType,{with_genres:ids.join(","),sort_by:"popularity.desc","vote_count.gte":"300"})
          .then(payload=>(payload.results||[]).map(result=>tmdbCandidate(result,type)).filter(Boolean)).catch(()=>[]));
      }
    });
  });
  return (await Promise.all(jobs)).flat();
}
function ratingFrom(entry,user){ return entry&&entry.ratings?entry.ratings[user]:null; }
async function recommendForPair(friend,options={}){
  const list=Object.values(ourListFor(friend));
  const signature=JSON.stringify(list.map(entry=>[entry.key,entry.watched,entry.ratings]).sort())+"|"+(options.type||"");
  const pair=pairIdFor(social.user,friend);
  if(social.recCache[pair]&&social.recCache[pair].signature===signature) return social.recCache[pair].promise;
  const promise=(async()=>{
    const now=Date.now();
    const seeds=list.map(entry=>({entry,weight:seedWeight(entry,now)}));
    if(!seeds.length) return {picks:[],basedOn:0};
    const {profile,typeShare}=tasteProfile(seeds);
    const inList=new Set(list.map(entry=>entry.key));
    const pool=new Map();
    const touch=candidate=>{
      if(inList.has(candidate.key)) return null;
      if(!pool.has(candidate.key)) pool.set(candidate.key,{...candidate,collab:0,sources:[]});
      return pool.get(candidate.key);
    };
    const positive=seeds.filter(seed=>seed.weight>0.3).sort((a,b)=>b.weight-a.weight).slice(0,8);
    const negative=seeds.filter(seed=>seed.weight<-0.5).sort((a,b)=>a.weight-b.weight).slice(0,4);
    const [posResults,negResults,explore]=await Promise.all([
      Promise.all(positive.map(seed=>similarTo(seed.entry.item).catch(()=>[]))),
      Promise.all(negative.map(seed=>similarTo(seed.entry.item).catch(()=>[]))),
      discoverByTaste(profile,typeShare).catch(()=>[])
    ]);
    posResults.forEach((results,index)=>{
      const seed=positive[index];
      results.forEach((candidate,rank)=>{
        const slot=touch(candidate); if(!slot) return;
        const contribution=seed.weight/(1+rank*0.1);
        slot.collab+=contribution;
        slot.sources.push({entry:seed.entry,contribution});
      });
    });
    negResults.forEach((results,index)=>{
      const seed=negative[index];
      results.forEach((candidate,rank)=>{ const slot=pool.get(candidate.key); if(slot) slot.collab+=seed.weight*0.6/(1+rank*0.1); });
    });
    explore.forEach(candidate=>touch(candidate));
    const maxCollab=Math.max(0.0001,...[...pool.values()].map(candidate=>candidate.collab));
    const scored=[...pool.values()].map(candidate=>{
      const features=candidate.features||[];
      const fit=features.reduce((sum,feature)=>sum+(profile[feature]||0),0)/Math.sqrt(Math.max(1,features.length));
      const typeFit=typeShare[candidate.item.type]||0;
      const seenAlone=Object.keys(progress).some(progressKey=>progressKey.startsWith(candidate.key+":"));
      const score=(candidate.collab/maxCollab)*1.0+fit*1.2+candidate.quality*0.35+candidate.popularity*0.1+typeFit*0.3-(seenAlone?0.3:0);
      return {...candidate,score,fit};
    }).filter(candidate=>!options.type||candidate.item.type===options.type);
    // pick the best while keeping some variety (no wall of near-identical titles)
    scored.sort((a,b)=>b.score-a.score);
    // pick the best while keeping a mix: no wall of one genre, and no single watched title
    // driving most of the list (so one new favourite nudges the picks instead of taking over)
    const picks=[];
    const genreCount={};
    const seedCount={};
    const topSeed=candidate=>{
      const best=(candidate.sources||[]).slice().sort((a,b)=>b.contribution-a.contribution)[0];
      return best?best.entry.key:"";
    };
    while(picks.length<24&&scored.length){
      let bestIndex=0,bestValue=-Infinity;
      for(let index=0;index<Math.min(scored.length,60);index++){
        const candidate=scored[index];
        const lead=(candidate.features||[])[0];
        const crowd=lead?(genreCount[lead]||0):0;
        const seed=topSeed(candidate);
        const seedCrowd=seed?(seedCount[seed]||0):0;
        const value=candidate.score-Math.max(0,crowd-2)*0.12-Math.max(0,seedCrowd-2)*0.35;
        if(value>bestValue){ bestValue=value; bestIndex=index; }
      }
      const chosen=scored.splice(bestIndex,1)[0];
      const lead=(chosen.features||[])[0];
      if(lead) genreCount[lead]=(genreCount[lead]||0)+1;
      const chosenSeed=topSeed(chosen);
      if(chosenSeed) seedCount[chosenSeed]=(seedCount[chosenSeed]||0)+1;
      chosen.reason=reasonFor(chosen,friend,profile);
      picks.push(chosen);
    }
    return {picks,basedOn:list.length};
  })();
  social.recCache[pair]={signature,promise};
  promise.catch(()=>{ delete social.recCache[pair]; });
  return promise;
}
function reasonFor(candidate,friend,profile){
  const top=(candidate.sources||[]).sort((a,b)=>b.contribution-a.contribution)[0];
  if(top){
    const mine=ratingFrom(top.entry,social.user)===RATE_LIKE;
    const theirs=ratingFrom(top.entry,friend)===RATE_LIKE;
    const title=top.entry.item.title;
    if(mine&&theirs) return "You both liked "+title;
    if(mine) return "You liked "+title;
    if(theirs) return friend+" liked "+title;
    return "Like "+title;
  }
  const matched=(candidate.features||[]).filter(feature=>(profile[feature]||0)>0.25).slice(0,2);
  return matched.length?"Your mix: "+matched.join(" + "):"Popular pick";
}

// =====================================================================
// Pages: Friends (/friends) and Our List (/our-list/<name>)
// =====================================================================
const friendsView=document.querySelector("#friendsView");
const oursView=document.querySelector("#oursView");
const oursFriend=viewKey==="ours"?cleanUsername(route.withUser):"";
let socialRenderTimer=null;
let oursRecVersion=0;
function renderSocialViews(){
  clearTimeout(socialRenderTimer);
  socialRenderTimer=setTimeout(()=>{
    if(viewKey==="friends") renderFriendsPage();
    if(viewKey==="ours") renderOursPage();
  },60);
}
function enterSocialView(){
  document.querySelector("#catalogPage").classList.add("is-social");
  grid.hidden=true;
  pagination.hidden=true;
  renderHomeRows(false);
  if(viewKey==="friends"){
    friendsView.hidden=false;
    document.querySelector("#heroSection").classList.add("is-compact");
    renderHero(null);
    heroEyebrow.textContent="FRIENDS";
    heroTitle.textContent="Watch with your people";
    heroMeta.textContent="Add friends, build an Our List together, and get picks for the two of you.";
  }else{
    oursView.hidden=false;
    renderHero(null);
    heroEyebrow.textContent="OUR LIST";
    heroTitle.textContent=oursFriend?"You & "+oursFriend:"Our List";
    heroMeta.textContent="Finding picks for the two of you…";
    document.querySelector("#heroSection").classList.add("is-compact");
    document.querySelector("#catalogTitle").textContent=oursFriend?"You & "+oursFriend:"Our List";
    document.title="WeFlix | You & "+(oursFriend||"friend");
  }
  if(!loggedInUser()) return;
  status.textContent="Loading…";
  whenSocialReady().then(()=>{ status.textContent=""; renderSocialViews(); });
}
function makeFriendAvatar(name,size){
  const holder=document.createElement("span");
  holder.classList.add(size||"avatar-md");
  const profile=social.profiles[name];
  renderAvatarInto(holder,profile&&profile.avatar,name);
  if(friendOnline(name)) holder.classList.add("is-online");
  return holder;
}
function socialButton(label,className,handler){
  const button=document.createElement("button");
  button.type="button";
  button.className="social-btn"+(className?" "+className:"");
  if(label&&typeof label==="object"){ setIcon(button,label.icon,label.text); if(!label.text) button.classList.add("is-icon"); }
  else button.textContent=label;
  button.addEventListener("click",event=>{ event.stopPropagation(); handler(button); });
  return button;
}
function confirmButton(label,confirmLabel,handler){
  return socialButton(label,"is-ghost",button=>{
    if(button.dataset.confirm!=="1"){
      button.dataset.confirm="1"; button.textContent=confirmLabel; button.classList.add("is-danger");
      setTimeout(()=>{ button.dataset.confirm=""; button.textContent=label; button.classList.remove("is-danger"); },3000);
      return;
    }
    handler(button);
  });
}
function renderFriendsPage(){
  if(!friendsView||viewKey!=="friends") return;
  const query=search.value.trim().toLowerCase();
  const requestsEl=document.querySelector("#friendRequests");
  const requestsList=document.querySelector("#friendRequestsList");
  const listEl=document.querySelector("#friendsList");
  const all=Object.values(social.friends);
  const pending=all.filter(entry=>entry.status!=="friends").sort((a,b)=>(a.status==="incoming"?-1:1)-(b.status==="incoming"?-1:1)||b.since-a.since);
  requestsEl.hidden=!pending.length;
  requestsList.replaceChildren(...pending.map(entry=>{
    const row=document.createElement("div");
    row.className="friend-request";
    const text=document.createElement("div");
    text.className="friend-text";
    const name=document.createElement("strong"); name.textContent=entry.user;
    const sub=document.createElement("small"); sub.textContent=entry.status==="incoming"?"wants to be friends":"request sent — waiting for them";
    text.append(name,sub);
    const actions=document.createElement("div"); actions.className="friend-actions";
    if(entry.status==="incoming"){
      actions.append(
        socialButton("Accept","is-primary",()=>acceptFriend(entry.user)),
        socialButton("Decline","is-ghost",()=>removeFriend(entry.user))
      );
    }else actions.append(socialButton("Cancel","is-ghost",()=>removeFriend(entry.user)));
    row.append(makeFriendAvatar(entry.user,"avatar-sm"),text,actions);
    return row;
  }));
  const friends=friendNames().filter(name=>!query||name.toLowerCase().includes(query))
    .sort((a,b)=>Number(friendOnline(b))-Number(friendOnline(a))||a.localeCompare(b));
  if(!friends.length){
    const empty=document.createElement("p");
    empty.className="empty-state";
    empty.textContent=query?"No friends match that.":"No friends yet — add someone by their WeFlix username above.";
    listEl.replaceChildren(empty);
    return;
  }
  listEl.replaceChildren(...friends.map(name=>{
    const entries=Object.values(ourListFor(name));
    const watched=entries.filter(entry=>entry.watched).length;
    const queued=entries.length-watched;
    const card=document.createElement("article");
    card.className="friend-card";
    card.addEventListener("click",()=>{ location.href=routeHref({view:"ours",withUser:name}); });
    const text=document.createElement("div"); text.className="friend-text";
    const title=document.createElement("strong"); title.textContent=name;
    const presence=document.createElement("small"); presence.className=friendOnline(name)?"is-online":""; presence.textContent=friendPresenceText(name);
    const stats=document.createElement("small"); stats.textContent=watched+" watched together · "+queued+" to watch";
    text.append(title,presence,stats);
    const actions=document.createElement("div"); actions.className="friend-actions";
    actions.append(
      socialButton({icon:"users",text:"Our List"},"is-primary",()=>{ location.href=routeHref({view:"ours",withUser:name}); }),
      socialButton({icon:"chat",text:"Message"},"",()=>openChat(name)),
      confirmButton("Remove","Remove friend?",()=>removeFriend(name))
    );
    card.append(makeFriendAvatar(name,"avatar-lg"),text,actions);
    return card;
  }));
}

function oursCard(entry,friend,mode){
  const card=makeCard(entry.item,true);
  const foot=document.createElement("div");
  foot.className="ours-card-foot";
  if(mode==="queue"){
    const who=document.createElement("small");
    who.textContent="Added by "+(entry.addedBy===social.user?"you":entry.addedBy||friend);
    const actions=document.createElement("div"); actions.className="ours-card-actions";
    actions.append(
      socialButton({icon:"check",text:"Watched"},"",()=>ourListSetWatched(friend,entry.item,true)),
      socialButton({icon:"x"},"is-ghost",()=>ourListRemove(friend,entry.key))
    );
    actions.lastChild.title="Remove from Our List";
    foot.append(who,actions);
  }else{
    const mine=ratingFrom(entry,social.user);
    const theirs=ratingFrom(entry,friend);
    const rateRow=document.createElement("div"); rateRow.className="ours-rate";
    const like=socialButton({icon:"thumb-up"},"ours-rate-btn"+(mine===RATE_LIKE?" is-on":""),()=>ourListRate(friend,entry.item,mine===RATE_LIKE?null:RATE_LIKE));
    const dislike=socialButton({icon:"thumb-down"},"ours-rate-btn"+(mine===RATE_DISLIKE?" is-on is-bad":""),()=>ourListRate(friend,entry.item,mine===RATE_DISLIKE?null:RATE_DISLIKE));
    like.title="I liked it"; dislike.title="Not for me";
    const theirsEl=document.createElement("small");
    theirsEl.className="ours-theirs";
    theirsEl.className="ours-theirs"+(theirs===RATE_LIKE?" is-like":theirs===RATE_DISLIKE?" is-dislike":"");
    if(theirs) theirsEl.append(icon(theirs===RATE_LIKE?"thumb-up":"thumb-down"));
    theirsEl.append(document.createTextNode(theirs===RATE_LIKE?friend+" liked it":theirs===RATE_DISLIKE?friend+" didn't":friend+" hasn't rated"));
    rateRow.append(like,dislike,theirsEl);
    const meta=document.createElement("small");
    meta.textContent=(entry.together?"Watched together":"Watched")+(entry.lastEpisode?" · "+entry.lastEpisode:"");
    foot.append(rateRow,meta);
  }
  card.append(foot);
  return card;
}
async function renderOursPage(){
  if(!oursView||viewKey!=="ours") return;
  const friend=oursFriend;
  const head=document.querySelector("#oursHead");
  if(!friend||!isFriend(friend)){
    head.replaceChildren();
    document.querySelector("#oursBody").hidden=true;
    const empty=document.querySelector("#oursEmpty");
    empty.hidden=false;
    empty.textContent=friend&&social.ready?"You're not friends with “"+friend+"” yet — add them on the Friends page first.":"Pick a friend on the Friends page to open your Our List.";
    return;
  }
  document.querySelector("#oursEmpty").hidden=true;
  document.querySelector("#oursBody").hidden=false;
  const query=search.value.trim().toLowerCase();
  const entries=Object.values(ourListFor(friend)).filter(entry=>!query||entry.item.title.toLowerCase().includes(query));
  const queue=entries.filter(entry=>!entry.watched).sort((a,b)=>b.addedAt-a.addedAt);
  const watched=entries.filter(entry=>entry.watched).sort((a,b)=>b.watchedAt-a.watchedAt);
  // header
  const pairEl=document.createElement("div"); pairEl.className="ours-pair";
  const meAvatar=document.createElement("span"); meAvatar.classList.add("avatar-lg"); renderAvatarInto(meAvatar,avatarFor(social.user),social.user);
  pairEl.append(meAvatar,makeFriendAvatar(friend,"avatar-lg"));
  const text=document.createElement("div"); text.className="ours-head-text";
  const title=document.createElement("h3"); title.textContent="You & "+friend;
  const sub=document.createElement("small");
  const rated=watched.filter(entry=>Object.keys(entry.ratings).length).length;
  sub.textContent=watched.length+" watched together · "+queue.length+" to watch · "+rated+" rated · "+friendPresenceText(friend);
  text.append(title,sub);
  head.replaceChildren(pairEl,text);
  // lists
  const queueEl=document.querySelector("#oursQueue");
  const watchedEl=document.querySelector("#oursWatched");
  document.querySelector("#oursQueueSection").hidden=!queue.length&&Boolean(query);
  document.querySelector("#oursWatchedSection").hidden=!watched.length&&Boolean(query);
  queueEl.replaceChildren(...(queue.length?queue.map(entry=>oursCard(entry,friend,"queue")):[emptyNote("Nothing queued yet. Open any title and use the friends button next to Play to add it here.")]));
  watchedEl.replaceChildren(...(watched.length?watched.map(entry=>oursCard(entry,friend,"watched")):[emptyNote("Titles you watch together (10+ minutes in a watch-together room) show up here automatically.")]));
  // recommendations
  const version=++oursRecVersion;
  const recsEl=document.querySelector("#oursRecs");
  const recNote=document.querySelector("#oursRecNote");
  if(!Object.keys(ourListFor(friend)).length){
    recsEl.replaceChildren(emptyNote("Add or watch a few titles together and your picks will appear here."));
    recNote.textContent="";
    return;
  }
  if(!recsEl.children.length||recsEl.querySelector(".empty-state")) renderSkeletonCards(recsEl,8);
  try{
    const {picks,basedOn}=await recommendForPair(friend);
    if(version!==oursRecVersion) return;
    const shown=picks.filter(pick=>!query||pick.item.title.toLowerCase().includes(query));
    recsEl.replaceChildren(...(shown.length?shown.map(pick=>{
      const card=makeCard(pick.item,true);
      const reason=document.createElement("small"); reason.className="ours-reason"; reason.textContent=pick.reason;
      const add=socialButton({icon:"plus",text:"Our List"},"is-ghost ours-add",async button=>{ button.disabled=true; setIcon(button,"check","Added"); await ourListAdd(friend,pick.item); });
      card.append(reason,add);
      return card;
    }):[emptyNote(query?"No picks match that.":"Not enough to go on yet — rate a few titles you've watched.")]));
    recNote.textContent="Learning from "+basedOn+(basedOn===1?" title":" titles")+" you share · the more you watch and rate together, the sharper these get";
    if(picks[0]&&!query){
      renderHero(picks[0].item);
      heroEyebrow.textContent="PICKED FOR YOU & "+friend.toUpperCase();
      heroMeta.textContent=heroMeta.textContent+" · "+picks[0].reason;
      document.querySelector("#heroSection").classList.remove("is-compact");
    }
  }catch{
    if(version===oursRecVersion) recsEl.replaceChildren(emptyNote("Couldn't load picks right now — try again in a moment."));
  }
}
function emptyNote(text){
  const note=document.createElement("p");
  note.className="empty-state";
  note.textContent=text;
  return note;
}

// "Picked for you & …" row on the Movies / TV / Anime home pages, for the friend you share the
// most with
async function buildPairHomeRow(type){
  if(!loggedInUser()) return [];
  await whenSocialReady();
  const best=friendNames().map(name=>({name,count:Object.keys(ourListFor(name)).length})).filter(entry=>entry.count>0).sort((a,b)=>b.count-a.count)[0];
  if(!best) return [];
  const {picks}=await recommendForPair(best.name);
  const items=picks.filter(pick=>pick.item.type===type).slice(0,16).map(pick=>pick.item);
  if(items.length<4) return [];
  const row=buildRow("Picked for you & "+best.name,items,"rowPairPicks");
  return row?[row]:[];
}

// ---- friends button in the info panel: add to / manage Our List with a friend ----
const infoOursBtn=document.querySelector("#infoOursBtn");
const infoOursMenu=document.querySelector("#infoOursMenu");
function refreshInfoOursButton(){
  if(!infoOursBtn) return;
  const friends=friendNames();
  infoOursBtn.hidden=!friends.length||!infoItem;
  if(!infoItem) return;
  const key=watchlistKey(infoItem);
  const count=friends.filter(name=>ourListFor(name)[key]).length;
  infoOursBtn.classList.toggle("active",count>0);
  infoOursBtn.setAttribute("aria-label",count?"In Our List with "+count+(count===1?" friend":" friends"):"Add to Our List with a friend");
  if(!infoOursMenu.hidden) renderInfoOursMenu();
}
function renderInfoOursMenu(){
  if(!infoItem) return;
  const key=watchlistKey(infoItem);
  const heading=document.createElement("p"); heading.className="ours-menu-title"; heading.textContent="Our List / send to…";
  const rows=friendNames().map(name=>{
    const entry=ourListFor(name)[key];
    const row=document.createElement("div"); row.className="ours-menu-row";
    const label=document.createElement("span"); label.className="ours-menu-name";
    label.append(makeFriendAvatar(name,"avatar-xs"),document.createTextNode(" "+name));
    const actions=document.createElement("div"); actions.className="ours-menu-actions";
    if(!entry){
      actions.append(socialButton({icon:"plus",text:"Add"},"is-primary",()=>ourListAdd(name,infoItem)));
    }else{
      const mine=ratingFrom(entry,social.user);
      if(entry.watched){
        actions.append(
          socialButton({icon:"thumb-up"},"ours-rate-btn"+(mine===RATE_LIKE?" is-on":""),()=>ourListRate(name,infoItem,mine===RATE_LIKE?null:RATE_LIKE)),
          socialButton({icon:"thumb-down"},"ours-rate-btn"+(mine===RATE_DISLIKE?" is-on is-bad":""),()=>ourListRate(name,infoItem,mine===RATE_DISLIKE?null:RATE_DISLIKE))
        );
      }else actions.append(socialButton({icon:"check",text:"Watched"},"",()=>ourListSetWatched(name,infoItem,true,true)));
      actions.append(socialButton({icon:"x"},"is-ghost",()=>ourListRemove(name,key)));
    }
    const send=socialButton({icon:"send"},"is-ghost",async button=>{
      button.disabled=true;
      const ok=await shareTitleWith(name,infoItem);
      setIcon(button,ok?"check":"x",ok?"Sent":"");
      setTimeout(()=>{ setIcon(button,"send"); button.disabled=false; },1800);
    });
    send.title="Send this to "+name+" in Messages";
    actions.prepend(send);
    row.append(label,actions);
    return row;
  });
  infoOursMenu.replaceChildren(heading,...rows);
}
// the info panel clips its contents, so the menu floats above everything, pinned under the button
function placeInfoOursMenu(){
  const rect=infoOursBtn.getBoundingClientRect();
  const width=Math.min(320,window.innerWidth-24);
  infoOursMenu.style.width=width+"px";
  infoOursMenu.style.left=Math.max(12,Math.min(rect.left,window.innerWidth-width-12))+"px";
  const below=rect.bottom+8;
  const height=infoOursMenu.offsetHeight||200;
  infoOursMenu.style.top=(below+height>window.innerHeight-12?Math.max(12,rect.top-8-height):below)+"px";
}
window.addEventListener("resize",()=>{ if(infoOursMenu&&!infoOursMenu.hidden) placeInfoOursMenu(); });
document.querySelector("#infoModal")?.addEventListener("scroll",()=>{ if(infoOursMenu&&!infoOursMenu.hidden) placeInfoOursMenu(); },true);
if(infoOursBtn){
  infoOursBtn.addEventListener("click",event=>{
    event.stopPropagation();
    infoOursMenu.hidden=!infoOursMenu.hidden;
    if(!infoOursMenu.hidden){ renderInfoOursMenu(); placeInfoOursMenu(); }
  });
  document.addEventListener("click",event=>{
    if(!infoOursMenu.hidden&&!infoOursMenu.contains(event.target)&&event.target!==infoOursBtn) infoOursMenu.hidden=true;
  });
}
document.querySelector("#addFriendForm")?.addEventListener("submit",event=>{
  event.preventDefault();
  sendFriendRequest(document.querySelector("#addFriendInput").value);
});
document.querySelector("#socialToastClose")?.addEventListener("click",hideSocialToast);
setInterval(()=>{ if(viewKey==="friends"||viewKey==="ours") renderSocialViews(); },60000); // presence text
if(viewKey==="friends"||viewKey==="ours") setTimeout(enterSocialView,0);

// =====================================================================
// Settings → Username: rename your account (everything moves with you)
// =====================================================================
const changeUsernameForm=document.querySelector("#changeUsernameForm");
const usernameMessage=document.querySelector("#usernameMessage");
function sayUsername(text,isError){
  usernameMessage.textContent=text;
  usernameMessage.hidden=false;
  usernameMessage.classList.toggle("is-ok",!isError);
}
if(changeUsernameForm) changeUsernameForm.addEventListener("submit",async event=>{
  event.preventDefault();
  const oldName=loggedInUser();
  const newName=document.querySelector("#newUsername").value.trim();
  const pass=document.querySelector("#usernamePass").value;
  const button=document.querySelector("#changeUsernameBtn");
  if(!oldName||!window.weflixAccount||!window.weflixAuthGate){ sayUsername("Can't change it right now — try again in a moment.",true); return; }
  if(!/^[A-Za-z0-9_.-]{2,24}$/.test(newName)){ sayUsername("Use 2–24 letters, numbers, dots, dashes or underscores (no spaces).",true); return; }
  if(/^pair__/i.test(newName)){ sayUsername("That name isn't allowed.",true); return; }
  if(newName===oldName){ sayUsername("That's already your username.",true); return; }
  if(!window.weflixAuth){ sayUsername("Couldn't reach the server — try again in a moment.",true); return; }
  if(!(await window.weflixAuth.verifyPassword(pass))){ sayUsername("Current password is wrong.",true); return; }
  if(newName.toLowerCase()!==oldName.toLowerCase()&&await window.weflixAuth.nameTaken(newName)){ sayUsername("“"+newName+"” is already taken.",true); return; }
  button.disabled=true;
  try{
    if(room) await leaveRoom();
    stopCloudSync();
    await window.weflixAccount.rename(oldName,newName,pass,window.weflixAuthGate.deviceId,text=>sayUsername(text,false));
    // this device: switch to the new name without losing anything stored locally
    try{
      localStorage.setItem(window.weflixAuthGate.authKey,newName);
      if(syncMeta){ syncMeta.owner=newName; saveSyncMetaNow(); }
      const avatar=localStorage.getItem(AVATAR_CACHE_PREFIX+oldName);
      if(avatar!==null) localStorage.setItem(AVATAR_CACHE_PREFIX+newName,avatar);
      localStorage.removeItem(AVATAR_CACHE_PREFIX+oldName);
      const seen=localStorage.getItem(activitySeenKey(oldName));
      if(seen!==null) localStorage.setItem(activitySeenKey(newName),seen);
    }catch{}
    sayUsername("Done! You're now “"+newName+"”. Reloading…",false);
    setTimeout(()=>location.reload(),1200);
  }catch(error){
    console.warn("[weflix] rename failed",error);
    sayUsername("Something went wrong partway — your old username still works. Try again in a moment.",true);
    button.disabled=false;
    requestCloudSync(oldName);
  }
});

// =====================================================================
// Messages with friends
// ---------------------------------------------------------------------
// users/pair__{a}__{b}/messages/{id}  {from, ts, kind: text|title|room, text?, item?, code?}
// users/{me}/chatmeta/{friend}        {lastRead}
// =====================================================================
const CHAT_PAGE=60;
const chat={unsubs:{},metaUnsub:null,messages:{},lastRead:{},openWith:null,started:false,notified:{}};
const chatToggle=document.querySelector("#chatToggle");
const chatBadge=document.querySelector("#chatBadge");
const chatDock=document.querySelector("#chatDock");
const chatListEl=document.querySelector("#chatList");
const chatConvoEl=document.querySelector("#chatConvo");
const chatMessagesEl=document.querySelector("#chatMessages");
const chatTitleEl=document.querySelector("#chatTitle");
const chatBackBtn=document.querySelector("#chatBack");
const chatForm=document.querySelector("#chatForm");
const chatInput=document.querySelector("#chatInput");
const chatInviteBtn=document.querySelector("#chatInviteBtn");

function sanitizeChatMessage(raw,id){
  if(!raw||typeof raw!=="object") return null;
  const from=cleanUsername(raw.from);
  const ts=Number(raw.ts)||0;
  if(!from||!ts) return null;
  const message={id,from,ts,kind:"text"};
  if(raw.kind==="title"){
    const item=sanitizeRoomItem(raw.item);
    if(!item) return null;
    message.kind="title"; message.item=item;
    message.text=String(raw.text||"").slice(0,300);
  }else if(raw.kind==="room"){
    const code=String(raw.code||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6);
    if(code.length!==6) return null;
    message.kind="room"; message.code=code;
    message.title=String(raw.title||"").slice(0,120);
  }else{
    const text=String(raw.text||"").slice(0,1000);
    if(!text.trim()) return null;
    message.text=text;
  }
  return message;
}
// called from the friends module whenever the friend list changes
function syncChatSubscriptions(){
  if(!social.user||!window.weflixSocial||!window.weflixSocial.watchChat) return;
  if(!chat.metaUnsub){
    chat.metaUnsub=window.weflixSocial.watchChatMeta(social.user,meta=>{
      chat.lastRead={};
      Object.entries(meta||{}).forEach(([friend,data])=>{ const name=cleanUsername(friend); if(name) chat.lastRead[name]=Number(data&&data.lastRead)||0; });
      renderChat();
    });
  }
  const friends=new Set(friendNames());
  Object.keys(chat.unsubs).forEach(friend=>{ if(!friends.has(friend)){ try{ chat.unsubs[friend](); }catch{} delete chat.unsubs[friend]; delete chat.messages[friend]; } });
  friends.forEach(friend=>{
    if(chat.unsubs[friend]) return;
    let first=true;
    chat.unsubs[friend]=window.weflixSocial.watchChat(pairIdFor(social.user,friend),CHAT_PAGE,raw=>{
      const before=chat.messages[friend]||[];
      const list=raw.map(([id,data])=>sanitizeChatMessage(data,id)).filter(Boolean).sort((a,b)=>a.ts-b.ts);
      chat.messages[friend]=list;
      // new message from them while you're not looking at this chat → pop-up
      if(!first){
        const knownIds=new Set(before.map(message=>message.id));
        const fresh=list.filter(message=>!knownIds.has(message.id)&&message.from===friend);
        const visible=chat.openWith===friend&&!chatDock.hidden&&document.visibilityState==="visible";
        if(fresh.length&&!visible) notifyChat(friend,fresh[fresh.length-1]);
      }
      first=false;
      if(chat.openWith===friend&&!chatDock.hidden) markChatRead(friend);
      renderChat();
    });
  });
  if(chatToggle) chatToggle.hidden=!friends.size;
  renderChat();
}
function stopChat(){
  Object.values(chat.unsubs).forEach(stop=>{ try{ stop(); }catch{} });
  if(chat.metaUnsub){ try{ chat.metaUnsub(); }catch{} }
  Object.values(chat.theirReadUnsubs||{}).forEach(stop=>{ try{ stop(); }catch{} });
  Object.assign(chat,{unsubs:{},metaUnsub:null,messages:{},lastRead:{},openWith:null,notified:{},theirRead:{},theirReadUnsubs:{}});
  if(chatDock) chatDock.hidden=true;
  if(chatToggle) chatToggle.hidden=true;
  updateChatBadge();
}
function unreadFrom(friend){
  const lastRead=chat.lastRead[friend]||0;
  return (chat.messages[friend]||[]).filter(message=>message.from===friend&&message.ts>lastRead).length;
}
function updateChatBadge(){
  if(!chatBadge) return;
  const total=friendNames().reduce((sum,friend)=>sum+unreadFrom(friend),0);
  chatBadge.hidden=!total;
  chatBadge.textContent=total>9?"9+":String(total||"");
}
function markChatRead(friend){
  const list=chat.messages[friend]||[];
  const latest=list.length?list[list.length-1].ts:0;
  if(!latest||(chat.lastRead[friend]||0)>=latest) return;
  chat.lastRead[friend]=latest;
  window.weflixSocial.setChatRead(social.user,friend,latest).catch(()=>{});
  updateChatBadge();
}
function previewText(message){
  if(!message) return "Say hi";
  const prefix=message.from===social.user?"You: ":"";
  if(message.kind==="title") return prefix+"Sent “"+message.item.title+"”";
  if(message.kind==="room") return prefix+"Watch-together invite";
  return prefix+message.text;
}
function chatTime(ts){
  const date=new Date(ts), now=new Date();
  const sameDay=date.toDateString()===now.toDateString();
  return sameDay?date.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}):date.toLocaleDateString([], {day:"numeric",month:"short"});
}

// ---- sending ----
async function sendChat(friend,payload){
  if(!social.user||!isFriend(friend)) return false;
  try{
    await window.weflixSocial.sendChat(pairIdFor(social.user,friend),{from:social.user,ts:Date.now(),...payload});
    return true;
  }catch{ return false; }
}
function shareTitleWith(friend,item){
  const clean=sanitizeRoomItem(cleanRoomItem(item));
  if(!clean) return Promise.resolve(false);
  return sendChat(friend,{kind:"title",item:clean});
}

// ---- drawing ----
function renderChat(){
  updateChatBadge();
  if(!chatDock||chatDock.hidden) return;
  if(chat.openWith&&isFriend(chat.openWith)) renderConversation(chat.openWith);
  else renderChatList();
}
function renderChatList(){
  chat.openWith=null;
  chatConvoEl.hidden=true;
  chatListEl.hidden=false;
  chatBackBtn.hidden=true;
  chatTitleEl.textContent="Messages";
  const friends=friendNames().sort((a,b)=>{
    const la=(chat.messages[a]||[]).slice(-1)[0], lb=(chat.messages[b]||[]).slice(-1)[0];
    return (lb?lb.ts:0)-(la?la.ts:0)||a.localeCompare(b);
  });
  if(!friends.length){
    const empty=document.createElement("p"); empty.className="chat-empty";
    empty.textContent="Add friends on the Friends page to message them.";
    chatListEl.replaceChildren(empty);
    return;
  }
  chatListEl.replaceChildren(...friends.map(friend=>{
    const last=(chat.messages[friend]||[]).slice(-1)[0];
    const unread=unreadFrom(friend);
    const row=document.createElement("button");
    row.type="button";
    row.className="chat-thread"+(unread?" is-unread":"");
    const text=document.createElement("span"); text.className="chat-thread-text";
    const name=document.createElement("strong"); name.textContent=friend;
    const preview=document.createElement("small"); preview.textContent=previewText(last);
    text.append(name,preview);
    const side=document.createElement("span"); side.className="chat-thread-side";
    const time=document.createElement("small"); time.textContent=last?chatTime(last.ts):"";
    side.append(time);
    if(unread){ const badge=document.createElement("span"); badge.className="chat-unread"; badge.textContent=String(unread); side.append(badge); }
    row.append(makeFriendAvatar(friend,"avatar-sm"),text,side);
    row.addEventListener("click",()=>openChat(friend));
    return row;
  }));
}
function renderConversation(friend){
  chatListEl.hidden=true;
  chatConvoEl.hidden=false;
  chatBackBtn.hidden=false;
  chatTitleEl.replaceChildren(makeFriendAvatar(friend,"avatar-xs"),document.createTextNode(" "+friend));
  const presence=document.createElement("small"); presence.className="chat-presence"; presence.textContent=" · "+friendPresenceText(friend);
  chatTitleEl.append(presence);
  if(chatInviteBtn){
    chatInviteBtn.hidden=!room;
    if(room) setIcon(chatInviteBtn,"users","Invite to room "+room.code);
  }
  const list=chat.messages[friend]||[];
  const nearBottom=chatMessagesEl.scrollHeight-chatMessagesEl.scrollTop-chatMessagesEl.clientHeight<60;
  if(!list.length){
    const empty=document.createElement("p"); empty.className="chat-empty";
    empty.textContent="No messages yet. Say hi, or send a title from its friends button.";
    chatMessagesEl.replaceChildren(empty);
    return;
  }
  let lastDay="";
  const nodes=[];
  list.forEach(message=>{
    const day=new Date(message.ts).toDateString();
    if(day!==lastDay){
      lastDay=day;
      const divider=document.createElement("div"); divider.className="chat-day";
      divider.textContent=day===new Date().toDateString()?"Today":new Date(message.ts).toLocaleDateString([], {weekday:"short",day:"numeric",month:"short"});
      nodes.push(divider);
    }
    const mine=message.from===social.user;
    const bubble=document.createElement("div");
    bubble.className="chat-bubble"+(mine?" is-mine":"");
    if(message.kind==="title"){
      bubble.classList.add("is-card");
      const card=document.createElement("button"); card.type="button"; card.className="chat-title-card";
      const img=document.createElement("img"); img.alt=""; img.loading="lazy";
      if(message.item.image) img.src=message.item.image; else img.hidden=true;
      const info=document.createElement("span");
      const title=document.createElement("strong"); title.textContent=message.item.title;
      const meta=document.createElement("small"); meta.textContent=[message.item.type,message.item.year].filter(Boolean).join(" · ")+" · tap to open";
      info.append(title,meta);
      card.append(img,info);
      card.addEventListener("click",()=>openInfo(message.item));
      bubble.append(card);
    }else if(message.kind==="room"){
      bubble.classList.add("is-card");
      const text=document.createElement("p");
      text.textContent=(mine?"You invited "+friend:message.from+" invited you")+" to watch together"+(message.title?": "+message.title:"")+".";
      bubble.append(text);
      if(!mine){
        const join=document.createElement("button"); join.type="button"; join.className="social-btn is-primary";
        setIcon(join,"users","Join room "+message.code);
        join.addEventListener("click",()=>{ closeChat(); joinRoom(message.code); });
        bubble.append(join);
      }
    }else{
      const text=document.createElement("p"); text.textContent=message.text;
      bubble.append(text);
    }
    const time=document.createElement("small"); time.className="chat-time"; time.textContent=new Date(message.ts).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
    bubble.append(time);
    nodes.push(bubble);
  });
  // "Seen" under your last message once they've read it
  const lastMine=list[list.length-1].from===social.user?list[list.length-1]:null;
  if(lastMine&&theirLastRead(friend)>=lastMine.ts){
    const seen=document.createElement("small"); seen.className="chat-seen"; seen.textContent="Seen";
    nodes.push(seen);
  }
  chatMessagesEl.replaceChildren(...nodes);
  if(nearBottom||chat.justOpened){ chatMessagesEl.scrollTop=chatMessagesEl.scrollHeight; chat.justOpened=false; }
}
function theirLastRead(friend){ return (chat.theirRead&&chat.theirRead[friend])||0; }

// ---- open / close ----
function openChat(friend){
  if(!chatDock) return;
  chatDock.hidden=false;
  document.body.classList.add("chat-open");
  if(friend&&isFriend(friend)){
    chat.openWith=friend;
    chat.justOpened=true;
    markChatRead(friend);
    watchTheirRead(friend);
    renderConversation(friend);
    setTimeout(()=>chatInput.focus(),50);
  }else renderChatList();
  updateChatBadge();
}
function closeChat(){
  if(!chatDock) return;
  chatDock.hidden=true;
  document.body.classList.remove("chat-open");
  chat.openWith=null;
}
// whether they've seen your messages (their read marker)
function watchTheirRead(friend){
  chat.theirRead=chat.theirRead||{};
  chat.theirReadUnsubs=chat.theirReadUnsubs||{};
  if(chat.theirReadUnsubs[friend]) return;
  chat.theirReadUnsubs[friend]=window.weflixSocial.watchChatRead(friend,social.user,value=>{
    chat.theirRead[friend]=Number(value)||0;
    if(chat.openWith===friend) renderConversation(friend);
  });
}
function notifyChat(friend,message){
  if(chat.notified[message.id]) return;
  chat.notified[message.id]=true;
  showSocialToast(friend,previewText(message).slice(0,140),[
    {label:"Reply",primary:true,run:()=>openChat(friend)},
    {label:"Later"}
  ],false,"chat");
}

chatToggle?.addEventListener("click",()=>{ if(chatDock.hidden) openChat(); else closeChat(); });
document.querySelector("#chatClose")?.addEventListener("click",closeChat);
chatBackBtn?.addEventListener("click",()=>{ chat.openWith=null; renderChatList(); });
chatForm?.addEventListener("submit",async event=>{
  event.preventDefault();
  const friend=chat.openWith;
  const text=chatInput.value.trim().slice(0,1000);
  if(!friend||!text) return;
  chatInput.value="";
  chatInput.style.height="";
  const ok=await sendChat(friend,{kind:"text",text});
  if(!ok){ chatInput.value=text; showSocialToast("Not sent","That message didn't send — check your connection.",[{label:"OK"}],false,"chat"); }
});
chatInput?.addEventListener("keydown",event=>{
  if(event.key==="Enter"&&!event.shiftKey){ event.preventDefault(); chatForm.requestSubmit(); }
});
chatInput?.addEventListener("input",()=>{ chatInput.style.height=""; chatInput.style.height=Math.min(120,chatInput.scrollHeight)+"px"; });
chatInviteBtn?.addEventListener("click",async()=>{
  if(!room||!chat.openWith) return;
  const title=room.data&&room.data.item?describeSelection(room.data.item,room.data.selection):"";
  await sendChat(chat.openWith,{kind:"room",code:room.code,title});
});
document.addEventListener("keydown",event=>{ if(event.key==="Escape"&&chatDock&&!chatDock.hidden) closeChat(); });
setInterval(()=>{ if(chatDock&&!chatDock.hidden) renderChat(); },60000);

// ---- Stay up to date ----
// A page left open (a tab, or WeFlix added to a phone's home screen) keeps running the code it
// loaded with, which can break things like watch-together rooms after an update. Check the live
// index.html every few minutes and when the tab comes back: if a newer version is deployed,
// reload quietly when nothing is playing and the tab is in the background; otherwise show a
// "reload" bar so nobody is interrupted mid-film or mid-room.
let updateAvailable=false,updateBanner=null;
function updateSafeToReload(){
  return !room&&!modal.classList.contains("open")&&!document.querySelector(".settings-modal:not(.is-hidden)");
}
function showUpdateBanner(){
  if(updateBanner){ updateBanner.hidden=false; return; }
  updateBanner=document.createElement("div");
  updateBanner.className="update-banner";
  updateBanner.setAttribute("role","status");
  const text=document.createElement("span"); text.textContent="A new version of WeFlix is ready.";
  const reload=document.createElement("button"); reload.type="button"; reload.className="update-banner-reload";
  setIcon(reload,"refresh","Reload");
  reload.addEventListener("click",()=>location.reload());
  const dismiss=document.createElement("button"); dismiss.type="button"; dismiss.className="update-banner-close"; dismiss.setAttribute("aria-label","Later");
  setIcon(dismiss,"x");
  dismiss.addEventListener("click",()=>{ updateBanner.hidden=true; });
  updateBanner.append(text,reload,dismiss);
  document.body.append(updateBanner);
}
function maybeApplyUpdate(){
  if(!updateAvailable) return;
  if(updateSafeToReload()&&document.visibilityState==="hidden"){ location.reload(); return; }
  showUpdateBanner();
}
async function checkForUpdate(){
  if(updateAvailable){ maybeApplyUpdate(); return; }
  if(!RUNNING_VERSION) return;
  try{
    const res=await fetch("/index.html?update-check="+Date.now(),{cache:"no-store"});
    if(!res.ok) return;
    const match=(await res.text()).match(/script\.js\?v=([\w.-]+)/);
    if(match&&match[1]!==RUNNING_VERSION){ updateAvailable=true; maybeApplyUpdate(); }
  }catch{}
}
setTimeout(checkForUpdate,30000);
setInterval(checkForUpdate,5*60*1000);
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible") checkForUpdate();
  else maybeApplyUpdate();
});
