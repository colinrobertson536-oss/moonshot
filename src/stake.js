// Shared paper stake policy. Historical amounts always retain their original value.
;(() => {
  'use strict';
  const min=30, max=1e6;
  const valid=n=>Number.isFinite(n)&&n>=min&&n<=max&&Math.abs(Math.round(n*100)-n*100)<1e-6;
  const normalize=n=>Number.isFinite(+n)?Math.round(Math.min(max,Math.max(min,+n))*100)/100:min;
  const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
  function split(n){
    if(!Number.isFinite(n)||n<0)return '—';
    const cents=Math.round((n+Number.EPSILON*n)*100),base=Math.floor(cents/3),extra=cents%3;
    if(!Number.isSafeInteger(cents))return '—';
    const lower=usd.format(base/100);
    return extra?(3-extra)+' × '+lower+' + '+extra+' × '+usd.format((base+1)/100):'3 × '+lower+' each';
  }
  globalThis.MoonStake=Object.freeze({min,max,valid,normalize,split});
})();
