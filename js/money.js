// ── CURRENCIES ───────────────────────────────────────────
var CURRENCIES = [
  'EUR','USD','GBP','AED','JPY','KRW','TWD','VND','CNY',
  'MXN','CAD','PEN','AUD','CHF','SGD','THB','IDR','MYR',
  'PHP','INR','BRL','COP','CLP','TRY','NOK','SEK','DKK',
  'NZD','ZAR','HKD','SAR','QAR','KWD','BHD','MNT','RUB','GEL'
];

// ── FIREBASE MONEY DATA ──────────────────────────────────
// Guard: true only after all three nodes have delivered their first snapshot.
// persistMoney / persistExpense / removeExpense are no-ops until this is true,
// preventing startup race conditions from wiping data.
var moneyDataLoaded = false;

function loadMoneyData(){
  if(db && !offline){
    var _t=false, _e=false, _f=false, _s=false;
    function _checkLoaded(){ if(_t&&_e&&_f&&_s) moneyDataLoaded=true; }
    db.ref('settings/money').on('value', function(snap){
      var v = snap.val()||{};
      MS.defaultTripId = v.defaultTripId||null;
      if(!_s){ _s=true; _checkLoaded(); }
      if(!MS.activeTripId) autoSelectTrip();
      renderMoney();
    });
    db.ref('trips').on('value', function(snap){
      MS.trips = snap.val()||{};
      if(!_t){ _t=true; _checkLoaded(); }
      if(!MS.activeTripId) autoSelectTrip();
      renderMoney(); renderInsights();
    });
    db.ref('expenses').on('value', function(snap){
      MS.expenses = snap.val()||{};
      if(!_e){ _e=true; _checkLoaded(); }
      renderMoney(); renderInsights();
    });
    db.ref('fixedExpenses').on('value', function(snap){
      MS.fixedExpenses = snap.val()||{};
      if(!_f){ _f=true; _checkLoaded(); }
      renderMoney();
    });
  } else {
    moneyDataLoaded = true; // offline mode — no Firebase writes anyway
  }
}

// Persists the explicitly-pinned default trip. Lives under settings/money
// (not trips/<id>) so picking a default never touches the trip record
// itself — same reasoning as fixedExpenses being its own node.
function persistDefaultTrip(){
  if(db && !offline) db.ref('settings/money').update({defaultTripId: MS.defaultTripId});
}

function setDefaultTrip(id){
  MS.defaultTripId = id;
  MS.activeTripId = id;
  persistDefaultTrip();
  renderMoney();
}

// Saves trips + fixedExpenses. Expenses are written individually via persistExpense/removeExpense.
function persistMoney(){
  if(db && !offline && moneyDataLoaded){
    db.ref('trips').set(MS.trips);
    db.ref('fixedExpenses').set(MS.fixedExpenses);
  }
}

// Write a single expense record — never touches any other record.
function persistExpense(id){
  if(db && !offline && moneyDataLoaded && MS.expenses[id]){
    db.ref('expenses').child(id).set(MS.expenses[id]);
  }
}

// Remove a single expense record — never touches any other record.
function removeExpense(id){
  if(db && !offline && moneyDataLoaded){
    db.ref('expenses').child(id).remove();
  }
}

function muid(){ return 'e'+Date.now().toString(36)+Math.random().toString(36).substr(2,4); }

// ── RENDER MONEY TAB ─────────────────────────────────────
function renderMoney(){
  renderTripBar();
  renderMoneyDayBar();
  renderMoneyContent();
}

var showPastTrips = false;
function togglePastTrips(){ showPastTrips = !showPastTrips; renderTripBar(); }

function renderTripBar(){
  var el = document.getElementById('money-trip-bar');
  if(!el) return;
  var today = td();
  var trips = Object.values(MS.trips);
  trips.sort(function(a,b){
    var aActive = a.id === MS.activeTripId, bActive = b.id === MS.activeTripId;
    if(aActive && !bActive) return -1;
    if(!aActive && bActive) return 1;
    return (b.startDate||'') > (a.startDate||'') ? 1 : -1;
  });
  var visible = trips.filter(function(t){
    if(t.id === MS.activeTripId) return true;
    if(showPastTrips) return true;
    var end = t.endDate || t.startDate;
    return !end || end >= today;
  });
  var hiddenCount = trips.length - visible.length;
  var html = '<div class="trip-bar">';
  visible.forEach(function(t){
    var on = t.id === MS.activeTripId;
    var isDefault = t.id === MS.defaultTripId;
    html += '<button class="trip-chip'+(on?' on':'')+'" style="position:relative" onclick="setActiveTrip(\''+e(t.id)+'\')">'+e(t.name)+
      '<span class="trip-pin'+(isDefault?' on':'')+'" title="'+(isDefault?'Default trip':'Set as default trip')+'" onclick="event.stopPropagation();setDefaultTrip(\''+e(t.id)+'\')">📌</span>'+
      '</button>';
  });
  html += '<button class="trip-chip add" onclick="openAddTrip()">+ Trip</button>';
  if(hiddenCount > 0 || showPastTrips){
    html += '<button class="trip-chip past-toggle" onclick="togglePastTrips()">'+(showPastTrips ? 'Hide past' : hiddenCount+' past')+'</button>';
  }
  // Insights icon — right-aligned in the trip bar
  html += '<button class="trip-chip" onclick="showInsights()" title="Insights" style="margin-left:auto;background:rgba(10,122,136,0.18);color:rgba(255,255,255,0.75)">◑ Insights</button>';
  html += '</div>';
  el.innerHTML = html;
}

function isBizTrip(t){ return t.name && /business/i.test(t.name); }

function autoSelectTrip(){
  // An explicitly pinned default always wins over the date-based guess below
  // (which is inherently ambiguous once two trips overlap, e.g. one still
  // "ongoing" with no end date while a new one has already started).
  if(MS.defaultTripId && MS.trips[MS.defaultTripId]){
    MS.activeTripId = MS.defaultTripId;
    return;
  }
  var today = td();
  var trips = Object.values(MS.trips);
  var travel = trips.filter(function(t){ return !isBizTrip(t); });
  var current = travel.find(function(t){
    return t.startDate && t.startDate <= today && (!t.endDate || t.endDate >= today);
  });
  if(current){ MS.activeTripId = current.id; return; }
  var past = travel.filter(function(t){ return t.startDate && t.startDate <= today; });
  past.sort(function(a,b){ return (b.startDate||'')>(a.startDate||'') ? 1 : -1; });
  if(past.length){ MS.activeTripId = past[0].id; return; }
  var future = travel.filter(function(t){ return t.startDate && t.startDate > today; });
  future.sort(function(a,b){ return (a.startDate||'')>(b.startDate||'') ? 1 : -1; });
  if(future.length){ MS.activeTripId = future[0].id; return; }
  if(trips.length){ MS.activeTripId = trips[0].id; }
}

function exportBackup(){
  var data = { exportDate: new Date().toISOString(), tasks: S.tasks, trips: MS.trips, expenses: MS.expenses, fixedExpenses: MS.fixedExpenses };
  var blob = new Blob([JSON.stringify(data, null, 2)], {type:'application/json'});
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = 'andaluma-backup-' + td() + '.json';
  a.click();
  URL.revokeObjectURL(url);
}

function openSettings(){
  openModal('<div class="mhandle"></div><div class="mtitle">Settings</div>'+
    '<div class="alist">'+
    '<div class="aitem" onclick="exportBackup()"><div class="aicon" style="background:rgba(10,122,136,0.08);color:#0A7A88">⬇️</div>Download backup JSON</div>'+
    '<div class="aitem" onclick="auditCurrencyFix(\'PEN\')"><div class="aicon" style="background:rgba(201,138,16,0.08);color:var(--amber)">💱</div>Fix PEN exchange rates</div>'+
    '</div>'+
    '<div style="font-size:11px;color:var(--muted);line-height:1.6;margin-top:12px">Your data is automatically backed up in Firebase.</div>'
  );
}

// Rate for one specific past date — used by the catch-up fix below so an old
// record gets the rate that actually applied on ITS date, not today's.
// Unlike fetchRate(), this never guesses: a date/currency it can't resolve is
// reported back as unresolved rather than silently priced with a fallback
// number, which is the exact failure mode this whole fix exists to get away
// from. Frankfurter's dated endpoint has no PEN data at all (confirmed live —
// it isn't an ECB currency), so PEN is routed through Peru's own central
// bank (BCRP) instead, cross-converted through Frankfurter's historical
// USD/EUR rate for the same date. Other currencies still go through
// Frankfurter directly.
function fetchHistoricalRate(currency, dateStr, cb){
  if(currency === 'EUR'){ cb(1); return; }
  if(currency === 'PEN'){ fetchHistoricalPenRate(dateStr, cb); return; }
  fetch('https://api.frankfurter.dev/v1/'+dateStr+'?from='+currency+'&to=EUR')
    .then(function(r){ return r.json(); })
    .then(function(data){
      var rate = data.rates && data.rates.EUR ? data.rates.EUR : null;
      if(rate && rate > 0){ cb(rate); return; }
      fetchHistoricalRateV2(currency, dateStr, cb);
    })
    .catch(function(){ fetchHistoricalRateV2(currency, dateStr, cb); });
}

// BCRP's own backend sometimes appends an HTML debug notice after the JSON
// body (a PHP notice from their get_browser() call — unrelated to our
// request, happens intermittently regardless of what's sent). Scan for the
// matching close-brace of the top-level object instead of parsing the whole
// response, so that trailing junk never breaks this.
function extractJsonObject(text){
  var start = text.indexOf('{');
  if(start < 0) return null;
  var depth = 0, inStr = false, esc = false;
  for(var i = start; i < text.length; i++){
    var c = text[i];
    if(esc){ esc = false; continue; }
    if(c === '\\'){ esc = true; continue; }
    if(c === '"'){ inStr = !inStr; continue; }
    if(inStr) continue;
    if(c === '{') depth++;
    else if(c === '}'){ depth--; if(depth === 0) return text.slice(start, i+1); }
  }
  return null;
}

// BCRP ("Tipo de cambio - TC Interbancario") publishes no rate on
// weekends/holidays, so this asks for an 8-day trailing window and takes the
// last entry — the most recent trading day at or before dateStr, same
// convention Frankfurter itself uses for non-trading dates.
function fetchBcrpSoles(seriesCode, dateStr, cb){
  var end = new Date(dateStr+'T12:00:00');
  var start = new Date(end.getTime() - 8*86400000);
  function fmt(d){ return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate()); }
  fetch('https://estadisticas.bcrp.gob.pe/estadisticas/series/api/'+seriesCode+'/json/'+fmt(start)+'/'+fmt(end)+'/esp')
    .then(function(r){ return r.text(); })
    .then(function(text){
      var json = extractJsonObject(text);
      var data = json ? JSON.parse(json) : null;
      var periods = (data && data.periods) || [];
      // BCRP lists a holiday's date with a literal "n.d." placeholder rather
      // than omitting it, so the true latest trading day isn't always the
      // last array entry — walk back to the last one that actually parses.
      for(var i = periods.length - 1; i >= 0; i--){
        var v = parseFloat(periods[i].values[0]);
        if(v > 0){ cb(v); return; }
      }
      cb(null);
    })
    .catch(function(){ cb(null); });
}

