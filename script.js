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

async function fetchTmdbCatalog(apiType,page,query){
  const safePage=Math.min(Math.max(page,1),500);
  const endpoint=query?"search/"+apiType:apiType+"/popular";
  const params={page:String(safePage)};
  if(query){ params.query=query.slice(0,120); params.include_adult="false"; }
  const payload=await tmdbFetch(endpoint,params);
  const results=(payload.results||[]).filter(item=>{
    const title=item.title||item.name;
    return title&&Number.isInteger(item.id)&&!item.adult;
  }).map(item=>{
    const title=item.title||item.name;
    const releaseDate=item.release_date||item.first_air_date||"";
    return {id:item.id,title,year:releaseDate.slice(0,4),poster_path:item.poster_path,backdrop_path:item.backdrop_path};
  });
  return {
    page:payload.page||safePage,
    total_pages:Math.max(1,Math.min(500,payload.total_pages||1)),
    total_results:payload.total_results||results.length,
    results
  };
}

async function fetchAnimeCatalog(page,query){
  const safePage=Math.min(Math.max(page,1),500);
  const graphqlQuery=`query ($page: Int, $perPage: Int, $search: String) {
    Page(page: $page, perPage: $perPage) {
      pageInfo { currentPage lastPage total }
      media(type: ANIME, sort: POPULARITY_DESC, search: $search, isAdult: false) {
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
  const payload=await anilistFetch(graphqlQuery,{page:safePage,perPage:20,search:query?query.slice(0,120):null});
  const pageData=(payload.data&&payload.data.Page)||{};
  const pageInfo=pageData.pageInfo||{};
  const results=(pageData.media||[]).filter(item=>{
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
      episodes:item.episodes
    };
  });
  return {
    page:pageInfo.currentPage||safePage,
    total_pages:pageInfo.lastPage||1,
    total_results:pageInfo.total||results.length,
    results
  };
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
      title { english romaji }
      coverImage { large }
      startDate { year }
      relations {
        edges {
          relationType
          node {
            id type format episodes
            title { english romaji }
            coverImage { large }
            startDate { year }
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
// ---- end direct API access ----

const views={
  movies:{title:"Movies",type:"Movie",source:"tmdb",apiType:"movie",eyebrow:"POPULAR FILMS",note:"TMDB catalog"},
  tv:{title:"TV Shows",type:"TV",source:"tmdb",apiType:"tv",eyebrow:"SERIES TO WATCH",note:"TMDB catalog"},
  anime:{title:"Anime",type:"Anime",source:"anilist",apiType:"anime",eyebrow:"ANIMATION & ADVENTURE",note:"AniList catalog"}
};
const pageUrl=new URL(location.href);
const viewKey=views[pageUrl.searchParams.get("view")]?pageUrl.searchParams.get("view"):"movies";
const view=views[viewKey];
const requestedPage=Math.max(1,Number.parseInt(pageUrl.searchParams.get("page"),10)||1);
const searchQuery=(pageUrl.searchParams.get("q")||"").trim();
const grid=document.querySelector("#posterGrid");
const search=document.querySelector("#search");
const status=document.querySelector("#catalogStatus");
const pagination=document.querySelector("#pagination");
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
const heroInfo=document.querySelector("#heroInfo");
let heroItem=null;
const PLAYER_ORIGIN="https://player.anthra.to";
const PROGRESS_KEY="weflix.anthra.progress.v1";
let currentEpisode=null;
let progress={};
let searchTimer;
let requestVersion=0;
let episodeRequestVersion=0;
let activeItem=null;
let selectedSeason=1;
let playingSeason=1;
let playingEpisode=1;
let availableEpisodes=[];
let animeSeasons=[];
let visibleAnimeEpisodes=50;

try { progress=JSON.parse(localStorage.getItem(PROGRESS_KEY)||"{}")||{}; } catch { progress={}; }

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

function makeCard(item){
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
  const ometa=document.createElement("div"); ometa.className="poster-overlay-meta"; ometa.textContent=item.year+" · "+item.genre;
  overlay.append(playBtn,ometa);
  wrap.append(img,overlay);
  const title=document.createElement("div"); title.className="poster-title"; title.textContent=item.title;
  card.addEventListener("click",()=>openPlayer(item));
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
heroInfo.addEventListener("click",()=>{if(heroItem) openPlayer(heroItem)});
window.addEventListener("scroll",()=>{topbar.classList.toggle("scrolled",window.scrollY>10)},{passive:true});

function pageHref(page,query=search.value.trim()){
  const params=new URLSearchParams({view:viewKey,page:String(page)});
  if(query) params.set("q",query);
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

function updateAddress(page,query){
  const next=new URL(location.href);
  next.searchParams.set("view",viewKey);
  next.searchParams.set("page",String(page));
  if(query) next.searchParams.set("q",query); else next.searchParams.delete("q");
  history.replaceState(null,"",next);
}

async function loadCatalog(page=1,query=searchQuery){
  const version=++requestVersion;
  grid.replaceChildren();
  pagination.replaceChildren();
  status.textContent="Loading titles…";
  try{
    const payload=view.source==="anilist"?await fetchAnimeCatalog(page,query):await fetchTmdbCatalog(view.apiType,page,query);
    if(version!==requestVersion) return;
    state.page=Math.max(1,Number(payload.page)||page);
    state.totalPages=Math.max(1,Math.min(500,Number(payload.total_pages)||1));
    state.totalResults=Math.max(0,Number(payload.total_results)||0);
    if(state.page>state.totalPages){
      state.page=state.totalPages;
      updateAddress(state.page,query);
      return loadCatalog(state.page,query);
    }
    const items=(payload.results||[]).map(result=>({
      title:result.title,
      type:view.type,
      tmdbId:view.source==="tmdb"?result.id:null,
      anilistId:view.source==="anilist"?result.id:null,
      episodes:view.source==="anilist"?result.episodes:null,
      year:result.year||"Year unknown",
      genre:result.genre||(view.type==="Movie"?"Movie":"TV series"),
      image:result.poster_path?(result.poster_path.startsWith("http")?result.poster_path:"https://image.tmdb.org/t/p/w500"+result.poster_path):"",
      backdrop:result.backdrop_path?(result.backdrop_path.startsWith("http")?result.backdrop_path:"https://image.tmdb.org/t/p/w1280"+result.backdrop_path):""
    }));
    items.forEach(item=>grid.append(makeCard(item)));
    renderHero(items[0]||null);
    status.textContent=state.totalResults.toLocaleString()+" titles · Page "+state.page+" of "+state.totalPages;
    if(!items.length){const empty=document.createElement("p");empty.className="empty-state";empty.textContent=query?"No matching titles.":"No titles found on this page.";grid.append(empty);}
    renderPagination();
    updateAddress(state.page,query);
  }catch(error){
    if(version!==requestVersion) return;
    status.textContent=error.message||"Could not load titles. Try again.";
    const retry=document.createElement("button"); retry.className="load-more"; retry.type="button"; retry.textContent="Retry";
    retry.addEventListener("click",()=>loadCatalog(page,query));
    pagination.replaceChildren(retry);
  }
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

function openPlayer(item,selection={}){
  activeItem=item;
  document.querySelector("#playerTitle").textContent=item.title;
  frame.title="WeFlix player - "+item.title;
  currentEpisode=null;
  kind.textContent="NOW PLAYING";
  episodeBrowser.hidden=item.type==="Movie";
  episodeList.replaceChildren();
  episodeSearch.value="";
  if(item.type==="TV"){
    const last=progress["tv:"+item.tmdbId+":last"]||{};
    playingSeason=selection.seasonNumber||(Number.isInteger(last.seasonNumber)&&last.seasonNumber>0?last.seasonNumber:1);
    playingEpisode=selection.episodeNumber||(Number.isInteger(last.episodeNumber)&&last.episodeNumber>0?last.episodeNumber:1);
    selectedSeason=playingSeason;
    availableEpisodes=[];
    seasonField.hidden=false;
    seasonSelect.disabled=true;
    fillOptions(seasonSelect,[{value:selectedSeason,label:"Season "+selectedSeason}]);
    loadTvSeasons(item,playingSeason);
  }else if(item.type==="Anime"){
    const last=progress["anime:"+item.anilistId+":last"]||{};
    playingEpisode=selection.episodeNumber||(Number.isInteger(last.episodeNumber)&&last.episodeNumber>0?last.episodeNumber:1);
    playingSeason=1;
    availableEpisodes=[];
    animeSeasons=[];
    seasonField.hidden=false;
    seasonSelect.disabled=true;
    fillOptions(seasonSelect,[{value:item.anilistId,label:"Loading seasons…"}]);
    loadAnimeSeasons(item,item.anilistId);
  }
  frame.src=anthraUrl(item,selection);
  hideUnavailable();
  armLoadingSpinner();
  modal.classList.add("open"); modal.setAttribute("aria-hidden","false"); document.body.style.overflow="hidden";
  document.querySelector("#closePlayer").focus();
}
function closePlayer(){
  if(!modal.classList.contains("open")) return;
  hideUnavailable();
  hideLoadingSpinner();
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
    storeProgress(key,{position:Math.max(0,Number(message.currentTime)||0),duration:Math.max(0,Number(message.duration)||0),paused:Boolean(message.paused),completed:previous.completed===true||message.completed===true});
    if(episode.anilistId&&Number.isInteger(episode.anilistEpisode)) storeProgress("anime:"+episode.anilistId+":last",{episodeNumber:episode.anilistEpisode});
    else if(episode.tmdbId&&Number.isInteger(episode.seasonNumber)&&Number.isInteger(episode.episodeNumber)) storeProgress("tv:"+episode.tmdbId+":last",{seasonNumber:episode.seasonNumber,episodeNumber:episode.episodeNumber});
    return;
  }
  if(message.type==="ended"&&currentEpisode){
    const key=episodeProgressKey(currentEpisode); const previous=progress[key]||{};
    storeProgress(key,{...previous,completed:true,position:previous.duration||previous.position||0});
  }
});

const state={page:requestedPage,totalPages:1,totalResults:0};
document.querySelectorAll("nav[data-catalog-nav] a").forEach(anchor=>{
  if(anchor.dataset.view===viewKey) anchor.classList.add("active");
});
document.querySelector("#catalogTitle").textContent=view.title;
document.querySelector("#catalogEyebrow").textContent=view.eyebrow;
document.querySelector("#catalogNote").textContent=view.note;
search.placeholder="Search "+view.title.toLowerCase()+"...";
search.value=searchQuery;
document.title="WeFlix | "+view.title;
search.addEventListener("input",()=>{
  clearTimeout(searchTimer);
  searchTimer=setTimeout(()=>{
    updateAddress(1,search.value.trim());
    loadCatalog(1,search.value.trim());
  },300);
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
loadCatalog(requestedPage,searchQuery);
