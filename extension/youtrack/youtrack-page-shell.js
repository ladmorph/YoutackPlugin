// Shared presentation and onboarding; no report data or requests.
(() => {
  'use strict';
  const THEME_KEY='youtrackUiTheme';
  const applyTheme=theme=>{
    const next=theme==='light'?'light':'dark';
    document.documentElement.dataset.theme=next;
    try{localStorage.setItem(THEME_KEY,next);}catch{}
    return next;
  };
  let initialTheme='dark';
  try{if(localStorage.getItem(THEME_KEY)==='light')initialTheme='light';}catch{}
  applyTheme(initialTheme);
  const network=location.pathname.endsWith('youtrack-network.html');
  const cdr=location.pathname.endsWith('youtrack-cdr.html');
  const subtitleText=network?'Network и запросы':cdr?'ЦДР · Поиск по тегу':'Отчёт по утилизации';
  const themeIcon=theme=>theme==='light'
    ?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
    :'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
  document.addEventListener('DOMContentLoaded',()=>{
    const header=document.createElement('header');header.className='youtrack-shared-header';
    header.innerHTML=`<div class="brand-wrap"><span class="brand-mark" aria-hidden="true">YT</span><div><span class="brand-eyebrow">YOUTRACK PLUGIN</span><h1>Youtrack Plugin</h1><p>${subtitleText}</p></div></div><div class="header-actions"></div>`;
    const actions=header.querySelector('.header-actions');
    if(!document.getElementById('connection-state')){
      const connPill=document.createElement('button');
      connPill.type='button';
      connPill.id='yt-header-conn-pill';
      connPill.className='yt-conn-pill';
      connPill.setAttribute('role','status');
      connPill.innerHTML='<span class="yt-conn-dot" aria-hidden="true"></span><span class="yt-conn-label">Подключить YouTrack</span>';
      actions.append(connPill);
      let syncConnFn=()=>{};
      const syncConn=async()=>{
        try{
          const s=await chrome.storage?.session?.get(['youtrackLiveToken','youtrackExplicitConnection']);
          const ok=Boolean(s&&s.youtrackExplicitConnection===true&&s.youtrackLiveToken);
          connPill.classList.toggle('connected',ok);
          connPill.title=ok?'Нажмите, чтобы обновить подключение к YouTrack':'Нажмите, чтобы подключиться к YouTrack';
          if(!connPill.classList.contains('connecting')){
            connPill.querySelector('.yt-conn-label').textContent=ok?'YouTrack подключён':'Подключить YouTrack';
          }
        }catch{}
      };
      syncConnFn=syncConn;
      connPill._syncConn=syncConn;
      connPill.addEventListener('click',async()=>{
        const cap=document.getElementById('ytCaptureBtn');
        const cdrBtn=document.getElementById('cdr-connect');
        if(cap){cap.click();return;}
        if(cdrBtn){cdrBtn.click();return;}
        connPill.classList.add('connecting');
        connPill.disabled=true;
        connPill.querySelector('.yt-conn-label').textContent='Подключение…';
        try{await chrome.runtime?.sendMessage({type:'ensure-youtrack-session'});}catch{}
        connPill.classList.remove('connecting');
        connPill.disabled=false;
        syncConn();
      });
      syncConn();
      try{chrome.storage?.onChanged?.addListener((changes,area)=>{if(area==='session'&&(changes.youtrackLiveToken||changes.youtrackExplicitConnection))syncConn();});}catch{}
    }
    const themeBtn=document.createElement('button');themeBtn.id='youtrack-theme-toggle';themeBtn.type='button';
    const syncThemeBtn=()=>{const current=document.documentElement.dataset.theme==='light'?'light':'dark';themeBtn.innerHTML=themeIcon(current);themeBtn.title=current==='light'?'Переключить на тёмную тему':'Переключить на светлую тему';themeBtn.setAttribute('aria-label',themeBtn.title);};
    syncThemeBtn();
    themeBtn.addEventListener('click',()=>{applyTheme(document.documentElement.dataset.theme==='light'?'dark':'light');syncThemeBtn();});
    actions.append(themeBtn);
    document.body.prepend(header);
    if(cdr){
      const nav=document.createElement('nav');nav.className='reference-nav';nav.setAttribute('aria-label','Разделы YouTrack');
      nav.innerHTML='<a href="youtrack.html">Отчёт</a><button type="button">Network и запросы</button>';
      nav.querySelector('button').dataset.youtrackView='network';header.after(nav);
    }
    // Раздел «ЦДР» добавляется во все навигации (панель «Разделы»).
    const sharedNav=document.querySelector('.reference-nav');
    if(sharedNav&&!sharedNav.querySelector('[href="youtrack-cdr.html"]')){
      const link=document.createElement('a');link.href='youtrack-cdr.html';link.textContent='ЦДР';
      if(cdr)link.setAttribute('aria-current','page');
      const anchor=sharedNav.querySelector('button, [href="youtrack-network.html"]');
      if(anchor)anchor.before(link);else sharedNav.append(link);
    }
    document.body.classList.add('youtrack-shared-page');
    document.getElementById('reference-network-toggle')?.setAttribute('data-youtrack-view','network');
    document.querySelectorAll('.reference-nav a').forEach(a=>{const file=a.getAttribute('href');if(file==='youtrack-cdr.html')return;a.dataset.youtrackView=file==='youtrack.html'?'report':'network';});
    const viewFiles={report:'youtrack.html',network:'youtrack-network.html',cdr:'youtrack-cdr.html'};
    const navigateSmooth=targetFile=>{
      if(!targetFile||location.pathname.endsWith(targetFile))return;
      if(matchMedia('(prefers-reduced-motion: reduce)').matches){location.href=targetFile;return;}
      document.body.classList.add('yt-page-leaving');
      setTimeout(()=>{location.href=targetFile;},140);
    };
    document.addEventListener('click',event=>{
      const cdrLink=event.target.closest('.reference-nav a[href="youtrack-cdr.html"]');
      if(cdrLink){event.preventDefault();navigateSmooth('youtrack-cdr.html');return;}
      const control=event.target.closest('[data-youtrack-view]');
      if(!control)return;
      event.preventDefault();
      const target=viewFiles[control.dataset.youtrackView];
      if(target)navigateSmooth(target);
      else chrome.runtime.sendMessage({type:'open-youtrack-view',view:control.dataset.youtrackView});
    });
    // Hide the fixed calendar on page/ancestor scrolling, but allow its own scrolling.
    const dismiss=()=>window.YouTrackReferenceCalendar?.close();
    document.addEventListener('scroll',e=>{if(!e.target?.closest?.('.yt-cal-popup'))dismiss();},{capture:true,passive:true});
    window.addEventListener('resize',dismiss,{passive:true});
    document.addEventListener('keydown',e=>{if(e.key==='Escape')dismiss();});
    const observer=new MutationObserver(()=>{
      const popup=document.querySelector('.yt-cal-popup');if(!popup||popup.dataset.positioned)return;
      popup.dataset.positioned='true';requestAnimationFrame(()=>{
        const button=document.getElementById(popup.dataset.forBtn);if(!button||!popup.isConnected)return;
        const a=button.getBoundingClientRect(),r=popup.getBoundingClientRect();
        popup.style.left=Math.max(8,Math.min(a.left,innerWidth-r.width-8))+'px';
        popup.style.top=Math.max(8,Math.min(a.bottom+6,innerHeight-r.height-8))+'px';
      });
    });
    buildRail();
    if(!network&&!cdr){
      const mountSetupShell=()=>{
        if(document.getElementById('ytSetupShell'))return true;
        const stack=document.querySelector('.yt-main-stack');
        const fetchPanel=document.getElementById('ytFetchPanel');
        const presetsPanel=document.getElementById('ytPresetsPanel');
        if(!stack||!fetchPanel||!presetsPanel)return false;
        const shell=document.createElement('section');shell.className='yt-setup-shell';shell.id='ytSetupShell';
        const bar=document.createElement('div');bar.className='yt-setup-summary-bar';
        bar.innerHTML=
          '<div class="yt-setup-summary-pills">' +
            '<button type="button" class="yt-setup-pill" id="ytSummaryPreset">Пресет: <strong>Не выбран</strong></button>' +
            '<button type="button" class="yt-setup-pill" id="ytSummaryProjects">Проекты: <strong>0 выбрано</strong></button>' +
            '<button type="button" class="yt-setup-pill" id="ytSummaryPeriod">Период: <strong>—</strong></button>' +
          '</div>' +
          '<div class="yt-setup-summary-actions">' +
            '<button type="button" id="ytQuickBuildBtn" class="yt-btn-primary">Построить отчёт</button>' +
            '<button type="button" id="ytSetupCollapseBtn" class="yt-setup-collapse-btn" aria-expanded="true" aria-controls="ytSetupGrid" title="Свернуть или развернуть параметры">▲</button>' +
          '</div>';
        const grid=document.createElement('div');grid.className='yt-setup-grid';grid.id='ytSetupGrid';
        grid.append(fetchPanel,presetsPanel);
        shell.append(bar,grid);
        stack.prepend(shell);

        const setCollapsed=collapsed=>{
          shell.classList.toggle('is-collapsed',collapsed);
          const btn=document.getElementById('ytSetupCollapseBtn');
          if(btn){
            btn.setAttribute('aria-expanded',String(!collapsed));
            btn.textContent=collapsed?'▼':'▲';
            btn.title=collapsed?'Развернуть параметры':'Свернуть параметры';
          }
        };
        document.getElementById('ytSetupCollapseBtn').addEventListener('click',()=>setCollapsed(!shell.classList.contains('is-collapsed')));
        bar.querySelectorAll('.yt-setup-pill').forEach(p=>p.addEventListener('click',()=>{if(shell.classList.contains('is-collapsed'))setCollapsed(false);}));

        const fetchBtn=document.getElementById('ytFetchBtn');
        const applyBtn=document.getElementById('ytApplyPresetBtn');
        const captureBtn=document.getElementById('ytCaptureBtn');
        if(captureBtn){
          captureBtn.hidden=true;
          const pill=document.getElementById('yt-header-conn-pill');
          if(pill){
            const syncCap=()=>{
              const busy=captureBtn.disabled;
              pill.classList.toggle('connecting',busy);
              pill.disabled=busy;
              if(busy)pill.querySelector('.yt-conn-label').textContent='Подключение…';
              else pill._syncConn?.();
            };
            new MutationObserver(syncCap).observe(captureBtn,{attributes:true,attributeFilter:['disabled']});
          }
        }
        if(fetchBtn)fetchBtn.hidden=true;
        if(applyBtn)applyBtn.hidden=true;

        const quickBuildBtn=document.getElementById('ytQuickBuildBtn');
        quickBuildBtn.addEventListener('click',()=>fetchBtn?.click());

        const syncActions=()=>{
          if(fetchBtn){
            quickBuildBtn.disabled=fetchBtn.disabled;
            quickBuildBtn.textContent=fetchBtn.disabled?'Загрузка…':'Построить отчёт';
          }
        };
        syncActions();
        const actObs=new MutationObserver(syncActions);
        if(fetchBtn)actObs.observe(fetchBtn,{attributes:true,attributeFilter:['disabled']});

        const syncSummary=()=>{
          const presetEl=document.querySelector('#ytPresetList .yt-chip.selected');
          const presetText=presetEl?presetEl.textContent.trim():'Не выбран';
          document.querySelector('#ytSummaryPreset strong').textContent=presetText;
          const projCount=document.querySelectorAll('#ytProjectList .yt-chip.selected').length;
          document.querySelector('#ytSummaryProjects strong').textContent=`${projCount} выбрано`;
          const from=(document.getElementById('ytDateFromBtn')?.textContent||'').trim();
          const to=(document.getElementById('ytDateToBtn')?.textContent||'').trim();
          document.querySelector('#ytSummaryPeriod strong').textContent=(from&&to)?`${from} – ${to}`:(from||to||'—');
        };
        syncSummary();
        const mo=new MutationObserver(syncSummary);
        for(const id of ['ytPresetList','ytProjectList','ytDateFromBtn','ytDateToBtn']){
          const target=document.getElementById(id);
          if(target)mo.observe(target,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class']});
        }

        const tablePanel=document.getElementById('tablePanel');
        if(tablePanel){
          let wasVisible=tablePanel.style.display!=='none'&&!tablePanel.hidden;
          new MutationObserver(()=>{
            const nowVisible=tablePanel.style.display!=='none'&&!tablePanel.hidden;
            if(!wasVisible&&nowVisible)setCollapsed(true);
            wasVisible=nowVisible;
          }).observe(tablePanel,{attributes:true,attributeFilter:['style','hidden']});
        }
        return true;
      };
      if(!mountSetupShell()){
        const setupObs=new MutationObserver(()=>{if(mountSetupShell())setupObs.disconnect();});
        setupObs.observe(document.body,{childList:true,subtree:true});
      }
    }
    observer.observe(document.body,{childList:true});
  });

  // Разделы живут в левой панели, которую можно скрыть. Состояние запоминается
  // в этом браузере, поэтому выбор сохраняется между страницами и заходами.
  function buildRail(){
    const nav=document.querySelector('.reference-nav');
    if(!nav||document.getElementById('youtrack-rail'))return;
    const rail=document.createElement('aside');rail.id='youtrack-rail';rail.setAttribute('aria-label','Разделы YouTrack');
    rail.innerHTML='<div class="rail-head"><span class="rail-title">Разделы</span><button type="button" class="rail-collapse" aria-label="Скрыть панель разделов" title="Скрыть панель разделов">\u2039</button></div>';
    nav.before(rail);rail.append(nav);
    const open=document.createElement('button');open.type='button';open.id='youtrack-rail-open';open.setAttribute('aria-label','Показать панель разделов');open.title='Показать панель разделов';open.textContent='\u2261';
    const brandWrap=document.querySelector('.youtrack-shared-header .brand-wrap');
    if(brandWrap)brandWrap.prepend(open);else document.body.append(open);
    const KEY='youtrackRailHidden';
    const apply=hidden=>{
      document.body.classList.toggle('rail-hidden',hidden);
      document.body.classList.add('with-rail');
      rail.setAttribute('aria-hidden',String(hidden));
      try{localStorage.setItem(KEY,hidden?'1':'0');}catch{}
    };
    rail.querySelector('.rail-collapse').onclick=()=>{apply(true);open.focus({preventScroll:true});};
    // Панель закрывают только клик по пустому месту и Esc; переход в раздел её оставляет открытой.
    document.addEventListener('pointerdown',event=>{
      if(document.body.classList.contains('rail-hidden'))return;
      if(event.target.closest('#youtrack-rail')||event.target.closest('#youtrack-rail-open'))return;
      apply(true);
    },true);
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!document.body.classList.contains('rail-hidden'))apply(true);});
    open.onclick=()=>{apply(false);rail.querySelector('.rail-collapse').focus({preventScroll:true});};
    // По умолчанию панель скрыта: показывается только по кнопке.
    document.body.classList.add('rail-init');
    let hidden=true;try{hidden=localStorage.getItem(KEY)!=='0';}catch{}
    apply(hidden);
    requestAnimationFrame(()=>requestAnimationFrame(()=>document.body.classList.remove('rail-init')));
  }
})();