function fetchHistoricalPenRate(dateStr, cb){
  Promise.all([
    new Promise(function(res){ fetchBcrpSoles('PD04637PD', dateStr, res); }), // interbancario compra
    new Promise(function(res){ fetchBcrpSoles('PD04638PD', dateStr, res); }), // interbancario venta
    fetch('https://api.frankfurter.dev/v1/'+dateStr+'?from=USD&to=EUR').then(function(r){ return r.json(); }).catch(function(){ return null; })
  ]).then(function(results){
    var compra = results[0], venta = results[1];
    var eurPerUsd = results[2] && results[2].rates && results[2].rates.EUR;
    if(!compra || !venta || !eurPerUsd){ cb(null); return; }
    var penPerUsd = (compra + venta) / 2;
    cb(eurPerUsd / penPerUsd);
  }).catch(function(){ cb(null); });
}

function fetchHistoricalRateV2(currency, dateStr, cb){
  fetch('https://api.frankfurter.dev/v2/rates?date='+dateStr+'&base='+currency+'&symbols=EUR')
    .then(function(r){ return r.json(); })
    .then(function(data){
      var rate = data.rates && data.rates.EUR ? data.rates.EUR : null;
      cb(rate && rate > 0 ? rate : null);
    })
    .catch(function(){ cb(null); });
}

var _currencyFixResults = [];

// Exact lockedRate values ever hardcoded as a fallback for a currency.
// A record whose rate matches one of these definitely went through the
// broken path and needs fixing. Anything else is left alone — some PEN
// expenses were entered through a different system (confirmed: several of
// them have real, varying rates that this app's own code could never have
// produced for PEN, since neither live source here has ever covered it), and
// overwriting an already-correct number with a generic market rate would be
// a regression, not a fix.
var KNOWN_STALE_RATES = { PEN: [0.232, 0.236] };

// One-time catch-up for a currency whose rate was wrong for a while before it
// got a live source (see the RATE_FALLBACK comment above — PEN is the first
// case of this). Looks up each stored expense/fixed-expense that still has
// one of the known-stale rates against the rate on ITS OWN date, previews
// every result (and flags any it couldn't resolve), and writes nothing until
// confirmed.
function auditCurrencyFix(currency){
  var staleValues = KNOWN_STALE_RATES[currency] || [];
  var exps = Object.values(MS.expenses).filter(function(ex){ return ex.originalCurrency === currency && staleValues.indexOf(ex.lockedRate) >= 0; });
  var fixed = Object.values(MS.fixedExpenses).filter(function(fx){ return fx.fixedType === 'hard' && fx.originalCurrency === currency && staleValues.indexOf(fx.lockedRate) >= 0; });
  var all = exps.concat(fixed);
  if(!all.length){
    openModal('<div class="mhandle"></div><div class="mtitle">Fix '+currency+' exchange rates</div>'+
      '<div style="font-size:12px;color:var(--muted);padding:10px 0 4px">No '+currency+' records with a known-stale rate found.</div>');
    return;
  }
  openModal('<div class="mhandle"></div><div class="mtitle">Fix '+currency+' exchange rates</div>'+
    '<div style="font-size:12px;color:var(--muted);padding:10px 0 4px">Looking up the rate for each of '+all.length+' record'+(all.length===1?'':'s')+' on its own date&hellip;</div>');
  var pending = all.length;
  var results = [];
  all.forEach(function(rec){
    var dateStr = rec.date || rec.startDate || td();
    fetchHistoricalRate(currency, dateStr, function(rate){
      results.push({ rec: rec, dateStr: dateStr, rate: rate });
      pending--;
      if(pending === 0) showCurrencyFixPreview(currency, results);
    });
  });
}

function showCurrencyFixPreview(currency, results){
  var ok = results.filter(function(r){ return r.rate; });
  var failed = results.filter(function(r){ return !r.rate; });
  var oldTotal = ok.reduce(function(s,r){ return s+(r.rec.eurAmount!==undefined?r.rec.eurAmount:r.rec.amount||0); },0);
  var newTotal = ok.reduce(function(s,r){ return s+Math.round((r.rec.originalAmount||0)*r.rate*100)/100; },0);
  var rows = ok.slice(0,8).map(function(r){
    var oldAmt = r.rec.eurAmount!==undefined ? r.rec.eurAmount : (r.rec.amount||0);
    var newAmt = Math.round((r.rec.originalAmount||0)*r.rate*100)/100;
    return '<div style="font-size:11px;color:var(--muted);padding:2px 0">'+e(r.dateStr)+' &middot; '+e(r.rec.title||r.rec.name||currency)+
      ' &middot; 1 '+currency+'=€'+r.rate.toFixed(5)+' &middot; €'+oldAmt.toFixed(2)+' &rarr; €'+newAmt.toFixed(2)+'</div>';
  }).join('');
  _currencyFixResults = results;
  openModal('<div class="mhandle"></div><div class="mtitle">Fix '+currency+' exchange rates</div>'+
    '<div style="font-size:12px;color:var(--muted);line-height:1.7;padding:4px 0 10px">'+
    'Each record repriced using the rate on its own date, not today&rsquo;s.<br>'+
    ok.length+' resolved, '+failed.length+' could not be resolved and will be left untouched.<br>'+
    (ok.length ? 'EUR total (resolved only): €'+oldTotal.toFixed(2)+' &rarr; €'+newTotal.toFixed(2)+'.' : '')+
    '</div>'+
    (rows ? '<div style="max-height:160px;overflow:auto;border:1px solid var(--sand);border-radius:8px;padding:6px 8px;margin-bottom:12px">'+rows+
      (ok.length>8?'<div style="font-size:11px;color:var(--muted)">+'+(ok.length-8)+' more</div>':'')+'</div>' : '')+
    (failed.length ? '<div style="font-size:11px;color:var(--coral);margin-bottom:12px">No rate found for: '+failed.map(function(r){return e(r.dateStr);}).join(', ')+'</div>' : '')+
    (ok.length ? '<button class="btn-pri" onclick="applyCurrencyFixResults(\''+currency+'\')">Update '+ok.length+' record'+(ok.length===1?'':'s')+'</button>' : '')
  );
}

function applyCurrencyFixResults(currency){
  _currencyFixResults.forEach(function(r){
    if(!r.rate) return;
    var rec = r.rec;
    var newAmt = Math.round((rec.originalAmount||0)*r.rate*100)/100;
    rec.lockedRate = r.rate;
    if(rec.eurAmount!==undefined){ rec.eurAmount = newAmt; persistExpense(rec.id); }
    else { rec.amount = newAmt; }
  });
  persistMoney();
  closeModal();
  renderMoney();
  renderInsights();
}

function setActiveTrip(id){ MS.activeTripId = id; renderMoney(); }

function renderMoneyDayBar(){
  var el = document.getElementById('money-day-bar');
  if(!el) return;
  var trip = MS.activeTripId ? MS.trips[MS.activeTripId] : null;
  var budget = trip ? (trip.dailyBudget || 80) : 80;
  var dayExps = expensesForDay(MS.moneyDate);
  var spent = dayExps.reduce(function(s,ex){ return s + (ex.eurAmount||0); }, 0);
  var pct = Math.min(100, Math.round(spent/budget*100));
  var color = pct > 100 ? '#C0392B' : pct > 80 ? '#C98A10' : '#2D5C3A';
  var today = td();
  var days = [];
  for(var i=13; i>=0; i--) days.push(addDays(today, -i));
  var stripH = '<div class="mday-strip" id="mday-strip-inner">';
  days.forEach(function(d){
    var sel = d===MS.moneyDate, tod = d===today;
    var dn = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(d+'T12:00:00').getDay()];
    var num = new Date(d+'T12:00:00').getDate();
    stripH += '<div class="mday-item'+(sel?' sel':'')+(tod&&!sel?' tod':'')+'" onclick="selMoneyDate(\''+d+'\')">'+
      '<div class="mday-dn">'+dn+'</div><div class="mday-num">'+num+'</div></div>';
  });
  stripH += '</div>';
  var d = new Date(MS.moneyDate+'T12:00:00');
  var label = d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'short'});
  el.innerHTML = stripH+
    '<div class="money-day-hdr"><div class="money-day-title">'+e(label)+'</div></div>'+
    '<div class="budget-bar-wrap">'+
    '<div class="budget-bar-bg"><div class="budget-bar-fill" style="width:'+pct+'%;background:'+color+'"></div></div>'+
    '<div class="budget-bar-lbl"><span>€'+spent.toFixed(0)+' spent</span><span>€'+budget+'/day budget</span></div>'+
    '</div>';
  setTimeout(function(){
    var strip = document.getElementById('mday-strip-inner');
    if(!strip) return;
    var sel = strip.querySelector('.sel');
    if(sel) sel.scrollIntoView({inline:'center', block:'nearest'});
  }, 0);
}

function selMoneyDate(d){ MS.moneyDate = d; renderMoneyDayBar(); renderMoneyContent(); }

function expensesForDay(date){
  return Object.values(MS.expenses).filter(function(ex){
    if(ex.date !== date) return false;
    if(MS.activeTripId && ex.tripId !== MS.activeTripId) return false;
    return true;
  }).sort(function(a,b){ return (a.createdAt||0)-(b.createdAt||0); });
}

