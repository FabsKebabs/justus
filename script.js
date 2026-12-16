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
    setTimeout(()=>renderNavAvatar(),0);
  }
  function forceLogout(message){
    stopCloudSync();
    if(room) leaveRoom();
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

// ---- Response cache ----
// Every TMDB/AniList answer is kept in memory (so the same request is never sent twice, even
// when two parts of the page ask at the same moment) and in localStorage (so coming