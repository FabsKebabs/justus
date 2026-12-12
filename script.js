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

let passwordOverridesPromise=null;
function loadPasswordOverrides(){
  if(!passwordOverridesPromise){
    passwordOverridesPromise=new Promise(resolve=>{
      withAuth(auth=>{
        if(!auth) return resolve({});
        auth.getPasswordOverrides().then(data=>resolve(data||{})).catch(()=>resolve({}));
      });
    });
  }
  return passwordOverridesPromise;
}
function refreshPasswordOverrides(){
  passwordOverridesPromise=null;
  return loadPasswordOverrides();
}
function effectivePassword(user,credentials){
  return credentials?credentials[user]:undefined;
}
// kick off an early fetch so it's usually ready by the time someone submits a form
loadPasswordOverrides();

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
  }
  function forceLogout(message){
    stopCloudSync();
    try{ localStorage.removeItem(AUTH_KEY); }catch{}
    if(unwatch){ try{ unwatch(); }catch{} unwatch=null; }
    if(gate) gate.classList.remove("is-hidden");
    document.body.classList.add("auth-locked");
    if(errorEl){ errorEl.textContent=message||"Signed out."; errorEl.hidden=false; }
  }
  function watchForTakeover(user){
    if(unwatch){ try{ unwatch(); }catch{} unwatch=null; }
    withSession(session=>{
      if(!session) return;
      try{
        unwatch=session.watch(user,data=>{
          if(data&&data.deviceId&&data.deviceId!==deviceId){
            forceLogout("This login was used on another device, so you've been signed out here.");
          }
        });
      }catch{}
    });
  }

  if(isLoggedIn()){
    reveal();
    const user=currentUser();
    if(user){
      checkActivity(user);
      requestCloudSync(user);
      withSession(session=>{
        if(!session) return;
        session.check(user).then(data=>{
          if(data&&data.deviceId&&data.deviceId!==deviceId){
            forceLogout("This login was used on another device, so you've been signed out here.");
          }else{
            session.claim(user,deviceId).catch(()=>{});
            watchForTakeover(user);
          }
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
      const overrides=await loadPasswordOverrides();
      const user=findCanonicalUser(typed,overrides);
      const expected=user?effectivePassword(user,overrides):null;
      if(user&&expected&&expected===pass){
        try{ localStorage.setItem(AUTH_KEY,user); }catch{}
        if(errorEl) errorEl.hidden=true;
        reveal();
        checkActivity(user);
        requestCloudSync(user);
        const session=await new Promise(resolve=>withSession(resolve));
        if(session){ try{ await session.claim(user,deviceId); }catch{} }
        watchForTakeover(user);
      }else{
        if(errorEl){ errorEl.textContent="Wrong username or password."; errorEl.hidden=false; }
        document.querySelector("#authPass").value="";
      }
    });
  }
  const logoutLink=document.querySelector("#logoutLink");
  if(logoutLink) logoutLink.addEventListener("click",event=>{
    event.preventDefault();
    try{ localStorage.removeItem(AUTH_KEY); }catch{}
    if(unwatch){ try{ unwatch(); }catch{} }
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
      const overrides=await loadPasswordOverrides();
      if(effectivePassword(user,overrides)!==currentPassVal){
        if(settingsMessage){ settingsMessage.textContent="Current password is wrong."; settingsMessage.hidden=false; }
        return;
      }
      withAuth(auth=>{
        if(!auth){
          if(settingsMessage){ settingsMessage.textContent="Can't save right now — try again in a moment."; settingsMessage.hidden=false; }
          return;
        }
        auth.setPasswordOverride(user,newPassVal).then(()=>{
          refreshPasswordOverrides();
          if(settingsMessage){ settingsMessage.textContent="Password updated."; settingsMessage.hidden=false; }
          if(changePasswordForm) changePasswordForm.reset();
        }).catch(()=>{
          if(settingsMessage){ settingsMessage.textContent="Couldn't save the new password — check your connection and try again."; settingsMessage.hidden=false; }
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

async function tmdbFetch(path,params={}){
  const url=new URL(TMDB_BASE+path);
  url.searchParams.set("language","en-US");
  Object.entries(params).forEach(([key,value])=>url.searchParams.set(key,value));
  const response=await fetch(url.toString(),{headers:{Accept:"application/json",Authorization:"Bearer "+TMDB_TOKEN}});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok){
    const message=(response.status===401||response.status===403)?"TMDB rejected the configured credentials.":(response.status===429?"TMDB rate limit reached. Try again shortly.":"TMDB could not complete the request.");
    throw new Error(message);
  }
  return payload;
}

async function anilistFetch(query,variables){
  const response=await fetch(ANILIST_URL,{
    method:"POST",
    headers:{Accept:"application/json","Content-Type":"application/json"},
    body:JSON.stringify({query,variables})
  });
  const payload=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error("AniList is temporarily unavailable.");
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
  // AniList's genre_in/tag_in only match ANY of the given values (OR). When more than
  // one genre/tag is selected we want titles that have ALL of them (AND), so we over-fetch
  // a wider OR-matched set and narrow it down ourselves below.
  const needsAndFilter=(genreList.length+tagList.length)>1;
  const graphqlQuery=`query ($page: Int, $perPage: Int, $search: String, $genreIn: [String], $tagIn: [String], $seasonYear: Int, $season: MediaSeason) {
    Page(page: $page, perPage: $perPage) {
      pageInfo { currentPage lastPage total }
      media(type: ANIME, sort: POPULARITY_DESC, search: $search, genre_in: $genreIn, tag_in: $tagIn, seasonYear: $seasonYear, season: $season, isAdult: false) {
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
  const payload=await anilistFetch(graphqlQuery,{
    page:safePage,perPage:needsAndFilter?50:20,
    search:query?query.slice(0,120):null,
    genreIn:genreList.length?genreList:null,
    tagIn:tagList.length?tagList:null,
    seasonYear:filters.year?Number(filters.year):null,
    season:filters.season||null
  });
  const pageData=(payload.data&&payload.data.Page)||{};
  const pageInfo=pageData.pageInfo||{};
  if(needsAndFilter&&Array.isArray(pageData.media)){
    pageData.media=pageData.media.filter(item=>{
      const itemGenres=item.genres||[];
      const itemTags=(item.tags||[]).map(tag=>tag&&tag.name).filter(Boolean);
      return genreList.every(name=>itemGenres.includes(name))&&tagList.every(name=>itemTags.includes(name));
    }).slice(0,20);
  }
  const results=mapAnilistResults(pageData.media);
  return {
    page:pageInfo.currentPage||safePage,
    total_pages:pageInfo.lastPage||1,
    total_results:pageInfo.total||results.length,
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
      media(type: ANIME, sort: $sort, genre: $genre, isAdult: false) {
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
      title { english romaji }
      coverImage { large }
      bannerImage
      startDate { year }
      trailer { id site thumbnail }
      characters(perPage: 6, sort: [ROLE]) {
        edges { node { name { full } } }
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

async function fetchInfoDetails(item){
  if(item.type==="Movie"){
    const data=await tmdbFetch("movie/"+item.tmdbId,{append_to_response:"credits,videos"});
    const videos=(data.videos&&data.videos.results)||[];
    const trailer=videos.find(v=>v.site==="YouTube"&&v.type==="Trailer")||videos.find(v=>v.site==="YouTube"&&v.type==="Teaser");
    return {
      overview:data.overview||"",
      genres:(data.genres||[]).map(g=>g.name),
      cast:((data.credits&&data.credits.cast)||[]).slice(0,6).map(c=>c.name),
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
      cast:((data.credits&&data.credits.cast)||[]).slice(0,6).map(c=>c.name),
      runtime:data.number_of_seasons?data.number_of_seasons+(data.number_of_seasons===1?" season":" seasons"):(runMin?runMin+" min":""),
      rating:data.vote_average?data.vote_average.toFixed(1):"",
      trailerKey:trailer?trailer.key:null
    };
  }
  const media=await fetchAnimeMedia(item.anilistId);
  const trailer=media.trailer&&String(media.trailer.site||"").toLowerCase()==="youtube"?media.trailer.id:null;
  const cast=((media.characters&&media.characters.edges)||[]).map(edge=>edge.node&&edge.node.name&&edge.node.name.full).filter(Boolean).slice(0,6);
  return {
    overview:(media.description||"").replace(/<[^>]+>/g,""),
    genres:media.genres||[],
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
  list:{title:"My List",type:null,source:"list",apiType:null,eyebrow:"YOUR LIST",note:"Saved by you"}
};
const pageUrl=new URL(location.href);
const viewKey=views[pageUrl.searchParams.get("view")]?pageUrl.searchParams.get("view"):"movies";
const view=views[viewKey];
const requestedPage=Math.max(1,Number.parseInt(pageUrl.searchParams.get("page"),10)||1);
const searchQuery=(pageUrl.searchParams.get("q")||"").trim();
const requestedGenre=pageUrl.searchParams.get("genre")||"";
const requestedYear=pageUrl.searchParams.get("year")||"";
const requestedSeason=pageUrl.searchParams.get("season")||"";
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
const infoCast=document.querySelector("#infoCast");
const infoGenres=document.querySelector("#infoGenres");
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
function requestCloudSync(user){ setTimeout(()=>{ startCloudSync(user); },0); }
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
  if((listChanged||likesChanged)&&infoItem) syncInfoButtons(infoItem);
  if(!homeRows.hidden&&(listChanged||progressChanged)) refreshPersonalRows(progressChanged,listChanged);
}
function refreshBookmarkButtons(){
  document.querySelectorAll(".poster-bookmark-btn[data-key]").forEach(button=>{
    const inList=hasOwn(watchlist,button.dataset.key);
    button.classList.toggle("active",inList);
    button.textContent=inList?"✓":"+";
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
function showUnavailable(){ unavailableOverlay.hidden=false; playerLoading.hidden=true; clearTimeout(loadingTimer); }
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

function makeCard(item,showBadge=false,removable=false){
  const card=document.createElement("article"); card.className="poster-card";
  const wrap=document.createElement("div"); wrap.className="poster-wrap";
  const img=document.createElement("img"); img.className="poster-image";
  img.src=item.image||"https://placehold.co/500x750/171923/ffffff?text="+encodeURIComponent(item.title);
  img.alt=item.title+" poster"; img.loading="lazy";
  img.onerror=()=>{img.onerror=null;img.src="https://placehold.co/500x750/171923/ffffff?text="+encodeURIComponent(item.title)};
  const overlay=document.createElement("div"); overlay.className="poster-overlay";
  const playBtn=document.createElement("button"); playBtn.type="button"; playBtn.className="poster-play-btn"; playBtn.textContent="▶";
  playBtn.setAttribute("aria-label","Play "+item.title);
  playBtn.addEventListener("click",event=>{event.stopPropagation();openPlayer(item)});
  const bookmarkBtn=document.createElement("button"); bookmarkBtn.type="button"; bookmarkBtn.className="poster-bookmark-btn";
  bookmarkBtn.dataset.key=watchlistKey(item);
  const inList=isInWatchlist(item);
  if(inList) bookmarkBtn.classList.add("active");
  bookmarkBtn.textContent=inList?"✓":"+";
  bookmarkBtn.setAttribute("aria-label",inList?"Remove from My List":"Add to My List");
  bookmarkBtn.addEventListener("click",event=>{
    event.stopPropagation();
    toggleWatchlist(item);
    const nowIn=bookmarkBtn.classList.toggle("active");
    bookmarkBtn.textContent=nowIn?"✓":"+";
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
  const params=new URLSearchParams({view:viewKey,page:String(page)});
  if(query) params.set("q",query);
  if(genre) params.set("genre",genre);
  if(year) params.set("year",year);
  if(season) params.set("season",season);
  return "?"+params.toString();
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
  const next=new URL(location.href);
  next.searchParams.set("view",viewKey);
  next.searchParams.set("page",String(page));
  if(query) next.searchParams.set("q",query); else next.searchParams.delete("q");
  if(genre) next.searchParams.set("genre",genre); else next.searchParams.delete("genre");
  if(year) next.searchParams.set("year",year); else next.searchParams.delete("year");
  if(season) next.searchParams.set("season",season); else next.searchParams.delete("season");
  history.replaceState(null,"",next);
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

async function loadCatalog(page=1,query=searchQuery,filters={genre:currentGenreParam(),year:yearFilter.value,season:currentSeasonParam()}){
  const version=++requestVersion;
  renderSkeletonCards(grid,10);
  pagination.replaceChildren();
  status.textContent="Loading titles…";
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
    renderHero(items[0]||null);
    status.textContent=state.totalResults.toLocaleString()+" titles · Page "+state.page+" of "+state.totalPages;
    if(!items.length){const empty=document.createElement("p");empty.className="empty-state";empty.textContent=query?"No matching titles.":"No titles found on this page.";grid.append(empty);}
    renderPagination();
    updateAddress(state.page,query,filters.genre,filters.year,filters.season);
    renderHomeRows(state.page===1&&!query&&!filters.genre&&!filters.year&&!filters.season);
  }catch(error){
    if(version!==requestVersion) return;
    status.textContent=error.message||"Could not load titles. Try again.";
    grid.replaceChildren();
    const retry=document.createElement("button"); retry.className="load-more"; retry.type="button"; retry.textContent="Retry";
    retry.addEventListener("click",()=>loadCatalog(page,query,filters));
    pagination.replaceChildren(retry);
    renderHomeRows(false);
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
  const original=surpriseBtn.textContent;
  surpriseBtn.disabled=true;
  surpriseBtn.textContent="🎲 Picking…";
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
    surpriseBtn.textContent=original;
  }
}
if(surpriseBtn) surpriseBtn.addEventListener("click",surpriseMe);

function runCatalog(page,query=search.value.trim()){
  if(viewKey==="list") return loadWatchlistView(query);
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
    if(item.resumeSelection) card.addEventListener("click",event=>{
      if(event.target.closest(".poster-bookmark-btn")) return;
    },{capture:true});
    strip.append(card);
  });
  const wrapper=wrapRowScroller(strip);
  section.append(heading,wrapper);
  return section;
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
  const placeholder=document.createElement("section"); placeholder.className="content-row";
  const placeholderStrip=document.createElement("div"); placeholderStrip.className="content-row-strip";
  renderSkeletonCards(placeholderStrip,6);
  placeholder.append(placeholderStrip);
  homeRows.replaceChildren(placeholder);

  const sections=[];

  try{
    const continueItems=await buildContinueWatchingItems();
    if(version!==rowsVersion) return;
    const row=buildRow("Continue Watching",continueItems.map(item=>({...item,_resume:item.resumeSelection})),"rowContinue",true);
    if(row) sections.push(row);
  }catch{}

  const listItems=Object.values(watchlist).sort((a,b)=>(b.addedAt||0)-(a.addedAt||0));
  const listRow=buildRow("My List",listItems,"rowMyList");
  if(listRow) sections.push(listRow);

  try{
    const trendingRaw=view.source==="anilist"?await fetchAnimeRow({sort:["TRENDING_DESC"]}):await fetchTmdbRow("trending/"+view.apiType+"/week",{});
    if(version!==rowsVersion) return;
    const trendingRow=buildRow("Trending Now",trendingRaw.map(result=>toItem(result,view.type)));
    if(trendingRow) sections.push(trendingRow);
  }catch{}

  for(const genreDef of GENRES[viewKey].slice(0,4)){
    try{
      const raw=view.source==="anilist"
        ?await fetchAnimeRow({genre:genreDef.id,sort:["POPULARITY_DESC"]})
        :await fetchTmdbRow("discover/"+view.apiType,{with_genres:String(genreDef.id),sort_by:"popularity.desc"});
      if(version!==rowsVersion) return;
      const genreRow=buildRow(genreDef.label,raw.map(result=>toItem(result,view.type)));
      if(genreRow) sections.push(genreRow);
    }catch{}
  }

  if(version!==rowsVersion) return;
  homeRows.replaceChildren(...sections);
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
    stillPlay.textContent="▶";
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
  chevron.textContent="▶";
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
  activeItem=season;
  playingSeason=season.seasonNumber||1;
  const last=progress["anime:"+season.anilistId+":last"]||{};
  playingEpisode=Number.isInteger(last.episodeNumber)&&last.episodeNumber>0?last.episodeNumber:1;
  visibleAnimeEpisodes=50;
  episodeSearch.value="";
  document.querySelector("#playerTitle").textContent=season.title;
  if(updatePlayer){
    currentEpisode=null;
    frame.src=anthraUrl(season,{episodeNumber:playingEpisode});
    hideUnavailable();
    armLoadingSpinner();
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
      related.forEach(relatedItem=>moreLikeThisStrip.append(makeCard(relatedItem)));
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
      related.forEach(relatedItem=>infoMoreLikeThisStrip.append(makeCard(relatedItem)));
      infoMoreLikeThis.hidden=false;
      const wrapper=wrapRowScroller(infoMoreLikeThisStrip);
      requestAnimationFrame(()=>wrapper._updateArrows&&wrapper._updateArrows());
    }
  }catch{}
}

function syncInfoButtons(item){
  const inList=isInWatchlist(item);
  infoListBtn.classList.toggle("active",inList);
  infoListBtn.textContent=inList?"✓":"+";
  infoListBtn.setAttribute("aria-label",inList?"Remove from My List":"Add to My List");
  const liked=isLiked(item);
  infoLikeBtn.classList.toggle("active",liked);
  infoLikeBtn.setAttribute("aria-label",liked?"Remove like":"Like this title");
}

async function openInfo(item){
  const version=++infoRequestVersion;
  infoItem=item;
  infoTitle.textContent=item.title;
  infoBackdrop.style.backgroundImage=item.backdrop||item.image?"url('"+(item.backdrop||item.image)+"')":"none";
  infoTrailer.src="about:blank"; infoTrailer.hidden=true;
  infoMuteBtn.hidden=true; infoMuteBtn.dataset.muted="true"; infoMuteBtn.textContent="🔇";
  infoMetaRow.replaceChildren();
  const yearBadge=document.createElement("span"); yearBadge.className="badge"; yearBadge.textContent=item.year||"Year unknown";
  infoMetaRow.append(yearBadge);
  infoOverview.textContent="Loading details…";
  infoCast.textContent="—";
  infoGenres.textContent=item.genre||"—";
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
    infoCast.textContent=details.cast.length?details.cast.join(", "):"—";
    if(details.runtime){
      const runtimeBadge=document.createElement("span"); runtimeBadge.className="badge"; runtimeBadge.textContent=details.runtime;
      infoMetaRow.append(runtimeBadge);
    }
    if(details.rating){
      const ratingBadge=document.createElement("span"); ratingBadge.className="badge"; ratingBadge.textContent="★ "+details.rating;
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
  infoMuteBtn.textContent=nowMuted?"🔇":"🔊";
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
  episodeBrowser.hidden=item.type==="Movie";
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
  frame.src=anthraUrl(item,resumeSelection);
  hideUnavailable();
  armLoadingSpinner();
  modal.classList.add("open"); modal.setAttribute("aria-hidden","false"); document.body.style.overflow="hidden";
  document.querySelector("#closePlayer").focus();
  loadMoreLikeThis(item);
}
function closePlayer(){
  if(!modal.classList.contains("open")) return;
  flushPendingPushes();
  hideUnavailable();
  hideLoadingSpinner();
  moreLikeThis.hidden=true;
  moreLikeThisStrip.replaceChildren();
  modal.classList.remove("open"); modal.setAttribute("aria-hidden","true"); frame.src="about:blank"; episodeBrowser.hidden=true; activeItem=null; episodeRequestVersion++; document.body.style.overflow="";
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
    return;
  }
  if(message.type==="state"){
    hideUnavailable();
    hideLoadingSpinner();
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
search.placeholder=viewKey==="list"?"Search your list...":"Search "+view.title.toLowerCase()+"...";
search.value=searchQuery;
document.title="WeFlix | "+view.title;
document.querySelector(".catalog-filters").hidden=viewKey==="list";
if(seasonFilterField) seasonFilterField.hidden=viewKey!=="anime";
if(viewKey!=="list") populateFilterOptions();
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
  frame.src=anthraUrl(activeItem,{seasonNumber:playingSeason,episodeNumber:playingEpisode});
  armLoadingSpinner();
});
troubleButton.addEventListener("click",showUnavailable);
document.querySelector("#closePlayer").addEventListener("click",closePlayer);
modal.addEventListener("click",event=>{if(event.target===modal)closePlayer();});
document.addEventListener("keydown",event=>{if(event.key==="Escape")closePlayer();});
window.addEventListener("popstate",()=>location.reload());
document.querySelector("#year").textContent=new Date().getFullYear();
if(viewKey==="list") loadWatchlistView(searchQuery);
else if(searchQuery) loadUnifiedSearch(searchQuery);
else loadCatalog(requestedPage,searchQuery,{genre:requestedGenre,year:requestedYear,season:requestedSeason});