function renderMoneyContent(){
  var el = document.getElementById('money-content');
  if(!el) return;
  var exps = expensesForDay(MS.moneyDate);
  var html = '<div class="exp-list">';
  if(!exps.length){
    html += '<div style="padding:36px 20px;text-align:center"><div style="font-size:28px;margin-bottom:8px">€</div>'+
      '<div style="font-size:13px;color:var(--muted);line-height:1.6">No expenses today.<br>Tap <strong>+</strong> to add one.</div></div>';
  } else {
    exps.forEach(function(ex){
      var cat = CATS[ex.category] || CATS['Others'];
      var ownerTag = ex.owner === 'both' ? '👥' : ex.owner === 'daniella' ? 'D' : 'A';
      html += '<div class="exp-item">'+
        '<div class="exp-cat-icon" style="background:'+cat.color+'22">'+cat.icon+'</div>'+
        '<div class="exp-body"><div class="exp-title">'+e(ex.title||ex.category)+'</div>'+
        '<div class="exp-meta">'+e(ex.category)+' · '+ownerTag+(ex.notes?' · '+e(ex.notes):'')+'</div></div>'+
        '<div class="exp-amt"><div class="exp-eur" style="color:'+cat.color+'">€'+((ex.eurAmount||0).toFixed(2))+'</div>'+
        (ex.originalCurrency !== 'EUR' ? '<div class="exp-orig">'+ex.originalCurrency+' '+((ex.originalAmount||0).toFixed(0))+'</div>' : '')+
        '</div><button class="exp-more" onclick="openExpMenu(\''+e(ex.id)+'\')">⋯</button></div>';
    });
  }
  html += '</div>';
  if(MS.activeTripId){
    var preExps = Object.values(MS.expenses).filter(function(ex){ return ex.tripId === MS.activeTripId && !ex.date; });
    if(preExps.length){
      html += '<div style="padding:14px 20px 6px;font-size:10px;letter-spacing:0.1em;text-transform:uppercase;color:var(--muted);font-weight:700">Pre-trip expenses</div>';
      html += '<div class="exp-list" style="padding-top:0">';
      preExps.forEach(function(ex){
        var cat = CATS[ex.category]||CATS['Others'];
        html += '<div class="exp-item">'+
          '<div class="exp-cat-icon" style="background:'+cat.color+'22">'+cat.icon+'</div>'+
          '<div class="exp-body"><div class="exp-title">'+e(ex.title||ex.category)+'</div>'+
          '<div class="exp-meta">'+e(ex.category)+'</div></div>'+
          '<div class="exp-amt"><div class="exp-eur" style="color:'+cat.color+'">€'+((ex.eurAmount||0).toFixed(2))+'</div></div>'+
          '<button class="exp-more" onclick="openExpMenu(\''+e(ex.id)+'\')">⋯</button></div>';
      });
      html += '</div>';
    }
  }
  html += renderFixedSection();
  el.innerHTML = html;
}

// ── ADD EXPENSE ──────────────────────────────────────────
var emst = {};
function inferTripCurrency(tripId){
  if(!tripId) return null;
  var trip = MS.trips[tripId];
  if(trip && trip.currency) return trip.currency;
  var counts = {};
  Object.values(MS.expenses).forEach(function(ex){
    if(ex.tripId===tripId && ex.originalCurrency && ex.originalCurrency!=='EUR')
      counts[ex.originalCurrency] = (counts[ex.originalCurrency]||0)+1;
  });
  var best = Object.keys(counts).sort(function(a,b){return counts[b]-counts[a];})[0];
  return best||null;
}

// Every Mon-Fri date between start and end, inclusive of both ends.
// Used by the School category, where a monthly fee is paid but the cost only
// belongs on days the kids actually attend. Returns [] on an invalid range.
// The form preview and the save path both call this, so the number you are
// shown and the number of records written can never drift apart.
function schoolDays(startStr, endStr){
  var out = [];
  if(!startStr || !endStr || endStr < startStr) return out;
  // Midday avoids the day slipping when a DST boundary falls inside the range.
  var d = new Date(startStr+'T12:00:00'), end = new Date(endStr+'T12:00:00');
  while(d <= end){
    var dow = d.getDay();
    if(dow >= 1 && dow <= 5){
      out.push(d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate()));
    }
    d.setDate(d.getDate()+1);
  }
  return out;
}

function openAddExpense(){
  var defCur = inferTripCurrency(MS.activeTripId) || 'EUR';
  emst = {
    title:'', category:'Food', owner: S.owner==='both'?'both':S.owner,
    currency:defCur, amount:'', note:'', date:MS.moneyDate,
    tripId: MS.activeTripId||'', preTrip:false,
    checkIn: MS.moneyDate||'', checkOut:'',
    spreadRange:false, dateEnd:'',
    schoolStart: MS.moneyDate||'', schoolEnd:'', schoolOneOff:false,
    _firstOpen: true,   // focus the amount field only on first open, not on chip redraws
  };
  drawAddExpense();
}

function drawAddExpense(){
  var m = emst;
  var catOpts = Object.keys(CATS).map(function(c){
    var on = c===m.category;
    return '<option value="'+e(c)+'"'+(on?' selected':'')+'>'+CATS[c].icon+' '+c+'</option>';
  }).join('');
  var tripCur = inferTripCurrency(MS.activeTripId);
  var _pinned = [];
  if(tripCur) _pinned.push(tripCur);
  if(_pinned.indexOf('EUR')<0) _pinned.push('EUR');
  if(_pinned.indexOf('USD')<0) _pinned.push('USD');
  var _rest = CURRENCIES.filter(function(c){ return _pinned.indexOf(c)<0; }).sort();
  var _allCurs = _pinned.concat(_rest);
  var trips = Object.values(MS.trips);
  var tripOpts = '<option value="">No trip</option>'+trips.map(function(t){
    return '<option value="'+e(t.id)+'"'+(t.id===m.tripId?' selected':'')+'>'+e(t.name)+'</option>';
  }).join('');
  var os = [{id:'andre',l:'André'},{id:'daniella',l:'Daniella'},{id:'both',l:'Both'}];
  var och = os.map(function(o){
    return '<div class="ochip'+(m.owner===o.id?' on':'')+'" data-o="'+o.id+'" onclick="emst.owner=\''+o.id+'\';drawAddExpense()">'+o.l+'</div>';
  }).join('');
  openModal(
    '<div class="mhandle"></div><div class="mtitle">Add expense</div>'+
    '<div class="fg"><label class="flbl">Amount</label>'+
    '<div style="display:flex;gap:8px">'+
    '<div class="curr-wrap">'+
    '<div class="curr-sel" id="curr-sel-btn" onclick="toggleCurrDD()">'+m.currency+' ▾</div>'+
    '<div class="curr-dd" id="curr-dd" style="display:none">'+
    '<input class="curr-search" id="curr-search" type="text" placeholder="Search..." oninput="filterCurrDD()" autocomplete="off">'+
    '<div class="curr-list" id="curr-list">'+
    _allCurs.map(function(c){return'<div class="curr-item'+(c===m.currency?' sel':'')+(_pinned.indexOf(c)>=0?' pinned':'')+'" onclick="pickCurr(\''+c+'\')">'+c+'</div>';}).join('')+
    '</div></div></div>'+
    '<input type="number" class="finput" id="exp-amt" placeholder="0.00" value="'+e(m.amount)+'" oninput="emst.amount=this.value" style="flex:1">'+
    '</div></div>'+
    '<div class="fg"><label class="flbl">What for</label>'+
    '<input type="text" class="finput" id="exp-title" value="'+e(m.title)+'" placeholder="Description (optional)" oninput="emst.title=this.value"></div>'+
    '<div class="fg"><label class="flbl">Category</label>'+
    '<select class="finput" onchange="emst.category=this.value;drawAddExpense()">'+catOpts+'</select></div>'+
    '<div class="fg"><label class="flbl">Paid by</label><div class="ochips">'+och+'</div></div>'+
    '<div class="fg"><label class="flbl">Trip</label>'+
    '<select class="finput" onchange="emst.tripId=this.value">'+tripOpts+'</select>'+
    '<label class="sdcheck"><input type="checkbox" '+(m.preTrip?'checked':'')+' onchange="emst.preTrip=this.checked;drawAddExpense()"> Pre-trip expense (no specific day)</label></div>'+
    (function(){
      if(m.preTrip) return '';
      if(m.category==='Accommodation'){
        var nights=0, perNightNote='';
        if(m.checkIn && m.checkOut && m.checkOut>m.checkIn){
          nights=Math.round((new Date(m.checkOut)-new Date(m.checkIn))/86400000);
          if(nights>0 && parseFloat(m.amount)>0){
            var pn=(parseFloat(m.amount)/nights).toFixed(2);
            perNightNote=' · '+m.currency+' '+pn+'/night';
          }
        }
        return '<div class="fg"><label class="flbl">Check-in date</label>'+
          '<input type="date" class="fdate" value="'+e(m.checkIn||'')+'" onchange="emst.checkIn=this.value;drawAddExpense()"></div>'+
          '<div class="fg"><label class="flbl">Check-out date</label>'+
          '<input type="date" class="fdate" value="'+e(m.checkOut||'')+'" onchange="emst.checkOut=this.value;drawAddExpense()">'+
          (nights>0?'<div style="font-size:12px;color:var(--amber);margin-top:5px;font-weight:600">'+nights+' night'+(nights===1?'':'s')+perNightNote+'</div>':'')+
          '</div>';
      }
      if(m.category==='School'){
        var oneOffToggle = '<label class="sdcheck"><input type="checkbox" '+(m.schoolOneOff?'checked':'')+
          ' onchange="emst.schoolOneOff=this.checked;drawAddExpense()"> One-off purchase (books, supplies — no date range)</label>';
        if(m.schoolOneOff){
          // Same simple, optional date field every other category gets —
          // school materials aren't a recurring fee, so there's no range to spread.
          return '<div class="fg">'+oneOffToggle+
            '<label class="flbl" style="margin-top:10px">Date <span style="font-weight:400;text-transform:none;letter-spacing:0;font-size:10px">(optional)</span></label>'+
            '<input type="date" class="fdate" value="'+e(m.date)+'" onchange="emst.date=this.value">'+
            '</div>';
        }
        var sd = schoolDays(m.schoolStart, m.schoolEnd);
        var perSchoolNote = '';
        if(sd.length>0 && parseFloat(m.amount)>0){
          perSchoolNote = ' · '+m.currency+' '+(parseFloat(m.amount)/sd.length).toFixed(2)+'/day';
        }
        var schoolHint;
        if(!m.schoolStart || !m.schoolEnd){
          schoolHint = '<div style="font-size:12px;color:var(--muted);margin-top:5px">Pick both dates to spread the amount over school days</div>';
        } else if(m.schoolEnd < m.schoolStart){
          schoolHint = '<div style="font-size:12px;color:var(--coral);margin-top:5px;font-weight:600">Last day must be on or after the first day</div>';
        } else if(sd.length===0){
          schoolHint = '<div style="font-size:12px;color:var(--coral);margin-top:5px;font-weight:600">No weekdays in that range</div>';
        } else {
          schoolHint = '<div style="font-size:12px;color:var(--amber);margin-top:5px;font-weight:600">'+
            sd.length+' school day'+(sd.length===1?'':'s')+perSchoolNote+
            '</div><div style="font-size:11px;color:var(--muted);margin-top:3px">Weekdays only, Mon to Fri. Weekends are skipped.</div>';
        }
        return '<div class="fg">'+oneOffToggle+'</div>'+
          '<div class="fg" style="margin-top:10px"><label class="flbl">First school day</label>'+
          '<input type="date" class="fdate" value="'+e(m.schoolStart||'')+'" onchange="emst.schoolStart=this.value;drawAddExpense()"></div>'+
          '<div class="fg"><label class="flbl">Last school day (inclusive)</label>'+
          '<input type="date" class="fdate" value="'+e(m.schoolEnd||'')+'" min="'+e(m.schoolStart||'')+'" onchange="emst.schoolEnd=this.value;drawAddExpense()">'+
          schoolHint+
          '</div>';
      }
      var days=0, perDayNote='';
      if(m.spreadRange && m.date && m.dateEnd && m.dateEnd>=m.date){
        days=Math.round((new Date(m.dateEnd)-new Date(m.date))/86400000)+1;
        if(days>0 && parseFloat(m.amount)>0){
          var pd=(parseFloat(m.amount)/days).toFixed(2);
          perDayNote=' · '+m.currency+' '+pd+'/day';
        }
      }
      return '<div class="fg"><label class="flbl">Date</label>'+
        '<input type="date" class="fdate" value="'+e(m.date)+'" onchange="emst.date=this.value;drawAddExpense()">'+
        '<label class="sdcheck"><input type="checkbox" '+(m.spreadRange?'checked':'')+' onchange="emst.spreadRange=this.checked;drawAddExpense()"> Spread over date range</label>'+
        (m.spreadRange?
          '<div class="fg" style="margin-top:8px"><label class="flbl">End date (inclusive)</label>'+
          '<input type="date" class="fdate" value="'+e(m.dateEnd||'')+'" min="'+e(m.date||'')+'" onchange="emst.dateEnd=this.value;drawAddExpense()">'+
          (days>0?'<div style="font-size:12px;color:var(--amber);margin-top:5px;font-weight:600">'+days+' day'+(days===1?'':'s')+perDayNote+'</div>':'<div style="font-size:12px;color:var(--muted);margin-top:5px">Pick an end date to spread the amount</div>')+
          '</div>':'')+
        '</div>';
    })()+
    '<button class="btn-pri" onclick="submitExpense()">Add expense</button>'
  );
  if(m._firstOpen){
    m._firstOpen = false;
    setTimeout(function(){ var el=document.getElementById('exp-amt'); if(el) el.focus(); }, 80);
  }
}

