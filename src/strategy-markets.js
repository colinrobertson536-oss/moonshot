// Strategies consume pregame markets only. No ticket reader, personal
// filters, stake, shared draft or fetch callback is part of this interface.
;(() => {
  'use strict';
  function create(){
    let slate=null;
    function live(events,at){
      // Keep every book in the incoming feed. A later change to any UI
      // filter must not change the opportunity set or the price search.
      const games=events.map(e=>({...e,outcomes:[...e.outcomes],odds:
        Object.fromEntries(Object.entries(e.odds).map(([k,p])=>[k,[...p]]))}));
      slate={events:games,books:null,at,imported:false,marketSource:'Live feed'};
    }
    function load(text,now=Date.now()){
      if(typeof text!=='string'||text.length>12*1024*1024)throw new Error('Select a strategy odds file under 12 MB.');
      let raw;
      try{raw=JSON.parse(text.replace(/^\uFEFF/,''));}
      catch{throw new Error('Select a valid JSON odds file.');}
      if(!Array.isArray(raw?.data)||raw.format==='moonshot-weekend-v1'||raw.data.some(g=>
          !g||g.legs||g.picks||g.stake!=null||g.strategy!=null||g.status==='Open')){
        throw new Error('Choose a timestamped odds board. Saved tickets cannot supply strategy prices.');
      }
      const next=MoonWeekendBoard.parse(raw,now);
      let source='Strategy snapshot';
      try{
        const url=new URL(raw.source);
        if(url.protocol==='https:'&&url.hostname.length<=80)source=url.hostname;
      }catch{}
      slate={...next,books:null,marketSource:source};
    }
    return Object.freeze({live,load,current:()=>slate});
  }
  globalThis.MoonStrategyMarkets=Object.freeze({create});
})();