function toggleCurrDD(){
  var dd=document.getElementById('curr-dd');
  if(!dd)return;
  dd.style.display=dd.style.display==='none'?'block':'none';
  if(dd.style.display==='block'){var s=document.getElementById('curr-search');if(s)s.focus();}
}
function filterCurrDD(){
  var q=(document.getElementById('curr-search')||{}).value||'';
  document.querySelectorAll('#curr-list .curr-item').forEach(function(el){
    el.style.display=el.textContent.toLowerCase().indexOf(q.toLowerCase())>=0?'':'none';
  });
}
function pickCurr(c){
  emst.currency=c;
  var btn=document.getElementById('curr-sel-btn');
  if(btn)btn.textContent=c+' ▾';
  var dd=document.getElementById('curr-dd');
  if(dd)dd.style.display='none';
  document.querySelectorAll('#curr-list .curr-item').forEach(function(el){
    el.classList.toggle('sel',el.textContent.trim()===c);
  });
}

function submitExpense(){
  var amt = parseFloat((document.getElementById('exp-amt')||{}).value||emst.amount||0);
  if(!amt){ alert('Enter an amount.'); return; }
  var title = (document.getElementById('exp-title')||{}).value||emst.title||'';
  if(emst.category==='Accommodation' && !emst.preTrip){
    if(!emst.checkIn || !emst.checkOut || emst.checkOut<=emst.checkIn){ alert('Enter valid check-in and check-out dates.'); return; }
    var nights = Math.round((new Date(emst.checkOut)-new Date(emst.checkIn))/86400000);
    if(nights<1){ alert('Check-out must be after check-in.'); return; }
    fetchRate(emst.currency, function(rate){
      var perNight = amt/nights;
      var eurPerNight = Math.round((emst.currency==='EUR' ? perNight : perNight*rate)*100)/100;
      var perNightOrig = Math.round(perNight*100)/100;
      for(var i=0;i<nights;i++){
        var day=new Date(emst.checkIn); day.setDate(day.getDate()+i);
        var dateStr=day.toISOString().slice(0,10);
        var id=muid();
        MS.expenses[id]={ id:id, title:(title.trim()||'Accommodation'), category:'Accommodation', owner:emst.owner,
          originalAmount:perNightOrig, originalCurrency:emst.currency, eurAmount:eurPerNight, lockedRate:rate,
          date:dateStr, tripId:emst.tripId||null, notes:emst.note||'', createdAt:Date.now()+i, venture:'personal', type:'expense' };
        persistExpense(id); // write each night individually — safe, never touches other records
      }
      closeModal(); renderMoney(); renderInsights();
    });
    return;
  }
  if(emst.category==='School' && !emst.preTrip && !emst.schoolOneOff){
    if(!emst.schoolStart || !emst.schoolEnd){ alert('Enter the first and last school day.'); return; }
    if(emst.schoolEnd < emst.schoolStart){ alert('Last school day must be on or after the first.'); return; }
    var sdays = schoolDays(emst.schoolStart, emst.schoolEnd);
    if(!sdays.length){ alert('That range contains no weekdays.'); return; }
    fetchRate(emst.currency, function(rate){
      var perDay = amt/sdays.length;
      var eurPerDay = Math.round((emst.currency==='EUR' ? perDay : perDay*rate)*100)/100;
      var perDayOrig = Math.round(perDay*100)/100;
      sdays.forEach(function(dateStr, i){
        var id = muid();
        MS.expenses[id] = { id:id, title:(title.trim()||'School'), category:'School', owner:emst.owner,
          originalAmount:perDayOrig, originalCurrency:emst.currency, eurAmount:eurPerDay, lockedRate:rate,
          date:dateStr, tripId:emst.tripId||null, notes:emst.note||'', createdAt:Date.now()+i, venture:'personal', type:'expense' };
        persistExpense(id); // write each day individually, same as Accommodation
      });
      closeModal(); renderMoney(); renderInsights();
    });
    return;
  }
  if(!emst.preTrip && emst.spreadRange){
    if(!emst.dateEnd){ alert('Pick an end date to spread the amount.'); return; }
    if(emst.dateEnd<emst.date){ alert('End date must be on or after start date.'); return; }
    var days=Math.round((new Date(emst.dateEnd)-new Date(emst.date))/86400000)+1;
    if(days<1){ alert('End date must be on or after start date.'); return; }
    fetchRate(emst.currency, function(rate){
      var perDay=amt/days;
      var eurPerDay=Math.round((emst.currency==='EUR'?perDay:perDay*rate)*100)/100;
      var perDayOrig=Math.round(perDay*100)/100;
      for(var i=0;i<days;i++){
        var day=new Date(emst.date+'T12:00:00'); day.setDate(day.getDate()+i);
        var dateStr=day.toISOString().slice(0,10);
        var id=muid();
        MS.expenses[id]={ id:id, title:(title.trim()||emst.category), category:emst.category, owner:emst.owner,
          originalAmount:perDayOrig, originalCurrency:emst.currency, eurAmount:eurPerDay, lockedRate:rate,
          date:dateStr, tripId:emst.tripId||null, notes:emst.note||'', createdAt:Date.now()+i, venture:'personal', type:'expense' };
        persistExpense(id);
      }
      closeModal(); renderMoney(); renderInsights();
    });
    return;
  }
  fetchRate(emst.currency, function(rate){
    var eurAmt = emst.currency==='EUR' ? amt : amt * rate;
    var id = muid();
    MS.expenses[id] = { id:id, title:title.trim(), category:emst.category, owner:emst.owner,
      originalAmount:amt, originalCurrency:emst.currency, eurAmount:Math.round(eurAmt*100)/100, lockedRate:rate,
      date:emst.preTrip?null:(emst.date||MS.moneyDate), tripId:emst.tripId||null,
      notes:emst.note||'', createdAt:Date.now(), venture:'personal', type:'expense' };
    persistExpense(id); closeModal(); renderMoney();
  });
}

// ── EXCHANGE RATES ───────────────────────────────────────
var rateCache = {};
// Last-resort rates: EUR per 1 unit of foreign currency. Frankfurter (ECB) only
// republishes ~30-40 currencies; anything outside that used to land here
// permanently and drift for months uninspected (this is how PEN went wrong —
// it has no ECB rate, so every PEN expense was silently priced off a number
// last touched 2026-08-13). fetchRate() now tries a second live source
// (open.er-api.com, below) for exactly those currencies before ever reaching
// this table — it's only hit if BOTH live calls fail, i.e. genuinely offline.
var RATE_FALLBACK = {
  USD:0.8662,   GBP:1.1715,   JPY:0.005445, KRW:0.000611,
  CNY:0.1285,   MXN:0.05077,  CAD:0.6220,   AUD:0.6125,
  CHF:1.0677,   SGD:0.6772,   THB:0.02620,  IDR:0.00004854,
  MYR:0.2120,   PHP:0.014148, INR:0.0090852,BRL:0.1680,
  TRY:0.018137, NOK:0.091441, SEK:0.090938, DKK:0.13377,
  NZD:0.50826,  ZAR:0.053686, HKD:0.11038,
  // Hard-pegged to the dollar. Derived live from USD at runtime (see USD_PEGS),
  // so these are only a last resort if even the USD lookup fails.
  AED:0.23587,  SAR:0.23098,  QAR:0.23796,  BHD:2.30367,
  // Basket peg, moves a little. Not derivable, review occasionally.
  KWD:2.824,
  // Unverified: no live source. Last set by hand, treat with caution.
  TWD:0.0270, VND:0.0000351, PEN:0.236, COP:0.000209,
  CLP:0.000924, MNT:0.000249, RUB:0.0105, GEL:0.310,
};

// Gulf currencies hold a fixed peg to the dollar, so their euro rate can be
// derived from the live USD rate rather than sitting in the table going stale.
// Values are units of the currency per 1 USD.
var USD_PEGS = { AED:3.6725, SAR:3.75, QAR:3.64, BHD:0.376 };

// Second live source, used for whatever Frankfurter doesn't cover (PEN, VND,
// TWD, KWD, BHD, MNT, GEL, COP, CLP, ...). Keyless, ~160 currencies, updated
// daily. One request returns every currency, so it's fetched once per session
// and reused rather than refetched per currency.
var erApiRates = null;
var erApiFetchedAt = 0;
function fetchErApiRate(currency, cb){
  var FRESH_MS = 6 * 60 * 60 * 1000;
  if(erApiRates && (Date.now() - erApiFetchedAt) < FRESH_MS){
    var cached = erApiRates[currency];
    cb(cached ? 1/cached : null);
    return;
  }
  fetch('https://open.er-api.com/v6/latest/EUR')
    .then(function(r){ return r.json(); })
    .then(function(data){
      if(data.result !== 'success' || !data.rates){ cb(null); return; }
      erApiRates = data.rates;
      erApiFetchedAt = Date.now();
      var rate = erApiRates[currency];
      cb(rate ? 1/rate : null);
    })
    .catch(function(){ cb(null); });
}

function fetchRate(currency, cb){
  if(currency==='EUR'){ cb(1); return; }
  if(rateCache[currency]){ cb(rateCache[currency]); return; }
  // Pegged currencies: take the live dollar rate and divide by the peg, so they
  // track reality instead of drifting on a hardcoded number. USD itself is never
  // in USD_PEGS, so this cannot recurse.
  if(USD_PEGS[currency]){
    fetchRate('USD', function(usd){
      var r = usd / USD_PEGS[currency];
      if(r > 0){ rateCache[currency] = r; cb(r); }
      else cb(RATE_FALLBACK[currency] || 1);
    });
    return;
  }
  function tryErApi(){
    fetchErApiRate(currency, function(r2){
      if(r2 && r2 > 0){ rateCache[currency] = r2; cb(r2); }
      else cb(RATE_FALLBACK[currency] || 1);
    });
  }
  fetch('https://api.frankfurter.dev/v1/latest?from='+currency+'&to=EUR')
    .then(function(r){ return r.json(); })
    .then(function(data){
      var rate = data.rates && data.rates.EUR ? data.rates.EUR : null;
      if(rate && rate > 0){ rateCache[currency] = rate; cb(rate); }
      else { tryErApi(); }
    })
    .catch(tryErApi);
}

// ── TRIP MANAGEMENT ──────────────────────────────────────
function openAddTrip(){
  var currOpts = CURRENCIES.map(function(c){ return '<option'+(c==='EUR'?' selected':'')+'>'+c+'</option>'; }).join('');
  openModal(
    '<div class="mhandle"></div><div class="mtitle">New trip</div>'+
    '<div class="fg"><label class="flbl">Destination</label><input type="text" class="finput" id="trip-name" placeholder="e.g. South Korea"></div>'+
    '<div class="fg"><label class="flbl">Local currency</label><select class="finput" id="trip-currency">'+currOpts+'</select></div>'+
    '<div class="fg"><label class="flbl">Daily budget (EUR)</label><input type="number" class="finput" id="trip-budget" placeholder="80" value="80"></div>'+
    '<div class="fg"><label class="flbl">Start date</label><input type="date" class="fdate" id="trip-start" value="'+td()+'"></div>'+
    '<div class="fg"><label class="flbl">End date <span style="font-weight:400;font-size:10px">(optional)</span></label><input type="date" class="fdate" id="trip-end"></div>'+
    '<button class="btn-pri" onclick="submitTrip()">Create trip</button>'
  );
}

function submitTrip(){
  var name = (document.getElementById('trip-name')||{}).value||'';
  if(!name.trim()){ alert('Enter a destination.'); return; }
  var id = muid();
  MS.trips[id] = { id:id, name:name.trim(),
    currency:(document.getElementById('trip-currency')||{}).value||'EUR',
    dailyBudget:parseFloat((document.getElementById('trip-budget')||{}).value||80),
    startDate:(document.getElementById('trip-start')||{}).value||td(),
    endDate:(document.getElementById('trip-end')||{}).value||null, createdAt:Date.now() };
  MS.activeTripId = id;
  persistMoney(); closeModal(); renderMoney();
}

// ── EXP MENU ────────────────────────────────────────────
function openExpMenu(id){
  var ex = MS.expenses[id]; if(!ex) return;
  openModal('<div class="mhandle"></div>'+
    '<div style="font-family:Playfair Display,serif;font-size:17px;margin-bottom:3px">'+e(ex.title||ex.category)+'</div>'+
    '<div style="font-size:11px;color:var(--muted);margin-bottom:20px">'+e(ex.category)+' · €'+(ex.eurAmount||0).toFixed(2)+'</div>'+
    '<div class="alist">'+
    '<div class="aitem" onclick="openEditExpense(\''+id+'\')"><div class="aicon" style="background:rgba(10,122,136,0.08);color:#0A7A88">✏️</div>Edit</div>'+
    '<div class="aitem danger" onclick="delExp(\''+id+'\')"><div class="aicon" style="background:rgba(192,57,43,0.08);color:#C0392B">🗑</div>Delete</div>'+
    '</div>');
}

function delExp(id){
  if(confirm('Delete this expense?')){ removeExpense(id); delete MS.expenses[id]; closeModal(); renderMoney(); renderInsights(); }
}

var eedst = {};
function openEditExpense(id){
  var ex = MS.expenses[id]; if(!ex) return;
  eedst = { id:id, title:ex.title||'', category:ex.category||'Food', owner:ex.owner||'both',
    currency:ex.originalCurrency||'EUR', amount:ex.originalAmount||'', note:ex.notes||'',
    date:ex.date||MS.moneyDate, tripId:ex.tripId||'', preTrip:!ex.date };
  drawEditExpense();
}

function drawEditExpense(){
  var m = eedst;
  var catOpts = Object.keys(CATS).map(function(c){
    return '<option value="'+e(c)+'"'+(c===m.category?' selected':'')+'>'+CATS[c].icon+' '+c+'</option>';
  }).join('');
  var tripCur = inferTripCurrency(MS.activeTripId);
  var pinned = [];
  if(tripCur) pinned.push(tripCur);
  if(pinned.indexOf('USD')<0) pinned.push('USD');
  if(pinned.indexOf('EUR')<0) pinned.push('EUR');
  var rest = CURRENCIES.filter(function(c){ return pinned.indexOf(c)<0; }).sort();
  var currOpts = pinned.concat(rest).map(function(c){ return '<option'+(c===m.currency?' selected':'')+'>'+c+'</option>'; }).join('');
  var trips = Object.values(MS.trips);
  var tripOpts = '<option value="">No trip</option>'+trips.map(function(t){
    return '<option value="'+e(t.id)+'"'+(t.id===m.tripId?' selected':'')+'>'+e(t.name)+'</option>';
  }).join('');
  var os = [{id:'andre',l:'André'},{id:'daniella',l:'Daniella'},{id:'both',l:'Both'}];
  var och = os.map(function(o){
    return '<div class="ochip'+(m.owner===o.id?' on':'')+'" data-o="'+o.id+'" onclick="eedst.owner=\''+o.id+'\';drawEditExpense()">'+o.l+'</div>';
  }).join('');
  openModal(
    '<div class="mhandle"></div><div class="mtitle">Edit expense</div>'+
    '<div class="fg"><label class="flbl">Amount</label><div style="display:flex;gap:8px">'+
    '<select class="finput" style="width:90px;flex-shrink:0" onchange="eedst.currency=this.value">'+currOpts+'</select>'+
    '<input type="number" class="finput" id="eed-amt" placeholder="0.00" value="'+e(String(m.amount))+'" oninput="eedst.amount=this.value" style="flex:1">'+
    '</div></div>'+
    '<div class="fg"><label class="flbl">What for</label><input type="text" class="finput" id="eed-title" value="'+e(m.title)+'" placeholder="Description (optional)" oninput="eedst.title=this.value"></div>'+
    '<div class="fg"><label class="flbl">Category</label><select class="finput" onchange="eedst.category=this.value">'+catOpts+'</select></div>'+
    '<div class="fg"><label class="flbl">Paid by</label><div class="ochips">'+och+'</div></div>'+
    '<div class="fg"><label class="flbl">Trip</label><select class="finput" onchange="eedst.tripId=this.value">'+tripOpts+'</select>'+
    '<label class="sdcheck"><input type="checkbox" '+(m.preTrip?'checked':'')+' onchange="eedst.preTrip=this.checked;drawEditExpense()"> Pre-trip expense (no specific day)</label></div>'+
    (!m.preTrip ? '<div class="fg"><label class="flbl">Date</label><input type="date" class="fdate" value="'+e(m.date||'')+'" onchange="eedst.date=this.value"></div>' : '')+
    '<button class="btn-pri" onclick="submitEditExpense()">Save changes</button>'
  );
}

function submitEditExpense(){
  var id = eedst.id;
  var ex = MS.expenses[id]; if(!ex) return;
  var amt = parseFloat((document.getElementById('eed-amt')||{}).value||eedst.amount||0);
  if(!amt){ alert('Enter an amount.'); return; }
  var title = (document.getElementById('eed-title')||{}).value||eedst.title||'';
  fetchRate(eedst.currency, function(rate){
    var eurAmt = eedst.currency==='EUR' ? amt : amt * rate;
    Object.assign(MS.expenses[id], { title:title.trim(), category:eedst.category, owner:eedst.owner,
      originalAmount:amt, originalCurrency:eedst.currency, eurAmount:Math.round(eurAmt*100)/100, lockedRate:rate,
      date:eedst.preTrip?null:(eedst.date||MS.moneyDate), tripId:eedst.tripId||null, notes:eedst.note||'' });
    persistExpense(id); closeModal(); renderMoney(); renderInsights();
  });
}

// ── MONTHLY FIXED EXPENSES ───────────────────────────────
var fixedSectionOpen = true;

function getCurrentMonthKey(){ var d=new Date(); return d.getFullYear()+'-'+(('0'+(d.getMonth()+1)).slice(-2)); }

// Count how many times a fixed expense falls within a calendar month.
// period: 'monthly' = 1 (if month >= startMonth), 'weekly' = every 7 days, '4weekly' = every 28 days.
// Returns 0 if the startDate is after this month.
function fxOccurrencesInMonth(fx, monthKey){
  var period = fx.period || 'monthly';
  var startDate = fx.startDate || null;

  // If startDate is set and after this month → 0
  if(startDate && monthKey < startDate.substr(0,7)) return 0;

  if(period === 'monthly') return 1;

  // Weekly / 4-weekly: count actual occurrence dates within the month
  // Requires a startDate to anchor the cycle; fall back to 1 if missing
  if(!startDate) return 1;

  var periodDays = period === 'weekly' ? 7 : 28;
  var y = parseInt(monthKey.substr(0,4)), mo = parseInt(monthKey.substr(5,2))-1;
  var monthStart = new Date(y, mo, 1);
  var monthEnd   = new Date(y, mo+1, 0, 23, 59, 59);
  var start = new Date(startDate+'T12:00:00');
  if(start > monthEnd) return 0;

  // Advance from startDate to first occurrence on or after monthStart
  var cur = new Date(start);
  while(cur < monthStart) cur = new Date(cur.getTime() + periodDays*86400000);

  var count = 0;
  while(cur <= monthEnd){ count++; cur = new Date(cur.getTime() + periodDays*86400000); }
  return count;
}

function getFixedAmountForMonth(fx, monthKey){
  var occ = fxOccurrencesInMonth(fx, monthKey);
  if(!occ) return 0;
  if(fx.fixedType === 'hard') return (fx.amount || 0) * occ;
  // soft: confirmedMonths stores the monthly total the user confirmed
  return (fx.confirmedMonths && fx.confirmedMonths[monthKey]) ? fx.confirmedMonths[monthKey] : 0;
}

function fxMonthKey(d){ return d.getFullYear()+'-'+(('0'+(d.getMonth()+1)).slice(-2)); }

function fxMonthLabel(k){
  var d = new Date(parseInt(k.substr(0,4),10), parseInt(k.substr(5,2),10)-1, 1);
  return d.toLocaleDateString('en-GB',{month:'short',year:'numeric'});
}

// Every month this soft fixed expense is active but still has no amount, oldest
// first. A soft expense is meant to carry a figure for every month it runs, so a
// month left blank is a gap in the totals, not a month that was skipped.
// Capped at 24 months back so an old startDate cannot produce an unusable list.
function fxUnconfirmedMonths(fx){
  if(!fx || fx.fixedType !== 'soft') return [];
  var now = new Date();
  var curKey = fxMonthKey(now);
  var oldest = new Date(now.getFullYear(), now.getMonth()-23, 1);
  var startKey = (fx.startDate||'').substr(0,7);
  var d = oldest;
  if(startKey && startKey > fxMonthKey(oldest)){
    d = new Date(parseInt(startKey.substr(0,4),10), parseInt(startKey.substr(5,2),10)-1, 1);
  }
  var out = [];
  while(fxMonthKey(d) <= curKey){
    var k = fxMonthKey(d);
    if(fxOccurrencesInMonth(fx,k) > 0 && !(fx.confirmedMonths && fx.confirmedMonths[k])) out.push(k);
    d = new Date(d.getFullYear(), d.getMonth()+1, 1);
  }
  return out;
}

function isFixedConfirmedForMonth(fx, monthKey){
  var occ = fxOccurrencesInMonth(fx, monthKey);
  if(!occ) return true; // not active this month → treat as confirmed (no pending dot)
  if(fx.fixedType === 'hard') return true;
  return !!(fx.confirmedMonths && fx.confirmedMonths[monthKey]);
}

function fixedTotalForMonth(monthKey){
  return Object.values(MS.fixedExpenses).reduce(function(s,fx){ return s+getFixedAmountForMonth(fx,monthKey); }, 0);
}

function variableTotalForMonth(monthKey){
  return Object.values(MS.expenses).reduce(function(s,ex){
    if(!ex.date || ex.date.substr(0,7)!==monthKey) return s;
    return s+(ex.eurAmount||0);
  }, 0);
}

function fixedByCategoryForMonth(monthKey){
  var cats={};
  Object.values(MS.fixedExpenses).forEach(function(fx){
    var amt=getFixedAmountForMonth(fx,monthKey); if(!amt) return;
    var cat=fx.category||'Others'; cats[cat]=(cats[cat]||0)+amt;
  });
  return cats;
}


function renderFixedSection(){
  var monthKey=getCurrentMonthKey();
  var items=Object.values(MS.fixedExpenses).sort(function(a,b){return(a.createdAt||0)-(b.createdAt||0);});
  var total=items.reduce(function(s,fx){return s+getFixedAmountForMonth(fx,monthKey);},0);
  // Any outstanding month counts, not just the current one, otherwise a gap in
  // an earlier month stays invisible forever.
  var hasUnconfirmed=items.some(function(fx){return fxUnconfirmedMonths(fx).length>0;});
  var html='<div class="fixed-section"><div class="fixed-hdr">'+
    '<div class="fixed-hdr-title">Monthly Fixed'+(total?'<span style="font-weight:400;color:var(--dark)"> €'+total.toFixed(0)+'</span>':'')+
    (hasUnconfirmed?'<span style="color:var(--amber);font-size:8px">●</span>':'')+'</div>'+
    '<div class="fixed-hdr-right"><button class="fixed-add-btn" onclick="openAddFixed()">+</button>'+
    '<button class="fixed-toggle-btn" onclick="toggleFixedSection()">'+(fixedSectionOpen?'▲':'▼')+'</button></div></div>';
  if(fixedSectionOpen){
    if(!items.length){
      html+='<div style="font-size:12px;color:var(--muted);padding:6px 0 12px;line-height:1.6">No fixed expenses yet.<br>Tap + to add Netflix, Spotify, insurance…</div>';
    } else {
      items.forEach(function(fx){
        var cat=CATS[fx.category]||CATS['Others'],confirmed=isFixedConfirmedForMonth(fx,monthKey);
        var occ=fxOccurrencesInMonth(fx,monthKey);
        var amt=getFixedAmountForMonth(fx,monthKey),isHard=fx.fixedType==='hard',pending=!isHard&&!confirmed;
        var periodLbl={monthly:'monthly','4weekly':'4-weekly',weekly:'weekly'}[fx.period||'monthly']||'monthly';
        var hasFxCur=isHard&&fx.originalCurrency&&fx.originalCurrency!=='EUR';
        // Show original currency amount for non-EUR; multiply by occurrences for weekly/4-weekly
        var amtStr = hasFxCur
          ? fx.originalCurrency+' '+(fx.originalAmount||0).toFixed(2)+(occ>1?'×'+occ:'')
          : (isHard&&occ>1?'€'+(fx.amount||0).toFixed(2)+'×'+occ:'€'+amt.toFixed(2));
        html+='<div class="fixed-item'+(pending?' soft-pending':'')+'" onclick="editFixed(\''+e(fx.id)+'\')">';
        html+='<div class="fixed-icon" style="background:'+cat.color+'22">'+cat.icon+'</div>';
        html+='<div class="fixed-body"><div class="fixed-name">'+e(fx.name)+'</div><div class="fixed-sub">'+e(fx.category)+' · '+(isHard?periodLbl:'varies')+'</div></div>';
        var back=isHard?[]:fxUnconfirmedMonths(fx);
        if(pending){
          // This month needs a figure, so confirming is the primary action.
          html+='<button class="fixed-confirm-btn" onclick="event.stopPropagation();confirmSoftFixed(\''+e(fx.id)+'\')">Confirm'+
            (back.length>1?' ('+back.length+')':'')+'</button>';
        } else {
          html+='<div class="fixed-amt" style="color:'+(isHard?'var(--muted)':'var(--teal)')+'">'+amtStr+'</div>';
          // This month is done but earlier ones are not. Keep the amount visible
          // and hang a tappable count beside it.
          if(back.length) html+='<button class="fixed-back-btn" title="'+back.length+' earlier month'+(back.length===1?'':'s')+' without an amount" onclick="event.stopPropagation();confirmSoftFixed(\''+e(fx.id)+'\')">'+back.length+'</button>';
        }
        html+='</div>';
      });
    }
  }
  html+='</div>';
  return html;
}

function toggleFixedSection(){ fixedSectionOpen=!fixedSectionOpen; renderMoneyContent(); }

function fxCurrencyOpts(selected){
  return CURRENCIES.map(function(c){
    return '<option value="'+c+'"'+(c===(selected||'EUR')?' selected':'')+'>'+c+'</option>';
  }).join('');
}

function openAddFixed(){
  var catOpts=Object.keys(CATS).map(function(c){
    return '<option value="'+e(c)+'"'+(c==='Insurance & subscriptions'?' selected':'')+'>'+CATS[c].icon+' '+c+'</option>';
  }).join('');
  var today=new Date().toISOString().slice(0,10);
  openModal('<div class="mhandle"></div><div class="mtitle">New fixed expense</div>'+
    '<div class="fg"><label class="flbl">Name</label><input type="text" class="finput" id="fx-name" placeholder="e.g. Netflix, Spotify…"></div>'+
    '<div class="fg"><label class="flbl">Category</label><select class="finput" id="fx-cat">'+catOpts+'</select></div>'+
    '<div class="fg"><label class="flbl">Starts from</label><input type="date" class="finput" id="fx-start" value="'+today+'"></div>'+
    '<div class="fg"><label class="flbl">Recurrence</label><select class="finput" id="fx-period">'+
    '<option value="monthly">Monthly</option>'+
    '<option value="4weekly">Every 4 weeks</option>'+
    '<option value="weekly">Weekly</option>'+
    '</select></div>'+
    '<div class="fg"><label class="flbl">Type</label><div style="display:flex;gap:8px">'+
    '<label id="fx-lbl-hard" style="flex:1;display:flex;align-items:center;gap:7px;background:rgba(10,122,136,0.08);border:2px solid var(--teal);border-radius:9px;padding:10px 12px;cursor:pointer;font-size:12px;font-weight:600">'+
    '<input type="radio" name="fx-type" value="hard" checked onchange="fxTypeChange(this)"> Fixed amount</label>'+
    '<label id="fx-lbl-soft" style="flex:1;display:flex;align-items:center;gap:7px;background:white;border:2px solid var(--sand);border-radius:9px;padding:10px 12px;cursor:pointer;font-size:12px;font-weight:600">'+
    '<input type="radio" name="fx-type" value="soft" onchange="fxTypeChange(this)"> Confirm monthly</label>'+
    '</div></div>'+
    '<div class="fg" id="fx-amt-wrap"><label class="flbl">Amount per occurrence</label>'+
    '<div style="display:flex;gap:8px">'+
    '<input type="number" class="finput" id="fx-amount" placeholder="0.00" step="0.01" inputmode="decimal" style="flex:1">'+
    '<select class="finput" id="fx-currency" style="width:88px">'+fxCurrencyOpts('EUR')+'</select>'+
    '</div></div>'+
    '<button class="btn-pri" onclick="submitFixed()">Add</button>');
}

function fxTypeChange(radio){
  var hard=document.getElementById('fx-lbl-hard'),soft=document.getElementById('fx-lbl-soft'),wrap=document.getElementById('fx-amt-wrap');
  if(radio.value==='soft'){
    if(hard){hard.style.background='white';hard.style.borderColor='var(--sand)';}
    if(soft){soft.style.background='rgba(10,122,136,0.08)';soft.style.borderColor='var(--teal)';}
    if(wrap) wrap.style.display='none';
  } else {
    if(hard){hard.style.background='rgba(10,122,136,0.08)';hard.style.borderColor='var(--teal)';}
    if(soft){soft.style.background='white';soft.style.borderColor='var(--sand)';}
    if(wrap) wrap.style.display='';
  }
}

function submitFixed(){
  var name=(document.getElementById('fx-name')||{}).value||'';
  if(!name.trim()){alert('Enter a name.');return;}
  var cat=(document.getElementById('fx-cat')||{}).value||'Others';
  var typeEl=document.querySelector('input[name="fx-type"]:checked');
  var fxType=typeEl?typeEl.value:'hard';
  var startDate=(document.getElementById('fx-start')||{}).value||new Date().toISOString().slice(0,10);
  var period=(document.getElementById('fx-period')||{}).value||'monthly';
  var id='fx'+Date.now().toString(36)+Math.random().toString(36).substr(2,4);
  if(fxType==='soft'){
    MS.fixedExpenses[id]={id:id,name:name.trim(),category:cat,fixedType:'soft',period:period,startDate:startDate,amount:0,confirmedMonths:{},createdAt:Date.now()};
    persistMoney(); closeModal(); renderMoneyContent();
    return;
  }
  var origAmt=parseFloat((document.getElementById('fx-amount')||{}).value||0);
  if(!origAmt){alert('Enter an amount.');return;}
  var currency=(document.getElementById('fx-currency')||{}).value||'EUR';
  fetchRate(currency,function(rate){
    var eurAmt=currency==='EUR'?origAmt:Math.round(origAmt*rate*100)/100;
    MS.fixedExpenses[id]={id:id,name:name.trim(),category:cat,fixedType:'hard',period:period,startDate:startDate,
      originalAmount:origAmt,originalCurrency:currency,lockedRate:rate,
      amount:eurAmt,confirmedMonths:{},createdAt:Date.now()};
    persistMoney(); closeModal(); renderMoneyContent();
  });
}

var fxcs = {};   // confirm-amount modal state

function confirmSoftFixed(id, monthKey){
  var fx=MS.fixedExpenses[id]; if(!fx) return;
  var months=fxUnconfirmedMonths(fx);
  // Editing an already-confirmed month is a valid way in, so make sure a
  // specifically requested month is offered even though it is not outstanding.
  if(monthKey && months.indexOf(monthKey)<0) months=months.concat([monthKey]).sort();
  if(!months.length) months=[getCurrentMonthKey()];
  // With no month asked for, start on the oldest outstanding one so a backlog
  // clears front to back.
  fxcs = {
    id:id,
    monthKey: monthKey || months[0],
    months: months,
    cur: fx.originalCurrency||'EUR',
    amt: undefined
  };
  openModal(buildConfirmSoft());
}

function buildConfirmSoft(){
  var fx=MS.fixedExpenses[fxcs.id]; if(!fx) return '';
  var months=fxcs.months;
  // Prefill with this month's own figure when re-editing, otherwise suggest the
  // most recently confirmed one. Stored figures are always EUR, so when one is
  // used as the prefill the currency has to read EUR or the number and the label
  // would disagree.
  var thisMonthEur=fx.confirmedMonths&&fx.confirmedMonths[fxcs.monthKey];
  var prevEur=fx.confirmedMonths&&Object.values(fx.confirmedMonths).slice(-1)[0];
  var storedVal=thisMonthEur||prevEur;
  var val, curSel;
  if(fxcs.amt!==undefined){ val=fxcs.amt; curSel=fxcs.cur; }
  else if(storedVal){ val=storedVal; curSel='EUR'; }
  else { val=''; curSel=fxcs.cur; }
  var chips=months.map(function(k){
    return '<button class="fx-mchip'+(k===fxcs.monthKey?' on':'')+'" '+
      'onclick="fxPickMonth(\''+k+'\')">'+fxMonthLabel(k)+'</button>';
  }).join('');
  return '<div class="mhandle"></div><div class="mtitle">'+e(fx.name)+'</div>'+
    (months.length>1
      ? '<div class="fx-backlog">'+months.length+' months still need an amount. '+
        'Confirm one and the next opens automatically.</div>'
      : '<div class="fx-backlog one">'+fxMonthLabel(months[0])+'</div>')+
    (months.length>1
      ? '<div class="fg"><label class="flbl">Which month</label>'+
        '<div class="fx-mchips">'+chips+'</div></div>'
      : '')+
    '<div class="fg"><label class="flbl">Amount for '+fxMonthLabel(fxcs.monthKey)+'</label>'+
    '<div style="display:flex;gap:8px">'+
    '<input type="number" class="finput" id="fx-confirm-amt" placeholder="0.00" step="0.01" '+
      'inputmode="decimal" value="'+e(val)+'" autofocus style="flex:1">'+
    '<select class="finput" id="fx-confirm-cur" style="width:88px">'+fxCurrencyOpts(curSel)+'</select>'+
    '</div></div>'+
    '<button class="btn-pri" onclick="submitConfirmSoft()">Confirm '+fxMonthLabel(fxcs.monthKey)+'</button>'+
    '<div style="height:14px"></div>';
}

// Carry whatever is typed across a month switch, so picking a different chip
// does not wipe the amount field.
function fxPickMonth(k){
  var a=document.getElementById('fx-confirm-amt'); if(a) fxcs.amt=a.value;
  var c=document.getElementById('fx-confirm-cur'); if(c) fxcs.cur=c.value;
  fxcs.monthKey=k;
  document.getElementById('mcontent').innerHTML=buildConfirmSoft();
}

function submitConfirmSoft(){
  var fx=MS.fixedExpenses[fxcs.id]; if(!fx) return;
  var monthKey=fxcs.monthKey;
  var amt=parseFloat((document.getElementById('fx-confirm-amt')||{}).value||0);
  if(!amt){alert('Enter an amount.');return;}
  var currency=(document.getElementById('fx-confirm-cur')||{}).value||'EUR';
  fetchRate(currency,function(rate){
    var eurAmt=currency==='EUR'?amt:Math.round(amt*rate*100)/100;
    if(!fx.confirmedMonths) fx.confirmedMonths={};
    fx.confirmedMonths[monthKey]=eurAmt;
    persistMoney();
    // Roll straight on to the next outstanding month rather than closing and
    // making the user reopen the sheet for every month of a backlog.
    var left=fxUnconfirmedMonths(fx);
    if(left.length){
      fxcs={id:fx.id, monthKey:left[0], months:left, cur:currency, amt:undefined};
      document.getElementById('mcontent').innerHTML=buildConfirmSoft();
    } else {
      closeModal();
    }
    renderMoneyContent();
  });
}

function editFixed(id){
  var fx=MS.fixedExpenses[id]; if(!fx) return;
  var monthKey=getCurrentMonthKey();
  var softUnconfirmed=fx.fixedType==='soft'&&!isFixedConfirmedForMonth(fx,monthKey);
  // Outstanding months other than the current one, offered as their own action.
  var earlierGaps=fxUnconfirmedMonths(fx).filter(function(k){ return k!==monthKey; });
  var amtLabel=fx.fixedType==='hard'
    ? (fx.originalCurrency&&fx.originalCurrency!=='EUR'
        ? fx.originalCurrency+' '+(fx.originalAmount||0).toFixed(2)+' · €'+(fx.amount||0).toFixed(2)
        : '€'+(fx.amount||0).toFixed(2)+' fixed')
    : 'varies monthly';
  openModal('<div class="mhandle"></div>'+
    '<div style="font-family:Playfair Display,serif;font-size:17px;margin-bottom:3px">'+e(fx.name)+'</div>'+
    '<div style="font-size:11px;color:var(--muted);margin-bottom:20px">'+e(fx.category)+' · '+amtLabel+'</div>'+
    '<div class="alist">'+
    '<div class="aitem" onclick="closeModal();setTimeout(function(){openEditFixed(\''+id+'\')},80)"><div class="aicon" style="background:var(--sand);color:var(--dark)">✏️</div>Edit</div>'+
    (softUnconfirmed?'<div class="aitem" onclick="closeModal();setTimeout(function(){confirmSoftFixed(\''+id+'\',\''+monthKey+'\')},80)"><div class="aicon" style="background:rgba(201,138,16,0.08);color:var(--amber)">✓</div>Confirm this month</div>':'')+
    (fx.fixedType==='soft'&&!softUnconfirmed?'<div class="aitem" onclick="closeModal();setTimeout(function(){confirmSoftFixed(\''+id+'\',\''+monthKey+'\')},80)"><div class="aicon" style="background:rgba(10,122,136,0.08);color:var(--teal)">↺</div>Edit this month\'s amount</div>':'')+
    (earlierGaps.length?'<div class="aitem" onclick="closeModal();setTimeout(function(){confirmSoftFixed(\''+id+'\')},80)"><div class="aicon" style="background:rgba(201,138,16,0.08);color:var(--amber)">↩</div>Fill '+earlierGaps.length+' earlier month'+(earlierGaps.length===1?'':'s')+'</div>':'')+
    '<div class="aitem danger" onclick="deleteFixed(\''+id+'\')"><div class="aicon" style="background:rgba(192,57,43,0.08);color:#C0392B">🗑</div>Delete</div></div>');
}

function openEditFixed(id){
  var fx=MS.fixedExpenses[id]; if(!fx) return;
  var period=fx.period||'monthly';
  var startDate=fx.startDate||new Date().toISOString().slice(0,10);
  var origAmt=fx.originalAmount||fx.amount||0;       // show original if stored, else EUR
  var origCur=fx.originalCurrency||'EUR';
  var catOpts=Object.keys(CATS).map(function(c){
    return '<option value="'+e(c)+'"'+(c===fx.category?' selected':'')+'>'+CATS[c].icon+' '+c+'</option>';
  }).join('');
  var periodOpts=['monthly','4weekly','weekly'].map(function(p){
    var lbl={monthly:'Monthly','4weekly':'Every 4 weeks',weekly:'Weekly'}[p];
    return '<option value="'+p+'"'+(p===period?' selected':'')+'>'+lbl+'</option>';
  }).join('');
  openModal('<div class="mhandle"></div><div class="mtitle">Edit fixed expense</div>'+
    '<div class="fg"><label class="flbl">Name</label><input type="text" class="finput" id="efx-name" value="'+e(fx.name)+'"></div>'+
    '<div class="fg"><label class="flbl">Category</label><select class="finput" id="efx-cat">'+catOpts+'</select></div>'+
    '<div class="fg"><label class="flbl">Starts from</label><input type="date" class="finput" id="efx-start" value="'+startDate+'"></div>'+
    '<div class="fg"><label class="flbl">Recurrence</label><select class="finput" id="efx-period">'+periodOpts+'</select></div>'+
    (fx.fixedType==='hard'?
      '<div class="fg"><label class="flbl">Amount per occurrence</label>'+
      '<div style="display:flex;gap:8px">'+
      '<input type="number" class="finput" id="efx-amount" value="'+origAmt+'" step="0.01" inputmode="decimal" style="flex:1">'+
      '<select class="finput" id="efx-currency" style="width:88px">'+fxCurrencyOpts(origCur)+'</select>'+
      '</div></div>':'')+
    '<button class="btn-pri" onclick="submitEditFixed(\''+id+'\')">Save</button>');
}

function submitEditFixed(id){
  var fx=MS.fixedExpenses[id]; if(!fx) return;
  var name=(document.getElementById('efx-name')||{}).value||'';
  if(!name.trim()){alert('Enter a name.');return;}
  fx.name=name.trim();
  fx.category=(document.getElementById('efx-cat')||{}).value||fx.category;
  fx.startDate=(document.getElementById('efx-start')||{}).value||fx.startDate||new Date().toISOString().slice(0,10);
  fx.period=(document.getElementById('efx-period')||{}).value||fx.period||'monthly';
  if(fx.fixedType==='hard'){
    var origAmt=parseFloat((document.getElementById('efx-amount')||{}).value||0);
    if(!origAmt){alert('Enter an amount.');return;}
    var currency=(document.getElementById('efx-currency')||{}).value||'EUR';
    fetchRate(currency,function(rate){
      fx.originalAmount=origAmt;
      fx.originalCurrency=currency;
      fx.lockedRate=rate;
      fx.amount=currency==='EUR'?origAmt:Math.round(origAmt*rate*100)/100;
      persistMoney(); closeModal(); renderMoneyContent();
    });
  } else {
    persistMoney(); closeModal(); renderMoneyContent();
  }
}

function deleteFixed(id){
  if(confirm('Delete this fixed expense?')){ delete MS.fixedExpenses[id]; persistMoney(); closeModal(); renderMoneyContent(); }
}

// ── INSIGHTS OVERLAY (accessed from Money tab) ───────────
function showInsights(){
  var mv = document.getElementById('money-view');
  var iv = document.getElementById('insights-view');
  if(mv) mv.style.display = 'none';
  if(iv){ iv.style.display = 'flex'; renderInsights(); }
  history.pushState({insights:true}, '');
}

function hideInsights(){
  var iv = document.getElementById('insights-view');
  var mv = document.getElementById('money-view');
  if(iv) iv.style.display = 'none';
  if(mv) mv.style.display = 'flex';
  // Pop the history entry we pushed, but suppress the tab-switch side-effect
  if(history.state && history.state.insights){
    _suppressNextBackTabSwitch = true;
    history.back();
  }
}

// ── CURRENCY CONVERTER ───────────────────────────────────
var convPanel = 0;
var convRates = {};
var convBase = 'EUR';
var convStarred = JSON.parse(ls('andaluma-conv-stars')||'[]');
var convValues = {};
var convLastEdited = 'EUR';
var convRatesFetched = false;
var convSearch = '';

var CONV_FLAGS = {
  EUR:'🇪🇺',USD:'🇺🇸',GBP:'🇬🇧',AED:'🇦🇪',JPY:'🇯🇵',KRW:'🇰🇷',TWD:'🇹🇼',VND:'🇻🇳',CNY:'🇨🇳',
  MXN:'🇲🇽',CAD:'🇨🇦',PEN:'🇵🇪',AUD:'🇦🇺',CHF:'🇨🇭',SGD:'🇸🇬',THB:'🇹🇭',IDR:'🇮🇩',MYR:'🇲🇾',
  PHP:'🇵🇭',INR:'🇮🇳',BRL:'🇧🇷',COP:'🇨🇴',CLP:'🇨🇱',TRY:'🇹🇷',NOK:'🇳🇴',SEK:'🇸🇪',DKK:'🇩🇰',
  NZD:'🇳🇿',ZAR:'🇿🇦',HKD:'🇭🇰',SAR:'🇸🇦',QAR:'🇶🇦',KWD:'🇰🇼',BHD:'🇧🇭',MNT:'🇲🇳',RUB:'🇷🇺',GEL:'🇬🇪'
};

function saveConvStars(){ lss('andaluma-conv-stars', JSON.stringify(convStarred)); }

function toggleConvStar(code){
  var i = convStarred.indexOf(code);
  if(i>=0) convStarred.splice(i,1);
  else convStarred.push(code);
  saveConvStars();
  convSearch = '';
  renderConverter();
}

function getConvCurrencies(){
  var pinned = ['EUR','USD'];
  var tripCur = inferTripCurrency(MS.activeTripId);
  if(tripCur && pinned.indexOf(tripCur)<0) pinned.push(tripCur);
  var starred = convStarred.filter(function(c){ return pinned.indexOf(c)<0; });
  return pinned.concat(starred);
}

function fetchConvRates(){
  // Seed with the last-resort table in case both live sources below fail.
  // RATE_FALLBACK stores EUR-per-unit, converter needs units-per-EUR, so invert.
  Object.keys(RATE_FALLBACK).forEach(function(c){
    if(!convRates[c]) convRates[c] = 1 / RATE_FALLBACK[c];
  });
  convRates['EUR'] = 1;
  function finish(){
    // Sync rateCache (EUR-per-unit) so expense recorder uses the same fresh rates
    Object.keys(convRates).forEach(function(c){
      if(c !== 'EUR' && convRates[c]) rateCache[c] = 1 / convRates[c];
    });
    convRatesFetched = true;
    recalcConv();
    renderConverter();
  }
  fetch('https://api.frankfurter.dev/v1/latest?base=EUR')
    .then(function(r){ return r.json(); })
    .then(function(data){ Object.keys(data.rates||{}).forEach(function(c){ convRates[c]=data.rates[c]; }); })
    .catch(function(){})
    .then(function(){
      // Second live source — fills in whatever Frankfurter doesn't cover (PEN, VND, TWD, ...)
      return fetch('https://open.er-api.com/v6/latest/EUR').then(function(r){ return r.json(); });
    })
    .then(function(data){
      if(data && data.result === 'success' && data.rates){
        erApiRates = data.rates; erApiFetchedAt = Date.now();
        Object.keys(data.rates).forEach(function(c){ if(convRates[c] === undefined) convRates[c] = data.rates[c]; });
      }
    })
    .catch(function(){})
    .then(finish);
}

function recalcConv(){
  if(!convRatesFetched) return;
  var baseVal = parseFloat(String(convValues[convLastEdited]||'').replace(/,/g,''))||0;
  var baseRate = convRates[convLastEdited]||1;
  var eurVal = baseVal / baseRate;
  var currencies = getConvCurrencies();
  currencies.forEach(function(c){
    if(c === convLastEdited) return;
    var rate = convRates[c]||1;
    convValues[c] = eurVal * rate;
  });
}

function onConvInput(code, val){
  convLastEdited = code;
  // Store as a plain number (strip any commas the user may have typed)
  convValues[code] = parseFloat(String(val).replace(/,/g,''))||0;
  recalcConv();
  renderConverterValues();
}

// Strip commas when user taps a field to edit, and select all for easy overwrite
function onConvFocus(code){
  var inp = document.getElementById('conv-inp-'+code);
  if(!inp) return;
  inp.value = String(inp.value).replace(/,/g,'');
  inp.select();
}

function clearConv(){
  convValues = {};
  convLastEdited = 'EUR';
  renderConverter();
}

function clearConvRow(code){
  convValues[code] = 0;
  var inp = document.getElementById('conv-inp-'+code);
  if(inp) inp.value = '';
}

function renderConverterValues(){
  var currencies = getConvCurrencies();
  currencies.forEach(function(c){
    var inp = document.getElementById('conv-inp-'+c);
    if(!inp) return;
    if(c === convLastEdited) return;
    var v = convValues[c];
    inp.value = (v !== undefined && v !== null && v !== 0) ? formatConvVal(c, v) : '';
  });
}

function formatConvVal(code, val){
  if(val === 0 || val === undefined || val === null) return '';
  var noDecimal = ['JPY','KRW','VND','CLP','COP','IDR','MNT','RUB'];
  if(noDecimal.indexOf(code) >= 0){
    // Integer with thousands commas: 24500000 → "24,500,000"
    return Math.round(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  // Decimal with thousands commas: 1234.56 → "1,234.56"
  var parts = val.toFixed(2).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return parts.join('.');
}

function filterConvSearch(val){
  convSearch = val || '';
  var currencies = getConvCurrencies();
  var available = CURRENCIES.filter(function(c){ return currencies.indexOf(c)<0; });
  var q = convSearch.toLowerCase();
  var filtered = q ? available.filter(function(c){ return c.toLowerCase().indexOf(q)>=0; }) : available;
  var el = document.getElementById('conv-avail-list');
  if(!el) return;
  if(!filtered.length){
    el.innerHTML = '<div style="padding:10px 16px;font-size:12px;color:var(--muted)">No results</div>';
    return;
  }
  el.innerHTML = filtered.map(function(c){
    var flag = CONV_FLAGS[c]||'💱';
    return '<div class="conv-avail-item" onclick="toggleConvStar(\''+c+'\')">'+
      '<span class="conv-flag">'+flag+'</span>'+
      '<span class="conv-code" style="flex:1">'+c+'</span>'+
      '<span class="conv-add-btn">+</span></div>';
  }).join('');
}

function renderConverter(){
  var el = document.getElementById('converter-view');
  if(!el) return;
  var currencies = getConvCurrencies();
  var pinned = ['EUR','USD'];
  var tripCur = inferTripCurrency(MS.activeTripId);
  if(tripCur && pinned.indexOf(tripCur)<0) pinned.push(tripCur);

  var html = '<div class="conv-header">';
  html += '<div class="conv-title">Currencies</div>';
  html += '<button onclick="clearConv()" style="background:rgba(10,122,136,0.12);border:none;border-radius:8px;color:var(--teal);font-size:12px;font-weight:600;font-family:\'DM Sans\',sans-serif;padding:6px 12px;cursor:pointer;letter-spacing:0.02em">✕ Clear</button>';
  html += '</div>';

  html += '<div class="conv-board">';
  currencies.forEach(function(c){
    var isPinned = pinned.indexOf(c) >= 0;
    var flag = CONV_FLAGS[c]||'💱';
    var val = convValues[c];
    var dispVal = (val !== undefined && val !== null && val !== 0) ? formatConvVal(c, val) : '';
    html += '<div class="conv-row'+(isPinned?' pinned':'')+'">';
    if(!isPinned){
      html += '<button class="conv-star on" onclick="toggleConvStar(\''+c+'\')" title="Remove currency">✕</button>';
    }
    html += '<span class="conv-flag">'+flag+'</span>';
    html += '<span class="conv-code">'+c+'</span>';
    html += '<input class="conv-input" id="conv-inp-'+c+'" type="text" inputmode="decimal" placeholder="0" value="'+e(dispVal)+'" oninput="onConvInput(\''+c+'\',this.value)" onfocus="onConvFocus(\''+c+'\')">';
    html += '<button class="conv-clear" onclick="clearConvRow(\''+c+'\')" title="Clear">⌫</button>';
    html += '</div>';
  });
  html += '</div>';

  var available = CURRENCIES.filter(function(c){ return currencies.indexOf(c)<0; });
  if(available.length){
    html += '<div style="padding:12px 16px 6px;font-size:10px;letter-spacing:0.1em;text-transform:uppercase;color:var(--muted);font-weight:700">Add currency</div>';
    html += '<div style="padding:0 16px 8px"><input class="curr-search" type="text" placeholder="Search..." value="'+e(convSearch)+'" oninput="filterConvSearch(this.value)" autocomplete="off" style="width:100%;box-sizing:border-box"></div>';
    var q = convSearch.toLowerCase();
    var filtered = q ? available.filter(function(c){ return c.toLowerCase().indexOf(q)>=0; }) : available;
    html += '<div class="conv-avail-list" id="conv-avail-list">';
    if(!filtered.length){
      html += '<div style="padding:10px 16px;font-size:12px;color:var(--muted)">No results</div>';
    } else {
      filtered.forEach(function(c){
        var flag = CONV_FLAGS[c]||'💱';
        html += '<div class="conv-avail-item" onclick="toggleConvStar(\''+c+'\')">'+
          '<span class="conv-flag">'+flag+'</span>'+
          '<span class="conv-code" style="flex:1">'+c+'</span>'+
          '<span class="conv-add-btn">+</span></div>';
      });
    }
    html += '</div>';
  }

  el.innerHTML = html;
}


// ── HOOK loadMoneyData INTO boot ─────────────────────────
var _origBoot = boot;
boot = function(){
  _origBoot();
  loadMoneyData();
  setTimeout(function(){ if(!MS.activeTripId) autoSelectTrip(); }, 1200);
};